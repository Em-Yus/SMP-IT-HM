import React, { useState, useEffect } from 'react';
import { supabase } from '../../services/supabaseClient';
import Swal from 'sweetalert2';
import { 
  Settings, 
  X, 
  Check, 
  Clock, 
  Camera, 
  ShieldAlert, 
  Eye, 
  Award, 
  AlertTriangle, 
  Save,
  HelpCircle
} from 'lucide-react';
import { resolveExamTimeFlags } from '../../utils/cbtExamTimeHelper';
import { resolveSoalPolicySettings } from '../../utils/cbtSoalGroupingHelper';

// Dimensi checkbox seragam 18x18px + shrink-0 agar tidak pernah menyusut/gepeng saat teks panjang di dalam flex
const CHECKBOX_PRIMARY_CLS =
  'cbt-setting-checkbox shrink-0 w-[18px] h-[18px] min-w-[18px] min-h-[18px] mt-0.5 rounded border-gray-300 accent-[#1E257F] text-primary focus:ring-primary cursor-pointer';
const CHECKBOX_DANGER_CLS =
  'cbt-setting-checkbox cbt-setting-checkbox-danger shrink-0 w-[18px] h-[18px] min-w-[18px] min-h-[18px] mt-0.5 rounded border-red-300 accent-[#dc2626] text-red-600 focus:ring-red-500 cursor-pointer';

