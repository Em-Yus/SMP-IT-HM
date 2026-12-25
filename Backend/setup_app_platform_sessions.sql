-- ============================================================================
-- SETUP TABEL: app_platform_sessions
-- Melacak platform aplikasi yang digunakan setiap pengguna (Guru & Siswa):
--   - android_app    : Aplikasi Android (Expo / APK)
--   - pwa_windows    : PWA / Web Windows
--   - pwa_chromebook : PWA / Web Chromebook (ChromeOS)
--   - pwa_iphone     : PWA / Web iPhone / iPad (iOS)
--   - web_lainnya    : Browser / OS lainnya
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.app_platform_sessions (
  id BIGSERIAL PRIMARY KEY,
  user_role TEXT NOT NULL, -- 'guru' | 'siswa'
  user_id TEXT NOT NULL,
  user_name TEXT DEFAULT '',
  user_info TEXT DEFAULT '', -- jabatan guru atau kelas siswa
  platform TEXT NOT NULL,    -- 'android_app' | 'pwa_windows' | 'pwa_chromebook' | 'pwa_iphone' | 'web_lainnya'
  is_pwa BOOLEAN DEFAULT FALSE,
  app_version TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  last_seen_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT app_platform_sessions_unique UNIQUE (user_role, user_id, platform)
);

CREATE INDEX IF NOT EXISTS idx_app_platform_sessions_platform
  ON public.app_platform_sessions (platform);

CREATE INDEX IF NOT EXISTS idx_app_platform_sessions_last_seen
  ON public.app_platform_sessions (last_seen_at DESC);

ALTER TABLE public.app_platform_sessions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'app_platform_sessions'
      AND policyname = 'app_platform_sessions_all_access'
  ) THEN
    CREATE POLICY app_platform_sessions_all_access
      ON public.app_platform_sessions
      FOR ALL
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;
