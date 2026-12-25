import React, { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { Save, RefreshCw, AlertCircle, Printer, ClipboardList, Plus, Trash2, Loader2 } from 'lucide-react';
import { isBosItem, BOS_PINDAHAN_NOMINAL, BOS_PINDAHAN_MIN_YEAR } from '../utils/biayaMutuHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

const defaultItems = [
  { id: 1, uraian: 'PPDB', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 2, uraian: 'Daftar Ulang', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 3, uraian: 'SDP', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 4, uraian: 'MPLS', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 5, uraian: 'Attribut', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 6, uraian: 'Meeting Class', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 7, uraian: 'Jas', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 8, uraian: 'Kaos', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 9, uraian: 'Semester', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 10, uraian: 'Kitab', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 11, uraian: 'PHBI', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 20, uraian: 'PHBN', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 12, uraian: 'Sampul Raport', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 13, uraian: 'OSIS', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 21, uraian: 'Pramuka', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 14, uraian: 'UKS', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 15, uraian: 'Akhirussanah', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 16, uraian: 'Ijazah', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 17, uraian: 'Ujian Kelulusan', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 18, uraian: 'Zarkasi', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 19, uraian: 'TKA', tingkat7: 0, tingkat8: 0, tingkat9: 0 },
  { id: 22, uraian: 'Dana BOS', tingkat7: 0, tingkat8: 0, tingkat9: 0 }
];

export default function InputBiayaPengembanganMutu() {
  const stickyHeaderRef = useStickyPageHeader();
  const now = new Date();
  const currentYear = now.getFullYear();
  const defaultTahun =
    now.getMonth() >= 6 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  const tahunOptions = Array.from({ length: currentYear + 1 - 2023 + 1 }, (_, i) => {
    const y = 2023 + i;
    return `${y}/${y + 1}`;
  });

  const [tahunPelajaran, setTahunPelajaran] = useState(defaultTahun);
  const [semester, setSemester] = useState('Tahunan');
  const [tipeSiswa, setTipeSiswa] = useState('Siswa Baru');
  const [anggaran, setAnggaran] = useState(defaultItems);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [recordId, setRecordId] = useState(null);
  const [kepsekInfo, setKepsekInfo] = useState({ nama: '', nip: '' });
  const [bendaharaInfo, setBendaharaInfo] = useState({ nama: '', nip: '' });

  useEffect(() => {
    const fetchPejabat = async () => {
      try {
        const [lembagaRes, jabatanRes] = await Promise.all([
          supabase.from('data_lembaga').select('kepala_sekolah, nama_kepsek, nip_kepsek').limit(1).maybeSingle(),
          supabase
            .from('jabatan_guru')
            .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, data_guru(nama, nip, tanggal_keluar)'),
        ]);
        const lembaga = lembagaRes.data || null;
        const activeJabatan = (jabatanRes.data || []).filter((j) => !j.data_guru?.tanggal_keluar);

        const kepsekRow = activeJabatan.find((j) => {
          const allJ = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          return allJ.includes('kepala sekolah') || allJ.includes('kepsek');
        });
        setKepsekInfo({
          nama: kepsekRow?.data_guru?.nama || lembaga?.kepala_sekolah || lembaga?.nama_kepsek || '',
          nip: kepsekRow?.data_guru?.nip || lembaga?.nip_kepsek || '',
        });

        const bendaharaRow =
          activeJabatan.find((j) => {
            const roles = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .map((r) => String(r).toLowerCase());
            return roles.some((r) => r.includes('bendahara sekolah'));
          }) ||
          activeJabatan.find((j) => {
            const roles = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .map((r) => String(r).toLowerCase());
            return roles.some((r) => r.includes('bendahara') && !r.includes('bos') && !r.includes('panitia'));
          }) ||
          activeJabatan.find((j) => {
            const allJ = [j.jabatan_utama, j.jabatan_lain_1, j.jabatan_lain_2, j.jabatan_lain_3]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            return allJ.includes('bendahara');
          });
        setBendaharaInfo({
          nama: bendaharaRow?.data_guru?.nama || '',
          nip: bendaharaRow?.data_guru?.nip || '',
        });
      } catch (err) {
        console.error('Error fetching pejabat:', err);
      }
    };
    fetchPejabat();
  }, []);

  useEffect(() => {
    fetchData();
  }, [tahunPelajaran, semester, tipeSiswa]);

  const fetchData = async () => {
    if (!tahunPelajaran || !semester || !tipeSiswa) return;
    setIsLoading(true);
    setMessage(null);
    try {
      const { data, error } = await supabase
        .from('biaya_pengembangan_mutu')
        .select('*')
        .eq('tahun_pelajaran', tahunPelajaran)
        .eq('semester', semester)
        .eq('tipe_siswa', tipeSiswa)
        .maybeSingle();

      if (error) throw error;

      if (data) {
        setRecordId(data.id);
        if (data.data_anggaran && data.data_anggaran.length > 0) {
          setAnggaran(data.data_anggaran);
        } else {
          setAnggaran(defaultItems);
        }
      } else {
        setRecordId(null);
        
        // Ambil konfigurasi terakhir yang pernah disimpan sebagai template
        const { data: latestData } = await supabase
          .from('biaya_pengembangan_mutu')
          .select('data_anggaran')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (latestData && latestData.data_anggaran && latestData.data_anggaran.length > 0) {
          // Reset angkanya menjadi 0 agar siap diisi, tapi daftar itemnya mengikuti yang terakhir
          const templateItems = latestData.data_anggaran.map(item => ({
            ...item,
            tingkat7: 0,
            tingkat8: 0,
            tingkat9: 0
          }));
          setAnggaran(templateItems);
        } else {
          setAnggaran(defaultItems);
        }
      }
    } catch (error) {
      console.error('Error fetching data:', error);
      setMessage({ type: 'error', text: 'Gagal memuat data' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (id, field, value) => {
    // Remove non-numeric characters for valid parsing
    const numericValue = value.replace(/[^0-9]/g, '');
    const num = numericValue ? parseInt(numericValue, 10) : 0;
    
    setAnggaran(prev => prev.map(item => 
      item.id === id ? { ...item, [field]: num } : item
    ));
  };

  const handleUraianChange = (id, value) => {
    setAnggaran(prev => prev.map(item => 
      item.id === id ? { ...item, uraian: value } : item
    ));
  };

  const handleAddItem = () => {
    const newItem = {
      id: Date.now(),
      uraian: '',
      tingkat7: 0,
      tingkat8: 0,
      tingkat9: 0
    };
    setAnggaran([...anggaran, newItem]);
  };

  const handleDeleteItem = (id) => {
    setAnggaran(prev => prev.filter(item => item.id !== id));
  };

  const handleSave = async () => {
    setIsSaving(true);
    setMessage(null);
    try {
      const payload = {
        tahun_pelajaran: tahunPelajaran,
        semester: semester,
        tipe_siswa: tipeSiswa,
        data_anggaran: anggaran
      };

      if (recordId) {
        // Update
        const { error } = await supabase
          .from('biaya_pengembangan_mutu')
          .update(payload)
          .eq('id', recordId);
        if (error) throw error;
      } else {
        // Insert
        const { data, error } = await supabase
          .from('biaya_pengembangan_mutu')
          .insert([payload])
          .select()
          .single();
        if (error) throw error;
        if (data) setRecordId(data.id);
      }

      setMessage({ type: 'success', text: 'Data berhasil disimpan!' });
      
      // Auto clear message after 3 seconds
      setTimeout(() => setMessage(null), 3000);
    } catch (error) {
      console.error('Error saving data:', error);
      setMessage({ type: 'error', text: 'Gagal menyimpan data: ' + error.message });
    } finally {
      setIsSaving(false);
    }
  };

  // Utility to format number as Rupiah
  const formatRupiah = (number) => {
    return new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0
    }).format(number);
  };

  const selectedStartYear = parseInt(String(tahunPelajaran || '').split('/')[0], 10) || 0;
  const isBosRuleYear = selectedStartYear >= BOS_PINDAHAN_MIN_YEAR;
  const entryGradeForTipe =
    tipeSiswa === 'Pindahan Kelas 8' ? 8 : tipeSiswa === 'Pindahan Kelas 9' ? 9 : 7;

  const nonBosItems = anggaran.filter((item) => !isBosItem(item));
  const bosItems = anggaran.filter((item) => isBosItem(item));

  const totalTingkat7 = nonBosItems.reduce((sum, item) => sum + (item.tingkat7 || item.kelas7 || 0), 0);
  const totalTingkat8 = nonBosItems.reduce((sum, item) => sum + (item.tingkat8 || item.kelas8 || 0), 0);
  const totalTingkat9 = nonBosItems.reduce((sum, item) => sum + (item.tingkat9 || item.kelas9 || 0), 0);
  const grandTotal = totalTingkat7 + totalTingkat8 + totalTingkat9;

  const rawBos7 = bosItems.reduce((sum, item) => sum + (item.tingkat7 || item.kelas7 || 0), 0);
  const rawBos8 = bosItems.reduce((sum, item) => sum + (item.tingkat8 || item.kelas8 || 0), 0);
  const rawBos9 = bosItems.reduce((sum, item) => sum + (item.tingkat9 || item.kelas9 || 0), 0);
  const effBos7 = entryGradeForTipe === 7 && isBosRuleYear ? (rawBos7 > 0 ? rawBos7 : BOS_PINDAHAN_NOMINAL) : 0;
  const effBos8 = entryGradeForTipe === 8 && isBosRuleYear ? (rawBos8 > 0 ? rawBos8 : BOS_PINDAHAN_NOMINAL) : 0;
  const effBos9 = entryGradeForTipe === 9 && isBosRuleYear ? (rawBos9 > 0 ? rawBos9 : BOS_PINDAHAN_NOMINAL) : 0;

  const handleCetak = () => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) return;

    const tanggalCetak = new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });

    const rowsHtml = anggaran
      .map((item, idx) => {
        const t7 = item.tingkat7 || item.kelas7 || 0;
        const t8 = item.tingkat8 || item.kelas8 || 0;
        const t9 = item.tingkat9 || item.kelas9 || 0;
        const itemIsBos = isBosItem(item);
        return `
          <tr style="${itemIsBos ? 'background:#fffbeb;' : ''}">
            <td style="text-align:center;">${idx + 1}</td>
            <td>
              <strong>${item.uraian || '-'}</strong>
              ${itemIsBos ? '<div style="font-size:10px;color:#92400e;">Kondisional: khusus masuk &gt; 31 Agu</div>' : ''}
            </td>
            <td style="text-align:right;">${t7 > 0 ? formatRupiah(t7) : '-'}</td>
            <td style="text-align:right;">${t8 > 0 ? formatRupiah(t8) : '-'}</td>
            <td style="text-align:right;">${t9 > 0 ? formatRupiah(t9) : '-'}</td>
          </tr>
        `;
      })
      .join('');

    const bosRowHtml = isBosRuleYear
      ? `
        <tr style="background:#fffbeb;font-weight:700;">
          <td colspan="2" style="text-align:right;">TOTAL JIKA DAFTAR / PINDAH &gt; 31 AGU (+ Dana BOS)</td>
          <td style="text-align:right;">${effBos7 > 0 ? formatRupiah(totalTingkat7 + effBos7) : '-'}</td>
          <td style="text-align:right;">${effBos8 > 0 ? formatRupiah(totalTingkat8 + effBos8) : '-'}</td>
          <td style="text-align:right;">${effBos9 > 0 ? formatRupiah(totalTingkat9 + effBos9) : '-'}</td>
        </tr>
      `
      : '';

    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="UTF-8" />
        <title>Rincian Biaya Pengembangan Mutu - ${tahunPelajaran} (${tipeSiswa})</title>
        <style>
          @page { size: A4 portrait; margin: 15mm; }
          body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 12px; margin: 0; }
          .kop { text-align: center; border-bottom: 3px double #111; padding-bottom: 10px; margin-bottom: 16px; }
          .kop h1 { margin: 0; font-size: 16px; letter-spacing: 0.5px; }
          .kop p { margin: 3px 0 0; font-size: 11px; color: #333; }
          .meta { display: flex; justify-content: space-between; margin-bottom: 12px; font-size: 12px; }
          table { width: 100%; border-collapse: collapse; margin-top: 8px; }
          th, td { border: 1px solid #222; padding: 6px 8px; }
          th { background: #f3f4f6; text-align: center; font-weight: 700; font-size: 11px; }
          tfoot td { font-weight: 700; background: #f9fafb; }
          .summary { margin-top: 10px; text-align: right; font-size: 13px; font-weight: 700; }
          .ttd { display: flex; justify-content: space-between; margin-top: 36px; text-align: center; }
          .ttd-box { width: 220px; }
          .ttd-space { height: 64px; }
        </style>
      </head>
      <body>
        <div class="kop">
          <h1>RINCIAN BIAYA PENGEMBANGAN MUTU SISWA</h1>
          <p>SMP IT HIDAYATUL MUBTADI-IEN</p>
        </div>
        <div class="meta">
          <div><strong>Tahun Pelajaran (Angkatan):</strong> ${tahunPelajaran}</div>
          <div><strong>Tipe Siswa:</strong> ${tipeSiswa}</div>
        </div>
        <table>
          <thead>
            <tr>
              <th rowspan="2" style="width:36px;">No.</th>
              <th rowspan="2">URAIAN</th>
              <th colspan="3">ANGGARAN</th>
            </tr>
            <tr>
              <th style="width:130px;">TINGKAT 7</th>
              <th style="width:130px;">TINGKAT 8</th>
              <th style="width:130px;">TINGKAT 9</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="2" style="text-align:right;">JUMLAH TARIF NORMAL (Masuk ≤ 31 Agu)</td>
              <td style="text-align:right;">${formatRupiah(totalTingkat7)}</td>
              <td style="text-align:right;">${formatRupiah(totalTingkat8)}</td>
              <td style="text-align:right;">${formatRupiah(totalTingkat9)}</td>
            </tr>
            ${bosRowHtml}
          </tfoot>
        </table>
        <div class="summary">Total Keseluruhan (Tarif Normal): ${formatRupiah(grandTotal)}</div>
        <div class="ttd">
          <div class="ttd-box">
            <div>Mengetahui,</div>
            <div>Kepala Sekolah</div>
            <div class="ttd-space"></div>
            <div><strong style="text-decoration:underline;">${kepsekInfo.nama || '__________________________'}</strong></div>
            ${kepsekInfo.nip && kepsekInfo.nip !== '-' ? `<div style="font-size:11px;margin-top:2px;">NIP. ${kepsekInfo.nip}</div>` : ''}
          </div>
          <div class="ttd-box">
            <div>Compreng, ${tanggalCetak}</div>
            <div>Bendahara Sekolah</div>
            <div class="ttd-space"></div>
            <div><strong style="text-decoration:underline;">${bendaharaInfo.nama || '__________________________'}</strong></div>
            ${bendaharaInfo.nip && bendaharaInfo.nip !== '-' ? `<div style="font-size:11px;margin-top:2px;">NIP. ${bendaharaInfo.nip}</div>` : ''}
          </div>
        </div>
      </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => printWindow.print(), 250);
  };

  return (
    <div className="space-y-[26px]">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <ClipboardList size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Biaya Pengembangan Mutu
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Konfigurasi rincian biaya pengembangan mutu siswa berdasarkan angkatan & tipe siswa.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={fetchData}
              disabled={isLoading || isSaving}
              className="bg-white border border-gray-200 text-gray-700 px-3.5 py-2 rounded-xl font-bold shadow-xs hover:bg-gray-50 transition flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Refresh
            </button>
            <button
              onClick={handleCetak}
              disabled={isLoading}
              className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-4 py-2.5 rounded-[10px] font-bold transition flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              <Printer size={14} /> Cetak
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving || isLoading}
              className="bg-primary hover:bg-primary/90 text-white px-4 py-2.5 rounded-[10px] font-bold shadow-sm transition flex items-center gap-1.5 text-xs disabled:opacity-50"
            >
              {isSaving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              <span>{isSaving ? 'Menyimpan...' : 'Simpan Data'}</span>
            </button>
          </div>
        </div>
      </header>

      {message && (
        <div
          role="status"
          aria-live="polite"
          className={`p-4 rounded-2xl flex items-start gap-3 text-sm ${
            message.type === 'success'
              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              : 'bg-red-50 text-red-700 border border-red-200'
          }`}
        >
          <AlertCircle size={18} className="shrink-0 mt-0.5" />
          <div className="font-semibold">{message.text}</div>
        </div>
      )}

      {/* Filters Card */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="w-full">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              Tahun Pelajaran (Angkatan Masuk)
            </label>
            <select
              value={tahunPelajaran}
              onChange={(e) => setTahunPelajaran(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 text-gray-900 text-sm font-semibold rounded-xl focus:ring-2 focus:ring-primary focus:bg-white block px-3.5 py-2 outline-none cursor-pointer"
            >
              {tahunOptions.map((tp) => (
                <option key={tp} value={tp}>
                  {tp}
                </option>
              ))}
            </select>
          </div>
          <div className="w-full">
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              Tipe Siswa
            </label>
            <select
              value={tipeSiswa}
              onChange={(e) => setTipeSiswa(e.target.value)}
              className="w-full bg-gray-50 border border-gray-200 text-gray-900 text-sm font-semibold rounded-xl focus:ring-2 focus:ring-primary focus:bg-white block px-3.5 py-2 outline-none cursor-pointer"
            >
              <option value="Siswa Baru">Siswa Baru</option>
              <option value="Pindahan Kelas 8">Pindahan Kelas 8</option>
              <option value="Pindahan Kelas 9">Pindahan Kelas 9</option>
            </select>
          </div>
        </div>
      </div>

      {/* Info Ketentuan Pindahan & Dana BOS */}
      <div className="bg-primaryContainer/70 border border-indigo-200 rounded-2xl p-4 text-xs md:text-sm text-indigo-950 space-y-1.5">
        <div className="font-bold text-primary flex items-center gap-2">
          <AlertCircle size={16} className="shrink-0" />
          <span>Ketentuan Otomatis Tagihan Siswa Baru, Pindahan &amp; Dana BOS</span>
        </div>
        <ul className="list-disc pl-5 space-y-1 text-indigo-900/90">
          <li>
            <strong>Pindahan Kelas 7</strong> tidak terkategori Pindahan terpisah, melainkan otomatis mengikuti rincian tarif <strong>Siswa Baru</strong> sesuai angkatannya.
          </li>
          <li>
            Mulai <strong>Angkatan 2026/2027 dst.</strong>, <strong>semua siswa</strong> (baik <strong>Siswa Baru Kelas 7</strong> maupun <strong>Pindahan Kelas 7, 8, atau 9</strong>) dengan <strong>Tanggal Masuk setelah 31 Agustus</strong> pada tahun masuknya otomatis dikenakan tambahan <strong>Pengganti Dana BOS Rp 1.160.000</strong> (khusus di tingkat tahun masuk). Jika daftar/masuk <strong>s/d 31 Agustus</strong>, komponen Dana BOS otomatis bernilai <strong>Rp 0</strong>.
          </li>
          <li>
            <strong>Cara input nominal Pengganti Dana BOS:</strong> cukup isi pada baris <strong>Dana BOS</strong> (ditandai kuning di bawah) di kolom tingkat masuknya (misal <strong>Tingkat 7</strong> untuk Siswa Baru, <strong>Tingkat 8</strong> untuk Pindahan Kls 8, <strong>Tingkat 9</strong> untuk Pindahan Kls 9). Jika dikosongkan/0, sistem otomatis memakai standar <strong>Rp 1.160.000</strong>.
          </li>
        </ul>
      </div>

      {/* Table Card (Pola 1 Sticky Header) */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-clip">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky-page-thead bg-primary text-white">
            <tr>
              <th rowSpan={2} className="border-b border-r border-indigo-900/40 px-3 py-3 text-center w-12 font-bold uppercase tracking-wider">No.</th>
              <th rowSpan={2} className="border-b border-r border-indigo-900/40 px-3 py-3 text-left font-bold uppercase tracking-wider">Uraian</th>
              <th colSpan={3} className="border-b border-r border-indigo-900/40 px-3 py-2 text-center font-bold uppercase tracking-wider">Anggaran</th>
              <th rowSpan={2} className="border-b border-indigo-900/40 px-3 py-3 text-center w-24 font-bold uppercase tracking-wider">Aksi</th>
            </tr>
            <tr className="bg-[#273096]">
              <th className="border-b border-r border-indigo-900/40 px-3 py-2 text-center font-bold uppercase tracking-wider">Tingkat 7</th>
              <th className="border-b border-r border-indigo-900/40 px-3 py-2 text-center font-bold uppercase tracking-wider">Tingkat 8</th>
              <th className="border-b border-r border-indigo-900/40 px-3 py-2 text-center font-bold uppercase tracking-wider">Tingkat 9</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm">
            {isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-3 py-3 text-center"><div className="h-4 w-6 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  <td className="px-3 py-3"><div className="h-4 w-44 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-3 py-3"><div className="h-4 w-24 bg-gray-200 rounded animate-pulse ml-auto" /></td>
                  <td className="px-3 py-3"><div className="h-4 w-24 bg-gray-200 rounded animate-pulse ml-auto" /></td>
                  <td className="px-3 py-3"><div className="h-4 w-24 bg-gray-200 rounded animate-pulse ml-auto" /></td>
                  <td className="px-3 py-3 text-center"><div className="h-7 w-16 bg-gray-200 rounded-lg animate-pulse mx-auto" /></td>
                </tr>
              ))
            ) : (
              anggaran.map((item, index) => {
                const itemIsBos = isBosItem(item);
                return (
                  <tr key={item.id} className={itemIsBos ? 'bg-amber-50/70 hover:bg-amber-50 transition-colors' : 'hover:bg-slate-50 transition-colors'}>
                    <td className="px-3 py-2 border-r border-gray-100 text-center text-gray-500 font-medium">
                      {index + 1}
                    </td>
                    <td className="px-2 py-1.5 border-r border-gray-100 font-medium text-gray-800">
                      <input
                        type="text"
                        value={item.uraian}
                        onChange={(e) => handleUraianChange(item.id, e.target.value)}
                        placeholder="Nama Uraian"
                        className="w-full px-3 py-1.5 border border-transparent hover:border-gray-300 focus:border-primary focus:ring-1 focus:ring-primary rounded-lg transition-all outline-none bg-transparent hover:bg-white focus:bg-white font-semibold"
                      />
                      {itemIsBos && (
                        <div className="px-3 pb-1 text-[11px] font-semibold text-amber-800">
                          Kondisional: khusus masuk &gt; 31 Agu (masuk ≤ 31 Agu otomatis Rp 0)
                        </div>
                      )}
                    </td>
                    {['tingkat7', 'tingkat8', 'tingkat9'].map((tingkatField) => (
                      <td key={tingkatField} className="p-1.5 border-r border-gray-100">
                        <div className="relative flex items-center group">
                          <span className="absolute left-3 text-gray-400 text-xs font-semibold pointer-events-none group-focus-within:text-primary transition-colors">Rp</span>
                          <input
                            type="text"
                            value={item[tingkatField] === 0 ? '' : (item[tingkatField] || item[tingkatField.replace('tingkat', 'kelas')] || 0).toLocaleString('id-ID')}
                            onChange={(e) => handleInputChange(item.id, tingkatField, e.target.value)}
                            placeholder="0"
                            className="w-full text-right pl-9 pr-3 py-1.5 border border-transparent hover:border-gray-300 focus:border-primary focus:ring-1 focus:ring-primary rounded-lg transition-all outline-none bg-transparent hover:bg-white focus:bg-white tabular-nums"
                          />
                        </div>
                      </td>
                    ))}
                    <td className="px-3 py-2 text-center">
                      <button
                        onClick={() => handleDeleteItem(item.id)}
                        className="text-red-700 hover:text-white hover:bg-red-600 font-bold bg-red-50 px-2.5 py-1.5 rounded-lg transition inline-flex items-center gap-1 text-xs border border-red-200 hover:border-transparent"
                        title="Hapus Item"
                      >
                        <Trash2 size={13} /> Hapus
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          <tfoot className="bg-primaryContainer/50 font-bold border-t-2 border-gray-200 text-sm">
            <tr>
              <td colSpan={2} className="px-4 py-3 border-r border-gray-200 text-right text-primary tracking-wide text-xs uppercase">
                JUMLAH TARIF NORMAL (Masuk ≤ 31 Agu)
              </td>
              <td className="px-4 py-3 border-r border-gray-200 text-right text-primary whitespace-nowrap tabular-nums">
                {formatRupiah(totalTingkat7)}
              </td>
              <td className="px-4 py-3 border-r border-gray-200 text-right text-primary whitespace-nowrap tabular-nums">
                {formatRupiah(totalTingkat8)}
              </td>
              <td className="px-4 py-3 border-r border-gray-200 text-right text-primary whitespace-nowrap tabular-nums">
                {formatRupiah(totalTingkat9)}
              </td>
              <td className="bg-primaryContainer/50"></td>
            </tr>
            {isBosRuleYear && (
              <tr className="bg-amber-50 border-t border-amber-200 text-amber-900">
                <td colSpan={2} className="px-4 py-2.5 border-r border-amber-200 text-right text-xs uppercase tracking-wide">
                  TOTAL JIKA DAFTAR / PINDAH &gt; 31 AGU (+ Dana BOS)
                </td>
                <td className="px-4 py-2.5 border-r border-amber-200 text-right whitespace-nowrap tabular-nums">
                  {effBos7 > 0 ? (
                    <div>
                      <div>{formatRupiah(totalTingkat7 + effBos7)}</div>
                      <div className="text-[10px] font-semibold text-amber-700">
                        (+{formatRupiah(effBos7)} BOS)
                      </div>
                    </div>
                  ) : (
                    <span className="text-gray-400 font-normal">-</span>
                  )}
                </td>
                <td className="px-4 py-2.5 border-r border-amber-200 text-right whitespace-nowrap tabular-nums">
                  {effBos8 > 0 ? (
                    <div>
                      <div>{formatRupiah(totalTingkat8 + effBos8)}</div>
                      <div className="text-[10px] font-semibold text-amber-700">
                        (+{formatRupiah(effBos8)} BOS)
                      </div>
                    </div>
                  ) : (
                    <span className="text-gray-400 font-normal">-</span>
                  )}
                </td>
                <td className="px-4 py-2.5 border-r border-amber-200 text-right whitespace-nowrap tabular-nums">
                  {effBos9 > 0 ? (
                    <div>
                      <div>{formatRupiah(totalTingkat9 + effBos9)}</div>
                      <div className="text-[10px] font-semibold text-amber-700">
                        (+{formatRupiah(effBos9)} BOS)
                      </div>
                    </div>
                  ) : (
                    <span className="text-gray-400 font-normal">-</span>
                  )}
                </td>
                <td className="bg-amber-50"></td>
              </tr>
            )}
          </tfoot>
        </table>

        <div className="p-4 bg-white border-t border-gray-200 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 text-sm w-full">
          <button
            onClick={handleAddItem}
            className="flex items-center justify-center w-full md:w-auto gap-1.5 text-primary hover:text-white hover:bg-primary font-bold px-3.5 py-2 rounded-xl bg-primaryContainer border border-indigo-200 hover:border-transparent transition-colors text-xs"
          >
            <Plus size={14} /> Tambah Item Uraian
          </button>
          <div className="flex flex-col sm:flex-row items-end sm:items-center justify-between sm:justify-end w-full md:w-auto gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-gray-600">Total Keseluruhan:</span>
            <span className="text-lg sm:text-xl font-extrabold text-emerald-700 bg-emerald-50 px-3.5 py-1.5 rounded-xl border border-emerald-200 whitespace-nowrap tabular-nums">
              {formatRupiah(grandTotal)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
