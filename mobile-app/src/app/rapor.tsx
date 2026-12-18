import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert, KeyboardAvoidingView, Platform, DeviceEventEmitter, ToastAndroid, RefreshControl } from 'react-native';
import { supabase } from '../../services/supabaseClient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import { ChevronLeft, Printer, Search } from 'lucide-react-native';
import { router } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  extractTpIdsFromNilaiRows,
  buildCapaianKompetensiFromNilaiMapel,
  buildCapaianKompetensiPartsFromNilaiMapel,
  extractRaporHarianDanPstsFromNilaiMapel,
  filterMapelForRapor,
  resolveMapelKkm,
  isScoreBelowKkm,
  groupMapelForRapor,
  fetchAllNilaiForRapor,
} from '../utils/nilaiHelper';
import { usePullToRefresh } from '../hooks/usePullToRefresh';

export default function RaporGuru() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh();
  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<string>(defaultSemester);
  
  const [dataKelas, setDataKelas] = useState<any[]>([]);
  const [selectedKelasJson, setSelectedKelasJson] = useState('');
  
  const [dataSiswa, setDataSiswa] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);

  useEffect(() => {
    fetchMasterData();
  
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      fetchMasterData();
    });

    return () => listener.remove();
  }, []);

  const fetchMasterData = async () => {
    try {
      let { data } = await supabase.from('data_kelas').select('*').order('nama_kelas', { ascending: true });
      
      const userSession = await AsyncStorage.getItem('user_guru');
      const userPerms = await AsyncStorage.getItem('user_permissions');
      let permissions: string[] = [];
      if (userPerms) permissions = JSON.parse(userPerms);

      if (userSession) {
        const userObj = JSON.parse(userSession);
        if (userObj?.id) {
           const isAdmin = permissions.includes('*');
           if (!isAdmin) {
              data = data?.filter(k => String(k.wali_kelas_id) === String(userObj.id)) || [];
           }
        }
      }
      setDataKelas(data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const handleFetchSiswa = async () => {
    if (!selectedKelasJson) {
      return Alert.alert('Perhatian', 'Pilih Kelas terlebih dahulu!');
    }

    const kelasObj = JSON.parse(selectedKelasJson);

    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('data_siswa')
        .select('*')
        .eq('kelas', kelasObj.nama_kelas)
        .eq('status_keaktifan', 'Aktif')
        .order('nama', { ascending: true });

      if (error) throw error;
      setDataSiswa(data || []);
      if (!data || data.length === 0) {
        Alert.alert('Info', 'Tidak ada siswa aktif di kelas ini.');
      }
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', `Gagal memuat data siswa: ${err.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchGlobalDataForPrint = async (targetNipds: string[], targetSiswaIds: string[]) => {
    const cleanNipds = [...new Set((targetNipds || []).map(n => String(n || '').trim()).filter(Boolean))];
    const cleanSiswaIds = [...new Set((targetSiswaIds || []).filter(Boolean))];

    const [lembagaRes, mapelRes, nilaiData] = await Promise.all([
      supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
      supabase
        .from('data_mapel')
        .select('*, kkm_mapel(kkm_akademik)')
        .not('urutan', 'is', null)
        .order('urutan', { ascending: true }),
      fetchAllNilaiForRapor(supabase, { nipds: cleanNipds, tahunAjaran: filterTahun, semester: filterSemester }),
    ]);

    const lembagaData = lembagaRes.data || null;
    const mapelData = mapelRes.data || [];

    const tpIds = extractTpIdsFromNilaiRows(nilaiData || []);

    const [tpRes, ekskulRes, kokuRes, presensiRes, catatanRes] = await Promise.all([
      tpIds.length > 0
        ? supabase.from('tujuan_pembelajaran').select('id, tujuan_pembelajaran').in('id', tpIds)
        : Promise.resolve({ data: [] }),
      cleanSiswaIds.length > 0
        ? supabase.from('anggota_ekskul')
            .select(`siswa_id, predikat, deskripsi, data_ekskul!inner ( nama_ekskul, tahun_ajaran, semester )`)
            .in('siswa_id', cleanSiswaIds)
            .eq('data_ekskul.tahun_ajaran', filterTahun)
            .eq('data_ekskul.semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanSiswaIds.length > 0
        ? supabase.from('anggota_kokurikuler')
            .select(`siswa_id, predikat, deskripsi, data_kokurikuler!inner ( nama_projek, tahun_ajaran, semester )`)
            .in('siswa_id', cleanSiswaIds)
            .eq('data_kokurikuler.tahun_ajaran', filterTahun)
            .eq('data_kokurikuler.semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanNipds.length > 0
        ? supabase.from('presensi_siswa')
            .select('nipd, status')
            .in('nipd', cleanNipds)
            .eq('tahun_ajaran', filterTahun)
            .eq('semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanNipds.length > 0
        ? supabase.from('catatan_wali')
            .select('*')
            .in('nipd', cleanNipds)
            .eq('tahun_ajaran', filterTahun)
            .eq('semester', filterSemester)
        : Promise.resolve({ data: [] }),
    ]);

    return {
      lembagaData,
      mapelData,
      nilaiData,
      tpData: tpRes.data || [],
      ekskulData: ekskulRes.data || [],
      kokuData: kokuRes.data || [],
      presensiData: presensiRes.data || [],
      catatanData: catatanRes.data || [],
    };
  };

  const generateHTML = (siswa: any, globals: any, kelasObj: any) => {
    const { lembagaData, mapelData, nilaiData, tpData, ekskulData, kokuData, presensiData, catatanData } = globals;

    const targetNipd = String(siswa.nipd || '').trim();
    const nilaiSiswa = (nilaiData || []).filter((n: any) => String(n.nipd || '').trim() === targetNipd);
    
    const filteredMapelData = filterMapelForRapor(mapelData || []);
    const mapelWithNilai = filteredMapelData.map((m: any) => {
      const nilaiMapel = nilaiSiswa.filter((n: any) => String(n.id_mapel || '').trim() === String(m.id));
      let total = 0;
      let count = 0;

      const slotGroups = [
        ['Tugas 1'],
        ['Tugas 2'],
        ['Tugas 3'],
        ['Tugas 4'],
        ['Tugas'],
        ['PTS', 'PSTS'],
        ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'],
        ['Ujian Praktik', 'Ujian Praktek', 'Praktik', 'Praktek'],
      ];

      slotGroups.forEach(aliases => {
        const n = nilaiMapel.find((x: any) => aliases.includes(x.jenis_nilai));
        if (n && n.nilai_siswa !== null && n.nilai_siswa !== undefined && n.nilai_siswa !== '') {
          total += Number(n.nilai_siswa);
          count++;
        }
      });

      const nilaiAkhir = count > 0 ? Math.round(total / count) : null;
      const { nh1, nh2, nh3, nh4, psts } = extractRaporHarianDanPstsFromNilaiMapel(nilaiMapel);
      const capaian_kompetensi_parts = buildCapaianKompetensiPartsFromNilaiMapel(nilaiMapel, tpData);
      const capaian_kompetensi = buildCapaianKompetensiFromNilaiMapel(nilaiMapel, tpData);

      return {
        ...m,
        kkm: resolveMapelKkm(m),
        nilai_harian_1: nh1,
        nilai_harian_2: nh2,
        nilai_harian_3: nh3,
        nilai_harian_4: nh4,
        nilai_psts: psts,
        nilai_akhir: nilaiAkhir,
        capaian_kompetensi,
        capaian_kompetensi_parts,
      };
    });

    const { mapelGroups } = groupMapelForRapor(mapelWithNilai);

    const ekskulSiswa = (ekskulData || []).filter((e: any) => Number(e.siswa_id) === Number(siswa.id));
    const kokuSiswa = (kokuData || []).filter((k: any) => Number(k.siswa_id) === Number(siswa.id));
    
    const presensiSiswa = (presensiData || []).filter((p: any) => String(p.nipd || '').trim() === targetNipd);
    const presensi = { sakit: 0, izin: 0, alpha: 0 };
    presensiSiswa.forEach((p: any) => {
      const st = String(p.status || '').trim().toLowerCase();
      if (st === 'sakit') presensi.sakit++;
      if (st === 'izin') presensi.izin++;
      if (st === 'alpha' || st === 'alpa') presensi.alpha++;
    });

    const catatanSiswa = (catatanData || []).find((c: any) => String(c.nipd || '').trim() === targetNipd);

    const escapeHtml = (val: any) =>
      String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const escapeCssString = (val: any) =>
      String(val ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\r?\n/g, ' ')
        .trim();

    const formatScoreCell = (val: any) => (val !== null && val !== undefined && val !== '' ? String(val) : '-');

    const getScoreTdClass = (val: any, kkm: number, extraClass = '') => {
      const below = isScoreBelowKkm(val, kkm);
      return `border border-black px-2 py-1 text-center align-top ${extraClass} ${below ? 'cell-below-kkm' : ''}`.trim();
    };

    const renderCapaianHtml = (m: any) => {
      const parts: string[] = [];
      if (m?.capaian_kompetensi_parts) {
        if (m.capaian_kompetensi_parts.optimal) parts.push(m.capaian_kompetensi_parts.optimal);
        if (m.capaian_kompetensi_parts.peningkatan) parts.push(m.capaian_kompetensi_parts.peningkatan);
      } else if (m?.capaian_kompetensi) {
        String(m.capaian_kompetensi)
          .split(/\n+/)
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((s) => parts.push(s));
      }
      if (parts.length === 0) return '-';
      return parts
        .map(
          (paragraph, pIdx) =>
            `<p style="margin: 0${pIdx < parts.length - 1 ? ' 0 6px 0' : ''}; text-indent: 0; line-height: 1.4;">${escapeHtml(paragraph)}</p>`
        )
        .join('');
    };

    const renderHarianRow = (m: any, index: number) => {
      const kkm = m.kkm ?? resolveMapelKkm(m);
      return `
      <tr>
        <td class="border border-black px-2 py-1 text-center align-top">${index + 1}</td>
        <td class="border border-black px-2 py-1 align-top">${escapeHtml(m.nama_mapel)}</td>
        <td class="${getScoreTdClass(m.nilai_harian_1, kkm)}">${formatScoreCell(m.nilai_harian_1)}</td>
        <td class="${getScoreTdClass(m.nilai_harian_2, kkm)}">${formatScoreCell(m.nilai_harian_2)}</td>
        <td class="${getScoreTdClass(m.nilai_harian_3, kkm)}">${formatScoreCell(m.nilai_harian_3)}</td>
        <td class="${getScoreTdClass(m.nilai_harian_4, kkm)}">${formatScoreCell(m.nilai_harian_4)}</td>
        <td class="${getScoreTdClass(m.nilai_psts, kkm, 'font-semibold')}">${formatScoreCell(m.nilai_psts)}</td>
      </tr>
    `;
    };

    const renderMapelRow = (m: any, index: number) => {
      const kkm = m.kkm ?? resolveMapelKkm(m);
      return `
      <tr>
        <td class="border border-black px-2 py-1 text-center align-top">${index + 1}</td>
        <td class="border border-black px-2 py-1 align-top">${escapeHtml(m.nama_mapel)}</td>
        <td class="${getScoreTdClass(m.nilai_akhir, kkm, 'font-semibold')}">${formatScoreCell(m.nilai_akhir)}</td>
        <td class="border border-black px-2 py-1 align-top text-justify text-sm">${renderCapaianHtml(m)}</td>
      </tr>
    `;
    };

    const identitasHtml = `
      <div class="mb-4">
        <table class="w-full text-sm">
          <tr>
            <td class="w-32 py-0.5">Nama Murid</td><td class="w-4 py-0.5">:</td><td class="py-0.5 uppercase font-semibold">${escapeHtml(siswa?.nama)}</td>
            <td class="w-32 py-0.5 pl-4">Kelas</td><td class="w-4 py-0.5">:</td><td class="py-0.5">${escapeHtml(kelasObj?.nama_kelas || '-')}</td>
          </tr>
          <tr>
            <td class="py-0.5">NIS/NISN</td><td class="py-0.5">:</td><td class="py-0.5">${escapeHtml(siswa?.nipd)} / ${escapeHtml(siswa?.nisn)}</td>
            <td class="py-0.5 pl-4">Fase</td><td class="py-0.5">:</td><td class="py-0.5">D</td>
          </tr>
          <tr>
            <td class="py-0.5">Sekolah</td><td class="py-0.5">:</td><td class="py-0.5">${escapeHtml(lembagaData?.nama_lembaga || '')}</td>
            <td class="py-0.5 pl-4">Semester</td><td class="py-0.5">:</td><td class="py-0.5">${filterSemester === 'Ganjil' ? '1 (Ganjil)' : '2 (Genap)'}</td>
          </tr>
          <tr>
            <td class="py-0.5 align-top">Alamat</td><td class="py-0.5 align-top">:</td><td class="py-0.5 capitalize">${escapeHtml(lembagaData?.alamat || '')}</td>
            <td class="py-0.5 pl-4 align-top">Tahun Ajaran</td><td class="py-0.5 align-top">:</td><td class="py-0.5 align-top">${escapeHtml(filterTahun)}</td>
          </tr>
        </table>
      </div>
    `;

    const footerLeftCss = escapeCssString(
      `${kelasObj?.nama_kelas || '-'} | ${String(siswa?.nama || '').toUpperCase()} | ${siswa?.nipd || '-'}`
    );

    const dateString = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const lokasi = lembagaData?.alamat?.split('Kec.')[0]?.split('Desa ')[1]?.trim() || 'Subang';

    const html = `
      <!DOCTYPE html>
      <html lang="id">
      <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>Rapor ${escapeHtml(siswa.nama)}</title>
          <script src="https://cdn.tailwindcss.com"></script>
          <style>
              @font-face {
                font-family: 'AmiriArabic';
                src: local('Amiri'), local('Traditional Arabic'), local('Geeza Pro'), url('https://cdn.jsdelivr.net/npm/@fontsource/amiri@5.3.0/files/amiri-arabic-400-normal.woff2') format('woff2');
                font-weight: 100 500;
                font-style: normal;
                size-adjust: 150%;
                unicode-range: U+0600-06FF, U+0750-077F, U+0870-08FF, U+FB50-FDFF, U+FE70-FEFF;
              }
              @font-face {
                font-family: 'AmiriArabic';
                src: local('Amiri Bold'), local('Amiri'), url('https://cdn.jsdelivr.net/npm/@fontsource/amiri@5.3.0/files/amiri-arabic-700-normal.woff2') format('woff2');
                font-weight: 600 900;
                font-style: normal;
                size-adjust: 150%;
                unicode-range: U+0600-06FF, U+0750-077F, U+0870-08FF, U+FB50-FDFF, U+FE70-FEFF;
              }
              @page {
                size: A4 portrait;
                margin: 15mm 15mm 24mm 15mm;
                @top-left { content: ""; }
                @top-center { content: ""; }
                @top-right { content: ""; }
                @bottom-left {
                  content: "${footerLeftCss}";
                  font-family: 'AmiriArabic', Arial, Helvetica, sans-serif;
                  font-size: 9pt;
                  color: #000000;
                  border-top: 1.5px solid #000000;
                  vertical-align: top;
                  padding-top: 4pt;
                  margin-top: 4mm;
                  margin-bottom: 10mm;
                  white-space: nowrap;
                }
                @bottom-center {
                  content: "";
                  border-top: 1.5px solid #000000;
                  vertical-align: top;
                  padding-top: 4pt;
                  margin-top: 4mm;
                  margin-bottom: 10mm;
                }
                @bottom-right {
                  content: "Halaman : " counter(page);
                  font-family: 'AmiriArabic', Arial, Helvetica, sans-serif;
                  font-size: 9pt;
                  color: #000000;
                  border-top: 1.5px solid #000000;
                  vertical-align: top;
                  padding-top: 4pt;
                  margin-top: 4mm;
                  margin-bottom: 10mm;
                  white-space: nowrap;
                }
              }
              html, body, table, th, td, p, div, span, h1, h2, h3, li {
                font-family: 'AmiriArabic', Arial, Helvetica, sans-serif !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              .cell-below-kkm {
                background-color: #fee2e2 !important;
                color: #b91c1c !important;
                font-weight: 700 !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
              }
              body { font-size: 10.5pt; line-height: 1.45; margin: 0; }
              .section-break { break-before: page; page-break-before: always; }
              thead { display: table-header-group; }
              tr, .avoid-break { break-inside: avoid; page-break-inside: avoid; }
          </style>
      </head>
      <body class="bg-white text-black">
          <!-- Bagian 1 (Halaman 1): Nilai Harian 1-4 & PSTS -->
          <div>
              ${identitasHtml}

              <h2 class="text-center font-bold text-lg mb-4 mt-6">LAPORAN NILAI HARIAN DAN PSTS</h2>

              <table class="w-full border-collapse border border-black text-sm mb-4">
                  <thead>
                      <tr class="bg-gray-100 font-bold">
                          <th rowspan="2" class="border border-black py-1.5 w-10 text-center align-middle">No</th>
                          <th rowspan="2" class="border border-black py-1.5 text-center align-middle">Mata Pelajaran</th>
                          <th colspan="4" class="border border-black py-1.5 text-center">Nilai Harian</th>
                          <th rowspan="2" class="border border-black py-1.5 w-16 text-center align-middle">PSTS</th>
                      </tr>
                      <tr class="bg-gray-100 font-bold">
                          <th class="border border-black py-1 w-14 text-center">1</th>
                          <th class="border border-black py-1 w-14 text-center">2</th>
                          <th class="border border-black py-1 w-14 text-center">3</th>
                          <th class="border border-black py-1 w-14 text-center">4</th>
                      </tr>
                  </thead>
                  <tbody>
                      ${mapelGroups.length > 0
                        ? mapelGroups.map((group) => `
                          <tr><td colspan="7" class="border border-black px-2 py-1 font-bold bg-gray-50">${escapeHtml(group.kelompok)}</td></tr>
                          ${group.items.length > 0 ? group.items.map(renderHarianRow).join('') : '<tr><td colspan="7" class="border border-black px-2 py-1 text-center italic">Tidak ada data</td></tr>'}
                        `).join('')
                        : '<tr><td colspan="7" class="border border-black px-2 py-1 text-center italic">Tidak ada data</td></tr>'}
                  </tbody>
              </table>
          </div>

          <!-- Bagian 2 (Halaman 2+): Laporan Hasil Belajar -->
          <div class="section-break">
              ${identitasHtml}

              <h2 class="text-center font-bold text-lg mb-4 mt-6">LAPORAN HASIL BELAJAR</h2>

              <table class="w-full border-collapse border border-black text-sm mb-4">
                  <thead>
                      <tr class="bg-gray-100 font-bold">
                          <th class="border border-black py-2 w-10 text-center">No</th>
                          <th class="border border-black py-2 w-48 text-center">Mata Pelajaran</th>
                          <th class="border border-black py-2 w-20 text-center">Nilai Akhir</th>
                          <th class="border border-black py-2 text-center">Capaian Kompetensi</th>
                      </tr>
                  </thead>
                  <tbody>
                      ${mapelGroups.length > 0
                        ? mapelGroups.map((group) => `
                          <tr><td colspan="4" class="border border-black px-2 py-1 font-bold bg-gray-50">${escapeHtml(group.kelompok)}</td></tr>
                          ${group.items.length > 0 ? group.items.map(renderMapelRow).join('') : '<tr><td colspan="4" class="border border-black px-2 py-1 text-center italic">Tidak ada data</td></tr>'}
                        `).join('')
                        : '<tr><td colspan="4" class="border border-black px-2 py-1 text-center italic">Tidak ada data</td></tr>'}
                  </tbody>
              </table>
          </div>

          <!-- Bagian 3 (Halaman Terakhir): Kokurikuler, Ekskul, Absensi, Catatan, TTD -->
          <div class="section-break pt-2">
              <!-- KOKURIKULER -->
              <table class="w-full border-collapse border border-black text-sm mb-6">
                  <thead>
                      <tr class="bg-gray-100 font-bold"><th class="border border-black py-2 text-center">Kokurikuler</th></tr>
                  </thead>
                  <tbody>
                      <tr>
                          <td class="border border-black px-4 py-4 min-h-[60px] align-top">
                              ${kokuSiswa.length > 0 ? `<ul class="list-disc pl-5">${kokuSiswa.map((k: any) => `<li class="mb-1">${escapeHtml(k.data_kokurikuler?.nama_projek)}</li>`).join('')}</ul>` : '<span class="italic text-gray-500">Tidak ada catatan kegiatan kokurikuler.</span>'}
                          </td>
                      </tr>
                  </tbody>
              </table>

              <!-- EKSKUL -->
              <table class="w-full border-collapse border border-black text-sm mb-6">
                  <thead>
                      <tr class="bg-gray-100 font-bold">
                          <th class="border border-black py-2 w-10 text-center">No</th>
                          <th class="border border-black py-2 w-48 text-center">Ekstrakurikuler</th>
                          <th class="border border-black py-2 text-center">Keterangan</th>
                      </tr>
                  </thead>
                  <tbody>
                      ${ekskulSiswa.length > 0 ? ekskulSiswa.map((e: any, i: number) => {
                        let desc = e.deskripsi || '';
                        let predikatText = e.predikat ? `[Predikat: ${e.predikat}] ` : '';
                        let fullKet = `${predikatText}${desc}`.trim();
                        return `
                      <tr>
                          <td class="border border-black px-2 py-1 text-center">${i + 1}</td>
                          <td class="border border-black px-2 py-1">${escapeHtml(e.data_ekskul?.nama_ekskul)}</td>
                          <td class="border border-black px-2 py-1">${escapeHtml(fullKet || (e.predikat ? `Predikat ${e.predikat}` : 'Baik'))}</td>
                      </tr>`;
                      }).join('') : '<tr><td class="border border-black px-2 py-1 text-center">1</td><td class="border border-black px-2 py-1">-</td><td class="border border-black px-2 py-1">-</td></tr>'}
                  </tbody>
              </table>

              <div class="flex gap-4 mb-6 avoid-break">
                  <div class="w-1/3">
                      <table class="w-full border-collapse border border-black text-sm">
                          <thead><tr class="bg-gray-100 font-bold"><th colspan="3" class="border border-black py-2 text-center">Ketidakhadiran</th></tr></thead>
                          <tbody>
                              <tr><td class="border border-black px-2 py-1">Sakit</td><td class="border border-black px-2 py-1 text-center w-6">:</td><td class="border border-black px-2 py-1 text-right">${presensi.sakit} hari</td></tr>
                              <tr><td class="border border-black px-2 py-1">Izin</td><td class="border border-black px-2 py-1 text-center">:</td><td class="border border-black px-2 py-1 text-right">${presensi.izin} hari</td></tr>
                              <tr><td class="border border-black px-2 py-1">Tanpa Keterangan</td><td class="border border-black px-2 py-1 text-center">:</td><td class="border border-black px-2 py-1 text-right">${presensi.alpha} hari</td></tr>
                          </tbody>
                      </table>
                  </div>
                  <div class="w-2/3">
                      <table class="w-full border-collapse border border-black text-sm h-full">
                          <thead><tr class="bg-gray-100 font-bold"><th class="border border-black py-2 text-center">Catatan Wali Kelas</th></tr></thead>
                          <tbody>
                              <tr><td class="border border-black px-3 py-2 align-top h-[76px]">${escapeHtml(catatanSiswa?.catatan || '')}</td></tr>
                          </tbody>
                      </table>
                  </div>
              </div>

              ${filterSemester === 'Genap' ? `<div class="border border-black p-3 mb-6 text-center font-bold text-sm avoid-break">Keterangan Kenaikan Kelas : ${escapeHtml(catatanSiswa?.kenaikan_kelas || '...........................................')}</div>` : ''}

              <!-- TANGGAPAN ORTU -->
              <table class="w-full border-collapse border border-black text-sm mb-10 avoid-break">
                  <thead><tr class="bg-gray-100 font-bold"><th class="border border-black py-2 text-center">Tanggapan Orang Tua/Wali Murid</th></tr></thead>
                  <tbody><tr><td class="border border-black px-2 py-1 h-[80px]"></td></tr></tbody>
              </table>

              <div class="avoid-break">
                  <div class="flex justify-between text-sm px-8 mb-4">
                      <div class="text-center w-48"><p class="mb-20">Orang Tua Murid</p><p class="border-b border-black inline-block w-full"></p></div>
                      <div class="text-center w-48"><p class="mb-20">${escapeHtml(lokasi)}, ${escapeHtml(dateString)}<br/>Wali Kelas</p><p class="border-b border-black inline-block w-full font-bold">${escapeHtml(kelasObj?.wali_kelas_nama || '')}</p></div>
                  </div>
                  <div class="flex justify-center text-sm px-8 mb-4">
                      <div class="text-center w-64"><p class="mb-20">Mengetahui,<br/>Kepala Sekolah</p><p class="font-bold underline">${escapeHtml(lembagaData?.kepala_sekolah || '')}</p><p>NIP. ${escapeHtml(lembagaData?.nip_kepsek || '-')}</p></div>
                  </div>
              </div>
          </div>
      </body>
      </html>
    `;
    return html;
  };

  const handleCetakRapor = async (siswa: any) => {
    setIsPrinting(true);
    try {
      const kelasObj = JSON.parse(selectedKelasJson);
      const globals = await fetchGlobalDataForPrint([siswa.nipd], [siswa.id]);
      
      const htmlContent = generateHTML(siswa, globals, kelasObj);
      
      const { uri } = await Print.printToFileAsync({
        html: htmlContent,
        base64: false
      });
      
      await Sharing.shareAsync(uri, { UTI: '.pdf', mimeType: 'application/pdf', dialogTitle: `Rapor_${siswa.nama}.pdf` });
      
    } catch (err: any) {
      console.error(err);
      Alert.alert('Error', `Gagal memuat atau membagikan rapor: ${err.message}`);
    } finally {
      setIsPrinting(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}><ChevronLeft color="#fff" size={24} /></TouchableOpacity>
          <Text style={styles.headerTitle}>Cetak Rapor</Text>
        </View>
        <Text style={styles.headerSubtitle}>Kelola cetakan Laporan Hasil Belajar.</Text>
      </View>

      <ScrollView refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} colors={['#1E257F']} tintColor="#1E257F" />} style={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.filterCard}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>Tahun Pelajaran</Text>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={filterTahun} onValueChange={(v) => { setFilterTahun(v); setDataSiswa([]); }}>
                  {tahunOptions.map(tp => (
                    <Picker.Item key={tp} label={tp} value={tp} />
                  ))}
                </Picker>
              </View>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.filterLabel}>Semester</Text>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={filterSemester} onValueChange={(v) => { setFilterSemester(v); setDataSiswa([]); }}>
                  <Picker.Item label="Ganjil" value="Ganjil" />
                  <Picker.Item label="Genap" value="Genap" />
                </Picker>
              </View>
            </View>
          </View>

          <Text style={styles.filterLabel}>Kelas Wali</Text>
          <View style={styles.pickerWrapper}>
            <Picker selectedValue={selectedKelasJson} onValueChange={(v) => { setSelectedKelasJson(v); setDataSiswa([]); }}>
              <Picker.Item label="-- Pilih Kelas --" value="" />
              {dataKelas.map((k, idx) => <Picker.Item key={idx} label={k.nama_kelas} value={JSON.stringify(k)} />)}
            </Picker>
          </View>

          <TouchableOpacity style={styles.btnFetch} onPress={handleFetchSiswa} disabled={isLoading}>
            {isLoading ? <ActivityIndicator color="#fff" /> : <><Search color="#fff" size={20} /><Text style={styles.btnFetchText}>Tampilkan Siswa</Text></>}
          </TouchableOpacity>
        </View>

        {dataSiswa.length > 0 && (
          <View style={styles.listCard}>
             <Text style={styles.listHeaderTitle}>Daftar Siswa - Kelas {JSON.parse(selectedKelasJson).nama_kelas}</Text>
             {dataSiswa.map((siswa, idx) => (
                <View key={siswa.id} style={styles.studentItem}>
                  <View style={styles.studentInfo}>
                    <Text style={styles.studentIndex}>{idx + 1}.</Text>
                    <View style={{flex: 1}}>
                       <Text style={styles.studentName}>{siswa.nama}</Text>
                       <Text style={styles.studentNipd}>{siswa.nipd} / {siswa.nisn}</Text>
                    </View>
                  </View>
                  <TouchableOpacity style={styles.btnPrint} onPress={() => handleCetakRapor(siswa)} disabled={isPrinting}>
                     <Printer color="#10b981" size={18} />
                     <Text style={styles.btnPrintText}>Cetak</Text>
                  </TouchableOpacity>
                </View>
             ))}
          </View>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {isPrinting && (
        <View style={styles.overlay}>
           <ActivityIndicator size="large" color="#ffffff" />
           <Text style={styles.overlayText}>Menyiapkan PDF Rapor...</Text>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f3f4f6' },
  header: { backgroundColor: '#2a2c87', paddingTop: 50, paddingBottom: 20, paddingHorizontal: 20 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  backBtn: { marginRight: 16 },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#fff' },
  headerSubtitle: { color: '#e0e7ff', fontSize: 13 },
  
  content: { flex: 1, padding: 16 },
  filterCard: { backgroundColor: '#fff', padding: 16, borderRadius: 16, marginBottom: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 2 },
  filterLabel: { fontSize: 12, fontWeight: 'bold', color: '#6b7280', marginBottom: 4 },
  pickerWrapper: { backgroundColor: '#f9fafb', borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 12, marginBottom: 12, overflow: 'hidden' },
  btnFetch: { backgroundColor: '#2a2c87', paddingVertical: 14, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 8, gap: 8 },
  btnFetchText: { color: '#fff', fontSize: 15, fontWeight: 'bold' },

  listCard: { backgroundColor: '#fff', borderRadius: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 4, elevation: 2, padding: 16 },
  listHeaderTitle: { fontSize: 16, fontWeight: 'bold', color: '#374151', marginBottom: 12, borderBottomWidth: 1, borderBottomColor: '#f3f4f6', paddingBottom: 8 },
  studentItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#f3f4f6' },
  studentInfo: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  studentIndex: { fontSize: 15, fontWeight: 'bold', color: '#9ca3af', width: 30 },
  studentName: { fontSize: 15, fontWeight: 'bold', color: '#1f2937' },
  studentNipd: { fontSize: 12, color: '#6b7280', marginTop: 2 },
  btnPrint: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#ecfdf5', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: '#a7f3d0', gap: 6 },
  btnPrintText: { color: '#10b981', fontWeight: 'bold', fontSize: 13 },
  
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', zIndex: 999 },
  overlayText: { color: '#fff', marginTop: 12, fontSize: 16, fontWeight: 'bold' }
});
