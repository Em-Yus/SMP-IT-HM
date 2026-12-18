import { supabase } from '../../services/supabaseClient';
import {
  fetchSchoolGeminiApiKey,
  getSavedGeminiApiKey,
  callGeminiWithSmartFallback,
} from './cbtAiGenerator';
import {
  extractTpIdsFromNilaiRows,
  buildCapaianKompetensiPartsFromNilaiMapel,
  extractRaporHarianDanPstsFromNilaiMapel,
  filterMapelForRapor,
  fetchAllNilaiForRapor,
} from '../utils/nilaiHelper';

const AI_CATATAN_BATCH_SIZE = 5;
const DEFAULT_KKM = 75;
const RAPOR_SLOT_GROUPS = [
  ['Tugas 1'],
  ['Tugas 2'],
  ['Tugas 3'],
  ['Tugas 4'],
  ['Tugas'],
  ['PTS', 'PSTS'],
  ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'],
  ['Ujian Praktik', 'Ujian Praktek', 'Praktik', 'Praktek'],
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface CatatanAiProgress {
  phase: 'loading_rapor' | 'generating' | 'done';
  processed: number;
  total: number;
  message: string;
}

export interface GenerateCatatanAiResult {
  resultsMap: Map<string, string>;
  generatedCount: number;
  failedNipds: string[];
  model: string | null;
}

function resolveMapelKkm(mapel: any): number {
  const rel = mapel?.kkm_mapel;
  const raw = Array.isArray(rel) ? rel[0]?.kkm_akademik : rel?.kkm_akademik;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : DEFAULT_KKM;
}

export function sanitizeCatatanText(rawText: any): string {
  if (!rawText) return '';
  let text = String(rawText)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/^\s*[-•*]\s+/gm, '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith('“') && text.endsWith('”'))) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

export function buildStudentRaporDigest(
  siswa: any,
  params: {
    mapelData?: any[];
    nilaiData?: any[];
    tpData?: any[];
    ekskulData?: any[];
    kokuData?: any[];
    presensiData?: any[];
    kelasNama?: string;
    tahunAjaran?: string;
    semester?: string;
  } = {}
) {
  const {
    mapelData = [],
    nilaiData = [],
    tpData = [],
    ekskulData = [],
    kokuData = [],
    presensiData = [],
    kelasNama = '-',
    tahunAjaran = '',
    semester = 'Ganjil',
  } = params;

  const targetNipd = String(siswa?.nipd || '').trim();
  const nilaiSiswa = (nilaiData || []).filter((n) => String(n.nipd || '').trim() === targetNipd);
  const validMapels = filterMapelForRapor(mapelData);

  const mapelScores: Array<{
    nama_mapel: string;
    nilai_akhir: number;
    kkm: number;
    tuntas: boolean;
    nh: number[];
    psts: number | null;
  }> = [];
  const tpOptimalHighlights: string[] = [];
  const tpPeningkatanHighlights: string[] = [];

  validMapels.forEach((m: any) => {
    const nilaiMapel = nilaiSiswa.filter((n) => String(n.id_mapel || '').trim() === String(m.id));
    let total = 0;
    let count = 0;

    RAPOR_SLOT_GROUPS.forEach((aliases) => {
      const found = nilaiMapel.find((x) => aliases.includes(x.jenis_nilai));
      if (found && found.nilai_siswa !== null && found.nilai_siswa !== undefined && found.nilai_siswa !== '') {
        const num = Number(found.nilai_siswa);
        if (Number.isFinite(num)) {
          total += num;
          count += 1;
        }
      }
    });

    const nilaiAkhir = count > 0 ? Math.round(total / count) : null;
    const { nh1, nh2, nh3, nh4, psts } = extractRaporHarianDanPstsFromNilaiMapel(nilaiMapel);
    const kkm = resolveMapelKkm(m);
    const tpParts = buildCapaianKompetensiPartsFromNilaiMapel(nilaiMapel, tpData);

    if (nilaiAkhir !== null) {
      mapelScores.push({
        nama_mapel: m.nama_mapel,
        nilai_akhir: nilaiAkhir,
        kkm,
        tuntas: nilaiAkhir >= kkm,
        nh: [nh1, nh2, nh3, nh4].filter((v): v is number => v !== null),
        psts,
      });
    }

    if (tpParts.optimal && tpOptimalHighlights.length < 3) {
      tpOptimalHighlights.push(`${m.nama_mapel}: ${tpParts.optimal.slice(0, 140)}`);
    }
    if (tpParts.peningkatan && tpPeningkatanHighlights.length < 3) {
      tpPeningkatanHighlights.push(`${m.nama_mapel}: ${tpParts.peningkatan.slice(0, 140)}`);
    }
  });

  const sortedDesc = [...mapelScores].sort((a, b) => b.nilai_akhir - a.nilai_akhir);
  const sortedAsc = [...mapelScores].sort((a, b) => a.nilai_akhir - b.nilai_akhir);

  const rataRata =
    mapelScores.length > 0
      ? Number((mapelScores.reduce((acc, m) => acc + m.nilai_akhir, 0) / mapelScores.length).toFixed(1))
      : null;

  const mapelUnggul = sortedDesc
    .filter((m) => m.nilai_akhir >= m.kkm)
    .slice(0, 3)
    .map((m) => `${m.nama_mapel} (${m.nilai_akhir})`);

  const mapelBelumTuntas = sortedAsc
    .filter((m) => !m.tuntas)
    .slice(0, 3)
    .map((m) => `${m.nama_mapel} (${m.nilai_akhir}, KKM ${m.kkm})`);

  const mapelTerendahTuntas =
    mapelBelumTuntas.length === 0 && sortedAsc.length >= 3
      ? sortedAsc.slice(0, 2).map((m) => `${m.nama_mapel} (${m.nilai_akhir})`)
      : [];

  const ekskulList = (ekskulData || [])
    .filter((e) => Number(e.siswa_id) === Number(siswa?.id))
    .map((e) => {
      const nama = e.data_ekskul?.nama_ekskul || 'Ekstrakurikuler';
      const pred = e.predikat ? `predikat ${e.predikat}` : '';
      const desc = e.deskripsi ? String(e.deskripsi).trim() : '';
      return [nama, pred, desc].filter(Boolean).join(' - ');
    });

  const kokuList = (kokuData || [])
    .filter((k) => Number(k.siswa_id) === Number(siswa?.id))
    .map((k) => {
      const nama = k.data_kokurikuler?.nama_projek || 'Kokurikuler';
      const pred = k.predikat ? ` (${k.predikat})` : '';
      return `${nama}${pred}`;
    });

  const presensi = { sakit: 0, izin: 0, alpha: 0 };
  (presensiData || [])
    .filter((p) => String(p.nipd || '').trim() === targetNipd)
    .forEach((p) => {
      const st = String(p.status || '').trim().toLowerCase();
      if (st === 'sakit') presensi.sakit += 1;
      else if (st === 'izin') presensi.izin += 1;
      else if (st === 'alpha' || st === 'alpa') presensi.alpha += 1;
    });

  return {
    nipd: targetNipd,
    nama: String(siswa?.nama || '').trim(),
    kelas: kelasNama || siswa?.kelas || '-',
    semester,
    tahun_ajaran: tahunAjaran,
    jumlah_mapel_dinilai: mapelScores.length,
    total_mapel_rapor: validMapels.length,
    rata_rata_nilai: rataRata,
    mapel_unggul: mapelUnggul,
    mapel_belum_tuntas: mapelBelumTuntas,
    mapel_perlu_penguatan: mapelTerendahTuntas,
    ringkasan_tp_optimal: tpOptimalHighlights,
    ringkasan_tp_peningkatan: tpPeningkatanHighlights,
    kokurikuler: kokuList,
    ekstrakurikuler: ekskulList,
    ketidakhadiran: presensi,
  };
}

export function parseBatchCatatanResponse(
  rawText: string,
  expectedNipds: string[] = []
): Map<string, string> | null {
  if (!rawText || typeof rawText !== 'string') return null;

  const cleaned = rawText
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();

  let parsed: any = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const startObj = cleaned.indexOf('{');
    const endObj = cleaned.lastIndexOf('}');
    if (startObj !== -1 && endObj > startObj) {
      try {
        parsed = JSON.parse(cleaned.slice(startObj, endObj + 1));
      } catch {
        // try array below
      }
    }
    if (!parsed) {
      const startArr = cleaned.indexOf('[');
      const endArr = cleaned.lastIndexOf(']');
      if (startArr !== -1 && endArr > startArr) {
        try {
          parsed = JSON.parse(cleaned.slice(startArr, endArr + 1));
        } catch {
          return null;
        }
      }
    }
  }

  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.results)
    ? parsed.results
    : Array.isArray(parsed?.data)
    ? parsed.data
    : null;

  if (!list || list.length === 0) return null;

  const expectedSet = new Set((expectedNipds || []).map((n) => String(n || '').trim()).filter(Boolean));
  const map = new Map<string, string>();

  list.forEach((item: any, idx: number) => {
    if (!item || typeof item !== 'object') return;
    let nipd = String(item.nipd ?? '').trim();
    if (!nipd && expectedNipds.length === 1 && idx === 0) {
      nipd = String(expectedNipds[0] || '').trim();
    }
    if (expectedSet.size > 0 && !expectedSet.has(nipd)) {
      return;
    }
    const catatan = sanitizeCatatanText(item.catatan ?? item.note ?? item.deskripsi ?? '');
    if (nipd && catatan.length >= 15) {
      map.set(nipd, catatan);
    }
  });

  return map.size > 0 ? map : null;
}

