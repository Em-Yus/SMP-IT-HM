-- Policy Storage untuk bucket `cbt_assets` agar fitur hapus gambar otomatis
-- (saat hapus 1 soal, hapus semua soal, hapus bank soal, ganti gambar, atau batal upload)
-- dapat menghapus file lama dari Supabase Storage dengan lancar.
-- Jalankan skrip ini di Supabase SQL Editor.

INSERT INTO storage.buckets (id, name, public)
VALUES ('cbt_assets', 'cbt_assets', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "cbt_assets_public_select" ON storage.objects;
CREATE POLICY "cbt_assets_public_select"
ON storage.objects
FOR SELECT
TO anon, authenticated
USING (bucket_id = 'cbt_assets');

DROP POLICY IF EXISTS "cbt_assets_public_insert" ON storage.objects;
CREATE POLICY "cbt_assets_public_insert"
ON storage.objects
FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id = 'cbt_assets');

DROP POLICY IF EXISTS "cbt_assets_public_update" ON storage.objects;
CREATE POLICY "cbt_assets_public_update"
ON storage.objects
FOR UPDATE
TO anon, authenticated
USING (bucket_id = 'cbt_assets')
WITH CHECK (bucket_id = 'cbt_assets');

DROP POLICY IF EXISTS "cbt_assets_public_delete" ON storage.objects;
CREATE POLICY "cbt_assets_public_delete"
ON storage.objects
FOR DELETE
TO anon, authenticated
USING (bucket_id = 'cbt_assets');
