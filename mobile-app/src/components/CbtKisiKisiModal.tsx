import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  X,
  Sparkles,
  Plus,
  Trash2,
  Save,
  Send,
  EyeOff,
  BookOpen,
  Lightbulb,
  AlertTriangle,
  ShieldCheck,
  ClipboardList,
  CheckCircle2,
} from 'lucide-react-native';
import { supabase } from '../../services/supabaseClient';
import {
  parseBankDeskripsiMeta,
  serializeBankDeskripsiMeta,
  computeSoalComposition,
  generateKisiKisiFromSoal,
  isKisiKisiOutdated,
  normalizeDifficultyLevel,
  resolveAllowedDifficultyLevels,
  createSoalDifficultyMetaFromChoice,
  formatSoalDifficultySummary,
  DifficultyLevel,
  KisiKisiItem,
  SoalDifficultyMeta,
} from '../utils/cbtKisiKisiHelper';

const BENTUK_OPTIONS = ['PG', 'Isian', 'Esai', 'PG & Isian', 'PG & Esai', 'PG, Isian & Esai'];
const LEVEL_OPTIONS: Array<DifficultyLevel> = ['Mudah', 'Menengah', 'Susah'];

interface CbtKisiKisiModalProps {
  visible: boolean;
  onClose: () => void;
  bank: any;
  initialSoalList?: any[] | null;
  canEdit?: boolean;
  onSaved?: (updatedBank: any) => void;
}

