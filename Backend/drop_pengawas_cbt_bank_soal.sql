-- 1. Menghapus kolom pengawas_guru_id pada tabel cbt_bank_soal
ALTER TABLE IF EXISTS public.cbt_bank_soal
DROP CONSTRAINT IF EXISTS cbt_bank_soal_pengawas_guru_id_fkey;

ALTER TABLE IF EXISTS public.cbt_bank_soal
DROP COLUMN IF EXISTS pengawas_guru_id;

-- 2. Menambahkan kolom gemini_api_key terpusat pada tabel data_lembaga (opsional, aplikasi juga sudah menyimpan otomatis di legalitas_lembaga)
ALTER TABLE IF EXISTS public.data_lembaga
ADD COLUMN IF NOT EXISTS gemini_api_key TEXT;
