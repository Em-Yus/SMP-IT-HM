import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { supabase } from '../../services/supabaseClient';

const trackedMemoryMap: Record<string, number> = {};

/**
 * Mencatat aktivitas platform pengguna Mobile-App secara senyap (throttled 10 menit).
 */
export async function trackMobilePlatformUsage({
  userRole,
  userId,
  userName = '',
  userInfo = '',
}: {
  userRole: 'guru' | 'siswa';
  userId: string | number;
  userName?: string;
  userInfo?: string;
}) {
  if (!userRole || !userId) return;
  try {
    const platform = Platform.OS === 'ios' ? 'pwa_iphone' : 'android_app';
    const key = `${userRole}_${userId}_${platform}`;
    const lastTs = trackedMemoryMap[key] || 0;
    if (Date.now() - lastTs < 10 * 60 * 1000) return;

    const appVersion =
      Constants.expoConfig?.version ||
      (Constants as any).manifest2?.extra?.expoClient?.version ||
      'mobile';

    const { error } = await supabase.from('app_platform_sessions').upsert(
      {
        user_role: String(userRole),
        user_id: String(userId),
        user_name: String(userName || ''),
        user_info: String(userInfo || ''),
        platform,
        is_pwa: false,
        app_version: String(appVersion),
        user_agent: `ReactNative/${Platform.OS} ${String(Platform.Version || '')}`.trim(),
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'user_role,user_id,platform' }
    );

    if (!error) {
      trackedMemoryMap[key] = Date.now();
    }
  } catch {
    // Senyap bila tabel belum dibuat atau jaringan sedang tidak stabil
  }
}
