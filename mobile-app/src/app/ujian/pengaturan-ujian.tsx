import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, Save } from 'lucide-react-native';
import { supabase } from '../../../services/supabaseClient';
import { resolveExamTimeFlags } from '../../utils/cbtExamTimeHelper';

export default function PengaturanUjianScreen() {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [settings, setSettings] = useState({
    id: null as any,
    waktu_mulai_fleksibel: false,
    waktu_selesai_fleksibel: false,
    hentikan_timer: false,
    tampilkan_kamera: true,
    durasi_blokir_menit: 5,
    tampilkan_hasil: false,
    tampilkan_ranking: false,
    tampilkan_kesalahan: false,
    blokir_menengok: true,
    blokir_tekan_tombol: true,
    blokir_keluar_browser: true,
    tampilkan_tombol_selesai_menit: 15,
    gunakan_keyboard_aman: false,
  });

  const loadSettings = async (isSoft = false) => {
    if (isSoft) setRefreshing(true);
    else setLoading(true);
    try {
      const { data } = await supabase
        .from('cbt_pengaturan_ujian')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data) {
        const tf = resolveExamTimeFlags(data);
        setSettings({
          id: data.id,
          waktu_mulai_fleksibel: tf.waktuMulaiFleksibel,
          waktu_selesai_fleksibel: tf.waktuSelesaiFleksibel,
          hentikan_timer: Boolean(data.hentikan_timer),
          tampilkan_kamera: data.tampilkan_kamera !== false,
          durasi_blokir_menit: data.durasi_blokir_menit ?? 5,
          tampilkan_hasil: Boolean(data.tampilkan_hasil),
          tampilkan_ranking: Boolean(data.tampilkan_ranking),
          tampilkan_kesalahan: Boolean(data.tampilkan_kesalahan),
          blokir_menengok: data.blokir_menengok !== false,
          blokir_tekan_tombol: data.blokir_tekan_tombol !== false,
          blokir_keluar_browser: data.blokir_keluar_browser !== false,
          tampilkan_tombol_selesai_menit: data.tampilkan_tombol_selesai_menit ?? 15,
          gunakan_keyboard_aman: Boolean(data.gunakan_keyboard_aman),
        });
      }
    } catch (err: any) {
      Alert.alert('Gagal Memuat', err?.message || 'Tidak dapat memuat pengaturan ujian.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadSettings(false);
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload = {
        waktu_mulai_fleksibel: Boolean(settings.waktu_mulai_fleksibel),
        waktu_selesai_fleksibel: Boolean(settings.waktu_selesai_fleksibel),
        hentikan_timer: Boolean(settings.hentikan_timer),
        tampilkan_kamera: Boolean(settings.tampilkan_kamera),
        durasi_blokir_menit: Math.max(0, Number(settings.durasi_blokir_menit) || 0),
        tampilkan_hasil: Boolean(settings.tampilkan_hasil),
        tampilkan_ranking: Boolean(settings.tampilkan_ranking),
        tampilkan_kesalahan: Boolean(settings.tampilkan_kesalahan),
        blokir_menengok: Boolean(settings.blokir_menengok),
        blokir_tekan_tombol: Boolean(settings.blokir_tekan_tombol),
        blokir_keluar_browser: Boolean(settings.blokir_keluar_browser),
        tampilkan_tombol_selesai_menit: Math.max(0, Number(settings.tampilkan_tombol_selesai_menit) || 0),
        gunakan_keyboard_aman: Boolean(settings.gunakan_keyboard_aman),
        updated_at: new Date().toISOString(),
      };

      let targetId = settings.id;
      if (!targetId) {
        const { data: existing } = await supabase
          .from('cbt_pengaturan_ujian')
          .select('id')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (existing?.id) targetId = existing.id;
      }

      if (targetId) {
        const { error } = await supabase.from('cbt_pengaturan_ujian').update(payload).eq('id', targetId);
        if (error) throw error;
      } else {
        const { data: inserted, error } = await supabase
          .from('cbt_pengaturan_ujian')
          .insert([payload])
          .select('id')
          .single();
        if (error) throw error;
        if (inserted?.id) setSettings((prev) => ({ ...prev, id: inserted.id }));
      }

      Alert.alert('Tersimpan', 'Konfigurasi pengaturan ujian CBT berhasil diperbarui.');
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Tidak dapat menyimpan pengaturan ujian.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <ChevronLeft size={24} color="#FFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Pengaturan Ujian
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            Kebijakan soal, timer, keamanan, &amp; hasil
          </Text>
        </View>
        <TouchableOpacity
          onPress={handleSave}
          disabled={saving || loading}
          style={styles.headerActionPill}
          activeOpacity={0.8}
        >
          {saving ? <ActivityIndicator size="small" color="#FFF" /> : <Save size={15} color="#FFF" />}
          <Text style={styles.headerActionText}>Simpan</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {loading ? (
          <View style={{ padding: 16, gap: 12 }}>
            <View style={[styles.skel, { height: 140 }]} />
            <View style={[styles.skel, { height: 140 }]} />
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 16) + 28, gap: 12 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadSettings(true)} colors={['#1E257F']} />}
          >
            {/* Kelompok 1: Waktu & Timer */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Waktu &amp; Timer Ujian</Text>
              {[
                { label: 'Waktu Mulai Fleksibel', key: 'waktu_mulai_fleksibel' as const },
                { label: 'Waktu Selesai Fleksibel', key: 'waktu_selesai_fleksibel' as const },
                { label: 'Hentikan Timer Otomatis', key: 'hentikan_timer' as const },
              ].map((it) => (
                <View key={it.key} style={styles.row}>
                  <Text style={styles.rowLabel}>{it.label}</Text>
                  <Switch
                    value={Boolean(settings[it.key])}
                    onValueChange={(v) => setSettings({ ...settings, [it.key]: v })}
                    trackColor={{ false: '#CBD5E1', true: '#1E257F' }}
                  />
                </View>
              ))}
              <View style={styles.numRow}>
                <Text style={styles.rowLabel}>Tombol Selesai (Menit Terakhir)</Text>
                <TextInput
                  style={styles.numInput}
                  keyboardType="number-pad"
                  value={String(settings.tampilkan_tombol_selesai_menit)}
                  onChangeText={(t) =>
                    setSettings({ ...settings, tampilkan_tombol_selesai_menit: Number(t.replace(/[^0-9]/g, '')) || 0 })
                  }
                />
              </View>
            </View>

            {/* Kelompok 3: Detektor Pelanggaran & Keamanan */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Keamanan &amp; Detektor Pelanggaran</Text>
              {[
                { label: 'Tampilkan Kamera Pengawas', key: 'tampilkan_kamera' as const },
                { label: 'Blokir Menengok (AI Kamera)', key: 'blokir_menengok' as const },
                { label: 'Blokir Tekan Tombol Terlarang', key: 'blokir_tekan_tombol' as const },
                { label: 'Blokir Keluar Aplikasi / Tab', key: 'blokir_keluar_browser' as const },
                { label: 'Keyboard Aman (Anti-Terjemahan)', key: 'gunakan_keyboard_aman' as const },
              ].map((it) => (
                <View key={it.key} style={styles.row}>
                  <Text style={styles.rowLabel}>{it.label}</Text>
                  <Switch
                    value={Boolean(settings[it.key])}
                    onValueChange={(v) => setSettings({ ...settings, [it.key]: v })}
                    trackColor={{ false: '#CBD5E1', true: '#1E257F' }}
                  />
                </View>
              ))}
              <View style={styles.numRow}>
                <Text style={styles.rowLabel}>Durasi Blokir (Menit)</Text>
                <TextInput
                  style={styles.numInput}
                  keyboardType="number-pad"
                  value={String(settings.durasi_blokir_menit)}
                  onChangeText={(t) =>
                    setSettings({ ...settings, durasi_blokir_menit: Number(t.replace(/[^0-9]/g, '')) || 0 })
                  }
                />
              </View>
            </View>

            {/* Kelompok 4: Tampilan Hasil */}
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Tampilan Hasil Siswa</Text>
              {[
                { label: 'Tampilkan Nilai Akhir', key: 'tampilkan_hasil' as const },
                { label: 'Tampilkan Peringkat / Ranking', key: 'tampilkan_ranking' as const },
                { label: 'Tampilkan Pembahasan Kesalahan', key: 'tampilkan_kesalahan' as const },
              ].map((it) => (
                <View key={it.key} style={styles.row}>
                  <Text style={styles.rowLabel}>{it.label}</Text>
                  <Switch
                    value={Boolean(settings[it.key])}
                    onValueChange={(v) => setSettings({ ...settings, [it.key]: v })}
                    trackColor={{ false: '#CBD5E1', true: '#1E257F' }}
                  />
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    paddingBottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#FFF', fontSize: 18, fontWeight: '700' },
  headerSub: { color: '#E0E7FF', fontSize: 12, marginTop: 2 },
  headerActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 12,
  },
  headerActionText: { color: '#FFF', fontSize: 12, fontWeight: '700' },
  skel: { backgroundColor: '#E2E8F0', borderRadius: 16 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1E257F',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  numRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
  },
  rowLabel: { fontSize: 13, fontWeight: '600', color: '#1A1818', flex: 1, paddingRight: 10 },
  numInput: {
    width: 72,
    height: 40,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    backgroundColor: '#F8F9FA',
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: '#1E257F',
  },
});
