import '../utils/installGlobalArabicTypography';
import { useEffect, useRef, useState } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { useFonts } from 'expo-font';
import { supabase } from '../../services/supabaseClient';
import { View, ActivityIndicator, DeviceEventEmitter, Alert, Platform, AppState } from 'react-native';
import * as Updates from 'expo-updates';
import * as SplashScreen from 'expo-splash-screen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { 
  initNotificationChannel, 
  configureForegroundNotificationHandler, 
  scheduleGuruReminders, 
  scheduleSiswaReminders,
  cancelExistingScheduleNotifications,
  syncUserPushToken,
  PENGUMUMAN_CHANNEL_ID 
} from '../services/scheduleNotificationHelper';
import {
  getAppPreferences,
  PREF_LAST_SYNC_AT_KEY,
  syncAppDataNow,
} from '../services/appSettingsService';
import { isPengumumanVisibleForSiswa } from '../utils/pengumumanHelper';
import { setCachedGuru } from '../utils/sapaanHelper';
import { resolveFreshSiswaSession } from '../utils/resolveFreshSiswaSession';

// Cegah splash screen hilang otomatis sebelum aplikasi siap
SplashScreen.preventAutoHideAsync().catch(() => {});

// Konfigurasi notifikasi foreground
configureForegroundNotificationHandler();

type AppSession = {
  hasSession: boolean;
  isGuru: boolean;
};

