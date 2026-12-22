-- ============================================================================
-- SETUP TABEL: cbt_program_kerja
-- Menyimpan dokumen Program Kerja Panitia Ujian (proposal resmi untuk pengawas)
-- per Tahun Pelajaran, Semester, dan Jenis Ujian.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cbt_program_kerja (
  id BIGSERIAL PRIMARY KEY,
  tahun_ajaran TEXT NOT NULL,
  semester TEXT NOT NULL,
  jenis_ujian TEXT NOT NULL,
  judul_program TEXT DEFAULT '',
  tanggal_dokumen DATE DEFAULT CURRENT_DATE,
  kota_penetapan TEXT DEFAULT 'Compreng',
  pengawas_nama TEXT DEFAULT '',
  pengawas_nip TEXT DEFAULT '',
  kata_pengantar TEXT DEFAULT '',
  latar_belakang TEXT DEFAULT '',
  dasar_hukum TEXT DEFAULT '',
  tujuan TEXT DEFAULT '',
  sasaran TEXT DEFAULT '',
  tata_tertib_singkat TEXT DEFAULT '',
  penutup TEXT DEFAULT '',
  time_schedule JSONB DEFAULT '[]'::jsonb,
  rab_items JSONB DEFAULT '[]'::jsonb,
  lampiran_config JSONB DEFAULT '{"skPanitia":true,"rekapPeserta":true,"jadwalUjian":true,"daftarRuang":true}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT cbt_program_kerja_periode_unique UNIQUE (tahun_ajaran, semester, jenis_ujian)
);

CREATE INDEX IF NOT EXISTS idx_cbt_program_kerja_periode
  ON public.cbt_program_kerja (tahun_ajaran, semester, jenis_ujian);

ALTER TABLE public.cbt_program_kerja ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'cbt_program_kerja'
      AND policyname = 'cbt_program_kerja_all_access'
  ) THEN
    CREATE POLICY cbt_program_kerja_all_access
      ON public.cbt_program_kerja
      FOR ALL
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
