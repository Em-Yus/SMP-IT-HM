import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
  DeviceEventEmitter,
  Platform,
  RefreshControl,
  StatusBar,
  KeyboardAvoidingView,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../../../services/supabaseClient';
import {
  Home,
  User,
  Users,
  UserCheck,
  BookOpen,
  Clock,
  FileText,
  Award,
  CreditCard,
  Wallet,
  Settings,
  Megaphone,
  CheckSquare,
  GraduationCap,
  ClipboardList,
  UserPlus,
  Building,
  Monitor,
  Activity,
  UserMinus,
  Target,
  Briefcase,
  School,
  Mail,
  DollarSign,
  Search,
  CalendarDays,
  BookOpenCheck,
  QrCode,
  PieChart,
  X,
  LayoutGrid,
  List,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Laptop,
  RotateCcw,
} from 'lucide-react-native';
import { getSapaanPegawai } from '../../utils/sapaanHelper';

interface GuruMenuItem {
  name: string;
  desc: string;
  icon: any;
  route: string;
  keywords?: string;
}

interface GuruMenuGroup {
  id: string;
  title: string;
  icon: any;
  items: GuruMenuItem[];
}

const MENU_GROUPS: GuruMenuGroup[] = [
  {
    id: 'menu-utama',
    title: 'Menu Utama',
    icon: Home,
    items: [
      {
        name: 'Dashboard',
        desc: 'Ringkasan tugas & jadwal hari ini',
        icon: Home,
        route: '/(guru-tabs)/dashboard',
        keywords: 'beranda ringkasan home',
      },
      {
        name: 'Profil Saya',
        desc: 'Biodata pribadi, NIK, & foto profil',
        icon: User,
        route: '/(guru-tabs)/profil',
        keywords: 'akun nik foto biodata',
      },
    ],
  },
  {
    id: 'akademik-pembelajaran',
    title: 'Akademik & Pembelajaran',
    icon: GraduationCap,
    items: [
      {
        name: 'Jadwal Mengajar',
        desc: 'Jadwal KBM & jam pelajaran mingguan',
        icon: CalendarDays,
        route: '/(guru-tabs)/jadwal',
        keywords: 'kbm mapel kelas',
      },
      {
        name: 'Presensi Siswa',
        desc: 'Catat kehadiran harian peserta didik',
        icon: Users,
        route: '/presensi-siswa',
        keywords: 'absen hadir sakit izin alpha',
      },
      {
        name: 'Tujuan Pembelajaran',
        desc: 'Kelola TP per mata pelajaran',
        icon: Target,
        route: '/tujuan-pembelajaran',
        keywords: 'tp kurikulum capaian',
      },
      {
        name: 'Kelas Mengaji',
        desc: 'Pembinaan tahsin & tahfidz santri',
        icon: BookOpen,
        route: '/mengaji',
        keywords: 'ngaji quran iqro tahfidz',
      },
      {
        name: 'Input Nilai',
        desc: 'Nilai harian, PSTS, PSAS, & praktek',
        icon: FileText,
        route: '/input-nilai',
        keywords: 'nilai tugas ujian praktek kkm',
      },
      {
        name: 'Leger Nilai',
        desc: 'Rekap seluruh nilai per rombel',
        icon: ClipboardList,
        route: '/leger-nilai',
        keywords: 'rekap leger peringkat semester',
      },
      {
        name: 'Catatan Wali Kelas',
        desc: 'Catatan rapor & generate AI wali',
        icon: FileText,
        route: '/catatan-wali',
        keywords: 'wali kelas catatan ai rapor',
      },
      {
        name: 'Cetak Rapor',
        desc: 'Rapor nilai, sampul, & identitas',
        icon: GraduationCap,
        route: '/rapor',
        keywords: 'rapor cetak sampul pdf',
      },
      {
        name: 'Kartu Sampul Rapor',
        desc: 'Label nama, NISN, & NIPD sampul',
        icon: CreditCard,
        route: '/kartu-sampul-rapor',
        keywords: 'label kartu nama sampul',
      },
    ],
  },
  {
    id: 'ujian-cbt',
    title: 'Ujian CBT & Asesmen',
    icon: Laptop,
    items: [
      {
        name: 'SK Panitia Ujian',
        desc: 'SK Ketua, Sekretaris & Bendahara ujian',
        icon: FileText,
        route: '/ujian/sk-panitia',
        keywords: 'sk panitia ketua sekretaris bendahara ujian cbt',
      },
      {
        name: 'Program Kerja',
        desc: 'Proposal program kerja, RAB & lampiran ujian',
        icon: FileText,
        route: '/ujian/program-kerja',
        keywords: 'program kerja proposal pengawas rab jadwal lampiran ujian cbt',
      },
      {
        name: 'SOP',
        desc: 'SOP & tata tertib pelaksanaan CBT',
        icon: ClipboardList,
        route: '/ujian/tata-tertib',
        keywords: 'tata tertib panitia sop cbt',
      },
      {
        name: 'Paket Soal',
        desc: 'Generate & kelola paket soal per mapel',
        icon: LayoutGrid,
        route: '/ujian/paket-soal',
        keywords: 'paket soal generate bank soal panitia ujian cbt',
      },
      {
        name: 'Butir Soal',
        desc: 'Input, edit, & impor butir soal ujian',
        icon: BookOpen,
        route: '/ujian/soal',
        keywords: 'butir soal pg esai ai impor excel cbt',
      },
      {
        name: 'Kisi-Kisi Soal',
        desc: 'Susun AI, edit manual, & terbitkan kisi-kisi',
        icon: ClipboardList,
        route: '/ujian/kisi-kisi',
        keywords: 'kisi kisi soal indikator materi siswa ai ujian cbt',
      },
      {
        name: 'Pengaturan Ruang',
        desc: 'Alokasi ruang peserta, cetak denah, & kartu meja',
        icon: Building,
        route: '/ujian/ruang-peserta',
        keywords: 'pengaturan ruang peserta denah duduk kartu meja ujian cbt',
      },
      {
        name: 'Pengaturan Ujian',
        desc: 'Kebijakan soal, timer, keamanan, & tampilan hasil',
        icon: Settings,
        route: '/ujian/pengaturan-ujian',
        keywords: 'pengaturan ujian cbt kamera blokir timer kata esai',
      },
      {
        name: 'Jadwal Ujian',
        desc: 'Jadwal, paket soal, awasi, & nilai CBT',
        icon: CalendarDays,
        route: '/ujian/jadwal',
        keywords: 'cbt soal pengawas leger ujian',
      },
      {
        name: 'Daftar Remedial',
        desc: 'Siswa remedial & susulan per kelas',
        icon: BookOpenCheck,
        route: '/ujian/remedial',
        keywords: 'remed susulan belum tuntas kkm',
      },
    ],
  },
  {
    id: 'kepegawaian-presensi',
    title: 'Kepegawaian & Presensi',
    icon: Briefcase,
    items: [
      {
        name: 'Presensi Pegawai',
        desc: 'Scan QR kehadiran & KBM guru',
        icon: UserCheck,
        route: '/(guru-tabs)/presensi',
        keywords: 'absen guru scan qr',
      },
      {
        name: 'Cetak QR Absensi Guru',
        desc: 'Kode QR presensi kehadiran & KBM',
        icon: QrCode,
        route: '/qr-presensi-guru',
        keywords: 'barcode qr cetak absen',
      },
      {
        name: 'Master Jam Kerja Guru',
        desc: 'Aturan jam masuk & pulang pegawai',
        icon: Clock,
        route: '/master-jam-guru',
        keywords: 'jam kerja pegawai jadwal',
      },
      {
        name: 'Data Pegawai',
        desc: 'Daftar guru & tenaga kependidikan',
        icon: Users,
        route: '/data-pegawai',
        keywords: 'guru staf pegawai aktif',
      },
      {
        name: 'Pegawai Nonaktif',
        desc: 'Arsip pegawai yang sudah keluar',
        icon: UserMinus,
        route: '/data-pegawai-nonaktif',
        keywords: 'pegawai keluar nonaktif',
      },
      {
        name: 'Data Jabatan',
        desc: 'Atur jabatan, honor, & hak akses',
        icon: Briefcase,
        route: '/data-jabatan',
        keywords: 'role hak akses panitia',
      },
    ],
  },
  {
    id: 'kesiswaan-spmb',
    title: 'Kesiswaan & SPMB',
    icon: Users,
    items: [
      {
        name: 'Data Siswa Aktif',
        desc: 'Kelola biodata seluruh siswa aktif',
        icon: Users,
        route: '/data-siswa',
        keywords: 'murid peserta didik aktif',
      },
      {
        name: 'VerVal Dapodik Siswa',
        desc: 'Verifikasi & validasi data Dapodik',
        icon: CheckSquare,
        route: '/verval-daposis',
        keywords: 'verval dapodik nisn nik',
      },
      {
        name: 'Data Periodik Siswa',
        desc: 'Tinggi, berat badan, & kondisi berkala',
        icon: Activity,
        route: '/data-periodik',
        keywords: 'periodik kesehatan tinggi berat',
      },
      {
        name: 'Siswa Nonaktif',
        desc: 'Arsip siswa lulus, pindah, & keluar',
        icon: UserMinus,
        route: '/data-siswa-nonaktif',
        keywords: 'alumni pindah keluar',
      },
      {
        name: 'Cetak Kartu Siswa',
        desc: 'Kartu pelajar & kartu peserta ujian',
        icon: CreditCard,
        route: '/kartu-siswa',
        keywords: 'kartu pelajar ujian',
      },
      {
        name: 'Prestasi Siswa',
        desc: 'Catat kejuaraan & penghargaan siswa',
        icon: Award,
        route: '/prestasi-siswa',
        keywords: 'lomba juara piagam',
      },
      {
        name: 'Ekstrakurikuler',
        desc: 'Kegiatan & anggota ekskul sekolah',
        icon: Activity,
        route: '/ekstrakurikuler',
        keywords: 'ekskul bakat minat',
      },
      {
        name: 'Kokurikuler',
        desc: 'Kegiatan kokurikuler & pembinaan P5',
        icon: BookOpen,
        route: '/kokurikuler',
        keywords: 'p5 projek karakter',
      },
      {
        name: 'Pendaftaran SPMB',
        desc: 'Kelola calon peserta didik baru',
        icon: UserPlus,
        route: '/pendaftaran-spmb',
        keywords: 'spmb ppdb calon siswa',
      },
      {
        name: 'Verifikasi PPDB',
        desc: 'Verifikasi berkas & penerimaan siswa',
        icon: CheckSquare,
        route: '/verifikasi-ppdb',
        keywords: 'ppdb berkas verifikasi',
      },
    ],
  },
  {
    id: 'keuangan',
    title: 'Keuangan',
    icon: Wallet,
    items: [
      {
        name: 'Biaya Pengembangan Mutu',
        desc: 'Atur nominal & pos biaya pendidikan',
        icon: ClipboardList,
        route: '/biaya-mutu',
        keywords: 'spp tarif iuran biaya',
      },
      {
        name: 'Tagihan Siswa',
        desc: 'Pembayaran, tunggakan, & izin ujian',
        icon: Wallet,
        route: '/tagihan-siswa',
        keywords: 'bayar lunas tunggakan dispensasi',
      },
      {
        name: 'Pemasukan Lainnya',
        desc: 'Catat pemasukan di luar tagihan siswa',
        icon: DollarSign,
        route: '/pemasukan-lainnya',
        keywords: 'kas masuk dana bos donasi',
      },
      {
        name: 'Pengeluaran',
        desc: 'Catat transaksi pengeluaran operasional',
        icon: CreditCard,
        route: '/pengeluaran',
        keywords: 'belanja kas keluar operasional',
      },
      {
        name: 'Rekap Honor Guru',
        desc: 'Rincian & riwayat honor bulanan',
        icon: Briefcase,
        route: '/rekap-honor-guru',
        keywords: 'gaji insentif honor mengajar',
      },
      {
        name: 'Rekap Keuangan',
        desc: 'Laporan arus kas & saldo sekolah',
        icon: PieChart,
        route: '/rekap-keuangan',
        keywords: 'laporan neraca saldo kas',
      },
    ],
  },
  {
    id: 'master-data-surat',
    title: 'Master Data & Surat',
    icon: Building,
    items: [
      {
        name: 'Identitas Lembaga',
        desc: 'Profil sekolah, NPSN, alamat, & logo',
        icon: Building,
        route: '/identitas',
        keywords: 'sekolah lembaga profil npsn',
      },
      {
        name: 'Data Kelas',
        desc: 'Rombongan belajar & penugasan wali',
        icon: School,
        route: '/data-kelas',
        keywords: 'rombel kelas wali',
      },
      {
        name: 'Data Ruang',
        desc: 'Ruang belajar & ruang ujian CBT',
        icon: Building,
        route: '/data-ruang',
        keywords: 'ruangan gedung kelas',
      },
      {
        name: 'Mata Pelajaran',
        desc: 'Daftar mapel, urutan rapor, & KKM',
        icon: BookOpen,
        route: '/mata-pelajaran',
        keywords: 'mapel kkm urutan',
      },
      {
        name: 'Master Jam Pelajaran',
        desc: 'Slot jam pelajaran & waktu istirahat',
        icon: Clock,
        route: '/(guru-tabs)/master_jam',
        keywords: 'jam kbm slot pelajaran',
      },
      {
        name: 'Master Jam Presensi Siswa',
        desc: 'Aturan jam masuk & telat siswa',
        icon: Clock,
        route: '/master-jam-presensi',
        keywords: 'jam absen telat siswa',
      },
      {
        name: 'Data Surat',
        desc: 'Arsip surat masuk & surat keluar',
        icon: Mail,
        route: '/data-surat',
        keywords: 'persuratan nomor arsip',
      },
    ],
  },
  {
    id: 'portal-pengaturan',
    title: 'Portal & Pengaturan',
    icon: Settings,
    items: [
      {
        name: 'Galeri Website',
        desc: 'Kelola dokumentasi kegiatan sekolah',
        icon: Monitor,
        route: '/galeri-website',
        keywords: 'foto cms dokumentasi web',
      },
      {
        name: 'Pengumuman',
        desc: 'Publikasi informasi & warta sekolah',
        icon: Megaphone,
        route: '/pengumuman',
        keywords: 'info berita warta cms',
      },
      {
        name: 'Pengaturan Aplikasi',
        desc: 'Informasi versi & pengaturan mobile',
        icon: Settings,
        route: '/pengaturan-aplikasi',
        keywords: 'versi update cache akun',
      },
      {
        name: 'Statistik Platform',
        desc: 'Jumlah pengguna Android & PWA perangkat',
        icon: PieChart,
        route: '/statistik-platform',
        keywords: 'statistik platform android pwa windows chromebook iphone pengguna perangkat',
      },
    ],
  },
];

