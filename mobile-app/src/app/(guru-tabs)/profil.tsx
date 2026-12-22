import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  DeviceEventEmitter,
  ToastAndroid,
  Image,
  Switch,
  RefreshControl,
  StatusBar,
  Animated,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { decode } from 'base64-arraybuffer';
import { supabase } from '../../../services/supabaseClient';
import {
  User,
  Phone,
  MapPin,
  Briefcase,
  Save,
  Shield,
  CheckCircle2,
  Edit2,
  X,
  ChevronRight,
  HelpCircle,
  Settings,
  Bell,
  Trash2,
  LogOut,
  KeyRound,
  AlertCircle,
  RotateCcw,
  Camera,
} from 'lucide-react-native';
import { getSapaanPegawai, setCachedGuru } from '../../utils/sapaanHelper';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { getAppPreferences, setReminderNotifPreference } from '../../services/appSettingsService';
import { resolveOrderedUserRoles, isSamePersonName, OrderedRole } from '../../utils/dashboardHelper';

function ProfilGuruSkeleton() {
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
            <Animated.View style={[styles.skelLine, { width: '70%', height: 18, opacity: pulse }]} />
            <Animated.View style={[styles.skelLine, { width: '52%', height: 14, opacity: pulse }]} />
            <Animated.View style={[styles.skelPill, { width: 96, opacity: pulse }]} />
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <Animated.View style={[styles.skelLine, { width: '42%', height: 16, opacity: pulse }]} />
        {[1, 2, 3, 4].map((row) => (
          <Animated.View key={row} style={[styles.skelBlock, { height: 46, opacity: pulse }]} />
        ))}
      </View>

      <View style={styles.card}>
        <Animated.View style={[styles.skelLine, { width: '48%', height: 16, opacity: pulse }]} />
        {[1, 2, 3].map((row) => (
          <Animated.View key={row} style={[styles.skelBlock, { height: 38, opacity: pulse }]} />
        ))}
      </View>
    </View>
  );
}

