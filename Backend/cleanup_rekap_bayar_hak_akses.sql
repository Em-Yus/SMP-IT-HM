-- ============================================================================
-- PEMBERSIHAN HAK AKSES LAMA `/rekap-bayar` PADA TABEL public.data_jabatan
-- ============================================================================
-- Mengganti hak akses `/rekap-bayar` menjadi `/rekap-keuangan` (tanpa duplikasi)
-- bagi jabatan yang sebelumnya memiliki akses Rekap Bayar.
-- ============================================================================

UPDATE public.data_jabatan
SET hak_akses = (
  SELECT jsonb_agg(DISTINCT elem)
  FROM (
    SELECT CASE WHEN val = '/rekap-bayar' THEN '/rekap-keuangan' ELSE val END AS elem
    FROM jsonb_array_elements_text(COALESCE(hak_akses, '[]'::jsonb)) AS val
  ) sub
)
WHERE hak_akses IS NOT NULL
  AND hak_akses::text LIKE '%/rekap-bayar%';

-- Verifikasi jabatan yang memiliki akses keuangan
SELECT id, nama_jabatan, hak_akses
FROM public.data_jabatan
WHERE hak_akses::text LIKE '%rekap-keuangan%'
   OR hak_akses::text LIKE '%tagihan-siswa%'
ORDER BY id;
