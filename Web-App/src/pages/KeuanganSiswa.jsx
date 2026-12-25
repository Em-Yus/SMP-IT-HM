import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../services/supabaseClient';
import { resolveStudentBiayaMutu, getDefaultTahunPelajaran } from '../utils/biayaMutuHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { CreditCard, Calculator, AlertCircle, FileText, CheckCircle2, RefreshCw, Calendar } from 'lucide-react';
import Swal from 'sweetalert2';

export default function KeuanganSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const [userData, setUserData] = useState(null);
  const [dataSiswa, setDataSiswa] = useState(null);

  // Filters
  const [semester, setSemester] = useState('Tahunan');

  // Data State
  const [biayaItems, setBiayaItems] = useState([]);
  const [pemasukanList, setPemasukanList] = useState([]);
  const [saldo, setSaldo] = useState(0);
  const [subsidi, setSubsidi] = useState(0);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const session = localStorage.getItem('user_siswa');
    if (session) {
      setUserData(JSON.parse(session));
    }
  }, []);

  const fetchSiswaAndLedger = useCallback(async () => {
    if (!userData) return;
    setIsLoading(true);
    try {
      // 1. Fetch data siswa lengkap
      const { data: siswaObj, error: errSiswa } = await supabase
        .from('data_siswa')
        .select('*')
        .eq('nipd', userData.nipd)
        .single();

      if (errSiswa) throw errSiswa;
      setDataSiswa(siswaObj);

      // 2. Baca tahun_ajaran dari data_siswa
      const tahunPelajaran = siswaObj.tahun_ajaran;
      if (!tahunPelajaran) {
        setIsLoading(false);
        return;
      }

      // 3. Baca kelas siswa -> tentukan tingkat
      let tingkatSiswa = 7;
      if (siswaObj.kelas) {
        const { data: kelasData } = await supabase
          .from('data_kelas')
          .select('id, tingkat')
          .eq('nama_kelas', siswaObj.kelas)
          .maybeSingle();

        if (kelasData && kelasData.tingkat) {
          tingkatSiswa = kelasData.tingkat;
        }
      }

      // 4 & 5. Fetch Biaya Pengembangan Mutu Tahunan & hitung sesuai aturan Pindahan + Dana BOS
      const { data: configList } = await supabase
        .from('biaya_pengembangan_mutu')
        .select('data_anggaran, tipe_siswa, tahun_pelajaran, semester')
        .eq('tahun_pelajaran', tahunPelajaran)
        .eq('semester', 'Tahunan');

      const { items: extractedItems } = resolveStudentBiayaMutu({
        siswa: siswaObj,
        allConfigs: configList || [],
        defaultTahun: getDefaultTahunPelajaran(),
        tingkat: tingkatSiswa,
        forcedTahun: tahunPelajaran,
      });
      setBiayaItems(extractedItems);

      // 7. Fetch Riwayat Pemasukan (pakai tahunPelajaran yang sama)
      const { data: pemasukanData } = await supabase
        .from('tb_pemasukan_siswa')
        .select('*')
        .eq('siswa_id', siswaObj.id)
        .eq('tahun_pelajaran', tahunPelajaran)
        .order('tanggal', { ascending: true })
        .order('created_at', { ascending: true });

      setPemasukanList(pemasukanData || []);

      // 8. Fetch Saldo & Subsidi (pakai tahunPelajaran yang sama)
      const { data: saldoData } = await supabase
        .from('tb_saldo_siswa')
        .select('*')
        .eq('siswa_id', siswaObj.id)
        .eq('tahun_pelajaran', tahunPelajaran)
        .maybeSingle();

      if (saldoData) {
        setSaldo(saldoData.saldo_sebelumnya || 0);
        setSubsidi(saldoData.subsidi_pip || 0);
      } else {
        setSaldo(0);
        setSubsidi(0);
      }
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal memuat rincian tagihan.' });
    } finally {
      setIsLoading(false);
    }
  }, [userData]);

  useEffect(() => {
    fetchSiswaAndLedger();
  }, [fetchSiswaAndLedger, semester]);

  // Perhitungan (Semester Ganjil = wajib minimal 50% dari total 1 tahun)
  const totalHarus1Tahun = biayaItems.reduce((sum, item) => sum + item.biaya, 0);
  const wajibPersen = semester === 'Ganjil' ? 0.5 : 1.0;
  const totalHarusDibayar = Math.round(totalHarus1Tahun * wajibPersen);
  const totalPemasukan = pemasukanList.reduce((sum, item) => sum + item.nominal, 0);
  const totalSudahBayar = totalPemasukan + saldo + subsidi;
  const selisih = totalHarusDibayar - totalSudahBayar;

  const isLunas = selisih <= 0;
  const isKurang = selisih > 0;
  const kurang = isKurang ? selisih : 0;

  // Alokasi Pembayaran (Waterfall)
  let remainingAlloc = totalSudahBayar;
  const allocatedItems = biayaItems.map((item) => {
    let statusText = '';
    let statusColor = '';

    if (remainingAlloc >= item.biaya) {
      statusText = 'Lunas';
      statusColor = 'bg-emerald-50 text-emerald-700 border border-emerald-200';
      remainingAlloc -= item.biaya;
    } else if (remainingAlloc > 0) {
      statusText = `Kurang Rp ${(item.biaya - remainingAlloc).toLocaleString('id-ID')}`;
      statusColor = 'bg-amber-50 text-amber-700 border border-amber-200';
      remainingAlloc = 0;
    } else {
      statusText = `Belum Dibayar (Rp ${item.biaya.toLocaleString('id-ID')})`;
      statusColor = 'bg-red-50 text-red-700 border border-red-200';
    }

    return { ...item, statusText, statusColor };
  });

  return (
    <div className="space-y-[26px] pb-[42px]">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <CreditCard size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Tagihan &amp; Pembayaran
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Pantau rincian biaya, kewajiban administrasi, dan histori setoran kamu.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={fetchSiswaAndLedger}
            disabled={isLoading}
            className="bg-white border border-gray-200 text-gray-700 px-[16px] py-[10px] rounded-[10px] font-bold hover:bg-gray-50 hover:text-primary transition flex items-center gap-[6px] text-xs cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Muat Ulang
          </button>
        </div>
      </header>

      {/* Filter Bar Card */}
      <div className="bg-white rounded-[16px] p-[16px] shadow-sm border border-gray-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-[16px]">
        <div className="flex items-center gap-[10px] text-[13px] text-gray-600">
          <div className="w-[34px] h-[34px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Calendar size={16} />
          </div>
          <div>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">
              Tahun Pelajaran Aktif
            </span>
            <span className="font-semibold text-gray-900">
              {dataSiswa?.tahun_ajaran || getDefaultTahunPelajaran()}
              {dataSiswa?.kelas ? ` • Kelas ${dataSiswa.kelas}` : ''}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-[10px] w-full sm:w-auto">
          <label htmlFor="filter-semester" className="text-[13px] font-medium text-gray-600 shrink-0">
            Periode:
          </label>
          <select
            id="filter-semester"
            value={semester}
            onChange={(e) => setSemester(e.target.value)}
            className="w-full sm:w-[210px] px-[16px] py-[10px] bg-gray-50 border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none text-[13px] font-semibold text-gray-800"
          >
            <option value="Tahunan">Tahunan (100%)</option>
            <option value="Ganjil">Semester Ganjil (50%)</option>
            <option value="Genap">Semester Genap (100%)</option>
          </select>
        </div>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.618fr] gap-[26px] items-start animate-pulse">
          <div className="space-y-[26px]">
            <div className="h-[230px] bg-gray-200 rounded-[16px]" />
            <div className="h-[240px] bg-gray-200 rounded-[16px]" />
          </div>
          <div className="h-[496px] bg-gray-200 rounded-[16px]" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.618fr] gap-[26px] items-start">
          {/* KIRI (38.2%): Ringkasan Tagihan & Histori Pemasukan */}
          <div className="space-y-[26px]">
            {/* Card Ringkasan */}
            <div
              className={`rounded-[16px] p-[26px] text-white shadow-sm relative overflow-hidden ${
                isLunas
                  ? 'bg-gradient-to-br from-emerald-600 to-teal-700'
                  : 'bg-gradient-to-br from-red-600 to-rose-700'
              }`}
            >
              <Calculator className="absolute -right-[16px] -bottom-[16px] opacity-15" size={120} />
              <div className="relative z-10">
                <div className="text-white/85 font-semibold text-[10px] mb-[6px] uppercase tracking-wider">
                  {semester === 'Ganjil' ? 'Kewajiban Semester 1 (50%)' : 'Total Tagihan (100%)'}
                </div>
                <h2 className="text-[26px] sm:text-[32px] font-bold tracking-tight tabular-nums leading-tight">
                  Rp {totalHarusDibayar.toLocaleString('id-ID')}
                </h2>
                {semester === 'Ganjil' && (
                  <p className="text-[13px] text-white/80 mt-[6px] tabular-nums">
                    Dari Total Biaya 1 Tahun: Rp {totalHarus1Tahun.toLocaleString('id-ID')}
                  </p>
                )}

                <div className="space-y-[10px] mt-[16px] pt-[16px] border-t border-white/20">
                  <div className="flex justify-between items-center text-[13px]">
                    <span className="text-white/85">Sudah Dibayar</span>
                    <span className="font-bold tabular-nums">
                      Rp {totalSudahBayar.toLocaleString('id-ID')}
                    </span>
                  </div>
                  {saldo > 0 && (
                    <div className="flex justify-between items-center text-[13px] text-white/80">
                      <span>↳ Saldo Kelas Sebelumnya</span>
                      <span className="tabular-nums">Rp {saldo.toLocaleString('id-ID')}</span>
                    </div>
                  )}
                  {subsidi > 0 && (
                    <div className="flex justify-between items-center text-[13px] text-white/80">
                      <span>↳ Subsidi (PIP dsb)</span>
                      <span className="tabular-nums">Rp {subsidi.toLocaleString('id-ID')}</span>
                    </div>
                  )}
                  <div className="flex justify-between items-center pt-[10px] border-t border-white/15">
                    <span className="text-[13px] text-white/90 font-semibold">
                      {isLunas ? 'Status Syarat Ujian' : 'Sisa Kekurangan'}
                    </span>
                    <span className="font-bold text-[16px] tabular-nums">
                      {isLunas ? (
                        <span className="inline-flex items-center gap-[6px]">
                          <CheckCircle2 size={16} /> MEMENUHI SYARAT
                        </span>
                      ) : (
                        `Rp ${kurang.toLocaleString('id-ID')}`
                      )}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Warning Banner Konsekuensi Ujian */}
            {isKurang && (
              <div className="bg-red-50 border border-red-200 rounded-[16px] p-[16px] flex items-start gap-[10px] text-red-950">
                <AlertCircle className="text-red-600 shrink-0 mt-[2px]" size={18} />
                <div className="text-[13px] leading-[21px]">
                  <span className="font-bold block text-[10px] uppercase tracking-wider text-red-800 mb-[4px]">
                    Pemberitahuan Syarat Mutlak Mengikuti Ujian
                  </span>
                  Pelunasan kewajiban administrasi keuangan (
                  {semester === 'Ganjil'
                    ? 'minimal 50% untuk Semester 1'
                    : '100% untuk Semester 2 / Tahunan'}
                  ) merupakan syarat mutlak untuk mengikuti kegiatan ujian.{' '}
                  <strong>
                    Aplikasi akan otomatis menolak hak akses ke aplikasi ujian (CBT) bagi siswa yang
                    belum melunasi, kecuali ada persetujuan dari Kepala Sekolah.
                  </strong>{' '}
                  Mohon segera melunasi kekurangan sebesar{' '}
                  <strong className="tabular-nums">Rp {kurang.toLocaleString('id-ID')}</strong>{' '}
                  melalui Bendahara Sekolah.
                </div>
              </div>
            )}

            {/* Riwayat Pembayaran */}
            <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-hidden">
              <div className="p-[16px] border-b border-gray-100 bg-gray-50/80 flex items-center justify-between gap-[10px]">
                <div className="flex items-center gap-[10px]">
                  <div className="w-[34px] h-[34px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <FileText size={16} />
                  </div>
                  <h3 className="font-semibold text-gray-900 text-[16px]">Histori Pembayaran</h3>
                </div>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-[10px] py-[4px] rounded-[6px] bg-primary/10 text-primary">
                  {pemasukanList.length} Transaksi
                </span>
              </div>

              <div className="max-h-[360px] overflow-y-auto custom-scrollbar">
                {pemasukanList.length === 0 ? (
                  <div className="text-center py-[42px] px-[16px] text-gray-500 text-[13px]">
                    Belum ada riwayat pembayaran pada periode ini.
                  </div>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {pemasukanList.map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-[16px] hover:bg-gray-50/80 transition-colors flex justify-between items-center gap-[16px]"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900 text-[13px]">
                            Pembayaran Ke-{idx + 1}
                          </p>
                          <p className="text-[13px] text-gray-500 mt-[2px]">
                            {new Date(item.tanggal).toLocaleDateString('id-ID', {
                              weekday: 'long',
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric',
                            })}
                          </p>
                        </div>
                        <div className="font-bold text-primary text-[13px] tabular-nums shrink-0">
                          + Rp {item.nominal.toLocaleString('id-ID')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* KANAN (61.8%): Rincian Tagihan (Pola 1 Sticky Table) */}
          <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-clip min-w-0">
            <div className="p-[26px] border-b border-gray-100 flex items-start gap-[16px]">
              <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <AlertCircle size={20} />
              </div>
              <div>
                <h3 className="font-semibold text-gray-900 text-[20px] leading-[26px]">
                  Rincian Tagihan &amp; Alokasi
                </h3>
                <p className="text-[13px] text-gray-500 mt-[4px] leading-[21px]">
                  Sistem secara otomatis mengalokasikan pembayaran kamu ke tagihan berdasarkan urutan
                  prioritas di bawah ini.
                </p>
              </div>
            </div>

            <table className="w-full text-left border-collapse">
              <thead className="sticky-page-thead bg-primary text-white uppercase text-[10px] font-semibold tracking-wider">
                <tr>
                  <th className="px-[16px] py-[12px] w-[54px] text-center">No</th>
                  <th className="px-[16px] py-[12px]">Jenis Iuran / Tagihan</th>
                  <th className="px-[16px] py-[12px] text-right">Biaya (Rp)</th>
                  <th className="px-[16px] py-[12px] text-right">Status / Alokasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-[13px]">
                {allocatedItems.length === 0 ? (
                  <tr>
                    <td colSpan="4" className="px-[16px] py-[42px] text-center text-gray-400">
                      Tidak ada rincian tagihan yang terdata.
                    </td>
                  </tr>
                ) : (
                  allocatedItems.map((item, idx) => (
                    <tr key={item.id || idx} className="hover:bg-gray-50/80 transition-colors">
                      <td className="px-[16px] py-[16px] text-center font-medium text-gray-500 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="px-[16px] py-[16px] font-semibold text-gray-900">
                        {item.uraian}
                      </td>
                      <td className="px-[16px] py-[16px] text-right text-gray-700 font-medium tabular-nums">
                        {item.biaya.toLocaleString('id-ID')}
                      </td>
                      <td className="px-[16px] py-[16px] text-right">
                        <span
                          className={`inline-block px-[10px] py-[4px] rounded-[6px] text-[11px] font-semibold tabular-nums ${item.statusColor}`}
                        >
                          {item.statusText}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>

            <div className="p-[16px] bg-gray-50 border-t border-gray-100 text-[13px] text-gray-500 text-center">
              Untuk melakukan pembayaran atau konfirmasi, silakan hubungi bagian administrasi sekolah
              (Bendahara).
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