export default function ProfilGuru() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh();
  const insets = useSafeAreaInsets();
  const [guru, setGuru] = useState<any>(null);
  const [orderedRoles, setOrderedRoles] = useState<OrderedRole[]>([]);
  const [waliClasses, setWaliClasses] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [formData, setFormData] = useState<any>({});
  const [nikError, setNikError] = useState('');
  const [isPushEnabled, setIsPushEnabled] = useState(true);

  const fetchProfil = useCallback(async () => {
    setErrorMsg('');
    try {
      const storedUser = await AsyncStorage.getItem('user_guru');
      if (!storedUser) {
        setErrorMsg('Sesi login tidak ditemukan. Silakan masuk kembali.');
        setIsLoading(false);
        return;
      }

      const userData = JSON.parse(storedUser);
      const guruId = userData.id;

      const [{ data: dataGuru, error: errorGuru }, { data: jabatanRows }, { data: kelasRows }, prefs] = await Promise.all([
        supabase.from('data_guru').select('*').eq('id', guruId).single(),
        supabase.from('jabatan_guru').select('*').eq('guru_id', guruId).order('created_at', { ascending: false }),
        supabase.from('data_kelas').select('id, nama_kelas, tingkat, wali_kelas_id, wali_kelas_nama').order('nama_kelas', { ascending: true }),
        getAppPreferences(),
      ]);

      if (errorGuru) throw errorGuru;

      if (dataGuru?.tanggal_keluar) {
        await AsyncStorage.removeItem('user_guru');
        Alert.alert('Akun Nonaktif', `Akun ${getSapaanPegawai()} sudah dinonaktifkan oleh administrator.`);
        router.replace('/login');
        return;
      }

      setGuru(dataGuru);
      setFormData(dataGuru);

      const jabatanRow = Array.isArray(jabatanRows) && jabatanRows.length > 0 ? jabatanRows[0] : null;
      const matchedWali = (kelasRows || []).filter((k: any) => {
        if (k.wali_kelas_id !== null && k.wali_kelas_id !== undefined && String(k.wali_kelas_id) === String(dataGuru.id)) {
          return true;
        }
        return isSamePersonName(k.wali_kelas_nama, dataGuru?.nama);
      });
      setWaliClasses(matchedWali);
      setOrderedRoles(resolveOrderedUserRoles(jabatanRow, matchedWali));
      setIsPushEnabled(prefs.reminderNotif);
    } catch (err: any) {
      console.error(err);
      setErrorMsg('Gagal memuat data profil pegawai. Tarik ke bawah atau coba lagi.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProfil();

    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      if (Platform.OS === 'android') {
        ToastAndroid.show('Memperbarui profil...', ToastAndroid.SHORT);
      }
      fetchProfil();
    });

    const prefListener = DeviceEventEmitter.addListener('appPreferencesChanged', (changed: any) => {
      if (typeof changed?.reminderNotif === 'boolean') {
        setIsPushEnabled(changed.reminderNotif);
      }
    });

    return () => {
      listener.remove();
      prefListener.remove();
    };
  }, [fetchProfil]);

  const togglePushNotif = async (value: boolean) => {
    setIsPushEnabled(value);
    try {
      const res = await setReminderNotifPreference(value);
      if (value && !res.permissionGranted) {
        Alert.alert(
          'Izin Notifikasi Diperlukan',
          'Preferensi disimpan, namun izin notifikasi perangkat belum diaktifkan. Silakan izinkan notifikasi melalui pengaturan perangkat.'
        );
      }
    } catch (err) {
      console.warn('Gagal mengubah preferensi pengingat:', err);
    }
  };

  const handleLogout = () => {
    Alert.alert(
      'Konfirmasi Keluar',
      `Apakah ${getSapaanPegawai()} yakin ingin keluar dari aplikasi?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Keluar',
          style: 'destructive',
          onPress: async () => {
            setCachedGuru(null);
            await AsyncStorage.removeItem('user_guru');
            router.replace('/login');
          },
        },
      ]
    );
  };

  const validateNik = (rawVal: any) => {
    const clean = String(rawVal || '').replace(/[^0-9]/g, '');
    if (!clean) return 'NIK wajib diisi (16 digit angka).';
    if (clean.length !== 16) return `NIK harus terdiri dari tepat 16 digit angka (saat ini ${clean.length} digit).`;
    return '';
  };

  const handleToggleEdit = () => {
    if (isSaving || isUploadingPhoto) return;
    if (isEditing) {
      setFormData(guru || {});
      setNikError('');
      setIsEditing(false);
    } else {
      setFormData(guru || {});
      setNikError('');
      setIsEditing(true);
    }
  };

  const uploadGuruPhotoAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    if (!guru || !asset?.base64) {
      Alert.alert('Gagal Membaca Foto', 'Tidak dapat membaca data gambar yang dipilih. Silakan coba lagi.');
      return;
    }

    setIsUploadingPhoto(true);
    try {
      const rawExt = asset.uri.split('.').pop()?.toLowerCase() || 'jpg';
      const fileExt = ['jpg', 'jpeg', 'png', 'webp'].includes(rawExt) ? rawExt : 'jpg';
      const safeKey = String(guru.nik || guru.id).replace(/[^0-9a-zA-Z]/g, '');
      const fileName = `guru_${safeKey}_${Date.now()}.${fileExt}`;
      const contentType = fileExt === 'png' ? 'image/png' : fileExt === 'webp' ? 'image/webp' : 'image/jpeg';

      const { error: uploadError } = await supabase.storage
        .from('foto_guru')
        .upload(fileName, decode(asset.base64), { contentType, upsert: false });

      if (uploadError) throw new Error('Gagal mengunggah foto: ' + uploadError.message);

      const { data: pub } = supabase.storage.from('foto_guru').getPublicUrl(fileName);
      const newFotoUrl = pub.publicUrl;

      const { error: dbErr } = await supabase
        .from('data_guru')
        .update({ foto_url: newFotoUrl })
        .eq('id', guru.id);

      if (dbErr) throw dbErr;

      const updatedGuru = { ...guru, foto_url: newFotoUrl };
      const storedUser = JSON.parse((await AsyncStorage.getItem('user_guru')) || '{}');
      await AsyncStorage.setItem('user_guru', JSON.stringify({ ...storedUser, foto_url: newFotoUrl }));

      setGuru(updatedGuru);
      setFormData((prev: any) => ({ ...prev, foto_url: newFotoUrl }));

      if (Platform.OS === 'android') {
        ToastAndroid.show('Foto profil berhasil diperbarui', ToastAndroid.SHORT);
      } else {
        Alert.alert('Berhasil', 'Foto profil berhasil diperbarui.');
      }
    } catch (err: any) {
      console.error(err);
      Alert.alert('Gagal Mengunggah Foto', err?.message || 'Terjadi kesalahan saat mengunggah foto.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const pickGuruPhoto = async (source: 'camera' | 'gallery') => {
    try {
      if (source === 'camera') {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Izin Kamera Ditolak', 'Aktifkan izin kamera agar dapat mengambil pas foto.');
          return;
        }
        const res = await ImagePicker.launchCameraAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [3, 4],
          quality: 0.6,
          base64: true,
        });
        if (!res.canceled && res.assets?.[0]) {
          await uploadGuruPhotoAsset(res.assets[0]);
        }
      } else {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (status !== 'granted') {
          Alert.alert('Izin Galeri Ditolak', 'Aktifkan izin galeri agar dapat memilih pas foto.');
          return;
        }
        const res = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [3, 4],
          quality: 0.6,
          base64: true,
        });
        if (!res.canceled && res.assets?.[0]) {
          await uploadGuruPhotoAsset(res.assets[0]);
        }
      }
    } catch (err: any) {
      console.error(err);
      Alert.alert('Gagal Memilih Foto', err?.message || 'Terjadi kesalahan saat membuka kamera/galeri.');
    }
  };

  const handleChoosePhoto = () => {
    if (isUploadingPhoto || isSaving) return;
    Alert.alert('Ganti Foto Profil', 'Pilih sumber foto profil baru:', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Ambil dari Kamera', onPress: () => pickGuruPhoto('camera') },
      { text: 'Pilih dari Galeri', onPress: () => pickGuruPhoto('gallery') },
    ]);
  };

  const handleSave = async () => {
    if (!guru) return;

    const cleanNik = String(formData.nik || '').replace(/[^0-9]/g, '');
    const errNik = validateNik(cleanNik);
    setNikError(errNik);
    if (errNik) {
      Alert.alert('Periksa NIK', errNik);
      return;
    }

    setIsSaving(true);
    try {
      if (cleanNik !== String(guru.nik || '').trim()) {
        const { data: existingNik, error: checkErr } = await supabase
          .from('data_guru')
          .select('id, nama')
          .eq('nik', cleanNik)
          .neq('id', guru.id)
          .maybeSingle();

        if (checkErr) throw checkErr;
        if (existingNik) {
          const dupMsg = 'NIK tersebut sudah terdaftar pada pegawai lain. Periksa kembali 16 digit NIK.';
          setNikError(dupMsg);
          Alert.alert('NIK Sudah Digunakan', dupMsg);
          return;
        }
      }

      const updatePayload = {
        nik: cleanNik,
        no_wa: formData.no_wa || null,
        tempat_lahir: formData.tempat_lahir || null,
        tanggal_lahir: formData.tanggal_lahir || null,
        agama: formData.agama || null,
        status_perkawinan: formData.status_perkawinan || null,
        pendidikan: formData.pendidikan || null,
        alamat: formData.alamat || null,
        nama_ibu: formData.nama_ibu || null,
      };

      const { error } = await supabase
        .from('data_guru')
        .update(updatePayload)
        .eq('id', guru.id);

      if (error) throw error;

      const updatedGuru = { ...guru, ...updatePayload };
      const storedUser = JSON.parse((await AsyncStorage.getItem('user_guru')) || '{}');
      await AsyncStorage.setItem('user_guru', JSON.stringify({ ...storedUser, ...updatedGuru }));

      const nikChanged = cleanNik !== String(guru.nik || '').trim();
      setGuru(updatedGuru);
      setFormData(updatedGuru);
      setNikError('');
      setIsEditing(false);

      Alert.alert(
        'Profil Diperbarui',
        nikChanged
          ? 'Biodata dan NIK baru berhasil disimpan. Gunakan NIK baru saat masuk kembali.'
          : 'Perubahan biodata berhasil disimpan.'
      );
    } catch (err: any) {
      console.error(err);
      Alert.alert('Gagal Menyimpan', err?.message || 'Terjadi kesalahan saat menyimpan perubahan profil.');
    } finally {
      setIsSaving(false);
    }
  };

  const getInitials = (name: string) => {
    if (!name) return 'P';
    return name
      .split(' ')
      .filter(Boolean)
      .map((n: string) => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();
  };

  const allRoles = orderedRoles.map((r) => ({
    ...r,
    detail:
      r.key === 'wali_kelas' && waliClasses.length > 0
        ? `Kelas ${waliClasses.map((k: any) => k.nama_kelas).join(', ')}`
        : '',
  }));
  const isAktif = !guru?.tanggal_keluar;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* FIXED SOLID HEADER (Standar SKILL.md 4B) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerRow}>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Profil Pegawai
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              Biodata pribadi, NIK login, &amp; preferensi
            </Text>
          </View>

          {guru ? (
            <TouchableOpacity
              style={[styles.headerActionBtn, isEditing && styles.headerActionBtnCancel]}
              onPress={handleToggleEdit}
              disabled={isSaving}
              activeOpacity={0.8}
              hitSlop={8}
              accessibilityLabel={isEditing ? 'Batal edit profil' : 'Edit profil'}
            >
              {isEditing ? <X size={19} color="#FFFFFF" /> : <Edit2 size={18} color="#FFFFFF" />}
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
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
          keyboardShouldPersistTaps="handled"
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
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={fetchProfil}
                activeOpacity={0.8}
              >
                <RotateCcw size={13} color="#FFFFFF" />
                <Text style={styles.retryBtnText}>Coba Lagi</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {isLoading && !guru ? (
            <ProfilGuruSkeleton />
          ) : !guru ? (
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
              {/* KARTU IDENTITAS PEGAWAI */}
              <View style={styles.identityCard}>
                <View style={styles.identityRow}>
                  <TouchableOpacity
                    style={styles.avatarContainer}
                    onPress={handleChoosePhoto}
                    disabled={isUploadingPhoto || isSaving}
                    activeOpacity={0.8}
                    accessibilityLabel="Ganti foto profil"
                  >
                    {guru.foto_url ? (
                      <Image source={{ uri: guru.foto_url }} style={styles.avatarImage} />
                    ) : (
                      <Text style={styles.avatarText}>{getInitials(guru.nama)}</Text>
                    )}

                    {/* Inline Upload Loader (Standar SKILL.md 4F Tipe 6) */}
                    {isUploadingPhoto && (
                      <View style={styles.avatarUploadOverlay}>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      </View>
                    )}
                  </TouchableOpacity>

                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.guruName} numberOfLines={2}>
                      {guru.nama}
                    </Text>
                    <Text style={styles.guruNik} numberOfLines={1}>
                      NIK: {guru.nik || 'Belum terdaftar'}
                    </Text>
                    <View style={styles.badgeWrap}>
                      {isAktif && (
                        <View style={styles.activeBadge}>
                          <CheckCircle2 size={12} color="#047857" />
                          <Text style={styles.activeText}>Pegawai Aktif</Text>
                        </View>
                      )}
                      {allRoles[0] ? (
                        <View style={styles.primaryRolePill}>
                          <Text style={styles.primaryRolePillText}>{allRoles[0].label}</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </View>

                <View style={styles.identityActionRow}>
                  <TouchableOpacity
                    style={styles.photoInlineBtn}
                    onPress={handleChoosePhoto}
                    disabled={isUploadingPhoto || isSaving}
                    activeOpacity={0.8}
                  >
                    {isUploadingPhoto ? (
                      <>
                        <ActivityIndicator size="small" color="#1E257F" />
                        <Text style={styles.photoInlineBtnText}>Mengunggah...</Text>
                      </>
                    ) : (
                      <>
                        <Camera size={15} color="#1E257F" />
                        <Text style={styles.photoInlineBtnText}>Ganti Foto</Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.editInlineBtn, isEditing && styles.editInlineBtnCancel]}
                    onPress={handleToggleEdit}
                    disabled={isSaving || isUploadingPhoto}
                    activeOpacity={0.8}
                  >
                    {isEditing ? (
                      <>
                        <X size={15} color="#475569" />
                        <Text style={styles.editInlineBtnCancelText}>Batal</Text>
                      </>
                    ) : (
                      <>
                        <Edit2 size={15} color="#FFFFFF" />
                        <Text style={styles.editInlineBtnText}>Edit Biodata &amp; NIK</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              {/* DATA PRIBADI */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionIconBox}>
                    <User size={18} color="#1E257F" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sectionTitle}>Data Pribadi</Text>
                    {isEditing && (
                      <Text style={styles.editModeHint}>Mode edit aktif · tekan Simpan di bawah</Text>
                    )}
                  </View>
                </View>

                <View style={styles.sectionBody}>
                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Nama Lengkap (Diatur Admin)</Text>
                    <TextInput
                      style={[styles.inputField, styles.inputDisabled]}
                      value={guru.nama || ''}
                      editable={false}
                    />
                  </View>

                  {/* FIELD NIK (Bisa Diedit Sendiri oleh Guru) */}
                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>NIK (16 Digit) *</Text>
                    <Text style={styles.fieldHelper}>
                      Digunakan sebagai identitas login akun {getSapaanPegawai()}.
                    </Text>
                    <View style={styles.inputWithIcon}>
                      <KeyRound
                        size={17}
                        color={isEditing ? '#1E257F' : '#64748B'}
                        style={styles.inputIcon}
                      />
                      <TextInput
                        style={[
                          styles.inputField,
                          styles.inputFieldWithIcon,
                          styles.monoField,
                          isEditing && !isSaving ? styles.inputActive : styles.inputDisabled,
                          nikError ? styles.inputError : null,
                        ]}
                        value={formData.nik || ''}
                        onChangeText={(t) => {
                          const digits = t.replace(/[^0-9]/g, '').slice(0, 16);
                          setFormData({ ...formData, nik: digits });
                          if (nikError) setNikError(validateNik(digits));
                        }}
                        onBlur={() => {
                          if (isEditing) setNikError(validateNik(formData.nik));
                        }}
                        keyboardType="number-pad"
                        maxLength={16}
                        editable={isEditing && !isSaving}
                        placeholder="Masukkan 16 digit NIK"
                        placeholderTextColor="#94A3B8"
                      />
                    </View>
                    {nikError ? (
                      <View style={styles.inlineErrorRow}>
                        <AlertCircle size={13} color="#B91C1C" />
                        <Text style={styles.inlineErrorText}>{nikError}</Text>
                      </View>
                    ) : null}
                  </View>

                  <View style={styles.inputRow}>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={styles.inputLabel}>Tempat Lahir</Text>
                      <TextInput
                        style={[
                          styles.inputField,
                          isEditing && !isSaving ? styles.inputActive : styles.inputDisabled,
                        ]}
                        value={formData.tempat_lahir || ''}
                        onChangeText={(t) => setFormData({ ...formData, tempat_lahir: t })}
                        editable={isEditing && !isSaving}
                      />
                    </View>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={styles.inputLabel}>Tgl Lahir (YYYY-MM-DD)</Text>
                      <TextInput
                        style={[
                          styles.inputField,
                          isEditing && !isSaving ? styles.inputActive : styles.inputDisabled,
                        ]}
                        value={formData.tanggal_lahir || ''}
                        onChangeText={(t) => setFormData({ ...formData, tanggal_lahir: t })}
                        editable={isEditing && !isSaving}
                        placeholder="1995-08-17"
                        placeholderTextColor="#94A3B8"
                      />
                    </View>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>No. WhatsApp</Text>
                    <View style={styles.inputWithIcon}>
                      <Phone
                        size={17}
                        color={isEditing ? '#1E257F' : '#64748B'}
                        style={styles.inputIcon}
                      />
                      <TextInput
                        style={[
                          styles.inputField,
                          styles.inputFieldWithIcon,
                          isEditing && !isSaving ? styles.inputActive : styles.inputDisabled,
                        ]}
                        value={formData.no_wa || ''}
                        onChangeText={(t) => setFormData({ ...formData, no_wa: t })}
                        keyboardType="phone-pad"
                        editable={isEditing && !isSaving}
                      />
                    </View>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Agama</Text>
                    <TextInput
                      style={[
                        styles.inputField,
                        isEditing && !isSaving ? styles.inputActive : styles.inputDisabled,
                      ]}
                      value={formData.agama || ''}
                      onChangeText={(t) => setFormData({ ...formData, agama: t })}
                      editable={isEditing && !isSaving}
                      placeholder="Islam / Kristen / dsb"
                      placeholderTextColor="#94A3B8"
                    />
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Pendidikan Terakhir</Text>
                    <TextInput
                      style={[
                        styles.inputField,
                        isEditing && !isSaving ? styles.inputActive : styles.inputDisabled,
                      ]}
                      value={formData.pendidikan || ''}
                      onChangeText={(t) => setFormData({ ...formData, pendidikan: t })}
                      editable={isEditing && !isSaving}
                    />
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Status Perkawinan</Text>
                    <TextInput
                      style={[
                        styles.inputField,
                        isEditing && !isSaving ? styles.inputActive : styles.inputDisabled,
                      ]}
                      value={formData.status_perkawinan || ''}
                      onChangeText={(t) => setFormData({ ...formData, status_perkawinan: t })}
                      editable={isEditing && !isSaving}
                    />
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.inputLabel}>Nama Ibu Kandung</Text>
                    <TextInput
                      style={[
                        styles.inputField,
                        isEditing && !isSaving ? styles.inputActive : styles.inputDisabled,
                      ]}
                      value={formData.nama_ibu || ''}
                      onChangeText={(t) => setFormData({ ...formData, nama_ibu: t })}
                      editable={isEditing && !isSaving}
                    />
                  </View>

                  <View style={[styles.inputGroup, { marginBottom: 0 }]}>
                    <Text style={styles.inputLabel}>Alamat Lengkap</Text>
                    <View style={styles.inputWithIcon}>
                      <MapPin
                        size={17}
                        color={isEditing ? '#1E257F' : '#64748B'}
                        style={[styles.inputIcon, { top: 14 }]}
                      />
                      <TextInput
                        style={[
                          styles.inputField,
                          styles.inputFieldWithIcon,
                          { minHeight: 84, textAlignVertical: 'top' },
                          isEditing && !isSaving ? styles.inputActive : styles.inputDisabled,
                        ]}
                        value={formData.alamat || ''}
                        onChangeText={(t) => setFormData({ ...formData, alamat: t })}
                        multiline
                        editable={isEditing && !isSaving}
                      />
                    </View>
                  </View>
                </View>

                {isEditing && (
                  <View style={styles.saveActionArea}>
                    <TouchableOpacity
                      style={styles.cancelSaveBtn}
                      onPress={handleToggleEdit}
                      disabled={isSaving}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.cancelSaveText}>Batal</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.saveBtn, isSaving && { opacity: 0.7 }]}
                      onPress={handleSave}
                      disabled={isSaving}
                      activeOpacity={0.85}
                    >
                      {isSaving ? (
                        <ActivityIndicator color="#FFFFFF" size="small" />
                      ) : (
                        <Save size={17} color="#FFFFFF" />
                      )}
                      <Text style={styles.saveBtnText}>
                        {isSaving ? 'Menyimpan profil...' : 'Simpan Perubahan'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {/* DATA KEPEGAWAIAN */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionIconBox}>
                    <Briefcase size={18} color="#1E257F" />
                  </View>
                  <Text style={styles.sectionTitle}>Data Kepegawaian</Text>
                </View>
                <View style={styles.sectionListBody}>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>Status Pegawai</Text>
                    <Text style={[styles.infoValue, { fontFamily: undefined }]}>{guru.status_pegawai || '-'}</Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>NIP</Text>
                    <Text style={styles.infoValue}>{guru.nip || '-'}</Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>NUPTK</Text>
                    <Text style={styles.infoValue}>{guru.nuptk || '-'}</Text>
                  </View>
                  <View style={styles.infoRow}>
                    <Text style={styles.infoLabel}>NIY</Text>
                    <Text style={styles.infoValue}>{guru.niy || '-'}</Text>
                  </View>
                  <View style={[styles.infoRow, { borderBottomWidth: 0 }]}>
                    <Text style={styles.infoLabel}>Tanggal Masuk</Text>
                    <Text style={[styles.infoValue, { fontFamily: undefined }]}>
                      {guru.tanggal_masuk
                        ? new Date(guru.tanggal_masuk).toLocaleDateString('id-ID', {
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric',
                          })
                        : '-'}
                    </Text>
                  </View>
                </View>
              </View>

              {/* JABATAN & AKSES */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionIconBox}>
                    <Shield size={18} color="#1E257F" />
                  </View>
                  <Text style={styles.sectionTitle}>Jabatan &amp; Akses</Text>
                </View>
                <View style={styles.sectionBody}>
                  {allRoles.length > 0 ? (
                    <View style={styles.roleGrid}>
                      {allRoles.map((role, idx) => (
                        <View
                          key={`${role.key}-${idx}`}
                          style={[
                            styles.roleBadge,
                            role.isPrimary && styles.roleBadgePrimary,
                          ]}
                        >
                          <Text style={styles.roleText}>
                            {role.detail ? `${role.label} (${role.detail})` : role.label}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.emptyText}>Belum ada jabatan yang ditetapkan.</Text>
                  )}
                </View>
              </View>

              {/* PREFERENSI APLIKASI */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionIconBox}>
                    <Settings size={18} color="#1E257F" />
                  </View>
                  <Text style={styles.sectionTitle}>Preferensi Aplikasi</Text>
                </View>
                <View style={styles.sectionListBody}>
                  <View style={styles.prefItem}>
                    <View style={styles.prefItemLeft}>
                      <View style={styles.prefIconContainer}>
                        <Bell size={18} color="#1E257F" />
                      </View>
                      <Text style={styles.prefItemText}>Notifikasi Pengingat</Text>
                    </View>
                    <Switch
                      value={isPushEnabled}
                      onValueChange={togglePushNotif}
                      trackColor={{ false: '#CBD5E1', true: '#C7D2FE' }}
                      thumbColor={isPushEnabled ? '#1E257F' : '#F8F9FA'}
                    />
                  </View>

                  <TouchableOpacity
                    style={[styles.prefItem, styles.prefItemDivider]}
                    onPress={() => Alert.alert('Bersihkan Cache', 'Cache aplikasi telah dibersihkan.')}
                    activeOpacity={0.8}
                  >
                    <View style={styles.prefItemLeft}>
                      <View style={styles.prefIconContainer}>
                        <Trash2 size={18} color="#1E257F" />
                      </View>
                      <Text style={styles.prefItemText}>Bersihkan Cache</Text>
                    </View>
                    <ChevronRight size={18} color="#64748B" />
                  </TouchableOpacity>
                </View>
              </View>

              {/* BANTUAN & DUKUNGAN */}
              <View style={styles.sectionCard}>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionIconBox}>
                    <HelpCircle size={18} color="#1E257F" />
                  </View>
                  <Text style={styles.sectionTitle}>Bantuan &amp; Dukungan</Text>
                </View>
                <View style={styles.sectionListBody}>
                  <TouchableOpacity
                    style={styles.prefItem}
                    onPress={() =>
                      Alert.alert('Pusat Bantuan', 'Silakan hubungi operator sekolah untuk bantuan lebih lanjut.')
                    }
                    activeOpacity={0.8}
                  >
                    <View style={styles.prefItemLeft}>
                      <View style={styles.prefIconContainer}>
                        <HelpCircle size={18} color="#1E257F" />
                      </View>
                      <Text style={styles.prefItemText}>Pusat Bantuan</Text>
                    </View>
                    <ChevronRight size={18} color="#64748B" />
                  </TouchableOpacity>
                </View>
              </View>

              {/* LOGOUT */}
              <TouchableOpacity
                style={styles.logoutBtn}
                onPress={handleLogout}
                activeOpacity={0.8}
              >
                <LogOut size={18} color="#B91C1C" />
                <Text style={styles.logoutText}>Keluar dari Akun</Text>
              </TouchableOpacity>

              <Text style={styles.versionText}>SIAKAD SMP IT Hidayatul Mubtadi-ien</Text>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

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
  headerActionBtnCancel: {
    backgroundColor: '#DC2626',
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
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  avatarImage: { width: '100%', height: '100%', resizeMode: 'cover' },
  avatarUploadOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(30, 37, 127, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 24, fontWeight: '800', color: '#1E257F' },
  guruName: { fontSize: 17, fontWeight: '700', color: '#1E257F' },
  guruNik: {
    fontSize: 12,
    color: '#475569',
    marginTop: 3,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontWeight: '600',
  },
  badgeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  activeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
    gap: 4,
  },
  activeText: { color: '#047857', fontSize: 11, fontWeight: '700' },
  primaryRolePill: {
    backgroundColor: '#84D43F',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 99,
  },
  primaryRolePillText: { color: '#1E257F', fontSize: 11, fontWeight: '700' },

  identityActionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  photoInlineBtn: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: '#ECEEFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  photoInlineBtnText: { color: '#1E257F', fontSize: 12.5, fontWeight: '700' },
  editInlineBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    backgroundColor: '#1E257F',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  editInlineBtnText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  editInlineBtnCancel: {
    backgroundColor: '#F1F3F5',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  editInlineBtnCancelText: { color: '#475569', fontSize: 12.5, fontWeight: '700' },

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
  sectionHeader: {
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
  editModeHint: { fontSize: 11, color: '#166534', fontWeight: '600', marginTop: 1 },
  sectionBody: { padding: 16 },
  sectionListBody: { paddingHorizontal: 16 },

  inputRow: { flexDirection: 'row', gap: 10 },
  inputGroup: { marginBottom: 14 },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 5,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  fieldHelper: { fontSize: 11, color: '#475569', marginBottom: 6, lineHeight: 16 },
  inputField: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: '#1A1818',
    fontWeight: '500',
    minHeight: 44,
  },
  monoField: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  inputDisabled: { backgroundColor: '#F8F9FA', color: '#475569', borderColor: '#E2E8F0' },
  inputActive: { borderColor: '#1E257F', backgroundColor: '#FFFFFF' },
  inputError: { borderColor: '#DC2626', backgroundColor: '#FEF2F2' },
  inputWithIcon: { position: 'relative', justifyContent: 'center' },
  inputIcon: { position: 'absolute', left: 12, zIndex: 1 },
  inputFieldWithIcon: { paddingLeft: 38 },
  inlineErrorRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  inlineErrorText: { fontSize: 11, color: '#B91C1C', fontWeight: '600', flex: 1 },

  saveActionArea: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#F8F9FA',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  cancelSaveBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelSaveText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  saveBtn: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E257F',
    paddingHorizontal: 18,
    borderRadius: 12,
    gap: 8,
  },
  saveBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },

  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 12,
  },
  infoLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1A1818',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },

  roleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  roleBadge: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
  },
  roleBadgePrimary: {
    backgroundColor: '#84D43F',
  },
  roleText: { color: '#1E257F', fontWeight: '700', fontSize: 12 },
  emptyText: { color: '#475569', fontSize: 12 },

  prefItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    paddingVertical: 10,
  },
  prefItemDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  prefItemLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  prefIconContainer: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#ECEEFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  prefItemText: { fontSize: 14, color: '#1A1818', fontWeight: '600' },

  logoutBtn: {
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
  logoutText: { color: '#B91C1C', fontWeight: '700', fontSize: 14 },
  versionText: { textAlign: 'center', color: '#475569', fontSize: 11, marginTop: 4 },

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
});
