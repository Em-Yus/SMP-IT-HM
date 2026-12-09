import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { DeviceEventEmitter } from 'react-native';
import { supabase } from '../../services/supabaseClient';
import {
  cancelExistingScheduleNotifications,
  requestNotificationPermissions,
  scheduleGuruReminders,
  scheduleSiswaReminders,
  syncUserPushToken,
} from './scheduleNotificationHelper';
import { setCachedGuru } from '../utils/sapaanHelper';

export const PREF_AUTO_SYNC_KEY = 'pref_auto_sync';
export const PREF_REMINDER_NOTIF_KEY = 'pref_push_notif';
export const PREF_LAST_SYNC_AT_KEY = 'pref_last_sync_at';

export interface AppPreferences {
  autoSync: boolean;
  reminderNotif: boolean;
  lastSyncAt: string | null;
}

export interface SyncAppDataResult {
  ok: boolean;
  role: 'guru' | 'siswa' | 'guest';
  accountSynced: boolean;
  accountDeactivated?: boolean;
  scheduledReminders: number;
  remindersEnabled: boolean;
  pushTokenSynced: boolean;
  syncedAt: string;
  error?: string;
}

export async function getAppPreferences(): Promise<AppPreferences> {
  try {
    const entries = await AsyncStorage.multiGet([
      PREF_AUTO_SYNC_KEY,
      PREF_REMINDER_NOTIF_KEY,
      PREF_LAST_SYNC_AT_KEY,
    ]);
    const map = new Map(entries);
    const autoSyncRaw = map.get(PREF_AUTO_SYNC_KEY);
    const reminderRaw = map.get(PREF_REMINDER_NOTIF_KEY);
    const lastSyncAt = map.get(PREF_LAST_SYNC_AT_KEY) || null;

    return {
      autoSync: autoSyncRaw === null || autoSyncRaw === undefined ? true : autoSyncRaw === 'true',
      reminderNotif: reminderRaw === null || reminderRaw === undefined ? true : reminderRaw === 'true',
      lastSyncAt,
    };
  } catch (err) {
    console.warn('Gagal membaca preferensi aplikasi:', err);
    return {
      autoSync: true,
      reminderNotif: true,
      lastSyncAt: null,
    };
  }
}

export async function setAutoSyncPreference(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(PREF_AUTO_SYNC_KEY, enabled ? 'true' : 'false');
  DeviceEventEmitter.emit('appPreferencesChanged', { autoSync: enabled });
}

export async function getScheduledReminderCount(): Promise<number> {
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    return scheduled.filter((item) => {
      const data = item?.content?.data as any;
      return data?.type === 'jadwal_reminder';
    }).length;
  } catch {
    return 0;
  }
}

async function resolveSiswaKelasId(kelasNama?: string | null): Promise<number | null> {
  const clean = String(kelasNama || '').trim();
  if (!clean) return null;
  const { data } = await supabase
    .from('data_kelas')
    .select('id')
    .ilike('nama_kelas', clean)
    .maybeSingle();
  return data?.id ? Number(data.id) : null;
}

export async function setReminderNotifPreference(enabled: boolean): Promise<{
  enabled: boolean;
  scheduledCount: number;
  permissionGranted: boolean;
}> {
  await AsyncStorage.setItem(PREF_REMINDER_NOTIF_KEY, enabled ? 'true' : 'false');

  if (!enabled) {
    await cancelExistingScheduleNotifications();
    DeviceEventEmitter.emit('appPreferencesChanged', { reminderNotif: false });
    return { enabled: false, scheduledCount: 0, permissionGranted: true };
  }

  const permissionGranted = await requestNotificationPermissions();
  let scheduledCount = 0;

  if (permissionGranted) {
    try {
      const localUserGuru = await AsyncStorage.getItem('user_guru');
      const localUserSiswa = await AsyncStorage.getItem('user_siswa');

      if (localUserGuru) {
        const guru = JSON.parse(localUserGuru);
        if (guru?.id) {
          scheduledCount = await scheduleGuruReminders(guru.id);
        }
      } else if (localUserSiswa) {
        const siswa = JSON.parse(localUserSiswa);
        const kelasId = await resolveSiswaKelasId(siswa?.kelas);
        if (kelasId) {
          scheduledCount = await scheduleSiswaReminders(kelasId);
        }
      }
    } catch (err) {
      console.warn('Gagal menjadwalkan pengingat KBM saat mengaktifkan preferensi:', err);
    }
  }

  DeviceEventEmitter.emit('appPreferencesChanged', { reminderNotif: true });
  return { enabled: true, scheduledCount, permissionGranted };
}

/**
 * Menjalankan sinkronisasi nyata untuk pengguna aktif (Guru atau Siswa):
 * 1. Menyegarkan data akun dari Supabase dan memperbarui cache AsyncStorage.
 * 2. Menjadwalkan ulang pengingat jadwal KBM & istirahat (atau membatalkan jika dimatikan).
 * 3. Menyinkronkan Expo Push Token perangkat ke tabel `user_push_tokens`.
 * 4. Memancarkan event `globalRefresh` untuk menyegarkan halaman-halaman aktif.
 */
