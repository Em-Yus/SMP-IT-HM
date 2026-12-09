-- ============================================================================
-- setup_desain_kartu.sql
-- Menambahkan kolom desain_kartu (JSONB) pada tabel id_card_settings untuk
-- menyimpan pengaturan warna utama per rombel, ukuran QR code, serta ukuran
-- font/Bold/Italic per elemen kartu pelajar secara sinkron antara Web-App &
-- Mobile-App. Aman dijalankan lebih dari 1 kali (idempotent).
-- ============================================================================

ALTER TABLE public.id_card_settings
  ADD COLUMN IF NOT EXISTS desain_kartu JSONB NOT NULL DEFAULT '{}'::jsonb;
