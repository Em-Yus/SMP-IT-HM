-- ============================================================================
-- PERBAIKAN TANGGAL TRANSAKSI SIMPAN MASSAL (tb_pemasukan_siswa)
-- ============================================================================
-- Sebelumnya, bug `resolveDateForMonth(monthNum, tahunSiswa)` pada Simpan Massal
-- memakai tahun angkatan siswa (2024/2025 atau 2025/2026) untuk menyusun tanggal
-- transaksi yang diinput pada November 2026 (created_at = 2026-11-20), sehingga
-- 8 transaksi tercatat bertanggal 2024-11-30 / 2025-11-30.
-- Skrip ini memperbaiki tahun tanggalnya menjadi 2026 (sesuai tahun input sebenarnya)
-- khusus untuk transaksi yang dibuat pada periode TP 2026/2027 (created_at >= 2026-07-01).
-- ============================================================================

-- 1. Pratinjau data yang akan diperbaiki
SELECT
  p.id,
  s.nama,
  s.kelas,
  p.tahun_pelajaran AS angkatan_siswa,
  p.tanggal AS tanggal_lama,
  TO_CHAR(p.tanggal, '2026-MM-DD')::DATE AS tanggal_baru,
  p.nominal,
  p.created_at
FROM public.tb_pemasukan_siswa p
LEFT JOIN public.data_siswa s ON s.id = p.siswa_id
WHERE p.created_at >= '2026-07-01'
  AND p.tanggal < '2026-07-01'
ORDER BY p.created_at ASC;

-- 2. Terapkan perbaikan tanggal
UPDATE public.tb_pemasukan_siswa
SET tanggal = (
  CASE
    WHEN EXTRACT(MONTH FROM tanggal) >= 7 THEN
      MAKE_DATE(2026, EXTRACT(MONTH FROM tanggal)::INT, EXTRACT(DAY FROM tanggal)::INT)
    ELSE
      MAKE_DATE(2027, EXTRACT(MONTH FROM tanggal)::INT, EXTRACT(DAY FROM tanggal)::INT)
  END
)
WHERE created_at >= '2026-07-01'
  AND tanggal < '2026-07-01';

-- 3. Verifikasi hasil akhir bulan November 2026
SELECT
  tahun_pelajaran AS angkatan_siswa,
  COUNT(*) AS jumlah_transaksi,
  SUM(nominal) AS total_nominal
FROM public.tb_pemasukan_siswa
WHERE tanggal >= '2026-11-01'
  AND tanggal <= '2026-11-30'
GROUP BY tahun_pelajaran
ORDER BY tahun_pelajaran;
