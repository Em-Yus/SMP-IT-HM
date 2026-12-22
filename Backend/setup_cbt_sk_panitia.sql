-- Tabel SK Panitia Ujian (Pengangkatan & Pemberhentian Ketua, Sekretaris, Bendahara)
-- Aman dijalankan ulang di Supabase SQL Editor (idempotent).

CREATE TABLE IF NOT EXISTS public.cbt_sk_panitia (
  id BIGSERIAL PRIMARY KEY,
  tahun_ajaran TEXT NOT NULL,
  semester TEXT NOT NULL CHECK (semester IN ('Ganjil', 'Genap')),
  jenis_ujian TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif', 'diberhentikan')),
  nomor_sk TEXT NOT NULL DEFAULT '',
  tanggal_sk DATE NOT NULL DEFAULT CURRENT_DATE,
  ketua_guru_id BIGINT NULL,
  ketua_nama TEXT NOT NULL DEFAULT '',
  sekretaris_guru_id BIGINT NULL,
  sekretaris_nama TEXT NOT NULL DEFAULT '',
  bendahara_guru_id BIGINT NULL,
  bendahara_nama TEXT NOT NULL DEFAULT '',
  catatan_tambahan TEXT NULL DEFAULT '',
  nomor_sk_pemberhentian TEXT NULL DEFAULT '',
  tanggal_pemberhentian DATE NULL,
  catatan_pemberhentian TEXT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT cbt_sk_panitia_periode_unique UNIQUE (tahun_ajaran, semester, jenis_ujian)
);

-- Tambahan kolom idempotent jika tabel sudah terlanjur dibuat sebelumnya
ALTER TABLE public.cbt_sk_panitia
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'aktif';
ALTER TABLE public.cbt_sk_panitia
  ADD COLUMN IF NOT EXISTS nomor_sk_pemberhentian TEXT NULL DEFAULT '';
ALTER TABLE public.cbt_sk_panitia
  ADD COLUMN IF NOT EXISTS tanggal_pemberhentian DATE NULL;
ALTER TABLE public.cbt_sk_panitia
  ADD COLUMN IF NOT EXISTS catatan_pemberhentian TEXT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_cbt_sk_panitia_periode
  ON public.cbt_sk_panitia (tahun_ajaran, semester, jenis_ujian);

CREATE INDEX IF NOT EXISTS idx_cbt_sk_panitia_tanggal_sk
  ON public.cbt_sk_panitia (tanggal_sk);

ALTER TABLE public.cbt_sk_panitia ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'cbt_sk_panitia'
      AND policyname = 'Allow all operations on cbt_sk_panitia'
  ) THEN
    CREATE POLICY "Allow all operations on cbt_sk_panitia"
      ON public.cbt_sk_panitia
      FOR ALL
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
