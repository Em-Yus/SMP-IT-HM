import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { supabase } from '../../services/supabaseClient';
import {
  Clock,
  Calendar,
  CheckCircle2,
  AlertCircle,
  FileCheck2,
  MapPin,
  LogOut,
  ArrowRight,
  UserCheck,
} from 'lucide-react-native';

const BERKAS_LIST = [
  { key: 'formulir', label: 'Formulir Pendaftaran' },
  { key: 'ijazah', label: 'Fotokopi Ijazah / SKL' },
  { key: 'kk', label: 'Fotokopi Kartu Keluarga (KK)' },
  { key: 'akta', label: 'Fotokopi Akta Kelahiran' },
  { key: 'ktp', label: 'Fotokopi KTP Orang Tua' },
  { key: 'rapor', label: 'Fotokopi Rapor Terakhir' },
  { key: 'foto', label: 'Pas Foto 3x4' },
  { key: 'pindah', label: 'Surat Pindah (Khusus Pindahan)' },
  { key: 'pip', label: 'Kartu KIP / PIP (Jika Ada)' },
];

function formatTanggalIndo(isoDate?: string) {
  if (!isoDate) return '';
  const d = new Date(`${String(isoDate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export default function MenungguVerifikasiSPMBScreen() {
  const [calonSiswa, setCalonSiswa] = useState<any>(null);
  const [acceptedSiswa, setAcceptedSiswa] = useState<any>(null);
  const [jadwal, setJadwal] = useState({
    tanggal_mulai: '',
    jam_pelayanan: '08.00 – 13.00 WIB',
    lokasi: 'Ruang Panitia SPMB / Tata Usaha Sekolah',
    catatan:
      'Harap membawa berkas fisik asli dan fotokopi untuk proses verifikasi dan penerbitan NIPD.',
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadStatus = useCallback(async (silent = false) => {
    try {
      const raw = await AsyncStorage.getItem('calon_siswa');
      if (!raw) {
        router.replace('/login');
        return;
      }

      if (silent) setRefreshing(true);
      else setLoading(true);

      const localObj = JSON.parse(raw);

      // 1. Cek apakah sudah diterima di data_siswa
      let siswaAktif: any = null;
      if (localObj?.nik) {
        const { data } = await supabase
          .from('data_siswa')
          .select('*')
          .eq('nik', localObj.nik)
          .maybeSingle();
        if (data) siswaAktif = data;
      }
      if (!siswaAktif && localObj?.nisn) {
        const { data } = await supabase
          .from('data_siswa')
          .select('*')
          .eq('nisn', localObj.nisn)
          .maybeSingle();
        if (data) siswaAktif = data;
      }
      setAcceptedSiswa(siswaAktif);

      // 2. Refresh data terbaru dari ppdb_pendaftar
      let latest = localObj;
      if (localObj?.id) {
        const { data } = await supabase
          .from('ppdb_pendaftar')
          .select('*')
          .eq('id', localObj.id)
          .maybeSingle();
        if (data) {
          latest = data;
          await AsyncStorage.setItem('calon_siswa', JSON.stringify(data));
        }
      }
      setCalonSiswa(latest);

      // 3. Ambil jadwal verifikasi dari pengaturan_spmb
      try {
        const { data: spmbCfg, error: spmbErr } = await supabase
          .from('pengaturan_spmb')
          .select('tanggal_mulai_verifikasi, jam_pelayanan, lokasi_verifikasi, catatan_verifikasi')
          .eq('id', 1)
          .maybeSingle();
        if (!spmbErr && spmbCfg) {
          setJadwal({
            tanggal_mulai: spmbCfg.tanggal_mulai_verifikasi || '',
            jam_pelayanan: spmbCfg.jam_pelayanan || '08.00 – 13.00 WIB',
            lokasi: spmbCfg.lokasi_verifikasi || 'Ruang Panitia SPMB / Tata Usaha Sekolah',
            catatan:
              spmbCfg.catatan_verifikasi ||
              'Harap membawa berkas fisik asli dan fotokopi untuk proses verifikasi dan penerbitan NIPD.',
          });
        }
      } catch {
        // fallback ke default jika tabel belum ada
      }
    } catch (err) {
      console.error('Error loading SPMB status:', err);
      Alert.alert('Gagal', 'Terjadi kesalahan saat memeriksa status verifikasi.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadStatus(false);
  }, [loadStatus]);

  const handleMasukDashboard = async () => {
    if (!acceptedSiswa) return;
    await AsyncStorage.setItem('user_siswa', JSON.stringify(acceptedSiswa));
    await AsyncStorage.removeItem('calon_siswa');
    router.replace('/(tabs)/dashboard');
  };

  const handleLogout = async () => {
    await AsyncStorage.removeItem('calon_siswa');
    router.replace('/login');
  };

  const isBerkasAda = (key: string) => {
    const directVal = calonSiswa?.[`ceklis_${key}`];
    if (typeof directVal === 'string') return directVal.toLowerCase() === 'ada';
    if (typeof directVal === 'boolean') return directVal;
    const nested = calonSiswa?.ceklis_berkas?.[key];
    return nested === true || String(nested || '').toLowerCase() === 'ada';
  };

  const statusBerkas = calonSiswa?.status_berkas || 'Belum Verifikasi';

  if (loading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#1E257F" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Status Verifikasi SPMB</Text>
          <Text style={styles.headerSubtitle}>SMP IT Hidayatul Mubtadi-ien</Text>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
          <LogOut size={16} color="#ffffff" />
          <Text style={styles.logoutText}>Keluar</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadStatus(true)}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Banner jika sudah diverifikasi & diterima */}
        {acceptedSiswa && (
          <View style={styles.acceptedBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <UserCheck size={22} color="#ffffff" />
              <Text style={styles.acceptedTitle}>Pendaftaran Sudah Diverifikasi!</Text>
            </View>
            <Text style={styles.acceptedDesc}>
              Alhamdulillah! NIPD Anda ({acceptedSiswa.nipd || '-'}) telah diterbitkan dan Anda
              ditempatkan di Kelas {acceptedSiswa.kelas || '-'}.
            </Text>
            <TouchableOpacity style={styles.acceptedBtn} onPress={handleMasukDashboard}>
              <Text style={styles.acceptedBtnText}>Masuk Dashboard Siswa</Text>
              <ArrowRight size={16} color="#047857" />
            </TouchableOpacity>
          </View>
        )}

        {/* Kartu Status Utama */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={styles.iconBox}>
              <Clock size={20} color="#1E257F" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.overline}>STATUS CALON PESERTA DIDIK</Text>
              <Text style={styles.cardTitle}>Menunggu Verifikasi Tim SPMB</Text>
            </View>
          </View>

          <View
            style={[
              styles.statusPill,
              statusBerkas === 'Lengkap'
                ? styles.pillSuccess
                : statusBerkas === 'Kurang'
                  ? styles.pillWarn
                  : styles.pillInfo,
            ]}
          >
            {statusBerkas === 'Lengkap' ? (
              <CheckCircle2 size={14} color="#047857" />
            ) : (
              <AlertCircle size={14} color={statusBerkas === 'Kurang' ? '#b45309' : '#1E257F'} />
            )}
            <Text
              style={[
                styles.statusPillText,
                {
                  color:
                    statusBerkas === 'Lengkap'
                      ? '#047857'
                      : statusBerkas === 'Kurang'
                        ? '#b45309'
                        : '#1E257F',
                },
              ]}
            >
              Status Berkas: {statusBerkas}
            </Text>
          </View>

          <Text style={styles.descText}>
            Halo <Text style={{ fontWeight: '700', color: '#0f172a' }}>{calonSiswa?.nama || 'Calon Siswa'}</Text>,
            data pendaftaran Anda sudah tersimpan. NIPD dan akses penuh portal siswa akan aktif
            otomatis setelah berkas fisik diverifikasi oleh Panitia SPMB.
          </Text>

          <View style={styles.infoGrid}>
            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>NIK / NISN</Text>
              <Text style={styles.infoValue}>
                {calonSiswa?.nik || '-'}
                {calonSiswa?.nisn ? ` / ${calonSiswa.nisn}` : ''}
              </Text>
            </View>
            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>Tahun Pelajaran</Text>
              <Text style={styles.infoValue}>{calonSiswa?.tahun_ajaran || '-'}</Text>
            </View>
          </View>
        </View>

        {/* Kartu Jadwal Mulai Verifikasi */}
        <View style={[styles.card, styles.scheduleCard]}>
          <View style={styles.cardHeaderRow}>
            <View style={[styles.iconBox, { backgroundColor: '#1E257F' }]}>
              <Calendar size={20} color="#ffffff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.overline, { color: '#1E257F' }]}>JADWAL PANITIA SPMB</Text>
              <Text style={styles.cardTitle}>Tanggal Mulai Verifikasi</Text>
            </View>
          </View>

          <View style={styles.scheduleHighlight}>
            <Text style={styles.scheduleLabel}>Panitia Mulai Memverifikasi Pada:</Text>
            <Text style={styles.scheduleDate}>
              {jadwal.tanggal_mulai
                ? formatTanggalIndo(jadwal.tanggal_mulai)
                : 'Akan diinformasikan oleh Panitia SPMB'}
            </Text>
            <View style={styles.scheduleMeta}>
              <Clock size={14} color="#1E257F" />
              <Text style={styles.scheduleMetaText}>Jam: {jadwal.jam_pelayanan}</Text>
            </View>
            <View style={styles.scheduleMeta}>
              <MapPin size={14} color="#1E257F" />
              <Text style={styles.scheduleMetaText}>Lokasi: {jadwal.lokasi}</Text>
            </View>
          </View>

          {!!jadwal.catatan && (
            <Text style={styles.catatanText}>
              <Text style={{ fontWeight: '700' }}>Catatan: </Text>
              {jadwal.catatan}
            </Text>
          )}
        </View>

        {/* Checklist Kelengkapan Berkas Fisik */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={styles.iconBox}>
              <FileCheck2 size={20} color="#1E257F" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>Kelengkapan Berkas Fisik</Text>
              <Text style={styles.subText}>Status pengecekan berkas oleh Panitia SPMB</Text>
            </View>
          </View>

          <View style={{ gap: 10, marginTop: 10 }}>
            {BERKAS_LIST.map((b) => {
              const ada = isBerkasAda(b.key);
              return (
                <View
                  key={b.key}
                  style={[
                    styles.berkasRow,
                    ada ? styles.berkasRowAda : styles.berkasRowBelum,
                  ]}
                >
                  <Text style={[styles.berkasLabel, ada && { color: '#065f46' }]}>{b.label}</Text>
                  <View style={[styles.berkasBadge, ada ? styles.badgeAda : styles.badgeBelum]}>
                    <Text style={[styles.berkasBadgeText, ada && { color: '#ffffff' }]}>
                      {ada ? 'ADA' : 'BELUM'}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        <View style={{ height: 26 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  header: {
    paddingTop: 48,
    paddingHorizontal: 16,
    paddingBottom: 20,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#ffffff',
  },
  headerSubtitle: {
    fontSize: 13,
    color: 'rgba(255,255,255,0.8)',
    marginTop: 2,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    minHeight: 42,
  },
  logoutText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  content: {
    padding: 16,
    gap: 16,
  },
  acceptedBanner: {
    backgroundColor: '#059669',
    borderRadius: 16,
    padding: 16,
  },
  acceptedTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  acceptedDesc: {
    color: 'rgba(255,255,255,0.92)',
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 14,
  },
  acceptedBtn: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  acceptedBtnText: {
    color: '#047857',
    fontSize: 13,
    fontWeight: '700',
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  scheduleCard: {
    borderColor: 'rgba(30,37,127,0.25)',
    borderWidth: 1.5,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overline: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: '#64748b',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#0f172a',
    marginTop: 2,
  },
  subText: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    marginBottom: 12,
  },
  pillSuccess: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  pillWarn: {
    backgroundColor: '#fffbeb',
    borderColor: '#fde68a',
  },
  pillInfo: {
    backgroundColor: '#eef2ff',
    borderColor: '#c7d2fe',
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  descText: {
    fontSize: 13,
    color: '#475569',
    lineHeight: 21,
    marginBottom: 14,
  },
  infoGrid: {
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 12,
  },
  infoItem: {
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 12,
  },
  infoLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
    marginTop: 2,
  },
  scheduleHighlight: {
    backgroundColor: '#eef2ff',
    borderRadius: 10,
    padding: 14,
    gap: 6,
  },
  scheduleLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  scheduleDate: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#1E257F',
    marginBottom: 4,
  },
  scheduleMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scheduleMetaText: {
    fontSize: 13,
    color: '#334155',
    flex: 1,
  },
  catatanText: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 19,
    marginTop: 12,
  },
  berkasRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 10,
  },
  berkasRowAda: {
    backgroundColor: '#ecfdf5',
    borderColor: '#a7f3d0',
  },
  berkasRowBelum: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
  },
  berkasLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#334155',
    flex: 1,
  },
  berkasBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  badgeAda: {
    backgroundColor: '#059669',
  },
  badgeBelum: {
    backgroundColor: '#e2e8f0',
  },
  berkasBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
  },
});
