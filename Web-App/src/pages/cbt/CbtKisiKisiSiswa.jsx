import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  ClipboardList,
  Search,
  RefreshCw,
  BookOpen,
  Calendar,
  Clock,
  Lightbulb,
  ChevronDown,
  ChevronUp,
  Printer,
  Laptop,
  AlertCircle,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { supabase } from '../../services/supabaseClient';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';
import { resolveFreshSiswaSession } from '../../utils/resolveFreshSiswaSession';
import { getArabicPrintFontCss } from '../../utils/arabicFontPrintCss';
import {
  fetchPublishedKisiKisiForSiswa,
  normalizeDifficultyLevel,
} from '../../utils/cbtKisiKisiHelper';

function resolveTingkatFromKelas(tingkatVal, namaKelas = '') {
  if (tingkatVal) return String(tingkatVal).trim();
  const upper = String(namaKelas || '').toUpperCase().trim();
  if (upper.includes('VII') && !upper.includes('VIII')) return '7';
  if (upper.includes('VIII')) return '8';
  if (upper.includes('IX')) return '9';
  const m = upper.match(/\b([789])\b/);
  return m ? m[1] : '';
}

function formatDateIndo(dateStr) {
  if (!dateStr) return '-';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(dateStr));
  } catch {
    return dateStr;
  }
}

