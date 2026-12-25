import React, { useEffect, useState } from 'react';
import Swal from 'sweetalert2';
import {
  Settings,
  RefreshCw,
  Save,
  Clock,
  ShieldAlert,
  Camera,
  Eye,
  Award,
  Loader2,
} from 'lucide-react';
import { supabase } from '../../services/supabaseClient';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';
import { resolveExamTimeFlags } from '../../utils/cbtExamTimeHelper';

const CHECKBOX_PRIMARY_CLS =
  'shrink-0 w-[18px] h-[18px] mt-0.5 rounded border-gray-300 accent-[#1E257F] text-primary focus:ring-primary cursor-pointer';
const CHECKBOX_DANGER_CLS =
  'shrink-0 w-[18px] h-[18px] mt-0.5 rounded border-red-300 accent-[#dc2626] text-red-600 focus:ring-red-500 cursor-pointer';

export default function CbtPengaturanUjian() {
  const stickyHeaderRef = useStickyPageHeader();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [settings, setSettings] = useState({
    id: null,
    waktu_mulai_fleksibel: false,
    waktu_selesai_fleksibel: false,
    hentikan_timer: false,
    tampilkan_tombol_selesai_menit: 15,
    tampilkan_kamera: true,
    durasi_blokir_menit: 5,
    blokir_menengok: true,
    blokir_tekan_tombol: true,
    blokir_keluar_browser: true,
    gunakan_keyboard_aman: false,
    tampilkan_hasil: false,
    tampilkan_ranking: false,
    tampilkan_kesalahan: false,
  });

  const loadSettings = async () => {
    setLoading(true);
    try {
      const { data } = await supabase
        .from('cbt_pengaturan_ujian')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data) {
        const tf = resolveExamTimeFlags(data);
        setSettings({
          id: data.id,
          waktu_mulai_fleksibel: tf.waktuMulaiFleksibel,
          waktu_selesai_fleksibel: tf.waktuSelesaiFleksibel,
          hentikan_timer: Boolean(data.hentikan_timer),
          tampilkan_tombol_selesai_menit: data.tampilkan_tombol_selesai_menit ?? 15,
          tampilkan_kamera: data.tampilkan_kamera !== false,
          durasi_blokir_menit: data.durasi_blokir_menit ?? 5,
          blokir_menengok: data.blokir_menengok !== false,
          blokir_tekan_tombol: data.blokir_tekan_tombol !== false,
          blokir_keluar_browser: data.blokir_keluar_browser !== false,
          gunakan_keyboard_aman: Boolean(data.gunakan_keyboard_aman),
          tampilkan_hasil: Boolean(data.tampilkan_hasil),
          tampilkan_ranking: Boolean(data.tampilkan_ranking),
          tampilkan_kesalahan: Boolean(data.tampilkan_kesalahan),
        });
      }
    } catch (err) {
      console.error('Error load pengaturan ujian:', err);
      Swal.fire('Gagal Memuat', err?.message || 'Tidak dapat memuat pengaturan ujian.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    try {
      const parsedDurasi = parseInt(settings.durasi_blokir_menit, 10);
      const parsedMenitSelesai = parseInt(settings.tampilkan_tombol_selesai_menit, 10);

      const payload = {
        waktu_mulai_fleksibel: Boolean(settings.waktu_mulai_fleksibel),
        waktu_selesai_fleksibel: Boolean(settings.waktu_selesai_fleksibel),
        hentikan_timer: Boolean(settings.hentikan_timer),
        tampilkan_tombol_selesai_menit: Number.isNaN(parsedMenitSelesai) ? 15 : Math.max(0, parsedMenitSelesai),
        tampilkan_kamera: Boolean(settings.tampilkan_kamera),
        durasi_blokir_menit: Number.isNaN(parsedDurasi) ? 5 : Math.max(0, parsedDurasi),
        blokir_menengok: Boolean(settings.blokir_menengok),
        blokir_tekan_tombol: Boolean(settings.blokir_tekan_tombol),
        blokir_keluar_browser: Boolean(settings.blokir_keluar_browser),
        gunakan_keyboard_aman: Boolean(settings.gunakan_keyboard_aman),
        tampilkan_hasil: Boolean(settings.tampilkan_hasil),
        tampilkan_ranking: Boolean(settings.tampilkan_ranking),
        tampilkan_kesalahan: Boolean(settings.tampilkan_kesalahan),
        updated_at: new Date().toISOString(),
      };

      let targetId = settings.id;
      if (!targetId) {
        const { data: existing } = await supabase
          .from('cbt_pengaturan_ujian')
          .select('id')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (existing?.id) targetId = existing.id;
      }

      if (targetId) {
        const { error } = await supabase.from('cbt_pengaturan_ujian').update(payload).eq('id', targetId);
        if (error) throw error;
      } else {
        const { data: inserted, error } = await supabase
          .from('cbt_pengaturan_ujian')
          .insert([payload])
          .select('id')
          .single();
        if (error) throw error;
        if (inserted?.id) setSettings((prev) => ({ ...prev, id: inserted.id }));
      }

      Swal.fire({
        icon: 'success',
        title: 'Pengaturan Disimpan',
        text: 'Konfigurasi sistem ujian CBT berhasil diperbarui.',
        timer: 1600,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire('Gagal Menyimpan', err?.message || 'Tidak dapat menyimpan pengaturan ujian.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen pb-12">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Settings size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Pengaturan Ujian CBT
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                Kebijakan global waktu, timer, keamanan pengawasan, keyboard aman, &amp; tampilan hasil
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadSettings}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || loading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-indigo-900 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              <span>{saving ? 'Menyimpan...' : 'Simpan Konfigurasi'}</span>
            </button>
          </div>
        </div>
      </header>

      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-64 rounded-2xl bg-gray-200 animate-pulse" />
          ))}
        </div>
      ) : (
        <form onSubmit={handleSave} className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
          {/* KARTU 1: WAKTU & TIMER UJIAN */}
          <section className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 bg-surface border-b border-gray-200 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Clock size={16} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">Waktu &amp; Timer Ujian</h3>
                <p className="text-[11px] text-gray-500">Atur fleksibilitas mulai, selesai, dan batas tombol kumpul</p>
              </div>
            </div>
            <div className="p-5 space-y-3">
              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 bg-gray-50/50 hover:border-primary/40 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.waktu_mulai_fleksibel}
                  onChange={(e) => setSettings({ ...settings, waktu_mulai_fleksibel: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Waktu Mulai Fleksibel</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Siswa dapat mulai mengerjakan sebelum jam mulai yang terjadwal.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 bg-gray-50/50 hover:border-primary/40 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.waktu_selesai_fleksibel}
                  onChange={(e) => setSettings({ ...settings, waktu_selesai_fleksibel: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Waktu Selesai Fleksibel</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Siswa tetap memperoleh durasi penuh meski terlambat masuk ujian.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 bg-gray-50/50 hover:border-primary/40 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.hentikan_timer}
                  onChange={(e) => setSettings({ ...settings, hentikan_timer: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Hentikan Timer Otomatis</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Menonaktifkan auto-submit saat waktu habis (khusus mode latihan/uji coba).
                  </div>
                </div>
              </label>

              <div className="p-3.5 rounded-xl border border-indigo-100 bg-indigo-50/40 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-primary">Munculkan Tombol Selesai</div>
                  <div className="text-[11px] text-gray-600 mt-0.5">
                    Berapa menit sebelum ujian berakhir tombol Selesai diizinkan aktif.
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min="0"
                    max="120"
                    value={settings.tampilkan_tombol_selesai_menit}
                    onChange={(e) =>
                      setSettings({ ...settings, tampilkan_tombol_selesai_menit: e.target.value })
                    }
                    className="w-20 px-3 py-1.5 bg-white border border-gray-300 rounded-xl text-xs font-bold text-center outline-none focus:ring-2 focus:ring-primary"
                  />
                  <span className="text-xs font-semibold text-gray-700">Menit</span>
                </div>
              </div>
            </div>
          </section>

          {/* KARTU 2: KEAMANAN & DETEKTOR PELANGGARAN */}
          <section className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 bg-surface border-b border-gray-200 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-red-50 text-red-700 flex items-center justify-center shrink-0">
                <ShieldAlert size={16} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">Keamanan &amp; Detektor Pelanggaran</h3>
                <p className="text-[11px] text-gray-500">Kamera pengawas, anti-curang, blokir otomatis, &amp; keyboard aman</p>
              </div>
            </div>
            <div className="p-5 space-y-3">
              <label className="flex items-start gap-3 p-3 rounded-xl border border-gray-200 bg-gray-50/50 hover:border-primary/40 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.tampilkan_kamera}
                  onChange={(e) => setSettings({ ...settings, tampilkan_kamera: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                    <Camera size={13} className="text-primary" />
                    <span>Aktifkan Kamera Pengawas</span>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Menampilkan kamera depan siswa dan mengirim pantauan ke ruang pengawas.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-red-100 bg-red-50/30 hover:border-red-300 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.blokir_menengok}
                  onChange={(e) => setSettings({ ...settings, blokir_menengok: e.target.checked })}
                  className={CHECKBOX_DANGER_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Blokir Menengok (AI Kamera)</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Deteksi otomatis jika wajah siswa menoleh terlalu lama atau meninggalkan layar.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-red-100 bg-red-50/30 hover:border-red-300 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.blokir_tekan_tombol}
                  onChange={(e) => setSettings({ ...settings, blokir_tekan_tombol: e.target.checked })}
                  className={CHECKBOX_DANGER_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Blokir Tombol Terlarang</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Mencegah tombol salin/tempel, klik kanan, tangkapan layar, atau pintasan sistem.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-red-100 bg-red-50/30 hover:border-red-300 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.blokir_keluar_browser}
                  onChange={(e) => setSettings({ ...settings, blokir_keluar_browser: e.target.checked })}
                  className={CHECKBOX_DANGER_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Blokir Keluar Browser / Pindah Tab</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Langsung memblokir layar jika siswa berpindah tab, split screen, atau keluar aplikasi.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-indigo-200 bg-primaryContainer/35 hover:border-primary/40 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.gunakan_keyboard_aman}
                  onChange={(e) => setSettings({ ...settings, gunakan_keyboard_aman: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-primary">Keyboard Aman (Anti-Terjemahan Otomatis)</div>
                  <div className="text-[11px] text-gray-600 mt-0.5">
                    Berlaku global untuk seluruh ujian: mengganti keyboard bawaan HP dengan keyboard aman internal.
                  </div>
                </div>
              </label>

              <div className="p-3.5 rounded-xl border border-red-100 bg-red-50/40 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-red-800">Durasi Blokir Pelanggaran</div>
                  <div className="text-[11px] text-gray-600 mt-0.5">
                    Lama kunci layar otomatis saat siswa melanggar (0 = wajib buka oleh pengawas).
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min="0"
                    max="60"
                    value={settings.durasi_blokir_menit}
                    onChange={(e) => setSettings({ ...settings, durasi_blokir_menit: e.target.value })}
                    className="w-20 px-3 py-1.5 bg-white border border-red-200 rounded-xl text-xs font-bold text-center outline-none focus:ring-2 focus:ring-red-500"
                  />
                  <span className="text-xs font-semibold text-gray-700">Menit</span>
                </div>
              </div>
            </div>
          </section>

          {/* KARTU 3: TAMPILAN HASIL SISWA (FULL-WIDTH 2 KOLOM) */}
          <section className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 bg-surface border-b border-gray-200 flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Award size={16} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">Tampilan Hasil Setelah Ujian Selesai</h3>
                <p className="text-[11px] text-gray-500">Kontrol informasi apa saja yang boleh dilihat siswa begitu menekan Selesai</p>
              </div>
            </div>
            <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-gray-200 bg-gray-50/50 hover:border-primary/40 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.tampilkan_hasil}
                  onChange={(e) => setSettings({ ...settings, tampilkan_hasil: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                    <Eye size={13} className="text-primary" />
                    <span>Tampilkan Nilai Akhir</span>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Siswa langsung melihat skor akhir setelah mengumpulkan ujian.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-gray-200 bg-gray-50/50 hover:border-primary/40 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.tampilkan_ranking}
                  onChange={(e) => setSettings({ ...settings, tampilkan_ranking: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Tampilkan Peringkat</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Menampilkan posisi peringkat siswa pada sesi ujian tersebut.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-gray-200 bg-gray-50/50 hover:border-primary/40 cursor-pointer transition">
                <input
                  type="checkbox"
                  checked={settings.tampilkan_kesalahan}
                  onChange={(e) => setSettings({ ...settings, tampilkan_kesalahan: e.target.checked })}
                  className={CHECKBOX_PRIMARY_CLS}
                />
                <div className="min-w-0">
                  <div className="text-xs font-bold text-gray-800">Tampilkan Kesalahan</div>
                  <div className="text-[11px] text-gray-500 mt-0.5">
                    Memperlihatkan nomor soal yang salah beserta pembahasannya.
                  </div>
                </div>
              </label>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