const ROUTE_MAPPING: Record<string, string> = {
  '/dashboard-guru': '/(guru-tabs)/dashboard',
  '/profil-guru': '/(guru-tabs)/profil',
  '/data-lembaga': '/identitas',
  '/verval-daposis': '/verval-daposis',
  '/verval-dapodik': '/verval-daposis',
  '/data-periodik-siswa': '/data-periodik',
  '/siswa-nonaktif': '/data-siswa-nonaktif',
  '/pegawai-nonaktif': '/data-pegawai-nonaktif',
  '/jadwal-guru': '/(guru-tabs)/jadwal',
  '/presensi-guru': '/(guru-tabs)/presensi',
  '/master-jam': '/(guru-tabs)/master_jam',
  '/kelas-mengaji': '/mengaji',
  '/rapor-guru': '/rapor',
  '/leger-nilai': '/leger-nilai',
  '/kartu-sampul-rapor': '/kartu-sampul-rapor',
  '/input-biaya-pengembangan-mutu': '/biaya-mutu',
  '/rekap-bayar': '/rekap-keuangan',
  '/admin/pendaftaran-spmb': '/pendaftaran-spmb',
  '/prestasi': '/prestasi-siswa',
  '/cms-pengumuman': '/pengumuman',
  '/cms-galeri': '/galeri-website',
  '/statistik-platform': '/statistik-platform',
  '/master-jam-guru': '/master-jam-guru',
  '/qr-presensi-guru': '/qr-presensi-guru',
  '/cetak-qr-presensi-guru': '/qr-presensi-guru',
  '/rekap-honor-guru': '/rekap-honor-guru',
  '/cbt/sk-panitia': '/ujian/sk-panitia',
  '/cbt/program-kerja': '/ujian/program-kerja',
  '/cbt/sop-ujian': '/ujian/tata-tertib',
  '/cbt/paket-soal': '/ujian/paket-soal',
  '/cbt/bank-soal': '/ujian/soal',
  '/cbt/kisi-kisi': '/ujian/kisi-kisi',
  '/cbt/ruang-peserta': '/ujian/ruang-peserta',
  '/cbt/pengaturan-ujian': '/ujian/pengaturan-ujian',
  '/cbt-sop': '/ujian/tata-tertib',
  '/cbt/jadwal': '/ujian/jadwal',
  '/cbt-jadwal': '/ujian/jadwal',
  '/cbt/remedial': '/ujian/remedial',
  '/cbt-remedial': '/ujian/remedial',
  '/pengeluaran': '/pengeluaran',
  '/input-pengeluaran': '/pengeluaran',
  '/rekap-keuangan': '/rekap-keuangan',
  '/laporan-keuangan': '/rekap-keuangan',
};

