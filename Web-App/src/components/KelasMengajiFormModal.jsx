import { useState, useEffect, useRef } from 'react';
import { supabase } from '../services/supabaseClient';
import Swal from 'sweetalert2';
import { X, Save, Loader2, BookOpen } from 'lucide-react';

export default function KelasMengajiFormModal({ isOpen, onClose, kelasData, onSuccess }) {
  const dialogRef = useRef(null);
  const pressedOutsideRef = useRef(false);

  const [formData, setFormData] = useState({
    nama_kelas: '',
    tingkat: '',
    guru_pengajar: '',
    ruang_id: '',
  });
  const [isSaving, setIsSaving] = useState(false);
  const [ruangList, setRuangList] = useState([]);
  const [guruList, setGuruList] = useState([]);

  useEffect(() => {
    const fetchMasterData = async () => {
      const [ruangRes, guruRes] = await Promise.all([
        supabase.from('data_ruang').select('id, nama_ruang').order('nama_ruang'),
        supabase.from('data_guru').select('nama').is('tanggal_keluar', null).order('nama'),
      ]);
      if (ruangRes.data) setRuangList(ruangRes.data);
      if (guruRes.data) {
        setGuruList([...new Set(guruRes.data.map((g) => g.nama).filter(Boolean))]);
      }
    };
    fetchMasterData();
  }, []);

  useEffect(() => {
    if (kelasData) {
      setFormData({
        nama_kelas: kelasData.nama_kelas || '',
        tingkat:
          kelasData.tingkat !== null && kelasData.tingkat !== undefined
            ? String(kelasData.tingkat)
            : '',
        guru_pengajar: kelasData.guru_pengajar || '',
        ruang_id:
          kelasData.ruang_id !== null && kelasData.ruang_id !== undefined
            ? String(kelasData.ruang_id)
            : '',
      });
    } else {
      setFormData({
        nama_kelas: '',
        tingkat: '',
        guru_pengajar: '',
        ruang_id: '',
      });
    }
  }, [kelasData, isOpen]);

  // Sinkronisasi native <dialog>
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  const handleChange = (e) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    const namaKelasTrimmed = formData.nama_kelas.trim();
    if (!namaKelasTrimmed) {
      Swal.fire({
        icon: 'warning',
        title: 'Data Belum Lengkap',
        text: 'Nama kelas mengaji wajib diisi.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    const parsedTingkat = formData.tingkat === '' ? null : parseInt(formData.tingkat, 10);
    const parsedRuangId = formData.ruang_id === '' ? null : Number(formData.ruang_id);

    const payload = {
      nama_kelas: namaKelasTrimmed,
      tingkat: Number.isFinite(parsedTingkat) ? parsedTingkat : null,
      guru_pengajar: formData.guru_pengajar.trim() || null,
      ruang_id: Number.isFinite(parsedRuangId) ? parsedRuangId : null,
    };

    setIsSaving(true);
    try {
      if (kelasData?.id) {
        const { error } = await supabase
          .from('data_kelas_mengaji')
          .update(payload)
          .eq('id', kelasData.id);
        if (error) throw error;

        // Sinkronkan kelas_mengaji siswa jika nama kelompok diubah
        if (kelasData.nama_kelas && kelasData.nama_kelas !== namaKelasTrimmed) {
          const { error: syncErr } = await supabase
            .from('data_siswa')
            .update({ kelas_mengaji: namaKelasTrimmed })
            .eq('kelas_mengaji', kelasData.nama_kelas);
          if (syncErr) throw syncErr;
        }

        Swal.fire({
          icon: 'success',
          title: 'Berhasil Diperbarui',
          text: 'Data kelas mengaji berhasil diperbarui.',
          timer: 1500,
          showConfirmButton: false,
        });
      } else {
        const { error } = await supabase.from('data_kelas_mengaji').insert([payload]);
        if (error) throw error;
        Swal.fire({
          icon: 'success',
          title: 'Berhasil Ditambahkan',
          text: 'Kelas mengaji baru berhasil ditambahkan.',
          timer: 1500,
          showConfirmButton: false,
        });
      }

      onSuccess?.();
      onClose();
    } catch (err) {
      console.error(err);
      const isDuplicate = String(err?.code || '') === '23505';
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: isDuplicate
          ? `Nama kelas "${namaKelasTrimmed}" sudah terdaftar. Gunakan nama lain.`
          : err?.message || 'Terjadi kesalahan saat menyimpan data.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="kelas-mengaji-form-title"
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
      className="p-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-gray-200 bg-white shadow-2xl overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-gray-100 bg-bgSoft flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <BookOpen className="w-4 h-4" aria-hidden="true" />
          </div>
          <h1 id="kelas-mengaji-form-title" className="text-base font-bold text-primary truncate">
            {kelasData ? 'Edit Kelas Mengaji' : 'Tambah Kelas Mengaji'}
          </h1>
        </div>
        <button
          type="button"
          onClick={handleRequestClose}
          disabled={isSaving}
          aria-label="Tutup dialog"
          className="p-1.5 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-200/70 transition disabled:opacity-40"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div>
          <label htmlFor="km-nama-kelas" className="block text-xs font-bold text-gray-700 mb-1.5">
            Nama Kelas <span className="text-red-600">*</span>
          </label>
          <input
            id="km-nama-kelas"
            name="nama_kelas"
            type="text"
            required
            autoFocus
            disabled={isSaving}
            value={formData.nama_kelas}
            onChange={handleChange}
            placeholder="Contoh: Tahsin A, Iqro 2"
            className="w-full min-h-[42px] px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
          />
          {kelasData?.nama_kelas &&
            formData.nama_kelas.trim() &&
            formData.nama_kelas.trim() !== kelasData.nama_kelas && (
              <p className="mt-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                Seluruh santri pada <strong>{kelasData.nama_kelas}</strong> akan otomatis
                dipindahkan ke <strong>{formData.nama_kelas.trim()}</strong>.
              </p>
            )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="km-tingkat" className="block text-xs font-bold text-gray-700 mb-1.5">
              Tingkat (Angka)
            </label>
            <input
              id="km-tingkat"
              name="tingkat"
              type="number"
              min="1"
              step="1"
              disabled={isSaving}
              value={formData.tingkat}
              onChange={handleChange}
              placeholder="Contoh: 1"
              className="w-full min-h-[42px] px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
            />
          </div>

          <div>
            <label htmlFor="km-ruang" className="block text-xs font-bold text-gray-700 mb-1.5">
              Ruang Kelas
            </label>
            <select
              id="km-ruang"
              name="ruang_id"
              disabled={isSaving}
              value={formData.ruang_id}
              onChange={handleChange}
              className="w-full min-h-[42px] px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
            >
              <option value="">-- Pilih Ruang --</option>
              {ruangList.map((ruang) => (
                <option key={ruang.id} value={String(ruang.id)}>
                  {ruang.nama_ruang}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="km-guru-pengajar" className="block text-xs font-bold text-gray-700 mb-1.5">
            Guru Pengajar (Ustadz/Ustadzah)
          </label>
          <input
            id="km-guru-pengajar"
            name="guru_pengajar"
            type="text"
            list="km-guru-list"
            disabled={isSaving}
            value={formData.guru_pengajar}
            onChange={handleChange}
            placeholder="Pilih atau ketik nama pengajar..."
            className="w-full min-h-[42px] px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary disabled:opacity-60"
          />
          <datalist id="km-guru-list">
            {guruList.map((nama) => (
              <option key={nama} value={nama} />
            ))}
          </datalist>
        </div>

        <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
          <button
            type="button"
            onClick={handleRequestClose}
            disabled={isSaving}
            className="px-4 py-2.5 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition disabled:opacity-40"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={isSaving}
            aria-busy={isSaving}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-60"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-4 h-4" aria-hidden="true" />
            )}
            <span>{isSaving ? 'Menyimpan...' : 'Simpan'}</span>
          </button>
        </div>
      </form>
    </dialog>
  );
}
