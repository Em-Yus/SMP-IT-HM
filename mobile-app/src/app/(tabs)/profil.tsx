import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  DeviceEventEmitter,
  ToastAndroid,
  Platform,
  Modal,
  KeyboardAvoidingView,
  TextInput,
  Alert,
  RefreshControl,
  StatusBar,
  Animated,
  Pressable,
} from 'react-native';
import { supabase } from '../../../services/supabaseClient';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  User,
  LogOut,
  MapPin,
  Calendar,
  BookOpen,
  GraduationCap,
  Users,
  Edit2,
  X,
  Save,
  Map,
  Phone,
  Shield,
  AlertCircle,
  RotateCcw,
  CheckCircle2,
} from 'lucide-react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CustomDatePicker from '../../components/CustomDatePicker';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';

function ProfilSiswaSkeleton() {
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
      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Animated.View style={[styles.skelAvatar, { opacity: pulse }]} />
          <View style={{ flex: 1, gap: 8 }}>
            <Animated.View style={[styles.skelLine, { width: '72%', height: 18, opacity: pulse }]} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Animated.View style={[styles.skelPill, { width: 82, opacity: pulse }]} />
              <Animated.View style={[styles.skelPill, { width: 112, opacity: pulse }]} />
            </View>
          </View>
        </View>
      </View>

      {[1, 2].map((section) => (
        <View key={section} style={styles.card}>
          <Animated.View style={[styles.skelLine, { width: '44%', height: 16, opacity: pulse }]} />
          {[1, 2, 3].map((row) => (
            <Animated.View key={row} style={[styles.skelBlock, { height: 42, opacity: pulse }]} />
          ))}
        </View>
      ))}
    </View>
  );
}

function normalizeJenisKelamin(val: any): string {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'l' || s === 'laki-laki' || s === 'laki - laki') return 'Laki-laki';
  if (s === 'p' || s === 'perempuan') return 'Perempuan';
  return '';
}

