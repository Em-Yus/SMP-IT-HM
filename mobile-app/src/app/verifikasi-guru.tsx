import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Modal,
} from 'react-native';
import { router } from 'expo-router';
import { Picker } from '@react-native-picker/picker';
import { supabase } from '../../services/supabaseClient';
import {
  ArrowLeft,
  Search,
  CheckCircle,
  Trash2,
  UserCheck,
  GraduationCap,
  Phone,
  X,
} from 'lucide-react-native';

export default function VerifikasiGuruScreen() {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Modal Verifikasi State
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [statusPegawai, setStatusPegawai] = useState('GTY/PTY');
  const [inputNiy, setInputNiy] = useState('');
  const [saving, setSaving] = useState(false);

  const fetchPendaftar = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const { data, error } = await supabase
        .from('data_guru')
        .select('*')
        .eq('status_pegawai', 'Menunggu Verifikasi')
        .is('tanggal_keluar', null)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setList(data || []);
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal memuat pendaftar guru.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchPendaftar(false);
  }, [fetchPendaftar]);

  const openVerifyModal = (item: any) => {
    setSelectedItem(item);
    setStatusPegawai('GTY/PTY');
    setInputNiy(item.niy || '');
  };

  const handleConfirmVerify = async () => {
    if (!selectedItem) return;
    if (!inputNiy.trim()) {
      Alert.alert('Validasi', 'NIY (Nomor Induk Yayasan) wajib diisi oleh verifikator.');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase
        .from('data_guru')
        .update({
          status_pegawai: statusPegawai,
          niy: inputNiy.trim(),
          tanggal_masuk: selectedItem.tanggal_masuk || new Date().toISOString().split('T')[0],
        })
        .eq('id', selectedItem.id);

      if (error) throw error;
      setSelectedItem(null);
      Alert.alert('Berhasil', `${selectedItem.nama} resmi diverifikasi dan aktif.`);
      fetchPendaftar(true);
    } catch (err: any) {
      Alert.alert('Gagal', err?.message || 'Gagal menyimpan verifikasi.');
    } finally {
      setSaving(false);
    }
  };

  const handleTolak = (item: any) => {
    Alert.alert(
      'Tolak & Hapus Pendaftar?',
      `Yakin ingin menghapus pendaftaran ${item.nama}?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Hapus',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase.from('data_guru').delete().eq('id', item.id);
              if (error) throw error;
              fetchPendaftar(true);
            } catch (err: any) {
              Alert.alert('Gagal', err?.message || 'Gagal menghapus data.');
            }
          },
        },
      ]
    );
  };

  const filtered = list.filter((g) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      String(g.nama || '').toLowerCase().includes(q) ||
      String(g.nik || '').toLowerCase().includes(q) ||
      String(g.pendidikan || '').toLowerCase().includes(q)
    );
  });

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <ArrowLeft size={22} color="#ffffff" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Verifikasi Guru</Text>
          <Text style={styles.headerSub}>{list.length} pendaftar menunggu verifikasi</Text>
        </View>
      </View>

      {/* Search */}
      <View style={styles.searchWrap}>
        <View style={styles.searchBox}>
          <Search size={16} color="#64748b" />
          <TextInput
            style={styles.searchInput}
            placeholder="Cari nama, NIK, atau pendidikan..."
            value={searchTerm}
            onChangeText={setSearchTerm}
          />
        </View>
      </View>

      {loading ? (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color="#1E257F" />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchPendaftar(true)}
              colors={['#1E257F']}
              tintColor="#1E257F"
            />
          }
        >
          {filtered.length === 0 ? (
            <View style={styles.emptyBox}>
              <UserCheck size={36} color="#cbd5e1" />
              <Text style={styles.emptyText}>Belum ada pendaftar guru menunggu verifikasi.</Text>
            </View>
          ) : (
            filtered.map((item) => (
              <View key={item.id} style={styles.card}>
                <View style={{ marginBottom: 10 }}>
                  <Text style={styles.name}>{item.nama}</Text>
                  <Text style={styles.meta}>NIK: {item.nik || '-'}</Text>
                  <View style={styles.metaRow}>
                    <GraduationCap size={13} color="#64748b" />
                    <Text style={styles.meta}>{item.pendidikan || '-'}</Text>
                    <Text style={styles.meta}>•</Text>
                    <Phone size={13} color="#64748b" />
                    <Text style={styles.meta}>{item.no_wa || '-'}</Text>
                  </View>
                </View>

                <View style={styles.actionRow}>
                  <TouchableOpacity
                    style={styles.btnVerify}
                    onPress={() => openVerifyModal(item)}
                  >
                    <CheckCircle size={15} color="#ffffff" />
                    <Text style={styles.btnVerifyText}>Verifikasi &amp; Terbitkan NIY</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.btnDelete}
                    onPress={() => handleTolak(item)}
                  >
                    <Trash2 size={15} color="#dc2626" />
                    <Text style={styles.btnDeleteText}>Tolak</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}

      {/* Modal Verifikasi */}
      <Modal
        visible={!!selectedItem}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedItem(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Verifikasi Pegawai</Text>
              <TouchableOpacity onPress={() => setSelectedItem(null)}>
                <X size={20} color="#64748b" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSub}>
              Aktifkan <Text style={{ fontWeight: '700' }}>{selectedItem?.nama}</Text> sebagai
              pegawai/guru aktif.
            </Text>

            <Text style={styles.fieldLabel}>Status Kepegawaian *</Text>
            <View style={styles.pickerWrap}>
              <Picker selectedValue={statusPegawai} onValueChange={setStatusPegawai}>
                <Picker.Item label="GTY / PTY (Tetap Yayasan)" value="GTY/PTY" />
                <Picker.Item label="GTT / PTT (Tidak Tetap)" value="GTT/PTT" />
                <Picker.Item label="Honor Daerah" value="Honor Daerah" />
                <Picker.Item label="PNS DPK" value="PNS" />
              </Picker>
            </View>

            <Text style={styles.fieldLabel}>NIY (Nomor Induk Yayasan) *</Text>
            <TextInput
              style={styles.fieldInput}
              placeholder="Masukkan NIY resmi..."
              value={inputNiy}
              onChangeText={setInputNiy}
            />

            <TouchableOpacity
              style={[styles.modalSubmitBtn, saving && { opacity: 0.6 }]}
              onPress={handleConfirmVerify}
              disabled={saving}
            >
              <Text style={styles.modalSubmitText}>
                {saving ? 'Menyimpan...' : 'Terima & Aktifkan'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  header: {
    paddingTop: 48,
    paddingHorizontal: 16,
    paddingBottom: 18,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 20, fontWeight: 'bold', color: '#ffffff' },
  headerSub: { fontSize: 13, color: 'rgba(255,255,255,0.8)', marginTop: 2 },
  searchWrap: { padding: 16, paddingBottom: 6 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#ffffff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: { flex: 1, fontSize: 14, color: '#0f172a' },
  content: { padding: 16, gap: 12 },
  emptyBox: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 36,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 10,
  },
  emptyText: { fontSize: 13, color: '#64748b', textAlign: 'center' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  name: { fontSize: 16, fontWeight: 'bold', color: '#0f172a' },
  meta: { fontSize: 12, color: '#64748b', marginTop: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  btnVerify: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#059669',
    borderRadius: 10,
    paddingVertical: 10,
    minHeight: 42,
  },
  btnVerifyText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  btnDelete: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 42,
  },
  btnDeleteText: { color: '#dc2626', fontSize: 13, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 20,
    gap: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: { fontSize: 18, fontWeight: 'bold', color: '#0f172a' },
  modalSub: { fontSize: 13, color: '#475569', marginBottom: 6 },
  fieldLabel: { fontSize: 13, fontWeight: '700', color: '#334155', marginTop: 4 },
  pickerWrap: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    backgroundColor: '#f8fafc',
  },
  fieldInput: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    backgroundColor: '#f8fafc',
    color: '#0f172a',
  },
  modalSubmitBtn: {
    backgroundColor: '#1E257F',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 10,
  },
  modalSubmitText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
});
