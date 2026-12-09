import React, { useState, useEffect, useMemo } from 'react';
import Swal from 'sweetalert2';
import {
  X,
  Sparkles,
  Plus,
  Trash2,
  Save,
  Send,
  EyeOff,
  Printer,
  BookOpen,
  Lightbulb,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ClipboardList,
  ShieldCheck,
} from 'lucide-react';
import { supabase } from '../../services/supabaseClient';
import { getArabicPrintFontCss } from '../../utils/arabicFontPrintCss';
import {
  parseBankDeskripsiMeta,
  serializeBankDeskripsiMeta,
  computeSoalComposition,
  generateKisiKisiFromSoal,
  isKisiKisiOutdated,
  normalizeDifficultyLevel,
  resolveAllowedDifficultyLevels,
  createSoalDifficultyMetaFromChoice,
  formatSoalDifficultySummary,
} from '../../utils/cbtKisiKisiHelper';
import { getSapaanPegawai } from '../../utils/sapaanHelper';

const BENTUK_SOAL_OPTIONS = ['PG', 'Isian', 'Esai', 'PG & Isian', 'PG & Esai', 'Isian & Esai', 'PG, Isian & Esai'];
const LEVEL_OPTIONS = ['Mudah', 'Menengah', 'Susah'];

export default function CbtKisiKisiModal({
  isOpen,
  onClose,
  bank,
  initialSoalList = null,
  canEdit = true,
  onSaved,
}) {
  const [loadingInit, setLoadingInit] = useState(false);
  const [soalList, setSoalList] = useState([]);
  const [tpList, setTpList] = useState([]);

  const [catatanAsli, setCatatanAsli] = useState('');
  const [statusTayang, setStatusTayang] = useState('draft');
  const [publishedAt, setPublishedAt] = useState(null);
  const [sourceSoalCount, setSourceSoalCount] = useState(0);
  const [sourceEngine, setSourceEngine] = useState('manual');
  const [ringkasan, setRingkasan] = useState('');
  const [items, setItems] = useState([]);
  const [tipsBelajar, setTipsBelajar] = useState([]);
  const [hasExistingKisi, setHasExistingKisi] = useState(false);
  const [soalDifficultyMeta, setSoalDifficultyMeta] = useState(null);
  const [detectedDifficultyFromBank, setDetectedDifficultyFromBank] = useState(null);

  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiProgress, setAiProgress] = useState({ percent: 0, stageText: '' });
  const [saving, setSaving] = useState(false);

  const komposisi = useMemo(() => computeSoalComposition(soalList), [soalList]);
  const namaMapel = bank?.data_mapel?.nama_mapel || bank?.mapelNama || bank?.judul || 'Mata Pelajaran';
  const tingkatKelas = String(bank?.tingkat_kelas || bank?.tingkat || '7');
  const jenisUjian = bank?.jenis_ujian || 'PSAS';

  const isOutdated = useMemo(
    () =>
      hasExistingKisi &&
      isKisiKisiOutdated({ source_soal_count: sourceSoalCount }, soalList.length),
    [hasExistingKisi, sourceSoalCount, soalList.length]
  );

  useEffect(() => {
    if (!isOpen || !bank?.id) return;
    let active = true;

    const loadData = async () => {
      setLoadingInit(true);
      try {
        // 1. Parse metadata kisi-kisi & tingkat kesulitan soal yang tersimpan saat ini
        const { catatan, kisiKisi, soalDifficulty } = parseBankDeskripsiMeta(bank.deskripsi);
        if (!active) return;

        setCatatanAsli(catatan);
        setDetectedDifficultyFromBank(soalDifficulty || null);
        setSoalDifficultyMeta(soalDifficulty || null);
        if (kisiKisi) {
          setHasExistingKisi(true);
          setStatusTayang(kisiKisi.status || 'draft');
          setPublishedAt(kisiKisi.published_at || null);
          setSourceSoalCount(kisiKisi.source_soal_count || 0);
          setSourceEngine(kisiKisi.source_engine || 'manual');
          setRingkasan(kisiKisi.ringkasan || '');
          setItems(kisiKisi.items || []);
          setTipsBelajar(kisiKisi.tips_belajar || []);
        } else {
          setHasExistingKisi(false);
          setStatusTayang('draft');
          setPublishedAt(null);
          setSourceSoalCount(0);
          setSourceEngine('manual');
          setRingkasan('');
          setItems([]);
          setTipsBelajar([]);
        }

        // 2. Muat butir soal (on-demand bila belum dikirim dari parent) + TP terkait
        const soalPromise =
          Array.isArray(initialSoalList) && initialSoalList.length > 0
            ? Promise.resolve({ data: initialSoalList })
            : supabase
                .from('cbt_soal')
                .select('id, nomor_urut, jenis_soal, pertanyaan')
                .eq('bank_soal_id', bank.id)
                .order('nomor_urut', { ascending: true });

        const tpPromise = bank.mapel_id
          ? supabase
              .from('tujuan_pembelajaran')
              .select('id, tujuan_pembelajaran, id_kelas, semester, tahun_pelajaran')
              .eq('id_mapel', bank.mapel_id)
              .eq('status', true)
          : Promise.resolve({ data: [] });

        const [soalRes, tpRes] = await Promise.all([soalPromise, tpPromise]);
        if (!active) return;

        setSoalList(soalRes.data || []);

        const allTps = tpRes.data || [];
        const targetTingkat = String(tingkatKelas || '').trim();
        const isAllGrade = !targetTingkat || targetTingkat.toLowerCase() === 'semua';
        const matchedTps = isAllGrade
          ? allTps
          : allTps.filter((tp) => {
              const tk = String(tp.id_kelas || '').trim();
              return tk === targetTingkat;
            });
        setTpList(matchedTps);
      } catch (err) {
        console.error('Gagal memuat data kisi-kisi:', err);
      } finally {
        if (active) setLoadingInit(false);
      }
    };

    loadData();
    return () => {
      active = false;
    };
  }, [isOpen, bank?.id, bank?.deskripsi]);

  if (!isOpen || !bank) return null;

  const handleGenerateAi = async () => {
    if (soalList.length === 0) {
      Swal.fire('Belum Ada Soal', 'Tambahkan minimal 1 butir soal terlebih dahulu agar AI dapat menyusun kisi-kisi.', 'warning');
      return;
    }

    setGeneratingAi(true);
    setAiProgress({ percent: 10, stageText: 'Menyiapkan rangkuman materi soal...' });
    try {
      const generated = await generateKisiKisiFromSoal({
        soalList,
        tpList,
        namaMapel,
        tingkatKelas,
        jenisUjian,
        soalDifficulty: soalDifficultyMeta,
        onProgress: (info) => setAiProgress(info),
      });

      setRingkasan(generated.ringkasan || '');
      setItems(generated.items || []);
      setTipsBelajar(generated.tips_belajar || []);
      setSourceSoalCount(generated.source_soal_count || soalList.length);
      setSourceEngine(generated.source_engine || 'local');

      Swal.fire({
        icon: 'success',
        title: 'Kisi-Kisi Berhasil Disusun!',
        text:
          generated.source_engine === 'local'
            ? 'Kisi-kisi disusun otomatis dari Tujuan Pembelajaran & topik soal. Silakan tinjau/edit lalu klik Terbitkan ke Siswa.'
            : 'Kisi-kisi berhasil dirangkum oleh AI tanpa membocorkan soal & kunci jawaban. Silakan tinjau/edit lalu klik Terbitkan ke Siswa.',
        timer: 2800,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire('Gagal Menyusun Kisi-Kisi', err?.message || 'Terjadi kesalahan saat menyusun kisi-kisi.', 'error');
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleAddItem = () => {
    const allowedLevels = resolveAllowedDifficultyLevels(soalDifficultyMeta, soalList);
    setItems((prev) => [
      ...prev,
      {
        id: `kk-${Date.now()}-${prev.length + 1}`,
        materi: '',
        indikator: '',
        bentuk_soal: komposisi.pg > 0 ? 'PG' : komposisi.esai > 0 ? 'Esai' : 'Isian',
        level_kognitif: allowedLevels[0] || 'Menengah',
        jumlah_soal: 1,
      },
    ]);
  };

  const handleUpdateItem = (index, field, value) => {
    setItems((prev) =>
      prev.map((it, idx) => (idx === index ? { ...it, [field]: value } : it))
    );
  };

  const handleRemoveItem = (index) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAddTip = () => {
    setTipsBelajar((prev) => [...prev, '']);
  };

  const handleUpdateTip = (index, val) => {
    setTipsBelajar((prev) => prev.map((t, idx) => (idx === index ? val : t)));
  };

  const handleRemoveTip = (index) => {
    setTipsBelajar((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSave = async (targetStatus) => {
    const cleanedItems = items
      .map((it, idx) => ({
        id: it.id || `kk-${idx + 1}`,
        materi: String(it.materi || '').trim(),
        indikator: String(it.indikator || '').trim(),
        bentuk_soal: String(it.bentuk_soal || 'PG').trim(),
        level_kognitif: normalizeDifficultyLevel(it.level_kognitif),
        jumlah_soal: Math.max(0, parseInt(it.jumlah_soal, 10) || 0),
      }))
      .filter((it) => it.materi || it.indikator);

    if (cleanedItems.length === 0) {
      Swal.fire(
        'Kisi-Kisi Masih Kosong',
        'Klik "Susun Kisi-Kisi Otomatis (AI)" atau tambahkan minimal 1 poin kisi-kisi terlebih dahulu.',
        'warning'
      );
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const kisiPayload = {
        status: targetStatus,
        published_at: targetStatus === 'published' ? publishedAt || nowIso : null,
        updated_at: nowIso,
        source_soal_count: soalList.length || Number(bank.total_soal) || 0,
        source_engine: sourceEngine || 'manual',
        komposisi:
          komposisi.total > 0
            ? komposisi
            : { pg: 0, isian: 0, esai: 0, total: Number(bank.total_soal) || 0 },
        ringkasan: String(ringkasan || '').trim(),
        tips_belajar: tipsBelajar.map((t) => String(t || '').trim()).filter(Boolean),
        items: cleanedItems,
      };

      const existingMeta = parseBankDeskripsiMeta(bank.deskripsi);
      const encodedDeskripsi = serializeBankDeskripsiMeta({
        catatan: catatanAsli,
        kisiKisi: kisiPayload,
        keyboardAman: existingMeta.keyboardAman,
        soalDifficulty: soalDifficultyMeta || existingMeta.soalDifficulty,
      });

      const { error } = await supabase
        .from('cbt_bank_soal')
        .update({ deskripsi: encodedDeskripsi, updated_at: nowIso })
        .eq('id', bank.id);

      if (error) throw error;

      setHasExistingKisi(true);
      setStatusTayang(targetStatus);
      setPublishedAt(kisiPayload.published_at);
      setSourceSoalCount(kisiPayload.source_soal_count);

      if (typeof onSaved === 'function') {
        onSaved({ ...bank, deskripsi: encodedDeskripsi, updated_at: nowIso });
      }

      Swal.fire({
        icon: 'success',
        title:
          targetStatus === 'published'
            ? 'Kisi-Kisi Diterbitkan ke Siswa!'
            : 'Kisi-Kisi Disimpan sebagai Draf',
        text:
          targetStatus === 'published'
            ? `Kisi-kisi ${namaMapel} (Kelas ${tingkatKelas}) kini tampil di HP & Portal Web siswa.`
            : 'Kisi-kisi disimpan sebagai draf dan belum ditampilkan ke siswa.',
        timer: 2400,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire('Gagal Menyimpan', err?.message || 'Tidak dapat menyimpan kisi-kisi ke database.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = () => {
    const cleanedItems = items.filter((it) => it.materi || it.indikator);
    if (cleanedItems.length === 0) {
      Swal.fire('Belum Ada Data', 'Susun atau isi kisi-kisi terlebih dahulu sebelum mencetak.', 'info');
      return;
    }

    const escapeHtml = (str = '') =>
      String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const rowsHtml = cleanedItems
      .map(
        (it, idx) => `
        <tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td><strong>${escapeHtml(it.materi)}</strong></td>
          <td>${escapeHtml(it.indikator)}</td>
          <td style="text-align:center;">${escapeHtml(it.bentuk_soal)}</td>
          <td style="text-align:center;">${escapeHtml(it.level_kognitif)}</td>
          <td style="text-align:center;">${it.jumlah_soal || '-'}</td>
        </tr>`
      )
      .join('');

    const tipsHtml = tipsBelajar
      .filter((t) => String(t || '').trim())
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join('');

    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    win.document.write(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Kisi-Kisi ${escapeHtml(jenisUjian)} ${escapeHtml(namaMapel)} Kelas ${escapeHtml(tingkatKelas)}</title>
  <style>
    ${getArabicPrintFontCss()}
    @page { size: A4 portrait; margin: 15mm; }
    body { font-family: 'AmiriArabic', Arial, sans-serif; font-size: 10.5pt; color: #111827; line-height: 1.5; }
    .header { text-align: center; border-bottom: 3px double #1E257F; padding-bottom: 10px; margin-bottom: 14px; }
    .header h2 { margin: 0; color: #1E257F; font-size: 14pt; text-transform: uppercase; }
    .header p { margin: 3px 0 0; font-size: 10pt; color: #374151; }
    .meta { width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 10pt; }
    .meta td { padding: 3px 6px; vertical-align: top; }
    table.kisi { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9.5pt; }
    table.kisi th, table.kisi td { border: 1px solid #374151; padding: 6px 8px; vertical-align: top; }
    table.kisi th { background: #ECEEFF; color: #1E257F; font-weight: bold; text-align: center; }
    .box { background: #F8F9FA; border: 1px solid #CBD5E1; border-radius: 6px; padding: 10px 12px; margin-top: 12px; }
    .box h4 { margin: 0 0 6px; font-size: 10pt; color: #1E257F; }
    ul { margin: 0; padding-left: 18px; }
  </style>
</head>
<body>
  <div class="header">
    <h2>Kisi-Kisi Ujian ${escapeHtml(jenisUjian)}</h2>
    <p>SMP IT Hidayatul Mubtadi-ien • Tahun Pelajaran ${escapeHtml(bank.tahun_pelajaran || '-')} Semester ${escapeHtml(bank.semester || '-')}</p>
  </div>
  <table class="meta">
    <tr>
      <td style="width:18%;"><strong>Mata Pelajaran</strong></td>
      <td style="width:32%;">: ${escapeHtml(namaMapel)}</td>
      <td style="width:18%;"><strong>Tingkat Kelas</strong></td>
      <td style="width:32%;">: Kelas ${escapeHtml(tingkatKelas)}</td>
    </tr>
    <tr>
      <td><strong>Paket Soal</strong></td>
      <td>: ${escapeHtml(bank.judul || bank.kode_bank || '-')}</td>
      <td><strong>Komposisi Soal</strong></td>
      <td>: Total ${komposisi.total} soal (PG: ${komposisi.pg}, Isian: ${komposisi.isian}, Esai: ${komposisi.esai})</td>
    </tr>
  </table>
  ${ringkasan ? `<div class="box"><h4>Ringkasan Cakupan Materi</h4><p style="margin:0;">${escapeHtml(ringkasan)}</p></div>` : ''}
  <table class="kisi">
    <thead>
      <tr>
        <th style="width:5%;">No</th>
        <th style="width:24%;">Materi Pokok</th>
        <th style="width:45%;">Indikator Pencapaian / Kompetensi</th>
        <th style="width:10%;">Bentuk</th>
        <th style="width:10%;">Kesulitan</th>
        <th style="width:8%;">Jml</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  ${tipsHtml ? `<div class="box"><h4>Tips Belajar Siswa</h4><ul>${tipsHtml}</ul></div>` : ''}
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-5 print:hidden">
      <div className="relative bg-white w-full max-w-4xl max-h-[92vh] rounded-2xl shadow-2xl border border-gray-200 flex flex-col overflow-hidden">
        {/* Centered Floating Loading Overlay (saat AI bekerja) */}
        {generatingAi && (
          <div className="absolute inset-0 z-40 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-indigo-100 p-6 w-full max-w-sm text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white flex items-center justify-center shadow-md">
                <Sparkles size={24} className="animate-pulse" />
              </div>
              <h4 className="font-bold text-gray-900 text-sm">Menyusun Kisi-Kisi Ujian</h4>
              <p className="text-xs text-gray-600">{aiProgress.stageText || 'Memproses...'}</p>
              <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-violet-600 to-indigo-600 rounded-full transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(8, aiProgress.percent || 15))}%` }}
                />
              </div>
              <p className="text-[11px] font-extrabold text-indigo-700">{aiProgress.percent || 15}%</p>
            </div>
          </div>
        )}

        {/* Header Modal */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#1E257F] to-[#2e36a1] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 rounded-xl bg-white/15 shrink-0">
              <ClipboardList size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold truncate">
                  Kisi-Kisi Ujian: {namaMapel}
                </h3>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                    statusTayang === 'published' && hasExistingKisi
                      ? 'bg-[#84D43F] text-[#1E257F]'
                      : hasExistingKisi
                      ? 'bg-amber-300 text-amber-950'
                      : 'bg-white/20 text-white'
                  }`}
                >
                  {statusTayang === 'published' && hasExistingKisi
                    ? 'Terbit ke Siswa'
                    : hasExistingKisi
                    ? 'Draf (Belum Tayang)'
                    : 'Belum Dibuat'}
                </span>
              </div>
              <p className="text-xs text-indigo-100 truncate mt-0.5">
                {bank.judul || bank.kode_bank} • Kelas {tingkatKelas} • {jenisUjian}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/15 hover:bg-white/25 text-white transition shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body Scrollable */}
        <div className="flex-1 overflow-y-auto p-5 bg-[#F8F9FA] space-y-4">
          {loadingInit ? (
            <div className="py-14 flex flex-col items-center justify-center gap-2 text-gray-500">
              <Loader2 size={28} className="animate-spin text-[#1E257F]" />
              <p className="text-xs font-semibold">Memuat komposisi soal & data kisi-kisi...</p>
            </div>
          ) : (
            <>
              {/* Info Komposisi + Tombol AI */}
              <div className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-gray-700">
                    <BookOpen size={15} className="text-[#1E257F]" />
                    <span>Komposisi Butir Soal Aktual ({komposisi.total} Soal)</span>
                  </div>
                  <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                    <span className="px-2.5 py-1 rounded-lg bg-[#ECEEFF] text-[#1E257F]">
                      PG: {komposisi.pg}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                      Isian: {komposisi.isian}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Esai: {komposisi.esai}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-600">
                      TP Terdeteksi: {tpList.length}
                    </span>
                    {sourceEngine && sourceEngine !== 'manual' && (
                      <span className="px-2.5 py-1 rounded-lg bg-violet-100 text-violet-800 border border-violet-200">
                        AI: {sourceEngine === 'gemini' ? 'Google Gemini API' : sourceEngine === 'pollinations' ? 'Cloud AI' : 'Otomatis Lokal'}
                      </span>
                    )}
                  </div>

                  {/* Tingkat Kesulitan Soal (Otomatis mengikuti pengaturan saat Generate Soal AI) */}
                  <div className="pt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-bold text-gray-600">Tingkat Kesulitan:</span>
                    {(() => {
                      const activeMode = soalDifficultyMeta?.mode || 'campuran';
                      const presets = [
                        ...(detectedDifficultyFromBank?.mode === 'kombinasi'
                          ? [
                              {
                                key: 'kombinasi',
                                label: `${formatSoalDifficultySummary(detectedDifficultyFromBank)} (Sesuai Soal)`,
                              },
                            ]
                          : []),
                        { key: 'mudah', label: 'Hanya Mudah' },
                        { key: 'menengah', label: 'Hanya Menengah' },
                        { key: 'susah', label: 'Hanya Susah' },
                        { key: 'campuran', label: 'Campuran' },
                      ];
                      return presets.map((p) => {
                        const isActive = activeMode === p.key;
                        return (
                          <button
                            key={p.key}
                            type="button"
                            disabled={!canEdit}
                            onClick={() => {
                              if (p.key === 'kombinasi') {
                                setSoalDifficultyMeta(detectedDifficultyFromBank);
                              } else {
                                setSoalDifficultyMeta(
                                  createSoalDifficultyMetaFromChoice(p.key, soalList.length)
                                );
                              }
                            }}
                            className={`px-2 py-0.5 rounded-lg border text-[11px] font-bold transition cursor-pointer disabled:cursor-default ${
                              isActive
                                ? 'bg-[#1E257F] text-white border-[#1E257F] shadow-2xs'
                                : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      });
                    })()}
                    {detectedDifficultyFromBank && (
                      <span className="text-[10px] font-semibold text-emerald-700">
                        • Terdeteksi dari soal: {formatSoalDifficultySummary(detectedDifficultyFromBank)}
                      </span>
                    )}
                  </div>
                </div>

                {canEdit && (
                  <button
                    type="button"
                    onClick={handleGenerateAi}
                    disabled={generatingAi || soalList.length === 0}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50 shrink-0 cursor-pointer"
                  >
                    <Sparkles size={15} />
                    <span>{items.length > 0 ? 'Susun Ulang dengan AI' : 'Susun Kisi-Kisi Otomatis (AI)'}</span>
                  </button>
                )}
              </div>

              {/* Banner Keamanan & Outdated Warning */}
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="flex-1 bg-emerald-50/80 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex items-start gap-2 text-xs text-emerald-900">
                  <ShieldCheck size={16} className="text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Aman Anti-Bocor:</strong> Siswa hanya melihat rangkuman kisi-kisi yang {getSapaanPegawai()} terbitkan — teks pertanyaan & kunci jawaban di bank soal tidak pernah dikirim ke HP siswa.
                  </span>
                </div>
                {isOutdated && (
                  <div className="sm:w-72 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-900">
                    <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                    <span>
                      Jumlah soal berubah ({sourceSoalCount} → {soalList.length}). Pertimbangkan memperbarui kisi-kisi.
                    </span>
                  </div>
                )}
              </div>

              {/* Ringkasan Cakupan Materi */}
              <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2 shadow-sm">
                <label className="block text-xs font-bold text-gray-700 uppercase tracking-wide">
                  Ringkasan Cakupan Materi Ujian
                </label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={ringkasan}
                  onChange={(e) => setRingkasan(e.target.value)}
                  placeholder="Contoh: Ujian mencakup materi konsep dasar hingga penerapan pemecahan masalah semester ini..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 focus:bg-white border border-gray-200 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-[#1E257F] disabled:opacity-75"
                />
              </div>

              {/* Daftar Poin Kisi-Kisi */}
              <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-gray-800 uppercase tracking-wide">
                      Daftar Poin Kisi-Kisi ({items.length} Pokok Bahasan)
                    </h4>
                    <p className="text-[11px] text-gray-500">
                      Materi pokok & indikator kemampuan yang akan dipelajari siswa
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleAddItem}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#ECEEFF] hover:bg-[#1E257F] text-[#1E257F] hover:text-white text-xs font-bold transition cursor-pointer"
                    >
                      <Plus size={14} /> Tambah Poin
                    </button>
                  )}
                </div>

                {items.length === 0 ? (
                  <div className="py-10 text-center rounded-xl border border-dashed border-gray-300 bg-gray-50/70 space-y-2">
                    <p className="text-xs font-bold text-gray-600">Belum ada poin kisi-kisi.</p>
                    <p className="text-[11px] text-gray-400">
                      Klik tombol <strong>Susun Kisi-Kisi Otomatis (AI)</strong> di atas atau tambah poin manual.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {items.map((it, idx) => (
                      <div
                        key={it.id || idx}
                        className="p-3.5 rounded-xl bg-gray-50/80 border border-gray-200 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded-lg bg-[#1E257F] text-white text-[10px] font-extrabold">
                            Poin #{idx + 1}
                          </span>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(idx)}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100 transition cursor-pointer"
                              title="Hapus poin"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                          <div className="md:col-span-5">
                            <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                              Materi Pokok
                            </label>
                            <input
                              type="text"
                              disabled={!canEdit}
                              value={it.materi}
                              onChange={(e) => handleUpdateItem(idx, 'materi', e.target.value)}
                              placeholder="Mis. Persamaan Linear Satu Variabel"
                              className="w-full px-3 py-2 rounded-xl bg-white border border-gray-200 text-xs font-semibold text-gray-800 outline-none focus:ring-2 focus:ring-[#1E257F]"
                            />
                          </div>
                          <div className="md:col-span-3">
                            <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                              Bentuk Soal
                            </label>
                            <select
                              disabled={!canEdit}
                              value={BENTUK_SOAL_OPTIONS.includes(it.bentuk_soal) ? it.bentuk_soal : 'PG'}
                              onChange={(e) => handleUpdateItem(idx, 'bentuk_soal', e.target.value)}
                              className="w-full px-2.5 py-2 rounded-xl bg-white border border-gray-200 text-xs font-semibold text-gray-800 outline-none focus:ring-2 focus:ring-[#1E257F]"
                            >
                              {BENTUK_SOAL_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                              Kesulitan
                            </label>
                            <select
                              disabled={!canEdit}
                              value={normalizeDifficultyLevel(it.level_kognitif)}
                              onChange={(e) => handleUpdateItem(idx, 'level_kognitif', e.target.value)}
                              className="w-full px-2.5 py-2 rounded-xl bg-white border border-gray-200 text-xs font-semibold text-gray-800 outline-none focus:ring-2 focus:ring-[#1E257F]"
                            >
                              {LEVEL_OPTIONS.map((lvl) => (
                                <option key={lvl} value={lvl}>{lvl}</option>
                              ))}
                            </select>
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                              Est. Soal
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={200}
                              disabled={!canEdit}
                              value={it.jumlah_soal}
                              onChange={(e) => handleUpdateItem(idx, 'jumlah_soal', e.target.value)}
                              className="w-full px-2.5 py-2 rounded-xl bg-white border border-gray-200 text-xs font-bold text-center text-gray-800 outline-none focus:ring-2 focus:ring-[#1E257F]"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                            Indikator Kompetensi / Pencapaian Siswa
                          </label>
                          <textarea
                            rows={2}
                            disabled={!canEdit}
                            value={it.indikator}
                            onChange={(e) => handleUpdateItem(idx, 'indikator', e.target.value)}
                            placeholder="Siswa mampu menentukan / menganalisis..."
                            className="w-full px-3 py-2 rounded-xl bg-white border border-gray-200 text-xs text-gray-700 outline-none focus:ring-2 focus:ring-[#1E257F]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Tips Belajar Siswa */}
              <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2.5 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-gray-800 uppercase tracking-wide flex items-center gap-1.5">
                    <Lightbulb size={14} className="text-amber-500" /> Tips Belajar Siswa
                  </h4>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleAddTip}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold transition cursor-pointer"
                    >
                      <Plus size={13} /> Tambah Tip
                    </button>
                  )}
                </div>

                {tipsBelajar.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">Belum ada tips belajar ditambahkan.</p>
                ) : (
                  <div className="space-y-2">
                    {tipsBelajar.map((tip, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className="text-xs font-bold text-amber-600 w-5 text-center">{idx + 1}.</span>
                        <input
                          type="text"
                          disabled={!canEdit}
                          value={tip}
                          onChange={(e) => handleUpdateTip(idx, e.target.value)}
                          placeholder="Tulis saran belajar singkat untuk siswa..."
                          className="flex-1 px-3 py-2 rounded-xl bg-gray-50 focus:bg-white border border-gray-200 text-xs text-gray-800 outline-none focus:ring-2 focus:ring-[#1E257F]"
                        />
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleRemoveTip(idx)}
                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 transition cursor-pointer"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer Modal */}
        <div className="px-5 py-3.5 bg-white border-t border-gray-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              disabled={items.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold transition disabled:opacity-50 cursor-pointer"
            >
              <Printer size={14} /> Cetak A4
            </button>
            {canEdit && hasExistingKisi && statusTayang === 'published' && (
              <button
                type="button"
                onClick={() => handleSave('draft')}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold transition disabled:opacity-50 cursor-pointer"
              >
                <EyeOff size={14} /> Sembunyikan dari Siswa
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-gray-600 hover:bg-gray-100 text-xs font-bold transition cursor-pointer"
            >
              Tutup
            </button>
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => handleSave('draft')}
                  disabled={saving || generatingAi}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-[#1E257F] text-[#1E257F] hover:bg-[#ECEEFF] text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                >
                  <Save size={14} /> Simpan Draf
                </button>
                <button
                  type="button"
                  onClick={() => handleSave('published')}
                  disabled={saving || generatingAi}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#059669] hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50 cursor-pointer"
                >
                  {saving ? <Loader2 size={14} className="animate-spin" /> : statusTayang === 'published' ? <CheckCircle2 size={14} /> : <Send size={14} />}
                  <span>{statusTayang === 'published' ? 'Perbarui & Tayangkan' : 'Terbitkan ke Siswa'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
