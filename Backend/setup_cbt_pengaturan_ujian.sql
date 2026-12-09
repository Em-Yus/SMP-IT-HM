-- Pastikan tabel cbt_pengaturan_ujian memiliki seluruh kolom aktif yang diperlukan oleh Web-App & Mobile-App
-- Jalankan skrip ini di Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.cbt_pengaturan_ujian (
  id BIGSERIAL PRIMARY KEY,
  waktu_mulai_fleksibel BOOLEAN DEFAULT FALSE,
  waktu_selesai_fleksibel BOOLEAN DEFAULT FALSE,
  izinkan_soal_pg BOOLEAN DEFAULT TRUE,
  izinkan_soal_isian BOOLEAN DEFAULT TRUE,
  izinkan_soal_esai BOOLEAN DEFAULT TRUE,
  minimal_kata_esai INTEGER DEFAULT 5,
  hentikan_timer BOOLEAN DEFAULT FALSE,
  tampilkan_kamera BOOLEAN DEFAULT TRUE,
  durasi_blokir_menit INTEGER DEFAULT 5,
  tampilkan_hasil BOOLEAN DEFAULT FALSE,
  tampilkan_ranking BOOLEAN DEFAULT FALSE,
  tampilkan_kesalahan BOOLEAN DEFAULT FALSE,
  blokir_menengok BOOLEAN DEFAULT TRUE,
  blokir_tekan_tombol BOOLEAN DEFAULT TRUE,
  blokir_keluar_browser BOOLEAN DEFAULT TRUE,
  tampilkan_tombol_selesai_menit INTEGER DEFAULT 15,
  gunakan_keyboard_aman BOOLEAN DEFAULT FALSE,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.cbt_pengaturan_ujian
  ADD COLUMN IF NOT EXISTS waktu_mulai_fleksibel BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS waktu_selesai_fleksibel BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS izinkan_soal_pg BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS izinkan_soal_isian BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS izinkan_soal_esai BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS minimal_kata_esai INTEGER DEFAULT 5,
  ADD COLUMN IF NOT EXISTS hentikan_timer BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tampilkan_kamera BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS durasi_blokir_menit INTEGER DEFAULT 5,
  ADD COLUMN IF NOT EXISTS tampilkan_hasil BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tampilkan_ranking BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS tampilkan_kesalahan BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS blokir_menengok BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS blokir_tekan_tombol BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS blokir_keluar_browser BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS tampilkan_tombol_selesai_menit INTEGER DEFAULT 15,
  ADD COLUMN IF NOT EXISTS gunakan_keyboard_aman BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- Migrasi aman nilai kolom lama (bila masih ada) ke default ketat baru sebelum dihapus
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'cbt_pengaturan_ujian'
      AND column_name = 'waktu_fleksibel'
  ) THEN
    UPDATE public.cbt_pengaturan_ujian
    SET waktu_mulai_fleksibel = COALESCE(waktu_mulai_fleksibel, waktu_fleksibel, FALSE)
    WHERE waktu_mulai_fleksibel IS NULL;
  END IF;
END $$;

-- Pastikan seluruh baris memiliki nilai default valid bila masih NULL
UPDATE public.cbt_pengaturan_ujian
SET
  waktu_mulai_fleksibel = COALESCE(waktu_mulai_fleksibel, FALSE),
  waktu_selesai_fleksibel = COALESCE(waktu_selesai_fleksibel, FALSE),
  izinkan_soal_pg = COALESCE(izinkan_soal_pg, TRUE),
  izinkan_soal_isian = COALESCE(izinkan_soal_isian, TRUE),
  izinkan_soal_esai = COALESCE(izinkan_soal_esai, TRUE),
  minimal_kata_esai = GREATEST(2, LEAST(50, COALESCE(minimal_kata_esai, 5)))
WHERE waktu_mulai_fleksibel IS NULL
   OR waktu_selesai_fleksibel IS NULL
   OR izinkan_soal_pg IS NULL
   OR izinkan_soal_isian IS NULL
   OR izinkan_soal_esai IS NULL
   OR minimal_kata_esai IS NULL;

-- Hapus 2 kolom lama yang sudah digantikan oleh waktu_mulai_fleksibel & waktu_selesai_fleksibel
ALTER TABLE public.cbt_pengaturan_ujian
  DROP COLUMN IF EXISTS waktu_fleksibel,
  DROP COLUMN IF EXISTS waktu_selesai_tidak_fleksibel;

-- Hapus baris ganda (sisakan hanya 1 baris pengaturan paling baru)
DELETE FROM public.cbt_pengaturan_ujian
WHERE id NOT IN (
  SELECT id
  FROM public.cbt_pengaturan_ujian
  ORDER BY updated_at DESC NULLS LAST, id DESC
  LIMIT 1
);

-- Kunci tabel menjadi SINGLETON (maksimal 1 baris saja di level PostgreSQL)
CREATE UNIQUE INDEX IF NOT EXISTS cbt_pengaturan_ujian_singleton_idx
  ON public.cbt_pengaturan_ujian ((true));

-- Beri deskripsi label frontend pada tiap kolom agar mudah dibaca di Supabase Table Editor
COMMENT ON COLUMN public.cbt_pengaturan_ujian.waktu_mulai_fleksibel IS 'Waktu Mulai Fleksibel';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.waktu_selesai_fleksibel IS 'Waktu Selesai Fleksibel';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.izinkan_soal_pg IS 'Jenis Soal Aktif: Pilihan Ganda';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.izinkan_soal_isian IS 'Jenis Soal Aktif: Jawaban Singkat';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.izinkan_soal_esai IS 'Jenis Soal Aktif: Esai / Uraian';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.minimal_kata_esai IS 'Minimal Kata Jawaban Esai (Maks. Jawaban Singkat = N - 1)';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.hentikan_timer IS 'Hentikan Timer Ujian';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.tampilkan_kamera IS 'Tampilkan Kamera (Floating)';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.durasi_blokir_menit IS 'Durasi Blokir Otomatis (Menit)';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.blokir_menengok IS 'Menengok / Wajah Hilang';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.blokir_tekan_tombol IS 'Tekan Tombol Luar Ujian / Navigasi';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.blokir_keluar_browser IS 'Membuka Tab Lain / Keluar Browser';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.gunakan_keyboard_aman IS 'Keyboard Aman Aplikasi (Anti-Terjemahan)';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.tampilkan_hasil IS 'Tampilkan Hasil';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.tampilkan_ranking IS 'Tampilkan Ranking';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.tampilkan_kesalahan IS 'Tampilkan Kesalahan';
COMMENT ON COLUMN public.cbt_pengaturan_ujian.tampilkan_tombol_selesai_menit IS 'Kemunculan Tombol Selesai (Menit Terakhir)';

-- Muat ulang schema cache PostgREST agar perubahan kolom langsung terbaca
NOTIFY pgrst, 'reload schema';
