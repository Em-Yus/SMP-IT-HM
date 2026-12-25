import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Platform,
  Linking,
  DeviceEventEmitter,
  ToastAndroid,
  RefreshControl,
  Alert,
  StatusBar,
  Animated,
} from 'react-native';
import { supabase } from '../../../services/supabaseClient';
import {
  CalendarDays,
  Wallet,
  Award,
  Clock,
  ChevronRight,
  Megaphone,
  Bell,
  Laptop,
  ClipboardList,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
} from 'lucide-react-native';
import { router } from 'expo-router';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getOperationalDayName } from '../../utils/dateUtils';
import { scheduleSiswaReminders } from '../../services/scheduleNotificationHelper';
import { isPengumumanVisibleForSiswa } from '../../utils/pengumumanHelper';
import { resolveStudentBiayaMutu } from '../../utils/biayaMutuHelper';
import { fetchPublishedKisiKisiForSiswa, PublishedKisiKisiEntry } from '../../utils/cbtKisiKisiHelper';
import { checkSiswaCbtExamEligibility } from '../../utils/cbtKeuanganHelper';
import { fetchStudentMergedNilai, groupStudentNilaiByMapel } from '../../utils/nilaiHelper';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { trackMobilePlatformUsage } from '../../utils/platformTracker';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function DashboardSiswaSkeleton() {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={{ gap: 14 }}>
      {/* Skeleton Kartu Identitas */}
      <View style={styles.card}>
        <Animated.View style={[styles.skelLine, { width: '58%', height: 20, opacity: pulse }]} />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Animated.View style={[styles.skelPill, { width: 92, opacity: pulse }]} />
          <Animated.View style={[styles.skelPill, { width: 120, opacity: pulse }]} />
        </View>
      </View>

      {/* Skeleton Metrik */}
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Animated.View style={[styles.skelCard, { flex: 1, height: 108, opacity: pulse }]} />
        <Animated.View style={[styles.skelCard, { flex: 1, height: 108, opacity: pulse }]} />
      </View>
      <Animated.View style={[styles.skelCard, { height: 96, opacity: pulse }]} />

      {/* Skeleton Jadwal */}
      <View style={styles.card}>
        <Animated.View style={[styles.skelLine, { width: '52%', height: 16, opacity: pulse }]} />
        <Animated.View style={[styles.skelBlock, { height: 54, opacity: pulse }]} />
        <Animated.View style={[styles.skelBlock, { height: 54, opacity: pulse }]} />
        <Animated.View style={[styles.skelBlock, { height: 54, opacity: pulse }]} />
      </View>
    </View>
  );
}