export default function ProfilScreen() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh();
  const insets = useSafeAreaInsets();
  const [userData, setUserData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Modal & Edit states
  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState<any>({});
  const [saving, setSaving] = useState(false);

  const fetchProfile = useCallback(async () => {
    setErrorMsg('');
    try {
      const localUserStr = await AsyncStorage.getItem('user_siswa');
      const {
        data: { session },
      } = await supabase.auth.getSession();

      let user = null;
      if (localUserStr) {
        user = JSON.parse(localUserStr);
      } else if (session?.user?.email) {
        const { data } = await supabase
          .from('data_siswa')
          .select('*')
          .eq('email', session.user.email)
          .maybeSingle();
        user = data;
      }

      if (user?.id) {
        const { data, error } = await supabase
          .from('data_siswa')
          .select('*')
          .eq('id', user.id)
          .maybeSingle();
        if (error) throw error;
        const resolved = data || user;
        setUserData(resolved);
        if (data) {
          await AsyncStorage.setItem('user_siswa', JSON.stringify(data));
        }
      } else if (user) {
        setUserData(user);
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Gagal memuat data profil siswa. Tarik ke bawah atau coba lagi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProfile();

    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui profil...', ToastAndroid.SHORT);
      }
      fetchProfile();
    });

    return () => listener.remove();
  }, [fetchProfile]);

  const handleLogout = () => {
    Alert.alert('Konfirmasi Keluar', 'Apakah kamu yakin ingin keluar dari aplikasi?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Keluar',
        style: 'destructive',
        onPress: async () => {
          await AsyncStorage.removeItem('user_siswa');
          await supabase.auth.signOut();
          router.replace('/login');
        },
      },
    ]);
  };

  const formatDate = (dateString: any) => {
    if (!dateString) return '-';
    try {
      const date = new Date(dateString);
      return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch {
      return String(dateString);
    }
  };

  const getInitials = (name: string) => {
    if (!name) return 'S';
    return name
      .split(' ')
      .filter(Boolean)
      .map((n: string) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();
  };

  const openEditForm = () => {
    setFormData({
      ...(userData || {}),
      jenis_kelamin: normalizeJenisKelamin(userData?.jenis_kelamin),
    });
    setIsEditing(true);
  };

  const handleCloseEdit = () => {
    if (saving) return;
    setIsEditing(false);
  };

  const handleSave = async () => {
    if (!String(formData?.nama || '').trim()) {
      Alert.alert('Periksa Data', 'Nama lengkap wajib diisi.');
      return;
    }

    const cleanNik = String(formData?.nik || '').replace(/[^0-9]/g, '');
    if (cleanNik && cleanNik.length !== 16) {
      Alert.alert('Periksa NIK', `NIK harus terdiri dari 16 digit angka (saat ini ${cleanNik.length} digit).`);
      return;
    }

    setSaving(true);
    try {
      const normalizedJk = normalizeJenisKelamin(formData.jenis_kelamin);
      // Kolom akademik & tagihan (kelas, nipd, nisn, status_siswa, status_keaktifan, tahun_ajaran, tanggal_masuk, angkatan, kelas_mengaji) dikunci read-only
      const payload = {
        nama: String(formData.nama || '').trim(),
        nik: cleanNik || null,
        jenis_kelamin: normalizedJk || null,
        tempat_lahir: formData.tempat_lahir || null,
        tanggal_lahir: formData.tanggal_lahir || null,
        alamat_detail: formData.alamat_detail || null,
        rt: formData.rt || null,
        rw: formData.rw || null,
        desa: formData.desa || null,
        kecamatan: formData.kecamatan || null,
        kabupaten: formData.kabupaten || null,
        provinsi: formData.provinsi || null,
        sekolah_asal: formData.sekolah_asal || null,
        nama_ayah: formData.nama_ayah || null,
        nama_ibu: formData.nama_ibu || null,
        nama_wali: formData.nama_wali || null,
        wa_ortu: formData.wa_ortu || null,
        wa_siswa: formData.wa_siswa || null,
      };

      const { error } = await supabase
        .from('data_siswa')
        .update(payload)
        .eq('id', userData.id);

      if (error) throw error;

      const updated = { ...userData, ...payload };
      await AsyncStorage.setItem('user_siswa', JSON.stringify(updated));
      setUserData(updated);
      setIsEditing(false);

      if (Platform.OS === 'android') {
        ToastAndroid.show('Profil berhasil diperbarui', ToastAndroid.SHORT);
      } else {
        Alert.alert('Berhasil', 'Profil berhasil diperbarui.');
      }
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Terjadi kesalahan saat menyimpan profil.');
    } finally {
      setSaving(false);
    }
  };

  const isAktif = (userData?.status_keaktifan || 'Aktif').toLowerCase() === 'aktif';

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* FIXED SOLID HEADER (Standar SKILL.md 4B) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerRow}>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Profil Siswa
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              Identitas pribadi &amp; data akademik
            </Text>
          </View>

          {userData ? (
            <TouchableOpacity
              style={styles.headerActionBtn}
              onPress={openEditForm}
              activeOpacity={0.8}
              hitSlop={8}
              accessibilityLabel="Edit profil siswa"
            >
              <Edit2 size={18} color="#FFFFFF" />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 84 },
        ]}
      >
        {/* ERROR STATE */}
        {errorMsg ? (
          <View style={styles.errorCard}>
            <View style={styles.errorTextRow}>
              <AlertCircle size={18} color="#B91C1C" />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
            <TouchableOpacity style={styles.retryBtn} onPress={fetchProfile} activeOpacity={0.8}>
              <RotateCcw size={13} color="#FFFFFF" />
              <Text style={styles.retryBtnText}>Coba Lagi</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {loading && !userData ? (
          <ProfilSiswaSkeleton />
        ) : !userData ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconBox}>
              <Shield size={26} color="#1E257F" />
            </View>
            <Text style={styles.emptyTitle}>Data Profil Tidak Ditemukan</Text>
            <Text style={styles.emptySub}>
              Tarik ke bawah untuk memuat ulang atau hubungi Operator Sekolah.
            </Text>
          </View>
        ) : (
          <>
            {/* KARTU IDENTITAS SISWA */}
            <View style={styles.identityCard}>
              <View style={styles.identityRow}>
                <View style={styles.avatarContainer}>
                  {userData.foto_url ? (
                    <Image source={{ uri: userData.foto_url }} style={styles.avatar} />
                  ) : (
                    <Text style={styles.avatarText}>
                      {getInitials(userData.nama || userData.nama_lengkap)}
                    </Text>
                  )}
                </View>

                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.nameText} numberOfLines={2}>
                    {userData.nama || 'Siswa'}
                  </Text>
                  <View style={styles.badgeWrap}>
                    <View style={styles.kelasBadge}>
                      <Text style={styles.kelasBadgeText}>
                        {userData.kelas ? `Kelas ${userData.kelas}` : 'Kelas -'}
                      </Text>
                    </View>
                    {isAktif && (
                      <View style={styles.activeBadge}>
                        <CheckCircle2 size={12} color="#047857" />
                        <Text style={styles.activeBadgeText}>Aktif</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.nisnSubText} numberOfLines={1}>
                    NISN: {userData.nisn || '-'} · NIPD: {userData.nipd || '-'}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.editInlineBtn}
                onPress={openEditForm}
                activeOpacity={0.8}
              >
                <Edit2 size={15} color="#1E257F" />
                <Text style={styles.editInlineBtnText}>Edit Profil Siswa</Text>
              </TouchableOpacity>
            </View>

            {/* IDENTITAS UTAMA */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderBox}>
                <View style={styles.sectionIconBox}>
                  <User size={18} color="#1E257F" />
                </View>
                <Text style={styles.sectionTitle}>Identitas Utama</Text>
              </View>
              <View style={styles.sectionListBody}>
                <InfoRow icon={<MapPin size={16} color="#1E257F" />} label="Tempat Lahir" value={userData.tempat_lahir || '-'} first />
                <InfoRow icon={<Calendar size={16} color="#1E257F" />} label="Tanggal Lahir" value={formatDate(userData.tanggal_lahir)} />
                <InfoRow
                  icon={<User size={16} color="#1E257F" />}
                  label="Jenis Kelamin"
                  value={normalizeJenisKelamin(userData.jenis_kelamin) || '-'}
                />
                <InfoRow icon={<User size={16} color="#1E257F" />} label="NIPD" value={userData.nipd || '-'} />
                <InfoRow icon={<User size={16} color="#1E257F" />} label="NIK" value={userData.nik || '-'} />
              </View>
            </View>

            {/* ALAMAT LENGKAP */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderBox}>
                <View style={styles.sectionIconBox}>
                  <Map size={18} color="#1E257F" />
                </View>
                <Text style={styles.sectionTitle}>Alamat Lengkap</Text>
              </View>
              <View style={styles.sectionListBody}>
                <InfoRow icon={<Map size={16} color="#1E257F" />} label="Jalan / Dusun" value={userData.alamat_detail || '-'} first />
                <InfoRow icon={<Map size={16} color="#1E257F" />} label="RT / RW" value={`${userData.rt || '-'} / ${userData.rw || '-'}`} />
                <InfoRow icon={<Map size={16} color="#1E257F" />} label="Desa / Kelurahan" value={userData.desa || '-'} />
                <InfoRow icon={<Map size={16} color="#1E257F" />} label="Kecamatan" value={userData.kecamatan || '-'} />
                <InfoRow icon={<Map size={16} color="#1E257F" />} label="Kabupaten / Kota" value={userData.kabupaten || '-'} />
                <InfoRow icon={<Map size={16} color="#1E257F" />} label="Provinsi" value={userData.provinsi || '-'} />
              </View>
            </View>

            {/* DATA AKADEMIK */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderBox}>
                <View style={styles.sectionIconBox}>
                  <GraduationCap size={18} color="#1E257F" />
                </View>
                <Text style={styles.sectionTitle}>Data Akademik</Text>
              </View>
              <View style={styles.sectionListBody}>
                <InfoRow icon={<BookOpen size={16} color="#1E257F" />} label="Kelas" value={userData.kelas || '-'} first />
                <InfoRow icon={<BookOpen size={16} color="#1E257F" />} label="Kelas Mengaji" value={userData.kelas_mengaji || '-'} />
                <InfoRow icon={<CheckCircle2 size={16} color="#1E257F" />} label="Status Siswa" value={userData.status_siswa || '-'} />
                <InfoRow icon={<CheckCircle2 size={16} color="#1E257F" />} label="Status Keaktifan" value={userData.status_keaktifan || '-'} />
                <InfoRow icon={<Calendar size={16} color="#1E257F" />} label="Tanggal Masuk" value={formatDate(userData.tanggal_masuk)} />
                <InfoRow icon={<Calendar size={16} color="#1E257F" />} label="Tahun Ajaran Masuk" value={userData.tahun_ajaran || '-'} />
                <InfoRow icon={<GraduationCap size={16} color="#1E257F" />} label="Angkatan" value={userData.angkatan || '-'} />
                <InfoRow icon={<GraduationCap size={16} color="#1E257F" />} label="Sekolah Asal" value={userData.sekolah_asal || '-'} />
              </View>
            </View>

            {/* ORANG TUA / WALI */}
            <View style={styles.sectionCard}>
              <View style={styles.sectionHeaderBox}>
                <View style={styles.sectionIconBox}>
                  <Users size={18} color="#1E257F" />
                </View>
                <Text style={styles.sectionTitle}>Orang Tua / Wali &amp; Kontak</Text>
              </View>
              <View style={styles.sectionListBody}>
                <InfoRow icon={<Users size={16} color="#1E257F" />} label="Nama Ayah" value={userData.nama_ayah || '-'} first />
                <InfoRow icon={<Users size={16} color="#1E257F" />} label="Nama Ibu" value={userData.nama_ibu || '-'} />
                <InfoRow icon={<Users size={16} color="#1E257F" />} label="Nama Wali" value={userData.nama_wali || '-'} />
                <InfoRow icon={<Phone size={16} color="#1E257F" />} label="No. WA Orang Tua" value={userData.wa_ortu || '-'} />
                <InfoRow icon={<Phone size={16} color="#1E257F" />} label="No. WA Siswa" value={userData.wa_siswa || '-'} />
              </View>
            </View>

            {/* LOGOUT */}
            <TouchableOpacity style={styles.logoutButton} onPress={handleLogout} activeOpacity={0.8}>
              <LogOut size={18} color="#B91C1C" />
              <Text style={styles.logoutText}>Keluar dari Aplikasi</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>

      {/* BOTTOM SHEET MODAL EDIT PROFIL (Standar SKILL.md 4H) */}
      <Modal
        animationType="slide"
        transparent
        visible={isEditing}
        onRequestClose={handleCloseEdit}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.sheetBackdrop}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={handleCloseEdit} />

          <View style={styles.sheetContainer}>
            {/* Header Tetap */}
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Edit Profil Siswa</Text>
              <TouchableOpacity
                onPress={handleCloseEdit}
                disabled={saving}
                style={styles.sheetCloseBtn}
                activeOpacity={0.75}
                hitSlop={8}
                accessibilityLabel="Tutup form edit profil"
              >
                <X size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            {/* Body Scrollable */}
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.sheetBodyContent}
            >
              <Text style={styles.modalSectionHeader}>A. Identitas Utama</Text>

              <Text style={styles.inputLabel}>Nama Lengkap *</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.nama || ''}
                onChangeText={(t) => setFormData({ ...formData, nama: t })}
                editable={!saving}
              />

              <Text style={styles.inputLabel}>NIPD (Tidak dapat diubah)</Text>
              <TextInput
                style={[styles.inputField, styles.inputDisabled]}
                value={formData?.nipd || '-'}
                editable={false}
              />

              <Text style={styles.inputLabel}>NISN (Tidak dapat diubah)</Text>
              <TextInput
                style={[styles.inputField, styles.inputDisabled]}
                value={formData?.nisn || '-'}
                editable={false}
              />

              <Text style={styles.inputLabel}>NIK Siswa (16 Digit)</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.nik || ''}
                onChangeText={(t) =>
                  setFormData({ ...formData, nik: t.replace(/[^0-9]/g, '').slice(0, 16) })
                }
                keyboardType="number-pad"
                maxLength={16}
                editable={!saving}
                placeholder="16 digit NIK"
                placeholderTextColor="#94A3B8"
              />

              <Text style={styles.inputLabel}>Jenis Kelamin</Text>
              <View style={styles.genderRow}>
                {(['Laki-laki', 'Perempuan'] as const).map((opt) => {
                  const selected = normalizeJenisKelamin(formData?.jenis_kelamin) === opt;
                  return (
                    <TouchableOpacity
                      key={opt}
                      style={[styles.genderBtn, selected && styles.genderBtnActive]}
                      onPress={() => setFormData({ ...formData, jenis_kelamin: opt })}
                      disabled={saving}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.genderBtnText, selected && styles.genderBtnTextActive]}>
                        {opt}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.inputLabel}>Tempat Lahir</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.tempat_lahir || ''}
                onChangeText={(t) => setFormData({ ...formData, tempat_lahir: t })}
                editable={!saving}
              />

              <CustomDatePicker
                label="Tanggal Lahir"
                value={formData?.tanggal_lahir}
                onChange={(t) => setFormData({ ...formData, tanggal_lahir: t })}
              />

              <Text style={styles.modalSectionHeader}>B. Alamat Lengkap</Text>

              <Text style={styles.inputLabel}>Jalan / Dusun</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.alamat_detail || ''}
                onChangeText={(t) => setFormData({ ...formData, alamat_detail: t })}
                editable={!saving}
              />

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>RT</Text>
                  <TextInput
                    style={styles.inputField}
                    value={formData?.rt || ''}
                    onChangeText={(t) =>
                      setFormData({ ...formData, rt: t.replace(/[^0-9]/g, '').slice(0, 4) })
                    }
                    keyboardType="number-pad"
                    editable={!saving}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>RW</Text>
                  <TextInput
                    style={styles.inputField}
                    value={formData?.rw || ''}
                    onChangeText={(t) =>
                      setFormData({ ...formData, rw: t.replace(/[^0-9]/g, '').slice(0, 4) })
                    }
                    keyboardType="number-pad"
                    editable={!saving}
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>Desa / Kelurahan</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.desa || ''}
                onChangeText={(t) => setFormData({ ...formData, desa: t })}
                editable={!saving}
              />

              <Text style={styles.inputLabel}>Kecamatan</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.kecamatan || ''}
                onChangeText={(t) => setFormData({ ...formData, kecamatan: t })}
                editable={!saving}
              />

              <Text style={styles.inputLabel}>Kabupaten / Kota</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.kabupaten || ''}
                onChangeText={(t) => setFormData({ ...formData, kabupaten: t })}
                editable={!saving}
              />

              <Text style={styles.inputLabel}>Provinsi</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.provinsi || ''}
                onChangeText={(t) => setFormData({ ...formData, provinsi: t })}
                editable={!saving}
              />

              <Text style={styles.modalSectionHeader}>C. Data Akademik</Text>
              <Text style={styles.readonlyNote}>
                Kelas, status siswa, kelas mengaji, dan tanggal masuk dikelola oleh sekolah.
              </Text>

              <Text style={styles.inputLabel}>Kelas (Diatur Sekolah)</Text>
              <TextInput
                style={[styles.inputField, styles.inputDisabled]}
                value={formData?.kelas || '-'}
                editable={false}
              />

              <Text style={styles.inputLabel}>Kelas Mengaji (Diatur Sekolah)</Text>
              <TextInput
                style={[styles.inputField, styles.inputDisabled]}
                value={formData?.kelas_mengaji || '-'}
                editable={false}
              />

              <Text style={styles.inputLabel}>Status Siswa (Diatur Sekolah)</Text>
              <TextInput
                style={[styles.inputField, styles.inputDisabled]}
                value={formData?.status_siswa || '-'}
                editable={false}
              />

              <Text style={styles.inputLabel}>Tahun Ajaran Masuk (Diatur Sekolah)</Text>
              <TextInput
                style={[styles.inputField, styles.inputDisabled]}
                value={formData?.tahun_ajaran || '-'}
                editable={false}
              />

              <Text style={styles.inputLabel}>Tanggal Masuk (Diatur Sekolah)</Text>
              <TextInput
                style={[styles.inputField, styles.inputDisabled]}
                value={formatDate(formData?.tanggal_masuk)}
                editable={false}
              />

              <Text style={styles.inputLabel}>Sekolah Asal</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.sekolah_asal || ''}
                onChangeText={(t) => setFormData({ ...formData, sekolah_asal: t })}
                editable={!saving}
              />

              <Text style={styles.modalSectionHeader}>D. Orang Tua / Wali &amp; Kontak</Text>

              <Text style={styles.inputLabel}>Nama Ayah</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.nama_ayah || ''}
                onChangeText={(t) => setFormData({ ...formData, nama_ayah: t })}
                editable={!saving}
              />

              <Text style={styles.inputLabel}>Nama Ibu</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.nama_ibu || ''}
                onChangeText={(t) => setFormData({ ...formData, nama_ibu: t })}
                editable={!saving}
              />

              <Text style={styles.inputLabel}>Nama Wali (Jika Ada)</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.nama_wali || ''}
                onChangeText={(t) => setFormData({ ...formData, nama_wali: t })}
                editable={!saving}
              />

              <Text style={styles.inputLabel}>No. WhatsApp Orang Tua</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.wa_ortu || ''}
                onChangeText={(t) => setFormData({ ...formData, wa_ortu: t })}
                keyboardType="phone-pad"
                editable={!saving}
              />

              <Text style={styles.inputLabel}>No. WhatsApp Siswa</Text>
              <TextInput
                style={styles.inputField}
                value={formData?.wa_siswa || ''}
                onChangeText={(t) => setFormData({ ...formData, wa_siswa: t })}
                keyboardType="phone-pad"
                editable={!saving}
              />
            </ScrollView>

            {/* Footer Tetap dengan Safe Area Bawah */}
            <View
              style={[
                styles.sheetFooter,
                { paddingBottom: Math.max(insets.bottom, 16) },
              ]}
            >
              <TouchableOpacity
                style={styles.sheetCancelBtn}
                onPress={handleCloseEdit}
                disabled={saving}
                activeOpacity={0.8}
              >
                <Text style={styles.sheetCancelText}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveButton, saving && { opacity: 0.7 }]}
                onPress={handleSave}
                disabled={saving}
                activeOpacity={0.85}
              >
                {saving ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Save color="#FFFFFF" size={17} />
                )}
                <Text style={styles.saveButtonText}>
                  {saving ? 'Menyimpan profil...' : 'Simpan Profil'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const InfoRow = ({
  icon,
  label,
  value,
  first = false,
}: {
  icon: any;
  label: string;
  value: string;
  first?: boolean;
}) => (
  <View style={[styles.infoRow, !first && styles.infoRowDivider]}>
    <View style={styles.infoIconBox}>{icon}</View>
    <View style={styles.infoTextContainer}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  </View>
);

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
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
  headerTextWrap: { flex: 1, minWidth: 0 },
  headerTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  headerSubtitle: { color: '#E0E7FF', fontSize: 12, marginTop: 2 },
  headerActionBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  scrollContent: { padding: 16, gap: 14 },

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
    gap: 14,
  },
  identityRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatarContainer: {
    width: 68,
    height: 68,
    borderRadius: 18,
    backgroundColor: '#ECEEFF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatar: { width: '100%', height: '100%', resizeMode: 'cover' },
  avatarText: { fontSize: 24, fontWeight: '800', color: '#1E257F' },
  nameText: { fontSize: 17, fontWeight: '700', color: '#1E257F' },
  badgeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  kelasBadge: {
    backgroundColor: '#84D43F',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 99,
  },
  kelasBadgeText: { color: '#1E257F', fontSize: 11, fontWeight: '700' },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
  },
  activeBadgeText: { color: '#047857', fontSize: 11, fontWeight: '700' },
  nisnSubText: {
    fontSize: 11.5,
    color: '#475569',
    marginTop: 6,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontWeight: '600',
  },

  editInlineBtn: {
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: '#ECEEFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  editInlineBtnText: { color: '#1E257F', fontSize: 13, fontWeight: '700' },

  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  sectionHeaderBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8F9FA',
    paddingHorizontal: 15,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  sectionIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#1A1818' },
  sectionListBody: { paddingHorizontal: 15 },

  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  infoRowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  infoIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoTextContainer: { flex: 1, minWidth: 0 },
  infoLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  infoValue: { fontSize: 14, color: '#1A1818', fontWeight: '600', marginTop: 2 },

  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#FECACA',
    gap: 8,
  },
  logoutText: { color: '#B91C1C', fontSize: 14, fontWeight: '700' },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 12,
  },
  errorCard: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  errorTextRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  errorText: { flex: 1, fontSize: 12, color: '#991B1B', lineHeight: 18 },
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
  retryBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },

  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 28,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    gap: 6,
  },
  emptyIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: '#1A1818' },
  emptySub: { fontSize: 12, color: '#475569', textAlign: 'center' },

  skelAvatar: { width: 68, height: 68, borderRadius: 18, backgroundColor: '#E2E8F0' },
  skelLine: { backgroundColor: '#E2E8F0', borderRadius: 8 },
  skelPill: { height: 22, borderRadius: 99, backgroundColor: '#E2E8F0' },
  skelBlock: { borderRadius: 12, backgroundColor: '#E2E8F0' },

  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  sheetTitle: { fontSize: 16, fontWeight: '700', color: '#1E257F' },
  sheetCloseBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F8F9FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBodyContent: {
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 24,
  },
  modalSectionHeader: {
    fontWeight: '700',
    fontSize: 13,
    color: '#1E257F',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 18,
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingBottom: 6,
  },
  inputLabel: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    marginBottom: 5,
    marginTop: 12,
  },
  inputField: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1A1818',
    minHeight: 44,
  },
  inputDisabled: {
    backgroundColor: '#F8F9FA',
    color: '#475569',
    borderColor: '#E2E8F0',
  },
  readonlyNote: {
    fontSize: 11.5,
    color: '#475569',
    marginTop: 4,
    lineHeight: 16,
  },
  genderRow: {
    flexDirection: 'row',
    gap: 10,
  },
  genderBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  genderBtnActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  genderBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  genderBtnTextActive: {
    color: '#FFFFFF',
  },
  sheetFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  sheetCancelBtn: {
    minHeight: 46,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCancelText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  saveButton: {
    flex: 1,
    backgroundColor: '#1E257F',
    minHeight: 46,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 12,
    gap: 8,
  },
  saveButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
});
