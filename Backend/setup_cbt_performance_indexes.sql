-- ============================================================================
-- SKRIP INDEX PERFORMA CBT & KEUANGAN SIAKAD SMP IT HIDAYATUL MUBTADI-IEN
-- ============================================================================
-- Aman dijalankan berulang kali (IF NOT EXISTS), TIDAK mengubah atau menghapus
-- data apa pun. Menurunkan beban CPU & Disk IO Supabase secara drastis saat
-- 90-200+ siswa mengerjakan ujian CBT secara bersamaan.
--
-- PENTING (Untuk Supabase Free Plan / Compute Nano):
-- 1. Pastikan dulu di halaman Home Supabase status project sudah "Healthy".
-- 2. JANGAN langsung klik Run semua sekaligus jika Disk IO masih rendah.
--    Jalankan per tahap (blok Tahap 1 -> Run, Tahap 2 -> Run, Tahap 3 -> Run)
--    agar selesai dalam < 1 detik tanpa timeout.
-- ============================================================================

-- ===========================
-- TAHAP 1 (Paling Prioritas - Tabel Inti Ujian CBT)
-- ===========================
CREATE INDEX IF NOT EXISTS idx_cbt_sesi_siswa_jadwal_siswa
  ON public.cbt_sesi_siswa (jadwal_id, siswa_id);

CREATE INDEX IF NOT EXISTS idx_cbt_sesi_siswa_siswa_status
  ON public.cbt_sesi_siswa (siswa_id, status);

CREATE INDEX IF NOT EXISTS idx_cbt_sesi_siswa_jadwal_status
  ON public.cbt_sesi_siswa (jadwal_id, status);

CREATE INDEX IF NOT EXISTS idx_cbt_jawaban_siswa_sesi_soal
  ON public.cbt_jawaban_siswa (sesi_id, soal_id);

CREATE INDEX IF NOT EXISTS idx_cbt_log_pelanggaran_sesi_jenis_id
  ON public.cbt_log_pelanggaran (sesi_id, jenis_pelanggaran, id DESC);

-- ===========================
-- TAHAP 2 (Ruang, Soal & Jadwal Ujian)
-- ===========================
CREATE INDEX IF NOT EXISTS idx_cbt_peserta_ruang_jadwal_siswa
  ON public.cbt_peserta_ruang (jadwal_id, siswa_id);

CREATE INDEX IF NOT EXISTS idx_cbt_peserta_ruang_siswa
  ON public.cbt_peserta_ruang (siswa_id);

CREATE INDEX IF NOT EXISTS idx_cbt_soal_bank_nomor
  ON public.cbt_soal (bank_soal_id, nomor_urut);

CREATE INDEX IF NOT EXISTS idx_cbt_jadwal_ujian_tanggal_status
  ON public.cbt_jadwal_ujian (tanggal_ujian, status);

-- ===========================
-- TAHAP 3 (Cek Keuangan, Dispensasi & Daftar Siswa)
-- ===========================
CREATE INDEX IF NOT EXISTS idx_tb_pemasukan_siswa_siswa_tahun
  ON public.tb_pemasukan_siswa (siswa_id, tahun_pelajaran);

CREATE INDEX IF NOT EXISTS idx_tb_saldo_siswa_siswa_tahun
  ON public.tb_saldo_siswa (siswa_id, tahun_pelajaran);

CREATE INDEX IF NOT EXISTS idx_data_surat_jenis_nipd
  ON public.data_surat (jenis_surat, nipd);

CREATE INDEX IF NOT EXISTS idx_data_siswa_keaktifan_kelas
  ON public.data_siswa (status_keaktifan, kelas);