export async function fetchRaporContextForCatatan(
  supabaseClient: any,
  params: { siswaList: any[]; tahunAjaran: string; semester: string }
) {
  const { siswaList = [], tahunAjaran, semester } = params;
  const cleanNipds = [
    ...new Set((siswaList || []).map((s) => String(s?.nipd || '').trim()).filter(Boolean)),
  ];
  const cleanSiswaIds = [...new Set((siswaList || []).map((s) => s?.id).filter(Boolean))];

  const fetchMapelWithKkm = async () => {
    const res = await supabaseClient
      .from('data_mapel')
      .select('*, kkm_mapel(kkm_akademik)')
      .order('urutan', { ascending: true });
    if (!res.error) return res.data || [];
    const fallback = await supabaseClient
      .from('data_mapel')
      .select('*')
      .order('urutan', { ascending: true });
    return fallback.data || [];
  };

  const [mapelData, nilaiData] = await Promise.all([
    fetchMapelWithKkm(),
    fetchAllNilaiForRapor(supabaseClient, { nipds: cleanNipds, tahunAjaran, semester }),
  ]);

  const tpIds = extractTpIdsFromNilaiRows(nilaiData || []);

  const [tpRes, ekskulRes, kokuRes, presensiRes] = await Promise.all([
    tpIds.length > 0
      ? supabaseClient.from('tujuan_pembelajaran').select('id, tujuan_pembelajaran').in('id', tpIds)
      : Promise.resolve({ data: [] }),
    cleanSiswaIds.length > 0
      ? supabaseClient
          .from('anggota_ekskul')
          .select('siswa_id, predikat, deskripsi, data_ekskul!inner ( nama_ekskul, tahun_ajaran, semester )')
          .in('siswa_id', cleanSiswaIds)
          .eq('data_ekskul.tahun_ajaran', tahunAjaran)
          .eq('data_ekskul.semester', semester)
      : Promise.resolve({ data: [] }),
    cleanSiswaIds.length > 0
      ? supabaseClient
          .from('anggota_kokurikuler')
          .select('siswa_id, predikat, deskripsi, data_kokurikuler!inner ( nama_projek, tahun_ajaran, semester )')
          .in('siswa_id', cleanSiswaIds)
          .eq('data_kokurikuler.tahun_ajaran', tahunAjaran)
          .eq('data_kokurikuler.semester', semester)
      : Promise.resolve({ data: [] }),
    cleanNipds.length > 0
      ? supabaseClient
          .from('presensi_siswa')
          .select('nipd, status')
          .in('nipd', cleanNipds)
          .eq('tahun_ajaran', tahunAjaran)
          .eq('semester', semester)
      : Promise.resolve({ data: [] }),
  ]);

  return {
    mapelData,
    nilaiData: nilaiData || [],
    tpData: tpRes?.data || [],
    ekskulData: ekskulRes?.data || [],
    kokuData: kokuRes?.data || [],
    presensiData: presensiRes?.data || [],
  };
}

