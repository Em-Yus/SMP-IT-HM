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
import { Clock, LogOut, ArrowRight, UserCheck, Briefcase } from 'lucide-react-native';

export default function MenungguVerifikasiGuruScreen() {
  const [calonGuru, setCalonGuru] = useState<any>(null);
  const [isVerified, setIsVerified] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadStatus = useCallback(async (silent = false) => {
    try {
      const raw = await AsyncStorage.getItem('calon_guru');
      if (!raw) {
        router.replace('/login');
        return;
      }

      if (silent) setRefreshing(true);
      else setLoading(true);

      const localObj = JSON.parse(raw);
      const { data: freshGuru } = await supabase
        .from('data_guru')
        .select('*')
        .eq('id', localObj.id)
        .maybeSingle();

      if (freshGuru) {
        setCalonGuru(freshGuru);
        await AsyncStorage.setItem('calon_guru', JSON.stringify(freshGuru));
        const verifiedNow =
          !freshGuru.tanggal_keluar &&
          String(freshGuru.status_pegawai || '').trim() !== 'Menunggu Verifikasi';
        setIsVerified(verifiedNow);
      } else {
        setCalonGuru(localObj);
      }
    } catch (err) {
      console.error('Error loading guru verification status:', err);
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
    if (!calonGuru) return;
    await AsyncStorage.setItem('user_guru', JSON.stringify(calonGuru));
    await AsyncStorage.removeItem('calon_guru');
    router.replace('/(guru-tabs)/dashboard');
  };

  const handleLogout = async () => {
    await AsyncStorage.removeItem('calon_guru');
    router.replace('/login');
  };

  if (loading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color="#1E257F" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Status Pendaftaran Guru</Text>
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
        {isVerified && (
          <View style={styles.acceptedBanner}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <UserCheck size={22} color="#ffffff" />
              <Text style={styles.acceptedTitle}>Akun Pegawai Sudah Diverifikasi!</Text>
            </View>
            <Text style={styles.acceptedDesc}>
              Alhamdulillah! Akun Anda kini aktif sebagai {calonGuru?.status_pegawai}.
            </Text>
            <TouchableOpacity style={styles.acceptedBtn} onPress={handleMasukDashboard}>
              <Text style={styles.acceptedBtnText}>Masuk Dashboard Guru</Text>
              <ArrowRight size={16} color="#047857" />
            </TouchableOpacity>
          </View>
        )}

        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={styles.iconBox}>
              <Clock size={20} color="#1E257F" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.overline}>STATUS REKRUTMEN PEGAWAI</Text>
              <Text style={styles.cardTitle}>Menunggu Verifikasi Pihak Sekolah</Text>
            </View>
          </View>

          <Text style={styles.descText}>
            Halo <Text style={{ fontWeight: '700', color: '#0f172a' }}>{calonGuru?.nama || 'Pendaftar'}</Text>,
            data pendaftaran Anda sudah tersimpan. Akun Anda akan aktif setelah diverifikasi oleh
            Admin / Kepala Sekolah. Tarik ke bawah untuk memperbarui status.
          </Text>

          <View style={styles.infoGrid}>
            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>NIK</Text>
              <Text style={styles.infoValue}>{calonGuru?.nik || '-'}</Text>
            </View>
            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>Pendidikan Terakhir</Text>
              <Text style={styles.infoValue}>{calonGuru?.pendidikan || '-'}</Text>
            </View>
            <View style={styles.infoItem}>
              <Text style={styles.infoLabel}>Status Saat Ini</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                <Briefcase size={14} color="#b45309" />
                <Text style={[styles.infoValue, { color: '#b45309', marginTop: 0 }]}>
                  {calonGuru?.status_pegawai || 'Menunggu Verifikasi'}
                </Text>
              </View>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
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
  headerTitle: { fontSize: 20, fontWeight: 'bold', color: '#ffffff' },
  headerSubtitle: { fontSize: 13, color: 'rgba(255,255,255,0.8)', marginTop: 2 },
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
  logoutText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  content: { padding: 16, gap: 16 },
  acceptedBanner: { backgroundColor: '#059669', borderRadius: 16, padding: 16 },
  acceptedTitle: { color: '#ffffff', fontSize: 16, fontWeight: 'bold' },
  acceptedDesc: { color: 'rgba(255,255,255,0.92)', fontSize: 13, lineHeight: 20, marginBottom: 14 },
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
  acceptedBtnText: { color: '#047857', fontSize: 13, fontWeight: '700' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  overline: { fontSize: 10, fontWeight: '700', letterSpacing: 0.6, color: '#64748b' },
  cardTitle: { fontSize: 16, fontWeight: 'bold', color: '#0f172a', marginTop: 2 },
  descText: { fontSize: 13, color: '#475569', lineHeight: 21, marginBottom: 14 },
  infoGrid: { gap: 10, borderTopWidth: 1, borderTopColor: '#f1f5f9', paddingTop: 12 },
  infoItem: { backgroundColor: '#f8fafc', borderRadius: 10, padding: 12 },
  infoLabel: { fontSize: 10, fontWeight: '700', color: '#64748b', textTransform: 'uppercase' },
  infoValue: { fontSize: 13, fontWeight: '700', color: '#0f172a', marginTop: 2 },
});