export default function CbtPengaturanUjianModal({ isOpen, onClose, onSaved }) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [settings, setSettings] = useState({
    id: null,
    waktu_mulai_fleksibel: false,
    waktu_selesai_fleksibel: false,
    izinkan_soal_pg: true,
    izinkan_soal_isian: true,
    izinkan_soal_esai: true,
    minimal_kata_esai: 5,
    hentikan_timer: false,
    tampilkan_kamera: true,
    durasi_blokir_menit: 5,
    tampilkan_hasil: false,
    tampilkan_ranking: false,
    tampilkan_kesalahan: false,
    blokir_menengok: true,
    blokir_tekan_tombol: true,
    blokir_keluar_browser: true,
    tampilkan_tombol_selesai_menit: 15,
    gunakan_keyboard_aman: false,
  });

  const handleToggleJenisSoal = (field, nextChecked) => {
    const nextState = { ...settings, [field]: nextChecked };
    if (!nextState.izinkan_soal_pg && !nextState.izinkan_soal_isian && !nextState.izinkan_soal_esai) {
      Swal.fire({
        icon: 'warning',
        title: 'Minimal 1 Jenis Soal Aktif',
        text: 'Pilih minimal satu jenis soal (Pilihan Ganda, Jawaban Singkat, atau Esai) agar guru tetap dapat menyusun soal ujian.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    setSettings(nextState);
  };

  const liveSoalPolicy = resolveSoalPolicySettings(settings);

  useEffect(() => {
    if (isOpen) {
      loadSettings();
    }
  }, [isOpen]);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('cbt_pengaturan_ujian')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data) {
        const timeFlags = resolveExamTimeFlags(data);
        const soalPolicy = resolveSoalPolicySettings(data);
        setSettings({
          id: data.id,
          waktu_mulai_fleksibel: timeFlags.waktuMulaiFleksibel,
          waktu_selesai_fleksibel: timeFlags.waktuSelesaiFleksibel,
          izinkan_soal_pg: soalPolicy.allowPg,
          izinkan_soal_isian: soalPolicy.allowIsian,
          izinkan_soal_esai: soalPolicy.allowEsai,
          minimal_kata_esai: soalPolicy.minEsaiWords,
          hentikan_timer: !!data.hentikan_timer,
          tampilkan_kamera: data.tampilkan_kamera !== false,
          durasi_blokir_menit: data.durasi_blokir_menit ?? 5,
          tampilkan_hasil: !!data.tampilkan_hasil,
          tampilkan_ranking: !!data.tampilkan_ranking,
          tampilkan_kesalahan: !!data.tampilkan_kesalahan,
          blokir_menengok: data.blokir_menengok !== false,
          blokir_tekan_tombol: data.blokir_tekan_tombol !== false,
          blokir_keluar_browser: data.blokir_keluar_browser !== false,
          tampilkan_tombol_selesai_menit: data.tampilkan_tombol_selesai_menit ?? 15,
          gunakan_keyboard_aman: !!data.gunakan_keyboard_aman,
        });
      }
    } catch (e) {
      console.error('Error load settings:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedDurasi = parseInt(settings.durasi_blokir_menit, 10);
      const parsedMenitSelesai = parseInt(settings.tampilkan_tombol_selesai_menit, 10);
      const mulaiFlex = Boolean(settings.waktu_mulai_fleksibel);
      const selesaiFlex = Boolean(settings.waktu_selesai_fleksibel);
      const resolvedSoalPolicy = resolveSoalPolicySettings(settings);
      const payload = {
        waktu_mulai_fleksibel: mulaiFlex,
        waktu_selesai_fleksibel: selesaiFlex,
        izinkan_soal_pg: resolvedSoalPolicy.allowPg,
        izinkan_soal_isian: resolvedSoalPolicy.allowIsian,
        izinkan_soal_esai: resolvedSoalPolicy.allowEsai,
        minimal_kata_esai: resolvedSoalPolicy.minEsaiWords,
        hentikan_timer: settings.hentikan_timer,
        tampilkan_kamera: settings.tampilkan_kamera,
        durasi_blokir_menit: Number.isNaN(parsedDurasi) ? 5 : Math.max(0, parsedDurasi),
        tampilkan_hasil: settings.tampilkan_hasil,
        tampilkan_ranking: settings.tampilkan_ranking,
        tampilkan_kesalahan: settings.tampilkan_kesalahan,
        blokir_menengok: settings.blokir_menengok,
        blokir_tekan_tombol: settings.blokir_tekan_tombol,
        blokir_keluar_browser: settings.blokir_keluar_browser,
        tampilkan_tombol_selesai_menit: Number.isNaN(parsedMenitSelesai) ? 15 : Math.max(0, parsedMenitSelesai),
        gunakan_keyboard_aman: Boolean(settings.gunakan_keyboard_aman),
        updated_at: new Date().toISOString()
      };

      const saveRow = async (rowPayload) => {
        let targetId = settings.id;

        // Pengaman singleton: selalu periksa baris eksisting sebelum INSERT agar tidak pernah tercipta baris ke-2
        if (!targetId) {
          const { data: existingRow } = await supabase
            .from('cbt_pengaturan_ujian')
            .select('id')
            .order('updated_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (existingRow?.id) {
            targetId = existingRow.id;
            setSettings((prev) => ({ ...prev, id: existingRow.id }));
          }
        }

        if (targetId) {
          const { error } = await supabase
            .from('cbt_pengaturan_ujian')
            .update(rowPayload)
            .eq('id', targetId);
          if (error) throw error;
          return targetId;
        }

        const { data: inserted, error } = await supabase
          .from('cbt_pengaturan_ujian')
          .insert([rowPayload])
          .select('id')
          .single();

        if (error) {
          // Jika terkena constraint singleton (race condition antar perangkat), langsung UPDATE baris yang sudah ada
          if (error.code === '23505') {
            const { data: raceRow } = await supabase
              .from('cbt_pengaturan_ujian')
              .select('id')
              .order('updated_at', { ascending: false })
              .order('id', { ascending: false })
              .limit(1)
              .maybeSingle();
            if (raceRow?.id) {
              const { error: updErr } = await supabase
                .from('cbt_pengaturan_ujian')
                .update(rowPayload)
                .eq('id', raceRow.id);
              if (updErr) throw updErr;
              setSettings((prev) => ({ ...prev, id: raceRow.id }));
              return raceRow.id;
            }
          }
          throw error;
        }

        if (inserted?.id) {
          setSettings((prev) => ({ ...prev, id: inserted.id }));
          return inserted.id;
        }
        return null;
      };

      const OPTIONAL_COLS = [
        'gunakan_keyboard_aman',
        'izinkan_soal_pg',
        'izinkan_soal_isian',
        'izinkan_soal_esai',
        'minimal_kata_esai',
        'waktu_mulai_fleksibel',
        'waktu_selesai_fleksibel',
        'waktu_fleksibel',
        'waktu_selesai_tidak_fleksibel',
      ];
      let savedWithoutKeyboardCol = false;
      let savedWithoutSoalPolicyCols = false;
      const workingPayload = { ...payload };

      for (let attempt = 0; attempt <= OPTIONAL_COLS.length; attempt++) {
        try {
          await saveRow(workingPayload);
          break;
        } catch (saveErr) {
          const errMsg = String(saveErr?.message || '').toLowerCase();
          const isSchemaColErr = errMsg.includes('schema cache') || errMsg.includes('column');
          if (!isSchemaColErr || attempt === OPTIONAL_COLS.length) {
            throw saveErr;
          }
          const matchedCol = OPTIONAL_COLS.find(
            (col) => col in workingPayload && errMsg.includes(col)
          );
          if (matchedCol) {
            delete workingPayload[matchedCol];
            if (matchedCol === 'waktu_mulai_fleksibel') {
              workingPayload.waktu_fleksibel = mulaiFlex;
            } else if (matchedCol === 'waktu_selesai_fleksibel') {
              workingPayload.waktu_selesai_tidak_fleksibel = !selesaiFlex;
            } else if (matchedCol === 'gunakan_keyboard_aman') {
              savedWithoutKeyboardCol = true;
            } else if (
              matchedCol === 'izinkan_soal_pg' ||
              matchedCol === 'izinkan_soal_isian' ||
              matchedCol === 'izinkan_soal_esai' ||
              matchedCol === 'minimal_kata_esai'
            ) {
              savedWithoutSoalPolicyCols = true;
            }
          } else {
            // Fallback umum jika pesan error tidak menyebut nama kolom spesifik
            let removedAny = false;
            for (const col of [
              'gunakan_keyboard_aman',
              'izinkan_soal_pg',
              'izinkan_soal_isian',
              'izinkan_soal_esai',
              'minimal_kata_esai',
              'waktu_mulai_fleksibel',
              'waktu_selesai_fleksibel',
            ]) {
              if (col in workingPayload) {
                delete workingPayload[col];
                if (col === 'gunakan_keyboard_aman') savedWithoutKeyboardCol = true;
                if (col.startsWith('izinkan_soal_') || col === 'minimal_kata_esai') {
                  savedWithoutSoalPolicyCols = true;
                }
                removedAny = true;
              }
            }
            if (!removedAny) throw saveErr;
          }
        }
      }

      if (savedWithoutSoalPolicyCols || (savedWithoutKeyboardCol && settings.gunakan_keyboard_aman)) {
        Swal.fire({
          icon: 'warning',
          title: 'Pengaturan Sebagian Tersimpan',
          text: 'Beberapa kolom baru (jenis soal aktif / minimal kata esai / keyboard aman) belum tersedia di tabel cbt_pengaturan_ujian. Jalankan setup_cbt_pengaturan_ujian.sql di Supabase SQL Editor lalu simpan ulang.',
        });
      } else {
        Swal.fire({
          icon: 'success',
          title: 'Pengaturan Disimpan',
          text: 'Konfigurasi ujian CBT berhasil diperbarui.',
          timer: 1500,
          showConfirmButton: false
        });
      }

      if (onSaved) onSaved({ ...settings, ...payload });
      onClose();
    } catch (err) {
      console.error(err);
      const errMsg = err?.message || 'Gagal menyimpan pengaturan.';
      if (errMsg.toLowerCase().includes('column') || errMsg.toLowerCase().includes('schema cache')) {
        Swal.fire(
          'Kolom Database Belum Lengkap',
          'Jalankan file setup_cbt_pengaturan_ujian.sql di Supabase SQL Editor untuk melengkapi kolom tabel cbt_pengaturan_ujian.',
          'warning'
        );
      } else {
        Swal.fire('Error', errMsg, 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden my-6 animate-in zoom-in-95 duration-200">
        {/* Header Modal */}
        <div className="p-5 bg-gradient-to-r from-primary to-blue-900 text-white flex justify-between items-center">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-white/10 rounded-xl">
              <Settings size={22} className="text-secondary" />
            </div>
            <div>
              <h3 className="font-bold text-base">Pengaturan Sistem Ujian CBT</h3>
              <p className="text-xs text-blue-200">Konfigurasi keamanan, timer, dan kebijakan ujian</p>
            </div>
          </div>
          <button 
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/20 text-white transition"
          >
            <X size={20} />
          </button>
        </div>

        {/* Konten Form */}
        <form onSubmit={handleSave} className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
          {/* Kelompok 1: Pengaturan Timer & Kamera */}
          <div>
            <h4 className="text-xs font-black uppercase text-gray-400 tracking-wider mb-3 flex items-center gap-2">
              <Clock size={14} className="text-primary" /> Timer & Tampilan Pengawasan
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Waktu Mulai Fleksibel */}
              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 hover:border-primary/40 bg-gray-50/50 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.waktu_mulai_fleksibel}
                  onChange={(e) => setSettings({ ...settings, waktu_mulai_fleksibel: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Waktu Mulai Fleksibel</div>
                  <div className="text-[11px] text-gray-500 leading-snug mt-0.5">
                    Izinkan siswa masuk lebih awal sebelum jam mulai pada hari operasional ujian (pergantian hari 18.00 WIB). Jika mati, pintu masuk terkunci hingga jam mulai.
                  </div>
                </div>
              </label>

              {/* Waktu Selesai Fleksibel */}
              <label className="flex items-start gap-3 p-3 rounded-xl border border-indigo-200 hover:border-primary/50 bg-indigo-50/40 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.waktu_selesai_fleksibel}
                  onChange={(e) => setSettings({ ...settings, waktu_selesai_fleksibel: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-primary">Waktu Selesai Fleksibel</div>
                  <div className="text-[11px] text-gray-600 leading-snug mt-0.5">
                    Siswa yang sudah masuk sebelum jam selesai tetap mendapat durasi penuh. Jika mati (default ketat), ujian selesai serentak tepat pada jam selesai.
                  </div>
                </div>
              </label>

              {/* Hentikan Timer */}
              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 hover:border-primary/40 bg-gray-50/50 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.hentikan_timer}
                  onChange={(e) => setSettings({ ...settings, hentikan_timer: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Hentikan Timer Ujian</div>
                  <div className="text-[11px] text-gray-500 leading-snug mt-0.5">Jeda countdown serentak untuk seluruh siswa</div>
                </div>
              </label>

              {/* Tampilkan Kamera */}
              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 hover:border-primary/40 bg-gray-50/50 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.tampilkan_kamera}
                  onChange={(e) => setSettings({ ...settings, tampilkan_kamera: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Aktifkan Kamera AI Proctoring</div>
                  <div className="text-[11px] text-gray-500 leading-snug mt-0.5">Kamera &amp; deteksi wajah AI aktif di layar siswa (jika dimatikan, kamera benar-benar nonaktif)</div>
                </div>
              </label>

              {/* Durasi Blokir */}
              <div className="p-3 rounded-xl border border-gray-200 bg-gray-50/50 flex flex-col justify-between sm:col-span-2">
                <div className="text-xs font-bold text-gray-800 mb-1">Durasi Blokir Otomatis</div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={settings.durasi_blokir_menit}
                    onChange={(e) => setSettings({ ...settings, durasi_blokir_menit: e.target.value })}
                    className="w-20 px-2 py-1 bg-white border border-gray-300 rounded-lg text-xs font-bold text-center outline-none focus:ring-2 focus:ring-primary"
                  />
                  <span className="text-xs text-gray-600">Menit (0 = manual pengawas)</span>
                </div>
              </div>
            </div>
          </div>

          {/* Kelompok 1B: Pengelompokan Jenis Soal Aktif & Batas Kata */}
          <div>
            <h4 className="text-xs font-black uppercase text-gray-400 tracking-wider mb-3 flex items-center gap-2">
              <Check size={14} className="text-primary" /> Jenis Soal Aktif &amp; Batas Kata Jawaban
            </h4>
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 hover:border-primary/40 bg-gray-50/50 cursor-pointer transition">
                  <input
                    type="checkbox"
                    checked={settings.izinkan_soal_pg}
                    onChange={(e) => handleToggleJenisSoal('izinkan_soal_pg', e.target.checked)}
                    className={CHECKBOX_PRIMARY_CLS}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-gray-800">Pilihan Ganda</div>
                    <div className="text-[11px] text-gray-500 leading-snug mt-0.5">Opsi A, B, C, D</div>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 hover:border-primary/40 bg-gray-50/50 cursor-pointer transition">
                  <input
                    type="checkbox"
                    checked={settings.izinkan_soal_isian}
                    onChange={(e) => handleToggleJenisSoal('izinkan_soal_isian', e.target.checked)}
                    className={CHECKBOX_PRIMARY_CLS}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-gray-800">Jawaban Singkat</div>
                    <div className="text-[11px] text-gray-500 leading-snug mt-0.5">
                      Maks. {liveSoalPolicy.maxIsianWords} kata / jawaban
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 hover:border-primary/40 bg-gray-50/50 cursor-pointer transition">
                  <input
                    type="checkbox"
                    checked={settings.izinkan_soal_esai}
                    onChange={(e) => handleToggleJenisSoal('izinkan_soal_esai', e.target.checked)}
                    className={CHECKBOX_PRIMARY_CLS}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-gray-800">Esai / Uraian</div>
                    <div className="text-[11px] text-gray-500 leading-snug mt-0.5">
                      {liveSoalPolicy.isEsaiMinRelaxed
                        ? 'Min. 1 kata (keringanan otomatis)'
                        : `Min. ${liveSoalPolicy.minEsaiWords} kata uraian`}
                    </div>
                  </div>
                </label>
              </div>

              <div className="p-3.5 rounded-xl border border-indigo-100 bg-indigo-50/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-primary">
                    Minimal Jumlah Kata Jawaban Esai
                  </div>
                  <div className="text-[11px] text-gray-600 leading-snug mt-0.5">
                    {liveSoalPolicy.isEsaiMinRelaxed ? (
                      <>
                        <strong>Keringanan otomatis aktif:</strong> Karena <strong>Jawaban Singkat</strong> sedang dinonaktifkan, batas minimal Esai otomatis dilonggarkan menjadi <strong>minimal 1 kata</strong> (guru tetap bisa menyimpan kunci 1 kata maupun uraian panjang). Angka di samping otomatis berlaku kembali jika Jawaban Singkat diaktifkan.
                      </>
                    ) : (
                      <>
                        Menjadi pemisah tegas: <strong>Jawaban Singkat</strong> otomatis maksimal{' '}
                        <strong>{liveSoalPolicy.maxIsianWords} kata</strong>, sedangkan{' '}
                        <strong>Esai / Uraian</strong> wajib minimal{' '}
                        <strong>{liveSoalPolicy.minEsaiWords} kata</strong>. Guru cukup mengikuti format jenis soal yang dicentang di atas.
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min="2"
                    max="50"
                    value={settings.minimal_kata_esai}
                    onChange={(e) => setSettings({ ...settings, minimal_kata_esai: e.target.value })}
                    className="w-20 px-3 py-1.5 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-center outline-none focus:ring-2 focus:ring-primary"
                  />
                  <span className="text-xs font-semibold text-gray-700">Kata</span>
                </div>
              </div>
            </div>
          </div>

          {/* Kelompok 2: Toggle Pemblokiran Checklist */}
          <div>
            <h4 className="text-xs font-black uppercase text-gray-400 tracking-wider mb-3 flex items-center gap-2">
              <ShieldAlert size={14} className="text-red-500" /> Detektor Pelanggaran & Pemblokiran
            </h4>
            <div className="space-y-3 bg-red-50/40 p-4 rounded-xl border border-red-100">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.blokir_menengok}
                  onChange={(e) => setSettings({ ...settings, blokir_menengok: e.target.checked })}
                  className={CHECKBOX_DANGER_CLS}
                />
                <span className="text-xs font-medium text-gray-800 leading-relaxed">
                  <strong>Menoleh / Posisi Wajah Tidak Sesuai:</strong> Pemicu blokir jika peserta menoleh ke samping (&gt; 34°), wajah tidak terdeteksi, atau terdeteksi lebih dari satu wajah secara berulang
                </span>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.blokir_tekan_tombol}
                  onChange={(e) => setSettings({ ...settings, blokir_tekan_tombol: e.target.checked })}
                  className={CHECKBOX_DANGER_CLS}
                />
                <span className="text-xs font-medium text-gray-800 leading-relaxed">
                  <strong>Tekan Tombol Luar Ujian / Navigasi (Ketat Penuh):</strong> Blokir saat menekan Back, notifikasi/status bar (Mobile), klik kanan, &amp; pintasan keyboard (F12, Copy/Paste, Tab/Print/DevTools) di Web
                </span>
              </label>

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.blokir_keluar_browser}
                  onChange={(e) => setSettings({ ...settings, blokir_keluar_browser: e.target.checked })}
                  className={CHECKBOX_DANGER_CLS}
                />
                <span className="text-xs font-medium text-gray-800 leading-relaxed">
                  <strong>Membuka Tab Lain / Keluar Browser:</strong> Blokir saat kehilangan fokus layar ujian
                </span>
              </label>

              <label className="flex items-start gap-3 cursor-pointer pt-2.5 border-t border-red-100">
                <input
                  type="checkbox"
                  checked={settings.gunakan_keyboard_aman}
                  onChange={(e) => setSettings({ ...settings, gunakan_keyboard_aman: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <span className="text-xs font-medium text-gray-800 leading-relaxed">
                  <strong>Keyboard Aman Aplikasi (Anti-Terjemahan — Global):</strong> Ganti keyboard sistem HP (Gboard/Samsung Translate) dengan keyboard QWERTY internal aplikasi untuk <em>semua ujian</em>. Untuk mengaktifkan khusus mapel tertentu (mis. Bahasa Inggris), guru juga dapat mengaturnya di Pengaturan Paket Soal.
                </span>
              </label>
            </div>
          </div>

          {/* Kelompok 3: Transparansi Hasil & Time Picker Tombol Selesai */}
          <div>
            <h4 className="text-xs font-black uppercase text-gray-400 tracking-wider mb-3 flex items-center gap-2">
              <Eye size={14} className="text-primary" /> Pengaturan Hasil & Tombol Selesai
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 bg-gray-50/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.tampilkan_hasil}
                  onChange={(e) => setSettings({ ...settings, tampilkan_hasil: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Tampilkan Hasil</div>
                  <div className="text-[10px] text-gray-500">Nilai langsung muncul usai submit</div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 bg-gray-50/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.tampilkan_ranking}
                  onChange={(e) => setSettings({ ...settings, tampilkan_ranking: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Tampilkan Ranking</div>
                  <div className="text-[10px] text-gray-500">Peringkat rombel &amp; angkatan terlihat siswa</div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 bg-gray-50/50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.tampilkan_kesalahan}
                  onChange={(e) => setSettings({ ...settings, tampilkan_kesalahan: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Tampilkan Kesalahan</div>
                  <div className="text-[10px] text-gray-500">Nomor butir salah diperlihatkan</div>
                </div>
              </label>
            </div>

            {/* Time Picker Waktu Kemunculan Tombol Selesai */}
            <div className="p-4 rounded-xl border border-blue-100 bg-blue-50/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-primary flex items-center gap-1.5">
                  <Clock size={15} /> Kemunculan Tombol "Selesai" (Time Picker)
                </div>
                <div className="text-[11px] text-gray-600 mt-0.5">
                  Tentukan berapa menit sebelum ujian berakhir tombol 'Selesai' diizinkan aktif
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="120"
                  value={settings.tampilkan_tombol_selesai_menit}
                  onChange={(e) => setSettings({ ...settings, tampilkan_tombol_selesai_menit: e.target.value })}
                  className="w-20 px-3 py-1.5 bg-white border border-gray-300 rounded-xl text-xs font-bold text-center outline-none focus:ring-2 focus:ring-primary"
                />
                <span className="text-xs font-semibold text-gray-700">Menit Terakhir</span>
              </div>
            </div>
          </div>

          {/* Tombol Footer */}
          <div className="pt-4 border-t border-gray-100 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 text-gray-600 hover:bg-gray-100 rounded-xl font-semibold text-xs transition"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={saving || loading}
              className="flex items-center gap-2 px-6 py-2.5 bg-primary hover:bg-blue-900 text-white font-bold rounded-xl text-xs shadow-md transition disabled:opacity-50"
            >
              <Save size={15} />
              <span>{loading ? 'Memuat...' : saving ? 'Menyimpan...' : 'Simpan Konfigurasi'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
