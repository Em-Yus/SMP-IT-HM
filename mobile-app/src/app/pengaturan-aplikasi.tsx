import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  Switch,
  ActivityIndicator,
  RefreshControl,
  Platform,
  ToastAndroid,
  DeviceEventEmitter,
} from 'react-native';
import {
  ArrowLeft,
  Bell,
  Cloud,
  RefreshCw,
  Info,
  HardDrive,
  ChevronRight,
  CheckCircle2,
  Clock,
} from 'lucide-react-native';
import { router, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { getCachedGuru, getSapaanPegawai } from '../utils/sapaanHelper';
import {
  formatSyncTimestamp,
  getAppPreferences,
  getScheduledReminderCount,
  setAutoSyncPreference,
  setReminderNotifPreference,
  syncAppDataNow,
} from '../services/appSettingsService';

export default function PengaturanAplikasi() {
  const insets = useSafeAreaInsets();
  const [isAutoSync, setIsAutoSync] = useState(true);
  const [isReminderNotif, setIsReminderNotif] = useState(true);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [scheduledReminderCount, setScheduledReminderCount] = useState<number>(0);

  const [loadingPrefs, setLoadingPrefs] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingReminder, setUpdatingReminder] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  const appVersion = Constants.expoConfig?.version || '1.46.65';
  const buildCode =
    Platform.OS === 'android'
      ? Constants.expoConfig?.android?.versionCode
      : Constants.expoConfig?.ios?.buildNumber;
  const otaChannel = Updates.channel || (Updates.isEnabled ? 'production' : 'development');

  const loadPreferences = useCallback(async () => {
    try {
      const [prefs, count] = await Promise.all([
        getAppPreferences(),
        getScheduledReminderCount(),
      ]);
      setIsAutoSync(prefs.autoSync);
      setIsReminderNotif(prefs.reminderNotif);
      setLastSyncAt(prefs.lastSyncAt);
      setScheduledReminderCount(count);
    } catch (err) {
      console.warn('Gagal memuat status pengaturan aplikasi:', err);
    } finally {
      setLoadingPrefs(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadPreferences();
    }, [loadPreferences])
  );

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('appPreferencesChanged', () => {
      loadPreferences();
    });
    return () => sub.remove();
  }, [loadPreferences]);

  const showToast = (msg: string) => {
    if (Platform.OS === 'android') {
      ToastAndroid.show(msg, ToastAndroid.SHORT);
    }
  };

  const handleToggleAutoSync = async (value: boolean) => {
    setIsAutoSync(value);
    try {
      await setAutoSyncPreference(value);
      showToast(value ? 'Sinkronisasi otomatis diaktifkan' : 'Sinkronisasi otomatis dinonaktifkan');
    } catch (err: any) {
      setIsAutoSync(!value);
      Alert.alert('Gagal Menyimpan', err?.message || 'Tidak dapat menyimpan preferensi sinkronisasi.');
    }
  };

  const handleToggleReminderNotif = async (value: boolean) => {
    if (updatingReminder) return;
    setIsReminderNotif(value);
    setUpdatingReminder(true);
    try {
      const res = await setReminderNotifPreference(value);
      const latestCount = await getScheduledReminderCount();
      setScheduledReminderCount(latestCount);

      if (value && !res.permissionGranted) {
        Alert.alert(
          'Izin Notifikasi Belum Aktif',
          'Preferensi pengingat telah disimpan, namun izin notifikasi perangkat belum diaktifkan. Silakan aktifkan notifikasi aplikasi melalui Pengaturan perangkat.'
        );
      } else if (value) {
        showToast(
          latestCount > 0
            ? `Pengingat KBM aktif (${latestCount} notifikasi terjadwal)`
            : 'Pengingat KBM diaktifkan'
        );
      } else {
        showToast('Notifikasi pengingat KBM dinonaktifkan');
      }
    } catch (err: any) {
      setIsReminderNotif(!value);
      Alert.alert('Gagal Menyimpan', err?.message || 'Tidak dapat memperbarui pengaturan notifikasi.');
    } finally {
      setUpdatingReminder(false);
    }
  };

  const handleSyncNow = async () => {
    if (syncingNow) return;
    setSyncingNow(true);
    try {
      const result = await syncAppDataNow();
      const latestCount = await getScheduledReminderCount();
      setScheduledReminderCount(latestCount);

      if (result.accountDeactivated) {
        const sapaan = getCachedGuru() ? getSapaanPegawai() : 'kamu';
        Alert.alert(
          'Akun Nonaktif',
          `Akun ${sapaan} sudah dinonaktifkan oleh administrator. Silakan hubungi operator sekolah.`,
          [{ text: 'OK', onPress: () => router.replace('/login') }]
        );
        return;
      }

      if (!result.ok) {
        Alert.alert('Sinkronisasi Gagal', result.error || 'Gagal menyinkronkan data dari server.');
        return;
      }

      setLastSyncAt(result.syncedAt);

      const summaryLines = [
        `• Data akun: ${result.accountSynced ? 'Berhasil disegarkan dari server' : 'Tidak ada sesi aktif'}`,
        `• Pengingat KBM: ${
          result.remindersEnabled
            ? `${result.scheduledReminders} pengingat terjadwal`
            : 'Nonaktif sesuai preferensi'
        }`,
        `• Push Token perangkat: ${
          result.pushTokenSynced ? 'Tersinkronisasi' : 'Dilewati (izin/perangkat belum siap)'
        }`,
        `• Halaman aplikasi: Diperbarui (globalRefresh)`,
      ];

      Alert.alert('Sinkronisasi Selesai', summaryLines.join('\n'));
    } catch (err: any) {
      Alert.alert('Sinkronisasi Gagal', err?.message || 'Terjadi kesalahan saat menyinkronkan data.');
    } finally {
      setSyncingNow(false);
    }
  };

  const handleCheckUpdate = async () => {
    if (checkingUpdate) return;
    setCheckingUpdate(true);
    const sapaan = getCachedGuru() ? getSapaanPegawai() : 'kamu';
    try {
      if (!Updates.isEnabled) {
        Alert.alert(
          'Mode Pengembangan',
          `Pemeriksaan pembaruan otomatis (OTA) hanya aktif pada build rilis/production. Versi terpasang saat ini: v${appVersion}.`
        );
        return;
      }

      const update = await Updates.checkForUpdateAsync();
      if (update.isAvailable) {
        await Updates.fetchUpdateAsync();
        Alert.alert(
          'Pembaruan Tersedia',
          'Pembaruan terbaru telah selesai diunduh. Mulai ulang aplikasi sekarang untuk menerapkannya?',
          [
            { text: 'Nanti', style: 'cancel' },
            {
              text: 'Mulai Ulang',
              onPress: () => Updates.reloadAsync().catch(() => {}),
            },
          ]
        );
      } else {
        Alert.alert('Sudah Terbaru', `Aplikasi ${sapaan} sudah menggunakan versi terbaru (v${appVersion}).`);
      }
    } catch (err: any) {
      Alert.alert(
        'Gagal Memeriksa Pembaruan',
        err?.message || 'Pastikan perangkat terhubung ke internet lalu coba kembali.'
      );
    } finally {
      setCheckingUpdate(false);
    }
  };

  const onPullRefresh = () => {
    setRefreshing(true);
    loadPreferences();
  };

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={['#1E257F', '#2a2c87', '#3b3e9e']}
        style={[styles.header, { paddingTop: Math.max(insets.top, 16) + 12 }]}
      >
        <TouchableOpacity style={styles.headerBack} onPress={() => router.back()}>
          <ArrowLeft color="#fff" size={24} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Pengaturan Aplikasi</Text>
          <Text style={styles.headerSubtitle}>Preferensi notifikasi, sinkronisasi & sistem</Text>
        </View>
      </LinearGradient>

      {loadingPrefs ? (
        <View style={styles.loadingBox}>
          <ActivityIndicator size="large" color="#1E257F" />
          <Text style={styles.loadingText}>Memuat pengaturan aplikasi...</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.content}
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 32 }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onPullRefresh}
              colors={['#1E257F']}
              tintColor="#1E257F"
            />
          }
        >
          {/* Notifikasi & Pengingat */}
          <Text style={styles.sectionTitle}>NOTIFIKASI & PENGINGAT</Text>
          <View style={styles.menuGroup}>
            <View style={styles.menuItem}>
              <View style={styles.menuItemLeft}>
                <View style={[styles.menuIconContainer, { backgroundColor: '#eef2ff' }]}>
                  <Bell size={20} color="#4f46e5" />
                </View>
                <View style={styles.menuTextWrap}>
                  <Text style={styles.menuItemText}>Notifikasi Pengingat KBM</Text>
                  <Text style={styles.menuSubtitle}>
                    {isReminderNotif
                      ? scheduledReminderCount > 0
                        ? `Aktif • ${scheduledReminderCount} pengingat jadwal terjadwal`
                        : 'Aktif • Pengingat masuk/keluar kelas & istirahat'
                      : 'Nonaktif • Pengingat jadwal KBM & istirahat dimatikan'}
                  </Text>
                </View>
              </View>
              {updatingReminder ? (
                <ActivityIndicator size="small" color="#4f46e5" />
              ) : (
                <Switch
                  value={isReminderNotif}
                  onValueChange={handleToggleReminderNotif}
                  trackColor={{ false: '#d1d5db', true: '#a5b4fc' }}
                  thumbColor={isReminderNotif ? '#4f46e5' : '#f3f4f6'}
                />
              )}
            </View>
          </View>

          {/* Sistem & Sinkronisasi */}
          <Text style={styles.sectionTitle}>SISTEM & SINKRONISASI</Text>
          <View style={styles.menuGroup}>
            <View style={styles.menuItem}>
              <View style={styles.menuItemLeft}>
                <View style={[styles.menuIconContainer, { backgroundColor: '#eff6ff' }]}>
                  <Cloud size={20} color="#2563eb" />
                </View>
                <View style={styles.menuTextWrap}>
                  <Text style={styles.menuItemText}>Sinkronisasi Otomatis</Text>
                  <Text style={styles.menuSubtitle}>
                    Segarkan akun, token notifikasi & data saat aplikasi dibuka
                  </Text>
                </View>
              </View>
              <Switch
                value={isAutoSync}
                onValueChange={handleToggleAutoSync}
                trackColor={{ false: '#d1d5db', true: '#93c5fd' }}
                thumbColor={isAutoSync ? '#2563eb' : '#f3f4f6'}
              />
            </View>

            <View style={styles.divider} />

            <TouchableOpacity
              style={[styles.menuItem, syncingNow && { opacity: 0.7 }]}
              onPress={handleSyncNow}
              disabled={syncingNow}
              activeOpacity={0.7}
            >
              <View style={styles.menuItemLeft}>
                <View style={[styles.menuIconContainer, { backgroundColor: '#f5f3ff' }]}>
                  <RefreshCw size={20} color="#7c3aed" />
                </View>
                <View style={styles.menuTextWrap}>
                  <Text style={styles.menuItemText}>
                    {syncingNow ? 'Menyinkronkan Data...' : 'Sinkronkan Data Sekarang'}
                  </Text>
                  <Text style={styles.menuSubtitle}>
                    Segarkan akun Supabase, pengingat KBM, push token & halaman
                  </Text>
                </View>
              </View>
              {syncingNow ? (
                <ActivityIndicator size="small" color="#7c3aed" />
              ) : (
                <ChevronRight size={20} color="#9ca3af" />
              )}
            </TouchableOpacity>

            <View style={styles.syncStatusBar}>
              {lastSyncAt ? (
                <CheckCircle2 size={14} color="#16a34a" />
              ) : (
                <Clock size={14} color="#64748b" />
              )}
              <Text style={styles.syncStatusText}>
                Sinkronisasi terakhir: {formatSyncTimestamp(lastSyncAt)}
              </Text>
            </View>
          </View>

          {/* Informasi Sistem */}
          <Text style={styles.sectionTitle}>INFORMASI SISTEM</Text>
          <View style={styles.menuGroup}>
            <View style={styles.menuItem}>
              <View style={styles.menuItemLeft}>
                <View style={[styles.menuIconContainer, { backgroundColor: '#f3f4f6' }]}>
                  <Info size={20} color="#4b5563" />
                </View>
                <View style={styles.menuTextWrap}>
                  <Text style={styles.menuItemText}>Versi Aplikasi</Text>
                  <Text style={styles.menuSubtitle}>
                    SIAKAD Mobile v{appVersion}
                    {buildCode ? ` (Build ${buildCode})` : ''} • Channel {otaChannel}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.divider} />

            <TouchableOpacity
              style={[styles.menuItem, checkingUpdate && { opacity: 0.7 }]}
              onPress={handleCheckUpdate}
              disabled={checkingUpdate}
              activeOpacity={0.7}
            >
              <View style={styles.menuItemLeft}>
                <View style={[styles.menuIconContainer, { backgroundColor: '#fef2f2' }]}>
                  <HardDrive size={20} color="#ef4444" />
                </View>
                <View style={styles.menuTextWrap}>
                  <Text style={styles.menuItemText}>
                    {checkingUpdate ? 'Memeriksa Pembaruan...' : 'Periksa Pembaruan'}
                  </Text>
                  <Text style={styles.menuSubtitle}>
                    Cek pembaruan aplikasi terbaru dari server Expo
                  </Text>
                </View>
              </View>
              {checkingUpdate ? (
                <ActivityIndicator size="small" color="#ef4444" />
              ) : (
                <ChevronRight size={20} color="#9ca3af" />
              )}
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  header: {
    paddingBottom: 18,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerBack: {
    padding: 8,
    marginRight: 8,
  },
  headerTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: 'bold',
  },
  headerSubtitle: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 12,
    marginTop: 2,
  },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: '#64748b',
  },
  content: {
    flex: 1,
    paddingTop: 18,
  },
  sectionTitle: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#64748b',
    marginLeft: 18,
    marginBottom: 8,
    letterSpacing: 0.6,
  },
  menuGroup: {
    backgroundColor: '#fff',
    borderRadius: 16,
    marginHorizontal: 14,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 10,
  },
  menuItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  menuTextWrap: {
    flex: 1,
  },
  menuIconContainer: {
    width: 38,
    height: 38,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  menuItemText: {
    fontSize: 14.5,
    color: '#1e293b',
    fontWeight: '700',
    marginBottom: 2,
  },
  menuSubtitle: {
    fontSize: 12,
    color: '#64748b',
    lineHeight: 16,
  },
  divider: {
    height: 1,
    backgroundColor: '#f1f5f9',
    marginLeft: 64,
  },
  syncStatusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f8fafc',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  syncStatusText: {
    fontSize: 11.5,
    color: '#475569',
    fontWeight: '600',
    flex: 1,
  },
});
