import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '../services/supabaseClient';
import Swal from 'sweetalert2';
import { X, Save, Search, Users, Loader2 } from 'lucide-react';

export default function AnggotaKelasMengajiModal({ isOpen, onClose, kelasData, onSuccess }) {
  const dialogRef = useRef(null);
  const selectAllRef = useRef(null);
  const pressedOutsideRef = useRef(false);

  const [dataSiswa, setDataSiswa] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [checkedIds, setCheckedIds] = useState(new Set());

  const [searchTerm, setSearchTerm] = useState('');
  const [filterKelas, setFilterKelas] = useState('Semua');
  const [sortBy, setSortBy] = useState('nama-asc');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !kelasData) return;

    let active = true;
    const fetchSiswa = async () => {
      setIsLoading(true);
      try {
        const { data, error } = await supabase
          .from('data_siswa')
          .select('id, nama, nipd, nisn, kelas, kelas_mengaji, status_keaktifan')
          .eq('status_keaktifan', 'Aktif')
          .neq('kelas', 'Calon Siswa')
          .order('nama', { ascending: true });

        if (error) throw error;
        if (!active) return;

        const rows = data || [];
        setDataSiswa(rows);

        const initialChecked = new Set();
        rows.forEach((siswa) => {
          if (siswa.kelas_mengaji === kelasData.nama_kelas) {
            initialChecked.add(siswa.id);
          }
        });
        setCheckedIds(initialChecked);
      } catch (err) {
        console.error(err);
        if (active) {
          Swal.fire({
            icon: 'error',
            title: 'Gagal Memuat',
            text: 'Gagal memuat data siswa aktif.',
            confirmButtonColor: '#1E257F',
          });
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };

    fetchSiswa();
    setSearchTerm('');
    setFilterKelas('Semua');
    setSortBy('nama-asc');
    return () => {
      active = false;
    };
  }, [isOpen, kelasData]);

  // Urutan dropdown filter tetap: Semua -> Belum ada kelas -> daftar kelas mengaji A-Z
  const uniqueClasses = useMemo(() => {
    const sorted = [...new Set(dataSiswa.map((item) => item.kelas_mengaji).filter(Boolean))].sort(
      (a, b) => a.localeCompare(b, 'id')
    );
    return ['Semua', 'Belum ada kelas', ...sorted];
  }, [dataSiswa]);

  const filteredSiswa = useMemo(() => {
    const lowerKeyword = searchTerm.trim().toLowerCase();
    const list = dataSiswa.filter((s) => {
      const matchSearch =
        !lowerKeyword ||
        (s.nama && s.nama.toLowerCase().includes(lowerKeyword)) ||
        (s.nipd && String(s.nipd).toLowerCase().includes(lowerKeyword)) ||
        (s.kelas && s.kelas.toLowerCase().includes(lowerKeyword)) ||
        (s.kelas_mengaji && s.kelas_mengaji.toLowerCase().includes(lowerKeyword));

      let matchKelas = true;
      if (filterKelas === 'Belum ada kelas') {
        matchKelas = !s.kelas_mengaji;
      } else if (filterKelas !== 'Semua') {
        matchKelas = s.kelas_mengaji === filterKelas;
      }

      return matchSearch && matchKelas;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'nama-asc') return (a.nama || '').localeCompare(b.nama || '', 'id');
      if (sortBy === 'nama-desc') return (b.nama || '').localeCompare(a.nama || '', 'id');
      if (sortBy === 'nipd-asc') return String(a.nipd || '').localeCompare(String(b.nipd || ''), 'id');
      if (sortBy === 'nipd-desc') return String(b.nipd || '').localeCompare(String(a.nipd || ''), 'id');
      if (sortBy === 'kelas-asc')
        return (a.kelas_mengaji || '').localeCompare(b.kelas_mengaji || '', 'id');
      if (sortBy === 'kelas-desc')
        return (b.kelas_mengaji || '').localeCompare(a.kelas_mengaji || '', 'id');
      return 0;
    });
  }, [dataSiswa, searchTerm, filterKelas, sortBy]);

  const isAllFilteredChecked =
    filteredSiswa.length > 0 && filteredSiswa.every((s) => checkedIds.has(s.id));
  const isSomeFilteredChecked = filteredSiswa.some((s) => checkedIds.has(s.id));

  // Sinkronisasi properti DOM indeterminate pada checkbox pilih semua
  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = isSomeFilteredChecked && !isAllFilteredChecked;
    }
  }, [isSomeFilteredChecked, isAllFilteredChecked]);

  const handleCheckboxChange = (id) => {
    if (isSaving) return;
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleAll = (checked) => {
    if (isSaving) return;
    setCheckedIds((prev) => {
      const next = new Set(prev);
      filteredSiswa.forEach((s) => {
        if (checked) next.add(s.id);
        else next.delete(s.id);
      });
      return next;
    });
  };

  const handleRequestClose = () => {
    if (isSaving) return;
    onClose();
  };

  const isPointerOutsideDialog = (e) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  const handleSubmit = async () => {
    if (!kelasData) return;
    setIsSaving(true);
    try {
      const currentClassMembers = dataSiswa
        .filter((s) => s.kelas_mengaji === kelasData.nama_kelas)
        .map((s) => s.id);

      const toAdd = Array.from(checkedIds).filter((id) => !currentClassMembers.includes(id));
      const toRemove = currentClassMembers.filter((id) => !checkedIds.has(id));

      const tasks = [];
      if (toAdd.length > 0) {
        tasks.push(
          supabase
            .from('data_siswa')
            .update({ kelas_mengaji: kelasData.nama_kelas })
            .in('id', toAdd)
        );
      }
      if (toRemove.length > 0) {
        tasks.push(
          supabase.from('data_siswa').update({ kelas_mengaji: null }).in('id', toRemove)
        );
      }

      if (tasks.length > 0) {
        const results = await Promise.all(tasks);
        for (const res of results) {
          if (res.error) throw res.error;
        }
      }

      onSuccess?.();
      Swal.fire({
        icon: 'success',
        title: 'Berhasil Disimpan',
        text: `Anggota kelas mengaji "${kelasData.nama_kelas}" berhasil diperbarui.`,
        timer: 1600,
        showConfirmButton: false,
      });
      onClose();
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: err?.message || 'Terjadi kesalahan saat memperbarui anggota.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="anggota-mengaji-title"
      onCancel={(e) => {
        if (isSaving) {
          e.preventDefault();
          return;
        }
        onClose();
      }}
      onClose={() => {
        if (isOpen && !isSaving) onClose();
      }}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isPointerOutsideDialog(e);
      }}
      onPointerUp={(e) => {
        if (!isSaving && pressedOutsideRef.current && isPointerOutsideDialog(e)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className="p-0 m-auto w-[calc(100%-2rem)] max-w-4xl max-h-[90dvh] rounded-2xl border border-gray-200 bg-white shadow-2xl overflow-hidden open:flex open:flex-col"
    >
      {/* Header Solid Brand #1E257F */}
      <div className="bg-primary px-5 py-4 flex justify-between items-center gap-3 shrink-0">
        <div className="min-w-0">
          <h1
            id="anggota-mengaji-title"
            className="text-base sm:text-lg font-bold text-white flex items-center gap-2 truncate"
          >
            <Users className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span className="truncate">Anggota Kelas Mengaji: {kelasData?.nama_kelas}</span>
          </h1>
          <p className="text-indigo-100 text-xs mt-0.5">
            Centang santri aktif yang ditempatkan di kelompok mengaji ini.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRequestClose}
          disabled={isSaving}
          aria-label="Tutup dialog"
          className="p-2 rounded-lg text-indigo-100 hover:text-white hover:bg-white/10 transition disabled:opacity-40 shrink-0"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* Bar Pencarian & Filter */}
      <search className="p-4 border-b border-gray-200 bg-bgSoft flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center shrink-0">
        <div className="relative flex-1">
          <Search
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
            size={16}
            aria-hidden="true"
          />
          <label htmlFor="anggota-km-search" className="sr-only">
            Cari nama, NIPD, kelas reguler, atau kelas mengaji
          </label>
          <input
            id="anggota-km-search"
            type="search"
            placeholder="Cari nama, NIPD, kelas reguler, atau kelompok mengaji..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full min-h-[40px] pl-9 pr-3 py-2 border border-gray-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm"
          />
        </div>

        <div className="flex flex-wrap sm:flex-nowrap gap-2">
          <label htmlFor="anggota-km-filter-kelas" className="sr-only">
            Filter kelompok mengaji saat ini
          </label>
          <select
            id="anggota-km-filter-kelas"
            value={filterKelas}
            onChange={(e) => setFilterKelas(e.target.value)}
            className="flex-1 sm:w-40 min-h-[40px] px-3 py-2 border border-gray-200 rounded-xl text-xs font-semibold bg-white focus:outline-none focus:ring-2 focus:ring-primary"
          >
            {uniqueClasses.map((kls) => (
              <option key={kls} value={kls}>
                {kls === 'Semua' ? 'Semua Kelompok' : kls}
              </option>
            ))}
          </select>

          <label htmlFor="anggota-km-sort" className="sr-only">
            Urutkan daftar siswa
          </label>
          <select
            id="anggota-km-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="flex-1 sm:w-40 min-h-[40px] px-3 py-2 border border-gray-200 rounded-xl text-xs font-semibold bg-white focus:outline-none focus:ring-2 focus:ring-primary"
          >
            <option value="nama-asc">Nama (A–Z)</option>
            <option value="nama-desc">Nama (Z–A)</option>
            <option value="nipd-asc">NIPD (Min–Max)</option>
            <option value="nipd-desc">NIPD (Max–Min)</option>
            <option value="kelas-asc">Kelompok (A–Z)</option>
            <option value="kelas-desc">Kelompok (Z–A)</option>
          </select>
        </div>

        <div className="inline-flex items-center justify-center px-3 py-2 rounded-xl bg-primaryContainer text-primary text-xs font-bold whitespace-nowrap tabular-nums">
          Dipilih: {checkedIds.size} santri
        </div>
      </search>

      {/* Tabel Siswa */}
      <div
        tabIndex={0}
        role="region"
        aria-label="Daftar siswa aktif untuk pemilihan anggota kelas mengaji"
        className="overflow-auto flex-1 bg-white min-h-[240px] focus-visible:outline-2 focus-visible:outline-primary"
      >
        {isLoading ? (
          <div className="p-5 space-y-3 animate-pulse" role="status" aria-live="polite">
            <span className="sr-only">Memuat data siswa aktif...</span>
            <div className="h-10 bg-gray-200 rounded-lg" />
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-12 bg-gray-100 rounded-lg" />
            ))}
          </div>
        ) : (
          <table className="w-full text-left border-separate border-spacing-0 text-sm">
            <thead className="sticky top-0 z-10 bg-primary text-white">
              <tr>
                <th scope="col" className="px-4 py-3 w-14 text-center border-b border-indigo-900/40">
                  <label
                    htmlFor="anggota-km-select-all"
                    className="inline-flex items-center justify-center min-w-[28px] min-h-[28px] cursor-pointer"
                    title="Pilih atau batal pilih semua hasil tampil"
                  >
                    <input
                      ref={selectAllRef}
                      id="anggota-km-select-all"
                      type="checkbox"
                      aria-label="Pilih semua siswa yang ditampilkan"
                      disabled={isSaving || filteredSiswa.length === 0}
                      className="smp-switch-input w-4 h-4 rounded disabled:opacity-50"
                      checked={isAllFilteredChecked}
                      onChange={(e) => handleToggleAll(e.target.checked)}
                    />
                  </label>
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-[11px] sm:text-xs font-bold uppercase tracking-wider border-b border-indigo-900/40"
                >
                  Nama Lengkap
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-[11px] sm:text-xs font-bold uppercase tracking-wider border-b border-indigo-900/40"
                >
                  NIPD / Kelas
                </th>
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-[11px] sm:text-xs font-bold uppercase tracking-wider border-b border-indigo-900/40"
                >
                  Kelompok Saat Ini
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredSiswa.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-12 text-center text-gray-500 text-sm">
                    Tidak ada siswa yang sesuai pencarian.
                  </td>
                </tr>
              ) : (
                filteredSiswa.map((siswa, idx) => {
                  const isChecked = checkedIds.has(siswa.id);
                  const isCurrent = siswa.kelas_mengaji === kelasData?.nama_kelas;
                  const isOtherClass = Boolean(siswa.kelas_mengaji) && !isCurrent;
                  const inputId = `anggota-km-cb-${siswa.id}`;

                  return (
                    <tr
                      key={siswa.id}
                      onClick={() => handleCheckboxChange(siswa.id)}
                      className={`cursor-pointer transition-colors ${
                        isChecked
                          ? 'bg-primaryContainer/55 hover:bg-primaryContainer/80'
                          : idx % 2 === 1
                            ? 'bg-slate-50/70 hover:bg-gray-50'
                            : 'bg-white hover:bg-gray-50'
                      }`}
                    >
                      <td
                        className="px-4 py-3 text-center border-b border-gray-100"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <label
                          htmlFor={inputId}
                          className="inline-flex items-center justify-center min-w-[32px] min-h-[32px] cursor-pointer"
                        >
                          <input
                            id={inputId}
                            type="checkbox"
                            disabled={isSaving}
                            className="smp-switch-input w-4 h-4 rounded disabled:opacity-50"
                            checked={isChecked}
                            onChange={() => handleCheckboxChange(siswa.id)}
                          />
                        </label>
                      </td>
                      <th
                        scope="row"
                        className="px-4 py-3 font-semibold text-gray-900 border-b border-gray-100 text-left"
                      >
                        {siswa.nama}
                      </th>
                      <td className="px-4 py-3 text-xs text-gray-600 border-b border-gray-100 whitespace-nowrap">
                        <span className="font-mono font-semibold text-gray-800">
                          {siswa.nipd || '-'}
                        </span>
                        <span className="mx-1.5 text-gray-300">•</span>
                        <span>Kelas {siswa.kelas || '-'}</span>
                      </td>
                      <td className="px-4 py-3 border-b border-gray-100 whitespace-nowrap">
                        {isCurrent ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            {siswa.kelas_mengaji} (Kelas ini)
                          </span>
                        ) : isOtherClass ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                            {siswa.kelas_mengaji}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-500 italic">Belum ada kelompok</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Footer */}
      <div className="px-5 py-3.5 border-t border-gray-200 bg-bgSoft flex justify-end gap-2 shrink-0">
        <button
          type="button"
          onClick={handleRequestClose}
          disabled={isSaving}
          className="px-4 py-2.5 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-200/70 transition disabled:opacity-40"
        >
          Batal
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={isSaving || isLoading}
          aria-busy={isSaving}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
        >
          {isSaving ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Save className="w-4 h-4" aria-hidden="true" />
          )}
          <span>{isSaving ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
        </button>
      </div>
    </dialog>
  );
}