function buildCatatanPrompt(digests: any[]): string {
  return `Anda adalah Wali Kelas di SMP IT Hidayatul Mubtadi-ien yang bijaksana, perhatian, dan profesional.
Tugas Anda: Buatkan "Catatan Wali Kelas" untuk rapor setiap siswa berdasarkan data keseluruhan rapor berikut.

ATURAN PENULISAN (WAJIB DIPATUHI):
1. Gaya bahasa: formal-hangat bernuansa Islami khas SMP IT (contoh nuansa halus: "Alhamdulillah", "Semoga Allah memudahkan", "terus istiqamah", "Barakallah"), santun, membangun kepercayaan diri siswa dan menenangkan orang tua.
2. Panjang: tepat 2 hingga 3 kalimat ringkas (sekitar 35–55 kata) agar pas dan rapi di kotak Catatan Wali Kelas cetakan rapor.
3. Konten personal per siswa:
   - Sebutkan nama siswa secara natural (boleh nama panggilan/bagian depan).
   - Apresiasi capaian akademik/rata-rata/mapel yang menonjol, serta keaktifan ekstrakurikuler atau kokurikuler jika tercantum.
   - Jika ada mapel belum tuntas (di bawah KKM), TP perlu peningkatan, atau ketidakhadiran (terutama alpha > 0 atau sakit/izin cukup banyak), sampaikan saran perbaikan secara halus dan konstruktif.
   - Tutup dengan doa singkat dan motivasi positif untuk semester berikutnya.
4. Variasikan susunan kalimat dan kalimat pembuka antar siswa agar TIDAK terkesan salin-tempel/seragam.
5. DILARANG mengarang nilai, nama mata pelajaran, ekskul, atau kehadiran yang tidak tercantum di data. Jika data nilai masih kosong, tulis catatan apresiasi semangat belajar & doa motivasi yang tulus tanpa menyebut angka.
6. Format teks catatan: satu paragraf polos Bahasa Indonesia baku, TANPA bullet, TANPA markdown (** atau *), TANPA tanda kutip pembungkus, dan TANPA menyebut status kenaikan kelas.

OUTPUT WAJIB berupa JSON valid saja dengan struktur persis:
{
  "results": [
    { "nipd": "string", "catatan": "string" }
  ]
}

DATA RAPOR SISWA:
${JSON.stringify(digests)}`;
}

