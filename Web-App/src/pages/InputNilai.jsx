import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import { Edit3, Check, RefreshCw, Search, X, MonitorCheck, Lock } from 'lucide-react';
import Swal from 'sweetalert2';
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
  const [dataKelas, setDataKelas] = useState([]);
  const [dataMapel, setDataMapel] = useState([]);
  const [rawMapels, setRawMapels] = useState([]); // Simpan semua mapel
  const [myPembelajaran, setMyPembelajaran] = useState([]); // Simpan relasi kelas <-> mapel guru

  const [dataTP, setDataTP] = useState([]); // State untuk Tujuan Pembelajaran

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);

  // Kita simpan string JSON agar bisa mendapat ID dan NAMA sekaligus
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

  const akhirLabel = useMemo(
    () => getKolomUjianAkhirLabel(filterSemester, selectedKelasObj?.tingkat, selectedKelasObj?.nama),
    [filterSemester, selectedKelasObj]
  );

  const activeKkm = useMemo(() => {
    if (!selectedMapelJson) return 75;
    try {
      const parsed = JSON.parse(selectedMapelJson);
      const fullMapel = rawMapels.find(m => Number(m.id) === Number(parsed?.id));
      return resolveMapelKkm(fullMapel || parsed);
    } catch {
      return 75;
    }
  }, [selectedMapelJson, rawMapels]);

  useEffect(() => {
    const fetchMasterData = async () => {
      try {
        const [resKelas, resMapel] = await Promise.all([
          supabase.from('data_kelas').select('id, nama_kelas, tingkat').order('nama_kelas', { ascending: true }),
          supabase.from('data_mapel').select('id, nama_mapel, kkm_mapel(kkm_akademik)').order('urutan', { ascending: true })
        ]);

        let kelases = resKelas.data || [];
        let mapels = resMapel.data || [];
        setRawMapels(mapels); // Simpan aslinya

        // Filter Kelas dan Mapel berdasarkan Guru yang login dari tabel `pembelajaran`
        const userSession = localStorage.getItem('user_guru');
        if (userSession) {
          const userObj = JSON.parse(userSession);
          if (userObj && userObj.id) {
            // Mengambil dari tabel pembelajaran (Atur Pembelajaran)
            const { data: pembData } = await supabase
              .from('pembelajaran')
              .select('kelas_id, mapel_id')
              .eq('guru_id', userObj.id);

            if (pembData && pembData.length > 0) {
              setMyPembelajaran(pembData);
              const myKelasIds = [...new Set(pembData.map(p => Number(p.kelas_id)))];
              const myMapelIds = [...new Set(pembData.map(p => Number(p.mapel_id)))];
              
              kelases = kelases.filter(k => myKelasIds.includes(k.id));
              mapels = mapels.filter(m => myMapelIds.includes(m.id));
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

  // Filter dinamis: Jika kelas dipilih, hanya tampilkan mapel yang diajar di kelas tersebut
  useEffect(() => {
    if (selectedKelasJson && myPembelajaran.length > 0) {
      const kelasObj = JSON.parse(selectedKelasJson);
      const allowedMapelIds = myPembelajaran
        .filter(p => Number(p.kelas_id) === kelasObj.id)
        .map(p => Number(p.mapel_id));

      setDataMapel(rawMapels.filter(m => allowedMapelIds.includes(m.id)));

      // Reset pilihan mapel jika mapel yg dipilih sebelumnya tidak ada di kelas ini
      setSelectedMapelJson(prev => {
        if (!prev) return prev;
        try {
          const mapelObj = JSON.parse(prev);
          return allowedMapelIds.includes(mapelObj.id) ? prev : '';
        } catch {
          return '';
        }
      });
    } else if (!selectedKelasJson && myPembelajaran.length > 0) {
      // Jika tidak ada kelas dipilih, kembalikan ke semua mapel yang diajar guru
      const allMyMapelIds = [...new Set(myPembelajaran.map(p => Number(p.mapel_id)))];
      setDataMapel(rawMapels.filter(m => allMyMapelIds.includes(m.id)));
    }
  }, [selectedKelasJson, myPembelajaran, rawMapels]);

  const resetDataState = () => {
    setDataNilai([]);
    setDataTP([]);
    setSearchQuery('');
    setCbtMeta({ matchedJadwals: [], syncedCount: 0, error: null });
  };

  const fetchSiswaDanNilai = async () => {
    if (!selectedKelasJson || !selectedMapelJson) {
      Swal.fire({ icon: 'warning', title: 'Perhatian', text: 'Pilih Kelas dan Mata Pelajaran terlebih dahulu!' });
      return;
    }

    const kelasObj = JSON.parse(selectedKelasJson);
    const mapelObj = JSON.parse(selectedMapelJson);
    const targetAkhirLabel = getKolomUjianAkhirLabel(filterSemester, kelasObj.tingkat, kelasObj.nama);
    const tingkatNumber = parseTingkatNumber(kelasObj.tingkat, kelasObj.nama);
    const tpKelasKey = String(tingkatNumber ?? kelasObj.tingkat ?? '');

    setIsLoading(true);
    setSearchQuery('');
    try {
      // 1. Ambil Tujuan Pembelajaran (Capaian TP) untuk dropdown berdasarkan Mapel & Kelas
      const { data: tpData, error: tpError } = await supabase
        .from('tujuan_pembelajaran')
        .select('id, tujuan_pembelajaran')
        .eq('id_mapel', mapelObj.id)
        .eq('id_kelas', tpKelasKey)
        .eq('semester', filterSemester)
        .eq('tahun_pelajaran', filterTahun)
        .eq('status', true)
        .order('id', { ascending: true });

      if (tpError) console.error('Error fetch TP:', tpError);
      const activeTPs = tpData || [];
      const allTpIds = activeTPs.map(tp => Number(tp.id));
      const allTpIdSet = new Set(allTpIds);
      setDataTP(activeTPs);

      // 2. Ambil data siswa di kelas tersebut (berdasarkan nama kelas karena di data_siswa simpannya string)
      const { data: siswaData, error: siswaError } = await supabase
        .from('data_siswa')
        .select('id, nipd, nisn, nama')
        .eq('kelas', kelasObj.nama)
        .eq('status_keaktifan', 'Aktif')
        .order('nama', { ascending: true });

      if (siswaError) throw siswaError;

      if (!siswaData || siswaData.length === 0) {
        resetDataState();
        Swal.fire('Info', 'Tidak ada siswa yang terdaftar di kelas ini.', 'info');
        return;
      }

      // 3. Ambil nilai tersimpan di nilai_siswa DAN hasil nilai Ujian CBT (kolom terakhir) secara paralel
      const nipdList = siswaData.map(s => s.nipd).filter(Boolean);
      const siswaIds = siswaData.map(s => Number(s.id)).filter(Boolean);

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

      // 4. Gabungkan data siswa + nilai_siswa + nilai CBT untuk kolom terakhir
      let syncedCount = 0;
      const combinedData = siswaData.map((siswa, idx) => {
        const nilaiSiswa = existingNilai.filter(n => n.nipd === siswa.nipd);
        const tugas1 = nilaiSiswa.find(n => n.jenis_nilai === 'Tugas 1');
        const tugas2 = nilaiSiswa.find(n => n.jenis_nilai === 'Tugas 2');
        const tugas3 = nilaiSiswa.find(n => n.jenis_nilai === 'Tugas 3');
        const tugas4 = nilaiSiswa.find(n => n.jenis_nilai === 'Tugas 4');
        const pts = nilaiSiswa.find(n => n.jenis_nilai === 'PTS' || n.jenis_nilai === 'PSTS');
        const pas = nilaiSiswa.find(n => ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'].includes(n.jenis_nilai));
        const praktik = nilaiSiswa.find(n => isUjianPraktikJenis(n.jenis_nilai));

        const cbtScore = cbtScoreMap.get(Number(siswa.id)) || null;
        if (cbtScore) syncedCount += 1;

        // Ambil id_tujuan_pemb dari salah satu row jika sudah pernah diisi
        const rawCapaian =
          tugas1?.id_tujuan_pemb ||
          tugas2?.id_tujuan_pemb ||
          tugas3?.id_tujuan_pemb ||
          tugas4?.id_tujuan_pemb ||
          pts?.id_tujuan_pemb ||
          pas?.id_tujuan_pemb ||
          praktik?.id_tujuan_pemb;

        // Default: kolom TP yang Perlu Peningkatan terceklis semua;
        // TP yang sudah terceklis di TP Tercapai otomatis tidak terceklis di TP yang Perlu Peningkatan.
        let optimal = [];
        let peningkatan = [...allTpIds];
        if (rawCapaian) {
          try {
            const parsed = JSON.parse(rawCapaian);
            if (parsed && typeof parsed === 'object') {
              optimal = [...new Set((parsed.optimal || []).map(Number).filter(id => allTpIdSet.has(id)))];
              const optimalSet = new Set(optimal);
              if (Array.isArray(parsed.peningkatan)) {
                peningkatan = [
                  ...new Set(
                    parsed.peningkatan
                      .map(Number)
                      .filter(id => allTpIdSet.has(id) && !optimalSet.has(id))
                  ),
                ];
              } else {
                peningkatan = allTpIds.filter(id => !optimalSet.has(id));
              }
            }
          } catch {
            // Fallback bila data lama bukan JSON -> gunakan default peningkatan terceklis semua
          }
        }

        const resolvedPas = cbtScore
          ? String(cbtScore.nilai)
          : (pas !== undefined && pas !== null ? String(pas.nilai_siswa) : '');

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
          existing_jenis: nilaiSiswa.map(n => n.jenis_nilai),
          pas_from_cbt: Boolean(cbtScore),
          pas_cbt_raw: cbtScore ? cbtScore.rawNilai : null,
          pas_cbt_ujian: cbtScore ? cbtScore.namaUjian : '',
          pas_needs_save: pasNeedsSave,
          capaian_optimal: optimal,
          capaian_peningkatan: peningkatan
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
      Swal.fire('Error', `Gagal memuat data. Detail: ${err.message || JSON.stringify(err)}`, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSyncCbtOnly = async () => {
    if (!selectedKelasJson || !selectedMapelJson || dataNilai.length === 0) return;
    const kelasObj = JSON.parse(selectedKelasJson);
    const mapelObj = JSON.parse(selectedMapelJson);
    const targetAkhirLabel = getKolomUjianAkhirLabel(filterSemester, kelasObj.tingkat, kelasObj.nama);
    const siswaIds = dataNilai.map(s => Number(s.id_siswa)).filter(Boolean);

    setIsSyncingCbt(true);
    try {
      const cbtRes = await fetchCbtFinalScores(supabase, {
        tahunAjaran: filterTahun,
        semester: filterSemester,
        kelasObj,
        mapelObj,
        siswaIds,
        targetLabel: targetAkhirLabel,
      });

      const cbtScoreMap = cbtRes.scoreMap || new Map();
      // Hitung syncedCount di luar state updater agar tidak terpengaruh batching async React 18
      const syncedCount = dataNilai.reduce(
        (acc, item) => acc + (cbtScoreMap.has(Number(item.id_siswa)) ? 1 : 0),
        0
      );

      setDataNilai(prev =>
        prev.map(item => {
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
      });
    } catch (err) {
      console.error(err);
      Swal.fire('Error', `Gagal menyinkronkan nilai CBT: ${err.message}`, 'error');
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
    setDataNilai(prev =>
      prev.map(item => (item.row_key === rowKey ? { ...item, [field]: cleaned } : item))
    );
  };

  const handleCheckboxChange = (rowKey, listName, tpId, isChecked) => {
    const numTpId = Number(tpId);
    setDataNilai(prev =>
      prev.map(item => {
        if (item.row_key !== rowKey) return item;
        const currentOptimal = (item.capaian_optimal || []).map(Number);
        const currentPeningkatan = (item.capaian_peningkatan || []).map(Number);

        if (listName === 'capaian_optimal') {
          if (isChecked) {
            // Ceklis di TP Tercapai -> otomatis hapus ceklis TP yang sama di TP yang Perlu Peningkatan
            return {
              ...item,
              capaian_optimal: [...new Set([...currentOptimal, numTpId])],
              capaian_peningkatan: currentPeningkatan.filter(id => id !== numTpId),
            };
          }
          // Batal ceklis di TP Tercapai -> kembalikan ke TP yang Perlu Peningkatan (konsisten dengan default)
          return {
            ...item,
            capaian_optimal: currentOptimal.filter(id => id !== numTpId),
            capaian_peningkatan: [...new Set([...currentPeningkatan, numTpId])],
          };
        }

        if (listName === 'capaian_peningkatan') {
          if (isChecked) {
            // Ceklis di TP yang Perlu Peningkatan -> pastikan TP yang sama tidak terceklis di TP Tercapai
            return {
              ...item,
              capaian_peningkatan: [...new Set([...currentPeningkatan, numTpId])],
              capaian_optimal: currentOptimal.filter(id => id !== numTpId),
            };
          }
          // Guru tetap dapat menghapus centang secara manual di kolom TP yang Perlu Peningkatan
          return {
            ...item,
            capaian_peningkatan: currentPeningkatan.filter(id => id !== numTpId),
          };
        }

        return item;
      })
    );
  };

  const handleSimpan = async () => {
    if (dataNilai.length === 0) return;

    setIsSaving(true);
    try {
      const kelasObj = JSON.parse(selectedKelasJson);
      const mapelObj = JSON.parse(selectedMapelJson);

      let nik_guru = 'admin';
      try {
        const userSession = localStorage.getItem('user_guru');
        if (userSession) {
          const userObj = JSON.parse(userSession);
          nik_guru = String(userObj?.nik || userObj?.nuptk || userObj?.username || userObj?.id || 'admin');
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

      dataNilai.forEach(siswa => {
        if (!siswa.nipd) return;

        let capaianValue = null;
        if (dataTP.length > 0 || siswa.capaian_optimal?.length || siswa.capaian_peningkatan?.length) {
          capaianValue = JSON.stringify({
            optimal: siswa.capaian_optimal || [],
            peningkatan: siswa.capaian_peningkatan || [],
          });
        }

        const baseRow = {
          tahun_ajaran: filterTahun,
          semester: filterSemester,
          id_kelas: String(kelasObj.id),
          id_mapel: String(mapelObj.id),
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
            aliases.forEach(alias => {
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
        });
        return;
      }

      if (payload.length > 0) {
        const { error } = await supabase
          .from('nilai_siswa')
          .upsert(payload, { onConflict: 'tahun_ajaran, semester, id_kelas, id_mapel, jenis_nilai, nipd' });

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
              .eq('id_kelas', String(kelasObj.id))
              .eq('id_mapel', String(mapelObj.id))
              .eq('nipd', nipd)
              .in('jenis_nilai', jenisList);
            if (delErr) throw delErr;
          })
        );
      }

      // Sinkronkan state lokal dengan angka yang tersimpan & tandai sudah tersimpan
      setDataNilai(prev =>
        prev.map(item => {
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

      Swal.fire({ icon: 'success', title: 'Berhasil', text: 'Data nilai berhasil disimpan ke database.', timer: 1500 });
    } catch (err) {
      console.error(err);
      Swal.fire('Error', `Gagal menyimpan nilai: ${err.message}`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Hitung Peringkat secara dinamis dari SELURUH siswa di kelas (tidak terpengaruh filter pencarian)
  const ranksMap = useMemo(() => {
    const map = {};
    if (dataNilai.length > 0) {
      const scoredData = dataNilai.map(item => {
        const scores = [
          parseFloat(item.nilai_tugas_1), parseFloat(item.nilai_tugas_2),
          parseFloat(item.nilai_tugas_3), parseFloat(item.nilai_tugas_4),
          parseFloat(item.nilai_pts), parseFloat(item.nilai_pas),
          parseFloat(item.nilai_praktik)
        ].filter(v => !isNaN(v));

        if (scores.length === 0) {
          return { row_key: item.row_key, hasScore: false, avg: null };
        }
        const total = scores.reduce((sum, v) => sum + v, 0);
        const avg = total / scores.length;
        return { row_key: item.row_key, hasScore: true, avg };
      });

      const rankedOnly = scoredData
        .filter(sd => sd.hasScore)
        .sort((a, b) => b.avg - a.avg);

      let currentRank = 1;
      rankedOnly.forEach((sd, index) => {
        if (index > 0 && sd.avg < rankedOnly[index - 1].avg) {
          currentRank = index + 1;
        }
        map[sd.row_key] = { rank: currentRank, avg: sd.avg };
      });

      scoredData.forEach(sd => {
        if (!sd.hasScore) {
          map[sd.row_key] = { rank: null, avg: null };
        }
      });
    }
    return map;
  }, [dataNilai]);

  const filteredDataNilai = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dataNilai;
    return dataNilai.filter(item =>
      String(item.nama_lengkap || '').toLowerCase().includes(q) ||
      String(item.nipd || '').toLowerCase().includes(q) ||
      String(item.nisn || '').toLowerCase().includes(q)
    );
  }, [dataNilai, searchQuery]);

  const unsavedCbtCount = useMemo(
    () => dataNilai.filter(item => item.pas_from_cbt && item.pas_needs_save).length,
    [dataNilai]
  );

  return (
    <div>
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
        <div>
          <h2 className="text-2xl font-bold text-primary flex items-center gap-2">
            <Edit3 className="text-primary" /> Input Nilai Akademik
          </h2>
          <p className="text-gray-500 text-sm mt-1">
            Masukkan nilai Tugas 1–4, PSTS, {akhirLabel} (otomatis dari hasil Ujian CBT), dan Ujian Praktik (opsional) per mata pelajaran.
          </p>
        </div>
        <div className="flex gap-2">
          <button 
            onClick={handleSimpan} 
            disabled={isSaving || dataNilai.length === 0}
            className="bg-primary hover:bg-blue-900 disabled:bg-gray-400 text-white px-4 py-2 rounded-lg font-semibold shadow-sm transition flex items-center gap-2 text-sm"
          >
            {isSaving ? 'Menyimpan...' : <><Check size={16} /> Simpan Nilai</>}
          </button>
        </div>
      </div>

      <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 mb-6 flex flex-wrap gap-4 items-end">
        
        <div className="flex-1 min-w-[120px]">
          <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Tahun Pelajaran</label>
          <select 
            value={filterTahun} onChange={e => { setFilterTahun(e.target.value); resetDataState(); }}
            className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-accent outline-none text-sm font-semibold"
          >
            {tahunOptions.map(tp => (
              <option key={tp} value={tp}>{tp}</option>
            ))}
          </select>
        </div>

        <div className="flex-1 min-w-[120px]">
          <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Semester</label>
          <select 
            value={filterSemester} onChange={e => { setFilterSemester(e.target.value); resetDataState(); }}
            className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-accent outline-none text-sm font-semibold"
          >
            <option value="Ganjil">Ganjil</option>
            <option value="Genap">Genap</option>
          </select>
        </div>

        <div className="flex-1 min-w-[150px]">
          <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Kelas</label>
          <select 
            className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-accent outline-none text-sm font-semibold"
            value={selectedKelasJson}
            onChange={(e) => { setSelectedKelasJson(e.target.value); resetDataState(); }}
          >
            <option value="">-- Pilih Kelas --</option>
            {dataKelas.map((k, idx) => (
              <option key={idx} value={JSON.stringify({id: k.id, nama: k.nama_kelas, tingkat: k.tingkat})}>
                {k.nama_kelas}
              </option>
            ))}
          </select>
        </div>
        
        <div className="flex-1 min-w-[150px]">
          <label className="block text-xs font-bold text-gray-500 uppercase mb-1">Mata Pelajaran</label>
          <select 
            className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-accent outline-none text-sm font-semibold"
            value={selectedMapelJson}
            onChange={(e) => { setSelectedMapelJson(e.target.value); resetDataState(); }}
          >
            <option value="">-- Pilih Mapel --</option>
            {dataMapel.map((m, idx) => (
              <option key={idx} value={JSON.stringify({id: m.id, nama: m.nama_mapel})}>
                {m.nama_mapel}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-none">
          <button onClick={fetchSiswaDanNilai} disabled={isLoading} className="bg-blue-100 hover:bg-blue-200 text-blue-700 px-6 py-2.5 rounded-lg font-bold transition flex items-center gap-2 text-sm h-[42px]">
            <RefreshCw size={16} className={isLoading ? "animate-spin" : ""} /> Tampilkan
          </button>
        </div>
      </div>

      {dataNilai.length > 0 ? (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          {/* Toolbar: Search Bar + Info Sinkronisasi CBT */}
          <div className="p-4 border-b border-gray-100 flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3 bg-gray-50/60">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1">
              <div className="relative flex-1 max-w-md">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama siswa, NIPD, atau NISN..."
                  className="w-full pl-10 pr-9 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:ring-2 focus:ring-primary/30 focus:border-primary outline-none transition"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    title="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 rounded"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
              <span className="text-xs font-medium text-gray-500 whitespace-nowrap">
                {searchQuery
                  ? `Menampilkan ${filteredDataNilai.length} dari ${dataNilai.length} siswa`
                  : `Total ${dataNilai.length} siswa`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                <span className="w-2.5 h-2.5 rounded-sm bg-red-200 border border-red-400 inline-block" />
                <span>KKM {activeKkm} (Merah = &lt; KKM)</span>
              </div>
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 border border-indigo-100 text-xs font-semibold text-[#1E257F]">
                <MonitorCheck size={14} />
                <span>
                  {akhirLabel} CBT: {cbtMeta.syncedCount}/{dataNilai.length} siswa
                </span>
              </div>
              <button
                type="button"
                onClick={handleSyncCbtOnly}
                disabled={isSyncingCbt}
                title={`Ambil ulang nilai ${akhirLabel} terbaru dari hasil Ujian CBT`}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-indigo-50 border border-indigo-200 text-[#1E257F] text-xs font-bold transition flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw size={13} className={isSyncingCbt ? 'animate-spin' : ''} />
                Sinkron CBT
              </button>
            </div>
          </div>

          {unsavedCbtCount > 0 && (
            <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-100 text-xs text-amber-800 flex items-center justify-between gap-2">
              <span>
                Terdapat <strong>{unsavedCbtCount} siswa</strong> dengan nilai <strong>{akhirLabel}</strong> terbaru dari hasil Ujian CBT yang belum disimpan ke Rapor. Klik <strong>Simpan Nilai</strong> untuk menyimpannya.
              </span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead className="bg-gray-50 text-gray-600 uppercase text-xs font-bold border-b border-gray-100">
                <tr>
                  <th className="px-4 py-4 w-10 text-center">No</th>
                  <th className="px-4 py-4 min-w-[200px]">Nama Siswa</th>
                  <th className="px-2 py-4 w-[76px] min-w-[76px] text-center">Tugas 1</th>
                  <th className="px-2 py-4 w-[76px] min-w-[76px] text-center">Tugas 2</th>
                  <th className="px-2 py-4 w-[76px] min-w-[76px] text-center">Tugas 3</th>
                  <th className="px-2 py-4 w-[76px] min-w-[76px] text-center">Tugas 4</th>
                  <th className="px-2 py-4 w-[76px] min-w-[76px] text-center">PSTS</th>
                  <th className="px-2 py-4 w-[76px] min-w-[76px] text-center bg-indigo-50/70 text-[#1E257F]">
                    <div className="flex flex-col items-center leading-tight">
                      <span>{akhirLabel}</span>
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-extrabold tracking-wider px-1.5 py-0.5 rounded bg-[#1E257F] text-white mt-0.5">
                        <Lock size={8} />
                        CBT
                      </span>
                    </div>
                  </th>
                  <th
                    className="px-2 py-4 w-[76px] min-w-[76px] text-center bg-emerald-50/70 text-emerald-800"
                    title="Opsional — kosongkan jika mata pelajaran tidak memiliki ujian praktik"
                  >
                    <div className="flex flex-col items-center leading-tight">
                      <span>Ujian</span>
                      <span>Praktik</span>
                    </div>
                  </th>
                  <th className="px-4 py-4 w-20 text-center text-blue-700">Rapor</th>
                  <th className="px-4 py-4 w-20 text-center text-primary">Peringkat</th>
                  <th className="px-4 py-4 min-w-[250px] border-l border-gray-100 bg-blue-50/50">TP Tercapai dengan Optimal</th>
                  <th className="px-4 py-4 min-w-[250px] border-l border-gray-100 bg-red-50/50">TP yang Perlu Peningkatan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {filteredDataNilai.length === 0 ? (
                  <tr>
                    <td colSpan={13} className="px-6 py-12 text-center text-gray-500">
                      <Search size={32} className="mx-auto text-gray-300 mb-2" />
                      <p className="font-semibold text-gray-700">
                        Siswa dengan kata kunci &ldquo;{searchQuery}&rdquo; tidak ditemukan.
                      </p>
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="mt-3 px-4 py-1.5 rounded-lg bg-primary text-white text-xs font-semibold hover:bg-blue-900 transition"
                      >
                        Reset Pencarian
                      </button>
                    </td>
                  </tr>
                ) : (
                  filteredDataNilai.map((item) => {
                    const rankInfo = ranksMap[item.row_key];
                    const hasAvg = rankInfo && rankInfo.avg !== null && rankInfo.avg !== undefined;
                    const avgBelowKkm = hasAvg && isScoreBelowKkm(rankInfo.avg, activeKkm);
                    const scoreInputClass = (val) =>
                      isScoreBelowKkm(val, activeKkm)
                        ? 'w-full px-1 py-2 border border-red-300 bg-red-100 text-red-700 font-bold rounded-lg text-center focus:ring-2 focus:ring-red-400 outline-none'
                        : 'w-full px-1 py-2 border rounded-lg text-center focus:ring-2 focus:ring-primary outline-none';
                    const pasBelowKkm = isScoreBelowKkm(item.nilai_pas, activeKkm);
                    const praktikBelowKkm = isScoreBelowKkm(item.nilai_praktik, activeKkm);
                    return (
                    <tr key={item.row_key} className="hover:bg-gray-50 transition border-b border-gray-100">
                      <td className="px-4 py-4 text-center text-gray-500 align-top">{item.no_urut}</td>
                      <td className="px-4 py-4 font-semibold text-gray-800 align-top">
                        {item.nama_lengkap} <br/><span className="text-xs text-gray-400 font-normal">{item.nisn || '-'} / {item.nipd || '-'}</span>
                      </td>
                      <td className="px-2 py-4 align-top">
                        <input 
                          type="number" 
                          min="0" max="100"
                          value={item.nilai_tugas_1} 
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) => handleInputChange(item.row_key, 'nilai_tugas_1', e.target.value)}
                          className={scoreInputClass(item.nilai_tugas_1)} 
                        />
                      </td>
                      <td className="px-2 py-4 align-top">
                        <input 
                          type="number" 
                          min="0" max="100"
                          value={item.nilai_tugas_2} 
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) => handleInputChange(item.row_key, 'nilai_tugas_2', e.target.value)}
                          className={scoreInputClass(item.nilai_tugas_2)} 
                        />
                      </td>
                      <td className="px-2 py-4 align-top">
                        <input 
                          type="number" 
                          min="0" max="100"
                          value={item.nilai_tugas_3} 
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) => handleInputChange(item.row_key, 'nilai_tugas_3', e.target.value)}
                          className={scoreInputClass(item.nilai_tugas_3)} 
                        />
                      </td>
                      <td className="px-2 py-4 align-top">
                        <input 
                          type="number" 
                          min="0" max="100"
                          value={item.nilai_tugas_4} 
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) => handleInputChange(item.row_key, 'nilai_tugas_4', e.target.value)}
                          className={scoreInputClass(item.nilai_tugas_4)} 
                        />
                      </td>
                      <td className="px-2 py-4 align-top">
                        <input 
                          type="number" 
                          min="0" max="100"
                          value={item.nilai_pts} 
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) => handleInputChange(item.row_key, 'nilai_pts', e.target.value)}
                          className={scoreInputClass(item.nilai_pts)} 
                        />
                      </td>
                      <td className="px-2 py-4 align-top bg-indigo-50/30">
                        <input 
                          type="number" 
                          min="0" max="100"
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
                          className={`w-full px-1 py-2 border rounded-lg text-center outline-none cursor-not-allowed select-none ${
                            pasBelowKkm
                              ? 'bg-red-100 border-red-300 text-red-700 font-bold'
                              : item.nilai_pas !== ''
                              ? 'bg-indigo-50 border-indigo-200 text-[#1E257F] font-bold'
                              : 'bg-gray-100 border-gray-200 text-gray-400'
                          }`}
                        />
                        {item.pas_from_cbt && (
                          <div className={`text-[10px] font-bold text-center mt-1 ${pasBelowKkm ? 'text-red-700' : 'text-[#1E257F]'}`}>
                            CBT{item.pas_cbt_raw !== null && Number(item.pas_cbt_raw) !== Number(item.nilai_pas) ? ` (${item.pas_cbt_raw})` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-4 align-top bg-emerald-50/20">
                        <input
                          type="number"
                          min="0" max="100"
                          value={item.nilai_praktik}
                          placeholder="-"
                          title="Nilai Ujian Praktik (opsional — kosongkan jika mata pelajaran tidak memiliki ujian praktik)"
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) => handleInputChange(item.row_key, 'nilai_praktik', e.target.value)}
                          className={`w-full px-1 py-2 border rounded-lg text-center outline-none ${
                            praktikBelowKkm
                              ? 'border-red-300 bg-red-100 text-red-700 font-bold focus:ring-2 focus:ring-red-400'
                              : 'border-emerald-200 bg-white focus:ring-2 focus:ring-emerald-500'
                          }`}
                        />
                      </td>
                      <td className="px-4 py-4 align-top text-center">
                        <div
                          title={hasAvg ? `KKM: ${activeKkm}${avgBelowKkm ? ' (Belum mencapai KKM)' : ' (Tuntas)'}` : undefined}
                          className={
                            avgBelowKkm
                              ? 'inline-block px-2.5 py-0.5 rounded-lg bg-red-100 border border-red-300 font-bold text-lg text-red-700 mt-0.5'
                              : 'font-bold text-xl text-blue-700 mt-1'
                          }
                        >
                          {hasAvg ? rankInfo.avg.toFixed(1) : '-'}
                        </div>
                      </td>
                      <td className="px-4 py-4 align-top text-center">
                        <div className="font-bold text-xl text-primary mt-1">{rankInfo?.rank ?? '-'}</div>
                      </td>
                      <td className="px-4 py-4 align-top border-l border-gray-100 whitespace-normal">
                        {dataTP.map(tp => (
                          <label key={tp.id} className="flex items-start gap-2 mb-3 text-sm text-gray-700 cursor-pointer">
                            <input 
                              type="checkbox" 
                              checked={item.capaian_optimal?.includes(Number(tp.id))}
                              onChange={(e) => handleCheckboxChange(item.row_key, 'capaian_optimal', tp.id, e.target.checked)}
                              className="mt-1 rounded text-primary w-4 h-4 shrink-0"
                            />
                            <span className="leading-tight flex-1">{tp.tujuan_pembelajaran}</span>
                          </label>
                        ))}
                        {dataTP.length === 0 && <span className="text-xs text-gray-400 italic">TP belum diatur</span>}
                      </td>
                      <td className="px-4 py-4 align-top border-l border-gray-100 whitespace-normal">
                        {dataTP.map(tp => (
                          <label key={tp.id} className="flex items-start gap-2 mb-3 text-sm text-gray-700 cursor-pointer">
                            <input 
                              type="checkbox" 
                              checked={item.capaian_peningkatan?.includes(Number(tp.id))}
                              onChange={(e) => handleCheckboxChange(item.row_key, 'capaian_peningkatan', tp.id, e.target.checked)}
                              className="mt-1 rounded text-red-500 focus:ring-red-500 w-4 h-4 shrink-0"
                            />
                            <span className="leading-tight flex-1">{tp.tujuan_pembelajaran}</span>
                          </label>
                        ))}
                        {dataTP.length === 0 && <span className="text-xs text-gray-400 italic">TP belum diatur</span>}
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        !isLoading && (
          <div className="bg-white p-12 rounded-xl border border-gray-100 flex flex-col items-center justify-center text-gray-400">
            <Edit3 size={48} className="opacity-20 mb-3" />
            <p>Silakan pilih Tahun Pelajaran, Semester, Kelas, dan Mapel terlebih dahulu.</p>
          </div>
        )
      )}
    </div>
  );
}