export default function DashboardScreen() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh();
  const insets = useSafeAreaInsets();
  const [userData, setUserData] = useState<any>(null);
  const [isNotificationDenied, setIsNotificationDenied] = useState(false);
  const [hasUnreadNotif, setHasUnreadNotif] = useState(false);
  const [activeCbtExam, setActiveCbtExam] = useState<any>(null);
  const [publishedKisiList, setPublishedKisiList] = useState<PublishedKisiKisiEntry[]>([]);
  const [pengumumanList, setPengumumanList] = useState<any[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [metrics, setMetrics] = useState<any>({
    kehadiran: 0,
    tagihan: 0,
    jadwal: [],
    rataRata: 0,
  });

  const checkUnreadNotif = useCallback(async (knownUser?: any) => {
    try {
      const AsyncStorage = require('@react-native-async-storage/async-storage').default;
      const lastRead = await AsyncStorage.getItem('pengumuman_last_read');
      let currentSiswa: any = knownUser || null;
      if (!currentSiswa) {
        const localUserStr = await AsyncStorage.getItem('user_siswa');
        if (localUserStr) {
          try {
            currentSiswa = JSON.parse(localUserStr);
          } catch {}
        }
      }

      const { data } = await supabase
        .from('cms_pengumuman')
        .select('*')
        .eq('status', 'Aktif')
        .order('created_at', { ascending: false });

      if (data && data.length > 0) {
        const myPengumuman = data.filter((item: any) =>
          isPengumumanVisibleForSiswa(item.target, currentSiswa)
        );
        setPengumumanList(myPengumuman.slice(0, 3));
        if (myPengumuman.length > 0) {
          const latestCreatedAt = myPengumuman[0].created_at;
          setHasUnreadNotif(!lastRead || latestCreatedAt > lastRead);
          return;
        }
      } else {
        setPengumumanList([]);
      }
      setHasUnreadNotif(false);
    } catch {
      setHasUnreadNotif(false);
    }
  }, []);

  const registerForPushNotificationsAsync = async () => {
    let token;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#FF231F7C',
      });
    }

    if (Device.isDevice) {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }
      if (finalStatus !== 'granted') {
        setIsNotificationDenied(true);
        return null;
      } else {
        setIsNotificationDenied(false);
      }
      const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
      if (!projectId) {
        console.warn('Project ID not found in app.json');
      }
      token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    }
    return token;
  };

  const registerPushToken = async (userNipd: string) => {
    try {
      const token = await registerForPushNotificationsAsync();
      if (token && userNipd) {
        const { data: existing } = await supabase
          .from('user_push_tokens')
          .select('id')
          .eq('nipd', userNipd)
          .maybeSingle();
        if (existing) {
          await supabase.from('user_push_tokens').update({ expo_push_token: token }).eq('id', existing.id);
        } else {
          await supabase.from('user_push_tokens').insert({ nipd: userNipd, expo_push_token: token });
        }
      }
    } catch (err) {
      console.error('Error registering push token:', err);
    }
  };

  const scheduleDailyReminder = async () => {
    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      const existing = scheduled.find((n) => n.content.title === 'siapkan buku pelajaran besok!');

      if (!existing) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'siapkan buku pelajaran besok!',
            body: 'Jangan lupa periksa jadwal pelajaran untuk hari esok.',
            sound: true,
            data: { route: '/(tabs)/jadwal?besok=true' },
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DAILY,
            hour: 20,
            minute: 0,
          } as any,
        });
      }
    } catch (e) {
      console.log('Error scheduling daily reminder:', e);
    }
  };

  const fetchDashboardData = useCallback(async (user: any) => {
    setErrorMsg('');
    try {
      // 1. Presensi
      const targetNipd = user.nipd || user.nisn || user.nis;
      let kehadiranRate = 0;

      if (targetNipd) {
        let presensiQuery = supabase.from('presensi_siswa').select('status');
        if (user.nipd && user.nisn && user.nipd !== user.nisn) {
          presensiQuery = presensiQuery.or(`nipd.eq.${user.nipd},nipd.eq.${user.nisn}`);
        } else {
          presensiQuery = presensiQuery.eq('nipd', targetNipd);
        }

        const { data: presensi } = await presensiQuery;

        if (presensi && presensi.length > 0) {
          const hadir = presensi.filter((p) => {
            const s = (p.status || '').toLowerCase();
            return s.includes('hadir') || s.includes('terlambat') || s.includes('dispensasi') || s === 'h' || s === 't';
          }).length;
          kehadiranRate = Math.round((hadir / presensi.length) * 100);
        }
      }

      // 2. Tagihan Aktif
      let totalTagihan = 0;
      try {
        const semester = 'Tahunan';
        const now = new Date();
        const currentYear = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
        const defaultTahun = `${currentYear}/${currentYear + 1}`;
        const tahunPelajaran = user.tahun_ajaran || defaultTahun;

        let tingkatSiswa = 7;
        if (user.kelas) {
          const { data: kelasData } = await supabase
            .from('data_kelas')
            .select('tingkat')
            .ilike('nama_kelas', user.kelas)
            .maybeSingle();
          if (kelasData?.tingkat) {
            tingkatSiswa = kelasData.tingkat;
          } else {
            const match = String(user.kelas).match(/\d+/);
            if (match) {
              tingkatSiswa = parseInt(match[0], 10);
            }
          }
        }

        const { data: configList } = await supabase
          .from('biaya_pengembangan_mutu')
          .select('data_anggaran, tipe_siswa, tahun_pelajaran, semester')
          .eq('tahun_pelajaran', tahunPelajaran)
          .eq('semester', semester);
        const { totalHarus1Tahun: totalBiaya } = resolveStudentBiayaMutu({
          siswa: user,
          allConfigs: configList || [],
          defaultTahun,
          tingkat: tingkatSiswa,
          forcedTahun: tahunPelajaran,
        });

        const { data: pemasukanData } = await supabase
          .from('tb_pemasukan_siswa')
          .select('nominal')
          .eq('siswa_id', user.id)
          .eq('tahun_pelajaran', tahunPelajaran)
          .eq('semester', semester);
        const totalPemasukan = (pemasukanData || []).reduce((sum, item) => sum + (Number(item.nominal) || 0), 0);

        const { data: saldoData } = await supabase
          .from('tb_saldo_siswa')
          .select('saldo_sebelumnya, subsidi_pip')
          .eq('siswa_id', user.id)
          .eq('tahun_pelajaran', tahunPelajaran)
          .eq('semester', semester)
          .maybeSingle();
        const saldoSblm = Number(saldoData?.saldo_sebelumnya) || 0;
        const subsidi = Number(saldoData?.subsidi_pip) || 0;

        totalTagihan = totalBiaya - (totalPemasukan + saldoSblm + subsidi);
        if (totalTagihan < 0) totalTagihan = 0;
      } catch (e) {
        console.error('Error calculating tagihan:', e);
      }

      // 3. Jadwal Hari Ini (pergantian hari pukul 18.00 WIB)
      const today = getOperationalDayName();

      let jadwalHariIni: any[] = [];
      if (user.kelas) {
        const { data: dataKelasRes } = await supabase
          .from('data_kelas')
          .select('id')
          .ilike('nama_kelas', user.kelas)
          .maybeSingle();

        if (dataKelasRes) {
          scheduleSiswaReminders(dataKelasRes.id);
          const { data: jadwal } = await supabase
            .from('jadwal_pelajaran')
            .select('jam_ke, waktu, is_istirahat, data_mapel(nama_mapel), data_guru(nama), master_jam(urutan, waktu_mulai, waktu_selesai)')
            .eq('hari', today)
            .or(`kelas_id.eq.${dataKelasRes.id},is_istirahat.eq.true`);

          if (jadwal) {
            const j = jadwal as any[];
            j.sort((a, b) => (a.master_jam?.urutan || 999) - (b.master_jam?.urutan || 999));
            const top5 = j.slice(0, 5);
            jadwalHariIni = top5.map((item: any) => ({
              jam_ke: item.jam_ke,
              waktu: item.master_jam?.waktu_mulai
                ? `${item.master_jam.waktu_mulai.substring(0, 5)} - ${item.master_jam.waktu_selesai?.substring(0, 5)}`
                : item.waktu,
              mapel: item.is_istirahat ? 'ISTIRAHAT' : (item.data_mapel?.nama_mapel || '-'),
              guru: item.is_istirahat ? '-' : (item.data_guru?.nama || '-'),
              is_istirahat: item.is_istirahat,
            }));
          }
        }
      }

      // 4. Rata-rata Nilai (gabungan nilai_siswa + hasil Ujian CBT selesai)
      let avgNilai: any = 0;
      try {
        const { rows: mergedNilaiRows } = await fetchStudentMergedNilai(supabase, {
          siswa: user,
          filterTahun: 'Semua',
          filterSemester: 'Semua',
        });
        const { rataRataKeseluruhan, countMapelWithScores } = groupStudentNilaiByMapel(mergedNilaiRows);
        avgNilai = countMapelWithScores > 0 ? rataRataKeseluruhan : 0;
      } catch (errNilai) {
        console.error('Error calculating rata-rata nilai mobile:', errNilai);
      }

      setMetrics({
        kehadiran: kehadiranRate,
        tagihan: totalTagihan,
        jadwal: jadwalHariIni,
        rataRata: avgNilai,
      });

      // 5. Cek Ujian CBT Aktif Hari Ini & Terdaftar (Hanya jika siswa berstatus Aktif)
      try {
        const isAktif = (user.status_keaktifan || '').trim().toLowerCase() === 'aktif';
        if (!isAktif) {
          setActiveCbtExam(null);
          return;
        }

        let kelasId = user.kelas_id;
        let tingkatSiswa: string | null = null;
        if (user.kelas) {
          const { data: kData } = await supabase
            .from('data_kelas')
            .select('id, tingkat')
            .ilike('nama_kelas', user.kelas)
            .maybeSingle();
          if (kData) {
            kelasId = kData.id;
            if (kData.tingkat) tingkatSiswa = String(kData.tingkat);
          }
        }

        if (!tingkatSiswa && user.kelas) {
          const upper = user.kelas.toUpperCase().trim();
          if (upper.includes('VII') && !upper.includes('VIII')) tingkatSiswa = '7';
          else if (upper.includes('VIII')) tingkatSiswa = '8';
          else if (upper.includes('IX')) tingkatSiswa = '9';
          else {
            const m = upper.match(/\b([789])\b/);
            if (m) tingkatSiswa = m[1];
          }
        }

        fetchPublishedKisiKisiForSiswa(supabase, { tingkatSiswa, kelasId })
          .then((list) => setPublishedKisiList(list || []))
          .catch(() => setPublishedKisiList([]));

        let allocatedJadwalIds: number[] = [];
        if (user.id) {
          const { data: pRuangData } = await supabase
            .from('cbt_peserta_ruang')
            .select('jadwal_id')
            .eq('siswa_id', user.id);
          if (pRuangData && pRuangData.length > 0) {
            allocatedJadwalIds = pRuangData.map((p: any) => Number(p.jadwal_id)).filter(Boolean);
          }
        }

        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const todayStr = `${year}-${month}-${day}`;
        const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

        let cbtQuery = supabase
          .from('cbt_jadwal_ujian')
          .select(`
            id, nama_ujian, jenis_ujian, tanggal_ujian, jam_mulai, jam_selesai, durasi_menit, status,
            mapel_id, bank_soal_id,
            data_mapel(nama_mapel),
            cbt_bank_soal(id, tingkat_kelas)
          `);

        if (allocatedJadwalIds.length > 0) {
          cbtQuery = cbtQuery.or(`id.in.(${allocatedJadwalIds.join(',')}),tanggal_ujian.eq.${todayStr}`);
        } else {
          cbtQuery = cbtQuery.eq('tanggal_ujian', todayStr);
          if (kelasId) {
            cbtQuery = cbtQuery.or(`kelas_id.eq.${kelasId},kelas_id.is.null`);
          } else {
            cbtQuery = cbtQuery.is('kelas_id', null);
          }
        }

        const { data: jadwals } = await cbtQuery;

        if (jadwals && jadwals.length > 0) {
          const active = jadwals.find((j: any) => {
            const isAllocated = allocatedJadwalIds.includes(Number(j.id));
            if (j.status === 'selesai' || j.status === 'dibatalkan') return false;

            const isToday = j.tanggal_ujian === todayStr;
            const mulai = j.jam_mulai?.slice(0, 5) || '00:00';
            const selesai = j.jam_selesai?.slice(0, 5) || '23:59';
            const inTime = isToday && (currentTime >= mulai && currentTime <= selesai);

            if (!inTime) return false;

            if (allocatedJadwalIds.length > 0) return isAllocated;

            const bTingkat = j.cbt_bank_soal?.tingkat_kelas;
            if (!bTingkat || bTingkat === 'Semua' || bTingkat === tingkatSiswa) return true;

            return false;
          });
          setActiveCbtExam(active || null);
        } else {
          setActiveCbtExam(null);
        }
      } catch (cbtErr) {
        console.error('Error checking active CBT exam:', cbtErr);
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Gagal memuat ringkasan data siswa. Tarik ke bawah atau coba lagi.');
    } finally {
      setIsInitialLoading(false);
    }
  }, []);

  const fetchSessionAndData = useCallback(async () => {
    try {
      const AsyncStorage = require('@react-native-async-storage/async-storage').default;
      const localUserStr = await AsyncStorage.getItem('user_siswa');
      const { data: { session } } = await supabase.auth.getSession();

      let siswaData = null;

      if (session) {
        const { data } = await supabase
          .from('data_siswa')
          .select('*')
          .eq('email', session.user.email)
          .maybeSingle();
        siswaData = data;
      } else if (localUserStr) {
        const parsedLocal = JSON.parse(localUserStr);
        if (parsedLocal?.nipd) {
          const { data } = await supabase
            .from('data_siswa')
            .select('*')
            .eq('nipd', parsedLocal.nipd)
            .maybeSingle();
          siswaData = data || parsedLocal;
          if (data) {
            await AsyncStorage.setItem('user_siswa', JSON.stringify(data));
          }
        } else {
          siswaData = parsedLocal;
        }
      }

      if (siswaData) {
        setUserData(siswaData);
        if (siswaData.id) {
          trackMobilePlatformUsage({
            userRole: 'siswa',
            userId: siswaData.id,
            userName: siswaData.nama || '',
            userInfo: siswaData.kelas || '',
          });
        }
        await Promise.all([
          fetchDashboardData(siswaData),
          checkUnreadNotif(siswaData),
        ]);
        registerPushToken(siswaData.nipd);
        scheduleDailyReminder();
      } else {
        setIsInitialLoading(false);
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Gagal memuat profil siswa. Periksa koneksi internet lalu coba lagi.');
      setIsInitialLoading(false);
    }
  }, [fetchDashboardData, checkUnreadNotif]);

  useEffect(() => {
    fetchSessionAndData();

    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT);
      }
      fetchSessionAndData();
    });

    return () => listener.remove();
  }, [fetchSessionAndData]);

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Selamat Pagi';
    if (hour < 15) return 'Selamat Siang';
    if (hour < 18) return 'Selamat Sore';
    return 'Selamat Malam';
  };

  const formatRupiah = (number: any) => {
    return `Rp ${(Number(number) || 0).toLocaleString('id-ID')}`;
  };

  const formatDate = (dateInput: any) => {
    try {
      const date = new Date(dateInput);
      return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return '-';
    }
  };

  const todayDayName = getOperationalDayName();
  const todaySubtitle = `${getGreeting()} · ${todayDayName}, ${formatDate(new Date())}`;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* FIXED SOLID HEADER (Standar SKILL.md 4B: Solid #1E257F, Tepi Bawah Lurus, Dinamis Safe Area) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerRow}>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Dashboard Siswa
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {todaySubtitle}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.bellButton}
            onPress={() => router.push('/(tabs)/pengumuman' as any)}
            activeOpacity={0.8}
            hitSlop={8}
            accessibilityLabel="Buka pengumuman sekolah"
          >
            <Bell size={20} color="#FFFFFF" />
            {hasUnreadNotif && <View style={styles.bellBadgeDot} />}
          </TouchableOpacity>
        </View>
      </View>

      {/* BODY SCROLLABLE */}
      <ScrollView
        style={styles.mainScrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 84 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
      >
        {/* Warning Banner Izin Notifikasi */}
        {isNotificationDenied && (
          <View style={styles.warningBanner}>
            <View style={styles.warningHeaderRow}>
              <Megaphone size={18} color="#FFFFFF" />
              <Text style={styles.warningTitle}>Izin Notifikasi Belum Aktif</Text>
            </View>
            <Text style={styles.warningText}>
              Aktifkan notifikasi agar kamu tidak melewatkan pengumuman penting, jadwal pelajaran, dan informasi ujian.
            </Text>
            <TouchableOpacity
              style={styles.warningBtn}
              onPress={() => Linking.openSettings()}
              activeOpacity={0.85}
            >
              <Text style={styles.warningBtnText}>Buka Pengaturan Notifikasi</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Error State */}
        {errorMsg ? (
          <View style={styles.errorCard}>
            <View style={styles.errorTextRow}>
              <AlertCircle size={18} color="#B91C1C" />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={fetchSessionAndData}
              activeOpacity={0.8}
            >
              <RotateCcw size={13} color="#FFFFFF" />
              <Text style={styles.retryBtnText}>Coba Lagi</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {isInitialLoading ? (
          <DashboardSiswaSkeleton />
        ) : (
          <>
            {/* KARTU IDENTITAS SISWA */}
            <View style={styles.identityCard}>
              <Text style={styles.identityCaption}>Portal Siswa SIAKAD</Text>
              <Text style={styles.identityName} numberOfLines={2}>
                {userData?.nama || 'Siswa'}
              </Text>
              <View style={styles.badgeRow}>
                <View style={styles.kelasBadge}>
                  <Text style={styles.kelasBadgeText}>
                    {userData?.kelas ? `Kelas ${userData.kelas}` : 'Siswa Aktif'}
                  </Text>
                </View>
                {(userData?.nisn || userData?.nipd) ? (
                  <View style={styles.nisnBadge}>
                    <Text style={styles.nisnBadgeText}>
                      NISN: {userData?.nisn || userData?.nipd}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {/* BANNER UJIAN CBT AKTIF */}
            {activeCbtExam && (
              <TouchableOpacity
                style={styles.activeExamBanner}
                onPress={async () => {
                  if (userData?.id) {
                    const elig = await checkSiswaCbtExamEligibility(userData.id, {
                      jadwalId: activeCbtExam.id,
                      namaUjian: activeCbtExam.nama_ujian,
                      jenisUjian: activeCbtExam.jenis_ujian,
                      tanggalUjian: activeCbtExam.tanggal_ujian,
                    });
                    if (!elig.isEligible) {
                      Alert.alert(
                        elig.reason === 'CHECK_ERROR' ? 'Gagal Memverifikasi Akses' : 'Akses Ujian Ditolak',
                        elig.reason === 'CHECK_ERROR'
                          ? elig.errorMessage || 'Tidak dapat memverifikasi status administrasi keuangan. Periksa koneksi internet kamu dan coba lagi.'
                          : `Administrasi keuangan kamu belum lunas (Sisa tunggakan: Rp ${(elig.sisaTunggakan || 0).toLocaleString('id-ID')}).\n\nHanya siswa yang sudah lunas atau memiliki izin resmi Kepala Sekolah yang dapat mengikuti ujian CBT.`
                      );
                      return;
                    }
                  }
                  router.push({ pathname: '/cbt-ujian' as any, params: { jadwalId: activeCbtExam.id } });
                }}
                activeOpacity={0.85}
              >
                <View style={styles.activeExamTopRow}>
                  <View style={styles.activeExamLiveRow}>
                    <View style={styles.liveDot} />
                    <Text style={styles.activeExamBadgeText}>Ujian CBT Sedang Berlangsung</Text>
                  </View>
                  <ChevronRight size={18} color="#991B1B" />
                </View>
                <Text style={styles.activeExamTitle}>
                  {activeCbtExam.data_mapel?.nama_mapel || activeCbtExam.nama_ujian}
                </Text>
                <Text style={styles.activeExamSub}>
                  Pukul {activeCbtExam.jam_mulai?.slice(0, 5)} - {activeCbtExam.jam_selesai?.slice(0, 5)} WIB · Ketuk untuk Masuk Ruang Ujian
                </Text>
              </TouchableOpacity>
            )}

            {/* METRIK UTAMA (2 Kolom Kehadiran & Nilai + 1 Kartu Penuh Tagihan Aktif — Kontras AA/AAA) */}
            <View style={styles.metricPairRow}>
              <TouchableOpacity
                style={styles.metricHalfCard}
                onPress={() => router.push('/(tabs)/presensi' as any)}
                activeOpacity={0.8}
              >
                <View style={styles.metricTopRow}>
                  <View style={[styles.metricIconBox, { backgroundColor: '#ECEEFF' }]}>
                    <CalendarDays size={18} color="#1E257F" />
                  </View>
                  <ChevronRight size={16} color="#475569" />
                </View>
                <Text style={styles.metricLabel}>Kehadiran Kamu</Text>
                <Text style={[styles.metricValue, { color: '#1E257F' }]}>{metrics.kehadiran}%</Text>
                <Text style={styles.metricSub} numberOfLines={1}>Masa akademik</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.metricHalfCard}
                onPress={() => router.push('/(tabs)/nilai' as any)}
                activeOpacity={0.8}
              >
                <View style={styles.metricTopRow}>
                  <View style={[styles.metricIconBox, { backgroundColor: '#F2FBEB' }]}>
                    <Award size={18} color="#166534" />
                  </View>
                  <ChevronRight size={16} color="#475569" />
                </View>
                <Text style={styles.metricLabel}>Rata-rata Nilai</Text>
                <Text style={[styles.metricValue, { color: '#1A1818' }]}>{metrics.rataRata}</Text>
                <Text style={styles.metricSub} numberOfLines={1}>Semua mapel</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.metricFullCard}
              onPress={() => router.push('/(tabs)/tagihan' as any)}
              activeOpacity={0.8}
            >
              <View
                style={[
                  styles.metricFullIconBox,
                  { backgroundColor: metrics.tagihan > 0 ? '#FFFBEB' : '#ECFDF5' },
                ]}
              >
                {metrics.tagihan > 0 ? (
                  <Wallet size={22} color="#92400E" />
                ) : (
                  <CheckCircle2 size={22} color="#047857" />
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.metricLabel}>Tagihan Aktif</Text>
                <Text
                  style={[
                    styles.metricFullValue,
                    { color: metrics.tagihan > 0 ? '#92400E' : '#047857' },
                  ]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatRupiah(metrics.tagihan)}
                </Text>
                <Text style={styles.metricSub} numberOfLines={1}>
                  {metrics.tagihan > 0
                    ? 'Ketuk untuk lihat rincian & pembayaran'
                    : 'Administrasi keuangan sudah lunas'}
                </Text>
              </View>
              <ChevronRight size={18} color="#475569" />
            </TouchableOpacity>

            {/* PINTASAN JADWAL UJIAN CBT */}
            <TouchableOpacity
              style={styles.actionCard}
              onPress={() => router.push('/cbt-jadwal-siswa' as any)}
              activeOpacity={0.8}
            >
              <View style={[styles.actionIconBox, { backgroundColor: '#ECEEFF' }]}>
                <Laptop size={20} color="#1E257F" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.actionCardTitle}>Ujian Berbasis Komputer (CBT)</Text>
                <Text style={styles.actionCardSub} numberOfLines={1}>
                  Jadwal ujian, alokasi ruang, dan nomor meja
                </Text>
              </View>
              <ChevronRight size={18} color="#1E257F" />
            </TouchableOpacity>

            {/* KARTU PINTASAN KISI-KISI UJIAN (Hanya muncul bila ada kisi-kisi terbit) */}
            {publishedKisiList.length > 0 && (
              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => router.push('/kisi-kisi-ujian' as any)}
                style={styles.kisiCard}
              >
                <View style={styles.kisiIconBox}>
                  <ClipboardList size={20} color="#84D43F" />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={styles.kisiTitleRow}>
                    <Text style={styles.kisiTitle}>Kisi-Kisi Ujian Tersedia</Text>
                    <View style={styles.kisiCountPill}>
                      <Text style={styles.kisiCountText}>{publishedKisiList.length} Mapel</Text>
                    </View>
                  </View>
                  <Text style={styles.kisiSub} numberOfLines={1}>
                    {publishedKisiList.slice(0, 3).map((k) => k.namaMapel).join(', ')}
                    {publishedKisiList.length > 3 ? ` +${publishedKisiList.length - 3} lainnya` : ''}
                  </Text>
                </View>
                <ChevronRight size={18} color="#1E257F" />
              </TouchableOpacity>
            )}

            {/* JADWAL KELAS HARI INI */}
            <View style={styles.card}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionTitleLeft}>
                  <Clock size={17} color="#1E257F" />
                  <Text style={styles.sectionTitle}>Jadwal Hari {todayDayName}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => router.push('/(tabs)/jadwal' as any)}
                  style={styles.sectionLinkBtn}
                  activeOpacity={0.75}
                  hitSlop={8}
                >
                  <Text style={styles.linkText}>Lihat Semua</Text>
                  <ChevronRight size={14} color="#1E257F" />
                </TouchableOpacity>
              </View>

              {metrics.jadwal.length === 0 ? (
                <View style={styles.emptyBox}>
                  <CalendarDays size={24} color="#94A3B8" />
                  <Text style={styles.emptyTitle}>Tidak ada jadwal hari ini</Text>
                  <Text style={styles.emptyText}>
                    Buka menu jadwal untuk melihat pelajaran sepanjang pekan.
                  </Text>
                </View>
              ) : (
                <View>
                  {metrics.jadwal.map((j: any, idx: number) => (
                    <View
                      key={idx}
                      style={[
                        styles.jadwalItem,
                        idx > 0 && styles.jadwalItemDivider,
                        j.is_istirahat && styles.jadwalIstirahat,
                      ]}
                    >
                      <View
                        style={[
                          styles.jadwalTimeBox,
                          j.is_istirahat ? styles.timeBoxIstirahat : styles.timeBoxNormal,
                        ]}
                      >
                        <Text
                          style={[
                            styles.jadwalTime,
                            j.is_istirahat ? styles.timeIstirahat : styles.timeNormal,
                          ]}
                        >
                          {j.waktu}
                        </Text>
                      </View>
                      <View style={styles.jadwalInfo}>
                        <Text
                          style={[styles.jadwalMapel, j.is_istirahat && styles.mapelIstirahat]}
                          numberOfLines={1}
                        >
                          {j.mapel}
                        </Text>
                        {!j.is_istirahat && (
                          <Text style={styles.jadwalGuru} numberOfLines={1}>
                            {j.guru}
                          </Text>
                        )}
                      </View>
                      <View
                        style={[
                          styles.jadwalBadge,
                          j.is_istirahat && { backgroundColor: '#FEF3C7' },
                        ]}
                      >
                        <Text
                          style={[
                            styles.jadwalBadgeText,
                            j.is_istirahat && { color: '#92400E' },
                          ]}
                        >
                          Ke-{j.jam_ke}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* PENGUMUMAN SEKOLAH TERBARU (Sinkron dengan Web-App) */}
            <View style={styles.card}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionTitleLeft}>
                  <Megaphone size={17} color="#1E257F" />
                  <Text style={styles.sectionTitle}>Pengumuman Sekolah</Text>
                </View>
                <TouchableOpacity
                  onPress={() => router.push('/(tabs)/pengumuman' as any)}
                  style={styles.sectionLinkBtn}
                  activeOpacity={0.75}
                  hitSlop={8}
                >
                  <Text style={styles.linkText}>Lihat Semua</Text>
                  <ChevronRight size={14} color="#1E257F" />
                </TouchableOpacity>
              </View>

              {pengumumanList.length === 0 ? (
                <View style={styles.emptyBox}>
                  <Megaphone size={24} color="#94A3B8" />
                  <Text style={styles.emptyTitle}>Belum ada pengumuman</Text>
                  <Text style={styles.emptyText}>
                    Informasi resmi dari sekolah akan tampil di sini.
                  </Text>
                </View>
              ) : (
                <View>
                  {pengumumanList.map((item: any, idx: number) => (
                    <View
                      key={item.id}
                      style={[
                        styles.pengumumanRow,
                        idx > 0 && styles.jadwalItemDivider,
                      ]}
                    >
                      <View style={styles.pengumumanTopRow}>
                        <Text style={styles.pengumumanTitle} numberOfLines={2}>
                          {item.judul}
                        </Text>
                        <View style={styles.pengumumanDateBadge}>
                          <Text style={styles.pengumumanDate}>{formatDate(item.created_at)}</Text>
                        </View>
                      </View>
                      <Text style={styles.pengumumanText} numberOfLines={2}>
                        {item.isi}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  header: {
    backgroundColor: '#1E257F',
    paddingBottom: 14,
    paddingHorizontal: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: '#E0E7FF',
    fontSize: 12,
    marginTop: 2,
  },
  bellButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadgeDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#84D43F',
  },

  mainScrollView: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },

  identityCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    gap: 8,
  },
  identityCaption: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  identityName: {
    fontSize: 19,
    fontWeight: '700',
    color: '#1E257F',
    marginTop: -2,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  kelasBadge: {
    backgroundColor: '#84D43F',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 99,
  },
  kelasBadgeText: {
    color: '#1E257F',
    fontSize: 12,
    fontWeight: '700',
  },
  nisnBadge: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 99,
  },
  nisnBadgeText: {
    color: '#1E257F',
    fontSize: 12,
    fontWeight: '600',
  },

  metricPairRow: {
    flexDirection: 'row',
    gap: 12,
  },
  metricHalfCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  metricTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  metricIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  metricValue: {
    fontSize: 24,
    fontWeight: '800',
    marginTop: 2,
  },
  metricSub: {
    fontSize: 11,
    color: '#475569',
    marginTop: 3,
  },

  metricFullCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  metricFullIconBox: {
    width: 46,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricFullValue: {
    fontSize: 21,
    fontWeight: '800',
    marginTop: 2,
  },

  actionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    elevation: 1,
  },
  actionIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1A1818',
  },
  actionCardSub: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
  },

  kisiCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#C7D2FE',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    elevation: 1,
  },
  kisiIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#1E257F',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kisiTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  kisiTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E257F',
  },
  kisiCountPill: {
    backgroundColor: '#84D43F',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  kisiCountText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#1E257F',
  },
  kisiSub: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2,
  },

  activeExamBanner: {
    backgroundColor: '#FEF2F2',
    borderRadius: 16,
    padding: 15,
    borderWidth: 1.5,
    borderColor: '#FCA5A5',
  },
  activeExamTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  activeExamLiveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#B91C1C',
  },
  activeExamBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B91C1C',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  activeExamTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#991B1B',
  },
  activeExamSub: {
    fontSize: 12,
    color: '#991B1B',
    marginTop: 3,
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 15,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingBottom: 10,
  },
  sectionTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1A1818',
  },
  sectionLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 32,
  },
  linkText: {
    fontSize: 12,
    color: '#1E257F',
    fontWeight: '700',
  },

  emptyBox: {
    backgroundColor: '#F8F9FA',
    paddingVertical: 20,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    gap: 4,
  },
  emptyTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
    marginTop: 2,
  },
  emptyText: {
    color: '#475569',
    fontSize: 12,
    textAlign: 'center',
  },

  warningBanner: {
    backgroundColor: '#DC2626',
    borderRadius: 16,
    padding: 15,
    gap: 8,
  },
  warningHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  warningTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  warningText: {
    color: '#FFFFFF',
    fontSize: 12,
    lineHeight: 18,
  },
  warningBtn: {
    backgroundColor: '#FFFFFF',
    marginTop: 2,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  warningBtnText: {
    color: '#B91C1C',
    fontWeight: '700',
    fontSize: 13,
  },

  errorCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  errorTextRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: '#991B1B',
    lineHeight: 18,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#B91C1C',
    paddingHorizontal: 14,
    minHeight: 38,
    borderRadius: 10,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },

  jadwalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    gap: 10,
  },
  jadwalItemDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  jadwalIstirahat: {
    backgroundColor: '#FFFBEB',
    borderRadius: 10,
    paddingHorizontal: 8,
    marginVertical: 2,
  },
  jadwalTimeBox: {
    width: 82,
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  timeBoxNormal: { backgroundColor: '#ECEEFF' },
  timeBoxIstirahat: { backgroundColor: '#FEF3C7' },
  jadwalTime: { fontSize: 11, fontWeight: '700' },
  timeNormal: { color: '#1E257F' },
  timeIstirahat: { color: '#92400E' },
  jadwalInfo: { flex: 1, minWidth: 0 },
  jadwalMapel: { fontSize: 13, fontWeight: '700', color: '#1A1818' },
  mapelIstirahat: { color: '#92400E' },
  jadwalGuru: { fontSize: 12, color: '#475569', marginTop: 2 },
  jadwalBadge: {
    backgroundColor: '#F1F3F5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  jadwalBadgeText: { fontSize: 10, fontWeight: '700', color: '#334155' },

  pengumumanRow: {
    paddingVertical: 10,
  },
  pengumumanTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  pengumumanTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: '#1E257F',
    lineHeight: 18,
  },
  pengumumanDateBadge: {
    backgroundColor: '#F2FBEB',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  pengumumanDate: { fontSize: 10, fontWeight: '700', color: '#166534' },
  pengumumanText: { fontSize: 12, color: '#475569', marginTop: 4, lineHeight: 18 },

  skelLine: {
    backgroundColor: '#E2E8F0',
    borderRadius: 8,
  },
  skelPill: {
    height: 24,
    backgroundColor: '#E2E8F0',
    borderRadius: 99,
  },
  skelBlock: {
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
  },
  skelCard: {
    backgroundColor: '#E2E8F0',
    borderRadius: 16,
  },
});