const IMPLEMENTED_ROUTES = [
  '/(guru-tabs)/dashboard',
  '/(guru-tabs)/profil',
  '/(guru-tabs)/jadwal',
  '/(guru-tabs)/presensi',
  '/(guru-tabs)/master_jam',
  '/rapor',
  '/leger-nilai',
  '/kartu-sampul-rapor',
  '/kartu-siswa',
  '/identitas',
  '/data-siswa',
  '/verval-daposis',
  '/data-periodik',
  '/data-siswa-nonaktif',
  '/data-pegawai',
  '/data-pegawai-nonaktif',
  '/data-jabatan',
  '/data-ruang',
  '/data-kelas',
  '/mata-pelajaran',
  '/data-surat',
  '/presensi-siswa',
  '/master-jam-presensi',
  '/tujuan-pembelajaran',
  '/mengaji',
  '/input-nilai',
  '/catatan-wali',
  '/tagihan-siswa',
  '/biaya-mutu',
  '/pemasukan-lainnya',
  '/pendaftaran-spmb',
  '/verifikasi-ppdb',
  '/prestasi-siswa',
  '/ekstrakurikuler',
  '/kokurikuler',
  '/galeri-website',
  '/pengumuman',
  '/pengaturan-aplikasi',
  '/statistik-platform',
  '/rekap-honor-guru',
  '/qr-presensi-guru',
  '/master-jam-guru',
  '/pengeluaran',
  '/rekap-keuangan',
  '/laporan-keuangan',
  '/input-pengeluaran',
  '/ujian/sk-panitia',
  '/ujian/program-kerja',
  '/ujian/paket-soal',
  '/ujian/jadwal',
  '/ujian/tata-tertib',
  '/ujian/soal',
  '/ujian/kisi-kisi',
  '/ujian/ruang-peserta',
  '/ujian/pengaturan-ujian',
  '/ujian/awasi',
  '/ujian/nilai',
  '/ujian/remedial',
];

