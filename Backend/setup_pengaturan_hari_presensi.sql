-- ============================================================================
-- File  : setup_pengaturan_hari_presensi.sql
-- Tabel : pengaturan_hari_presensi
-- Desc  : Pengaturan Hari Berangkat (Senin-Minggu + jam pulang khusus) dan
--         Daftar Hari Libur / Tanggal Merah Presensi Siswa SMP IT HM.
--         Menyimpan 1 baris singleton (id = 1) sehingga ringan dibaca oleh
--         halaman Master Jam Presensi, Presensi Siswa, dan Ekspor Excel.
--         Jalankan 1x di Supabase SQL Editor (aman dijalankan ulang / idempoten).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pengaturan_hari_presensi (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    jadwal_hari_kerja JSONB NOT NULL DEFAULT '{
        "1": { "nama": "Senin",  "aktif": true,  "jam_pulang_khusus": "" },
        "2": { "nama": "Selasa", "aktif": true,  "jam_pulang_khusus": "" },
        "3": { "nama": "Rabu",   "aktif": true,  "jam_pulang_khusus": "" },
        "4": { "nama": "Kamis",  "aktif": true,  "jam_pulang_khusus": "" },
        "5": { "nama": "Jumat",  "aktif": true,  "jam_pulang_khusus": "10:40" },
        "6": { "nama": "Sabtu",  "aktif": true,  "jam_pulang_khusus": "" },
        "0": { "nama": "Minggu", "aktif": false, "jam_pulang_khusus": "" }
    }'::jsonb,
    hari_libur JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Pastikan 1 baris default tersedia
INSERT INTO public.pengaturan_hari_presensi (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Row Level Security (konsisten dengan pola autentikasi aplikasi lokal/anon)
ALTER TABLE public.pengaturan_hari_presensi ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Izinkan baca pengaturan hari presensi" ON public.pengaturan_hari_presensi;
CREATE POLICY "Izinkan baca pengaturan hari presensi"
ON public.pengaturan_hari_presensi
FOR SELECT
USING (true);

DROP POLICY IF EXISTS "Izinkan tambah pengaturan hari presensi" ON public.pengaturan_hari_presensi;
CREATE POLICY "Izinkan tambah pengaturan hari presensi"
ON public.pengaturan_hari_presensi
FOR INSERT
WITH CHECK (true);

DROP POLICY IF EXISTS "Izinkan ubah pengaturan hari presensi" ON public.pengaturan_hari_presensi;
CREATE POLICY "Izinkan ubah pengaturan hari presensi"
ON public.pengaturan_hari_presensi
FOR UPDATE
USING (true)
WITH CHECK (true);