export async function syncAppDataNow(): Promise<SyncAppDataResult> {
  const syncedAt = new Date().toISOString();
  try {
    const [prefs, localUserGuru, localUserSiswa] = await Promise.all([
      getAppPreferences(),
      AsyncStorage.getItem('user_guru'),
      AsyncStorage.getItem('user_siswa'),
    ]);

    let role: 'guru' | 'siswa' | 'guest' = 'guest';
    let accountSynced = false;
    let scheduledReminders = 0;
    let pushTokenSynced = false;

    if (localUserGuru) {
      role = 'guru';
      const parsedGuru = JSON.parse(localUserGuru);
      let activeGuru = parsedGuru;

      if (parsedGuru?.id) {
        const { data: gCheck, error: gErr } = await supabase
          .from('data_guru')
          .select('*')
          .eq('id', parsedGuru.id)
          .maybeSingle();

        if (gErr) throw gErr;

        if (gCheck?.tanggal_keluar) {
          await AsyncStorage.removeItem('user_guru');
          setCachedGuru(null);
          await cancelExistingScheduleNotifications();
          return {
            ok: false,
            role: 'guru',
            accountSynced: false,
            accountDeactivated: true,
            scheduledReminders: 0,
            remindersEnabled: prefs.reminderNotif,
            pushTokenSynced: false,
            syncedAt,
            error: 'Akun pegawai berstatus nonaktif.',
          };
        }

        if (gCheck) {
          activeGuru = { ...parsedGuru, ...gCheck };
          setCachedGuru(activeGuru);
          await AsyncStorage.setItem('user_guru', JSON.stringify(activeGuru));
          accountSynced = true;
        }

        const [remCount, token] = await Promise.all([
          prefs.reminderNotif
            ? scheduleGuruReminders(activeGuru.id)
            : cancelExistingScheduleNotifications().then(() => 0),
          syncUserPushToken(activeGuru.id, true),
        ]);
        scheduledReminders = remCount;
        pushTokenSynced = Boolean(token);
      }
    } else if (localUserSiswa) {
      role = 'siswa';
      const parsedSiswa = JSON.parse(localUserSiswa);
      let activeSiswa = parsedSiswa;

      if (parsedSiswa?.id) {
        const { data: sCheck, error: sErr } = await supabase
          .from('data_siswa')
          .select('*')
          .eq('id', parsedSiswa.id)
          .maybeSingle();

        if (sErr) throw sErr;

        if (sCheck) {
          activeSiswa = { ...parsedSiswa, ...sCheck };
          await AsyncStorage.setItem('user_siswa', JSON.stringify(activeSiswa));
          accountSynced = true;
        }

        const siswaKey = activeSiswa?.nipd || activeSiswa?.nisn || activeSiswa?.nis;
        const kelasId = prefs.reminderNotif ? await resolveSiswaKelasId(activeSiswa?.kelas) : null;

        const [remCount, token] = await Promise.all([
          prefs.reminderNotif && kelasId
            ? scheduleSiswaReminders(kelasId)
            : !prefs.reminderNotif
            ? cancelExistingScheduleNotifications().then(() => 0)
            : Promise.resolve(0),
          siswaKey ? syncUserPushToken(siswaKey, false) : Promise.resolve(null),
        ]);
        scheduledReminders = remCount;
        pushTokenSynced = Boolean(token);
      }
    }

    await AsyncStorage.setItem(PREF_LAST_SYNC_AT_KEY, syncedAt);
    DeviceEventEmitter.emit('globalRefresh');
    DeviceEventEmitter.emit('appPreferencesChanged', { lastSyncAt: syncedAt });

    return {
      ok: true,
      role,
      accountSynced,
      scheduledReminders,
      remindersEnabled: prefs.reminderNotif,
      pushTokenSynced,
      syncedAt,
    };
  } catch (err: any) {
    console.error('Gagal sinkronisasi data aplikasi:', err);
    return {
      ok: false,
      role: 'guest',
      accountSynced: false,
      scheduledReminders: 0,
      remindersEnabled: true,
      pushTokenSynced: false,
      syncedAt,
      error: err?.message || 'Terjadi kesalahan saat menyinkronkan data.',
    };
  }
}

export function formatSyncTimestamp(isoStr?: string | null): string {
  if (!isoStr) return 'Belum pernah disinkronkan';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return 'Belum pernah disinkronkan';
    const now = new Date();
    const isSameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (isSameDay) {
      return `Hari ini, pukul ${hh}:${mm} WIB`;
    }
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${hh}:${mm} WIB`;
  } catch {
    return 'Belum pernah disinkronkan';
  }
}
