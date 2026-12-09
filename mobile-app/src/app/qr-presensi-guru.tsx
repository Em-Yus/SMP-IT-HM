import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, Image, Dimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../../services/supabaseClient';
import { QrCode, Printer, ChevronLeft, BookOpen, School, Filter, ShieldAlert, DollarSign, CheckSquare, Square, Building } from 'lucide-react-native';
import { router } from 'expo-router';

const { width } = Dimensions.get('window');

export default function QrPresensiGuruScreen() {
  const [kelasList, setKelasList] = useState<any[]>([]);
  const [ruangList, setRuangList] = useState<any[]>([]);
  const [selectedRuangIds, setSelectedRuangIds] = useState<number[]>([]);
  const [selectedKelasIds, setSelectedKelasIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);
  const [activeTab, setActiveTab] = useState<'semua' | 'kehadiran' | 'kbm'>('semua');
  const [dataLembaga, setDataLembaga] = useState<any>(null);

  useEffect(() => {
    checkRoleAndFetch();
  }, []);

  const checkRoleAndFetch = async () => {
    setLoading(true);
    try {
      const userStr = await AsyncStorage.getItem('user_guru');
      if (!userStr) {
        router.replace('/(auth)/login-guru' as any);
        return;
      }

      const userObj = JSON.parse(userStr);
      let allowed = userObj?.role === 'admin';

      if (!allowed && userObj?.id) {
        const { data: jData } = await supabase.from('jabatan_guru').select('*').eq('guru_id', userObj.id).maybeSingle();
        if (jData) {
          const roles = [jData.jabatan_utama, jData.jabatan_lain_1, jData.jabatan_lain_2, jData.jabatan_lain_3].filter(Boolean);
          allowed = roles.some((r: string) => {
            const lower = (r || '').toLowerCase();
            return lower.includes('kepala sekolah') || lower.includes('kepsek') || lower.includes('bendahara') || lower.includes('waka') || lower.includes('kurikulum') || lower.includes('operator') || lower.includes('admin');
          });
        }
      }

      setIsAuthorized(allowed);

      if (!allowed) {
        Alert.alert(
          'Akses Dibatasi',
          'Halaman Cetak QR Code hanya dapat diakses oleh Kepala Sekolah, Bendahara, dan Waka. Kurikulum.',
          [
            {
              text: 'Ke Halaman Honor',
              onPress: () => router.replace('/rekap-honor-guru' as any)
            }
          ]
        );
        setLoading(false);
        return;
      }

      const [lembagaRes, kelasRes, ruangRes] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase.from('data_kelas').select('*, data_ruang(id, kode_ruang, nama_ruang)').order('nama_kelas', { ascending: true }),
        supabase.from('data_ruang').select('*').order('nama_ruang', { ascending: true }),
      ]);

      if (lembagaRes.data) setDataLembaga(lembagaRes.data);
      if (kelasRes.error) throw kelasRes.error;

      const fetchedKelas = kelasRes.data || [];
      const fetchedRuang = ruangRes.data || [];

      setKelasList(fetchedKelas);
      setRuangList(fetchedRuang);
      setSelectedRuangIds(fetchedRuang.map((r: any) => Number(r.id)));
      setSelectedKelasIds(fetchedKelas.map((k: any) => Number(k.id)));
    } catch (err: any) {
      console.error('Error fetching data:', err);
      Alert.alert('Error', 'Gagal memuat data ruangan dan kelas.');
    } finally {
      setLoading(false);
    }
  };

  const getQrUrl = (payloadStr: string) => {
    return `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(payloadStr)}`;
  };

  const { officeRuangIds, ruangToKelasIdsMap } = useMemo(() => {
    const map: Record<number, number[]> = {};
    kelasList.forEach((k: any) => {
      if (k.ruang_id) {
        const rId = Number(k.ruang_id);
        if (!map[rId]) map[rId] = [];
        map[rId].push(Number(k.id));
      }
    });

    const offIds = ruangList
      .filter((r: any) => {
        const rId = Number(r.id);
        const hasLinkedClass = Array.isArray(map[rId]) && map[rId].length > 0;
        const nameLower = String(r.nama_ruang || '').toLowerCase();
        return !hasLinkedClass && (nameLower.includes('kantor') || nameLower.includes('teras') || nameLower.includes('guru') || nameLower.includes('gerbang'));
      })
      .map((r: any) => Number(r.id));

    return { officeRuangIds: offIds, ruangToKelasIdsMap: map };
  }, [ruangList, kelasList]);

  const handleToggleRuang = (ruangId: number) => {
    const isSelected = selectedRuangIds.includes(ruangId);
    const linkedKelasIds = ruangToKelasIdsMap[ruangId] || [];
    if (isSelected) {
      setSelectedRuangIds((prev) => prev.filter((id) => id !== ruangId));
      if (linkedKelasIds.length > 0) {
        setSelectedKelasIds((prev) => prev.filter((kId) => !linkedKelasIds.includes(kId)));
      }
    } else {
      setSelectedRuangIds((prev) => [...prev, ruangId]);
      if (linkedKelasIds.length > 0) {
        setSelectedKelasIds((prev) => Array.from(new Set([...prev, ...linkedKelasIds])));
      }
    }
  };

  const handleToggleKelas = (kelasObj: any) => {
    const kelasId = Number(kelasObj.id);
    const ruangId = kelasObj.ruang_id ? Number(kelasObj.ruang_id) : null;
    const isSelected = selectedKelasIds.includes(kelasId);

    if (isSelected) {
      const nextK = selectedKelasIds.filter((id) => id !== kelasId);
      setSelectedKelasIds(nextK);
      if (ruangId) {
        const siblings = ruangToKelasIdsMap[ruangId] || [];
        const anyRemaining = siblings.some((id) => nextK.includes(id));
        if (!anyRemaining) {
          setSelectedRuangIds((prev) => prev.filter((rId) => rId !== ruangId));
        }
      }
    } else {
      setSelectedKelasIds((prev) => [...prev, kelasId]);
      if (ruangId && !selectedRuangIds.includes(ruangId)) {
        setSelectedRuangIds((prev) => [...prev, ruangId]);
      }
    }
  };

  const terasKantorRuang = useMemo(
    () => ruangList.find((r: any) => String(r.nama_ruang || '').toLowerCase().includes('teras')),
    [ruangList]
  );
  const dalamKantorRuang = useMemo(
    () =>
      ruangList.find((r: any) => {
        const lower = String(r.nama_ruang || '').toLowerCase();
        return lower === 'kantor' || (lower.includes('kantor') && !lower.includes('teras') && !lower.includes('mdta'));
      }),
    [ruangList]
  );

  // Pre-generate list
  const qrKehadiranMasuk = {
    id: 'kehadiran-masuk',
    title: 'ABSEN KEHADIRAN: MASUK',
    posisi: terasKantorRuang ? `Luar Pintu Gerbang / ${terasKantorRuang.nama_ruang}` : 'Luar Pintu Gerbang / Kantor',
    ruang_id: terasKantorRuang ? Number(terasKantorRuang.id) : null,
    deskripsi: 'Wajib scan saat tiba di sekolah (s/d 08:00) untuk honor hadir Rp 5.000',
    type: 'GURU_KEHADIRAN',
    action: 'MASUK',
    color: '#1e3a8a',
    payload: JSON.stringify({
      app: 'SMPITHM',
      type: 'GURU_KEHADIRAN',
      action: 'MASUK',
      label: 'Pintu Masuk Sekolah'
    })
  };

  const qrKehadiranPulang = {
    id: 'kehadiran-pulang',
    title: 'ABSEN KEHADIRAN: PULANG',
    posisi: dalamKantorRuang ? `Dalam Ruang Guru / ${dalamKantorRuang.nama_ruang}` : 'Dalam Ruang Guru / Kantor',
    ruang_id: dalamKantorRuang ? Number(dalamKantorRuang.id) : null,
    deskripsi: 'Wajib scan saat jam kerja selesai (mulai 13:00) sebelum pulang',
    type: 'GURU_KEHADIRAN',
    action: 'PULANG',
    color: '#047857',
    payload: JSON.stringify({
      app: 'SMPITHM',
      type: 'GURU_KEHADIRAN',
      action: 'PULANG',
      label: 'Pintu Keluar / Ruang Guru'
    })
  };

  const allKehadiranQrs = [qrKehadiranMasuk, qrKehadiranPulang];
  const filteredKehadiranQrs = allKehadiranQrs.filter((item) => {
    if (officeRuangIds.length === 0) return true;
    if (item.ruang_id) return selectedRuangIds.includes(item.ruang_id);
    return officeRuangIds.some((id) => selectedRuangIds.includes(id));
  });

  const allQrKbmList = kelasList.flatMap((k) => {
    const namaRuang = k.data_ruang?.nama_ruang || ruangList.find((r: any) => Number(r.id) === Number(k.ruang_id))?.nama_ruang || '';
    const infoRuang = namaRuang ? ` (${namaRuang})` : '';
    return [
      {
        id: `kbm-masuk-${k.id}`,
        title: `KBM MASUK: KELAS ${k.nama_kelas}`,
        posisi: `Luar Pintu Kelas ${k.nama_kelas}${infoRuang}`,
        deskripsi: `Guru Mapel / Pengganti scan saat MASUK kelas memulai KBM (${k.nama_kelas})`,
        type: 'GURU_KBM',
        action: 'MASUK',
        kelas_id: Number(k.id),
        ruang_id: k.ruang_id ? Number(k.ruang_id) : null,
        nama_kelas: k.nama_kelas,
        color: '#d97706',
        payload: JSON.stringify({
          app: 'SMPITHM',
          type: 'GURU_KBM',
          action: 'MASUK',
          kelas_id: k.id,
          nama_kelas: k.nama_kelas,
          posisi: `Luar Pintu Kelas ${k.nama_kelas}`
        })
      },
      {
        id: `kbm-keluar-${k.id}`,
        title: `KBM KELUAR: KELAS ${k.nama_kelas}`,
        posisi: `Dalam Ruang Kelas ${k.nama_kelas}${infoRuang}`,
        deskripsi: `Guru Mapel / Pengganti scan saat SELESAI mengajar di kelas (${k.nama_kelas})`,
        type: 'GURU_KBM',
        action: 'KELUAR',
        kelas_id: Number(k.id),
        ruang_id: k.ruang_id ? Number(k.ruang_id) : null,
        nama_kelas: k.nama_kelas,
        color: '#7c3aed',
        payload: JSON.stringify({
          app: 'SMPITHM',
          type: 'GURU_KBM',
          action: 'KELUAR',
          kelas_id: k.id,
          nama_kelas: k.nama_kelas,
          posisi: `Dalam Ruang Kelas ${k.nama_kelas}`
        })
      }
    ];
  });

  const filteredQrKbmList = allQrKbmList.filter((item) => {
    const isKelasChecked = selectedKelasIds.includes(item.kelas_id);
    const isRuangChecked = item.ruang_id ? selectedRuangIds.includes(item.ruang_id) : true;
    return isKelasChecked && isRuangChecked;
  });

  let displayedQrs: any[] = [];
  if (activeTab === 'semua') {
    displayedQrs = [...filteredKehadiranQrs, ...filteredQrKbmList];
  } else if (activeTab === 'kehadiran') {
    displayedQrs = filteredKehadiranQrs;
  } else if (activeTab === 'kbm') {
    displayedQrs = filteredQrKbmList;
  }

  const handlePrintAll = async () => {
    let Print: any;
    try {
      Print = require('expo-print');
    } catch (e) {
      Alert.alert('Perhatian', 'Fitur cetak memerlukan build aplikasi terbaru.');
      return;
    }

    let cardsHTML = '';
    displayedQrs.forEach((item) => {
      const qrUrl = getQrUrl(item.payload);
      cardsHTML += `
        <div style="display: inline-block; width: 46%; margin: 1.5%; border: 2px solid #111827; border-radius: 12px; padding: 14px; text-align: center; vertical-align: top; box-sizing: border-box; page-break-inside: avoid; background: white;">
          <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 6px;">
            <tr>
              ${dataLembaga?.logo_url ? `<td width="24" valign="middle"><img src="${dataLembaga.logo_url}" style="width: 22px; height: 22px; object-fit: contain;" /></td>` : ''}
              <td valign="middle" align="center" style="font-size: 10px; font-weight: bold; text-transform: uppercase; color: #111827;">
                ${dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN'}
              </td>
              ${dataLembaga?.logo_url ? `<td width="24">&nbsp;</td>` : ''}
            </tr>
          </table>
          <div style="background-color: ${item.color}; color: white; padding: 6px; border-radius: 6px; font-size: 11px; font-weight: bold; text-transform: uppercase; margin-bottom: 8px;">
            ${item.title}
          </div>
          <img src="${qrUrl}" style="width: 140px; height: 140px; margin: 4px auto; display: block;" />
          <div style="font-size: 10px; font-weight: bold; background: #f3f4f6; padding: 4px; border-radius: 4px; margin-top: 6px;">
            Lokasi: ${item.posisi}
          </div>
          <div style="font-size: 9px; color: #6b7280; margin-top: 4px;">
            ${item.deskripsi}
          </div>
          <div style="font-size: 8px; color: #9ca3af; margin-top: 6px; border-top: 1px dashed #d1d5db; padding-top: 4px;">
            SCAN DENGAN SIAKAD MOBILE
          </div>
        </div>
      `;
    });

    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1.0" />
          <style>
            @page { size: A4 portrait; margin: 10mm; }
            body { font-family: sans-serif; margin: 0; padding: 0; }
          </style>
        </head>
        <body>
          <h2 style="text-align: center; font-size: 16px; margin-bottom: 15px; text-transform: uppercase;">
            Lembar Stiker QR Code Presensi Guru - ${dataLembaga?.nama_lembaga || 'SMP IT HM'}
          </h2>
          <div style="width: 100%;">
            ${cardsHTML}
          </div>
        </body>
      </html>
    `;

    try {
      await Print.printAsync({ html });
    } catch (err) {
      console.error(err);
      Alert.alert('Gagal', 'Terjadi kesalahan saat mencetak.');
    }
  };

  if (isAuthorized === false) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
        <ShieldAlert size={64} color="#ef4444" style={{ marginBottom: 16 }} />
        <Text style={{ fontSize: 18, fontWeight: 'bold', color: '#1f2937', marginBottom: 8, textAlign: 'center' }}>
          Akses Dibatasi
        </Text>
        <Text style={{ fontSize: 13, color: '#6b7280', textAlign: 'center', marginBottom: 24, lineHeight: 20 }}>
          Halaman Cetak QR Code hanya dapat diakses oleh Kepala Sekolah, Bendahara, dan Waka. Kurikulum.
        </Text>
        <TouchableOpacity
          style={{ backgroundColor: '#1E257F', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}
          onPress={() => router.replace('/rekap-honor-guru' as any)}
        >
          <DollarSign size={16} color="#fff" />
          <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 14 }}>Buka Rekap Honor Saya</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <ChevronLeft color="#fff" size={24} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>QR Code Absensi Guru</Text>
        <TouchableOpacity
          onPress={handlePrintAll}
          disabled={displayedQrs.length === 0}
          style={[styles.printHeaderBtn, displayedQrs.length === 0 && { opacity: 0.5 }]}
        >
          <Printer color="#fff" size={20} />
        </TouchableOpacity>
      </View>

      {/* Filter Tabs */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'semua' && styles.tabItemActive]}
          onPress={() => setActiveTab('semua')}
        >
          <Text style={[styles.tabText, activeTab === 'semua' && styles.tabTextActive]}>
            Semua ({filteredKehadiranQrs.length + filteredQrKbmList.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'kehadiran' && styles.tabItemActive]}
          onPress={() => setActiveTab('kehadiran')}
        >
          <Text style={[styles.tabText, activeTab === 'kehadiran' && styles.tabTextActive]}>
            Kehadiran ({filteredKehadiranQrs.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabItem, activeTab === 'kbm' && styles.tabItemActive]}
          onPress={() => setActiveTab('kbm')}
        >
          <Text style={[styles.tabText, activeTab === 'kbm' && styles.tabTextActive]}>
            KBM Kelas ({filteredQrKbmList.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Panel Filter Ceklis Ruangan & Kelas */}
        <View style={styles.filterCard}>
          <View style={styles.filterHeaderRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Filter size={15} color="#1E257F" />
              <Text style={styles.filterCardTitle}>Filter Ceklis Ruangan & Kelas</Text>
            </View>
            <Text style={styles.filterCountBadge}>{displayedQrs.length} QR</Text>
          </View>

          {/* 1. Ceklis Ruangan */}
          <View style={styles.filterSubSection}>
            <View style={styles.filterSectionHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Building size={13} color="#4338ca" />
                <Text style={styles.filterSectionLabel}>
                  Ruangan ({selectedRuangIds.length}/{ruangList.length})
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  onPress={() => {
                    const allR = ruangList.map((r: any) => Number(r.id));
                    setSelectedRuangIds(allR);
                    const linkedK = kelasList
                      .filter((k: any) => k.ruang_id && allR.includes(Number(k.ruang_id)))
                      .map((k: any) => Number(k.id));
                    setSelectedKelasIds((prev) => Array.from(new Set([...prev, ...linkedK])));
                  }}
                  style={styles.miniActionBtn}
                >
                  <Text style={styles.miniActionBtnText}>Pilih Semua</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setSelectedRuangIds([]);
                    const linkedK = kelasList.filter((k: any) => k.ruang_id).map((k: any) => Number(k.id));
                    setSelectedKelasIds((prev) => prev.filter((id) => !linkedK.includes(id)));
                  }}
                  style={[styles.miniActionBtn, { backgroundColor: '#f1f5f9', borderColor: '#cbd5e1' }]}
                >
                  <Text style={[styles.miniActionBtnText, { color: '#475569' }]}>Kosongkan</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.chipsWrap}>
              {ruangList.map((r: any) => {
                const rId = Number(r.id);
                const isChecked = selectedRuangIds.includes(rId);
                const linkedKelasNames = kelasList
                  .filter((k: any) => Number(k.ruang_id) === rId)
                  .map((k: any) => k.nama_kelas)
                  .join(', ');
                return (
                  <TouchableOpacity
                    key={r.id}
                    onPress={() => handleToggleRuang(rId)}
                    style={[styles.checkChip, isChecked && styles.checkChipActiveRuang]}
                  >
                    {isChecked ? (
                      <CheckSquare size={13} color="#fff" />
                    ) : (
                      <Square size={13} color="#94a3b8" />
                    )}
                    <Text style={[styles.checkChipText, isChecked && styles.checkChipTextActive]}>
                      {r.nama_ruang}
                      {linkedKelasNames ? ` (${linkedKelasNames})` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* 2. Ceklis Kelas */}
          <View style={[styles.filterSubSection, { marginTop: 10 }]}>
            <View style={styles.filterSectionHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <BookOpen size={13} color="#b45309" />
                <Text style={styles.filterSectionLabel}>
                  Kelas ({selectedKelasIds.length}/{kelasList.length})
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  onPress={() => {
                    setSelectedKelasIds(kelasList.map((k: any) => Number(k.id)));
                    const rIds = kelasList.map((k: any) => Number(k.ruang_id)).filter(Boolean);
                    setSelectedRuangIds((prev) => Array.from(new Set([...prev, ...rIds])));
                  }}
                  style={[styles.miniActionBtn, { backgroundColor: '#fef3c7', borderColor: '#fcd34d' }]}
                >
                  <Text style={[styles.miniActionBtnText, { color: '#92400e' }]}>Pilih Semua</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    const rIds = kelasList.map((k: any) => Number(k.ruang_id)).filter(Boolean);
                    setSelectedKelasIds([]);
                    setSelectedRuangIds((prev) => prev.filter((id) => !rIds.includes(id)));
                  }}
                  style={[styles.miniActionBtn, { backgroundColor: '#f1f5f9', borderColor: '#cbd5e1' }]}
                >
                  <Text style={[styles.miniActionBtnText, { color: '#475569' }]}>Kosongkan</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.chipsWrap}>
              {kelasList.map((k: any) => {
                const isChecked = selectedKelasIds.includes(Number(k.id));
                const namaRuang =
                  k.data_ruang?.nama_ruang ||
                  ruangList.find((r: any) => Number(r.id) === Number(k.ruang_id))?.nama_ruang ||
                  '';
                return (
                  <TouchableOpacity
                    key={k.id}
                    onPress={() => handleToggleKelas(k)}
                    style={[styles.checkChip, isChecked && styles.checkChipActiveKelas]}
                  >
                    {isChecked ? (
                      <CheckSquare size={13} color="#fff" />
                    ) : (
                      <Square size={13} color="#94a3b8" />
                    )}
                    <Text style={[styles.checkChipText, isChecked && styles.checkChipTextActive]}>
                      Kls {k.nama_kelas}
                      {namaRuang ? ` • ${namaRuang}` : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        {/* Banner Panduan */}
        <View style={styles.guideBanner}>
          <School size={20} color="#1e3a8a" />
          <View style={{ flex: 1 }}>
            <Text style={styles.guideTitle}>Petunjuk Tempel QR Code:</Text>
            <Text style={styles.guideText}>• Pintu Luar: Scan Kehadiran Masuk & KBM Masuk</Text>
            <Text style={styles.guideText}>• Pintu Dalam: Scan Kehadiran Pulang & KBM Keluar</Text>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color="#1E257F" style={{ marginTop: 40 }} />
        ) : displayedQrs.length === 0 ? (
          <View style={styles.emptyQrBox}>
            <QrCode size={36} color="#cbd5e1" />
            <Text style={styles.emptyQrTitle}>Tidak Ada QR Code yang Terpilih</Text>
            <Text style={styles.emptyQrSubtitle}>
              Silakan ceklis minimal satu Ruangan atau Kelas pada filter di atas.
            </Text>
          </View>
        ) : (
          <View style={styles.qrGrid}>
            {displayedQrs.map((item) => {
              const qrUrl = getQrUrl(item.payload);
              return (
                <View key={item.id} style={styles.qrCard}>
                  <View style={[styles.qrTitleBadge, { backgroundColor: item.color }]}>
                    <Text style={styles.qrTitleText}>{item.title}</Text>
                  </View>

                  <View style={styles.qrImageContainer}>
                    <Image source={{ uri: qrUrl }} style={styles.qrImage} resizeMode="contain" />
                  </View>

                  <View style={styles.posisiBadge}>
                    <Text style={styles.posisiLabel}>Lokasi Penempelan:</Text>
                    <Text style={styles.posisiText}>{item.posisi}</Text>
                  </View>

                  <Text style={styles.deskripsiText}>{item.deskripsi}</Text>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Floating Action Button for Print */}
      <TouchableOpacity
        style={[styles.fabPrint, displayedQrs.length === 0 && { opacity: 0.5 }]}
        disabled={displayedQrs.length === 0}
        onPress={handlePrintAll}
      >
        <Printer color="#fff" size={20} />
        <Text style={styles.fabPrintText}>Cetak QR Terpilih ({displayedQrs.length})</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingTop: 50,
    paddingBottom: 16,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  backButton: { padding: 8 },
  headerTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: 'bold' },
  printHeaderBtn: { padding: 8 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    gap: 8
  },
  tabItem: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: '#F3F4F6'
  },
  tabItemActive: { backgroundColor: '#1E257F' },
  tabText: { fontSize: 12, fontWeight: 'bold', color: '#4B5563' },
  tabTextActive: { color: '#fff' },
  content: { padding: 16, paddingBottom: 100 },
  filterCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 14,
    marginBottom: 14,
  },
  filterHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    paddingBottom: 8,
    marginBottom: 10,
  },
  filterCardTitle: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#1F2937',
  },
  filterCountBadge: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#1E257F',
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  filterSubSection: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 10,
  },
  filterSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  filterSectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#334155',
    textTransform: 'uppercase',
  },
  miniActionBtn: {
    backgroundColor: '#EEF2FF',
    borderWidth: 1,
    borderColor: '#C7D2FE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  miniActionBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#4338CA',
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  checkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  checkChipActiveRuang: {
    backgroundColor: '#4F46E5',
    borderColor: '#4F46E5',
  },
  checkChipActiveKelas: {
    backgroundColor: '#D97706',
    borderColor: '#D97706',
  },
  checkChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  checkChipTextActive: {
    color: '#fff',
    fontWeight: '700',
  },
  emptyQrBox: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyQrTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#334155',
    marginTop: 8,
  },
  emptyQrSubtitle: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
  },
  guideBanner: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#EFF6FF',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    marginBottom: 16
  },
  guideTitle: { fontSize: 12, fontWeight: 'bold', color: '#1E3A8A' },
  guideText: { fontSize: 11, color: '#3B82F6', marginTop: 1 },
  qrGrid: { gap: 16 },
  qrCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#1F2937',
    padding: 16,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 3
  },
  qrTitleBadge: {
    width: '100%',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 12
  },
  qrTitleText: { color: '#fff', fontSize: 12, fontWeight: '900', textTransform: 'uppercase' },
  qrImageContainer: {
    width: 200,
    height: 200,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12
  },
  qrImage: { width: 180, height: 180 },
  posisiBadge: {
    width: '100%',
    backgroundColor: '#F9FAFB',
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    marginBottom: 6
  },
  posisiLabel: { fontSize: 9, fontWeight: 'bold', color: '#6B7280', textTransform: 'uppercase' },
  posisiText: { fontSize: 12, fontWeight: 'bold', color: '#1F2937' },
  deskripsiText: { fontSize: 11, color: '#6B7280', textAlign: 'center', marginTop: 4 },
  fabPrint: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    backgroundColor: '#059669',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 30,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6
  },
  fabPrintText: { color: '#fff', fontSize: 14, fontWeight: 'bold' }
});