export default function CbtKisiKisiModal({
  visible,
  onClose,
  bank,
  initialSoalList = null,
  canEdit = true,
  onSaved,
}: CbtKisiKisiModalProps) {
  const insets = useSafeAreaInsets();
  const [loadingInit, setLoadingInit] = useState(false);
  const [soalList, setSoalList] = useState<any[]>([]);
  const [tpList, setTpList] = useState<any[]>([]);

  const [catatanAsli, setCatatanAsli] = useState('');
  const [statusTayang, setStatusTayang] = useState<'draft' | 'published'>('draft');
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [sourceSoalCount, setSourceSoalCount] = useState(0);
  const [sourceEngine, setSourceEngine] = useState('manual');
  const [ringkasan, setRingkasan] = useState('');
  const [items, setItems] = useState<KisiKisiItem[]>([]);
  const [tipsBelajar, setTipsBelajar] = useState<string[]>([]);
  const [hasExistingKisi, setHasExistingKisi] = useState(false);
  const [soalDifficultyMeta, setSoalDifficultyMeta] = useState<SoalDifficultyMeta | null>(null);
  const [detectedDifficultyFromBank, setDetectedDifficultyFromBank] = useState<SoalDifficultyMeta | null>(null);

  const [generatingAi, setGeneratingAi] = useState(false);
  const [aiProgress, setAiProgress] = useState({ percent: 0, stageText: '' });
  const [saving, setSaving] = useState(false);

  const komposisi = useMemo(() => computeSoalComposition(soalList), [soalList]);
  const namaMapel = bank?.data_mapel?.nama_mapel || bank?.mapelNama || bank?.judul || 'Mata Pelajaran';
  const tingkatKelas = String(bank?.tingkat_kelas || bank?.tingkat || '7');
  const jenisUjian = bank?.jenis_ujian || 'PSAS';

  const isOutdated = useMemo(
    () =>
      hasExistingKisi &&
      isKisiKisiOutdated(
        {
          status: statusTayang,
          published_at: publishedAt,
          updated_at: '',
          source_soal_count: sourceSoalCount,
          source_engine: sourceEngine,
          komposisi,
          ringkasan,
          tips_belajar: tipsBelajar,
          items,
        },
        soalList.length
      ),
    [hasExistingKisi, sourceSoalCount, soalList.length]
  );

  useEffect(() => {
    if (!visible || !bank?.id) return;
    let active = true;

    const loadData = async () => {
      setLoadingInit(true);
      try {
        const { catatan, kisiKisi, soalDifficulty } = parseBankDeskripsiMeta(bank.deskripsi);
        if (!active) return;

        setCatatanAsli(catatan);
        setDetectedDifficultyFromBank(soalDifficulty || null);
        setSoalDifficultyMeta(soalDifficulty || null);
        if (kisiKisi) {
          setHasExistingKisi(true);
          setStatusTayang(kisiKisi.status || 'draft');
          setPublishedAt(kisiKisi.published_at || null);
          setSourceSoalCount(kisiKisi.source_soal_count || 0);
          setSourceEngine(kisiKisi.source_engine || 'manual');
          setRingkasan(kisiKisi.ringkasan || '');
          setItems(kisiKisi.items || []);
          setTipsBelajar(kisiKisi.tips_belajar || []);
        } else {
          setHasExistingKisi(false);
          setStatusTayang('draft');
          setPublishedAt(null);
          setSourceSoalCount(0);
          setSourceEngine('manual');
          setRingkasan('');
          setItems([]);
          setTipsBelajar([]);
        }

        const soalPromise =
          Array.isArray(initialSoalList) && initialSoalList.length > 0
            ? Promise.resolve({ data: initialSoalList })
            : supabase
                .from('cbt_soal')
                .select('id, nomor_urut, jenis_soal, pertanyaan')
                .eq('bank_soal_id', bank.id)
                .order('nomor_urut', { ascending: true });

        const tpPromise = bank.mapel_id
          ? supabase
              .from('tujuan_pembelajaran')
              .select('id, tujuan_pembelajaran, id_kelas, semester, tahun_pelajaran')
              .eq('id_mapel', bank.mapel_id)
              .eq('status', true)
          : Promise.resolve({ data: [] });

        const [soalRes, tpRes] = await Promise.all([soalPromise, tpPromise]);
        if (!active) return;

        setSoalList(soalRes.data || []);
        const allTps = tpRes.data || [];
        const targetTingkat = String(tingkatKelas || '').trim();
        const isAllGrade = !targetTingkat || targetTingkat.toLowerCase() === 'semua';
        const matchedTps = isAllGrade
          ? allTps
          : allTps.filter((tp: any) => {
              const tk = String(tp.id_kelas || '').trim();
              return tk === targetTingkat;
            });
        setTpList(matchedTps);
      } catch (err) {
        console.error('Gagal memuat data kisi-kisi:', err);
      } finally {
        if (active) setLoadingInit(false);
      }
    };

    loadData();
    return () => {
      active = false;
    };
  }, [visible, bank?.id, bank?.deskripsi]);

  const handleGenerateAi = async () => {
    if (soalList.length === 0) {
      Alert.alert('Belum Ada Soal', 'Tambahkan minimal 1 butir soal terlebih dahulu agar AI dapat menyusun kisi-kisi.');
      return;
    }

    setGeneratingAi(true);
    setAiProgress({ percent: 10, stageText: 'Menyiapkan rangkuman materi soal...' });
    try {
      const generated = await generateKisiKisiFromSoal({
        soalList,
        tpList,
        namaMapel,
        tingkatKelas,
        jenisUjian,
        soalDifficulty: soalDifficultyMeta,
        onProgress: (info) => setAiProgress(info),
      });

      setRingkasan(generated.ringkasan || '');
      setItems(generated.items || []);
      setTipsBelajar(generated.tips_belajar || []);
      setSourceSoalCount(generated.source_soal_count || soalList.length);
      setSourceEngine(generated.source_engine || 'local');

      Alert.alert(
        'Kisi-Kisi Berhasil Disusun',
        generated.source_engine === 'local'
          ? 'Kisi-kisi disusun otomatis dari Tujuan Pembelajaran & topik soal. Silakan tinjau/edit lalu ketuk Terbitkan.'
          : 'Kisi-kisi berhasil dirangkum oleh AI tanpa membocorkan soal & kunci jawaban. Silakan tinjau lalu ketuk Terbitkan.'
      );
    } catch (err: any) {
      Alert.alert('Gagal Menyusun Kisi-Kisi', err?.message || 'Terjadi kesalahan.');
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleAddItem = () => {
    const allowedLevels = resolveAllowedDifficultyLevels(soalDifficultyMeta, soalList);
    setItems((prev) => [
      ...prev,
      {
        id: `kk-${Date.now()}-${prev.length + 1}`,
        materi: '',
        indikator: '',
        bentuk_soal: komposisi.pg > 0 ? 'PG' : komposisi.esai > 0 ? 'Esai' : 'Isian',
        level_kognitif: allowedLevels[0] || 'Menengah',
        jumlah_soal: 1,
      },
    ]);
  };

  const handleUpdateItem = (index: number, field: keyof KisiKisiItem, value: any) => {
    setItems((prev) => prev.map((it, idx) => (idx === index ? { ...it, [field]: value } : it)));
  };

  const handleRemoveItem = (index: number) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleSave = async (targetStatus: 'draft' | 'published') => {
    const cleanedItems: KisiKisiItem[] = items
      .map((it, idx) => ({
        id: it.id || `kk-${idx + 1}`,
        materi: String(it.materi || '').trim(),
        indikator: String(it.indikator || '').trim(),
        bentuk_soal: String(it.bentuk_soal || 'PG').trim(),
        level_kognitif: normalizeDifficultyLevel(it.level_kognitif),
        jumlah_soal: Math.max(0, Number(it.jumlah_soal) || 0),
      }))
      .filter((it) => Boolean(it.materi || it.indikator));

    if (cleanedItems.length === 0) {
      Alert.alert(
        'Kisi-Kisi Kosong',
        'Ketuk "Susun Kisi-Kisi AI" atau tambahkan minimal 1 poin kisi-kisi terlebih dahulu.'
      );
      return;
    }

    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const kisiPayload = {
        status: targetStatus,
        published_at: targetStatus === 'published' ? publishedAt || nowIso : null,
        updated_at: nowIso,
        source_soal_count: soalList.length || Number(bank.total_soal) || 0,
        source_engine: sourceEngine || 'manual',
        komposisi:
          komposisi.total > 0
            ? komposisi
            : { pg: 0, isian: 0, esai: 0, total: Number(bank.total_soal) || 0 },
        ringkasan: String(ringkasan || '').trim(),
        tips_belajar: tipsBelajar.map((t) => String(t || '').trim()).filter(Boolean),
        items: cleanedItems,
      };

      const existingMeta = parseBankDeskripsiMeta(bank.deskripsi);
      const encodedDeskripsi = serializeBankDeskripsiMeta({
        catatan: catatanAsli,
        kisiKisi: kisiPayload,
        keyboardAman: existingMeta.keyboardAman,
        soalDifficulty: soalDifficultyMeta || existingMeta.soalDifficulty,
      });

      const { error } = await supabase
        .from('cbt_bank_soal')
        .update({ deskripsi: encodedDeskripsi, updated_at: nowIso })
        .eq('id', bank.id);

      if (error) throw error;

      setHasExistingKisi(true);
      setStatusTayang(targetStatus);
      setPublishedAt(kisiPayload.published_at);
      setSourceSoalCount(kisiPayload.source_soal_count);

      if (onSaved) {
        onSaved({ ...bank, deskripsi: encodedDeskripsi, updated_at: nowIso });
      }

      Alert.alert(
        targetStatus === 'published' ? 'Berhasil Diterbitkan' : 'Tersimpan sebagai Draf',
        targetStatus === 'published'
          ? `Kisi-kisi ${namaMapel} (Kelas ${tingkatKelas}) kini tampil di HP & Portal Web siswa.`
          : 'Kisi-kisi disimpan sebagai draf dan belum tampil di HP siswa.'
      );
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Tidak dapat menyimpan kisi-kisi.');
    } finally {
      setSaving(false);
    }
  };

  if (!bank) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <View style={styles.sheet}>
          {/* Centered Floating Overlay saat AI bekerja */}
          {generatingAi && (
            <View style={styles.aiOverlay}>
              <View style={styles.aiOverlayCard}>
                <LinearGradient colors={['#7c3aed', '#4f46e5']} style={styles.aiOverlayIcon}>
                  <Sparkles size={24} color="#ffffff" />
                </LinearGradient>
                <Text style={styles.aiOverlayTitle}>Menyusun Kisi-Kisi Ujian</Text>
                <Text style={styles.aiOverlayDesc}>{aiProgress.stageText || 'Memproses...'}</Text>
                <View style={styles.aiBarTrack}>
                  <View
                    style={[
                      styles.aiBarFill,
                      { width: `${Math.min(100, Math.max(10, aiProgress.percent || 15))}%` as any },
                    ]}
                  />
                </View>
                <Text style={styles.aiOverlayPct}>{aiProgress.percent || 15}%</Text>
              </View>
            </View>
          )}

          {/* Header Modal Fixed */}
          <LinearGradient colors={['#1E257F', '#2f38a8']} style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIconBox}>
                <ClipboardList size={18} color="#ffffff" />
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.headerTitleRow}>
                  <Text style={styles.headerTitle} numberOfLines={1}>
                    Kisi-Kisi: {namaMapel}
                  </Text>
                  <View
                    style={[
                      styles.statusBadge,
                      statusTayang === 'published' && hasExistingKisi
                        ? { backgroundColor: '#84D43F' }
                        : hasExistingKisi
                        ? { backgroundColor: '#fde68a' }
                        : { backgroundColor: 'rgba(255,255,255,0.2)' },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusBadgeText,
                        statusTayang === 'published' && hasExistingKisi
                          ? { color: '#1E257F' }
                          : hasExistingKisi
                          ? { color: '#92400e' }
                          : { color: '#ffffff' },
                      ]}
                    >
                      {statusTayang === 'published' && hasExistingKisi
                        ? 'Terbit'
                        : hasExistingKisi
                        ? 'Draf'
                        : 'Baru'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.headerSub} numberOfLines={1}>
                  Kelas {tingkatKelas} • {jenisUjian} • {bank.judul || bank.kode_bank}
                </Text>
              </View>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <X size={18} color="#ffffff" />
            </TouchableOpacity>
          </LinearGradient>

          {/* Body */}
          {loadingInit ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color="#1E257F" />
              <Text style={styles.loadingText}>Memuat komposisi soal & kisi-kisi...</Text>
            </View>
          ) : (
            <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
              {/* Komposisi & Tombol AI */}
              <View style={styles.card}>
                <View style={styles.cardTitleRow}>
                  <BookOpen size={15} color="#1E257F" />
                  <Text style={styles.cardTitle}>Komposisi Soal Aktual ({komposisi.total} Soal)</Text>
                </View>
                <View style={styles.chipRow}>
                  <View style={[styles.chip, { backgroundColor: '#ECEEFF' }]}>
                    <Text style={[styles.chipText, { color: '#1E257F' }]}>PG: {komposisi.pg}</Text>
                  </View>
                  <View style={[styles.chip, { backgroundColor: '#fffbeb' }]}>
                    <Text style={[styles.chipText, { color: '#b45309' }]}>Isian: {komposisi.isian}</Text>
                  </View>
                  <View style={[styles.chip, { backgroundColor: '#ecfdf5' }]}>
                    <Text style={[styles.chipText, { color: '#047857' }]}>Esai: {komposisi.esai}</Text>
                  </View>
                  <View style={[styles.chip, { backgroundColor: '#f1f5f9' }]}>
                    <Text style={[styles.chipText, { color: '#475569' }]}>TP: {tpList.length}</Text>
                  </View>
                  {sourceEngine && sourceEngine !== 'manual' && (
                    <View style={[styles.chip, { backgroundColor: '#ede9fe' }]}>
                      <Text style={[styles.chipText, { color: '#6d28d9' }]}>
                        AI: {sourceEngine === 'gemini' ? 'Gemini API' : sourceEngine === 'pollinations' ? 'Cloud AI' : 'Otomatis Lokal'}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Tingkat Kesulitan Soal (Otomatis mengikuti pengaturan saat Generate Soal AI) */}
                <View style={{ marginTop: 10, gap: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>
                      Tingkat Kesulitan Soal:
                    </Text>
                    {detectedDifficultyFromBank && (
                      <Text style={{ fontSize: 10, fontWeight: '700', color: '#047857' }}>
                        Sesuai soal: {formatSoalDifficultySummary(detectedDifficultyFromBank)}
                      </Text>
                    )}
                  </View>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {(() => {
                      const activeMode = soalDifficultyMeta?.mode || 'campuran';
                      const presets = [
                        ...(detectedDifficultyFromBank?.mode === 'kombinasi'
                          ? [
                              {
                                key: 'kombinasi',
                                label: `${formatSoalDifficultySummary(detectedDifficultyFromBank)}`,
                              },
                            ]
                          : []),
                        { key: 'mudah', label: 'Hanya Mudah' },
                        { key: 'menengah', label: 'Hanya Menengah' },
                        { key: 'susah', label: 'Hanya Susah' },
                        { key: 'campuran', label: 'Campuran' },
                      ];
                      return presets.map((p) => {
                        const isActive = activeMode === p.key;
                        return (
                          <TouchableOpacity
                            key={p.key}
                            disabled={!canEdit}
                            onPress={() => {
                              if (p.key === 'kombinasi') {
                                setSoalDifficultyMeta(detectedDifficultyFromBank);
                              } else {
                                setSoalDifficultyMeta(
                                  createSoalDifficultyMetaFromChoice(p.key, soalList.length)
                                );
                              }
                            }}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 5,
                              borderRadius: 8,
                              borderWidth: 1,
                              backgroundColor: isActive ? '#1E257F' : '#f8fafc',
                              borderColor: isActive ? '#1E257F' : '#cbd5e1',
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 11,
                                fontWeight: '700',
                                color: isActive ? '#ffffff' : '#475569',
                              }}
                            >
                              {p.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      });
                    })()}
                  </View>
                </View>

                {canEdit && (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    disabled={generatingAi || soalList.length === 0}
                    onPress={handleGenerateAi}
                    style={{ marginTop: 10, opacity: soalList.length === 0 ? 0.5 : 1 }}
                  >
                    <LinearGradient colors={['#7c3aed', '#4f46e5']} style={styles.aiBtn}>
                      <Sparkles size={15} color="#ffffff" />
                      <Text style={styles.aiBtnText}>
                        {items.length > 0 ? 'Susun Ulang Kisi-Kisi dengan AI' : 'Susun Kisi-Kisi Otomatis (AI)'}
                      </Text>
                    </LinearGradient>
                  </TouchableOpacity>
                )}
              </View>

              {/* Info Keamanan */}
              <View style={styles.safeBanner}>
                <ShieldCheck size={16} color="#059669" />
                <Text style={styles.safeBannerText}>
                  Aman Anti-Bocor: Siswa hanya menerima ringkasan kisi-kisi yang diterbitkan — teks soal & kunci jawaban tetap terlindungi.
                </Text>
              </View>

              {isOutdated && (
                <View style={styles.warnBanner}>
                  <AlertTriangle size={16} color="#d97706" />
                  <Text style={styles.warnBannerText}>
                    Jumlah soal berubah ({sourceSoalCount} → {soalList.length}). Pertimbangkan menyusun ulang atau memperbarui kisi-kisi.
                  </Text>
                </View>
              )}

              {/* Ringkasan */}
              <View style={styles.card}>
                <Text style={styles.fieldLabel}>Ringkasan Cakupan Materi Ujian</Text>
                <TextInput
                  style={[styles.input, { minHeight: 64, textAlignVertical: 'top' }]}
                  multiline
                  editable={canEdit}
                  value={ringkasan}
                  onChangeText={setRingkasan}
                  placeholder="Ringkasan singkat materi yang diujikan..."
                  placeholderTextColor="#94a3b8"
                />
              </View>

              {/* Poin Kisi-Kisi */}
              <View style={styles.card}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.fieldLabel}>Daftar Poin Kisi-Kisi ({items.length})</Text>
                  {canEdit && (
                    <TouchableOpacity style={styles.addSmallBtn} onPress={handleAddItem}>
                      <Plus size={13} color="#1E257F" />
                      <Text style={styles.addSmallBtnText}>Tambah</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {items.length === 0 ? (
                  <Text style={styles.emptyText}>
                    Belum ada poin kisi-kisi. Ketuk tombol AI di atas atau Tambah manual.
                  </Text>
                ) : (
                  items.map((it, idx) => (
                    <View key={it.id || idx} style={styles.itemBox}>
                      <View style={styles.itemHeader}>
                        <View style={styles.itemNumBadge}>
                          <Text style={styles.itemNumText}>Poin #{idx + 1}</Text>
                        </View>
                        {canEdit && (
                          <TouchableOpacity onPress={() => handleRemoveItem(idx)} style={{ padding: 4 }}>
                            <Trash2 size={14} color="#dc2626" />
                          </TouchableOpacity>
                        )}
                      </View>

                      <Text style={styles.miniLabel}>Materi Pokok</Text>
                      <TextInput
                        style={styles.input}
                        editable={canEdit}
                        value={it.materi}
                        onChangeText={(v) => handleUpdateItem(idx, 'materi', v)}
                        placeholder="Contoh: Bilangan Berpangkat"
                        placeholderTextColor="#94a3b8"
                      />

                      <Text style={styles.miniLabel}>Indikator Pencapaian</Text>
                      <TextInput
                        style={[styles.input, { minHeight: 54, textAlignVertical: 'top' }]}
                        multiline
                        editable={canEdit}
                        value={it.indikator}
                        onChangeText={(v) => handleUpdateItem(idx, 'indikator', v)}
                        placeholder="Siswa mampu..."
                        placeholderTextColor="#94a3b8"
                      />

                      <View style={styles.itemMetaRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.miniLabel}>Tingkat Kesulitan</Text>
                          <View style={styles.pillToggleRow}>
                            {LEVEL_OPTIONS.map((lvl) => {
                              const active = normalizeDifficultyLevel(it.level_kognitif) === lvl;
                              return (
                                <TouchableOpacity
                                  key={lvl}
                                  disabled={!canEdit}
                                  onPress={() => handleUpdateItem(idx, 'level_kognitif', lvl)}
                                  style={[styles.miniPill, active && styles.miniPillActive]}
                                >
                                  <Text style={[styles.miniPillText, active && styles.miniPillTextActive]}>
                                    {lvl}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        </View>
                        <View style={{ width: 72 }}>
                          <Text style={styles.miniLabel}>Est. Soal</Text>
                          <TextInput
                            style={[styles.input, { textAlign: 'center', paddingVertical: 6 }]}
                            keyboardType="numeric"
                            editable={canEdit}
                            value={String(it.jumlah_soal ?? '')}
                            onChangeText={(v) => handleUpdateItem(idx, 'jumlah_soal', v.replace(/[^0-9]/g, ''))}
                          />
                        </View>
                      </View>

                      <Text style={styles.miniLabel}>Bentuk Soal</Text>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 2 }}>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {BENTUK_OPTIONS.map((opt) => {
                            const active = it.bentuk_soal === opt;
                            return (
                              <TouchableOpacity
                                key={opt}
                                disabled={!canEdit}
                                onPress={() => handleUpdateItem(idx, 'bentuk_soal', opt)}
                                style={[styles.miniPill, active && styles.miniPillActive]}
                              >
                                <Text style={[styles.miniPillText, active && styles.miniPillTextActive]}>
                                  {opt}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </ScrollView>
                    </View>
                  ))
                )}
              </View>

              {/* Tips Belajar */}
              <View style={styles.card}>
                <View style={styles.sectionHeaderRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Lightbulb size={14} color="#d97706" />
                    <Text style={styles.fieldLabel}>Tips Belajar Siswa</Text>
                  </View>
                  {canEdit && (
                    <TouchableOpacity
                      style={[styles.addSmallBtn, { backgroundColor: '#fffbeb' }]}
                      onPress={() => setTipsBelajar((prev) => [...prev, ''])}
                    >
                      <Plus size={13} color="#b45309" />
                      <Text style={[styles.addSmallBtnText, { color: '#b45309' }]}>Tip</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {tipsBelajar.length === 0 ? (
                  <Text style={styles.emptyText}>Belum ada tips belajar.</Text>
                ) : (
                  tipsBelajar.map((tip, idx) => (
                    <View key={idx} style={styles.tipRow}>
                      <Text style={styles.tipNum}>{idx + 1}.</Text>
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        editable={canEdit}
                        value={tip}
                        onChangeText={(v) =>
                          setTipsBelajar((prev) => prev.map((t, i) => (i === idx ? v : t)))
                        }
                        placeholder="Tips belajar..."
                        placeholderTextColor="#94a3b8"
                      />
                      {canEdit && (
                        <TouchableOpacity
                          onPress={() => setTipsBelajar((prev) => prev.filter((_, i) => i !== idx))}
                          style={{ padding: 6 }}
                        >
                          <Trash2 size={14} color="#dc2626" />
                        </TouchableOpacity>
                      )}
                    </View>
                  ))
                )}
              </View>
            </ScrollView>
          )}

          {/* Footer Aksi (Aman di atas tombol navigasi bawaan HP) */}
          <View
            style={[
              styles.footer,
              { paddingBottom: Math.max(insets.bottom, Platform.OS === 'android' ? 48 : 24) + 12 },
            ]}
          >
            {canEdit ? (
              <View style={styles.footerBtnsRow}>
                {hasExistingKisi && statusTayang === 'published' && (
                  <TouchableOpacity
                    style={styles.hideBtn}
                    disabled={saving}
                    onPress={() => handleSave('draft')}
                  >
                    <EyeOff size={14} color="#b45309" />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={styles.draftBtn}
                  disabled={saving || generatingAi}
                  onPress={() => handleSave('draft')}
                >
                  <Save size={14} color="#1E257F" />
                  <Text style={styles.draftBtnText}>Simpan Draf</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.publishBtn}
                  disabled={saving || generatingAi}
                  onPress={() => handleSave('published')}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : statusTayang === 'published' ? (
                    <CheckCircle2 size={14} color="#ffffff" />
                  ) : (
                    <Send size={14} color="#ffffff" />
                  )}
                  <Text style={styles.publishBtnText}>
                    {statusTayang === 'published' ? 'Perbarui Tayang' : 'Terbitkan ke Siswa'}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity style={styles.draftBtn} onPress={onClose}>
                <Text style={styles.draftBtnText}>Tutup</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.62)',
    justifyContent: 'flex-end',
  },
  sheet: {
    height: '92%',
    backgroundColor: '#F8F9FA',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
  },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerTitle: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
    flexShrink: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  headerSub: {
    color: '#c7d2fe',
    fontSize: 11,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  loadingText: {
    fontSize: 12,
    color: '#64748b',
    fontWeight: '600',
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    padding: 14,
    paddingBottom: 28,
    gap: 12,
  },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1e293b',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '800',
  },
  aiBtn: {
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  aiBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
  safeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#ecfdf5',
    borderWidth: 1,
    borderColor: '#a7f3d0',
    borderRadius: 12,
    padding: 10,
  },
  safeBannerText: {
    flex: 1,
    fontSize: 11,
    color: '#065f46',
    lineHeight: 16,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 12,
    padding: 10,
  },
  warnBannerText: {
    flex: 1,
    fontSize: 11,
    color: '#92400e',
    lineHeight: 16,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#334155',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  addSmallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
  },
  addSmallBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1E257F',
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 12,
    color: '#0f172a',
  },
  emptyText: {
    fontSize: 12,
    color: '#94a3b8',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 14,
  },
  itemBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 13,
    padding: 11,
    gap: 6,
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  itemNumBadge: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 7,
  },
  itemNumText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '800',
  },
  miniLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748b',
    marginTop: 2,
  },
  itemMetaRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
  },
  pillToggleRow: {
    flexDirection: 'row',
    gap: 5,
    marginTop: 3,
  },
  miniPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  miniPillActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  miniPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
  },
  miniPillTextActive: {
    color: '#ffffff',
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tipNum: {
    fontSize: 12,
    fontWeight: '800',
    color: '#d97706',
    width: 18,
  },
  footer: {
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  footerBtnsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hideBtn: {
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  draftBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1E257F',
    backgroundColor: '#ffffff',
  },
  draftBtnText: {
    color: '#1E257F',
    fontSize: 12,
    fontWeight: '800',
  },
  publishBtn: {
    flex: 1.35,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: '#059669',
  },
  publishBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
  aiOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    backgroundColor: 'rgba(15,23,42,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  aiOverlayCard: {
    width: '100%',
    maxWidth: 320,
    backgroundColor: '#ffffff',
    borderRadius: 20,
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  aiOverlayIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiOverlayTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  aiOverlayDesc: {
    fontSize: 12,
    color: '#64748b',
    textAlign: 'center',
  },
  aiBarTrack: {
    width: '100%',
    height: 8,
    borderRadius: 99,
    backgroundColor: '#e2e8f0',
    overflow: 'hidden',
  },
  aiBarFill: {
    height: '100%',
    borderRadius: 99,
    backgroundColor: '#6366f1',
  },
  aiOverlayPct: {
    fontSize: 12,
    fontWeight: '800',
    color: '#4f46e5',
  },
});
