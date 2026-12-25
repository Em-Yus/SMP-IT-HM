import { supabase } from '../services/supabaseClient';

export function detectWebPlatform() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { platform: 'web_lainnya', isPwa: false, userAgent: '' };
  }

  const ua = String(navigator.userAgent || '');
  const lower = ua.toLowerCase();
  const isStandalone = Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.matchMedia?.('(display-mode: window-controls-overlay)')?.matches ||
      window.navigator?.standalone === true
  );

  // Deteksi Chromebook (ChromeOS)
  if (lower.includes('cros')) {
    return { platform: 'pwa_chromebook', isPwa: isStandalone, userAgent: ua };
  }

  // Deteksi iPhone / iPad / iOS (termasuk iPadOS yang mengaku Macintosh dengan touch)
  const isIosTouchMac =
    lower.includes('macintosh') &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1;
  if (lower.includes('iphone') || lower.includes('ipad') || lower.includes('ipod') || isIosTouchMac) {
    return { platform: 'pwa_iphone', isPwa: isStandalone, userAgent: ua };
  }

  // Deteksi Windows
  if (lower.includes('windows')) {
    return { platform: 'pwa_windows', isPwa: isStandalone, userAgent: ua };
  }

  return { platform: 'web_lainnya', isPwa: isStandalone, userAgent: ua };
}

/**
 * Mencatat aktivitas platform pengguna secara senyap (throttled 10 menit per sesi).
 */
export async function trackWebPlatformUsage({
  userRole,
  userId,
  userName = '',
  userInfo = '',
}) {
  if (!userRole || !userId) return;
  try {
    const { platform, isPwa, userAgent } = detectWebPlatform();
    const cacheKey = `platform_tracked_${userRole}_${userId}_${platform}`;
    const lastTs = Number(sessionStorage.getItem(cacheKey) || 0);
    if (Date.now() - lastTs < 10 * 60 * 1000) return;

    const { error } = await supabase.from('app_platform_sessions').upsert(
      {
        user_role: String(userRole),
        user_id: String(userId),
        user_name: String(userName || ''),
        user_info: String(userInfo || ''),
        platform,
        is_pwa: isPwa,
        app_version: 'web-pwa',
        user_agent: userAgent.slice(0, 300),
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'user_role,user_id,platform' }
    );

    if (!error) {
      sessionStorage.setItem(cacheKey, String(Date.now()));
    }
  } catch {
    // Senyap: jangan mengganggu UX bila tabel belum dibuat atau offline
  }
}