export default function CbtKisiKisiSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryBankId = searchParams.get('bankId');

  const [siswa, setSiswa] = useState(null);
  const [tingkatSiswa, setTingkatSiswa] = useState('');
  const [isStudentActive, setIsStudentActive] = useState(true);
  const [statusCheckError, setStatusCheckError] = useState(null);
  const [kisiList, setKisiList] = useState([]);
  const [loading, setLoading] = useState(true);

  const [filterJenis, setFilterJenis] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState({});

  const loadData = async () => {
    setLoading(true);
    try {
      const userStr = localStorage.getItem('user_siswa');
      if (!userStr) {
        navigate('/login-siswa');
        return;
      }
      const parsed = JSON.parse(userStr);
      setSiswa(parsed);

      const resolved = await resolveFreshSiswaSession(parsed);
      if (resolved.status === 'network_error') {
        setStatusCheckError(
          resolved.errorMessage ||
            'Gagal memeriksa status akun karena koneksi internet tidak stabil.'
        );
        setIsStudentActive(true);
        setKisiList([]);
        return;
      }
      if (resolved.status !== 'active') {
        setStatusCheckError(null);
        setIsStudentActive(false);
        setKisiList([]);
        return;
      }

      setStatusCheckError(null);
      setIsStudentActive(true);
      setSiswa(resolved.siswa);
      const dbSiswa = resolved.dbSiswa;

      const kelasNama = dbSiswa.kelas || parsed.kelas || '';
      let kelasId = null;
      let tingkat = '';

      if (kelasNama) {
        const { data: kData } = await supabase
          .from('data_kelas')
          .select('id, tingkat')
          .ilike('nama_kelas', kelasNama.trim())
          .maybeSingle();
        if (kData) {
          kelasId = kData.id;
          tingkat = resolveTingkatFromKelas(kData.tingkat, kelasNama);
        } else {
          tingkat = resolveTingkatFromKelas(null, kelasNama);
        }
      }
      setTingkatSiswa(tingkat);

      const list = await fetchPublishedKisiKisiForSiswa(supabase, {
        tingkatSiswa: tingkat,
        kelasId,
      });
      setKisiList(list);

      // Buka otomatis kartu yang cocok dengan queryBankId atau kartu pertama
      const initExpanded = {};
      if (queryBankId && list.some((it) => String(it.bankId) === String(queryBankId))) {
        initExpanded[String(queryBankId)] = true;
      } else if (list.length > 0) {
        initExpanded[String(list[0].bankId)] = true;
      }
      setExpandedIds(initExpanded);
    } catch (err) {
      console.error('Gagal memuat Kisi-Kisi Ujian siswa:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [queryBankId]);

  const jenisOptions = useMemo(() => {
    const set = new Set(['Semua']);
    kisiList.forEach((it) => {
      if (it.jenisUjian) set.add(it.jenisUjian);
    });
    return Array.from(set);
  }, [kisiList]);

  const filteredList = useMemo(() => {
    return kisiList.filter((it) => {
      if (filterJenis !== 'Semua' && it.jenisUjian !== filterJenis) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const inMapel = (it.namaMapel || '').toLowerCase().includes(q);
      const inJudul = (it.judul || '').toLowerCase().includes(q);
      const inRingkasan = (it.kisiKisi?.ringkasan || '').toLowerCase().includes(q);
      const inItems = (it.kisiKisi?.items || []).some(
        (p) =>
          (p.materi || '').toLowerCase().includes(q) ||
          (p.indikator || '').toLowerCase().includes(q)
      );
      return inMapel || inJudul || inRingkasan || inItems;
    });
  }, [kisiList, filterJenis, searchQuery]);

  const toggleExpand = (bankId) => {
    setExpandedIds((prev) => ({ ...prev, [String(bankId)]: !prev[String(bankId)] }));
  };

  const handlePrintEntry = (entry) => {
    const escapeHtml = (s = '') =>
      String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const komp = entry.kisiKisi?.komposisi || { pg: 0, isian: 0, esai: 0, total: entry.totalSoal };
    const rows = (entry.kisiKisi?.items || [])
      .map(
        (p, i) => `
        <tr>
          <td style="text-align:center;">${i + 1}</td>
          <td><strong>${escapeHtml(p.materi)}</strong></td>
          <td>${escapeHtml(p.indikator)}</td>
          <td style="text-align:center;">${escapeHtml(p.bentuk_soal)}</td>
          <td style="text-align:center;">${escapeHtml(p.level_kognitif)}</td>
          <td style="text-align:center;">${p.jumlah_soal || '-'}</td>
        </tr>`
      )
      .join('');
    const tips = (entry.kisiKisi?.tips_belajar || [])
      .map((t) => `<li>${escapeHtml(t)}</li>`)
      .join('');

    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    win.document.write(`<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Kisi-Kisi ${escapeHtml(entry.namaMapel)}</title>
  <style>
    ${getArabicPrintFontCss()}
    @page { size: A4 portrait; margin: 15mm; }
    body { font-family: 'AmiriArabic', Arial, sans-serif; font-size: 10.5pt; color: #111827; line-height: 1.5; }
    .hdr { text-align: center; border-bottom: 3px double #1E257F; padding-bottom: 10px; margin-bottom: 14px; }
    .hdr h2 { margin: 0; color: #1E257F; text-transform: uppercase; font-size: 14pt; }
    table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 9.5pt; }
    th, td { border: 1px solid #374151; padding: 6px 8px; vertical-align: top; }
    th { background: #ECEEFF; color: #1E257F; }
    .box { background: #F8F9FA; border: 1px solid #CBD5E1; border-radius: 6px; padding: 10px; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="hdr">
    <h2>Kisi-Kisi Ujian ${escapeHtml(entry.jenisUjian)} — ${escapeHtml(entry.namaMapel)}</h2>
    <p style="margin:4px 0 0;font-size:10pt;">Kelas ${escapeHtml(entry.tingkatKelas)} • Total ${komp.total} Soal (PG: ${komp.pg}, Isian: ${komp.isian}, Esai: ${komp.esai})</p>
  </div>
  ${entry.kisiKisi?.ringkasan ? `<div class="box"><strong>Ringkasan Materi:</strong><p style="margin:4px 0 0;">${escapeHtml(entry.kisiKisi.ringkasan)}</p></div>` : ''}
  <table>
    <thead>
      <tr>
        <th style="width:5%;">No</th>
        <th style="width:24%;">Materi Pokok</th>
        <th style="width:45%;">Indikator Pencapaian</th>
        <th style="width:10%;">Bentuk</th>
        <th style="width:10%;">Kesulitan</th>
        <th style="width:8%;">Jml</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  ${tips ? `<div class="box"><strong>Tips Belajar:</strong><ul style="margin:6px 0 0;padding-left:18px;">${tips}</ul></div>` : ''}
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div className="min-h-screen pb-16 space-y-[26px]">
      {/* Sticky Page Header (Standar SMP IT HM 4B + Golden Ratio) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <ClipboardList size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] font-bold text-primary tracking-[-0.015em] truncate">
                Kisi-Kisi Ujian CBT
              </h1>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-0.5 truncate">
                Panduan materi &amp; indikator belajar {siswa?.kelas ? `untuk Kelas ${siswa.kelas}` : ''} (Tingkat {tingkatSiswa || '-'})
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 text-[13px] leading-none font-semibold transition cursor-pointer disabled:opacity-60"
              title="Muat ulang kisi-kisi"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>
            <Link
              to="/cbt/jadwal-siswa"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-[10px] bg-primary hover:bg-indigo-900 text-white text-[13px] leading-none font-bold shadow-xs transition"
            >
              <Laptop size={15} />
              <span>Jadwal Ujian CBT</span>
            </Link>
          </div>
        </div>
      </header>

      {statusCheckError ? (
        <div className="bg-amber-50 border border-amber-200 rounded-[16px] p-[26px] text-center space-y-3">
          <AlertCircle size={32} className="text-amber-600 mx-auto" />
          <h3 className="font-bold text-amber-900">Koneksi Tidak Stabil</h3>
          <p className="text-[13px] text-amber-800">{statusCheckError}</p>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-amber-600 hover:bg-amber-700 text-white text-[13px] font-bold transition cursor-pointer"
          >
            <RefreshCw size={14} />
            <span>Coba Lagi</span>
          </button>
        </div>
      ) : !isStudentActive ? (
        <div className="bg-rose-50 border border-rose-200 rounded-[16px] p-[26px] text-center space-y-3">
          <AlertCircle size={32} className="text-rose-600 mx-auto" />
          <h3 className="font-bold text-rose-900">Akun Siswa Tidak Aktif</h3>
          <p className="text-[13px] text-rose-700">
            Kisi-kisi ujian hanya tersedia untuk peserta didik dengan status aktif.
          </p>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[10px] bg-rose-600 hover:bg-rose-700 text-white text-[13px] font-bold transition cursor-pointer"
          >
            <RefreshCw size={14} />
            <span>Muat Ulang</span>
          </button>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4" role="status" aria-live="polite">
          {[1, 2, 3, 4].map((n) => (
            <div key={`skel-kisi-${n}`} className="bg-white rounded-[16px] border border-gray-200 p-[26px] space-y-3 animate-pulse">
              <div className="h-4 w-24 bg-gray-200 rounded-lg" />
              <div className="h-6 w-2/3 bg-gray-200 rounded-lg" />
              <div className="h-4 w-full bg-gray-200 rounded-lg" />
              <div className="h-4 w-5/6 bg-gray-200 rounded-lg" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* Filter Jenis Ujian & Pencarian */}
          <div className="bg-white rounded-[16px] border border-gray-200 p-4 sm:p-[26px] shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {jenisOptions.map((jenis) => (
                <button
                  key={jenis}
                  type="button"
                  onClick={() => setFilterJenis(jenis)}
                  className={`px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-bold transition cursor-pointer ${
                    filterJenis === jenis
                      ? 'bg-primary text-white shadow-xs'
                      : 'bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  {jenis}
                </button>
              ))}
            </div>

            <div className="relative sm:w-72">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari mata pelajaran atau materi..."
                className="w-full pl-9 pr-8 py-2.5 rounded-[10px] bg-gray-50 focus:bg-white border border-gray-200 text-[13px] leading-[21px] outline-none focus:ring-2 focus:ring-primary"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {filteredList.length === 0 ? (
            <div className="bg-white rounded-2xl border-2 border-dashed border-gray-200 p-12 text-center space-y-2">
              <Sparkles size={34} className="text-[#1E257F]/40 mx-auto" />
              <h3 className="text-base font-bold text-gray-800">
                {kisiList.length === 0
                  ? 'Belum Ada Kisi-Kisi Ujian Diterbitkan'
                  : 'Kisi-Kisi Tidak Ditemukan'}
              </h3>
              <p className="text-xs text-gray-500 max-w-md mx-auto">
                {kisiList.length === 0
                  ? 'Kisi-kisi akan otomatis muncul di sini segera setelah guru mata pelajaran menyelesaikan penyusunan soal dan menerbitkan kisi-kisinya.'
                  : 'Coba ubah kata kunci pencarian atau pilih filter jenis ujian "Semua".'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredList.map((entry) => {
                const isOpen = Boolean(expandedIds[String(entry.bankId)]);
                const komp = entry.kisiKisi?.komposisi || { pg: 0, isian: 0, esai: 0, total: entry.totalSoal };
                const items = entry.kisiKisi?.items || [];
                const tips = entry.kisiKisi?.tips_belajar || [];

                return (
                  <div
                    key={entry.bankId}
                    className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden transition"
                  >
                    {/* Header Kartu Mapel */}
                    <button
                      type="button"
                      onClick={() => toggleExpand(entry.bankId)}
                      className="w-full p-4 sm:p-5 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-gray-50/70 transition cursor-pointer"
                    >
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-[#1E257F] text-white">
                            {entry.jenisUjian}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#F2FBEB] text-emerald-800 border border-[#84D43F]/40">
                            Kelas {entry.tingkatKelas}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#ECEEFF] text-[#1E257F]">
                            {komp.total} Soal ({[komp.pg ? `${komp.pg} PG` : '', komp.isian ? `${komp.isian} Isian` : '', komp.esai ? `${komp.esai} Esai` : ''].filter(Boolean).join(' • ')})
                          </span>
                        </div>

                        <h3 className="text-lg font-extrabold text-gray-900 flex items-center gap-2">
                          <BookOpen size={18} className="text-[#1E257F] shrink-0" />
                          <span>{entry.namaMapel}</span>
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-500">
                          {entry.namaGuru && entry.namaGuru !== '-' && (
                            <span className="flex items-center gap-1">
                              <UserCheck size={13} className="text-gray-400" /> {entry.namaGuru}
                            </span>
                          )}
                          {entry.jadwal?.tanggal_ujian && (
                            <span className="flex items-center gap-1 text-indigo-700 font-semibold">
                              <Calendar size={13} /> {formatDateIndo(entry.jadwal.tanggal_ujian)}
                              {entry.jadwal.jam_mulai ? ` • ${String(entry.jadwal.jam_mulai).slice(0, 5)} WIB` : ''}
                            </span>
                          )}
                          <span className="text-gray-400">{items.length} Pokok Bahasan</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        <span className="text-xs font-bold text-[#1E257F]">
                          {isOpen ? 'Tutup Detail' : 'Buka Kisi-Kisi'}
                        </span>
                        <div className="p-1.5 rounded-xl bg-[#ECEEFF] text-[#1E257F]">
                          {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </div>
                      </div>
                    </button>

                    {/* Isi Detail Kisi-Kisi */}
                    {isOpen && (
                      <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-gray-100 bg-[#F8F9FA]/60 space-y-4">
                        {entry.kisiKisi?.ringkasan && (
                          <div className="p-3.5 rounded-xl bg-[#ECEEFF]/60 border border-indigo-100 text-xs text-gray-800 leading-relaxed">
                            <span className="font-bold text-[#1E257F] block mb-1">Ringkasan Cakupan Materi:</span>
                            {entry.kisiKisi.ringkasan}
                          </div>
                        )}

                        {/* Tabel Poin Kisi-Kisi */}
                        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="bg-gray-50 text-gray-600 uppercase text-[11px] font-bold border-b border-gray-200">
                              <tr>
                                <th className="px-3.5 py-2.5 text-center w-10">No</th>
                                <th className="px-3.5 py-2.5 w-1/4">Materi Pokok</th>
                                <th className="px-3.5 py-2.5">Indikator Kompetensi yang Diujikan</th>
                                <th className="px-3.5 py-2.5 text-center w-24">Bentuk</th>
                                <th className="px-3.5 py-2.5 text-center w-24">Kesulitan</th>
                                <th className="px-3.5 py-2.5 text-center w-16">Soal</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-100">
                              {items.map((p, idx) => (
                                <tr key={p.id || idx} className="hover:bg-gray-50/70">
                                  <td className="px-3.5 py-3 text-center font-bold text-gray-500">{idx + 1}</td>
                                  <td className="px-3.5 py-3 font-bold text-gray-900">{p.materi}</td>
                                  <td className="px-3.5 py-3 text-gray-700 leading-relaxed">{p.indikator}</td>
                                  <td className="px-3.5 py-3 text-center">
                                    <span className="px-2 py-0.5 rounded-lg bg-indigo-50 text-[#1E257F] font-bold text-[10px]">
                                      {p.bentuk_soal}
                                    </span>
                                  </td>
                                  <td className="px-3.5 py-3 text-center">
                                    {(() => {
                                      const diff = normalizeDifficultyLevel(p.level_kognitif);
                                      return (
                                        <span
                                          className={`px-2 py-0.5 rounded-lg font-extrabold text-[10px] ${
                                            diff === 'Susah'
                                              ? 'bg-rose-100 text-rose-700'
                                              : diff === 'Mudah'
                                              ? 'bg-emerald-100 text-emerald-700'
                                              : 'bg-amber-100 text-amber-800'
                                          }`}
                                        >
                                          {diff}
                                        </span>
                                      );
                                    })()}
                                  </td>
                                  <td className="px-3.5 py-3 text-center font-extrabold text-gray-800">
                                    {p.jumlah_soal || '-'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* Tips Belajar */}
                        {tips.length > 0 && (
                          <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                            <h4 className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                              <Lightbulb size={15} className="text-amber-600" /> Tips Belajar Persiapan Ujian
                            </h4>
                            <ul className="list-disc pl-5 space-y-1 text-xs text-amber-950">
                              {tips.map((t, i) => (
                                <li key={i}>{t}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handlePrintEntry(entry)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition cursor-pointer"
                          >
                            <Printer size={14} /> Cetak Kisi-Kisi
                          </button>
                          <Link
                            to="/cbt/jadwal-siswa"
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1E257F] hover:bg-blue-900 text-white text-xs font-bold shadow-sm transition"
                          >
                            <Clock size={14} /> Lihat Jadwal Ujian
                          </Link>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
