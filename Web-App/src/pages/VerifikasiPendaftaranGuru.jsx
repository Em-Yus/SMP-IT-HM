import { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  UserCheck,
  Users,
  Search,
  RefreshCw,
  CheckCircle,
  Trash2,
  Eye,
  Calendar,
  Phone,
  GraduationCap,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { getSapaanPegawai } from '../utils/sapaanHelper';

const LOCAL_GURU_SCHEDULE_KEY = 'rekrutmen_guru_jadwal_verifikasi';

export default function VerifikasiPendaftaranGuru() {
  const stickyHeaderRef = useStickyPageHeader();
  const [pendaftarList, setPendaftarList] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const fetchPendaftar = useCallback(async (silent = false) => {
    if (silent) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const { data, error } = await supabase
        .from('data_guru')
        .select('*')
        .eq('status_pegawai', 'Menunggu Verifikasi')
        .is('tanggal_keluar', null)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setPendaftarList(data || []);
    } catch (err) {
      console.error('Error fetching pendaftar guru:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Gagal mengambil daftar pendaftar guru.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchPendaftar(false);
  }, [fetchPendaftar]);

  const filteredList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return pendaftarList;
    return pendaftarList.filter(
      (g) =>
        String(g.nama || '').toLowerCase().includes(q) ||
        String(g.nik || '').toLowerCase().includes(q) ||
        String(g.pendidikan || '').toLowerCase().includes(q) ||
        String(g.no_wa || '').toLowerCase().includes(q)
    );
  }, [pendaftarList, searchTerm]);

  const handleDetail = (item) => {
    Swal.fire({
      title: item.nama || 'Detail Pendaftar',
      html: `
        <div style="text-align:left; font-size:13px; line-height:1.7;">
          ${item.foto_url ? `<div style="text-align:center; margin-bottom:12px;"><img src="${item.foto_url}" alt="Foto" style="width:90px; height:90px; object-fit:cover; border-radius:12px; border:1px solid #e5e7eb;" /></div>` : ''}
          <div><strong>NIK:</strong> ${item.nik || '-'}</div>
          <div><strong>TTL:</strong> ${item.tempat_lahir || '-'}, ${item.tanggal_lahir || '-'}</div>
          <div><strong>Pendidikan:</strong> ${item.pendidikan || '-'}</div>
          <div><strong>No. WhatsApp:</strong> ${item.no_wa || '-'}</div>
          <div><strong>Nama Ibu:</strong> ${item.nama_ibu || '-'}</div>
          <div><strong>Agama / Status:</strong> ${item.agama || '-'} / ${item.status_perkawinan || '-'}</div>
          <div><strong>NIP / NUPTK / NIY:</strong> ${item.nip || '-'} / ${item.nuptk || '-'} / ${item.niy || '-'}</div>
          <div><strong>Alamat:</strong> ${item.alamat || '-'}</div>
        </div>
      `,
      confirmButtonText: 'Tutup',
      confirmButtonColor: '#1E257F',
    });
  };

  const handleTerima = async (item) => {
    const todayIso = new Date().toISOString().split('T')[0];
    const result = await Swal.fire({
      title: 'Verifikasi & Terima Pegawai?',
      html: `
        <div style="text-align:left; font-size:13px;">
          <p style="margin-bottom:12px;">${getSapaanPegawai()} akan mengaktifkan <strong>${item.nama}</strong> sebagai pegawai/guru aktif.</p>
          <label style="font-weight:700; display:block; margin-bottom:4px;">Status Kepegawaian *</label>
          <select id="swal-status-peg" class="swal2-input" style="margin:0 0 12px 0; width:100%; box-sizing:border-box; height:42px;">
            <option value="GTY/PTY">GTY / PTY (Tetap Yayasan)</option>
            <option value="GTT/PTT">GTT / PTT (Tidak Tetap)</option>
            <option value="Honor Daerah">Honor Daerah</option>
            <option value="PNS">PNS DPK</option>
          </select>
          <label style="font-weight:700; display:block; margin-bottom:4px;">NIY (Nomor Induk Yayasan) *</label>
          <input id="swal-niy-peg" type="text" value="${item.niy || ''}" placeholder="Masukkan NIY resmi..." class="swal2-input" style="margin:0 0 12px 0; width:100%; box-sizing:border-box; height:42px;">
          <label style="font-weight:700; display:block; margin-bottom:4px;">Tanggal Mulai Aktif</label>
          <input id="swal-tgl-masuk" type="date" value="${item.tanggal_masuk || todayIso}" class="swal2-input" style="margin:0; width:100%; box-sizing:border-box; height:42px;">
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Ya, Terima & Aktifkan',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#059669',
      preConfirm: () => {
        const niy = document.getElementById('swal-niy-peg').value.trim();
        if (!niy) {
          Swal.showValidationMessage('NIY wajib diisi oleh verifikator!');
          return false;
        }
        return {
          status_pegawai: document.getElementById('swal-status-peg').value,
          niy,
          tanggal_masuk: document.getElementById('swal-tgl-masuk').value || todayIso,
        };
      },
    });

    if (!result.isConfirmed) return;

    try {
      const { error } = await supabase
        .from('data_guru')
        .update({
          status_pegawai: result.value.status_pegawai,
          niy: result.value.niy,
          tanggal_masuk: result.value.tanggal_masuk,
        })
        .eq('id', item.id);

      if (error) throw error;

      Swal.fire({
        icon: 'success',
        title: 'Berhasil Diverifikasi',
        text: `${item.nama} kini aktif di Data Pegawai dan dapat mengakses Dashboard Guru.`,
        confirmButtonColor: '#1E257F',
      });
      fetchPendaftar(true);
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memverifikasi',
        text: err?.message || 'Terjadi kesalahan saat menyimpan verifikasi.',
      });
    }
  };

  const handleTolak = async (item) => {
    const res = await Swal.fire({
      title: 'Tolak & Hapus Pendaftar?',
      text: `${getSapaanPegawai()} yakin ingin menolak dan menghapus pendaftaran ${item.nama}?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#dc2626',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal',
    });

    if (!res.isConfirmed) return;

    try {
      const { error } = await supabase.from('data_guru').delete().eq('id', item.id);
      if (error) throw error;
      Swal.fire({
        icon: 'success',
        title: 'Dihapus',
        text: 'Data pendaftaran telah dihapus.',
        confirmButtonColor: '#1E257F',
      });
      fetchPendaftar(true);
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: err?.message || 'Gagal menghapus data.' });
    }
  };

  const handleAturJadwal = async () => {
    let current = {
      tanggal_mulai: '',
      jam_pelayanan: '08.00 – 13.00 WIB',
      lokasi: 'Kantor Kepala Sekolah / Tata Usaha',
      catatan: 'Harap membawa berkas lamaran, ijazah terakhir, dan KTP asli saat verifikasi.',
    };
    try {
      const saved = localStorage.getItem(LOCAL_GURU_SCHEDULE_KEY);
      if (saved) current = { ...current, ...JSON.parse(saved) };
    } catch {
      // ignore
    }

    const result = await Swal.fire({
      title: 'Atur Jadwal Verifikasi Pendaftaran Guru',
      html: `
        <div style="text-align:left; font-size:13px;">
          <label style="font-weight:700; display:block; margin-bottom:4px;">Tanggal Mulai Verifikasi</label>
          <input id="swal-guru-tgl" type="date" value="${current.tanggal_mulai || ''}" class="swal2-input" style="margin:0 0 12px 0; width:100%; box-sizing:border-box; height:42px;">
          <label style="font-weight:700; display:block; margin-bottom:4px;">Jam Pelayanan</label>
          <input id="swal-guru-jam" type="text" value="${current.jam_pelayanan || ''}" class="swal2-input" style="margin:0 0 12px 0; width:100%; box-sizing:border-box; height:42px;">
          <label style="font-weight:700; display:block; margin-bottom:4px;">Lokasi</label>
          <input id="swal-guru-lok" type="text" value="${current.lokasi || ''}" class="swal2-input" style="margin:0 0 12px 0; width:100%; box-sizing:border-box; height:42px;">
          <label style="font-weight:700; display:block; margin-bottom:4px;">Catatan untuk Pendaftar</label>
          <textarea id="swal-guru-cat" class="swal2-textarea" style="margin:0; width:100%; box-sizing:border-box; height:76px;">${current.catatan || ''}</textarea>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Simpan Jadwal',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#1E257F',
      preConfirm: () => ({
        tanggal_mulai: document.getElementById('swal-guru-tgl').value,
        jam_pelayanan: document.getElementById('swal-guru-jam').value.trim(),
        lokasi: document.getElementById('swal-guru-lok').value.trim(),
        catatan: document.getElementById('swal-guru-cat').value.trim(),
      }),
    });

    if (!result.isConfirmed) return;
    localStorage.setItem(LOCAL_GURU_SCHEDULE_KEY, JSON.stringify(result.value));
    Swal.fire({
      icon: 'success',
      title: 'Tersimpan',
      text: 'Jadwal verifikasi pendaftaran guru berhasil diperbarui.',
      confirmButtonColor: '#1E257F',
    });
  };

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
              <UserCheck size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Verifikasi Pendaftaran Guru
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Tinjau dan aktifkan akun pendaftar guru &amp; tenaga kependidikan baru.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-[10px] shrink-0">
            <button
              type="button"
              onClick={handleAturJadwal}
              className="bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 hover:text-primary px-[16px] py-[10px] rounded-[10px] font-bold transition flex items-center gap-[6px] text-xs cursor-pointer"
            >
              <Calendar size={14} /> Jadwal Verifikasi
            </button>
            <button
              type="button"
              onClick={() => fetchPendaftar(true)}
              disabled={isLoading || isRefreshing}
              className="bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 hover:text-primary px-[16px] py-[10px] rounded-[10px] font-bold transition flex items-center gap-[6px] text-xs cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} /> Muat Ulang
            </button>
          </div>
        </div>
      </header>

      {/* Summary KPI + Search Bar */}
      <div className="grid grid-cols-1 md:grid-cols-[1fr_1.618fr] gap-[16px] items-stretch">
        <div className="bg-white rounded-[16px] p-[16px] border border-gray-200 shadow-sm flex items-center justify-between gap-[16px]">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
              Menunggu Verifikasi
            </p>
            <p className="text-[26px] font-extrabold text-primary tabular-nums mt-[4px]">
              {pendaftarList.length} Pendaftar
            </p>
          </div>
          <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Users size={20} />
          </div>
        </div>

        <div className="bg-white rounded-[16px] p-[16px] border border-gray-200 shadow-sm flex items-center">
          <div className="relative w-full">
            <Search
              size={16}
              className="absolute left-[14px] top-1/2 -translate-y-1/2 text-gray-400"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari nama pendaftar, NIK, pendidikan, atau nomor WhatsApp..."
              className="w-full pl-[40px] pr-[16px] py-[10px] rounded-[10px] bg-gray-50 border border-gray-200 focus:bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none text-[13px]"
            />
          </div>
        </div>
      </div>

      {/* Pola 1 Sticky Table */}
      <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-clip">
        <table className="w-full text-left border-collapse">
          <thead className="sticky-page-thead bg-primary text-white uppercase text-[11px] font-bold tracking-wider">
            <tr>
              <th className="px-[16px] py-[12px] w-[52px] text-center">No</th>
              <th className="px-[16px] py-[12px]">Nama &amp; NIK</th>
              <th className="px-[16px] py-[12px]">Pendidikan</th>
              <th className="px-[16px] py-[12px]">WhatsApp</th>
              <th className="px-[16px] py-[12px] text-center">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-[13px]">
            {isLoading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i} className="animate-pulse">
                  <td colSpan={5} className="px-[16px] py-[16px]">
                    <div className="h-5 bg-gray-200 rounded w-full" />
                  </td>
                </tr>
              ))
            ) : filteredList.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-[16px] py-[42px] text-center text-gray-500">
                  Belum ada pendaftar guru yang menunggu verifikasi.
                </td>
              </tr>
            ) : (
              filteredList.map((item, idx) => (
                <tr key={item.id} className="hover:bg-gray-50/80 transition-colors">
                  <td className="px-[16px] py-[14px] text-center font-medium text-gray-500 tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="px-[16px] py-[14px]">
                    <p className="font-bold text-gray-900">{item.nama}</p>
                    <p className="text-[12px] text-gray-500 tabular-nums">NIK: {item.nik || '-'}</p>
                  </td>
                  <td className="px-[16px] py-[14px]">
                    <span className="inline-flex items-center gap-[6px] px-[10px] py-[4px] rounded-[6px] bg-gray-100 text-gray-700 font-semibold text-[12px]">
                      <GraduationCap size={14} /> {item.pendidikan || '-'}
                    </span>
                  </td>
                  <td className="px-[16px] py-[14px] tabular-nums text-gray-700">
                    <span className="inline-flex items-center gap-[6px]">
                      <Phone size={13} className="text-gray-400" /> {item.no_wa || '-'}
                    </span>
                  </td>
                  <td className="px-[16px] py-[14px]">
                    <div className="flex items-center justify-center gap-[8px] flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleDetail(item)}
                        className="inline-flex items-center gap-[4px] px-[10px] py-[6px] rounded-[8px] bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold text-[12px] transition cursor-pointer"
                      >
                        <Eye size={14} /> Detail
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTerima(item)}
                        className="inline-flex items-center gap-[4px] px-[10px] py-[6px] rounded-[8px] bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[12px] transition cursor-pointer"
                      >
                        <CheckCircle size={14} /> Verifikasi
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTolak(item)}
                        className="inline-flex items-center gap-[4px] px-[10px] py-[6px] rounded-[8px] bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-semibold text-[12px] transition cursor-pointer"
                      >
                        <Trash2 size={14} /> Tolak
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
