import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { router } from 'expo-router';
import { Picker } from '@react-native-picker/picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronLeft,
  Search,
  Edit3,
  X,
  Save,
  CheckCircle2,
  Clock,
} from 'lucide-react-native';
import { supabase } from '../../services/supabaseClient';

export default function DataPeriodikScreen() {
  const insets = useSafeAreaInsets();
  const curYear = new Date().getFullYear();
  const curMonth = new Date().getMonth() + 1;
  const defaultTp = curMonth >= 7 ? `${curYear}/${curYear + 1}` : `${curYear - 1}/${curYear}`;
  const defaultSem = curMonth >= 7 ? 'Ganjil' : 'Genap';

  const tpOptions = useMemo(
    () => [
      `${curYear - 2}/${curYear - 1}`,
      `${curYear - 1}/${curYear}`,
      `${curYear}/${curYear + 1}`,
      `${curYear + 1}/${curYear + 2}`,
    ],
    [curYear]
  );

  const [kelasOptions, setKelasOptions] = useState<string[]>([]);
  const [filterKelas, setFilterKelas] = useState('');
  const [tahunAjaran, setTahunAjaran] = useState(defaultTp);
  const [semester, setSemester] = useState(defaultSem);
  const [searchTerm, setSearchTerm] = useState('');

  const [siswaList, setSiswaList] = useState<any[]>([]);
  const [periodikMap, setPeriodikMap] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Modal state
  const [selectedSiswa, setSelectedSiswa] = useState<any>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState({
    tinggi_badan: '',
    berat_badan: '',
    kondisi_mata: '',
    kondisi_telinga: '',
    gigi: '',
    kecakapan: '',
    lain_lain: '',
  });

  useEffect(() => {
    const loadKelas = async () => {
      try {
        const { data } = await supabase
          .from('data_kelas')
          .select('nama_kelas')
          .order('nama_kelas', { ascending: true });
        const list = (data || []).map((k: any) => k.nama_kelas).filter(Boolean);
        setKelasOptions(list);
        if (list.length > 0 && !filterKelas) {
          setFilterKelas(list[0]);
        }
      } catch (_e) {}
    };
    loadKelas();
  }, []);

  const fetchData = async (isPull = false) => {
    if (!filterKelas) {
      setSiswaList([]);
      setPeriodikMap({});
      setLoading(false);
      setRefreshing(false);
      return;
    }
    if (!isPull) setLoading(true);
    try {
      const { data: sData, error: sErr } = await supabase
        .from('data_siswa')
        .select('id, nama, nisn, jenis_kelamin, kelas')
        .eq('status_keaktifan', 'Aktif')
        .eq('kelas', filterKelas)
        .order('nama', { ascending: true });
      if (sErr) throw sErr;
      setSiswaList(sData || []);

      const { data: pData, error: pErr } = await supabase
        .from('data_periodik')
        .select('*')
        .eq('tahun_ajaran', tahunAjaran)
        .eq('semester', semester);
      if (pErr) throw pErr;

      const map: Record<string, any> = {};
      (pData || []).forEach((item: any) => {
        map[String(item.id_siswa)] = item;
      });
      setPeriodikMap(map);
    } catch (e: any) {
      Alert.alert('Gagal Memuat', e?.message || 'Tidak dapat memuat data periodik.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData(false);
  }, [filterKelas, tahunAjaran, semester]);

  const filteredSiswa = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return siswaList;
    return siswaList.filter(
      (s) =>
        String(s.nama || '').toLowerCase().includes(q) ||
        String(s.nisn || '').toLowerCase().includes(q)
    );
  }, [siswaList, searchTerm]);

  const filledCount = useMemo(
    () => siswaList.filter((s) => Boolean(periodikMap[String(s.id)])).length,
    [siswaList, periodikMap]
  );

  const openModal = (siswa: any) => {
    const existing = periodikMap[String(siswa.id)];
    setSelectedSiswa(siswa);
    setFormData({
      tinggi_badan: existing?.tinggi_badan ? String(existing.tinggi_badan) : '',
      berat_badan: existing?.berat_badan ? String(existing.berat_badan) : '',
      kondisi_mata: existing?.kondisi_mata || '',
      kondisi_telinga: existing?.kondisi_telinga || '',
      gigi: existing?.gigi || '',
      kecakapan: existing?.kecakapan || '',
      lain_lain: existing?.lain_lain || '',
    });
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    if (!selectedSiswa) return;
    setSaving(true);
    try {
      const existing = periodikMap[String(selectedSiswa.id)];
      const payload = {
        id_siswa: selectedSiswa.id,
        tahun_ajaran: tahunAjaran,
        semester,
        tinggi_badan: formData.tinggi_badan ? parseFloat(formData.tinggi_badan) : null,
        berat_badan: formData.berat_badan ? parseFloat(formData.berat_badan) : null,
        kondisi_mata: formData.kondisi_mata || null,
        kondisi_telinga: formData.kondisi_telinga || null,
        gigi: formData.gigi || null,
        kecakapan: formData.kecakapan || null,
        lain_lain: formData.lain_lain || null,
      };

      if (existing?.id) {
        const { error } = await supabase
          .from('data_periodik')
          .update(payload)
          .eq('id', existing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('data_periodik').insert([payload]);
        if (error) throw error;
      }

      setIsModalOpen(false);
      await fetchData(true);
      Alert.alert('Berhasil', 'Data periodik siswa berhasil disimpan.');
    } catch (e: any) {
      Alert.alert('Gagal Menyimpan', e?.message || 'Terjadi kesalahan saat menyimpan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Header Solid #1E257F */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} hitSlop={8}>
          <ChevronLeft size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Data Periodik Siswa
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            Tinggi, berat badan, &amp; kesehatan fisik per semester
          </Text>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: 16,
          gap: 14,
          paddingBottom: Math.max(insets.bottom, 16) + 32,
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchData(true);
            }}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
      >
        {/* 3 Kartu KPI Seragam Putih */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>TOTAL SISWA</Text>
            <Text style={[styles.kpiValue, { color: '#1E257F' }]}>{siswaList.length}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>SUDAH DIISI</Text>
            <Text style={[styles.kpiValue, { color: '#047857' }]}>{filledCount}</Text>
          </View>
          <View style={styles.kpiCard}>
            <Text style={styles.kpiLabel}>BELUM DIISI</Text>
            <Text style={[styles.kpiValue, { color: '#B91C1C' }]}>
              {Math.max(0, siswaList.length - filledCount)}
            </Text>
          </View>
        </View>

        {/* Panel Filter Dropdown & Pencarian */}
        <View style={styles.filterCard}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>KELAS</Text>
              <View style={styles.pickerWrap}>
                <Picker
                  selectedValue={filterKelas}
                  onValueChange={(v) => setFilterKelas(v)}
                  style={styles.picker}
                  dropdownIconColor="#1E257F"
                >
                  {kelasOptions.map((kls) => (
                    <Picker.Item key={kls} label={kls} value={kls} />
                  ))}
                </Picker>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>SEMESTER</Text>
              <View style={styles.pickerWrap}>
                <Picker
                  selectedValue={semester}
                  onValueChange={(v) => setSemester(v)}
                  style={styles.picker}
                  dropdownIconColor="#1E257F"
                >
                  <Picker.Item label="Ganjil" value="Ganjil" />
                  <Picker.Item label="Genap" value="Genap" />
                </Picker>
              </View>
            </View>
          </View>

          <View>
            <Text style={styles.fieldLabel}>TAHUN PELAJARAN</Text>
            <View style={styles.pickerWrap}>
              <Picker
                selectedValue={tahunAjaran}
                onValueChange={(v) => setTahunAjaran(v)}
                style={styles.picker}
                dropdownIconColor="#1E257F"
              >
                {tpOptions.map((tp) => (
                  <Picker.Item key={tp} label={`TP ${tp}`} value={tp} />
                ))}
              </Picker>
            </View>
          </View>

          <View style={styles.searchBox}>
            <Search size={16} color="#94A3B8" />
            <TextInput
              style={styles.searchInput}
              placeholder="Cari nama atau NISN siswa..."
              placeholderTextColor="#94A3B8"
              value={searchTerm}
              onChangeText={setSearchTerm}
            />
            {searchTerm.length > 0 && (
              <TouchableOpacity onPress={() => setSearchTerm('')} hitSlop={8}>
                <X size={16} color="#64748B" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Daftar Siswa */}
        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#1E257F" />
            <Text style={styles.loadingText}>Memuat data periodik siswa...</Text>
          </View>
        ) : filteredSiswa.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>Tidak ada data siswa pada kelas ini.</Text>
          </View>
        ) : (
          filteredSiswa.map((s) => {
            const p = periodikMap[String(s.id)];
            const hasData = Boolean(p);
            return (
              <View key={s.id} style={styles.studentCard}>
                <View style={styles.studentHeader}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.studentName}>{s.nama}</Text>
                    <Text style={styles.studentMeta}>
                      NISN: {s.nisn || '-'} • {s.jenis_kelamin || '-'}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusBadge,
                      hasData ? styles.badgeFilled : styles.badgePending,
                    ]}
                  >
                    {hasData ? (
                      <CheckCircle2 size={12} color="#047857" />
                    ) : (
                      <Clock size={12} color="#B91C1C" />
                    )}
                    <Text
                      style={[
                        styles.statusText,
                        { color: hasData ? '#047857' : '#B91C1C' },
                      ]}
                    >
                      {hasData ? 'Sudah Diisi' : 'Belum Diisi'}
                    </Text>
                  </View>
                </View>

                <View style={styles.metricsRow}>
                  <View style={styles.metricItem}>
                    <Text style={styles.metricLabel}>Tinggi</Text>
                    <Text style={styles.metricVal}>
                      {p?.tinggi_badan ? `${p.tinggi_badan} cm` : '-'}
                    </Text>
                  </View>
                  <View style={styles.metricItem}>
                    <Text style={styles.metricLabel}>Berat</Text>
                    <Text style={styles.metricVal}>
                      {p?.berat_badan ? `${p.berat_badan} kg` : '-'}
                    </Text>
                  </View>
                  <View style={styles.metricItem}>
                    <Text style={styles.metricLabel}>Mata</Text>
                    <Text style={styles.metricVal} numberOfLines={1}>
                      {p?.kondisi_mata || '-'}
                    </Text>
                  </View>
                  <View style={styles.metricItem}>
                    <Text style={styles.metricLabel}>Telinga</Text>
                    <Text style={styles.metricVal} numberOfLines={1}>
                      {p?.kondisi_telinga || '-'}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.editBtn}
                  onPress={() => openModal(s)}
                  activeOpacity={0.8}
                >
                  <Edit3 size={14} color="#1E257F" />
                  <Text style={styles.editBtnText}>
                    {hasData ? 'Edit Data Periodik' : 'Isi Data Periodik'}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Bottom Sheet Modal Input/Edit */}
      <Modal
        visible={isModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !saving && setIsModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <View
            style={[
              styles.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 16) + 8 },
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Data Periodik Siswa</Text>
                <Text style={styles.modalSub} numberOfLines={1}>
                  {selectedSiswa?.nama} • TP {tahunAjaran} ({semester})
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => !saving && setIsModalOpen(false)}
                disabled={saving}
                hitSlop={8}
              >
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 12, paddingVertical: 12 }}
            >
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>TINGGI BADAN (CM)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="decimal-pad"
                    placeholder="Contoh: 150.5"
                    placeholderTextColor="#94A3B8"
                    value={formData.tinggi_badan}
                    onChangeText={(t) => setFormData({ ...formData, tinggi_badan: t })}
                    editable={!saving}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>BERAT BADAN (KG)</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="decimal-pad"
                    placeholder="Contoh: 45.2"
                    placeholderTextColor="#94A3B8"
                    value={formData.berat_badan}
                    onChangeText={(t) => setFormData({ ...formData, berat_badan: t })}
                    editable={!saving}
                  />
                </View>
              </View>

              <View>
                <Text style={styles.fieldLabel}>KONDISI MATA</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Misal: Baik / Normal"
                  placeholderTextColor="#94A3B8"
                  value={formData.kondisi_mata}
                  onChangeText={(t) => setFormData({ ...formData, kondisi_mata: t })}
                  editable={!saving}
                />
              </View>

              <View>
                <Text style={styles.fieldLabel}>KONDISI TELINGA</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Misal: Baik / Normal"
                  placeholderTextColor="#94A3B8"
                  value={formData.kondisi_telinga}
                  onChangeText={(t) => setFormData({ ...formData, kondisi_telinga: t })}
                  editable={!saving}
                />
              </View>

              <View>
                <Text style={styles.fieldLabel}>KONDISI GIGI</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Misal: Bersih / Rapi"
                  placeholderTextColor="#94A3B8"
                  value={formData.gigi}
                  onChangeText={(t) => setFormData({ ...formData, gigi: t })}
                  editable={!saving}
                />
              </View>

              <View>
                <Text style={styles.fieldLabel}>KECAKAPAN / BAKAT</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Opsional"
                  placeholderTextColor="#94A3B8"
                  value={formData.kecakapan}
                  onChangeText={(t) => setFormData({ ...formData, kecakapan: t })}
                  editable={!saving}
                />
              </View>

              <View>
                <Text style={styles.fieldLabel}>LAIN-LAIN</Text>
                <TextInput
                  style={styles.input}
                  placeholder="Opsional"
                  placeholderTextColor="#94A3B8"
                  value={formData.lain_lain}
                  onChangeText={(t) => setFormData({ ...formData, lain_lain: t })}
                  editable={!saving}
                />
              </View>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.cancelBtn}
                onPress={() => setIsModalOpen(false)}
                disabled={saving}
              >
                <Text style={styles.cancelBtnText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                onPress={handleSave}
                disabled={saving}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Save size={15} color="#FFFFFF" />
                )}
                <Text style={styles.saveBtnText}>
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    paddingBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 18, fontWeight: '800', color: '#FFFFFF' },
  headerSub: { fontSize: 12, color: 'rgba(255,255,255,0.8)', marginTop: 2 },
  kpiCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
  },
  kpiLabel: { fontSize: 10, fontWeight: '700', color: '#475569', letterSpacing: 0.4 },
  kpiValue: { fontSize: 22, lineHeight: 28, fontWeight: '800', marginTop: 4, fontVariant: ['tabular-nums'] },
  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 12,
  },
  fieldLabel: { fontSize: 10, fontWeight: '700', color: '#475569', letterSpacing: 0.4, marginBottom: 6 },
  pickerWrap: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    height: 44,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  picker: { color: '#1E257F', height: 50, width: '100%' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  searchInput: { flex: 1, fontSize: 13, color: '#0F172A' },
  centerBox: { paddingVertical: 48, alignItems: 'center', gap: 10 },
  loadingText: { fontSize: 13, color: '#64748B', fontWeight: '600' },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 32,
    alignItems: 'center',
  },
  emptyText: { fontSize: 13, color: '#64748B' },
  studentCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    gap: 12,
  },
  studentHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  studentName: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  studentMeta: { fontSize: 12, color: '#64748B', marginTop: 2 },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeFilled: { backgroundColor: '#ECFDF5', borderWidth: 1, borderColor: '#A7F3D0' },
  badgePending: { backgroundColor: '#FEF2F2', borderWidth: 1, borderColor: '#FECACA' },
  statusText: { fontSize: 11, fontWeight: '700' },
  metricsRow: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  metricItem: { flex: 1 },
  metricLabel: { fontSize: 10, color: '#64748B', fontWeight: '600' },
  metricVal: { fontSize: 12, color: '#0F172A', fontWeight: '700', marginTop: 2 },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#ECEEFF',
    borderRadius: 10,
    paddingVertical: 10,
  },
  editBtnText: { fontSize: 13, fontWeight: '700', color: '#1E257F' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 18,
    maxHeight: '88%',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#1E257F' },
  modalSub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  cancelBtnText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#1E257F',
  },
  saveBtnText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
});
