import { Home, FileSignature, Users, Briefcase, School, BookOpen, CalendarDays, Clock, Edit3, Award, Wallet, FileText, Mail, LayoutDashboard, Image as ImageIcon, Megaphone, Trophy, UserMinus, UserCog, Building2, DoorOpen, ClipboardList, Target, Activity, Book, UserCheck, Puzzle, User, QrCode, DollarSign, FileCheck, CreditCard, PieChart, FileWarning } from 'lucide-react';

export const menusConfig = [
  {
    group: "Menu Utama",
    items: [
      { to: "/dashboard-guru", icon: Home, label: "Dashboard" },
      { to: "/profil-guru", icon: User, label: "Profil Saya" }
    ]
  },
  {
    group: "Master Data",
    items: [
      { to: "/data-lembaga", icon: Building2, label: "Identitas Lembaga" },
      { to: "/data-siswa", icon: Users, label: "Data Siswa Aktif" },
      { to: "/verval-daposis", icon: FileCheck, label: "VerVal Dapodik Siswa" },
      { to: "/data-periodik-siswa", icon: ClipboardList, label: "Data Periodik Siswa" },
      { to: "/siswa-nonaktif", icon: UserMinus, label: "Siswa Nonaktif" },
      { to: "/data-pegawai", icon: UserCog, label: "Data Pegawai" },
      { to: "/pegawai-nonaktif", icon: UserMinus, label: "Pegawai Nonaktif" },
      { to: "/data-jabatan", icon: Briefcase, label: "Data Jabatan" },
      { to: "/data-kelas", icon: School, label: "Data Kelas" },
      { to: "/data-ruang", icon: DoorOpen, label: "Data Ruang" },
      { to: "/master-jam", icon: Clock, label: "Master Jam Pelajaran" },
      { to: "/master-jam-presensi", icon: Clock, label: "Master Jam Presensi Siswa" },
      { to: "/master-jam-guru", icon: Clock, label: "Master Jam Kerja Guru" },
      { to: "/mata-pelajaran", icon: BookOpen, label: "Mata Pelajaran" },
      { to: "/data-surat", icon: Mail, label: "Data Surat" }
    ]
  },
  {
    group: "Akademik & Presensi",
    items: [
      { to: "/jadwal-guru", icon: CalendarDays, label: "Jadwal Mengajar" },
      { to: "/presensi-guru", icon: Clock, label: "Presensi Pegawai" },
      { to: "/cetak-qr-presensi-guru", icon: QrCode, label: "Cetak QR Absensi Guru" },
      { to: "/presensi-siswa", icon: UserCheck, label: "Presensi Siswa" },
      { to: "/tujuan-pembelajaran", icon: Target, label: "Tujuan Pembelajaran" },
      { to: "/kelas-mengaji", icon: Book, label: "Kelas Mengaji" },
      { to: "/input-nilai", icon: Edit3, label: "Input Nilai" },
      { to: "/leger-nilai", icon: ClipboardList, label: "Leger Nilai" },
      { to: "/catatan-wali", icon: FileText, label: "Catatan Wali Kelas" },
      { to: "/rapor-guru", icon: Award, label: "Cetak Rapor" },
      { to: "/kartu-sampul-rapor", icon: CreditCard, label: "Kartu Sampul Rapor" }
    ]
  },
  {
    group: "Ujian CBT & Asesmen",
    items: [
      { to: "/cbt/sop-ujian", icon: FileCheck, label: "SOP" },
      { to: "/cbt/jadwal", icon: CalendarDays, label: "Jadwal Ujian" },
      { to: "/cbt/bank-soal", icon: BookOpen, label: "Paket Soal" },
      { to: "/cbt/remedial", icon: ClipboardList, label: "Daftar Remedial" }
    ]
  },
  {
    group: "Keuangan",
    items: [
      { to: "/input-biaya-pengembangan-mutu", icon: ClipboardList, label: "Biaya Pengembangan Mutu" },
      { to: "/tagihan-siswa", icon: Wallet, label: "Tagihan Siswa" },
      { to: "/cetak-surat-tagihan", icon: FileWarning, label: "Cetak Surat Tagihan" },
      { to: "/pemasukan-lainnya", icon: DollarSign, label: "Pemasukan Lainnya" },
      { to: "/pengeluaran", icon: CreditCard, label: "Pengeluaran" },
      { to: "/rekap-honor-guru", icon: Briefcase, label: "Rekap Honor Guru" },
      { to: "/rekap-keuangan", icon: PieChart, label: "Rekap Keuangan" }
    ]
  },
  {
    group: "Administrasi & Kesiswaan",
    items: [
      { to: "/surat-kepsek", icon: FileText, label: "Surat Kepsek" },
      { to: "/surat-kesiswaan", icon: Mail, label: "Surat Kesiswaan" },
      { to: "/kartu-siswa", icon: UserCog, label: "Cetak Kartu Siswa" },
      { to: "/admin/pendaftaran-spmb", icon: FileText, label: "Pendaftaran SPMB" },
      { to: "/verifikasi-ppdb", icon: FileSignature, label: "Verifikasi PPDB" },
      { to: "/prestasi", icon: Trophy, label: "Prestasi Siswa" },
      { to: "/ekstrakurikuler", icon: Activity, label: "Ekstrakurikuler" },
      { to: "/kokurikuler", icon: Puzzle, label: "Kokurikuler" }
    ]
  },
  {
    group: "Portal CMS",
    items: [
      { to: "/cms-beranda", icon: LayoutDashboard, label: "Pengaturan Beranda" },
      { to: "/cms-galeri", icon: ImageIcon, label: "Galeri Website" },
      { to: "/cms-pengumuman", icon: Megaphone, label: "Pengumuman" }
    ]
  }
];
