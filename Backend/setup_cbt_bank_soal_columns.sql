-- ============================================================================
-- MIGRASI PENYESUAIAN KOLOM TABEL public.cbt_bank_soal
-- SIAKAD & CBT SMP IT Hidayatul Mubtadi-ien
-- ============================================================================
-- 1. Menghapus kolom usang `pengawas_guru_id` (pengawas kini dikelola di
--    `cbt_jadwal_ujian` dan `cbt_berita_acara` per ruangan).
-- 2. Menambahkan kolom `tahun_pelajaran` dan `semester` agar paket soal
--    terpisah rapi per periode akademik berjalan (tidak bentrok dengan arsip
--    semester/tahun pelajaran sebelumnya).
-- 3. Mengisi otomatis (backfill) data paket soal lama berdasarkan `created_at`
--    (Juli–Desember = Ganjil YYYY/(YYYY+1); Januari–Juni = Genap (YYYY-1)/YYYY).
-- ============================================================================

-- 1. Hapus constraint & kolom usang `pengawas_guru_id`
ALTER TABLE IF EXISTS public.cbt_bank_soal
  DROP CONSTRAINT IF EXISTS cbt_bank_soal_pengawas_guru_id_fkey;

ALTER TABLE IF EXISTS public.cbt_bank_soal
  DROP COLUMN IF EXISTS pengawas_guru_id;

-- 2. Tambah kolom `tahun_pelajaran` dan `semester`
ALTER TABLE IF EXISTS public.cbt_bank_soal
  ADD COLUMN IF NOT EXISTS tahun_pelajaran VARCHAR(20),
  ADD COLUMN IF NOT EXISTS semester VARCHAR(10);

-- 3. Backfill otomatis untuk paket soal yang sudah ada (berdasarkan zona waktu WIB)
UPDATE public.cbt_bank_soal
SET
  semester = CASE
    WHEN EXTRACT(MONTH FROM COALESCE(created_at, NOW()) AT TIME ZONE 'Asia/Jakarta') >= 7 THEN 'Ganjil'
    ELSE 'Genap'
  END,
  tahun_pelajaran = CASE
    WHEN EXTRACT(MONTH FROM COALESCE(created_at, NOW()) AT TIME ZONE 'Asia/Jakarta') >= 7 THEN
      EXTRACT(YEAR FROM COALESCE(created_at, NOW()) AT TIME ZONE 'Asia/Jakarta')::INT::TEXT
      || '/' ||
      (EXTRACT(YEAR FROM COALESCE(created_at, NOW()) AT TIME ZONE 'Asia/Jakarta')::INT + 1)::TEXT
    ELSE
      (EXTRACT(YEAR FROM COALESCE(created_at, NOW()) AT TIME ZONE 'Asia/Jakarta')::INT - 1)::TEXT
      || '/' ||
      EXTRACT(YEAR FROM COALESCE(created_at, NOW()) AT TIME ZONE 'Asia/Jakarta')::INT::TEXT
  END
WHERE tahun_pelajaran IS NULL
   OR TRIM(tahun_pelajaran) = ''
   OR semester IS NULL
   OR TRIM(semester) = '';

-- 4. Index komposit untuk mempercepat filter paket soal per periode akademik
CREATE INDEX IF NOT EXISTS idx_cbt_bank_soal_periode
  ON public.cbt_bank_soal (tahun_pelajaran, semester, mapel_id, tingkat_kelas, jenis_ujian);

-- 5. Dokumentasi kolom
COMMENT ON COLUMN public.cbt_bank_soal.tahun_pelajaran IS 'Tahun pelajaran paket soal, contoh: 2026/2027 (otomatis mengikuti periode berjalan)';
COMMENT ON COLUMN public.cbt_bank_soal.semester IS 'Semester paket soal: Ganjil (Jul–Des) atau Genap (Jan–Jun)';

-- 6. Verifikasi struktur kolom akhir tabel public.cbt_bank_soal
SELECT
  ordinal_position AS no,
  column_name,
  data_type,
  is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'cbt_bank_soal'
ORDER BY ordinal_position;
