import {
  DEFAULT_CBT_TIME_SETTINGS,
  mergeExamTimeSettings,
  resolveSessionFinishDeadline,
} from '../../utils/cbtExamTimeHelper';
import {
  extractRemedialBaseScore,
  fetchRegularPassingContextForJadwals,
  computeMinRegularPassingScoreFromRows,
  applyRemedialSusulanScoreRule,
} from '../../utils/cbtRemedialSusulanHelper';
import {
  DEFAULT_CBT_KKM,
  calculateCbtFinalScore,
  fetchMapelKkmMap,
  resolveCbtSkemaKonversi,
} from './scoringService';
import {
  evaluateAnswersBatchWithAI,
  evaluateEssayLocalFallback,
  evaluateShortAnswer,
  BatchGradingInputItem,
} from './aiGradingService';

const ACTIVE_UNFINISHED_STATUSES = ['mengerjakan', 'diblokir', 'dijeda'];
const SWEEP_COOLDOWN_MS = 15_000;

export interface FinalizedSessionSummary {
  sesi_id: number;
  jadwal_id: number;
  nama_ujian: string;
  siswa_id: number;
  nama_siswa: string;
  kelas: string;
  previous_status: string;
  filled_answers: number;
  nilai_akhir: number;
  waktu_selesai: string;
  mode: 'flexible_day_rollover' | 'strict_schedule_end';
}

export interface AutoFinalizeResult {
  finalizedCount: number;
  finalizedSessions: FinalizedSessionSummary[];
  skippedCooldown?: boolean;
  error?: any;
}

export interface AutoFinalizeOptions {
  jadwalId?: number | string | null;
  jadwalIds?: Array<number | string> | null;
  siswaId?: number | string | null;
  settingsUjian?: any;
  nowDate?: Date;
  useAI?: boolean;
  force?: boolean;
}

const inFlightByScope = new Map<string, Promise<AutoFinalizeResult>>();
const lastRunAtByScope = new Map<string, number>();

function resolveStudentTingkat(kelasName?: string | null): string {
  const upper = String(kelasName || '').trim().toUpperCase();
  if (!upper) return '';
  if (upper.startsWith('IX') || upper.includes('9')) return '9';
  if (upper.startsWith('VIII') || upper.includes('8')) return '8';
  if (upper.startsWith('VII') || upper.includes('7')) return '7';
  return '';
}

function buildScopeKey({ jadwalId, jadwalIds, siswaId }: AutoFinalizeOptions): string {
  if (siswaId) return `siswa:${siswaId}`;
  if (jadwalId) return `jadwal:${jadwalId}`;
  if (Array.isArray(jadwalIds) && jadwalIds.length > 0) {
    return `jadwals:${[...jadwalIds].map(String).sort().join(',')}`;
  }
  return 'all';
}

function resolveMatchedBank(
  jadwal: any,
  tingkat: string,
  banksByMapelJenis: Map<string, any[]>,
  banksById: Map<number, any>
) {
  const mjKey = `${jadwal.mapel_id}:${String(jadwal.jenis_ujian || '').trim().toUpperCase()}`;
  const candidates = banksByMapelJenis.get(mjKey) || [];
  const directBank = jadwal.bank_soal_id ? banksById.get(Number(jadwal.bank_soal_id)) : null;

  if (
    directBank &&
    (!directBank.tingkat_kelas ||
      directBank.tingkat_kelas === 'Semua' ||
      String(directBank.tingkat_kelas) === tingkat)
  ) {
    return directBank;
  }

  return (
    candidates.find((b) => tingkat && String(b.tingkat_kelas) === tingkat) ||
    candidates.find((b) => !b.tingkat_kelas || b.tingkat_kelas === 'Semua') ||
    directBank ||
    candidates[0] ||
    null
  );
}

/**
 * Penyelaras otomatis (Auto-Finalize) untuk sesi CBT yang sudah login
 * (status 'mengerjakan', 'diblokir', atau 'dijeda') namun sudah melewati batas waktu:
 * - Mode fleksibel (`waktu_selesai_fleksibel = true`)  -> batas 18.00 WIB hari operasional sesi dimulai.
 * - Mode ketat (`waktu_selesai_fleksibel = false`)     -> batas `jam_selesai` jadwal di hari operasional sesi dimulai.
 *
 * TIDAK menyentuh siswa yang belum pernah login/memulai sesi ujian.
 */
