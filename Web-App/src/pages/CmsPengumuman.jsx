import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import { Megaphone, Plus, Trash2, Edit, Save, X, EyeOff, Eye, Search, Users, Check } from 'lucide-react';
import Swal from 'sweetalert2';
import { sendAnnouncementPushNotification } from '../services/pushNotificationService';
import {
  formatTargetBadge,
  buildTargetSiswaString,
  parseTargetSiswaEntries,
} from '../utils/pengumumanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function CmsPengumuman() {
  const stickyHeaderRef = useStickyPageHeader();
  const [dataPengumuman, setDataPengumuman] = useState([]);
  const [kelasList, setKelasList] = useState([]);
  const [siswaList, setSiswaList] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editId, setEditId] = useState(null);

  // Form State
  const [judul, setJudul] = useState('');
  const [isi, setIsi] = useState('');
  const [target, setTarget] = useState('Semua');
  const [targetType, setTargetType] = useState('Semua');
  const [selectedKelas, setSelectedKelas] = useState('7');
  const [selectedSiswaList, setSelectedSiswaList] = useState([]);
  const [filterKelasSiswa, setFilterKelasSiswa] = useState('Semua');
  const [searchSiswaQuery, setSearchSiswaQuery] = useState('');
  const [status, setStatus] = useState('Aktif');

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [pengumumanRes, kelasRes, siswaRes] = await Promise.all([
        supabase.from('cms_pengumuman').select('*').order('created_at', { ascending: false }),
        supabase.from('data_kelas').select('id, nama_kelas').order('nama_kelas', { ascending: true }),
        supabase
          .from('data_siswa')
          .select('id, nama, nipd, nisn, kelas, status_keaktifan')
          .eq('status_keaktifan', 'Aktif')
          .neq('kelas', 'Calon Siswa')
          .order('nama'),
      ]);

      if (pengumumanRes.error) throw pengumumanRes.error;
      setDataPengumuman(pengumumanRes.data || []);
      setKelasList(kelasRes.data || []);
      setSiswaList(siswaRes.data || []);
    } catch (err) {
      console.error(err);
      Swal.fire('Error', 'Gagal memuat data pengumuman.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const filteredSiswaOptions = useMemo(() => {
    const q = searchSiswaQuery.trim().toLowerCase();
    return siswaList.filter((s) => {
      if (filterKelasSiswa !== 'Semua' && String(s.kelas || '').trim() !== filterKelasSiswa) {
        return false;
      }
      if (!q) return true;
      return (
        (s.nama || '').toLowerCase().includes(q) ||
        String(s.nipd || '').toLowerCase().includes(q) ||
        String(s.nisn || '').toLowerCase().includes(q) ||
        (s.kelas || '').toLowerCase().includes(q)
      );
    });
  }, [siswaList, filterKelasSiswa, searchSiswaQuery]);

  const selectedSiswaIds = useMemo(
    () => new Set(selectedSiswaList.map((s) => String(s.id))),
    [selectedSiswaList]
  );

  const updateSelectedSiswaList = (nextList) => {
    setSelectedSiswaList(nextList);
    setTarget(buildTargetSiswaString(nextList));
  };

  const toggleSelectSiswa = (siswa) => {
    const key = String(siswa.id);
    if (selectedSiswaIds.has(key)) {
      updateSelectedSiswaList(selectedSiswaList.filter((s) => String(s.id) !== key));
    } else {
      updateSelectedSiswaList([...selectedSiswaList, siswa]);
    }
  };

  const handleSelectAllFilteredSiswa = () => {
    const merged = [...selectedSiswaList];
    const existingIds = new Set(merged.map((s) => String(s.id)));
    filteredSiswaOptions.forEach((s) => {
      if (!existingIds.has(String(s.id))) {
        merged.push(s);
        existingIds.add(String(s.id));
      }
    });
    updateSelectedSiswaList(merged);
  };

  const handleClearSelectedSiswa = () => {
    updateSelectedSiswaList([]);
  };

  const openModal = (item = null) => {
    setSearchSiswaQuery('');
    setFilterKelasSiswa('Semua');
    if (item) {
      setIsEditing(true);
      setEditId(item.id);
      setJudul(item.judul);
      setIsi(item.isi);
      setStatus(item.status);
      setTarget(item.target);

      const t = String(item.target || '').trim();
      if (t === 'Semua' || t === 'Publik') {
        setTargetType('Semua');
        setSelectedSiswaList([]);
      } else if (t === 'Guru') {
        setTargetType('Guru');
        setSelectedSiswaList([]);
      } else if (t === 'Siswa') {
        setTargetType('Siswa');
        setSelectedSiswaList([]);
      } else if (t.startsWith('Kelas:')) {
        setTargetType('Kelas');
        setSelectedKelas(t.replace('Kelas:', '').trim());
        setSelectedSiswaList([]);
      } else if (t.startsWith('Siswa:')) {
        setTargetType('Siswa_Spesifik');
        const entries = parseTargetSiswaEntries(t);
        const matched = [];
        const seen = new Set();
        entries.forEach((entry) => {
          const found = siswaList.find(
            (s) =>
              (entry.id && String(s.id) === entry.id) ||
              (entry.nipd && String(s.nipd || '').trim() === entry.nipd)
          );
          if (found && !seen.has(String(found.id))) {
            matched.push(found);
            seen.add(String(found.id));
          } else if (entry.id && !seen.has(entry.id)) {
            // Fallback jika siswa tidak lagi aktif namun tercatat pada pengumuman lama
            matched.push({
              id: Number(entry.id) || entry.id,
              nipd: entry.nipd || '',
              nama: entry.display.replace(/\s*\([^)]*\)\s*$/, ''),
              kelas: (entry.display.match(/\(([^)]+)\)\s*$/) || [])[1] || '-',
            });
            seen.add(entry.id);
          }
        });
        setSelectedSiswaList(matched);
      } else {
        setTargetType('Semua');
        setSelectedSiswaList([]);
      }
    } else {
      setIsEditing(false);
      setEditId(null);
      setJudul('');
      setIsi('');
      setTarget('Semua');
      setTargetType('Semua');
      setStatus('Aktif');
      setSelectedKelas(kelasList[0]?.nama_kelas || '7');
      setSelectedSiswaList([]);
    }
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!judul.trim() || !isi.trim()) {
      Swal.fire('Perhatian', 'Judul dan Isi pengumuman harus diisi!', 'warning');
      return;
    }

    let finalTarget = target;
    if (targetType === 'Siswa_Spesifik') {
      if (selectedSiswaList.length === 0) {
        Swal.fire('Perhatian', 'Pilih minimal 1 siswa penerima pengumuman terlebih dahulu!', 'warning');
        return;
      }
      finalTarget = buildTargetSiswaString(selectedSiswaList);
    }

    Swal.fire({ title: 'Menyimpan...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });

    try {
      const payload = {
        judul: judul.trim(),
        isi: isi.trim(),
        target: finalTarget,
        status
      };

      if (isEditing) {
        const { error } = await supabase.from('cms_pengumuman').update(payload).eq('id', editId);
        if (error) throw error;
        Swal.fire('Berhasil', 'Pengumuman berhasil diperbarui.', 'success');
      } else {
        const { error } = await supabase.from('cms_pengumuman').insert([payload]);
        if (error) throw error;

        // --- Trigger Push Notification ---
        if (status === 'Aktif') {
          const pushRes = await sendAnnouncementPushNotification({
            judul: payload.judul,
            isi: payload.isi,
            target: payload.target,
          });
          const targetLabel = formatTargetBadge(payload.target).label;
          if (pushRes.success && pushRes.sentCount > 0) {
            let detailMsg = `Pengumuman berhasil disimpan & terkirim ke ${pushRes.sentCount} perangkat (${targetLabel}).`;
            if (pushRes.failedCount > 0) {
              detailMsg += `<br><small class="text-gray-500">${pushRes.failedCount} perangkat lain belum terkirim (kendala konfigurasi project/FCM).</small>`;
            }
            Swal.fire({
              title: 'Berhasil',
              html: detailMsg,
              icon: 'success',
            });
          } else if (pushRes.failedCount > 0) {
            Swal.fire({
              title: 'Tersimpan',
              html: `Pengumuman disimpan, namun notifikasi gagal dikirim ke ${pushRes.failedCount} perangkat.<br><small class="text-red-500">${pushRes.errors?.[0] || ''}</small>`,
              icon: 'warning',
            });
          } else {
            Swal.fire('Berhasil', `Pengumuman baru berhasil ditambahkan (${targetLabel}).`, 'success');
          }
        } else {
          Swal.fire('Berhasil', 'Pengumuman baru berhasil ditambahkan (Status: Nonaktif/Arsip).', 'success');
        }
      }
      closeModal();
      fetchData();
    } catch (err) {
      console.error(err);
      Swal.fire('Gagal', 'Terjadi kesalahan saat menyimpan data.', 'error');
    }
  };

  const handleDelete = async (id) => {
    const result = await Swal.fire({
      title: 'Hapus Pengumuman?',
      text: 'Pengumuman yang dihapus tidak dapat dikembalikan.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Ya, Hapus!'
    });

    if (result.isConfirmed) {
      Swal.fire({ title: 'Menghapus...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
      try {
        const { error } = await supabase.from('cms_pengumuman').delete().eq('id', id);
        if (error) throw error;
        Swal.fire('Terhapus!', 'Pengumuman berhasil dihapus.', 'success');
        fetchData();
      } catch (err) {
        console.error(err);
        Swal.fire('Gagal', 'Gagal menghapus pengumuman.', 'error');
      }
    }
  };

  const handleToggleStatus = async (item) => {
    const newStatus = item.status === 'Aktif' ? 'Arsip' : 'Aktif';
    try {
      const { error } = await supabase.from('cms_pengumuman').update({ status: newStatus }).eq('id', item.id);
      if (error) throw error;
      fetchData();
    } catch (err) {
      console.error(err);
      Swal.fire('Gagal', 'Gagal mengubah status pengumuman.', 'error');
    }
  };

  const formatDate = (dateString) => {
    const date = new Date(dateString);
    return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
  };

  return (
    <div className="space-y-[26px]">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Megaphone size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Kelola Pengumuman
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Buat dan kirim pengumuman untuk Siswa, Guru, atau Publik ({dataPengumuman.length} pengumuman).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-[10px]">
            <button
              onClick={async () => {
                Swal.fire({ title: 'Mengirim notifikasi uji coba...', allowOutsideClick: false, didOpen: () => Swal.showLoading() });
                const result = await sendAnnouncementPushNotification({
                  judul: 'Uji Coba Web CMS',
                  isi: 'Ini pesan uji coba pengumuman dari Web CMS SMP IT HM.',
                  target: 'Semua',
                });
                if (result.success && result.sentCount > 0) {
                  let msg = `Notifikasi berhasil terkirim ke <b>${result.sentCount}</b> perangkat!`;
                  if (result.failedCount > 0) {
                    msg += `<br><br><span class="text-sm text-gray-500">Catatan: <b>${result.failedCount}</b> perangkat belum terkirim karena perbedaan project / FCM belum terhubung:<br><span class="text-xs text-red-500">${result.errors?.[0] || ''}</span></span>`;
                  }
                  Swal.fire({
                    title: 'Hasil Pengiriman',
                    html: msg,
                    icon: result.failedCount > 0 ? 'info' : 'success',
                  });
                } else if (result.failedCount > 0) {
                  Swal.fire({
                    title: 'Pengiriman Gagal',
                    html: `Gagal mengirim ke ${result.failedCount} perangkat.<br><span class="text-xs text-red-500">${result.errors?.[0] || result.error || ''}</span>`,
                    icon: 'error',
                  });
                } else {
                  Swal.fire('Info', 'Tidak ada perangkat terdaftar yang aktif.', 'info');
                }
              }}
              className="flex items-center gap-[6px] px-[16px] py-[10px] bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-[10px] font-bold text-xs transition"
            >
              <Megaphone size={14} />
              <span>Test Notif</span>
            </button>
            <button
              onClick={() => openModal()}
              className="flex items-center gap-[6px] px-[16px] py-[10px] bg-primary hover:bg-primary/90 text-white rounded-[10px] font-bold text-xs shadow-sm transition"
            >
              <Plus size={15} />
              <span>Pengumuman Baru</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Table (Pola 1 Sticky Header) */}
      <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-clip">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky-page-thead bg-primary text-white">
            <tr>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Judul Pengumuman</th>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Target Pembaca</th>
              <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Waktu Dibuat</th>
              <th className="px-[16px] py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Status</th>
              <th className="px-[16px] py-3 text-center w-44 font-bold uppercase tracking-wider border-b border-indigo-900/40">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-[13px]">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-52 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-5 w-24 bg-gray-200 rounded-full animate-pulse" /></td>
                  <td className="px-[16px] py-3.5"><div className="h-4 w-32 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-5 w-16 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                  <td className="px-[16px] py-3.5 text-center"><div className="h-7 w-32 bg-gray-200 rounded-[10px] animate-pulse mx-auto" /></td>
                </tr>
              ))
            ) : dataPengumuman.length === 0 ? (
              <tr>
                <td colSpan="5" className="px-6 py-16 text-center text-gray-500">
                  <Megaphone size={44} className="mx-auto mb-3 text-gray-300" />
                  <p className="text-base font-bold text-gray-700">Belum ada pengumuman.</p>
                  <p className="text-xs mt-1">Gunakan tombol "Pengumuman Baru" untuk memulai.</p>
                </td>
              </tr>
            ) : (
              dataPengumuman.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-[16px] py-3">
                    <p className="font-bold text-gray-800">{item.judul}</p>
                    <p className="text-xs text-gray-500 truncate max-w-xs mt-0.5" title={item.isi}>{item.isi}</p>
                  </td>
                  <td className="px-[16px] py-3">
                    {(() => {
                      const badge = formatTargetBadge(item.target);
                      const previewNames = badge.recipients?.length > 1
                        ? `${badge.recipients.slice(0, 2).join(', ')}${badge.recipients.length > 2 ? `, +${badge.recipients.length - 2} lainnya` : ''}`
                        : '';
                      return (
                        <div className="flex flex-col items-start gap-1">
                          <span
                            title={badge.recipients?.length > 1 ? badge.recipients.join(', ') : badge.label}
                            className={`px-[10px] py-[4px] rounded-full text-[11px] font-bold border inline-flex items-center gap-1 ${badge.color}`}
                          >
                            {badge.label}
                          </span>
                          {previewNames && (
                            <span
                              title={badge.recipients.join(', ')}
                              className="text-[11px] text-gray-500 max-w-[260px] truncate"
                            >
                              {previewNames}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </td>
                  <td className="px-[16px] py-3 text-gray-600 font-medium text-xs whitespace-nowrap">
                    {formatDate(item.created_at)}
                  </td>
                  <td className="px-[16px] py-3 text-center">
                    <button
                      onClick={() => handleToggleStatus(item)}
                      className={`px-[10px] py-[4px] rounded-full text-xs font-bold inline-flex items-center gap-1.5 border transition ${item.status === 'Aktif'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200'
                        }`}
                      title="Klik untuk mengubah status"
                    >
                      {item.status === 'Aktif' ? <Eye size={12} /> : <EyeOff size={12} />}
                      {item.status}
                    </button>
                  </td>
                  <td className="px-[16px] py-3 text-center">
                    <div className="inline-flex items-center justify-center gap-[6px]">
                      <button
                        onClick={() => openModal(item)}
                        className="text-amber-800 hover:text-white hover:bg-amber-600 bg-amber-50 border border-amber-200 hover:border-transparent px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs font-bold"
                        title="Edit"
                      >
                        <Edit size={13} /> Edit
                      </button>
                      <button
                        onClick={() => handleDelete(item.id)}
                        className="text-red-700 hover:text-white hover:bg-red-600 bg-red-50 border border-red-200 hover:border-transparent px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs font-bold"
                        title="Hapus"
                      >
                        <Trash2 size={13} /> Hapus
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Form */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-[16px] shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden transform transition-all">
            <div className="bg-primary px-6 py-4 flex justify-between items-center text-white shrink-0">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Megaphone size={18} /> {isEditing ? 'Edit Pengumuman' : 'Buat Pengumuman Baru'}
              </h3>
              <button onClick={closeModal} className="text-white/75 hover:text-white transition">
                <X size={22} />
              </button>
            </div>

            <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-6 custom-scrollbar">
              <div className="space-y-5">
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Judul Pengumuman <span className="text-red-500">*</span></label>
                  <input
                    type="text"
                    value={judul}
                    onChange={(e) => setJudul(e.target.value)}
                    placeholder="Contoh: Libur Nasional Idul Fitri"
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-[#85c226] focus:border-[#85c226]"
                    required
                  />
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">Target Pembaca</label>
                      <select
                        value={targetType}
                        onChange={(e) => {
                          const val = e.target.value;
                          setTargetType(val);
                          if (val === 'Semua') setTarget('Semua');
                          else if (val === 'Guru') setTarget('Guru');
                          else if (val === 'Siswa') setTarget('Siswa');
                          else if (val === 'Kelas') {
                            const defK = selectedKelas || kelasList[0]?.nama_kelas || '7';
                            setTarget(`Kelas: ${defK}`);
                          } else if (val === 'Siswa_Spesifik') {
                            setTarget(buildTargetSiswaString(selectedSiswaList));
                          }
                        }}
                        className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-[#85c226] focus:border-[#85c226] font-medium"
                      >
                        <option value="Semua">Semua Pengguna (Guru, Siswa, Publik)</option>
                        <option value="Guru">Khusus Guru</option>
                        <option value="Siswa">Semua Siswa (Seluruh Kelas)</option>
                        <option value="Kelas">Kelas Tertentu (Tingkat / Rombel)</option>
                        <option value="Siswa_Spesifik">Siswa Terpilih (1 atau Beberapa Siswa)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">Status Penayangan</label>
                      <select
                        value={status}
                        onChange={(e) => setStatus(e.target.value)}
                        className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-[#85c226] focus:border-[#85c226] font-medium"
                      >
                        <option value="Aktif">Aktif (Ditayangkan)</option>
                        <option value="Arsip">Arsip (Disembunyikan)</option>
                      </select>
                    </div>
                  </div>

                  {/* Sub-Selector jika Target adalah Kelas Tertentu */}
                  {targetType === 'Kelas' && (
                    <div className="p-4 bg-amber-50/80 border border-amber-200 rounded-2xl space-y-2 animate-in fade-in duration-150">
                      <label className="block text-xs font-bold text-amber-900 uppercase tracking-wider">
                        Pilih Kelas Sasaran Ujian / Pengumuman :
                      </label>
                      <select
                        value={selectedKelas}
                        onChange={(e) => {
                          setSelectedKelas(e.target.value);
                          setTarget(`Kelas: ${e.target.value}`);
                        }}
                        className="w-full px-4 py-2.5 bg-white border border-amber-300 rounded-xl font-semibold text-gray-800 focus:ring-2 focus:ring-amber-500 text-sm"
                      >
                        <optgroup label="Tingkat Kelas (Mencakup Semua Rombel)">
                          <option value="7">Tingkat Kelas 7 (Semua VII-A, VII-B, dst.)</option>
                          <option value="8">Tingkat Kelas 8 (Semua VIII-A, VIII-B, dst.)</option>
                          <option value="9">Tingkat Kelas 9 (Semua IX-A, IX-B, IX-C, dst.)</option>
                        </optgroup>
                        <optgroup label="Rombel Spesifik">
                          {kelasList.map((k) => (
                            <option key={k.id} value={k.nama_kelas}>
                              Kelas {k.nama_kelas}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                      <p className="text-[11.5px] text-amber-800 font-medium">
                        Pengumuman ini hanya akan dapat dilihat oleh siswa di kelas yang dipilih. Siswa di kelas lain tidak akan mendapatkan atau melihat pengumuman ini.
                      </p>
                    </div>
                  )}

                  {/* Sub-Selector jika Target adalah 1 atau Beberapa Siswa Terpilih */}
                  {targetType === 'Siswa_Spesifik' && (
                    <div className="p-4 bg-purple-50/80 border border-purple-200 rounded-2xl space-y-3 animate-in fade-in duration-150">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="block text-xs font-bold text-purple-900 uppercase tracking-wider">
                          Pilih Siswa Penerima ({selectedSiswaList.length} terpilih) :
                        </label>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleSelectAllFilteredSiswa}
                            disabled={filteredSiswaOptions.length === 0}
                            className="text-[11px] font-bold text-purple-700 hover:text-purple-900 bg-white border border-purple-200 px-2.5 py-1 rounded-lg transition disabled:opacity-40"
                          >
                            Pilih Semua Tampil ({filteredSiswaOptions.length})
                          </button>
                          {selectedSiswaList.length > 0 && (
                            <button
                              type="button"
                              onClick={handleClearSelectedSiswa}
                              className="text-[11px] font-bold text-red-600 hover:text-red-800 bg-white border border-red-200 px-2.5 py-1 rounded-lg transition"
                            >
                              Hapus Pilihan
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <div className="relative sm:col-span-2">
                          <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-purple-400" />
                          <input
                            type="text"
                            placeholder="Cari nama siswa, NIPD, atau kelas..."
                            value={searchSiswaQuery}
                            onChange={(e) => setSearchSiswaQuery(e.target.value)}
                            className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-purple-200 rounded-xl focus:ring-2 focus:ring-purple-500 font-medium outline-none"
                          />
                          {searchSiswaQuery && (
                            <button
                              type="button"
                              onClick={() => setSearchSiswaQuery('')}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                            >
                              <X size={14} />
                            </button>
                          )}
                        </div>
                        <select
                          value={filterKelasSiswa}
                          onChange={(e) => setFilterKelasSiswa(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white border border-purple-200 rounded-xl focus:ring-2 focus:ring-purple-500 font-semibold text-gray-700 outline-none"
                        >
                          <option value="Semua">Semua Kelas</option>
                          {kelasList.map((k) => (
                            <option key={k.id} value={k.nama_kelas}>
                              Kelas {k.nama_kelas}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="max-h-48 overflow-y-auto border border-purple-200 rounded-xl bg-white divide-y divide-purple-50 custom-scrollbar">
                        {filteredSiswaOptions.length === 0 ? (
                          <div className="p-4 text-center text-xs text-gray-400 italic">
                            Tidak ada siswa yang cocok dengan filter pencarian.
                          </div>
                        ) : (
                          filteredSiswaOptions.map((s) => {
                            const isSelected = selectedSiswaIds.has(String(s.id));
                            return (
                              <button
                                key={s.id}
                                type="button"
                                onClick={() => toggleSelectSiswa(s)}
                                className={`w-full text-left p-2.5 flex items-center gap-3 text-xs transition cursor-pointer ${
                                  isSelected ? 'bg-purple-100/80 text-purple-900' : 'hover:bg-purple-50/60 text-gray-700'
                                }`}
                              >
                                <span
                                  className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition ${
                                    isSelected
                                      ? 'bg-purple-600 border-purple-600 text-white'
                                      : 'bg-white border-purple-300'
                                  }`}
                                >
                                  {isSelected && <Check size={12} strokeWidth={3} />}
                                </span>
                                <div className="flex-1 min-w-0">
                                  <p className="font-semibold text-gray-800 truncate">{s.nama}</p>
                                  <p className="text-[11px] text-gray-500">
                                    Kelas: {s.kelas || '-'} • NIPD: {s.nipd || '-'}
                                  </p>
                                </div>
                                {isSelected && (
                                  <span className="px-2 py-0.5 bg-purple-600 text-white text-[10px] rounded-full font-bold shrink-0">
                                    Terpilih
                                  </span>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>

                      {selectedSiswaList.length > 0 && (
                        <div className="bg-purple-100/80 p-3 rounded-xl space-y-2">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-purple-900">
                            <Users size={15} className="text-purple-700" />
                            <span>Penerima Tertuju ({selectedSiswaList.length} siswa):</span>
                          </div>
                          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto custom-scrollbar">
                            {selectedSiswaList.map((s) => (
                              <span
                                key={s.id}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-purple-200 text-purple-900 rounded-full text-[11px] font-semibold"
                              >
                                <span>{s.nama} ({s.kelas || '-'})</span>
                                <button
                                  type="button"
                                  onClick={() => toggleSelectSiswa(s)}
                                  className="text-purple-400 hover:text-red-600 transition"
                                  title="Hapus siswa ini"
                                >
                                  <X size={12} />
                                </button>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      <p className="text-[11.5px] text-purple-800 font-medium">
                        Pengumuman & notifikasi hanya dikirim ke siswa yang dipilih di atas. Siswa lain tidak dapat melihat pengumuman ini.
                      </p>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-1">Isi Pengumuman <span className="text-red-500">*</span></label>
                  <textarea
                    value={isi}
                    onChange={(e) => setIsi(e.target.value)}
                    placeholder="Ketikkan detail pengumuman di sini..."
                    className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-[#85c226] focus:border-[#85c226] min-h-[140px]"
                    required
                  ></textarea>
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-3">
                <button type="button" onClick={closeModal} className="px-5 py-2.5 text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl font-bold transition">
                  Batal
                </button>
                <button type="submit" className="px-6 py-2.5 text-white bg-[#2a2c87] hover:bg-blue-900 rounded-xl font-bold shadow-md hover:shadow-lg transition flex items-center gap-2">
                  <Save size={18} /> Simpan Pengumuman
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { height: 8px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: #f1f5f9; border-radius: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #94a3b8; }
      `}</style>
    </div>
  );
}