export async function generateCatatanWaliWithAI(params: {
  siswaList: any[];
  kelasNama?: string;
  tahunAjaran: string;
  semester: string;
  onProgress?: (info: CatatanAiProgress) => void;
  onStatusNotice?: (notice: string) => void;
}): Promise<GenerateCatatanAiResult> {
  const {
    siswaList = [],
    kelasNama = '-',
    tahunAjaran,
    semester,
    onProgress,
    onStatusNotice,
  } = params;

  if (!Array.isArray(siswaList) || siswaList.length === 0) {
    throw new Error('Tidak ada siswa yang dipilih untuk di-generate.');
  }

  const apiKey = (await fetchSchoolGeminiApiKey()) || (await getSavedGeminiApiKey());
  if (!apiKey) {
    throw new Error(
      'Google Gemini API Key sekolah belum diatur. Silakan isi API Key di menu Identitas Lembaga terlebih dahulu.'
    );
  }

  onProgress?.({
    phase: 'loading_rapor',
    processed: 0,
    total: siswaList.length,
    message: 'Membaca keseluruhan data rapor siswa...',
  });

  const context = await fetchRaporContextForCatatan(supabase, {
    siswaList,
    tahunAjaran,
    semester,
  });

  const digests = siswaList.map((siswa) =>
    buildStudentRaporDigest(siswa, {
      ...context,
      kelasNama,
      tahunAjaran,
      semester,
    })
  );

  const resultsMap = new Map<string, string>();
  let lastModel: string | null = null;
  const total = digests.length;

  for (let start = 0; start < total; start += AI_CATATAN_BATCH_SIZE) {
    const batch = digests.slice(start, start + AI_CATATAN_BATCH_SIZE);
    const batchNipds = batch.map((d) => d.nipd);

    onProgress?.({
      phase: 'generating',
      processed: start,
      total,
      message:
        total === 1
          ? `Menyusun catatan AI untuk ${batch[0].nama}...`
          : `Menyusun catatan AI (${Math.min(start + batch.length, total)} / ${total} siswa)...`,
    });

    const prompt = buildCatatanPrompt(batch);
    const { result: batchMap, model } = await callGeminiWithSmartFallback<Map<string, string>>({
      apiKey,
      timeoutMs: 60000,
      onStatusNotice,
      body: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          topP: 0.9,
          maxOutputTokens: 2048,
          responseMimeType: 'application/json',
        },
      },
      validateAndExtract: (textContent) => parseBatchCatatanResponse(textContent, batchNipds),
    });

    lastModel = model;
    batchMap.forEach((catatan, nipd) => {
      resultsMap.set(nipd, catatan);
    });

    const missedInBatch = batch.filter((d) => !resultsMap.has(d.nipd));
    if (missedInBatch.length > 0 && missedInBatch.length < batch.length) {
      await sleep(350);
      try {
        const retryPrompt = buildCatatanPrompt(missedInBatch);
        const { result: retryMap } = await callGeminiWithSmartFallback<Map<string, string>>({
          apiKey,
          timeoutMs: 45000,
          onStatusNotice,
          body: {
            contents: [{ role: 'user', parts: [{ text: retryPrompt }] }],
            generationConfig: {
              temperature: 0.65,
              maxOutputTokens: 1024,
              responseMimeType: 'application/json',
            },
          },
          validateAndExtract: (textContent) =>
            parseBatchCatatanResponse(
              textContent,
              missedInBatch.map((d) => d.nipd)
            ),
        });
        retryMap.forEach((catatan, nipd) => {
          resultsMap.set(nipd, catatan);
        });
      } catch {
        // Biarkan hasil siswa lain yang sudah berhasil tetap dipakai
      }
    }

    if (start + AI_CATATAN_BATCH_SIZE < total) {
      await sleep(350);
    }
  }

  onProgress?.({
    phase: 'done',
    processed: total,
    total,
    message: `Selesai menyusun ${resultsMap.size} catatan.`,
  });

  const failedNipds = digests.filter((d) => !resultsMap.has(d.nipd)).map((d) => d.nipd);

  return {
    resultsMap,
    generatedCount: resultsMap.size,
    failedNipds,
    model: lastModel,
  };
}
