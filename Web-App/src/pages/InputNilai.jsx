import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  Edit3,
  Check,
  RefreshCw,
  Search,
  X,
  MonitorCheck,
  Lock,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import {
  parseTingkatNumber,
  getKolomUjianAkhirLabel,
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  fetchCbtFinalScores,
  UJIAN_PRAKTIK_ALIASES,
  isUjianPraktikJenis,
  resolveMapelKkm,
  isScoreBelowKkm,
} from '../utils/nilaiHelper';

export default function InputNilai() {
  const stickyHeaderRef = useStickyPageHeader();

  const [dataKelas, setDataKelas] = useState([]);
  const [dataMapel, setDataMapel] = useState([]);
  const [rawMapels, setRawMapels] = useState([]);
  const [myPembelajaran, setMyPembelajaran] = useState([]);
  const [dataTP, setDataTP] = useState([]);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [selectedKelasJson, setSelectedKelasJson] = useState('');
  const [selectedMapelJson, setSelectedMapelJson] = useState('');

  const [dataNilai, setDataNilai] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [cbtMeta, setCbtMeta] = useState({ matchedJadwals: [], syncedCount: 0, error: null });
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncingCbt, setIsSyncingCbt] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const selectedKelasObj = useMemo(() => {
    if (!selectedKelasJson) return null;
    try {
      return JSON.parse(selectedKelasJson);
    } catch {
      return null;
    }
  }, [selectedKelasJson]);

  const selectedMapelObj = useMemo(() => {
    if (!selectedMapelJson) return null;
    try {
      return JSON.parse(selectedMapelJson);
    } catch {
      return null;
    }
  }, [selectedMapelJson]);

  const akhirLabel = useMemo(
    () => getKolomUjianAkhirLabel(filterSemester, selectedKelasObj?.tingkat, selectedKelasObj?.nama),
    [filterSemester, selectedKelasObj]
  );

  const activeKkm = useMemo(() => {
    if (!selectedMapelObj) return 75;
    const fullMapel = rawMapels.find((m) => Number(m.id) === Number(selectedMapelObj?.id));
    return resolveMapelKkm(fullMapel || selectedMapelObj);
  }, [selectedMapelObj, rawMapels]);

  useEffect(() => {
    const fetchMasterData = async () => {
      try {
        const [resKelas, resMapel] = await Promise.all([
          supabase
            .from('data_kelas')
            .select('id, nama_kelas, tingkat')
            .order('nama_kelas', { ascending: true }),
          supabase
            .from('data_mapel')
            .select('id, nama_mapel, kkm_mapel(kkm_akademik)')
            .order('urutan', { ascending: true }),
        ]);

        let kelases = resKelas.data || [];
        let mapels = resMapel.data || [];
        setRawMapels(mapels);

        const userSession = localStorage.getItem('user_guru');
        if (userSession) {
          const userObj = JSON.parse(userSession);
          if (userObj?.id) {
            const { data: pembData } = await supabase
              .from('pembelajaran')
              .select('kelas_id, mapel_id')
              .eq('guru_id', userObj.id);

            if (pembData && pembData.length > 0) {
              setMyPembelajaran(pembData);
              const myKelasIds = [...new Set(pembData.map((p) => Number(p.kelas_id)))];
              const myMapelIds = [...new Set(pembData.map((p) => Number(p.mapel_id)))];
              kelases = kelases.filter((k) => myKelasIds.includes(k.id));
              mapels = mapels.filter((m) => myMapelIds.includes(m.id));
            } else {
              kelases = [];
              mapels = [];
            }
          }
        }

        setDataKelas(kelases);
        setDataMapel(mapels);
      } catch (err) {
        console.error(err);
      }
    };
    fetchMasterData();
  }, []);

  useEffect(() => {
    if (selectedKelasObj && myPembelajaran.length > 0) {
      const allowedMapelIds = myPembelajaran
        .filter((p) => Number(p.kelas_id) === selectedKelasObj.id)
        .map((p) => Number(p.mapel_id));

      setDataMapel(rawMapels.filter((m) => allowedMapelIds.includes(m.id)));
      setSelectedMapelJson((prev) => {
        if (!prev) return prev;
        try {
          const mapelObj = JSON.parse(prev);
          return allowedMapelIds.includes(mapelObj.id) ? prev : '';
        } catch {
          return '';
        }
      });
    } else if (!selectedKelasObj && myPembelajaran.length > 0) {
      const allMyMapelIds = [...new Set(myPembelajaran.map((p) => Number(p.mapel_id)))];
      setDataMapel(rawMapels.filter((m) => allMyMapelIds.includes(m.id)));
    }
  }, [selectedKelasObj, myPembelajaran, rawMapels]);

  const resetDataState = () => {
    setDataNilai([]);
    setDataTP([]);
    setSearchQuery('');
    setCbtMeta({ matchedJadwals: [], syncedCount: 0, error: null });
  };

  const fetchSiswaDanNilai = async () => {
    if (!selectedKelasObj || !selectedMapelObj) {
      Swal.fire({
        icon: 'warning',
        title: 'Filter Belum Lengkap',
        text: 'Pilih Kelas dan Mata Pelajaran terlebih dahulu.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    const kelasObj = selectedKelasObj;
    const mapelObj = selectedMapelObj;
    const targetAkhirLabel = getKolomUjianAkhirLabel(filterSemester, kelasObj.tingkat, kelasObj.nama);
    const tingkatNumber = parseTingkatNumber(kelasObj.tingkat, kelasObj.nama);
    const tpKelasKey = String(tingkatNumber ?? kelasObj.tingkat ?? '');

    setIsLoading(true);
    setSearchQuery('');
    try {
      const [tpRes, siswaRes] = await Promise.all([
        supabase
          .from('tujuan_pembelajaran')
          .select('id, tujuan_pembelajaran')
          .eq('id_mapel', mapelObj.id)
          .eq('id_kelas', tpKelasKey)
          .eq('semester', filterSemester)
          .eq('tahun_pelajaran', filterTahun)
          .eq('status', true)
          .order('id', { ascending: true }),
        supabase
          .from('data_siswa')
          .select('id, nipd, nisn, nama')
          .eq('kelas', kelasObj.nama)
          .eq('status_keaktifan', 'Aktif')
          .order('nama', { ascending: true }),
      ]);

      if (tpRes.error) console.error('Error fetch TP:', tpRes.error);
      if (siswaRes.error) throw siswaRes.error;

      const activeTPs = tpRes.data || [];
      const allTpIds = activeTPs.map((tp) => Number(tp.id));
      const allTpIdSet = new Set(allTpIds);
      setDataTP(activeTPs);

      const siswaData = siswaRes.data || [];
      if (siswaData.length === 0) {
        resetDataState();
        Swal.fire({
          icon: 'info',
          title: 'Informasi',
          text: 'Tidak ada siswa aktif yang terdaftar di kelas ini.',
          confirmButtonColor: '#1E257F',
        });
        return;
      }

      const nipdList = siswaData.map((s) => s.nipd).filter(Boolean);
      const siswaIds = siswaData.map((s) => Number(s.id)).filter(Boolean);

      const [nilaiRes, cbtRes] = await Promise.all([
        nipdList.length > 0
          ? supabase
              .from('nilai_siswa')
              .select('*')
              .eq('tahun_ajaran', filterTahun)
              .eq('semester', filterSemester)
              .eq('id_kelas', String(kelasObj.id))
              .eq('id_mapel', String(mapelObj.id))
              .in('nipd', nipdList)
          : Promise.resolve({ data: [], error: null }),
        fetchCbtFinalScores(supabase, {
          tahunAjaran: filterTahun,
          semester: filterSemester,
          kelasObj,
          mapelObj,
          siswaIds,
          targetLabel: targetAkhirLabel,
        }),
      ]);

      if (nilaiRes.error) throw nilaiRes.error;
      const existingNilai = nilaiRes.data || [];
      const cbtScoreMap = cbtRes.scoreMap || new Map();

      let syncedCount = 0;
      const combinedData = siswaData.map((siswa, idx) => {
        const nilaiSiswa = existingNilai.filter((n) => n.nipd === siswa.nipd);
        const tugas1 = nilaiSiswa.find((n) => n.jenis_nilai === 'Tugas 1');
        const tugas2 = nilaiSiswa.find((n) => n.jenis_nilai === 'Tugas 2');
        const tugas3 = nilaiSiswa.find((n) => n.jenis_nilai === 'Tugas 3');
        const tugas4 = nilaiSiswa.find((n) => n.jenis_nilai === 'Tugas 4');
        const pts = nilaiSiswa.find((n) => n.jenis_nilai === 'PTS' || n.jenis_nilai === 'PSTS');
        const pas = nilaiSiswa.find((n) =>
          ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'].includes(n.jenis_nilai)
        );
        const praktik = nilaiSiswa.find((n) => isUjianPraktikJenis(n.jenis_nilai));

        const cbtScore = cbtScoreMap.get(Number(siswa.id)) || null;
        if (cbtScore) syncedCount += 1;

        const rawCapaian =
          tugas1?.id_tujuan_pemb ||
          tugas2?.id_tujuan_pemb ||
          tugas3?.id_tujuan_pemb ||
          tugas4?.id_tujuan_pemb ||
          pts?.id_tujuan_pemb ||
          pas?.id_tujuan_pemb ||
          praktik?.id_tujuan_pemb;

        let optimal = [];
        let peningkatan = [...allTpIds];
        if (rawCapaian) {
          try {
            const parsed = JSON.parse(rawCapaian);
            if (parsed && typeof parsed === 'object') {
              optimal = [
                ...new Set((parsed.optimal || []).map(Number).filter((id) => allTpIdSet.has(id))),
              ];
              const optimalSet = new Set(optimal);
              if (Array.isArray(parsed.peningkatan)) {
                peningkatan = [
                  ...new Set(
                    parsed.peningkatan
                      .map(Number)
                      .filter((id) => allTpIdSet.has(id) && !optimalSet.has(id))
                  ),
                ];
              } else {
                peningkatan = allTpIds.filter((id) => !optimalSet.has(id));
              }
            }
          } catch {
            // Fallback ke default peningkatan terceklis semua
          }
        }

        const resolvedPas = cbtScore
          ? String(cbtScore.nilai)
          : pas !== undefined && pas !== null
            ? String(pas.nilai_siswa)
            : '';

        const pasNeedsSave = Boolean(
          cbtScore && (!pas || Number(pas.nilai_siswa) !== Number(cbtScore.nilai))
        );

        return {
          row_key: String(siswa.id ?? siswa.nipd ?? idx),
          no_urut: idx + 1,
          id_siswa: siswa.id,
          nipd: siswa.nipd,
          nisn: siswa.nisn,
          nama_lengkap: siswa.nama,
          nilai_tugas_1: tugas1 ? String(tugas1.nilai_siswa) : '',
          nilai_tugas_2: tugas2 ? String(tugas2.nilai_siswa) : '',
          nilai_tugas_3: tugas3 ? String(tugas3.nilai_siswa) : '',
          nilai_tugas_4: tugas4 ? String(tugas4.nilai_siswa) : '',
          nilai_pts: pts ? String(pts.nilai_siswa) : '',
          nilai_pas: resolvedPas,
          nilai_praktik: praktik ? String(praktik.nilai_siswa) : '',
          existing_jenis: nilaiSiswa.map((n) => n.jenis_nilai),
          pas_from_cbt: Boolean(cbtScore),
          pas_cbt_raw: cbtScore ? cbtScore.rawNilai : null,
          pas_cbt_ujian: cbtScore ? cbtScore.namaUjian : '',
          pas_needs_save: pasNeedsSave,
          capaian_optimal: optimal,
          capaian_peningkatan: peningkatan,
        };
      });

      setCbtMeta({
        matchedJadwals: cbtRes.matchedJadwals || [],
        syncedCount,
        error: cbtRes.error || null,
      });
      setDataNilai(combinedData);
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Terjadi kesalahan saat mengambil data nilai.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSyncCbtOnly = async () => {
    if (!selectedKelasObj || !selectedMapelObj || dataNilai.length === 0) return;
    const targetAkhirLabel = getKolomUjianAkhirLabel(
      filterSemester,
      selectedKelasObj.tingkat,
      selectedKelasObj.nama
    );
    const siswaIds = dataNilai.map((s) => Number(s.id_siswa)).filter(Boolean);

    setIsSyncingCbt(true);
    try {
      const cbtRes = await fetchCbtFinalScores(supabase, {
        tahunAjaran: filterTahun,
        semester: filterSemester,
        kelasObj: selectedKelasObj,
        mapelObj: selectedMapelObj,
        siswaIds,
        targetLabel: targetAkhirLabel,
      });

      const cbtScoreMap = cbtRes.scoreMap || new Map();
      const syncedCount = dataNilai.reduce(
        (acc, item) => acc + (cbtScoreMap.has(Number(item.id_siswa)) ? 1 : 0),
        0
      );

      setDataNilai((prev) =>
        prev.map((item) => {
          const cbtScore = cbtScoreMap.get(Number(item.id_siswa)) || null;
          if (!cbtScore) return item;
          const changed = String(item.nilai_pas) !== String(cbtScore.nilai);
          return {
            ...item,
            nilai_pas: String(cbtScore.nilai),
            pas_from_cbt: true,
            pas_cbt_raw: cbtScore.rawNilai,
            pas_cbt_ujian: cbtScore.namaUjian,
            pas_needs_save: item.pas_needs_save || changed,
          };
        })
      );

      setCbtMeta({
        matchedJadwals: cbtRes.matchedJadwals || [],
        syncedCount,
        error: cbtRes.error || null,
      });

      Swal.fire({
        icon: syncedCount > 0 ? 'success' : 'info',
        title: syncedCount > 0 ? 'Sinkronisasi CBT Berhasil' : 'Belum Ada Nilai CBT',
        text:
          syncedCount > 0
            ? `${syncedCount} dari ${dataNilai.length} siswa telah diperbarui dari hasil Ujian CBT ${targetAkhirLabel}. Jangan lupa klik Simpan Nilai.`
            : `Belum ditemukan sesi Ujian CBT ${targetAkhirLabel} yang selesai untuk kelas & mapel ini.`,
        timer: 2200,
        confirmButtonColor: '#1E257F',
      });
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Sinkronisasi',
        text: err?.message || 'Gagal menyinkronkan nilai CBT.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSyncingCbt(false);
    }
  };

  const sanitizeScoreInput = (rawValue) => {
    const trimmed = String(rawValue ?? '').trim();
    if (trimmed === '') return '';
    const num = Number(trimmed);
    if (Number.isNaN(num)) return '';
    if (num < 0) return '0';
    if (num > 100) return '100';
    return trimmed;
  };

  const handleInputChange = (rowKey, field, value) => {
    const cleaned = sanitizeScoreInput(value);
    setDataNilai((prev) =>
      prev.map((item) => (item.row_key === rowKey ? { ...item, [field]: cleaned } : item))
    );
  };

  const handleCheckboxChange = (rowKey, listName, tpId, isChecked) => {
    const numTpId = Number(tpId);
    setDataNilai((prev) =>
      prev.map((item) => {
        if (item.row_key !== rowKey) return item;
        const currentOptimal = (item.capaian_optimal || []).map(Number);
        const currentPeningkatan = (item.capaian_peningkatan || []).map(Number);

        if (listName === 'capaian_optimal') {
          if (isChecked) {
            return {
              ...item,
              capaian_optimal: [...new Set([...currentOptimal, numTpId])],
              capaian_peningkatan: currentPeningkatan.filter((id) => id !== numTpId),
            };
          }
          return {
            ...item,
            capaian_optimal: currentOptimal.filter((id) => id !== numTpId),
            capaian_peningkatan: [...new Set([...currentPeningkatan, numTpId])],
          };
        }

        if (listName === 'capaian_peningkatan') {
          if (isChecked) {
            return {
              ...item,
              capaian_peningkatan: [...new Set([...currentPeningkatan, numTpId])],
              capaian_optimal: currentOptimal.filter((id) => id !== numTpId),
            };
          }
          return {
            ...item,
            capaian_peningkatan: currentPeningkatan.filter((id) => id !== numTpId),
          };
        }

        return item;
      })
    );
  };

  const handleSimpan = async () => {
    if (dataNilai.length === 0 || !selectedKelasObj || !selectedMapelObj) return;

    setIsSaving(true);
    try {
      let nik_guru = 'admin';
      try {
        const userSession = localStorage.getItem('user_guru');
        if (userSession) {
          const userObj = JSON.parse(userSession);
          nik_guru = String(
            userObj?.nik || userObj?.nuptk || userObj?.username || userObj?.id || 'admin'
          );
        }
      } catch {
        nik_guru = 'admin';
      }

      const payload = [];
      const toDeleteByNipd = [];
      const hasScore = (v) => v !== '' && v !== null && v !== undefined && !Number.isNaN(Number(v));
      const toScoreInt = (v) => {
        const num = Number(v);
        if (Number.isNaN(num)) return 0;
        return Math.min(100, Math.max(0, Math.round(num)));
      };

      const scoreFields = [
        { field: 'nilai_tugas_1', jenis: 'Tugas 1', aliases: ['Tugas 1'] },
        { field: 'nilai_tugas_2', jenis: 'Tugas 2', aliases: ['Tugas 2'] },
        { field: 'nilai_tugas_3', jenis: 'Tugas 3', aliases: ['Tugas 3'] },
        { field: 'nilai_tugas_4', jenis: 'Tugas 4', aliases: ['Tugas 4'] },
        { field: 'nilai_pts', jenis: 'PTS', aliases: ['PTS', 'PSTS'] },
        { field: 'nilai_pas', jenis: 'PAS', aliases: ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'] },
        { field: 'nilai_praktik', jenis: 'Ujian Praktik', aliases: UJIAN_PRAKTIK_ALIASES },
      ];

      dataNilai.forEach((siswa) => {
        if (!siswa.nipd) return;

        let capaianValue = null;
        if (
          dataTP.length > 0 ||
          siswa.capaian_optimal?.length ||
          siswa.capaian_peningkatan?.length
        ) {
          capaianValue = JSON.stringify({
            optimal: siswa.capaian_optimal || [],
            peningkatan: siswa.capaian_peningkatan || [],
          });
        }

        const baseRow = {
          tahun_ajaran: filterTahun,
          semester: filterSemester,
          id_kelas: String(selectedKelasObj.id),
          id_mapel: String(selectedMapelObj.id),
          nipd: siswa.nipd,
          id_tujuan_pemb: capaianValue,
          nik_guru,
        };

        const existingJenisSet = new Set(siswa.existing_jenis || []);
        const clearedJenis = [];

        scoreFields.forEach(({ field, jenis, aliases }) => {
          if (hasScore(siswa[field])) {
            payload.push({ ...baseRow, jenis_nilai: jenis, nilai_siswa: toScoreInt(siswa[field]) });
          } else {
            aliases.forEach((alias) => {
              if (existingJenisSet.has(alias)) clearedJenis.push(alias);
            });
          }
        });

        if (clearedJenis.length > 0) {
          toDeleteByNipd.push({ nipd: siswa.nipd, jenisList: [...new Set(clearedJenis)] });
        }
      });

      if (payload.length === 0 && toDeleteByNipd.length === 0) {
        Swal.fire({
          icon: 'info',
          title: 'Belum Ada Nilai',
          text: 'Masukkan minimal satu nilai siswa terlebih dahulu sebelum menyimpan.',
          confirmButtonColor: '#1E257F',
        });
        return;
      }

      if (payload.length > 0) {
        const { error } = await supabase
          .from('nilai_siswa')
          .upsert(payload, {
            onConflict: 'tahun_ajaran, semester, id_kelas, id_mapel, jenis_nilai, nipd',
          });
        if (error) throw error;
      }

      if (toDeleteByNipd.length > 0) {
        await Promise.all(
          toDeleteByNipd.map(async ({ nipd, jenisList }) => {
            const { error: delErr } = await supabase
              .from('nilai_siswa')
              .delete()
              .eq('tahun_ajaran', filterTahun)
              .eq('semester', filterSemester)
              .eq('id_kelas', String(selectedKelasObj.id))
              .eq('id_mapel', String(selectedMapelObj.id))
              .eq('nipd', nipd)
              .in('jenis_nilai', jenisList);
            if (delErr) throw delErr;
          })
        );
      }

      setDataNilai((prev) =>
        prev.map((item) => {
          const nextExisting = [];
          const nextItem = { ...item, pas_needs_save: false };
          scoreFields.forEach(({ field, jenis }) => {
            if (hasScore(item[field])) {
              nextItem[field] = String(toScoreInt(item[field]));
              nextExisting.push(jenis);
            }
          });
          nextItem.existing_jenis = nextExisting;
          return nextItem;
        })
      );

      Swal.fire({
        icon: 'success',
        title: 'Nilai Tersimpan',
        text: 'Seluruh data nilai siswa berhasil disimpan ke database.',
        timer: 1600,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: err?.message || 'Terjadi kesalahan saat menyimpan nilai.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const ranksMap = useMemo(() => {
    const map = {};
    if (dataNilai.length > 0) {
      const scoredData = dataNilai.map((item) => {
        const scores = [
          parseFloat(item.nilai_tugas_1),
          parseFloat(item.nilai_tugas_2),
          parseFloat(item.nilai_tugas_3),
          parseFloat(item.nilai_tugas_4),
          parseFloat(item.nilai_pts),
          parseFloat(item.nilai_pas),
          parseFloat(item.nilai_praktik),
        ].filter((v) => !Number.isNaN(v));

        if (scores.length === 0) {
          return { row_key: item.row_key, hasScore: false, avg: null };
        }
        const total = scores.reduce((sum, v) => sum + v, 0);
        return { row_key: item.row_key, hasScore: true, avg: total / scores.length };
      });

      const rankedOnly = scoredData.filter((sd) => sd.hasScore).sort((a, b) => b.avg - a.avg);
      let currentRank = 1;
      rankedOnly.forEach((sd, index) => {
        if (index > 0 && sd.avg < rankedOnly[index - 1].avg) {
          currentRank = index + 1;
        }
        map[sd.row_key] = { rank: currentRank, avg: sd.avg };
      });

      scoredData.forEach((sd) => {
        if (!sd.hasScore) map[sd.row_key] = { rank: null, avg: null };
      });
    }
    return map;
  }, [dataNilai]);

  const kpiStats = useMemo(() => {
    let tuntas = 0;
    let belowKkm = 0;
    dataNilai.forEach((item) => {
      const avg = ranksMap[item.row_key]?.avg;
      if (avg === null || avg === undefined) return;
      if (isScoreBelowKkm(avg, activeKkm)) belowKkm += 1;
      else tuntas += 1;
    });
    return { tuntas, belowKkm };
  }, [dataNilai, ranksMap, activeKkm]);

  const filteredDataNilai = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dataNilai;
    return dataNilai.filter(
      (item) =>
        String(item.nama_lengkap || '').toLowerCase().includes(q) ||
        String(item.nipd || '').toLowerCase().includes(q) ||
        String(item.nisn || '').toLowerCase().includes(q)
    );
  }, [dataNilai, searchQuery]);

  const unsavedCbtCount = useMemo(
    () => dataNilai.filter((item) => item.pas_from_cbt && item.pas_needs_save).length,
    [dataNilai]
  );

  return (
    <div className="min-h-full bg-bgSoft">
      {/* Sticky Page Header (Standar 4B) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Edit3 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Input Nilai Akademik
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Tugas 1–4, PSTS, {akhirLabel} (otomatis CBT), dan Ujian Praktik (opsional).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {dataNilai.length > 0 && (
              <button
                type="button"
                onClick={handleSyncCbtOnly}
                disabled={isSyncingCbt || isSaving}
                aria-busy={isSyncingCbt}
                title={`Ambil ulang nilai ${akhirLabel} terbaru dari hasil Ujian CBT`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 text-primary hover:bg-primaryContainer/60 text-xs font-bold transition disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isSyncingCbt ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isSyncingCbt ? 'Menyinkron...' : 'Sinkron CBT'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleSimpan}
              disabled={isSaving || dataNilai.length === 0}
              aria-busy={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 disabled:bg-gray-300 disabled:text-gray-500 text-white text-xs font-bold shadow-sm transition"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="w-4 h-4" aria-hidden="true" />
              )}
              <span>{isSaving ? 'Menyimpan...' : 'Simpan Nilai'}</span>
            </button>
          </div>
        </div>
      </header>

      <div className="space-y-5 pb-8">
        {/* Kartu Filter */}
        <section
          aria-label="Filter input nilai"
          className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 items-end">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="nilai-filter-tahun" className="text-xs font-bold text-gray-700">
                Tahun Pelajaran
              </label>
              <select
                id="nilai-filter-tahun"
                value={filterTahun}
                onChange={(e) => {
                  setFilterTahun(e.target.value);
                  resetDataState();
                }}
                className="min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 tabular-nums"
              >
                {tahunOptions.map((tp) => (
                  <option key={tp} value={tp}>
                    {tp}
                    {tp === defaultTahun ? ' (Berjalan)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="nilai-filter-semester" className="text-xs font-bold text-gray-700">
                Semester
              </label>
              <select
                id="nilai-filter-semester"
                value={filterSemester}
                onChange={(e) => {
                  setFilterSemester(e.target.value);
                  resetDataState();
                }}
                className="min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
              >
                <option value="Ganjil">Ganjil</option>
                <option value="Genap">Genap</option>
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="nilai-filter-kelas" className="text-xs font-bold text-gray-700">
                Kelas
              </label>
              <select
                id="nilai-filter-kelas"
                value={selectedKelasJson}
                onChange={(e) => {
                  setSelectedKelasJson(e.target.value);
                  resetDataState();
                }}
                className="min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
              >
                <option value="">-- Pilih Kelas --</option>
                {dataKelas.map((k) => (
                  <option
                    key={k.id}
                    value={JSON.stringify({ id: k.id, nama: k.nama_kelas, tingkat: k.tingkat })}
                  >
                    {k.nama_kelas}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="nilai-filter-mapel" className="text-xs font-bold text-gray-700">
                Mata Pelajaran
              </label>
              <select
                id="nilai-filter-mapel"
                value={selectedMapelJson}
                onChange={(e) => {
                  setSelectedMapelJson(e.target.value);
                  resetDataState();
                }}
                className="min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
              >
                <option value="">-- Pilih Mapel --</option>
                {dataMapel.map((m) => (
                  <option key={m.id} value={JSON.stringify({ id: m.id, nama: m.nama_mapel })}>
                    {m.nama_mapel}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <button
                type="button"
                onClick={fetchSiswaDanNilai}
                disabled={isLoading}
                aria-busy={isLoading}
                className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primaryContainer hover:bg-primary/15 text-primary text-xs sm:text-sm font-bold transition disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isLoading ? 'Memuat...' : 'Tampilkan'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* KPI Ringkas saat data termuat (Seragam Putih, Standar 4C) */}
        {dataNilai.length > 0 && (
          <section
            aria-label="Ringkasan capaian nilai"
            className="grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Total Siswa &amp; KKM
              </p>
              <p className="mt-1.5 text-2xl font-extrabold text-primary tabular-nums">
                {dataNilai.length} Siswa
              </p>
              <p className="mt-1 text-xs text-gray-600 tabular-nums">
                KKM Mapel: <strong className="text-red-700">{activeKkm}</strong> (Merah = &lt; KKM)
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Ketuntasan Rata-Rata
              </p>
              <p className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
                {kpiStats.tuntas} Tuntas
              </p>
              <p className="mt-1 text-xs text-gray-600 tabular-nums">
                {kpiStats.belowKkm > 0 ? (
                  <span className="font-semibold text-red-700">
                    {kpiStats.belowKkm} siswa di bawah KKM
                  </span>
                ) : (
                  'Belum ada rata-rata di bawah KKM'
                )}
              </p>
            </div>

            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Sinkronisasi CBT ({akhirLabel})
              </p>
              <p className="mt-1.5 text-2xl font-extrabold text-gray-900 tabular-nums">
                {cbtMeta.syncedCount} / {dataNilai.length}
              </p>
              <p className="mt-1 text-xs text-gray-600">
                {unsavedCbtCount > 0 ? (
                  <span className="font-semibold text-amber-800">
                    {unsavedCbtCount} nilai CBT belum disimpan
                  </span>
                ) : (
                  'Kolom CBT terkunci otomatis'
                )}
              </p>
            </div>
          </section>
        )}

        {/* Skeleton Loading */}
        {isLoading ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl bg-white border border-gray-200 p-5 shadow-sm space-y-3 animate-pulse"
          >
            <span className="sr-only">Memuat daftar siswa dan nilai...</span>
            <div className="h-11 bg-gray-200 rounded-xl" />
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-14 bg-gray-100 rounded-xl" />
            ))}
          </div>
        ) : dataNilai.length > 0 ? (
          /* Tabel Matriks Lebar Horizontal (Standar 4G #2: overflow-auto max-h-[68vh] + sticky thead + sticky left No & Nama) */
          <section className="rounded-2xl border border-gray-200 bg-white overflow-hidden shadow-sm">
            {/* Toolbar Pencarian & Legenda */}
            <div className="p-4 border-b border-gray-200 bg-bgSoft flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3">
              <search className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
                <div className="relative flex-1 max-w-md">
                  <Search
                    size={16}
                    aria-hidden="true"
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                  />
                  <label htmlFor="cari-siswa-nilai" className="sr-only">
                    Cari nama siswa, NIPD, atau NISN
                  </label>
                  <input
                    id="cari-siswa-nilai"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari nama siswa, NIPD, atau NISN..."
                    className="w-full min-h-[38px] pl-9 pr-8 py-1.5 bg-white border border-gray-200 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-primary focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Hapus pencarian"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 rounded"
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <span className="text-xs font-semibold text-gray-600 whitespace-nowrap tabular-nums">
                  {searchQuery
                    ? `Menampilkan ${filteredDataNilai.length} dari ${dataNilai.length} siswa`
                    : `${dataNilai.length} siswa`}
                </span>
              </search>

              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                  <span className="w-2.5 h-2.5 rounded-sm bg-red-200 border border-red-400 inline-block" />
                  <span>KKM {activeKkm} (Merah = &lt; KKM)</span>
                </span>
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primaryContainer text-primary text-xs font-bold">
                  <MonitorCheck size={14} aria-hidden="true" />
                  <span>
                    {akhirLabel} CBT: {cbtMeta.syncedCount}/{dataNilai.length}
                  </span>
                </span>
              </div>
            </div>

            {unsavedCbtCount > 0 && (
              <div
                role="status"
                className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900"
              >
                Terdapat <strong>{unsavedCbtCount} siswa</strong> dengan nilai{' '}
                <strong>{akhirLabel}</strong> terbaru dari hasil Ujian CBT yang belum disimpan ke
                Rapor. Klik <strong>Simpan Nilai</strong> di kanan atas.
              </div>
            )}

            <div
              tabIndex={0}
              role="region"
              aria-labelledby="tabel-input-nilai-caption"
              className="overflow-auto max-h-[68vh] scrollbar-custom focus-visible:outline-2 focus-visible:outline-primary"
            >
              <table className="w-full text-left border-separate border-spacing-0 whitespace-nowrap">
                <caption id="tabel-input-nilai-caption" className="sr-only">
                  Tabel input nilai {selectedMapelObj?.nama || ''} kelas{' '}
                  {selectedKelasObj?.nama || ''} semester {filterSemester} tahun pelajaran{' '}
                  {filterTahun}
                </caption>
                <thead className="sticky top-0 z-20 bg-primary text-white">
                  <tr>
                    <th
                      scope="col"
                      className="sticky left-0 z-[25] bg-primary px-3 py-3 w-12 min-w-[48px] text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40"
                    >
                      No
                    </th>
                    <th
                      scope="col"
                      className="sticky left-12 z-[25] bg-primary px-4 py-3 min-w-[200px] text-left text-[11px] font-bold uppercase tracking-wider border-b border-r border-indigo-900/40 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.2)]"
                    >
                      Nama Siswa
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-3 w-[76px] min-w-[76px] text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40"
                    >
                      Tugas 1
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-3 w-[76px] min-w-[76px] text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40"
                    >
                      Tugas 2
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-3 w-[76px] min-w-[76px] text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40"
                    >
                      Tugas 3
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-3 w-[76px] min-w-[76px] text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40"
                    >
                      Tugas 4
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-3 w-[76px] min-w-[76px] text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40"
                    >
                      PSTS
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-3 w-[76px] min-w-[76px] text-center bg-[#14195C] text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40"
                    >
                      <div className="flex flex-col items-center leading-tight">
                        <span>{akhirLabel}</span>
                        <span className="inline-flex items-center gap-0.5 text-[9px] font-extrabold tracking-wider px-1.5 py-0.5 rounded bg-secondary text-primary mt-0.5">
                          <Lock size={8} aria-hidden="true" />
                          CBT
                        </span>
                      </div>
                    </th>
                    <th
                      scope="col"
                      className="px-2 py-3 w-[76px] min-w-[76px] text-center bg-[#273096] text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40"
                      title="Opsional — kosongkan jika mata pelajaran tidak memiliki ujian praktik"
                    >
                      <div className="flex flex-col items-center leading-tight">
                        <span>Ujian</span>
                        <span>Praktik</span>
                      </div>
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 w-20 text-center bg-[#14195C] text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40"
                    >
                      Rapor
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-3 w-20 text-center bg-[#14195C] text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40"
                    >
                      Rank
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 min-w-[260px] text-left text-[11px] font-bold uppercase tracking-wider border-b border-l border-indigo-900/40"
                    >
                      TP Tercapai Optimal
                    </th>
                    <th
                      scope="col"
                      className="px-4 py-3 min-w-[260px] text-left text-[11px] font-bold uppercase tracking-wider border-b border-l border-indigo-900/40"
                    >
                      TP Perlu Peningkatan
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {filteredDataNilai.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="px-6 py-12 text-center text-gray-500">
                        <Search size={32} className="mx-auto text-gray-300 mb-2" aria-hidden="true" />
                        <p className="font-semibold text-gray-700">
                          Siswa dengan kata kunci &ldquo;{searchQuery}&rdquo; tidak ditemukan.
                        </p>
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary/90 transition"
                        >
                          <RotateCcw size={13} aria-hidden="true" />
                          <span>Reset Pencarian</span>
                        </button>
                      </td>
                    </tr>
                  ) : (
                    filteredDataNilai.map((item, rowIdx) => {
                      const rankInfo = ranksMap[item.row_key];
                      const hasAvg = rankInfo && rankInfo.avg !== null && rankInfo.avg !== undefined;
                      const avgBelowKkm = hasAvg && isScoreBelowKkm(rankInfo.avg, activeKkm);
                      const stickyBg = rowIdx % 2 === 1 ? 'bg-slate-50' : 'bg-white';
                      const scoreInputClass = (val) =>
                        isScoreBelowKkm(val, activeKkm)
                          ? 'w-full px-1 py-2 border border-red-300 bg-red-100 text-red-700 font-bold rounded-lg text-center tabular-nums focus:ring-2 focus:ring-red-400 outline-none'
                          : 'w-full px-1 py-2 border border-gray-200 bg-white rounded-lg text-center tabular-nums focus:ring-2 focus:ring-primary outline-none';
                      const pasBelowKkm = isScoreBelowKkm(item.nilai_pas, activeKkm);
                      const praktikBelowKkm = isScoreBelowKkm(item.nilai_praktik, activeKkm);

                      return (
                        <tr
                          key={item.row_key}
                          className={`${stickyBg} hover:bg-primaryContainer/20 transition-colors`}
                        >
                          <td
                            className={`sticky left-0 z-10 ${stickyBg} px-3 py-3.5 text-center text-xs font-bold text-gray-600 tabular-nums border-b border-gray-100 align-top`}
                          >
                            {item.no_urut}
                          </td>
                          <th
                            scope="row"
                            className={`sticky left-12 z-10 ${stickyBg} px-4 py-3.5 text-left font-semibold text-gray-900 border-b border-r border-gray-100 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)] align-top`}
                          >
                            <div className="truncate max-w-[190px]">{item.nama_lengkap}</div>
                            <div className="text-[11px] text-gray-500 font-normal font-mono mt-0.5">
                              {item.nisn || '-'} / {item.nipd || '-'}
                            </div>
                          </th>

                          {['nilai_tugas_1', 'nilai_tugas_2', 'nilai_tugas_3', 'nilai_tugas_4', 'nilai_pts'].map(
                            (fieldKey, colIdx) => (
                              <td
                                key={fieldKey}
                                className="px-2 py-3.5 align-top border-b border-gray-100"
                              >
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min="0"
                                  max="100"
                                  aria-label={`${
                                    colIdx < 4 ? `Tugas ${colIdx + 1}` : 'PSTS'
                                  } ${item.nama_lengkap}`}
                                  value={item[fieldKey]}
                                  onWheel={(e) => e.currentTarget.blur()}
                                  onChange={(e) =>
                                    handleInputChange(item.row_key, fieldKey, e.target.value)
                                  }
                                  className={scoreInputClass(item[fieldKey])}
                                />
                              </td>
                            )
                          )}

                          {/* Kolom Ujian Akhir CBT (Terkunci, lebar sama 76px) */}
                          <td className="px-2 py-3.5 align-top bg-primaryContainer/30 border-b border-gray-100">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              aria-label={`${akhirLabel} CBT ${item.nama_lengkap}`}
                              value={item.nilai_pas}
                              readOnly
                              tabIndex={-1}
                              placeholder="-"
                              title={
                                item.pas_from_cbt
                                  ? `Terkunci • Otomatis dari Ujian CBT (${item.pas_cbt_ujian} • Skor asli: ${item.pas_cbt_raw})`
                                  : `Terkunci • Nilai ${akhirLabel} terisi otomatis dari hasil Ujian CBT`
                              }
                              onFocus={(e) => e.currentTarget.blur()}
                              onWheel={(e) => e.currentTarget.blur()}
                              className={`w-full px-1 py-2 border rounded-lg text-center tabular-nums outline-none cursor-not-allowed select-none ${
                                pasBelowKkm
                                  ? 'bg-red-100 border-red-300 text-red-700 font-bold'
                                  : item.nilai_pas !== ''
                                    ? 'bg-primaryContainer border-primary/25 text-primary font-bold'
                                    : 'bg-gray-100 border-gray-200 text-gray-400'
                              }`}
                            />
                            {item.pas_from_cbt && (
                              <div
                                className={`text-[10px] font-bold text-center mt-1 ${
                                  pasBelowKkm ? 'text-red-700' : 'text-primary'
                                }`}
                              >
                                CBT
                                {item.pas_cbt_raw !== null &&
                                Number(item.pas_cbt_raw) !== Number(item.nilai_pas)
                                  ? ` (${item.pas_cbt_raw})`
                                  : ''}
                              </div>
                            )}
                          </td>

                          {/* Kolom Ujian Praktik (Opsional, lebar sama 76px) */}
                          <td className="px-2 py-3.5 align-top bg-emerald-50/30 border-b border-gray-100">
                            <input
                              type="number"
                              inputMode="numeric"
                              min="0"
                              max="100"
                              aria-label={`Ujian Praktik ${item.nama_lengkap}`}
                              value={item.nilai_praktik}
                              placeholder="-"
                              title="Nilai Ujian Praktik (opsional — kosongkan jika mata pelajaran tidak memiliki ujian praktik)"
                              onWheel={(e) => e.currentTarget.blur()}
                              onChange={(e) =>
                                handleInputChange(item.row_key, 'nilai_praktik', e.target.value)
                              }
                              className={`w-full px-1 py-2 border rounded-lg text-center tabular-nums outline-none ${
                                praktikBelowKkm
                                  ? 'border-red-300 bg-red-100 text-red-700 font-bold focus:ring-2 focus:ring-red-400'
                                  : 'border-emerald-200 bg-white focus:ring-2 focus:ring-emerald-500'
                              }`}
                            />
                          </td>

                          <td className="px-3 py-3.5 align-top text-center border-b border-gray-100">
                            <span
                              title={
                                hasAvg
                                  ? `KKM: ${activeKkm}${avgBelowKkm ? ' (Belum mencapai KKM)' : ' (Tuntas)'}`
                                  : undefined
                              }
                              className={
                                avgBelowKkm
                                  ? 'inline-block px-2.5 py-1 rounded-lg bg-red-100 border border-red-300 font-extrabold text-sm text-red-700 tabular-nums'
                                  : 'inline-block px-2.5 py-1 font-extrabold text-base text-primary tabular-nums'
                              }
                            >
                              {hasAvg ? rankInfo.avg.toFixed(1) : '-'}
                            </span>
                          </td>

                          <td className="px-3 py-3.5 align-top text-center border-b border-gray-100">
                            <span className="inline-block py-1 font-extrabold text-base text-emerald-700 tabular-nums">
                              {rankInfo?.rank ?? '-'}
                            </span>
                          </td>

                          <td className="px-4 py-3.5 align-top border-b border-l border-gray-100 whitespace-normal">
                            {dataTP.map((tp) => (
                              <label
                                key={tp.id}
                                className="flex items-start gap-2 mb-2.5 text-xs text-gray-700 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={item.capaian_optimal?.includes(Number(tp.id))}
                                  onChange={(e) =>
                                    handleCheckboxChange(
                                      item.row_key,
                                      'capaian_optimal',
                                      tp.id,
                                      e.target.checked
                                    )
                                  }
                                  className="smp-switch-input mt-0.5 rounded w-4 h-4 shrink-0"
                                />
                                <span className="leading-snug flex-1">
                                  {tp.tujuan_pembelajaran}
                                </span>
                              </label>
                            ))}
                            {dataTP.length === 0 && (
                              <span className="text-xs text-gray-400 italic">TP belum diatur</span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 align-top border-b border-l border-gray-100 whitespace-normal">
                            {dataTP.map((tp) => (
                              <label
                                key={tp.id}
                                className="flex items-start gap-2 mb-2.5 text-xs text-gray-700 cursor-pointer"
                              >
                                <input
                                  type="checkbox"
                                  checked={item.capaian_peningkatan?.includes(Number(tp.id))}
                                  onChange={(e) =>
                                    handleCheckboxChange(
                                      item.row_key,
                                      'capaian_peningkatan',
                                      tp.id,
                                      e.target.checked
                                    )
                                  }
                                  className="mt-0.5 accent-red-600 rounded w-4 h-4 shrink-0 cursor-pointer"
                                />
                                <span className="leading-snug flex-1">
                                  {tp.tujuan_pembelajaran}
                                </span>
                              </label>
                            ))}
                            {dataTP.length === 0 && (
                              <span className="text-xs text-gray-400 italic">TP belum diatur</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <div className="rounded-2xl bg-white border border-gray-200 p-14 text-center shadow-sm">
            <Edit3 className="w-11 h-11 text-gray-300 mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm sm:text-base font-bold text-gray-800">
              Pilih Kelas dan Mata Pelajaran
            </p>
            <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-md mx-auto">
              Tentukan Tahun Pelajaran, Semester, Kelas, dan Mata Pelajaran lalu klik{' '}
              <strong>Tampilkan</strong> untuk mulai mengisi nilai.
            </p>
          </div>
        )}
      </div>

      {/* Centered Floating Overlay saat Simpan Massal Nilai (Standar 4F) */}
      {isSaving && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl px-6 py-5 max-w-xs w-full text-center space-y-2.5">
            <Loader2 className="w-7 h-7 text-primary animate-spin mx-auto" aria-hidden="true" />
            <p className="text-sm font-bold text-gray-900">Menyimpan Nilai Siswa</p>
            <p className="text-xs text-gray-600">
              Mohon tunggu, data nilai sedang disinkronkan ke database...
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