const DEFAULT_FALLBACK_ROUTES = [
  '/(guru-tabs)/dashboard',
  '/(guru-tabs)/profil',
  '/rekap-honor-guru',
  '/pengaturan-aplikasi',
  '/ujian/remedial',
];

export default function MenuScreen() {
  const insets = useSafeAreaInsets();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState<string>('all');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [allowedRoutes, setAllowedRoutes] = useState<string[] | null>(null);
  const [guruName, setGuruName] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const loadLayoutPreference = async () => {
    try {
      const saved = await AsyncStorage.getItem('@guru_menu_layout');
      if (saved === 'grid' || saved === 'list') {
        setViewMode(saved);
      }
    } catch {
      // Abaikan jika gagal membaca preferensi
    }
  };

  const handleToggleViewMode = async (mode: 'grid' | 'list') => {
    setViewMode(mode);
    try {
      await AsyncStorage.setItem('@guru_menu_layout', mode);
    } catch {
      // Abaikan jika gagal menyimpan preferensi
    }
  };

  const fetchUser = async () => {
    try {
      const userStr = await AsyncStorage.getItem('user_guru');
      if (userStr) {
        const parsed = JSON.parse(userStr);
        if (parsed?.nama) setGuruName(parsed.nama);
        if (parsed?.id) {
          await fetchHakAkses(parsed.id);
          return;
        }
      }
      setAllowedRoutes(DEFAULT_FALLBACK_ROUTES);
    } catch {
      setAllowedRoutes(DEFAULT_FALLBACK_ROUTES);
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadLayoutPreference();
      fetchUser();
    }, [])
  );

  useEffect(() => {
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      fetchUser();
    });
    return () => listener.remove();
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchUser();
    } finally {
      setRefreshing(false);
    }
  };

  const fetchHakAkses = async (guruId: any) => {
    try {
      const { data: jabatanGuru } = await supabase
        .from('jabatan_guru')
        .select('*')
        .eq('guru_id', guruId)
        .maybeSingle();

      if (!jabatanGuru) {
        setAllowedRoutes(DEFAULT_FALLBACK_ROUTES);
        return;
      }

      const roleNames: string[] = [];
      if (jabatanGuru.jabatan_utama) roleNames.push(jabatanGuru.jabatan_utama);
      if (jabatanGuru.jabatan_lain_1) roleNames.push(jabatanGuru.jabatan_lain_1);
      if (jabatanGuru.jabatan_lain_2) roleNames.push(jabatanGuru.jabatan_lain_2);
      if (jabatanGuru.jabatan_lain_3) roleNames.push(jabatanGuru.jabatan_lain_3);

      const hasQrAndJam = roleNames.some((r: string) => {
        const lower = (r || '').toLowerCase();
        return (
          lower.includes('kepala sekolah') ||
          lower.includes('kepsek') ||
          lower.includes('bendahara') ||
          lower.includes('waka') ||
          lower.includes('kurikulum') ||
          lower.includes('operator') ||
          lower.includes('admin')
        );
      });

      const { data: dataJabatan } = await supabase
        .from('data_jabatan')
        .select('hak_akses')
        .in('nama_jabatan', roleNames);

      const mergedAkses = new Set<string>(DEFAULT_FALLBACK_ROUTES);

      // Hak akses tambahan per guru (kolom hak_akses di jabatan_guru)
      if (Array.isArray(jabatanGuru.hak_akses)) {
        jabatanGuru.hak_akses.forEach((dbRoute: string) => {
          const mobileRoute = ROUTE_MAPPING[dbRoute] || dbRoute;
          if (!mobileRoute.startsWith('/ujian/') && !dbRoute.startsWith('/cbt/')) {
            mergedAkses.add(mobileRoute);
          }
        });
      }

      // Aturan khusus Ujian CBT (penunjukan Ketua Panitia & pengesahan SOP)
      try {
        let hasKetuaPanitia = false;
        let ketuaGuruId: any = null;

        const { data: listGuruJabatan } = await supabase
          .from('jabatan_guru')
          .select('guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3');

        const foundKetua = listGuruJabatan?.find((jg: any) => {
          const jRoles = [
            jg.jabatan_utama,
            jg.jabatan_lain_1,
            jg.jabatan_lain_2,
            jg.jabatan_lain_3,
          ];
          return jRoles.some((r: any) => (r || '').toLowerCase().includes('ketua panitia'));
        });

        if (foundKetua) {
          hasKetuaPanitia = true;
          ketuaGuruId = foundKetua.guru_id;
        }

        // Fallback: cek juga arsip SK Pengangkatan Panitia yang masih aktif
        let activeSkPanitia: any = null;
        try {
          const { data: skAktif } = await supabase
            .from('cbt_sk_panitia')
            .select('id, status, ketua_guru_id, ketua_nama, sekretaris_guru_id, bendahara_guru_id')
            .neq('status', 'diberhentikan')
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (skAktif && (skAktif.ketua_guru_id || skAktif.ketua_nama)) {
            activeSkPanitia = skAktif;
            hasKetuaPanitia = true;
            if (!ketuaGuruId && skAktif.ketua_guru_id) {
              ketuaGuruId = skAktif.ketua_guru_id;
            }
          }
        } catch {
          // Abaikan jika tabel cbt_sk_panitia belum dibuat
        }

        const { data: panitia } = await supabase
          .from('cbt_struktur_panitia')
          .select('*')
          .order('id', { ascending: false })
          .limit(1)
          .maybeSingle();

        const isManagerUser = roleNames.some((r: string) => {
          const l = (r || '').toLowerCase();
          return (
            l.includes('kepala sekolah') ||
            l.includes('kepsek') ||
            l.includes('operator') ||
            l.includes('admin') ||
            l.includes('waka') ||
            l.includes('kurikulum')
          );
        });

        const isPanitiaMember = Boolean(
          isManagerUser ||
            (activeSkPanitia &&
              (Number(activeSkPanitia.ketua_guru_id) === Number(guruId) ||
                Number(activeSkPanitia.sekretaris_guru_id) === Number(guruId) ||
                Number(activeSkPanitia.bendahara_guru_id) === Number(guruId))) ||
            (panitia &&
              (Number(panitia.sekretaris_guru_id) === Number(guruId) ||
                Number(panitia.ketua_panitia_guru_id) === Number(guruId) ||
                Number(panitia.bendahara_guru_id) === Number(guruId))) ||
            roleNames.some((r: string) => {
              const l = (r || '').toLowerCase();
              return l.includes('panitia') || l.includes('sekretaris');
            })
        );

        mergedAkses.add('/ujian/sk-panitia');
        mergedAkses.add('/ujian/program-kerja');
        if (isManagerUser) {
          mergedAkses.add('/statistik-platform');
          mergedAkses.add('/ujian/tata-tertib');
          mergedAkses.add('/ujian/paket-soal');
          mergedAkses.add('/ujian/soal');
          mergedAkses.add('/ujian/kisi-kisi');
          mergedAkses.add('/ujian/ruang-peserta');
          mergedAkses.add('/ujian/pengaturan-ujian');
          mergedAkses.add('/ujian/jadwal');
        } else if (hasKetuaPanitia) {
          const isKetuaUser =
            Number(ketuaGuruId) === Number(guruId) ||
            roleNames.some((r: string) => (r || '').toLowerCase().includes('ketua panitia'));

          const { data: sop } = await supabase
            .from('cbt_sop_persetujuan')
            .select('id, tanda_tangan_ketua, is_approved, is_tata_tertib_approved')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          const isKetuaSignedSop = Boolean(
            sop && (sop.tanda_tangan_ketua || sop.is_approved || sop.is_tata_tertib_approved)
          );

          if (isKetuaUser || isPanitiaMember || isKetuaSignedSop) {
            mergedAkses.add('/ujian/tata-tertib');
          }
          if (isPanitiaMember || isKetuaSignedSop) {
            mergedAkses.add('/ujian/paket-soal');
            mergedAkses.add('/ujian/soal');
            mergedAkses.add('/ujian/kisi-kisi');
            if (isPanitiaMember) {
              mergedAkses.add('/ujian/ruang-peserta');
              mergedAkses.add('/ujian/pengaturan-ujian');
            }
            mergedAkses.add('/ujian/jadwal');
          }
        }
      } catch (cbtErr) {
        console.error('Error checking CBT menu rules in mobile:', cbtErr);
      }

      dataJabatan?.forEach((row: any) => {
        if (Array.isArray(row.hak_akses)) {
          row.hak_akses.forEach((dbRoute: string) => {
            if (dbRoute === '*') {
              IMPLEMENTED_ROUTES.forEach((r) => {
                if (!r.startsWith('/ujian/')) mergedAkses.add(r);
              });
              return;
            }
            const mobileRoute = ROUTE_MAPPING[dbRoute] || dbRoute;

            // Rute Ujian CBT hanya diatur oleh aturan khusus CBT di atas
            if (mobileRoute.startsWith('/ujian/') || dbRoute.startsWith('/cbt/')) {
              return;
            }

            if (mobileRoute === '/qr-presensi-guru' || mobileRoute === '/master-jam-guru') {
              if (hasQrAndJam) {
                mergedAkses.add(mobileRoute);
              }
            } else {
              mergedAkses.add(mobileRoute);
            }
          });
        }
      });

      if (hasQrAndJam) {
        mergedAkses.add('/qr-presensi-guru');
        mergedAkses.add('/master-jam-guru');
      }

      const hasAnyFinance =
        roleNames.some((r: string) => {
          const lower = (r || '').toLowerCase();
          return (
            lower.includes('kepala sekolah') ||
            lower.includes('kepsek') ||
            lower.includes('bendahara') ||
            lower.includes('operator') ||
            lower.includes('admin') ||
            lower.includes('tu') ||
            lower.includes('tata usaha')
          );
        }) ||
        mergedAkses.has('/pemasukan-lainnya') ||
        mergedAkses.has('/tagihan-siswa') ||
        mergedAkses.has('/rekap-keuangan') ||
        mergedAkses.has('/biaya-mutu');

      if (hasAnyFinance) {
        mergedAkses.add('/pengeluaran');
        mergedAkses.add('/rekap-keuangan');
        mergedAkses.add('/laporan-keuangan');
      }

      if (mergedAkses.has('/rapor') || mergedAkses.has('/kartu-siswa')) {
        mergedAkses.add('/kartu-sampul-rapor');
      }

      const hasLegerRole = roleNames.some((r: string) => {
        const lower = (r || '').toLowerCase();
        return (
          lower.includes('operator') ||
          lower.includes('admin') ||
          lower.includes('kepala sekolah') ||
          lower.includes('kepsek') ||
          lower.includes('waka') ||
          lower.includes('kurikulum') ||
          lower.includes('wali kelas')
        );
      });

      let isAssignedWali = false;
      try {
        const { data: waliCheck } = await supabase
          .from('data_kelas')
          .select('id')
          .eq('wali_kelas_id', guruId)
          .limit(1);
        isAssignedWali = Boolean(waliCheck && waliCheck.length > 0);
      } catch {
        // Abaikan jika gagal cek wali kelas
      }

      if (hasLegerRole || isAssignedWali || mergedAkses.has('/rapor')) {
        mergedAkses.add('/leger-nilai');
      }

      setAllowedRoutes(Array.from(mergedAkses));
    } catch (e) {
      console.error('Error in fetchHakAkses:', e);
      setAllowedRoutes(DEFAULT_FALLBACK_ROUTES);
    }
  };

  const handleMenuPress = (menuName: string, route: string) => {
    if (IMPLEMENTED_ROUTES.includes(route)) {
      router.push(route as any);
    } else {
      Alert.alert('Info', `Fitur ${menuName} (Mobile) sedang dalam tahap pengembangan.`);
    }
  };

  const accessibleGroups = useMemo(() => {
    if (!allowedRoutes) return [];
    return MENU_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => allowedRoutes.includes(item.route)),
    })).filter((group) => group.items.length > 0);
  }, [allowedRoutes]);

  const totalAccessibleMenus = useMemo(
    () => accessibleGroups.reduce((acc, g) => acc + g.items.length, 0),
    [accessibleGroups]
  );

  const visibleGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accessibleGroups
      .filter((group) => selectedGroupId === 'all' || group.id === selectedGroupId)
      .map((group) => {
        if (!q) return group;
        const matchedItems = group.items.filter(
          (item) =>
            item.name.toLowerCase().includes(q) ||
            item.desc.toLowerCase().includes(q) ||
            (item.keywords || '').toLowerCase().includes(q) ||
            group.title.toLowerCase().includes(q)
        );
        return { ...group, items: matchedItems };
      })
      .filter((group) => group.items.length > 0);
  }, [accessibleGroups, selectedGroupId, searchQuery]);

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const handleResetFilter = () => {
    setSearchQuery('');
    setSelectedGroupId('all');
  };

  const isSearching = searchQuery.trim().length > 0;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* FIXED HEADER BIRU PRIMER SOLID (Standar SKILL.md 4B) */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Semua Menu
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {guruName
              ? `${guruName} • ${totalAccessibleMenus} menu tersedia`
              : 'Navigasi layanan & modul SIAKAD'}
          </Text>
        </View>

        <View style={styles.viewToggleGroup}>
          <TouchableOpacity
            style={[styles.viewToggleBtn, viewMode === 'grid' && styles.viewToggleBtnActive]}
            onPress={() => handleToggleViewMode('grid')}
            activeOpacity={0.75}
            accessibilityLabel="Tampilan kotak menu"
          >
            <LayoutGrid
              size={17}
              color={viewMode === 'grid' ? '#1E257F' : 'rgba(255,255,255,0.8)'}
            />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.viewToggleBtn, viewMode === 'list' && styles.viewToggleBtnActive]}
            onPress={() => handleToggleViewMode('list')}
            activeOpacity={0.75}
            accessibilityLabel="Tampilan daftar menu"
          >
            <List
              size={17}
              color={viewMode === 'list' ? '#1E257F' : 'rgba(255,255,255,0.8)'}
            />
          </TouchableOpacity>
        </View>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 92 },
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={['#1E257F']}
              tintColor="#1E257F"
            />
          }
        >
          {/* KARTU PENCARIAN & FILTER GRUP (Di dalam body, sesuai SKILL.md 4B & 4C) */}
          <View style={styles.filterCard}>
            <View style={styles.searchBox}>
              <Search size={18} color="#64748B" />
              <TextInput
                style={styles.searchInput}
                placeholder="Cari menu (misal: nilai, presensi, rapor...)"
                placeholderTextColor="#94A3B8"
                value={searchQuery}
                onChangeText={setSearchQuery}
                returnKeyType="search"
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  onPress={() => setSearchQuery('')}
                  style={styles.clearBtn}
                  activeOpacity={0.75}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  accessibilityLabel="Hapus pencarian"
                >
                  <X size={16} color="#64748B" />
                </TouchableOpacity>
              )}
            </View>

            {accessibleGroups.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                <TouchableOpacity
                  style={[
                    styles.filterChip,
                    selectedGroupId === 'all' && styles.filterChipActive,
                  ]}
                  onPress={() => setSelectedGroupId('all')}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      selectedGroupId === 'all' && styles.filterChipTextActive,
                    ]}
                  >
                    Semua ({totalAccessibleMenus})
                  </Text>
                </TouchableOpacity>

                {accessibleGroups.map((group) => {
                  const active = selectedGroupId === group.id;
                  return (
                    <TouchableOpacity
                      key={group.id}
                      style={[styles.filterChip, active && styles.filterChipActive]}
                      onPress={() => setSelectedGroupId(group.id)}
                      activeOpacity={0.75}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          active && styles.filterChipTextActive,
                        ]}
                      >
                        {group.title}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>

          {/* SKELETON LOADING SAAT MEMUAT HAK AKSES (SKILL.md 4F Tipe 1) */}
          {allowedRoutes === null ? (
            <View style={styles.skeletonWrap}>
              {[1, 2].map((key) => (
                <View key={key} style={styles.sectionCard}>
                  <View style={styles.sectionHeader}>
                    <View style={styles.skeletonIconBox} />
                    <View style={styles.skeletonTitleBar} />
                  </View>
                  <View style={styles.gridBody}>
                    {[1, 2, 3, 4, 5, 6, 7, 8].map((cell) => (
                      <View key={cell} style={styles.gridCell}>
                        <View style={styles.skeletonTile} />
                        <View style={styles.skeletonLabel} />
                      </View>
                    ))}
                  </View>
                </View>
              ))}
            </View>
          ) : visibleGroups.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                <Search size={24} color="#94A3B8" />
              </View>
              <Text style={styles.emptyTitle}>Menu Tidak Ditemukan</Text>
              <Text style={styles.emptyDesc}>
                {isSearching
                  ? `Tidak ada menu yang cocok dengan "${searchQuery}" untuk akun ${getSapaanPegawai()}.`
                  : `Belum ada menu yang tersedia pada kategori ini.`}
              </Text>
              {(isSearching || selectedGroupId !== 'all') && (
                <TouchableOpacity
                  style={styles.resetBtn}
                  onPress={handleResetFilter}
                  activeOpacity={0.8}
                >
                  <RotateCcw size={15} color="#FFFFFF" />
                  <Text style={styles.resetBtnText}>Reset Filter</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            visibleGroups.map((group) => {
              const GroupIcon = group.icon;
              const isCollapsed = !isSearching && selectedGroupId === 'all' && Boolean(collapsedGroups[group.id]);

              return (
                <View key={group.id} style={styles.sectionCard}>
                  <TouchableOpacity
                    style={[
                      styles.sectionHeader,
                      isCollapsed && { borderBottomWidth: 0 },
                    ]}
                    onPress={() => toggleGroup(group.id)}
                    activeOpacity={0.75}
                  >
                    <View style={styles.sectionHeaderLeft}>
                      <View style={styles.sectionIconBox}>
                        <GroupIcon size={17} color="#1E257F" />
                      </View>
                      <Text style={styles.sectionTitle} numberOfLines={1}>
                        {group.title}
                      </Text>
                      <View style={styles.countBadge}>
                        <Text style={styles.countBadgeText}>{group.items.length}</Text>
                      </View>
                    </View>
                    {!isSearching && selectedGroupId === 'all' && (
                      <View style={styles.collapseIconWrap}>
                        {isCollapsed ? (
                          <ChevronDown size={18} color="#64748B" />
                        ) : (
                          <ChevronUp size={18} color="#64748B" />
                        )}
                      </View>
                    )}
                  </TouchableOpacity>

                  {!isCollapsed &&
                    (viewMode === 'grid' ? (
                      <View style={styles.gridBody}>
                        {group.items.map((item) => {
                          const Icon = item.icon;
                          return (
                            <TouchableOpacity
                              key={item.route}
                              style={styles.gridCell}
                              onPress={() => handleMenuPress(item.name, item.route)}
                              activeOpacity={0.75}
                            >
                              <View style={styles.gridIconBox}>
                                <Icon size={22} color="#1E257F" />
                              </View>
                              <Text style={styles.gridLabel} numberOfLines={2}>
                                {item.name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : (
                      <View style={styles.listBody}>
                        {group.items.map((item, idx) => {
                          const Icon = item.icon;
                          return (
                            <TouchableOpacity
                              key={item.route}
                              style={[
                                styles.listRow,
                                idx > 0 && styles.listRowDivider,
                              ]}
                              onPress={() => handleMenuPress(item.name, item.route)}
                              activeOpacity={0.75}
                            >
                              <View style={styles.listIconBox}>
                                <Icon size={19} color="#1E257F" />
                              </View>
                              <View style={styles.listTextWrap}>
                                <Text style={styles.listTitle} numberOfLines={1}>
                                  {item.name}
                                </Text>
                                <Text style={styles.listDesc} numberOfLines={1}>
                                  {item.desc}
                                </Text>
                              </View>
                              <ChevronRight size={17} color="#94A3B8" />
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ))}
                </View>
              );
            })
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA',
  },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: '#E0E7FF',
    fontSize: 12,
    marginTop: 2,
  },
  viewToggleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 12,
    padding: 3,
    gap: 3,
  },
  viewToggleBtn: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewToggleBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
  },
  filterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 12,
    gap: 10,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#1A1818',
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
  },
  clearBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterChipActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F8F9FA',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 8,
  },
  sectionHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
  },
  sectionIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E257F',
    flexShrink: 1,
  },
  countBadge: {
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  countBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1E257F',
  },
  collapseIconWrap: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridBody: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 6,
    paddingVertical: 10,
  },
  gridCell: {
    width: '25%',
    alignItems: 'center',
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  gridIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  gridLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1A1818',
    textAlign: 'center',
    lineHeight: 15,
  },
  listBody: {
    paddingHorizontal: 14,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
    minHeight: 58,
  },
  listRowDivider: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  listIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#ECEEFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  listTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1A1818',
  },
  listDesc: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  skeletonWrap: {
    gap: 14,
  },
  skeletonIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#E2E8F0',
  },
  skeletonTitleBar: {
    width: 140,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#E2E8F0',
  },
  skeletonTile: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: '#E2E8F0',
    marginBottom: 8,
  },
  skeletonLabel: {
    width: 52,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#E2E8F0',
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1A1818',
  },
  emptyDesc: {
    fontSize: 12.5,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 18,
  },
  resetBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    minHeight: 42,
    borderRadius: 12,
  },
  resetBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
});
