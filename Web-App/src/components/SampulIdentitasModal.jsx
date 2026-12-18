import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Printer,
  BookOpen,
  UserSquare2,
  RotateCcw,
  Edit3,
  Eye,
  Users,
  Camera,
} from 'lucide-react';
import SampulIdentitasPrintView, {
  buildSampulIdentitasPrintStyles,
} from './SampulIdentitasPrintView';
import {
  buildIdentitasData,
  loadIdentitasOverrides,
  saveIdentitasOverrides,
  readAllIdentitasOverrides,
  getStudentOverrideKey,
} from '../utils/sampulIdentitasHelper';

const PRINT_SCOPE_OPTIONS = [
  { id: 'both', label: 'Sampul + Identitas', desc: '2 hal/siswa (bolak-balik)' },
  { id: 'sampul', label: 'Sampul Saja', desc: '1 hal/siswa' },
  { id: 'identitas', label: 'Identitas Saja', desc: '1 hal/siswa' },
];

export default function SampulIdentitasModal({
  isOpen,
  onClose,
  mode = 'single', // 'single' | 'massal'
  siswa = null,
  siswaList = [],
  kelasObj = null,
  lembaga = null,
  onConfirmPrint,
}) {
  const [printScope, setPrintScope] = useState('both');
  const [showFotoSiswa, setShowFotoSiswa] = useState(true);
  const [activePreviewPage, setActivePreviewPage] = useState('sampul'); // 'sampul' | 'identitas'

  // Single-student quick-edit form state
  const [formValues, setFormValues] = useState({});

  // Massal defaults for students missing tanggal_masuk / di_kelas
  const [massalDiKelas, setMassalDiKelas] = useState('VII');
  const [massalTanggalDiterima, setMassalTanggalDiterima] = useState('');
  const [massalPreviewIdx, setMassalPreviewIdx] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setPrintScope('both');
    setShowFotoSiswa(true);
    setActivePreviewPage('sampul');
    setMassalPreviewIdx(0);

    if (mode === 'single' && siswa) {
      const saved = loadIdentitasOverrides(siswa);
      const merged = buildIdentitasData(siswa, lembaga, saved);
      setFormValues({
        agama: merged.agama,
        status_keluarga: merged.status_keluarga,
        anak_ke: merged.anak_ke,
        alamat_siswa: merged.alamat_siswa,
        telp_siswa: merged.telp_siswa,
        sekolah_asal: merged.sekolah_asal,
        di_kelas: merged.di_kelas,
        tanggal_diterima: merged.tanggal_diterima,
        nama_ayah: merged.nama_ayah,
        nama_ibu: merged.nama_ibu,
        alamat_ortu: merged.alamat_ortu,
        telp_ortu: merged.telp_ortu,
        pekerjaan_ayah: merged.pekerjaan_ayah,
        pekerjaan_ibu: merged.pekerjaan_ibu,
        nama_wali: merged.nama_wali,
        alamat_wali: merged.alamat_wali,
        telp_wali: merged.telp_wali,
        pekerjaan_wali: merged.pekerjaan_wali,
        lokasi_ttd: merged.lokasi_ttd,
        tanggal_ttd: merged.tanggal_ttd,
      });
    } else if (mode === 'massal') {
      const firstDate = (siswaList || []).find((s) => s?.tanggal_masuk)?.tanggal_masuk || '';
      setMassalDiKelas('VII');
      setMassalTanggalDiterima(firstDate);
    }
  }, [isOpen, mode, siswa, siswaList, lembaga]);

  useEffect(() => {
    if (printScope === 'sampul') setActivePreviewPage('sampul');
    if (printScope === 'identitas') setActivePreviewPage('identitas');
  }, [printScope]);

  const singleItem = useMemo(() => {
    if (mode !== 'single' || !siswa) return null;
    return buildIdentitasData(siswa, lembaga, formValues);
  }, [mode, siswa, lembaga, formValues]);

  const massalItems = useMemo(() => {
    if (mode !== 'massal') return [];
    const allOverrides = readAllIdentitasOverrides();
    return (siswaList || []).map((s) => {
      const saved = allOverrides[getStudentOverrideKey(s)] || {};
      return buildIdentitasData(s, lembaga, saved, {
        defaultDiKelas: massalDiKelas,
        defaultTanggalDiterima: massalTanggalDiterima,
      });
    });
  }, [mode, siswaList, lembaga, massalDiKelas, massalTanggalDiterima]);

  if (!isOpen) return null;

  const previewItem =
    mode === 'single'
      ? singleItem
      : massalItems[massalPreviewIdx] || massalItems[0] || null;

  const totalStudents = mode === 'single' ? (singleItem ? 1 : 0) : massalItems.length;
  const pagesPerStudent = printScope === 'both' ? 2 : 1;
  const totalPages = totalStudents * pagesPerStudent;

  const handleFieldChange = (field, value) => {
    setFormValues((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'tanggal_diterima' && prev.tanggal_ttd === prev.tanggal_diterima) {
        next.tanggal_ttd = value;
      }
      return next;
    });
  };

  const handleResetSingle = () => {
    if (!siswa) return;
    saveIdentitasOverrides(siswa, {});
    const fresh = buildIdentitasData(siswa, lembaga, {});
    setFormValues({
      agama: fresh.agama,
      status_keluarga: fresh.status_keluarga,
      anak_ke: fresh.anak_ke,
      alamat_siswa: fresh.alamat_siswa,
      telp_siswa: fresh.telp_siswa,
      sekolah_asal: fresh.sekolah_asal,
      di_kelas: fresh.di_kelas,
      tanggal_diterima: fresh.tanggal_diterima,
      nama_ayah: fresh.nama_ayah,
      nama_ibu: fresh.nama_ibu,
      alamat_ortu: fresh.alamat_ortu,
      telp_ortu: fresh.telp_ortu,
      pekerjaan_ayah: fresh.pekerjaan_ayah,
      pekerjaan_ibu: fresh.pekerjaan_ibu,
      nama_wali: fresh.nama_wali,
      alamat_wali: fresh.alamat_wali,
      telp_wali: fresh.telp_wali,
      pekerjaan_wali: fresh.pekerjaan_wali,
      lokasi_ttd: fresh.lokasi_ttd,
      tanggal_ttd: fresh.tanggal_ttd,
    });
  };

  const handlePrintClick = () => {
    if (mode === 'single' && siswa && singleItem) {
      saveIdentitasOverrides(siswa, formValues);
      onConfirmPrint({
        items: [singleItem],
        printScope,
        showFotoSiswa,
      });
    } else if (mode === 'massal' && massalItems.length > 0) {
      onConfirmPrint({
        items: massalItems,
        printScope,
        showFotoSiswa,
      });
    }
  };

  // Scale factor for clean A4 preview (210mm = ~793.7px at 96dpi -> scale 0.56 = ~444px wide)
  const PREVIEW_SCALE = 0.54;
  const PREVIEW_W = Math.round(793.7 * PREVIEW_SCALE);
  const PREVIEW_H = Math.round(1122.5 * PREVIEW_SCALE);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 print:hidden"
      onClick={onClose}
    >
      <style>{buildSampulIdentitasPrintStyles()}</style>
      <div
        className="bg-white rounded-2xl shadow-2xl border border-gray-200 w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* HEADER */}
        <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between gap-3 bg-white shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              {mode === 'massal' ? <Users size={20} /> : <BookOpen size={20} />}
            </div>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-bold text-gray-800 truncate">
                {mode === 'massal'
                  ? `Cetak Massal Sampul & Identitas — Kelas ${kelasObj?.nama_kelas || ''}`
                  : `Cetak Sampul & Identitas — ${siswa?.nama || ''}`}
              </h3>
              <p className="text-xs text-gray-500">
                Format resmi A4 Portrait (210 &times; 297 mm) &bull; {totalStudents} siswa ({totalPages} halaman)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition"
            title="Tutup"
          >
            <X size={20} />
          </button>
        </div>

        {/* BODY */}
        <div className="flex-1 overflow-y-auto bg-bgSoft p-4 sm:p-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* PANEL KIRI: PENGATURAN & EDIT CEPAT */}
            <div className="lg:col-span-5 space-y-4">
              {/* Pilihan Mode Cetak */}
              <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm space-y-3">
                <div className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Halaman yang Dicetak
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {PRINT_SCOPE_OPTIONS.map((opt) => {
                    const active = printScope === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPrintScope(opt.id)}
                        className={`p-2.5 rounded-xl border text-left transition ${
                          active
                            ? 'bg-primary text-white border-primary shadow-sm'
                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        <div className="text-xs font-bold leading-tight">{opt.label}</div>
                        <div
                          className={`text-[10px] mt-0.5 ${
                            active ? 'text-blue-100' : 'text-gray-400'
                          }`}
                        >
                          {opt.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Toggle Foto 3x4 */}
                <label className="flex items-center justify-between gap-3 pt-2 border-t border-gray-100 cursor-pointer">
                  <div className="flex items-center gap-2 text-xs font-semibold text-gray-700">
                    <Camera size={15} className="text-primary shrink-0" />
                    <span>Tampilkan Foto Siswa 3&times;4 (jika tersedia)</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={showFotoSiswa}
                    onChange={(e) => setShowFotoSiswa(e.target.checked)}
                    className="w-4 h-4 accent-primary rounded cursor-pointer"
                  />
                </label>
                <p className="text-[11px] text-gray-400 leading-relaxed">
                  Jika siswa belum memiliki foto profil (atau opsi dimatikan), area 3&times;4 cm otomatis menampilkan siluet abu-abu standar e-Rapor.
                </p>
              </div>

              {/* Quick Edit (Single) atau Pengaturan Default (Massal) */}
              {mode === 'single' ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-gray-100">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-700">
                      <Edit3 size={14} className="text-primary" />
                      <span>Edit Cepat Data Identitas</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetSingle}
                      className="text-[11px] font-semibold text-gray-500 hover:text-primary flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-gray-100 transition"
                      title="Kembalikan ke data asli data_siswa"
                    >
                      <RotateCcw size={12} /> Reset DB
                    </button>
                  </div>
                  <p className="text-[11px] text-gray-500">
                    Perubahan di sini otomatis tersimpan di perangkat ini untuk siswa bersangkutan saat mencetak.
                  </p>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">5. Agama</label>
                      <input
                        type="text"
                        value={formValues.agama ?? ''}
                        onChange={(e) => handleFieldChange('agama', e.target.value)}
                        placeholder="Islam"
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">7. Anak ke</label>
                      <input
                        type="text"
                        value={formValues.anak_ke ?? ''}
                        onChange={(e) => handleFieldChange('anak_ke', e.target.value)}
                        placeholder="Misal: 1"
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>

                    <div className="col-span-2">
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">6. Status dalam Keluarga</label>
                      <input
                        type="text"
                        value={formValues.status_keluarga ?? ''}
                        onChange={(e) => handleFieldChange('status_keluarga', e.target.value)}
                        placeholder="Misal: Anak Kandung"
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>

                    <div className="col-span-2">
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">8. Alamat Peserta Didik</label>
                      <input
                        type="text"
                        value={formValues.alamat_siswa ?? ''}
                        onChange={(e) => handleFieldChange('alamat_siswa', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">9. Nomor Telepon Rumah</label>
                      <input
                        type="text"
                        value={formValues.telp_siswa ?? ''}
                        onChange={(e) => handleFieldChange('telp_siswa', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">10. Sekolah Asal</label>
                      <input
                        type="text"
                        value={formValues.sekolah_asal ?? ''}
                        onChange={(e) => handleFieldChange('sekolah_asal', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">11. Diterima di Kelas</label>
                      <input
                        type="text"
                        value={formValues.di_kelas ?? ''}
                        onChange={(e) => handleFieldChange('di_kelas', e.target.value)}
                        placeholder="VII"
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">11. Pada Tanggal</label>
                      <input
                        type="text"
                        value={formValues.tanggal_diterima ?? ''}
                        onChange={(e) => handleFieldChange('tanggal_diterima', e.target.value)}
                        placeholder="15 Juli 2025"
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">14a. Pekerjaan Ayah</label>
                      <input
                        type="text"
                        value={formValues.pekerjaan_ayah ?? ''}
                        onChange={(e) => handleFieldChange('pekerjaan_ayah', e.target.value)}
                        placeholder="Misal: Wiraswasta"
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">14b. Pekerjaan Ibu</label>
                      <input
                        type="text"
                        value={formValues.pekerjaan_ibu ?? ''}
                        onChange={(e) => handleFieldChange('pekerjaan_ibu', e.target.value)}
                        placeholder="Misal: Tidak bekerja"
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>

                    <div className="col-span-2">
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">13. Alamat Orang Tua</label>
                      <input
                        type="text"
                        value={formValues.alamat_ortu ?? ''}
                        onChange={(e) => handleFieldChange('alamat_ortu', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">13. Telp Orang Tua</label>
                      <input
                        type="text"
                        value={formValues.telp_ortu ?? ''}
                        onChange={(e) => handleFieldChange('telp_ortu', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">15. Nama Wali Siswa</label>
                      <input
                        type="text"
                        value={formValues.nama_wali ?? ''}
                        onChange={(e) => handleFieldChange('nama_wali', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>

                    <div className="col-span-2">
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">16. Alamat Wali Peserta Didik</label>
                      <input
                        type="text"
                        value={formValues.alamat_wali ?? ''}
                        onChange={(e) => handleFieldChange('alamat_wali', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">16. Telp Wali</label>
                      <input
                        type="text"
                        value={formValues.telp_wali ?? ''}
                        onChange={(e) => handleFieldChange('telp_wali', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">17. Pekerjaan Wali</label>
                      <input
                        type="text"
                        value={formValues.pekerjaan_wali ?? ''}
                        onChange={(e) => handleFieldChange('pekerjaan_wali', e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">Kota/Kec. TTD Kepsek</label>
                      <input
                        type="text"
                        value={formValues.lokasi_ttd ?? ''}
                        onChange={(e) => handleFieldChange('lokasi_ttd', e.target.value)}
                        placeholder="Compreng"
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">Tanggal TTD Kepsek</label>
                      <input
                        type="text"
                        value={formValues.tanggal_ttd ?? ''}
                        onChange={(e) => handleFieldChange('tanggal_ttd', e.target.value)}
                        placeholder="15 Juli 2025"
                        className="w-full px-2.5 py-1.5 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-lg focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-gray-700 pb-2 border-b border-gray-100">
                    Pengaturan Default Massal
                  </div>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Setiap siswa menggunakan data otomatis dari <strong>Data Siswa</strong> ditambah hasil edit cepat per siswa yang pernah disimpan. Pengaturan di bawah dipakai jika data tanggal masuk siswa masih kosong.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        Default Diterima di Kelas
                      </label>
                      <input
                        type="text"
                        value={massalDiKelas}
                        onChange={(e) => setMassalDiKelas(e.target.value)}
                        placeholder="VII"
                        className="w-full px-3 py-2 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary outline-none font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        Fallback Tanggal Diterima
                      </label>
                      <input
                        type="date"
                        value={massalTanggalDiterima}
                        onChange={(e) => setMassalTanggalDiterima(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary outline-none"
                      />
                    </div>
                  </div>

                  {massalItems.length > 1 && (
                    <div className="pt-2 border-t border-gray-100">
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        Pratinjau Siswa ({massalPreviewIdx + 1} / {massalItems.length})
                      </label>
                      <select
                        value={massalPreviewIdx}
                        onChange={(e) => setMassalPreviewIdx(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary outline-none font-semibold"
                      >
                        {massalItems.map((it, idx) => (
                          <option key={it.siswaId || idx} value={idx}>
                            {idx + 1}. {it.nama_lengkap} ({it.nipd || '-'})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* PANEL KANAN: PRATINJAU A4 LANGSUNG */}
            <div className="lg:col-span-7 bg-white rounded-2xl border border-gray-200 p-4 shadow-sm flex flex-col items-center">
              <div className="w-full flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-gray-100">
                <div className="flex items-center gap-2 text-xs font-bold text-gray-700">
                  <Eye size={15} className="text-primary" />
                  <span>Pratinjau Presisi A4 (210 &times; 297 mm)</span>
                </div>
                {printScope === 'both' && (
                  <div className="inline-flex rounded-xl bg-gray-100 p-1 gap-1">
                    <button
                      type="button"
                      onClick={() => setActivePreviewPage('sampul')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                        activePreviewPage === 'sampul'
                          ? 'bg-primary text-white shadow-sm'
                          : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      <BookOpen size={13} /> Hal 1: Sampul
                    </button>
                    <button
                      type="button"
                      onClick={() => setActivePreviewPage('identitas')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                        activePreviewPage === 'identitas'
                          ? 'bg-primary text-white shadow-sm'
                          : 'text-gray-600 hover:text-gray-900'
                      }`}
                    >
                      <UserSquare2 size={13} /> Hal 2: Identitas
                    </button>
                  </div>
                )}
              </div>

              {previewItem ? (
                <div className="w-full overflow-x-auto flex justify-center py-2 bg-gray-100/80 rounded-xl border border-gray-200">
                  <div
                    style={{
                      width: `${PREVIEW_W}px`,
                      height: `${PREVIEW_H}px`,
                      position: 'relative',
                      overflow: 'hidden',
                      boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
                      background: '#ffffff',
                      flexShrink: 0,
                    }}
                  >
                    <div
                      style={{
                        transform: `scale(${PREVIEW_SCALE})`,
                        transformOrigin: 'top left',
                        width: '210mm',
                        height: '297mm',
                      }}
                    >
                      <SampulIdentitasPrintView
                        items={[previewItem]}
                        printScope={
                          printScope === 'both' ? activePreviewPage : printScope
                        }
                        showFotoSiswa={showFotoSiswa}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="py-16 text-center text-sm text-gray-400">
                  Tidak ada data siswa untuk ditampilkan.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* FOOTER */}
        <div className="px-5 py-3.5 border-t border-gray-200 bg-white flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 shrink-0">
          <div className="text-xs text-gray-500">
            Tip cetak: Pilih ukuran kertas <strong>A4</strong>, margin <strong>None/Default</strong>, dan aktifkan <strong>Background graphics</strong> agar logo &amp; warna tampil sempurna.
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handlePrintClick}
              disabled={totalStudents === 0}
              className="px-5 py-2 rounded-xl text-xs font-bold bg-primary hover:bg-blue-900 disabled:bg-gray-400 text-white shadow-md transition flex items-center justify-center gap-2"
            >
              <Printer size={15} />
              {mode === 'massal'
                ? `Cetak Massal (${totalPages} Hal)`
                : `Cetak Sekarang (${totalPages} Hal)`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