export default function RootLayout() {
  const [amiriLoaded, amiriError] = useFonts({
    'Amiri-Regular': require('../../assets/fonts/Amiri-Regular.ttf'),
    'Amiri-Bold': require('../../assets/fonts/Amiri-Bold.ttf'),
  });
  const [session, setSession] = useState<AppSession | undefined>(undefined);
  const [isInitialized, setIsInitialized] = useState(false);
  const segments = useSegments();
  const router = useRouter();
  const appStateRef = useRef(AppState.currentState);
  const lastAutoResumeSyncRef = useRef<number>(Date.now());

  useEffect(() => {
    let isMounted = true;
    
    // Fallback darurat jika Supabase nyangkut (timeout 3.5 detik)
    const fallbackTimeout = setTimeout(() => {
      if (isMounted) {
        setIsInitialized(true);
        SplashScreen.hideAsync().catch(() => {});
      }
    }, 3500);

    // Mengecek sesi login awal
    const checkSession = async () => {
      try {
        const [localUserSiswa, localUserGuru, prefs] = await Promise.all([
          AsyncStorage.getItem('user_siswa'),
          AsyncStorage.getItem('user_guru'),
          getAppPreferences(),
        ]);
        const { data: { session: authSession } } = await supabase.auth.getSession();
        
        clearTimeout(fallbackTimeout);
        
        if (!isMounted) return;

        let validGuru = !!localUserGuru;
        let freshGuruData: any = null;
        if (localUserGuru) {
          try {
            const u = JSON.parse(localUserGuru);
            freshGuruData = u;
            setCachedGuru(u);
            if (u?.id) {
              const { data: gCheck } = await supabase.from('data_guru').select('*').eq('id', u.id).maybeSingle();
              if (gCheck && gCheck.tanggal_keluar) {
                await AsyncStorage.removeItem('user_guru');
                setCachedGuru(null);
                validGuru = false;
                freshGuruData = null;
              } else if (gCheck && prefs.autoSync) {
                const mergedGuru = { ...u, ...gCheck };
                freshGuruData = mergedGuru;
                setCachedGuru(mergedGuru);
                await AsyncStorage.setItem('user_guru', JSON.stringify(mergedGuru));
              }
            }
          } catch (e) {}
        } else {
          setCachedGuru(null);
        }

        let freshSiswaData: any = null;
        if (!validGuru && localUserSiswa) {
          try {
            const s = JSON.parse(localUserSiswa);
            freshSiswaData = s;
            if (s?.id || s?.nisn || s?.nipd) {
              const res = await resolveFreshSiswaSession(s, {
                selectColumns: prefs.autoSync ? '*' : 'id, nama, nipd, nisn, kelas, status_keaktifan',
                persist: true,
              });
              if (res?.dbSiswa) {
                freshSiswaData = res.siswa;
              }
            }
          } catch (e) {}
        }

        if (localUserSiswa || validGuru || authSession) {
          setSession({ hasSession: true, isGuru: validGuru });
          
          // Kelola pengingat KBM & Istirahat serta sinkronisasi push token sesuai preferensi tersimpan
          if (validGuru && freshGuruData?.id) {
            try {
              if (prefs.reminderNotif) {
                scheduleGuruReminders(freshGuruData.id);
              } else {
                cancelExistingScheduleNotifications();
              }
              if (prefs.autoSync) {
                syncUserPushToken(freshGuruData.id, true);
                AsyncStorage.setItem(PREF_LAST_SYNC_AT_KEY, new Date().toISOString()).catch(() => {});
              }
            } catch (e) {}
          } else if (freshSiswaData) {
            try {
              const siswaKey = freshSiswaData?.nipd || freshSiswaData?.nisn || freshSiswaData?.nis;
              if (prefs.autoSync && siswaKey) {
                syncUserPushToken(siswaKey, false);
                AsyncStorage.setItem(PREF_LAST_SYNC_AT_KEY, new Date().toISOString()).catch(() => {});
              }
              if (prefs.reminderNotif && freshSiswaData?.kelas) {
                supabase.from('data_kelas').select('id').ilike('nama_kelas', String(freshSiswaData.kelas).trim()).maybeSingle().then(({ data }) => {
                  if (data?.id) scheduleSiswaReminders(data.id);
                });
              } else if (!prefs.reminderNotif) {
                cancelExistingScheduleNotifications();
              }
            } catch (e) {}
          }
        } else {
          setSession({ hasSession: false, isGuru: false });
        }
        
        setIsInitialized(true);
        SplashScreen.hideAsync().catch(() => {});
      } catch (err) {
        clearTimeout(fallbackTimeout);
        console.error('Gagal mengambil sesi:', err);
        if (isMounted) {
          setIsInitialized(true);
          SplashScreen.hideAsync().catch(() => {});
        }
      }
    };

    initNotificationChannel();
    const recentlyReceivedTitles = new Map<string, number>();

    // Catat notifikasi push yang sudah diterima agar realtime fallback tidak menduplikasi banner
    const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
      const title = String(notification?.request?.content?.title || '').trim();
      if (title) {
        recentlyReceivedTitles.set(title, Date.now());
      }
    });

    const notifSub = Notifications.addNotificationResponseReceivedListener(response => {
      const route = response.notification.request.content.data?.route;
      if (route) {
        try {
          router.push(route as any);
        } catch (e) {}
      }
    });
    
    checkSession();

    // Mendengarkan perubahan status auth Supabase
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, authSession) => {
      if (!isMounted) return;
      if (authSession) {
        setSession({ hasSession: true, isGuru: false });
      }
    });

    // Realtime listener untuk tabel cms_pengumuman (Munculkan notif langsung & refresh data saat app terbuka)
    const pengumumanChannel = supabase
      .channel('public:cms_pengumuman')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'cms_pengumuman' },
        async (payload) => {
          const newRow: any = payload.new;
          if (!newRow || newRow.status !== 'Aktif') return;

          // Emit global refresh agar daftar pengumuman langsung ter-update di layar
          DeviceEventEmitter.emit('globalRefresh');

          // Cek kesesuaian target audiens pengguna saat ini
          const localUserSiswa = await AsyncStorage.getItem('user_siswa');
          const localUserGuru = await AsyncStorage.getItem('user_guru');
          const isGuru = !!localUserGuru;
          const isSiswa = !!localUserSiswa && !isGuru;

          let matchTarget = false;
          if (newRow.target === 'Semua' || newRow.target === 'Publik') {
            matchTarget = true;
          } else if (newRow.target === 'Guru') {
            matchTarget = isGuru;
          } else if (isSiswa && localUserSiswa) {
            try {
              const parsedSiswa = JSON.parse(localUserSiswa);
              matchTarget = isPengumumanVisibleForSiswa(newRow.target, parsedSiswa);
            } catch (e) {
              matchTarget = newRow.target === 'Siswa';
            }
          }

          if (matchTarget) {
            const notifTitle = '📢 ' + newRow.judul;
            // Tunggu singkat (1.5 detik) agar jika Push FCM sudah lebih dulu tiba, tidak muncul 2 banner ganda
            setTimeout(async () => {
              const lastShown = recentlyReceivedTitles.get(notifTitle) || 0;
              if (Date.now() - lastShown < 10000) return;

              try {
                await initNotificationChannel();
                recentlyReceivedTitles.set(notifTitle, Date.now());
                await Notifications.scheduleNotificationAsync({
                  content: {
                    title: notifTitle,
                    body: newRow.isi && newRow.isi.length > 120 ? newRow.isi.substring(0, 120) + '...' : newRow.isi,
                    sound: 'default',
                    priority: Notifications.AndroidNotificationPriority.MAX,
                    data: {
                      route: isGuru ? '/pengumuman' : '/(tabs)/pengumuman',
                      type: 'pengumuman',
                      pengumumanId: newRow.id,
                    },
                  },
                  trigger:
                    Platform.OS === 'android'
                      ? ({
                          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
                          seconds: 1,
                          repeats: false,
                          channelId: PENGUMUMAN_CHANNEL_ID,
                        } as any)
                      : null,
                });
              } catch (err) {
                console.warn('Gagal memicu notifikasi realtime foreground:', err);
              }
            }, 1500);
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'cms_pengumuman' },
        () => {
          DeviceEventEmitter.emit('globalRefresh');
        }
      )
      .subscribe();

    // Sinkronisasi otomatis saat aplikasi kembali aktif dari background (jika preferensi autoSync aktif, minimal jeda 5 menit)
    const appStateSub = AppState.addEventListener('change', async (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;
      if ((prevState === 'background' || prevState === 'inactive') && nextState === 'active') {
        const elapsedMs = Date.now() - lastAutoResumeSyncRef.current;
        if (elapsedMs < 5 * 60 * 1000) return;
        try {
          const prefs = await getAppPreferences();
          if (prefs.autoSync) {
            lastAutoResumeSyncRef.current = Date.now();
            await syncAppDataNow();
          }
        } catch (_e) {}
      }
    });

    return () => {
      isMounted = false;
      clearTimeout(fallbackTimeout);
      subscription.unsubscribe();
      receivedSub.remove();
      notifSub.remove();
      appStateSub.remove();
      supabase.removeChannel(pengumumanChannel);
    };
  }, []);

  useEffect(() => {
    if (!isInitialized) return;

    // Cek update OTA secara otomatis di background setelah aplikasi siap
    const checkBackgroundUpdate = async () => {
      try {
        if (!Updates.isEnabled) return;
        const update = await Updates.checkForUpdateAsync();
        if (update.isAvailable) {
          await Updates.fetchUpdateAsync();
          Alert.alert(
            'Pembaruan Aplikasi',
            'Versi pembaruan baru telah selesai diunduh. Mulai ulang aplikasi sekarang untuk menerapkan fitur terbaru?',
            [
              { text: 'Nanti', style: 'cancel' },
              { text: 'Mulai Ulang', onPress: () => Updates.reloadAsync().catch(() => {}) }
            ]
          );
        }
      } catch (e) {
        // Diamkan jika offline atau gagal koneksi ke server Expo
      }
    };

    const timer = setTimeout(checkBackgroundUpdate, 2500);

    const performRouting = async () => {
      try {
        const currentSegment: string = (segments[0] as string) || 'index';
        const publicRoutes: string[] = ['login', 'index', 'pendaftaran', 'pendaftaran-guru'];
        const isPublicRoute = publicRoutes.includes(currentSegment);
        
        const localUserSiswa = await AsyncStorage.getItem('user_siswa');
        const localUserGuru = await AsyncStorage.getItem('user_guru');
        const localCalonSiswa = await AsyncStorage.getItem('calon_siswa');
        const localCalonGuru = await AsyncStorage.getItem('calon_guru');
        
        const hasSiswaSession = !!localUserSiswa;
        const hasGuruSession = !!localUserGuru;
        const hasCalonSession = !!localCalonSiswa;
        const hasCalonGuruSession = !!localCalonGuru;
        const isWaitingRoute =
          currentSegment === 'menunggu-verifikasi-spmb' ||
          currentSegment === 'menunggu-verifikasi-guru';

        if (hasGuruSession) {
          if (isPublicRoute || isWaitingRoute) {
            router.replace('/(guru-tabs)/dashboard');
          }
        } else if (hasSiswaSession) {
          if (isPublicRoute || isWaitingRoute) {
            router.replace('/(tabs)/dashboard');
          }
        } else if (hasCalonGuruSession) {
          if (currentSegment !== 'menunggu-verifikasi-guru') {
            router.replace('/menunggu-verifikasi-guru' as any);
          }
        } else if (hasCalonSession) {
          if (currentSegment !== 'menunggu-verifikasi-spmb') {
            router.replace('/menunggu-verifikasi-spmb');
          }
        } else {
          if (currentSegment === 'index' || !isPublicRoute) {
            router.replace('/login');
          }
        }
      } catch (e) {
        console.warn('Routing check error:', e);
      }
    };
    
    performRouting();

    return () => clearTimeout(timer);
  }, [session, isInitialized, segments]);

  if (!isInitialized || (!amiriLoaded && !amiriError)) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#ffffff' }}>
        <ActivityIndicator size="large" color="#2a2c87" />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#ffffff' }}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#ffffff' } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="login" />
        <Stack.Screen name="menunggu-verifikasi-spmb" />
        <Stack.Screen name="menunggu-verifikasi-guru" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="(guru-tabs)" />
        <Stack.Screen name="verval-daposis" />
      </Stack>
    </View>
  );
}
