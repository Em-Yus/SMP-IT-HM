import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import { FileText, Award, BookOpen, Search, BarChart3, RefreshCw, Info } from 'lucide-react';
import Swal from 'sweetalert2';
import {
  getKolomUjianAkhirLabel,
  fetchStudentMergedNilai,
  groupStudentNilaiByMapel,
} from '../utils/nilaiHelper';
import { resolveFreshSiswaSession } from '../utils/resolveFreshSiswaSession';
import { autoFinalizeExpiredCbtSessions } from '../services/cbt/cbtAutoFinalizeService';

export default function NilaiSiswa() {
  const [rawNilaiRows, setRawNilaiRows] = useState([]);
  const [cbtAddedCount, setCbtAddedCount] = useState(0);
  const [dataMapel, setDataMapel] = useState({});
  const [isLoading, setIsLoading] = useState(true);
  const [userData, setUserData] = useState(null);

  const currentYear = new Date().getFullYear();

  const [availableTahun, setAvailableTahun] = useState([
    `${currentYear - 2}/${currentYear - 1}`,
    `${currentYear - 1}/${currentYear}`,
    `${currentYear}/${currentYear + 1}`,
    `${currentYear + 1}/${currentYear + 2}`,
  ]);
  const [filterTahun, setFilterTahun] = useState('Semua');
  const [filterSemester, setFilterSemester] = useState('Semua');
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    const fetchMapel = async () => {
      const { data } = await supabase
        .from('data_mapel')
        .select('id, nama_mapel, urutan')
        .order('urutan', { ascending: true });
      if (data) {
        const mapelDict = {};
        data.forEach((m) => {
          mapelDict[String(m.id)] = {
            nama_mapel: m.nama_mapel,
            urutan: m.urutan ?? 999,
          };
        });
        setDataMapel(mapelDict);
      }
    };
    fetchMapel();
  }, []);

  const fetchNilai = async () => {
    setIsLoading(true);
    try {
      const session = localStorage.getItem('user_siswa');
      if (!session) throw new Error('Sesi tidak ditemukan. Silakan login kembali.');

      const parsed = JSON.parse(session);
      const resolved = await resolveFreshSiswaSession(parsed, { persist: true });
      const activeUser = resolved?.siswa || parsed;
      setUserData(activeUser);

      if (activeUser?.id) {
        await autoFinalizeExpiredCbtSessions(supabase, { siswaId: activeUser.id });
      }

      const { rows, availableTahun: yearsFromData, cbtAddedCount: addedFromCbt } =
        await fetchStudentMergedNilai(supabase, {
          siswa: activeUser,
          filterTahun,
          filterSemester,
        });

      if (yearsFromData && yearsFromData.length > 0) {
        setAvailableTahun((prev) => [...new Set([...prev, ...yearsFromData])].sort());
      }

      setRawNilaiRows(rows || []);
      setCbtAddedCount(addedFromCbt || 0);
    } catch (err) {
      console.error('Error fetching nilai:', err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal memuat data nilai.' });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchNilai();
  }, [filterTahun, filterSemester]);

  const getPredikat = (nilai) => {
    const num = parseFloat(nilai) || 0;
    if (num >= 90) return { huruf: 'A', warna: 'text-green-600 bg-green-50 border-green-200' };
    if (num >= 80) return { huruf: 'B', warna: 'text-blue-600 bg-blue-50 border-blue-200' };
    if (num >= 70) return { huruf: 'C', warna: 'text-yellow-600 bg-yellow-50 border-yellow-200' };
    return { huruf: 'D', warna: 'text-red-600 bg-red-50 border-red-200' };
  };

  const getMapelScores = (item) => {
    return [item.tugas1, item.tugas2, item.tugas3, item.tugas4, item.pts, item.pas, item.praktik].filter(
      (v) => v !== null && v !== undefined
    );
  };

  const dataNilai = useMemo(() => {
    return groupStudentNilaiByMapel(rawNilaiRows, dataMapel).list;
  }, [rawNilaiRows, dataMapel]);

  const filteredNilai = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return dataNilai;
    return dataNilai.filter((item) => {
      const mapelName = dataMapel[String(item.id_mapel)]?.nama_mapel || `Mapel #${item.id_mapel}`;
      return mapelName.toLowerCase().includes(q);
    });
  }, [dataNilai, dataMapel, searchTerm]);

  // Hitung Rata-rata Total
  let totalSemuaMapel = 0;
  let countMapelWithScores = 0;

  filteredNilai.forEach((item) => {
    const scores = getMapelScores(item);
    if (scores.length > 0) {
      const avg = scores.reduce((sum, val) => sum + val, 0) / scores.length;
      totalSemuaMapel += avg;
      countMapelWithScores++;
    }
  });

  const rataRataKeseluruhan =
    countMapelWithScores > 0 ? (totalSemuaMapel / countMapelWithScores).toFixed(1) : '0';

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header Banner */}
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 relative overflow-hidden flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="absolute top-0 right-0 w-32 h-32 bg-[#1E257F]/5 rounded-bl-full -z-0"></div>
        <div className="relative z-10">
          <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
            <FileText className="text-[#1E257F]" /> Nilai Harian & Ujian
          </h2>
          <p className="text-gray-500 mt-1">Pantau perkembangan nilai akademik kamu per semester.</p>
        </div>

        <div className="grid grid-cols-2 w-full md:flex md:w-auto items-center gap-3 relative z-10 mt-4 md:mt-0">
          <select
            aria-label="Filter semester"
            value={filterSemester}
            onChange={(e) => setFilterSemester(e.target.value)}
            className="w-full md:w-auto md:min-w-[168px] px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#1E257F] outline-none text-sm font-semibold text-gray-700"
          >
            <option value="Semua">Semua Semester</option>
            <option value="Ganjil">Semester Ganjil</option>
            <option value="Genap">Semester Genap</option>
          </select>
          <select
            aria-label="Filter tahun pelajaran"
            value={filterTahun}
            onChange={(e) => setFilterTahun(e.target.value)}
            className="w-full md:w-auto md:min-w-[148px] px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#1E257F] outline-none text-sm font-semibold text-gray-700"
          >
            <option value="Semua">Semua Tahun</option>
            {availableTahun.map((thn) => (
              <option key={thn} value={thn}>
                {thn}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={fetchNilai}
            disabled={isLoading}
            aria-label="Segarkan data nilai"
            title="Segarkan data nilai"
            className="col-span-2 md:col-span-1 p-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl transition flex items-center justify-center shrink-0"
          >
            <RefreshCw size={18} className={isLoading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Kolom Kiri: Rata-rata & Keterangan Predikat */}
        <div className="md:col-span-1 space-y-6">
          <div className="bg-gradient-to-br from-[#1E257F] to-[#2a349c] rounded-2xl p-6 text-white shadow-lg relative overflow-hidden">
            <BarChart3 className="absolute right-[-10px] bottom-[-10px] opacity-20 text-white" size={120} />
            <div className="relative z-10">
              <div className="text-white/80 font-medium text-xs mb-1 uppercase tracking-wider">
                {filterSemester === 'Semua'
                  ? 'Rata-rata Nilai Akademik'
                  : `Rata-rata Semester ${filterSemester}`}
              </div>
              <h3 className="text-5xl font-black mb-2">{rataRataKeseluruhan}</h3>
              <p className="text-xs text-white/80">
                Dari {countMapelWithScores} mata pelajaran yang dinilai
              </p>
            </div>
          </div>

          <div className="bg-white p-5 rounded-2xl shadow-sm border border-gray-100">
            <h4 className="font-bold text-gray-800 mb-4 flex items-center gap-2 border-b pb-2">
              <Award size={18} className="text-yellow-500" /> Keterangan Predikat
            </h4>
            <ul className="space-y-3 text-sm">
              <li className="flex items-center justify-between">
                <span className="font-medium text-gray-600">90 - 100</span>
                <span className="w-8 h-8 flex items-center justify-center rounded-lg font-bold text-green-700 bg-green-100 border border-green-200">
                  A
                </span>
              </li>
              <li className="flex items-center justify-between">
                <span className="font-medium text-gray-600">80 - 89</span>
                <span className="w-8 h-8 flex items-center justify-center rounded-lg font-bold text-blue-700 bg-blue-100 border border-blue-200">
                  B
                </span>
              </li>
              <li className="flex items-center justify-between">
                <span className="font-medium text-gray-600">70 - 79</span>
                <span className="w-8 h-8 flex items-center justify-center rounded-lg font-bold text-yellow-700 bg-yellow-100 border border-yellow-200">
                  C
                </span>
              </li>
              <li className="flex items-center justify-between">
                <span className="font-medium text-gray-600">&lt; 70</span>
                <span className="w-8 h-8 flex items-center justify-center rounded-lg font-bold text-red-700 bg-red-100 border border-red-200">
                  D
                </span>
              </li>
            </ul>
          </div>
        </div>

        {/* Kolom Kanan: Tabel Nilai Mata Pelajaran */}
        <div className="md:col-span-2 bg-white rounded-2xl shadow-sm border border-gray-100 flex flex-col h-[600px] min-w-0">
          <div className="p-5 border-b border-gray-100 shrink-0 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
            <div>
              <h3
                id="tabel-nilai-siswa-heading"
                className="font-bold text-gray-800 text-base flex items-center gap-2"
              >
                <BookOpen className="text-[#1E257F]" size={18} /> Rincian Nilai Mata Pelajaran
              </h3>
              {cbtAddedCount > 0 && (
                <p className="text-xs text-indigo-600 mt-1 flex items-center gap-1">
                  <Info size={13} className="shrink-0" />
                  <span>Nilai bertanda CBT ditarik otomatis dari hasil Ujian CBT.</span>
                </p>
              )}
            </div>
            <div className="relative w-full sm:w-64">
              <Search
                className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400"
                size={16}
              />
              <input
                type="text"
                aria-label="Cari mata pelajaran"
                placeholder="Cari mapel..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-4 py-2 border border-gray-200 rounded-xl focus:ring-2 focus:ring-[#1E257F] outline-none text-sm bg-gray-50"
              />
            </div>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tabel-nilai-siswa-heading"
            className="flex-1 overflow-auto p-0 custom-scrollbar w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1E257F]"
          >
            {isLoading ? (
              <div className="flex flex-col justify-center items-center py-20 text-gray-400">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#1E257F] mb-3"></div>
                <p className="text-xs">Memuat data nilai...</p>
              </div>
            ) : filteredNilai.length === 0 ? (
              <div className="text-center py-16 text-gray-500">
                <FileText size={48} className="mx-auto text-gray-300 mb-4" />
                <p className="font-semibold text-gray-700">Belum ada nilai yang diinputkan</p>
                <p className="text-xs text-gray-400 mt-1">
                  Nilai harian maupun hasil ujian CBT kamu belum tersedia untuk semester atau tahun ini.
                </p>
              </div>
            ) : (
              <table className="w-full min-w-max text-left border-separate border-spacing-0 whitespace-nowrap">
                <thead className="bg-[#F8F9FA] text-[#1A1818] uppercase text-xs font-bold sticky top-0 z-20">
                  <tr>
                    <th
                      scope="col"
                      className="px-5 py-3.5 bg-[#F8F9FA] border-b border-[#E2E8F0] sticky left-0 z-30 shadow-[1px_0_0_0_#E2E8F0]"
                    >
                      Mata Pelajaran
                    </th>
                    <th scope="col" className="px-3 py-3.5 text-center bg-[#F8F9FA] border-b border-[#E2E8F0]">
                      Tugas 1
                    </th>
                    <th scope="col" className="px-3 py-3.5 text-center bg-[#F8F9FA] border-b border-[#E2E8F0]">
                      Tugas 2
                    </th>
                    <th scope="col" className="px-3 py-3.5 text-center bg-[#F8F9FA] border-b border-[#E2E8F0]">
                      Tugas 3
                    </th>
                    <th scope="col" className="px-3 py-3.5 text-center bg-[#F8F9FA] border-b border-[#E2E8F0]">
                      Tugas 4
                    </th>
                    <th scope="col" className="px-3 py-3.5 text-center bg-[#F8F9FA] border-b border-[#E2E8F0]">
                      PSTS
                    </th>
                    <th scope="col" className="px-3 py-3.5 text-center bg-[#F8F9FA] border-b border-[#E2E8F0]">
                      {getKolomUjianAkhirLabel(filterSemester, userData?.tingkat, userData?.kelas)}
                    </th>
                    <th scope="col" className="px-3 py-3.5 text-center bg-[#F8F9FA] border-b border-[#E2E8F0]">
                      <span className="block leading-tight">
                        Ujian
                        <br />
                        Praktik
                      </span>
                    </th>
                    <th scope="col" className="px-5 py-3.5 text-center bg-[#F8F9FA] border-b border-[#E2E8F0]">
                      Rata-rata
                    </th>
                  </tr>
                </thead>
                <tbody className="text-sm">
                  {filteredNilai.map((item) => {
                    const scores = getMapelScores(item);
                    const avg =
                      scores.length > 0
                        ? (scores.reduce((sum, v) => sum + v, 0) / scores.length).toFixed(1)
                        : '-';
                    const predikat = scores.length > 0 ? getPredikat(avg) : null;
                    const mapelName =
                      dataMapel[String(item.id_mapel)]?.nama_mapel || `Mapel ID ${item.id_mapel}`;

                    return (
                      <tr key={item.id_mapel} className="group hover:bg-gray-50/80 transition">
                        <th
                          scope="row"
                          className="px-5 py-3.5 font-bold text-gray-800 bg-white group-hover:bg-gray-50 border-b border-gray-100 sticky left-0 z-10 shadow-[1px_0_0_0_#F3F4F6] text-left"
                        >
                          {mapelName}
                        </th>
                        <td className="px-3 py-3.5 text-center border-b border-gray-100">
                          <span className={item.tugas1 !== null ? 'font-semibold text-gray-800' : 'text-gray-300'}>
                            {item.tugas1 !== null ? item.tugas1 : '-'}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-center border-b border-gray-100">
                          <span className={item.tugas2 !== null ? 'font-semibold text-gray-800' : 'text-gray-300'}>
                            {item.tugas2 !== null ? item.tugas2 : '-'}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-center border-b border-gray-100">
                          <span className={item.tugas3 !== null ? 'font-semibold text-gray-800' : 'text-gray-300'}>
                            {item.tugas3 !== null ? item.tugas3 : '-'}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-center border-b border-gray-100">
                          <span className={item.tugas4 !== null ? 'font-semibold text-gray-800' : 'text-gray-300'}>
                            {item.tugas4 !== null ? item.tugas4 : '-'}
                          </span>
                        </td>
                        <td className="px-3 py-3.5 text-center border-b border-gray-100">
                          {item.pts !== null ? (
                            <div
                              className="inline-flex items-center justify-center gap-1"
                              title={
                                item.ptsFromCbt
                                  ? `Nilai otomatis dari ${item.ptsCbtInfo?.cbt_nama_ujian || 'Ujian CBT'} (skor asli: ${item.ptsCbtInfo?.cbt_raw_nilai ?? item.pts})`
                                  : undefined
                              }
                            >
                              <span className="font-semibold text-gray-800">{item.pts}</span>
                              {item.ptsFromCbt && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  CBT
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-300">-</span>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-center border-b border-gray-100">
                          {item.pas !== null ? (
                            <div
                              className="inline-flex items-center justify-center gap-1"
                              title={
                                item.pasFromCbt
                                  ? `Nilai otomatis dari ${item.pasCbtInfo?.cbt_nama_ujian || 'Ujian CBT'} (skor asli: ${item.pasCbtInfo?.cbt_raw_nilai ?? item.pas})`
                                  : undefined
                              }
                            >
                              <span className="font-semibold text-gray-800">{item.pas}</span>
                              {item.pasFromCbt && (
                                <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  CBT
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-300">-</span>
                          )}
                        </td>
                        <td className="px-3 py-3.5 text-center border-b border-gray-100">
                          <span className={item.praktik !== null ? 'font-semibold text-emerald-700' : 'text-gray-300'}>
                            {item.praktik !== null ? item.praktik : '-'}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-center border-b border-gray-100">
                          {predikat ? (
                            <div className="flex items-center justify-center gap-2">
                              <span className="font-bold text-sm text-[#1E257F]">{avg}</span>
                              <span
                                className={`w-6 h-6 flex items-center justify-center rounded-md font-bold text-[11px] border ${predikat.warna}`}
                              >
                                {predikat.huruf}
                              </span>
                            </div>
                          ) : (
                            <span className="text-gray-300 font-medium">-</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