export async function autoFinalizeExpiredCbtSessions(
  supabase: any,
  options: AutoFinalizeOptions = {}
): Promise<AutoFinalizeResult> {
  const {
    jadwalId = null,
    jadwalIds = null,
    siswaId = null,
    settingsUjian = null,
    nowDate = new Date(),
    useAI = false,
    force = false,
  } = options || {};

  const scopeKey = buildScopeKey({ jadwalId, jadwalIds, siswaId });

  if (!force) {
    const existing = inFlightByScope.get(scopeKey);
    if (existing) return existing;
    const lastRun = lastRunAtByScope.get(scopeKey) || 0;
    if (Date.now() - lastRun < SWEEP_COOLDOWN_MS) {
      return { finalizedCount: 0, finalizedSessions: [], skippedCooldown: true };
    }
  }

  const runner: Promise<AutoFinalizeResult> = (async () => {
    try {
      let sesiQuery = supabase
        .from('cbt_sesi_siswa')
        .select(
          'id, jadwal_id, siswa_id, status, waktu_mulai, waktu_selesai, sisa_detik, skor_pg, skor_isian, skor_esai, nilai_akhir, is_remedial, is_susulan, catatan_pengawas, created_at'
        )
        .in('status', ACTIVE_UNFINISHED_STATUSES);

      if (jadwalId) {
        sesiQuery = sesiQuery.eq('jadwal_id', jadwalId);
      } else if (Array.isArray(jadwalIds) && jadwalIds.length > 0) {
        sesiQuery = sesiQuery.in('jadwal_id', jadwalIds);
      }
      if (siswaId) {
        sesiQuery = sesiQuery.eq('siswa_id', siswaId);
      }

      const { data: activeSessions, error: sesiErr } = await sesiQuery;
      if (sesiErr) throw sesiErr;

      if (!activeSessions || activeSessions.length === 0) {
        lastRunAtByScope.set(scopeKey, Date.now());
        return { finalizedCount: 0, finalizedSessions: [] };
      }

      const uniqueJadwalIds = [
        ...new Set(activeSessions.map((s: any) => s.jadwal_id).filter(Boolean)),
      ];
      const [settingsRes, jadwalRes] = await Promise.all([
        settingsUjian
          ? Promise.resolve({ data: settingsUjian, error: null })
          : supabase
              .from('cbt_pengaturan_ujian')
              .select('*')
              .order('updated_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
        supabase
          .from('cbt_jadwal_ujian')
          .select(
            'id, nama_ujian, jenis_ujian, tanggal_ujian, jam_mulai, jam_selesai, durasi_menit, mapel_id, bank_soal_id, skema_konversi, data_mapel(id, nama_mapel), cbt_bank_soal(id, skema_konversi)'
          )
          .in('id', uniqueJadwalIds),
      ]);

      if (jadwalRes.error) throw jadwalRes.error;

      const resolvedSettings = mergeExamTimeSettings(
        DEFAULT_CBT_TIME_SETTINGS,
        settingsRes?.data || null
      );

      const jadwalMap = new Map<number, any>();
      (jadwalRes.data || []).forEach((j: any) => jadwalMap.set(Number(j.id), j));

      const expiredTargets: Array<{ sesi: any; jadwal: any; deadlineEval: any }> = [];
      for (const sesi of activeSessions) {
        const jadwal = jadwalMap.get(Number(sesi.jadwal_id));
        if (!jadwal) continue;
        const deadlineEval = resolveSessionFinishDeadline(sesi, jadwal, resolvedSettings, nowDate);
        if (deadlineEval.isExpired) {
          expiredTargets.push({ sesi, jadwal, deadlineEval });
        }
      }

      if (expiredTargets.length === 0) {
        lastRunAtByScope.set(scopeKey, Date.now());
        return { finalizedCount: 0, finalizedSessions: [] };
      }

      const expiredSesiIds = expiredTargets.map((t) => t.sesi.id);
      const expiredSiswaIds = [
        ...new Set(expiredTargets.map((t) => t.sesi.siswa_id).filter(Boolean)),
      ];
      const expiredMapelIds = [
        ...new Set(expiredTargets.map((t) => t.jadwal.mapel_id).filter(Boolean)),
      ];

      const [answersRes, siswaRes, kkmMap] = await Promise.all([
        supabase
          .from('cbt_jawaban_siswa')
          .select(
            'id, sesi_id, soal_id, jawaban_siswa, is_benar, skor_ai, feedback_ai, skor_final_guru, status_koreksi'
          )
          .in('sesi_id', expiredSesiIds),
        expiredSiswaIds.length > 0
          ? supabase.from('data_siswa').select('id, nama, kelas').in('id', expiredSiswaIds)
          : Promise.resolve({ data: [], error: null }),
        expiredMapelIds.length > 0
          ? fetchMapelKkmMap(supabase, expiredMapelIds, DEFAULT_CBT_KKM)
          : Promise.resolve({} as Record<string, number>),
      ]);

      if (answersRes.error) throw answersRes.error;

      const answersBySesi = new Map<string, any[]>();
      (answersRes.data || []).forEach((a: any) => {
        const k = String(a.sesi_id);
        if (!answersBySesi.has(k)) answersBySesi.set(k, []);
        answersBySesi.get(k)!.push(a);
      });

      const siswaById = new Map<number, any>();
      (siswaRes.data || []).forEach((sw: any) => siswaById.set(Number(sw.id), sw));

      const targetsNeedingGrading = expiredTargets.filter(({ sesi }) => {
        const rows = answersBySesi.get(String(sesi.id)) || [];
        const filled = rows.filter((a) => String(a.jawaban_siswa || '').trim() !== '');
        if (filled.length === 0) return false;
        const alreadyGradedAll = filled.every(
          (a) => a.status_koreksi === 'manual_guru' || a.status_koreksi === 'otomatis_ai'
        );
        const hasPositiveScore = Number(sesi.nilai_akhir || 0) > 0;
        return !(hasPositiveScore && alreadyGradedAll);
      });

      const banksByMapelJenis = new Map<string, any[]>();
      const banksById = new Map<number, any>();
      const soalsByBank = new Map<string, any[]>();
      const bankIdBySesi = new Map<string, number>();

      if (targetsNeedingGrading.length > 0) {
        const neededMapelIds = [
          ...new Set(targetsNeedingGrading.map((t) => t.jadwal.mapel_id).filter(Boolean)),
        ];
        const neededBankIds = new Set<number>(
          targetsNeedingGrading.map((t) => t.jadwal.bank_soal_id).filter(Boolean).map(Number)
        );

        const sampleSoalIds = [
          ...new Set(
            targetsNeedingGrading
              .map((t) => {
                const rows = answersBySesi.get(String(t.sesi.id)) || [];
                return rows.find((a) => a.soal_id)?.soal_id;
              })
              .filter(Boolean)
          ),
        ];
        if (sampleSoalIds.length > 0) {
          const { data: sampleSoals } = await supabase
            .from('cbt_soal')
            .select('id, bank_soal_id')
            .in('id', sampleSoalIds);
          const soalToBank = new Map<number, number>(
            (sampleSoals || []).map((s: any) => [Number(s.id), Number(s.bank_soal_id)])
          );
          targetsNeedingGrading.forEach((t) => {
            const rows = answersBySesi.get(String(t.sesi.id)) || [];
            const sId = rows.find((a) => a.soal_id)?.soal_id;
            const detectedBankId = sId ? soalToBank.get(Number(sId)) : undefined;
            if (detectedBankId) {
              bankIdBySesi.set(String(t.sesi.id), detectedBankId);
              neededBankIds.add(detectedBankId);
            }
          });
        }

        const directBankIdArr = [...neededBankIds];
        const [banksByMapelRes, directBanksRes] = await Promise.all([
          neededMapelIds.length > 0
            ? supabase
                .from('cbt_bank_soal')
                .select('id, mapel_id, jenis_ujian, tingkat_kelas, skema_konversi')
                .in('mapel_id', neededMapelIds)
            : Promise.resolve({ data: [], error: null }),
          directBankIdArr.length > 0
            ? supabase
                .from('cbt_bank_soal')
                .select('id, mapel_id, jenis_ujian, tingkat_kelas, skema_konversi')
                .in('id', directBankIdArr)
            : Promise.resolve({ data: [], error: null }),
        ]);

        const allBanks = [...(banksByMapelRes.data || []), ...(directBanksRes.data || [])];
        allBanks.forEach((b: any) => {
          banksById.set(Number(b.id), b);
          const mjKey = `${b.mapel_id}:${String(b.jenis_ujian || '').trim().toUpperCase()}`;
          if (!banksByMapelJenis.has(mjKey)) banksByMapelJenis.set(mjKey, []);
          const arr = banksByMapelJenis.get(mjKey)!;
          if (!arr.some((x) => Number(x.id) === Number(b.id))) arr.push(b);
        });

        const allBankIds = [...banksById.keys()];
        if (allBankIds.length > 0) {
          const bankChunks: number[][] = [];
          for (let i = 0; i < allBankIds.length; i += 5) {
            bankChunks.push(allBankIds.slice(i, i + 5));
          }
          const soalResults = await Promise.all(
            bankChunks.map((ids) =>
              supabase
                .from('cbt_soal')
                .select(
                  'id, bank_soal_id, jenis_soal, pertanyaan, kunci_jawaban, rubrik_esai, bobot_nilai'
                )
                .in('bank_soal_id', ids)
            )
          );
          soalResults.forEach((res: any) => {
            (res.data || []).forEach((s: any) => {
              const bk = String(s.bank_soal_id);
              if (!soalsByBank.has(bk)) soalsByBank.set(bk, []);
              soalsByBank.get(bk)!.push(s);
            });
          });
        }
      }

      let aiResultsMap: Map<string, any> | null = null;
      if (useAI && targetsNeedingGrading.length > 0) {
        const aiItems: BatchGradingInputItem[] = [];
        for (const { sesi, jadwal } of targetsNeedingGrading) {
          const sw = siswaById.get(Number(sesi.siswa_id));
          const tingkat = resolveStudentTingkat(sw?.kelas);
          const detectedBId = bankIdBySesi.get(String(sesi.id));
          const matchedBank =
            (detectedBId ? banksById.get(detectedBId) : null) ||
            resolveMatchedBank(jadwal, tingkat, banksByMapelJenis, banksById);
          const bankSoals = matchedBank ? soalsByBank.get(String(matchedBank.id)) || [] : [];
          const studentAnswers = answersBySesi.get(String(sesi.id)) || [];
          const ansMap = new Map(studentAnswers.map((a) => [String(a.soal_id), a]));

          for (const soal of bankSoals) {
            if (soal.jenis_soal !== 'isian' && soal.jenis_soal !== 'esai') continue;
            const ansRow = ansMap.get(String(soal.id));
            const userAns = String(ansRow?.jawaban_siswa || '').trim();
            if (!userAns || ansRow?.status_koreksi === 'manual_guru') continue;
            aiItems.push({
              itemId: `${sesi.id}_${soal.id}`,
              soalId: soal.id,
              jenisSoal: soal.jenis_soal === 'isian' ? 'isian' : 'esai',
              questionText: soal.pertanyaan || '',
              keyAnswer: soal.kunci_jawaban || '',
              rubricText: soal.rubrik_esai || '',
              studentAnswer: userAns,
              maxScore: parseFloat(soal.bobot_nilai || 1),
            });
          }
        }
        if (aiItems.length > 0) {
          try {
            const aiRes = await evaluateAnswersBatchWithAI(aiItems, { timeoutMs: 10000 });
            aiResultsMap = aiRes?.resultsMap || null;
          } catch {
            aiResultsMap = null;
          }
        }
      }

      const specialMakeupJadwalIds = expiredTargets
        .filter(({ sesi }) => Boolean(sesi?.is_remedial || sesi?.is_susulan))
        .map(({ sesi }) => sesi.jadwal_id);
      const regularPassingCtx =
        specialMakeupJadwalIds.length > 0
          ? await fetchRegularPassingContextForJadwals(supabase, specialMakeupJadwalIds)
          : null;

      const finalizedSessions: FinalizedSessionSummary[] = [];

      await Promise.all(
        expiredTargets.map(async ({ sesi, jadwal, deadlineEval }) => {
          const sesiId = sesi.id;
          const sw = siswaById.get(Number(sesi.siswa_id));
          const studentAnswers = answersBySesi.get(String(sesiId)) || [];
          const filledAnswers = studentAnswers.filter(
            (a) => String(a.jawaban_siswa || '').trim() !== ''
          );
          const finalWaktuSelesai = sesi.waktu_selesai || deadlineEval.deadlineIso;

          let updatePayload: Record<string, any> = {
            status: 'selesai',
            waktu_selesai: finalWaktuSelesai,
            sisa_detik: 0,
          };

          const isRemedialSession = Boolean(sesi.is_remedial);
          const isSusulanSession = Boolean(sesi.is_susulan);
          const remedialBaseScore = isRemedialSession
            ? extractRemedialBaseScore(sesi.catatan_pengawas)
            : null;

          if (filledAnswers.length === 0) {
            updatePayload = {
              ...updatePayload,
              skor_pg: 0,
              skor_isian: 0,
              skor_esai: 0,
              nilai_akhir:
                isRemedialSession && remedialBaseScore !== null ? remedialBaseScore : 0,
            };
          } else {
            const alreadyGradedAll = filledAnswers.every(
              (a) => a.status_koreksi === 'manual_guru' || a.status_koreksi === 'otomatis_ai'
            );
            const hasPositiveScore = Number(sesi.nilai_akhir || 0) > 0;

            if (hasPositiveScore && alreadyGradedAll) {
              updatePayload = {
                ...updatePayload,
                skor_pg: Number(sesi.skor_pg || 0),
                skor_isian: Number(sesi.skor_isian || 0),
                skor_esai: Number(sesi.skor_esai || 0),
                nilai_akhir: Number(sesi.nilai_akhir || 0),
              };
            } else {
              const tingkat = resolveStudentTingkat(sw?.kelas);
              const detectedBId = bankIdBySesi.get(String(sesiId));
              const matchedBank =
                (detectedBId ? banksById.get(detectedBId) : null) ||
                resolveMatchedBank(jadwal, tingkat, banksByMapelJenis, banksById);
              const bankSoals = matchedBank ? soalsByBank.get(String(matchedBank.id)) || [] : [];

              if (bankSoals.length > 0) {
                const ansMap = new Map(studentAnswers.map((a) => [String(a.soal_id), a]));
                let totalSkorPg = 0;
                let maxBobotPg = 0;
                let countPg = 0;
                let totalSkorIsian = 0;
                let maxBobotIsian = 0;
                let countIsian = 0;
                let totalSkorEsai = 0;
                let maxBobotEsai = 0;
                let countEsai = 0;
                const gradedAnswerUpserts: any[] = [];

                for (const soal of bankSoals) {
                  const ansRow = ansMap.get(String(soal.id));
                  const userAns = ansRow?.jawaban_siswa || '';
                  const bobot = parseFloat(soal.bobot_nilai || 1);

                  if (soal.jenis_soal === 'pg') {
                    countPg++;
                    maxBobotPg += bobot;
                    const isBenar =
                      String(userAns).trim() !== '' &&
                      String(userAns).trim().toUpperCase() ===
                        String(soal.kunci_jawaban || '').trim().toUpperCase();
                    const skor = isBenar ? bobot : 0;
                    totalSkorPg += skor;
                    if (ansRow) {
                      gradedAnswerUpserts.push({
                        sesi_id: sesiId,
                        soal_id: soal.id,
                        jawaban_siswa: userAns,
                        is_benar: isBenar,
                        skor_final_guru: skor,
                        status_koreksi: 'otomatis_ai',
                        updated_at: finalWaktuSelesai,
                      });
                    }
                  } else if (soal.jenis_soal === 'isian') {
                    countIsian++;
                    maxBobotIsian += bobot;
                    if (ansRow?.status_koreksi === 'manual_guru') {
                      totalSkorIsian += Number(ansRow?.skor_final_guru ?? ansRow?.skor_ai ?? 0);
                    } else if (String(userAns).trim() !== '') {
                      const evalRes =
                        aiResultsMap?.get(`${sesiId}_${soal.id}`) ||
                        evaluateShortAnswer(userAns, soal.kunci_jawaban, bobot);
                      totalSkorIsian += evalRes.score;
                      if (ansRow) {
                        gradedAnswerUpserts.push({
                          sesi_id: sesiId,
                          soal_id: soal.id,
                          jawaban_siswa: userAns,
                          is_benar: evalRes.isCorrect,
                          skor_ai: evalRes.score,
                          feedback_ai: evalRes.feedback || null,
                          skor_final_guru: evalRes.score,
                          status_koreksi: 'otomatis_ai',
                          updated_at: finalWaktuSelesai,
                        });
                      }
                    }
                  } else if (soal.jenis_soal === 'esai') {
                    countEsai++;
                    maxBobotEsai += bobot;
                    if (ansRow?.status_koreksi === 'manual_guru') {
                      totalSkorEsai += Number(ansRow?.skor_final_guru ?? ansRow?.skor_ai ?? 0);
                    } else if (String(userAns).trim() !== '') {
                      const evalRes =
                        aiResultsMap?.get(`${sesiId}_${soal.id}`) ||
                        evaluateEssayLocalFallback({
                          rubricText: soal.rubrik_esai || '',
                          studentAnswer: userAns,
                          maxScore: bobot,
                        });
                      totalSkorEsai += evalRes.score;
                      if (ansRow) {
                        gradedAnswerUpserts.push({
                          sesi_id: sesiId,
                          soal_id: soal.id,
                          jawaban_siswa: userAns,
                          is_benar: evalRes.isCorrect,
                          skor_ai: evalRes.score,
                          feedback_ai: evalRes.feedback || null,
                          skor_final_guru: evalRes.score,
                          status_koreksi: 'otomatis_ai',
                          updated_at: finalWaktuSelesai,
                        });
                      }
                    }
                  }
                }

                if (gradedAnswerUpserts.length > 0) {
                  try {
                    await supabase
                      .from('cbt_jawaban_siswa')
                      .upsert(gradedAnswerUpserts, { onConflict: 'sesi_id, soal_id' });
                  } catch {
                    // Tetap lanjutkan pembaruan status sesi
                  }
                }

                const jadwalBankRel = Array.isArray(jadwal.cbt_bank_soal)
                  ? jadwal.cbt_bank_soal[0]
                  : jadwal.cbt_bank_soal;
                const skema = resolveCbtSkemaKonversi({
                  bankSkema: matchedBank?.skema_konversi,
                  jadwalBankSkema: jadwalBankRel?.skema_konversi,
                  jadwalSkema: jadwal?.skema_konversi,
                });
                const mapelKkm = kkmMap[String(jadwal.mapel_id)] ?? DEFAULT_CBT_KKM;

                const scoreRes = calculateCbtFinalScore({
                  skorPg: totalSkorPg,
                  maxBobotPg,
                  countPg,
                  skorIsian: totalSkorIsian,
                  maxBobotIsian,
                  countIsian,
                  skorEsai: totalSkorEsai,
                  maxBobotEsai,
                  countEsai,
                  skemaKonversi: skema,
                  kkm: mapelKkm,
                });

                let finalComputedScore = scoreRes.finalScore;
                if (isRemedialSession || isSusulanSession) {
                  const minPassInfo = computeMinRegularPassingScoreFromRows({
                    sesiRows: regularPassingCtx?.sesiRowsByJadwal?.get(String(sesi.jadwal_id)) || [],
                    studentMetaById: regularPassingCtx?.studentMetaById || null,
                    kelasTingkatByName: regularPassingCtx?.kelasTingkatByName || null,
                    targetKelas: sw?.kelas || '',
                    kkm: mapelKkm,
                  });
                  finalComputedScore = applyRemedialSusulanScoreRule({
                    rawAverage: scoreRes.rawAverage,
                    fallbackScore: scoreRes.finalScore,
                    answeredCount: filledAnswers.length,
                    kkm: mapelKkm,
                    minPassingScore: minPassInfo.minPassingScore,
                    minPassingScope: minPassInfo.scope,
                    isRemedial: isRemedialSession,
                    isSusulan: isSusulanSession,
                    baseScore: remedialBaseScore,
                  }).finalScore;
                }

                updatePayload = {
                  ...updatePayload,
                  skor_pg: totalSkorPg,
                  skor_isian: totalSkorIsian,
                  skor_esai: totalSkorEsai,
                  nilai_akhir: finalComputedScore,
                };
              }
            }
          }

          const { error: updErr } = await supabase
            .from('cbt_sesi_siswa')
            .update(updatePayload)
            .eq('id', sesiId)
            .in('status', ACTIVE_UNFINISHED_STATUSES);

          if (updErr) throw updErr;

          finalizedSessions.push({
            sesi_id: sesiId,
            jadwal_id: sesi.jadwal_id,
            nama_ujian: jadwal.nama_ujian,
            siswa_id: sesi.siswa_id,
            nama_siswa: sw?.nama || `Siswa #${sesi.siswa_id}`,
            kelas: sw?.kelas || '-',
            previous_status: sesi.status,
            filled_answers: filledAnswers.length,
            nilai_akhir: updatePayload.nilai_akhir ?? sesi.nilai_akhir ?? 0,
            waktu_selesai: finalWaktuSelesai,
            mode: deadlineEval.mode,
          });
        })
      );

      lastRunAtByScope.set(scopeKey, Date.now());
      return {
        finalizedCount: finalizedSessions.length,
        finalizedSessions,
      };
    } catch (err) {
      console.error('[autoFinalizeExpiredCbtSessions] Error:', err);
      return { finalizedCount: 0, finalizedSessions: [], error: err };
    } finally {
      inFlightByScope.delete(scopeKey);
    }
  })();

  inFlightByScope.set(scopeKey, runner);
  return runner;
}
