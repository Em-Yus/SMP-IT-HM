import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../services/supabaseClient';
import Swal from 'sweetalert2';
import {
  FileText,
  Printer,
  Save,
  RefreshCw,
  Calendar,
  BookOpen,
  Plus,
  Trash2,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  ClipboardList,
  Wallet,
  Paperclip,
  Eye,
  Edit3,
  Users,
  DoorOpen,
  GripVertical,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
} from '../../utils/nilaiHelper';
import { getLocalDate } from '../../utils/dateUtils';

const DEFAULT_JENIS_UJIAN = [
  { value: 'PSTS', label: 'PSTS (Penilaian Sumatif Tengah Semester)' },
  { value: 'PSAS', label: 'PSAS (Penilaian Sumatif Akhir Semester)' },
  { value: 'PSAT', label: 'PSAT (Penilaian Sumatif Akhir Tahun)' },
  { value: 'PSAJ', label: 'PSAJ (Penilaian Sumatif Akhir Jenjang)' },
];

const DEFAULT_LAMPIRAN = {
  skPanitia: true,
  rekapPeserta: true,
  jadwalUjian: true,
  daftarRuang: true,
  sopUjian: true,
};

function formatTanggalIndo(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function toUtcMs(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function addDaysToIso(dateStr, offsetDays) {
  const ms = toUtcMs(dateStr);
  if (ms === null) return '';
  const dt = new Date(ms + offsetDays * 86400000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function computeWaktuRelatif(tglMulai, tglSelesai, hariHMulai, hariHSelesai) {
  const startMs = toUtcMs(tglMulai);
  const anchorStartMs = toUtcMs(hariHMulai);
  if (startMs === null || anchorStartMs === null) return '';
  const endMs = toUtcMs(tglSelesai) ?? startMs;
  const anchorEndMs = toUtcMs(hariHSelesai) ?? anchorStartMs;

  const labelSingle = (ms) => {
    if (ms < anchorStartMs) {
      const diff = Math.round((ms - anchorStartMs) / 86400000);
      return `H${diff}`;
    }
    if (ms <= anchorEndMs) {
      return 'Hari H';
    }
    const diff = Math.round((ms - anchorEndMs) / 86400000);
    return `H+${diff}`;
  };

  if (endMs <= startMs) {
    return labelSingle(startMs);
  }

  const lStart = labelSingle(startMs);
  const lEnd = labelSingle(endMs);
  if (lStart === 'Hari H' && lEnd === 'Hari H') {
    const durasi = Math.round((endMs - startMs) / 86400000) + 1;
    return `Hari H (${durasi} Hari)`;
  }
  return `${lStart} s.d. ${lEnd}`;
}

function formatRentangTanggal(tglMulai, tglSelesai) {
  if (!tglMulai) return '-';
  const fmtShort = (s) => {
    const d = new Date(`${s}T00:00:00`);
    if (Number.isNaN(d.getTime())) return s;
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  if (!tglSelesai || tglSelesai === tglMulai) return fmtShort(tglMulai);
  return `${fmtShort(tglMulai)} – ${fmtShort(tglSelesai)}`;
}

function formatRupiah(num) {
  const n = Number(num) || 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(n);
}

function getJenisLabel(jenis) {
  const found = DEFAULT_JENIS_UJIAN.find((j) => j.value === jenis);
  return found ? found.label : jenis;
}

function buildDefaultProgramData({ jenisUjian, semester, tahunAjaran, namaSekolah, kota }) {
  const sekolah = namaSekolah || 'SMP IT Hidayatul Mubtadi-ien';
  const jenisLabel = getJenisLabel(jenisUjian);
  const semText = `Semester ${semester}`;

  return {
    judul_program: `PROGRAM KERJA PANITIA PELAKSANAAN ${jenisLabel.toUpperCase()}`,
    tanggal_dokumen: getLocalDate(),
    kota_penetapan: kota || 'Compreng',
    pengawas_nama: '',
    pengawas_nip: '',
    kata_pengantar: `Puji syukur kehadirat Allah SWT yang telah melimpahkan rahmat, taufik, dan hidayah-Nya sehingga penyusunan Program Kerja Panitia Pelaksanaan ${jenisLabel} ${semText} Tahun Pelajaran ${tahunAjaran} di ${sekolah} dapat diselesaikan dengan baik.\n\nProgram kerja ini disusun sebagai pedoman operasional bagi seluruh panitia, guru mata pelajaran, pengawas ruang, dan pihak terkait agar pelaksanaan asesmen berjalan tertib, terukur, objektif, akuntabel, serta sesuai dengan kalender pendidikan yang berlaku.\n\nKami menyadari bahwa penyusunan program kerja ini masih memiliki kekurangan. Oleh karena itu, saran dan masukan yang konstruktif dari Kepala Sekolah, Pengawas Pembina, serta Dewan Guru sangat kami harapkan demi penyempurnaan penyelenggaraan kegiatan di masa mendatang.`,
    latar_belakang: `Evaluasi dan asesmen hasil belajar peserta didik merupakan bagian integral dari proses pendidikan untuk mengukur ketercapaian tujuan pembelajaran pada setiap mata pelajaran.\n\nDalam rangka menjamin mutu penyelenggaraan ${jenisLabel} ${semText} Tahun Pelajaran ${tahunAjaran} di ${sekolah}, diperlukan perencanaan yang sistematis, pembagian tugas kepanitiaan yang jelas, jadwal pelaksanaan yang teratur, serta pengelolaan anggaran yang transparan. Program kerja ini menjadi acuan resmi mulai dari tahap persiapan, pelaksanaan ujian berbasis CBT/komputer, pengolahan nilai, hingga pelaporan hasil asesmen.`,
    dasar_hukum: `1. Undang-Undang Republik Indonesia Nomor 20 Tahun 2003 tentang Sistem Pendidikan Nasional.\n2. Peraturan Pemerintah Nomor 57 Tahun 2021 tentang Standar Nasional Pendidikan sebagaimana telah diubah dengan PP Nomor 4 Tahun 2022.\n3. Permendikbudristek Nomor 21 Tahun 2022 tentang Standar Penilaian Pendidikan pada PAUD, Jenjang Pendidikan Dasar, dan Jenjang Pendidikan Menengah.\n4. Kalender Pendidikan ${sekolah} Tahun Pelajaran ${tahunAjaran}.\n5. Keputusan Kepala ${sekolah} tentang Pembentukan Panitia Pelaksanaan ${jenisUjian} ${semText} Tahun Pelajaran ${tahunAjaran}.`,
    tujuan: `1. Memberikan pedoman kerja yang terarah, terpadu, dan terukur bagi panitia pelaksana ${jenisUjian}.\n2. Mengukur capaian kompetensi peserta didik selama ${semText} Tahun Pelajaran ${tahunAjaran} secara objektif dan transparan.\n3. Menyediakan data hasil belajar sebagai bahan umpan balik perbaikan pembelajaran, remedial, pengayaan, dan penyusunan rapor.\n4. Menjamin ketertiban administrasi dan pertanggungjawaban pelaksanaan asesmen sekolah kepada Kepala Sekolah dan Pengawas Pembina.`,
    sasaran: `Sasaran kegiatan ${jenisLabel} ${semText} Tahun Pelajaran ${tahunAjaran} ini adalah seluruh peserta didik aktif ${sekolah} kelas VII, VIII, dan IX yang terdaftar pada tahun pelajaran berjalan, serta seluruh pendidik dan tenaga kependidikan yang bertugas sebagai pembuat soal, proktor/teknisi CBT, dan pengawas ruang.`,
    tata_tertib_singkat: `1. Peserta ujian wajib hadir di ruang ujian paling lambat 15 menit sebelum ujian dimulai dengan mengenakan seragam sekolah rapi.\n2. Peserta login ke sistem CBT menggunakan akun masing-masing dan dilarang keras membuka aplikasi lain, bekerja sama, atau menyontek.\n3. Pengawas ruang memeriksa kehadiran peserta, membacakan tata tertib, memantau jalannya ujian, dan mengisi berita acara pelaksanaan.\n4. Peserta yang berhalangan hadir dengan alasan sah wajib mengikuti ujian susulan sesuai jadwal yang ditetapkan panitia.`,
    penutup: `Demikian Program Kerja Panitia Pelaksanaan ${jenisLabel} ${semText} Tahun Pelajaran ${tahunAjaran} ${sekolah} ini disusun sebagai acuan pelaksanaan tugas kepanitiaan.\n\nSemoga Allah SWT senantiasa memberikan kemudahan, kelancaran, dan keberkahan dalam seluruh rangkaian kegiatan asesmen ini. Atas perhatian, dukungan, dan kerja sama Kepala Sekolah, Pengawas Pembina, Dewan Guru, serta seluruh pihak terkait, kami ucapkan terima kasih.`,
    time_schedule: [
      { tahap: 'Persiapan', kegiatan: 'Rapat pembentukan panitia & penerbitan SK Panitia Ujian', tanggal_mulai: '', tanggal_selesai: '', waktu: 'H-21 s.d. H-18', pj: 'Kepala Sekolah & Ketua Panitia' },
      { tahap: 'Persiapan', kegiatan: 'Penyusunan Program Kerja, SOP, & Jadwal Pelaksanaan Ujian', tanggal_mulai: '', tanggal_selesai: '', waktu: 'H-17 s.d. H-14', pj: 'Ketua & Sekretaris Panitia' },
      { tahap: 'Persiapan', kegiatan: 'Pengumpulan kisi-kisi, input bank soal CBT, & verifikasi soal', tanggal_mulai: '', tanggal_selesai: '', waktu: 'H-14 s.d. H-5', pj: 'Guru Mapel & Sekretaris' },
      { tahap: 'Persiapan', kegiatan: 'Penyiapan ruang ujian, kartu peserta, denah duduk, & uji coba CBT', tanggal_mulai: '', tanggal_selesai: '', waktu: 'H-4 s.d. H-1', pj: 'Panitia & Proktor CBT' },
      { tahap: 'Pelaksanaan', kegiatan: `Pelaksanaan ${jenisUjian} Utama Berbasis CBT`, tanggal_mulai: '', tanggal_selesai: '', waktu: 'Hari H (6 Hari)', pj: 'Seluruh Panitia & Pengawas' },
      { tahap: 'Pelaksanaan', kegiatan: 'Pelaksanaan Ujian Susulan & Remedial', tanggal_mulai: '', tanggal_selesai: '', waktu: 'H+1 s.d. H+3', pj: 'Panitia & Guru Mapel' },
      { tahap: 'Pelaporan', kegiatan: 'Pengolahan nilai, rekap leger, & pelaporan hasil ke Kepala Sekolah', tanggal_mulai: '', tanggal_selesai: '', waktu: 'H+4 s.d. H+7', pj: 'Sekretaris & Bendahara' },
    ],
    rab_items: [
      { uraian: 'Honorarium Ketua Panitia', volume: 1, satuan: 'Orang', harga: 0, keterangan: '' },
      { uraian: 'Honorarium Sekretaris Panitia', volume: 1, satuan: 'Orang', harga: 0, keterangan: '' },
      { uraian: 'Honorarium Bendahara Panitia', volume: 1, satuan: 'Orang', harga: 0, keterangan: '' },
      { uraian: 'Penggandaan Administrasi, Kartu Peserta, & Berita Acara', volume: 1, satuan: 'Paket', harga: 0, keterangan: '' },
      { uraian: 'ATK & Perlengkapan Ruang Ujian', volume: 1, satuan: 'Paket', harga: 0, keterangan: '' },
      { uraian: 'Konsumsi Panitia & Pengawas Ruang', volume: 6, satuan: 'Hari', harga: 0, keterangan: '' },
    ],
    lampiran_config: { ...DEFAULT_LAMPIRAN },
  };
}

function renderMultiline(text) {
  return String(text || '')
    .split('\n')
    .filter((line) => line.trim() !== '');
}

export default function CbtProgramKerja() {
  const defaultTahun = useMemo(() => getDefaultTahunPelajaran(), []);
  const defaultSemester = useMemo(() => getDefaultSemester(), []);
  const daftarTahun = useMemo(() => getDaftarTahunPelajaran(), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [filterJenis, setFilterJenis] = useState('PSAS');
  const [dbJenisList, setDbJenisList] = useState([]);

  const [activeTab, setActiveTab] = useState('narasi'); // 'narasi' | 'jadwal_rab' | 'pratinjau'
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [tableMissing, setTableMissing] = useState(false);
  const [recordId, setRecordId] = useState(null);
  const [dragScheduleIdx, setDragScheduleIdx] = useState(null);
  const [dragOverScheduleIdx, setDragOverScheduleIdx] = useState(null);
  const [dragRabIdx, setDragRabIdx] = useState(null);
  const [dragOverRabIdx, setDragOverRabIdx] = useState(null);
  const [hariHMulai, setHariHMulai] = useState('');
  const [hariHSelesai, setHariHSelesai] = useState('');

  // Master data dari DB
  const [dataLembaga, setDataLembaga] = useState(null);
  const [skPanitia, setSkPanitia] = useState(null);
  const [rekapPeserta, setRekapPeserta] = useState([]);
  const [jadwalUjian, setJadwalUjian] = useState([]);
  const [pengawasRuangMap, setPengawasRuangMap] = useState({});
  const [dataRuang, setDataRuang] = useState([]);
  const [honorJabatanMap, setHonorJabatanMap] = useState({});

  const [form, setForm] = useState(() =>
    buildDefaultProgramData({
      jenisUjian: 'PSAS',
      semester: defaultSemester,
      tahunAjaran: defaultTahun,
      namaSekolah: 'SMP IT Hidayatul Mubtadi-ien',
      kota: 'Compreng',
    })
  );

  const jenisOptions = useMemo(() => {
    const map = new Map();
    DEFAULT_JENIS_UJIAN.forEach((j) => map.set(j.value, j.label));
    dbJenisList.forEach((j) => {
      const clean = String(j || '').trim();
      if (clean && !map.has(clean)) map.set(clean, clean);
    });
    return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
  }, [dbJenisList]);

  // 1. Muat master lembaga, peserta, ruang, honor jabatan, dan jenis ujian
  useEffect(() => {
    const initMaster = async () => {
      setIsInitialLoading(true);
      try {
        const userSession = localStorage.getItem('user_guru');
        const userObj = userSession ? JSON.parse(userSession) : null;
        const storedPerms = localStorage.getItem('user_permissions');
        const permissions = storedPerms ? JSON.parse(storedPerms) : [];
        const storedRoles = localStorage.getItem('user_roles');
        const userRoles = storedRoles ? JSON.parse(storedRoles) : [];

        const isEditor =
          userObj?.role === 'admin' ||
          permissions.includes('*') ||
          userRoles.some((r) => {
            const lower = String(r || '').toLowerCase();
            return (
              lower.includes('kepala sekolah') ||
              lower.includes('kepsek') ||
              lower.includes('operator') ||
              lower.includes('admin') ||
              lower.includes('waka') ||
              lower.includes('kurikulum') ||
              lower.includes('panitia') ||
              lower.includes('sekretaris') ||
              lower.includes('bendahara')
            );
          });
        setCanEdit(isEditor);

        const [lembagaRes, kelasRes, siswaRes, ruangRes, jabatanRes, sopJenisRes, jadwalJenisRes] =
          await Promise.all([
            supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
            supabase
              .from('data_kelas')
              .select('id, nama_kelas, tingkat')
              .order('tingkat', { ascending: true })
              .order('nama_kelas', { ascending: true }),
            supabase
              .from('data_siswa')
              .select('id, kelas, jenis_kelamin, status_keaktifan')
              .eq('status_keaktifan', 'Aktif')
              .neq('kelas', 'Calon Siswa'),
            supabase
              .from('data_ruang')
              .select('id, kode_ruang, nama_ruang')
              .order('kode_ruang', { ascending: true }),
            supabase.from('data_jabatan').select('nama_jabatan, honor'),
            supabase
              .from('cbt_sop_persetujuan')
              .select('jenis_ujian')
              .order('created_at', { ascending: false })
              .limit(10),
            supabase.from('cbt_jadwal_ujian').select('jenis_ujian').limit(50),
          ]);

        if (lembagaRes.data) setDataLembaga(lembagaRes.data);
        setDataRuang(ruangRes.data || []);

        // Hitung rekap peserta aktif per kelas (pencocokan nama kelas di data_siswa.kelas)
        const activeSiswa = siswaRes.data || [];
        const kelasList = kelasRes.data || [];
        const normKelas = (val) => String(val || '').trim().toLowerCase();
        const rekap = kelasList.map((k) => {
          const targetKey = normKelas(k.nama_kelas);
          const inKelas = activeSiswa.filter((s) => normKelas(s.kelas) === targetKey);
          const laki = inKelas.filter((s) => {
            const jk = String(s.jenis_kelamin || '').trim().toLowerCase();
            return jk === 'l' || jk.includes('laki');
          }).length;
          const perempuan = inKelas.length - laki;
          return {
            id: k.id,
            nama_kelas: k.nama_kelas,
            tingkat: k.tingkat,
            laki,
            perempuan,
            total: inKelas.length,
          };
        });
        // Tambahkan rombel ekstra jika ada siswa aktif yang nama kelasnya belum ada di data_kelas
        const knownKeys = new Set(kelasList.map((k) => normKelas(k.nama_kelas)));
        const extraMap = new Map();
        activeSiswa.forEach((s) => {
          const raw = String(s.kelas || '').trim();
          const key = normKelas(raw);
          if (!raw || knownKeys.has(key)) return;
          if (!extraMap.has(key)) extraMap.set(key, { nama_kelas: raw, list: [] });
          extraMap.get(key).list.push(s);
        });
        extraMap.forEach((entry, key) => {
          const laki = entry.list.filter((s) => {
            const jk = String(s.jenis_kelamin || '').trim().toLowerCase();
            return jk === 'l' || jk.includes('laki');
          }).length;
          rekap.push({
            id: `extra-${key}`,
            nama_kelas: entry.nama_kelas,
            tingkat: entry.nama_kelas.match(/\d+/)?.[0] || '-',
            laki,
            perempuan: entry.list.length - laki,
            total: entry.list.length,
          });
        });
        setRekapPeserta(rekap);

        // Honor panitia dari data_jabatan
        const hMap = {};
        (jabatanRes.data || []).forEach((j) => {
          const key = String(j.nama_jabatan || '').toLowerCase();
          if (key) hMap[key] = Number(j.honor) || 0;
        });
        setHonorJabatanMap(hMap);

        const jenisFromDb = [
          ...(sopJenisRes.data || []).map((r) => r.jenis_ujian),
          ...(jadwalJenisRes.data || []).map((r) => r.jenis_ujian),
        ].filter(Boolean);
        setDbJenisList(Array.from(new Set(jenisFromDb)));

        const latestJenis = sopJenisRes.data?.[0]?.jenis_ujian;
        if (latestJenis) setFilterJenis(String(latestJenis).trim());
      } catch (err) {
        console.error('Gagal memuat master Program Kerja:', err);
      } finally {
        setIsInitialLoading(false);
      }
    };

    initMaster();
  }, []);

  // 2. Muat dokumen Program Kerja, SK Panitia, dan Jadwal Ujian sesuai periode
  const fetchPeriodData = async () => {
    setIsLoadingDoc(true);
    try {
      const [prokerRes, skRes, jadwalRes, baRes] = await Promise.all([
        supabase
          .from('cbt_program_kerja')
          .select('*')
          .eq('tahun_ajaran', filterTahun)
          .eq('semester', filterSemester)
          .eq('jenis_ujian', filterJenis)
          .maybeSingle(),
        supabase
          .from('cbt_sk_panitia')
          .select('*')
          .eq('tahun_ajaran', filterTahun)
          .eq('semester', filterSemester)
          .eq('jenis_ujian', filterJenis)
          .maybeSingle(),
        supabase
          .from('cbt_jadwal_ujian')
          .select(
            'id, tanggal_ujian, jam_mulai, jam_selesai, durasi_menit, jenis_ujian, nama_ujian, data_kelas(nama_kelas), data_mapel(nama_mapel), data_ruang(id, kode_ruang, nama_ruang), pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama)'
          )
          .order('tanggal_ujian', { ascending: true })
          .order('jam_mulai', { ascending: true }),
        supabase
          .from('cbt_berita_acara')
          .select(
            'jadwal_id, ruang_id, pengawas_guru_id, data_guru(id, nama, tanggal_keluar), data_ruang(id, kode_ruang, nama_ruang)'
          ),
      ]);

      setSkPanitia(skRes.data || null);
      const allJadwal = jadwalRes.data || [];
      const matchedJenis = allJadwal.filter(
        (j) => String(j.jenis_ujian || '').trim().toLowerCase() === String(filterJenis || '').trim().toLowerCase()
      );
      const loadedJadwal = matchedJenis.length > 0 ? matchedJenis : allJadwal;
      setJadwalUjian(loadedJadwal);

      // Peta pengawas per jadwal & ruang dari cbt_berita_acara
      const pMap = {};
      (baRes.data || []).forEach((item) => {
        if (!item.jadwal_id || !item.ruang_id || item.data_guru?.tanggal_keluar) return;
        const jKey = Number(item.jadwal_id);
        if (!pMap[jKey]) pMap[jKey] = {};
        if (item.data_guru?.nama) {
          pMap[jKey][Number(item.ruang_id)] = item.data_guru.nama;
        }
      });
      setPengawasRuangMap(pMap);

      // Tentukan patokan Hari H otomatis dari baris Hari H tersimpan atau jadwal ujian CBT
      const jadwalDates = loadedJadwal
        .map((j) => String(j.tanggal_ujian || '').slice(0, 10))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort();
      const savedSchedule = Array.isArray(prokerRes.data?.time_schedule)
        ? prokerRes.data.time_schedule
        : [];
      const savedHariHRow = savedSchedule.find(
        (r) =>
          String(r.waktu || '').toLowerCase().startsWith('hari h') &&
          /^\d{4}-\d{2}-\d{2}$/.test(String(r.tanggal_mulai || ''))
      );
      setHariHMulai(savedHariHRow?.tanggal_mulai || jadwalDates[0] || '');
      setHariHSelesai(
        savedHariHRow?.tanggal_selesai ||
          savedHariHRow?.tanggal_mulai ||
          jadwalDates[jadwalDates.length - 1] ||
          jadwalDates[0] ||
          ''
      );

      const defaults = buildDefaultProgramData({
        jenisUjian: filterJenis,
        semester: filterSemester,
        tahunAjaran: filterTahun,
        namaSekolah: dataLembaga?.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien',
        kota: dataLembaga?.kecamatan || 'Compreng',
      });

      // Isi nominal default honor panitia jika tersedia di data_jabatan
      const findHonor = (kw) => {
        const entry = Object.entries(honorJabatanMap).find(([k]) => k.includes(kw));
        return entry ? entry[1] : 0;
      };
      defaults.rab_items = defaults.rab_items.map((item) => {
        const u = item.uraian.toLowerCase();
        if (u.includes('ketua panitia')) return { ...item, harga: findHonor('ketua panitia') };
        if (u.includes('sekretaris panitia')) return { ...item, harga: findHonor('sekretaris panitia') };
        if (u.includes('bendahara panitia')) return { ...item, harga: findHonor('bendahara panitia') };
        return item;
      });

      if (prokerRes.error) {
        const msg = String(prokerRes.error.message || '').toLowerCase();
        if (prokerRes.error.code === '42P01' || msg.includes('does not exist') || msg.includes('schema cache')) {
          setTableMissing(true);
          setRecordId(null);
          setForm(defaults);
          return;
        }
        throw prokerRes.error;
      }

      setTableMissing(false);
      if (prokerRes.data) {
        const d = prokerRes.data;
        setRecordId(d.id);
        setForm({
          judul_program: d.judul_program || defaults.judul_program,
          tanggal_dokumen: d.tanggal_dokumen || defaults.tanggal_dokumen,
          kota_penetapan: d.kota_penetapan || defaults.kota_penetapan,
          pengawas_nama: d.pengawas_nama || '',
          pengawas_nip: d.pengawas_nip || '',
          kata_pengantar: d.kata_pengantar || defaults.kata_pengantar,
          latar_belakang: d.latar_belakang || defaults.latar_belakang,
          dasar_hukum: d.dasar_hukum || defaults.dasar_hukum,
          tujuan: d.tujuan || defaults.tujuan,
          sasaran: d.sasaran || defaults.sasaran,
          tata_tertib_singkat: d.tata_tertib_singkat || defaults.tata_tertib_singkat,
          penutup: d.penutup || defaults.penutup,
          time_schedule:
            Array.isArray(d.time_schedule) && d.time_schedule.length > 0
              ? d.time_schedule
              : defaults.time_schedule,
          rab_items:
            Array.isArray(d.rab_items) && d.rab_items.length > 0
              ? d.rab_items
              : defaults.rab_items,
          lampiran_config: {
            ...DEFAULT_LAMPIRAN,
            ...(d.lampiran_config && typeof d.lampiran_config === 'object' ? d.lampiran_config : {}),
          },
        });
      } else {
        setRecordId(null);
        setForm(defaults);
      }
    } catch (err) {
      console.error('Gagal memuat Program Kerja:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Terjadi kesalahan saat mengambil data Program Kerja.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsLoadingDoc(false);
    }
  };

  useEffect(() => {
    if (!isInitialLoading) {
      fetchPeriodData();
    }
  }, [filterTahun, filterSemester, filterJenis, isInitialLoading]);

  const handleSave = async () => {
    if (!canEdit) return;
    setIsSaving(true);
    try {
      const payload = {
        tahun_ajaran: filterTahun,
        semester: filterSemester,
        jenis_ujian: filterJenis,
        judul_program: form.judul_program.trim(),
        tanggal_dokumen: form.tanggal_dokumen || getLocalDate(),
        kota_penetapan: form.kota_penetapan.trim() || 'Compreng',
        pengawas_nama: form.pengawas_nama.trim(),
        pengawas_nip: form.pengawas_nip.trim(),
        kata_pengantar: form.kata_pengantar,
        latar_belakang: form.latar_belakang,
        dasar_hukum: form.dasar_hukum,
        tujuan: form.tujuan,
        sasaran: form.sasaran,
        tata_tertib_singkat: form.tata_tertib_singkat,
        penutup: form.penutup,
        time_schedule: form.time_schedule,
        rab_items: form.rab_items,
        lampiran_config: form.lampiran_config,
        updated_at: new Date().toISOString(),
      };

      const { data, error } = await supabase
        .from('cbt_program_kerja')
        .upsert(payload, { onConflict: 'tahun_ajaran,semester,jenis_ujian' })
        .select('id')
        .maybeSingle();

      if (error) throw error;
      if (data?.id) setRecordId(data.id);
      setTableMissing(false);

      Swal.fire({
        icon: 'success',
        title: 'Program Kerja Tersimpan',
        text: `Dokumen Program Kerja ${filterJenis} Semester ${filterSemester} (${filterTahun}) berhasil disimpan.`,
        timer: 2000,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Gagal menyimpan Program Kerja:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text:
          err?.message ||
          'Pastikan script SQL Backend/setup_cbt_program_kerja.sql sudah dijalankan di Supabase.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetTemplate = async () => {
    const confirm = await Swal.fire({
      icon: 'question',
      title: 'Reset ke Template Bawaan?',
      text: 'Isi narasi, Time Schedule, dan daftar RAB di form akan dikembalikan ke template resmi bawaan (belum tersimpan sampai Anda klik Simpan).',
      showCancelButton: true,
      confirmButtonText: 'Ya, Reset',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#1E257F',
    });
    if (!confirm.isConfirmed) return;

    const defaults = buildDefaultProgramData({
      jenisUjian: filterJenis,
      semester: filterSemester,
      tahunAjaran: filterTahun,
      namaSekolah: dataLembaga?.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien',
      kota: dataLembaga?.kecamatan || 'Compreng',
    });
    setForm((prev) => ({
      ...defaults,
      pengawas_nama: prev.pengawas_nama,
      pengawas_nip: prev.pengawas_nip,
    }));
  };

  const handlePrint = () => {
    setActiveTab('pratinjau');
    setTimeout(() => {
      window.print();
    }, 180);
  };

  // Helpers Time Schedule
  const recalculateScheduleWaktu = (rows, anchorStart, anchorEnd) => {
    if (!anchorStart) return rows;
    return rows.map((row) => {
      if (!row.tanggal_mulai) return row;
      const autoWaktu = computeWaktuRelatif(
        row.tanggal_mulai,
        row.tanggal_selesai,
        anchorStart,
        anchorEnd || anchorStart
      );
      return autoWaktu ? { ...row, waktu: autoWaktu } : row;
    });
  };

  const handleHariHChange = (nextStart, nextEnd) => {
    const cleanEnd = nextEnd && nextStart && nextEnd < nextStart ? nextStart : nextEnd;
    setHariHMulai(nextStart);
    setHariHSelesai(cleanEnd);
    setForm((prev) => ({
      ...prev,
      time_schedule: recalculateScheduleWaktu(prev.time_schedule, nextStart, cleanEnd || nextStart),
    }));
  };

  const handleAutoFillDatesFromHariH = () => {
    if (!hariHMulai) {
      Swal.fire({
        icon: 'info',
        title: 'Pilih Tanggal Hari H Dulu',
        text: 'Silakan isi tanggal Hari H Mulai terlebih dahulu agar tanggal setiap tahap bisa dihitung otomatis.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    const anchorEnd = hariHSelesai || addDaysToIso(hariHMulai, 5);
    if (!hariHSelesai) setHariHSelesai(anchorEnd);

    setForm((prev) => ({
      ...prev,
      time_schedule: prev.time_schedule.map((row) => {
        const w = String(row.waktu || '').trim();
        const matchRange = w.match(/H([+-]\d+)\s*s\.d\.\s*H([+-]\d+)/i);
        const matchSingle = w.match(/^H([+-]\d+)$/i);
        let tStart = row.tanggal_mulai || '';
        let tEnd = row.tanggal_selesai || '';

        if (/^hari\s*h/i.test(w)) {
          tStart = hariHMulai;
          tEnd = anchorEnd;
        } else if (matchRange) {
          const d1 = Number(matchRange[1]);
          const d2 = Number(matchRange[2]);
          tStart = addDaysToIso(d1 < 0 ? hariHMulai : anchorEnd, d1);
          tEnd = addDaysToIso(d2 < 0 ? hariHMulai : anchorEnd, d2);
        } else if (matchSingle) {
          const d1 = Number(matchSingle[1]);
          tStart = addDaysToIso(d1 < 0 ? hariHMulai : anchorEnd, d1);
          tEnd = tStart;
        }
        const autoWaktu = tStart
          ? computeWaktuRelatif(tStart, tEnd, hariHMulai, anchorEnd)
          : row.waktu;
        return {
          ...row,
          tanggal_mulai: tStart,
          tanggal_selesai: tEnd,
          waktu: autoWaktu || row.waktu,
        };
      }),
    }));
  };

  const updateScheduleRow = (idx, field, val) => {
    setForm((prev) => ({
      ...prev,
      time_schedule: prev.time_schedule.map((row, i) => {
        if (i !== idx) return row;
        const nextRow = { ...row, [field]: val };
        if (field === 'tanggal_mulai' || field === 'tanggal_selesai') {
          if (field === 'tanggal_mulai' && nextRow.tanggal_selesai && nextRow.tanggal_selesai < val) {
            nextRow.tanggal_selesai = val;
          }
          const autoWaktu = computeWaktuRelatif(
            nextRow.tanggal_mulai,
            nextRow.tanggal_selesai,
            hariHMulai,
            hariHSelesai || hariHMulai
          );
          if (autoWaktu) nextRow.waktu = autoWaktu;
        }
        return nextRow;
      }),
    }));
  };
  const addScheduleRow = () => {
    setForm((prev) => ({
      ...prev,
      time_schedule: [
        ...prev.time_schedule,
        { tahap: 'Pelaksanaan', kegiatan: '', tanggal_mulai: '', tanggal_selesai: '', waktu: '', pj: 'Panitia' },
      ],
    }));
  };
  const removeScheduleRow = (idx) => {
    setForm((prev) => ({
      ...prev,
      time_schedule: prev.time_schedule.filter((_, i) => i !== idx),
    }));
  };
  const moveScheduleRow = (fromIdx, toIdx) => {
    if (fromIdx === toIdx || toIdx < 0) return;
    setForm((prev) => {
      if (toIdx >= prev.time_schedule.length) return prev;
      const next = [...prev.time_schedule];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, time_schedule: next };
    });
  };

  // Helpers RAB
  const updateRabRow = (idx, field, val) => {
    setForm((prev) => ({
      ...prev,
      rab_items: prev.rab_items.map((row, i) =>
        i === idx
          ? {
              ...row,
              [field]: field === 'volume' || field === 'harga' ? Number(val) || 0 : val,
            }
          : row
      ),
    }));
  };
  const addRabRow = () => {
    setForm((prev) => ({
      ...prev,
      rab_items: [...prev.rab_items, { uraian: '', volume: 1, satuan: 'Paket', harga: 0, keterangan: '' }],
    }));
  };
  const removeRabRow = (idx) => {
    setForm((prev) => ({
      ...prev,
      rab_items: prev.rab_items.filter((_, i) => i !== idx),
    }));
  };
  const moveRabRow = (fromIdx, toIdx) => {
    if (fromIdx === toIdx || toIdx < 0) return;
    setForm((prev) => {
      if (toIdx >= prev.rab_items.length) return prev;
      const next = [...prev.rab_items];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, rab_items: next };
    });
  };

  const totalRab = useMemo(
    () =>
      (form.rab_items || []).reduce(
        (sum, item) => sum + (Number(item.volume) || 0) * (Number(item.harga) || 0),
        0
      ),
    [form.rab_items]
  );

  const totalPeserta = useMemo(() => {
    return rekapPeserta.reduce(
      (acc, r) => ({
        laki: acc.laki + r.laki,
        perempuan: acc.perempuan + r.perempuan,
        total: acc.total + r.total,
      }),
      { laki: 0, perempuan: 0, total: 0 }
    );
  }, [rekapPeserta]);

  const ruangPengawasCols = useMemo(() => {
    const usedIds = new Set();
    jadwalUjian.forEach((j) => {
      const m = pengawasRuangMap[Number(j.id)];
      if (m) Object.keys(m).forEach((rid) => usedIds.add(Number(rid)));
    });
    const base =
      usedIds.size > 0
        ? dataRuang.filter((r) => usedIds.has(Number(r.id)))
        : dataRuang.filter((r) => {
            const nr = String(r.nama_ruang || '').trim().toLowerCase();
            return nr !== 'kantor' && nr !== 'teras' && nr !== 'teras kantor';
          });
    return [...base].sort((a, b) =>
      String(a.kode_ruang || a.nama_ruang || '').localeCompare(
        String(b.kode_ruang || b.nama_ruang || ''),
        'id',
        { numeric: true }
      )
    );
  }, [dataRuang, jadwalUjian, pengawasRuangMap]);

  const formatHariTanggalIndo = (dateStr) => {
    if (!dateStr) return '-';
    const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00`);
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  const namaSekolah = dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN';
  const alamatSekolah = dataLembaga?.alamat || 'Compreng, Kabupaten Subang, Jawa Barat';
  const logoSekolah =
    dataLembaga?.logo_url ||
    localStorage.getItem('school_logo_url') ||
    'https://www.e-ujian.com/smpithm/logo';
  const kepalaSekolah = dataLembaga?.kepala_sekolah || 'Kepala Sekolah';
  const nipKepsek = dataLembaga?.nip_kepsek || '';

  const ketuaNama = skPanitia?.ketua_nama || '........................................';
  const sekretarisNama = skPanitia?.sekretaris_nama || '........................................';
  const bendaharaNama = skPanitia?.bendahara_nama || '........................................';

  return (
    <div className="min-h-screen pb-12 print:pb-0">
      {/* CSS Cetak Proposal A4 + Nomor Halaman Otomatis */}
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 2cm 2cm 2.2cm 2.2cm;
            @bottom-center {
              content: "Halaman " counter(page) " dari " counter(pages);
              font-family: "Times New Roman", Times, Georgia, serif;
              font-size: 9.5pt;
              color: #475569;
            }
          }
          @page :first {
            @bottom-center {
              content: none;
            }
          }
          @page prokerLandscape {
            size: A4 landscape;
            margin: 1.5cm 1.5cm 2cm 1.5cm;
            @bottom-center {
              content: "Halaman " counter(page) " dari " counter(pages);
              font-family: "Times New Roman", Times, Georgia, serif;
              font-size: 9.5pt;
              color: #475569;
            }
          }
          .proker-landscape-page {
            page: prokerLandscape;
            page-break-before: always;
            break-before: page;
          }
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .proker-page-break {
            page-break-before: always;
            break-before: page;
          }
          .proker-avoid-break {
            page-break-inside: avoid;
            break-inside: avoid;
          }
        }
      `}</style>

      {/* Centered Saving Overlay */}
      {isSaving && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[2px] flex items-center justify-center print:hidden">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-100 px-6 py-5 flex items-center gap-3.5">
            <div className="w-6 h-6 border-[3px] border-[#1E257F]/20 border-t-[#1E257F] rounded-full animate-spin" />
            <div>
              <p className="text-sm font-bold text-slate-900">Menyimpan Program Kerja...</p>
              <p className="text-xs text-slate-500">Mohon tunggu sebentar</p>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Page Header */}
      <div className="sticky -top-4 md:-top-8 z-30 bg-white/95 backdrop-blur-md border-b border-gray-200 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 shadow-xs print:hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-[#1E257F] flex items-center justify-center shrink-0">
              <FileText size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl md:text-2xl font-extrabold text-[#1E257F] tracking-tight truncate">
                Program Kerja Panitia Ujian
              </h1>
              <p className="text-xs text-slate-500 truncate">
                Proposal resmi administrasi ujian (Pendahuluan, Kepanitiaan, Pelaksanaan, RAB, &amp; Lampiran)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchPeriodData}
              disabled={isLoadingDoc}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isLoadingDoc ? 'animate-spin' : ''} />
              Muat Ulang
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving || isLoadingDoc}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Save size={14} />
                Simpan Program Kerja
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#1E257F] text-white text-xs font-bold hover:bg-indigo-900 transition shadow-xs cursor-pointer"
            >
              <Printer size={14} />
              Cetak Proposal (A4)
            </button>
          </div>
        </div>
      </div>

      {/* Warning jika tabel belum dibuat */}
      {tableMissing && (
        <div className="mb-5 p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3 print:hidden">
          <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 leading-relaxed">
            <p className="font-bold">Tabel database `cbt_program_kerja` belum ditemukan.</p>
            <p className="mt-0.5">
              Anda tetap dapat menyusun dan mencetak proposal sekarang. Untuk menyimpan arsip ke database, jalankan script{' '}
              <code className="px-1.5 py-0.5 bg-amber-100 rounded font-mono">Backend/setup_cbt_program_kerja.sql</code> di Supabase SQL Editor.
            </p>
          </div>
        </div>
      )}

      {/* Filter Periode & Status */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 mb-5 shadow-2xs print:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Tahun Pelajaran
            </label>
            <select
              value={filterTahun}
              onChange={(e) => setFilterTahun(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-gray-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:bg-white focus:border-[#1E257F]"
            >
              {daftarTahun.map((tp) => (
                <option key={tp} value={tp}>
                  {tp}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Semester
            </label>
            <select
              value={filterSemester}
              onChange={(e) => setFilterSemester(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-gray-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:bg-white focus:border-[#1E257F]"
            >
              <option value="Ganjil">Ganjil</option>
              <option value="Genap">Genap</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Jenis Ujian
            </label>
            <select
              value={filterJenis}
              onChange={(e) => setFilterJenis(e.target.value)}
              className="w-full px-3 py-2.5 bg-slate-50 border border-gray-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:bg-white focus:border-[#1E257F]"
            >
              {jenisOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 bg-slate-50 border border-gray-200 rounded-xl px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              {recordId ? (
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
              ) : (
                <BookOpen size={16} className="text-indigo-600 shrink-0" />
              )}
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Status</p>
                <p className="text-xs font-bold text-slate-800 truncate">
                  {recordId ? 'Tersimpan di DB' : 'Template Otomatis'}
                </p>
              </div>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={handleResetTemplate}
                title="Reset ke template bawaan"
                className="p-1.5 rounded-lg text-slate-500 hover:text-[#1E257F] hover:bg-white border border-transparent hover:border-gray-200 transition cursor-pointer"
              >
                <RotateCcw size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Ringkasan Sumber Data Terhubung */}
        <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-50 text-[#1E257F] font-semibold">
            <ClipboardList size={12} />
            SK Panitia: {skPanitia?.nomor_sk || 'Belum dibuat'}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-semibold">
            <Users size={12} />
            Peserta Aktif: {totalPeserta.total} siswa ({rekapPeserta.length} rombel)
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 font-semibold">
            <Calendar size={12} />
            Jadwal {filterJenis}: {jadwalUjian.length} sesi
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-semibold">
            <DoorOpen size={12} />
            Ruang: {dataRuang.length} ruang
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-50 text-violet-700 font-semibold">
            <Wallet size={12} />
            Total RAB: {formatRupiah(totalRab)}
          </span>
        </div>
      </div>

      {/* Tab Switcher */}
      <div className="flex flex-wrap items-center gap-2 mb-5 print:hidden">
        {[
          { id: 'narasi', label: '1. Pengesahan & Narasi BAB I–IV', icon: Edit3 },
          { id: 'jadwal_rab', label: '2. Time Schedule & RAB', icon: Wallet },
          { id: 'pratinjau', label: '3. Lampiran & Pratinjau Cetak (A4)', icon: Eye },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                active
                  ? 'bg-[#1E257F] text-white shadow-xs'
                  : 'bg-white border border-gray-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon size={14} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Skeleton Shimmer saat loading */}
      {(isInitialLoading || isLoadingDoc) ? (
        <div className="space-y-4 print:hidden">
          <div className="h-32 rounded-2xl bg-slate-200/70 animate-pulse" />
          <div className="h-64 rounded-2xl bg-slate-200/70 animate-pulse" />
        </div>
      ) : (
        <>
          {/* TAB 1: PENGESAHAN & NARASI */}
          {activeTab === 'narasi' && (
            <div className="space-y-5 print:hidden">
              {/* Identitas Dokumen & Pengawas Pembina */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs">
                <h2 className="text-sm font-extrabold text-[#1E257F] mb-4">
                  Identitas Proposal &amp; Lembar Pengesahan
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-3">
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Judul Program Kerja (Halaman Sampul)
                    </label>
                    <input
                      type="text"
                      value={form.judul_program}
                      onChange={(e) => setForm({ ...form, judul_program: e.target.value })}
                      disabled={!canEdit}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs font-semibold text-slate-800 focus:border-[#1E257F] outline-none disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Kota Penetapan
                    </label>
                    <input
                      type="text"
                      value={form.kota_penetapan}
                      onChange={(e) => setForm({ ...form, kota_penetapan: e.target.value })}
                      disabled={!canEdit}
                      placeholder="Contoh: Compreng"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs font-semibold text-slate-800 focus:border-[#1E257F] outline-none disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Tanggal Pengesahan
                    </label>
                    <input
                      type="date"
                      value={form.tanggal_dokumen}
                      onChange={(e) => setForm({ ...form, tanggal_dokumen: e.target.value })}
                      disabled={!canEdit}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs font-semibold text-slate-800 focus:border-[#1E257F] outline-none disabled:bg-slate-50"
                    />
                  </div>
                  <div className="hidden md:block" />

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Nama Pengawas Pembina <span className="text-slate-400 font-normal">(Opsional)</span>
                    </label>
                    <input
                      type="text"
                      value={form.pengawas_nama}
                      onChange={(e) => setForm({ ...form, pengawas_nama: e.target.value })}
                      disabled={!canEdit}
                      placeholder="Kosongkan jika tidak dicantumkan di pengesahan"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs font-semibold text-slate-800 focus:border-[#1E257F] outline-none disabled:bg-slate-50"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      NIP Pengawas Pembina <span className="text-slate-400 font-normal">(Opsional)</span>
                    </label>
                    <input
                      type="text"
                      value={form.pengawas_nip}
                      onChange={(e) => setForm({ ...form, pengawas_nip: e.target.value })}
                      disabled={!canEdit}
                      placeholder="Contoh: 19720512 199802 1 001"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs font-semibold text-slate-800 focus:border-[#1E257F] outline-none disabled:bg-slate-50"
                    />
                  </div>
                </div>
              </div>

              {/* Narasi Bagian Depan & BAB I - IV */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs space-y-4">
                <h2 className="text-sm font-extrabold text-[#1E257F]">
                  Narasi Dokumen (Sudah Terisi Template Resmi — Bebas Diedit)
                </h2>

                {[
                  { key: 'kata_pengantar', label: 'Kata Pengantar', rows: 5 },
                  { key: 'latar_belakang', label: 'BAB I — 1.1 Latar Belakang', rows: 5 },
                  { key: 'dasar_hukum', label: 'BAB I — 1.2 Dasar Hukum', rows: 5 },
                  { key: 'tujuan', label: 'BAB I — 1.3 Tujuan', rows: 4 },
                  { key: 'sasaran', label: 'BAB I — 1.4 Sasaran', rows: 3 },
                  { key: 'tata_tertib_singkat', label: 'BAB III — 3.4 Ringkasan Tata Tertib Pelaksanaan', rows: 4 },
                  { key: 'penutup', label: 'BAB IV — Penutup', rows: 4 },
                ].map((field) => (
                  <div key={field.key}>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      {field.label}
                    </label>
                    <textarea
                      rows={field.rows}
                      value={form[field.key]}
                      onChange={(e) => setForm({ ...form, [field.key]: e.target.value })}
                      disabled={!canEdit}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-xs leading-relaxed text-slate-800 focus:border-[#1E257F] outline-none disabled:bg-slate-50"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: TIME SCHEDULE & RAB */}
          {activeTab === 'jadwal_rab' && (
            <div className="space-y-5 print:hidden">
              {/* Time Schedule */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="text-sm font-extrabold text-[#1E257F]">
                      BAB III — 3.1 Jadwal Kegiatan (Time Schedule)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Isi Patokan Hari H &amp; kolom Tanggal agar label H-, Hari H, dan H+ terhitung otomatis
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={addScheduleRow}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-50 text-[#1E257F] text-xs font-bold hover:bg-indigo-100 transition cursor-pointer"
                    >
                      <Plus size={14} /> Tambah Tahap
                    </button>
                  )}
                </div>

                {/* Patokan Hari H Ujian */}
                <div className="mb-4 p-3 rounded-xl bg-indigo-50/60 border border-indigo-100 flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[#1E257F] mb-1">
                      Patokan Hari H (Mulai Ujian)
                    </label>
                    <input
                      type="date"
                      value={hariHMulai}
                      disabled={!canEdit}
                      onChange={(e) => handleHariHChange(e.target.value, hariHSelesai)}
                      className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-semibold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-[#1E257F] mb-1">
                      Hari H Selesai (Opsional)
                    </label>
                    <input
                      type="date"
                      value={hariHSelesai}
                      min={hariHMulai || undefined}
                      disabled={!canEdit}
                      onChange={(e) => handleHariHChange(hariHMulai, e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white text-xs font-semibold text-slate-800"
                    />
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleAutoFillDatesFromHariH}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1E257F] text-white text-xs font-bold hover:bg-indigo-900 transition cursor-pointer"
                    >
                      <Calendar size={13} /> Hitung Tanggal Otomatis dari Hari H
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto border border-gray-200 rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-[#1E257F] text-white">
                      <tr>
                        <th className="py-2.5 px-3 text-left w-16">No</th>
                        <th className="py-2.5 px-3 text-left w-28">Tahap</th>
                        <th className="py-2.5 px-3 text-left">Uraian Kegiatan</th>
                        <th className="py-2.5 px-3 text-left w-56">Tanggal (Mulai – Selesai)</th>
                        <th className="py-2.5 px-3 text-left w-36">Waktu (Otomatis)</th>
                        <th className="py-2.5 px-3 text-left w-40">Penanggung Jawab</th>
                        {canEdit && <th className="py-2.5 px-3 text-center w-24">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {form.time_schedule.map((row, idx) => (
                        <tr
                          key={idx}
                          draggable={canEdit}
                          onDragStart={() => setDragScheduleIdx(idx)}
                          onDragOver={(e) => {
                            if (!canEdit) return;
                            e.preventDefault();
                            if (dragOverScheduleIdx !== idx) setDragOverScheduleIdx(idx);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (dragScheduleIdx !== null && dragScheduleIdx !== idx) {
                              moveScheduleRow(dragScheduleIdx, idx);
                            }
                            setDragScheduleIdx(null);
                            setDragOverScheduleIdx(null);
                          }}
                          onDragEnd={() => {
                            setDragScheduleIdx(null);
                            setDragOverScheduleIdx(null);
                          }}
                          className={`transition ${
                            dragOverScheduleIdx === idx && dragScheduleIdx !== idx
                              ? 'bg-indigo-50 ring-2 ring-inset ring-[#1E257F]/40'
                              : dragScheduleIdx === idx
                              ? 'opacity-50 bg-slate-50'
                              : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="py-2 px-3 font-bold text-slate-500">
                            <div className="flex items-center gap-1.5">
                              {canEdit && (
                                <span
                                  className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-[#1E257F]"
                                  title="Seret untuk pindah urutan"
                                >
                                  <GripVertical size={14} />
                                </span>
                              )}
                              <span>{idx + 1}</span>
                            </div>
                          </td>
                          <td className="py-2 px-2">
                            <select
                              value={row.tahap}
                              disabled={!canEdit}
                              onChange={(e) => updateScheduleRow(idx, 'tahap', e.target.value)}
                              className="w-full px-2 py-1.5 rounded-lg border border-gray-200 bg-white text-xs font-semibold"
                            >
                              <option value="Persiapan">Persiapan</option>
                              <option value="Pelaksanaan">Pelaksanaan</option>
                              <option value="Pelaporan">Pelaporan</option>
                            </select>
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              value={row.kegiatan}
                              disabled={!canEdit}
                              onChange={(e) => updateScheduleRow(idx, 'kegiatan', e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs"
                              placeholder="Uraian kegiatan..."
                            />
                          </td>
                          <td className="py-2 px-2">
                            <div className="flex items-center gap-1">
                              <input
                                type="date"
                                value={row.tanggal_mulai || ''}
                                disabled={!canEdit}
                                onChange={(e) => updateScheduleRow(idx, 'tanggal_mulai', e.target.value)}
                                className="w-full px-1.5 py-1.5 rounded-lg border border-gray-200 text-[11px]"
                                title="Tanggal mulai"
                              />
                              <span className="text-slate-400 text-[10px]">–</span>
                              <input
                                type="date"
                                value={row.tanggal_selesai || ''}
                                min={row.tanggal_mulai || undefined}
                                disabled={!canEdit}
                                onChange={(e) => updateScheduleRow(idx, 'tanggal_selesai', e.target.value)}
                                className="w-full px-1.5 py-1.5 rounded-lg border border-gray-200 text-[11px]"
                                title="Tanggal selesai (opsional)"
                              />
                            </div>
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              value={row.waktu}
                              disabled={!canEdit}
                              onChange={(e) => updateScheduleRow(idx, 'waktu', e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs font-semibold text-[#1E257F]"
                              placeholder="Otomatis H- / Hari H / H+"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              value={row.pj}
                              disabled={!canEdit}
                              onChange={(e) => updateScheduleRow(idx, 'pj', e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs"
                              placeholder="Penanggung jawab..."
                            />
                          </td>
                          {canEdit && (
                            <td className="py-2 px-2 text-center">
                              <div className="inline-flex items-center gap-0.5">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => moveScheduleRow(idx, idx - 1)}
                                  className="p-1 rounded-lg text-slate-500 hover:bg-indigo-50 hover:text-[#1E257F] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                  title="Pindah ke atas"
                                >
                                  <ChevronUp size={14} />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === form.time_schedule.length - 1}
                                  onClick={() => moveScheduleRow(idx, idx + 1)}
                                  className="p-1 rounded-lg text-slate-500 hover:bg-indigo-50 hover:text-[#1E257F] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                  title="Pindah ke bawah"
                                >
                                  <ChevronDown size={14} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeScheduleRow(idx)}
                                  className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                                  title="Hapus baris"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* RAB */}
              <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div>
                    <h2 className="text-sm font-extrabold text-[#1E257F]">
                      BAB III — 3.3 Rencana Anggaran Biaya (RAB)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Nominal honor panitia otomatis ditarik dari Data Jabatan dan tetap dapat disesuaikan
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={addRabRow}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold hover:bg-emerald-100 transition cursor-pointer"
                    >
                      <Plus size={14} /> Tambah Pos Anggaran
                    </button>
                  )}
                </div>

                <div className="overflow-x-auto border border-gray-200 rounded-xl">
                  <table className="w-full text-xs">
                    <thead className="bg-[#1E257F] text-white">
                      <tr>
                        <th className="py-2.5 px-3 text-left w-16">No</th>
                        <th className="py-2.5 px-3 text-left">Uraian Pengeluaran</th>
                        <th className="py-2.5 px-3 text-center w-20">Vol</th>
                        <th className="py-2.5 px-3 text-left w-24">Satuan</th>
                        <th className="py-2.5 px-3 text-right w-32">Harga Satuan (Rp)</th>
                        <th className="py-2.5 px-3 text-right w-32">Jumlah</th>
                        <th className="py-2.5 px-3 text-left w-44">Keterangan</th>
                        {canEdit && <th className="py-2.5 px-3 text-center w-24">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {form.rab_items.map((row, idx) => {
                        const subtotal = (Number(row.volume) || 0) * (Number(row.harga) || 0);
                        return (
                          <tr
                            key={idx}
                            draggable={canEdit}
                            onDragStart={() => setDragRabIdx(idx)}
                            onDragOver={(e) => {
                              if (!canEdit) return;
                              e.preventDefault();
                              if (dragOverRabIdx !== idx) setDragOverRabIdx(idx);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (dragRabIdx !== null && dragRabIdx !== idx) {
                                moveRabRow(dragRabIdx, idx);
                              }
                              setDragRabIdx(null);
                              setDragOverRabIdx(null);
                            }}
                            onDragEnd={() => {
                              setDragRabIdx(null);
                              setDragOverRabIdx(null);
                            }}
                            className={`transition ${
                              dragOverRabIdx === idx && dragRabIdx !== idx
                                ? 'bg-indigo-50 ring-2 ring-inset ring-[#1E257F]/40'
                                : dragRabIdx === idx
                                ? 'opacity-50 bg-slate-50'
                                : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="py-2 px-3 font-bold text-slate-500">
                              <div className="flex items-center gap-1.5">
                                {canEdit && (
                                  <span
                                    className="cursor-grab active:cursor-grabbing text-slate-400 hover:text-[#1E257F]"
                                    title="Seret untuk pindah urutan"
                                  >
                                    <GripVertical size={14} />
                                  </span>
                                )}
                                <span>{idx + 1}</span>
                              </div>
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="text"
                                value={row.uraian}
                                disabled={!canEdit}
                                onChange={(e) => updateRabRow(idx, 'uraian', e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs"
                                placeholder="Uraian pos anggaran..."
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min={0}
                                value={row.volume}
                                disabled={!canEdit}
                                onChange={(e) => updateRabRow(idx, 'volume', e.target.value)}
                                className="w-full px-2 py-1.5 rounded-lg border border-gray-200 text-xs text-center"
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="text"
                                value={row.satuan}
                                disabled={!canEdit}
                                onChange={(e) => updateRabRow(idx, 'satuan', e.target.value)}
                                className="w-full px-2 py-1.5 rounded-lg border border-gray-200 text-xs"
                                placeholder="Orang/Paket"
                              />
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="number"
                                min={0}
                                value={row.harga}
                                disabled={!canEdit}
                                onChange={(e) => updateRabRow(idx, 'harga', e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs text-right"
                              />
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-slate-800 whitespace-nowrap">
                              {formatRupiah(subtotal)}
                            </td>
                            <td className="py-2 px-2">
                              <input
                                type="text"
                                value={row.keterangan || ''}
                                disabled={!canEdit}
                                onChange={(e) => updateRabRow(idx, 'keterangan', e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs"
                                placeholder="Keterangan (opsional)..."
                              />
                            </td>
                            {canEdit && (
                              <td className="py-2 px-2 text-center">
                                <div className="inline-flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => moveRabRow(idx, idx - 1)}
                                    className="p-1 rounded-lg text-slate-500 hover:bg-indigo-50 hover:text-[#1E257F] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                    title="Pindah ke atas"
                                  >
                                    <ChevronUp size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === form.rab_items.length - 1}
                                    onClick={() => moveRabRow(idx, idx + 1)}
                                    className="p-1 rounded-lg text-slate-500 hover:bg-indigo-50 hover:text-[#1E257F] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                    title="Pindah ke bawah"
                                  >
                                    <ChevronDown size={14} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => removeRabRow(idx)}
                                    className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                                    title="Hapus baris"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-50 border-t-2 border-gray-200">
                      <tr>
                        <td colSpan={5} className="py-3 px-3 text-right font-extrabold text-slate-800">
                          TOTAL RENCANA ANGGARAN BIAYA
                        </td>
                        <td className="py-3 px-3 text-right font-extrabold text-[#1E257F] whitespace-nowrap">
                          {formatRupiah(totalRab)}
                        </td>
                        <td />
                        {canEdit && <td />}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: CHECKLIST LAMPIRAN + PRATINJAU A4 (AREA CETAK) */}
          <div className={activeTab === 'pratinjau' ? 'block' : 'hidden print:block'}>
            {/* Checklist Lampiran */}
            <div className="bg-white rounded-2xl border border-gray-200 p-4 mb-5 shadow-2xs print:hidden">
              <div className="flex items-center gap-2 mb-3">
                <Paperclip size={15} className="text-[#1E257F]" />
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-[#1E257F]">
                  Pilih Lampiran yang Disertakan Saat Cetak
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {[
                  { key: 'skPanitia', label: 'Lampiran 1: Salinan SK Panitia' },
                  { key: 'rekapPeserta', label: 'Lampiran 2: Rekap Peserta per Kelas' },
                  { key: 'jadwalUjian', label: 'Lampiran 3: Jadwal Pelaksanaan Ujian' },
                  { key: 'daftarRuang', label: 'Lampiran 4: Daftar Ruang Ujian' },
                  { key: 'sopUjian', label: 'Lampiran 5: SOP & Tata Tertib Ujian' },
                ].map((item) => (
                  <label
                    key={item.key}
                    className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition ${
                      form.lampiran_config[item.key]
                        ? 'bg-indigo-50/70 border-[#1E257F]/40 text-[#1E257F]'
                        : 'bg-slate-50 border-gray-200 text-slate-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(form.lampiran_config[item.key])}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          lampiran_config: {
                            ...prev.lampiran_config,
                            [item.key]: e.target.checked,
                          },
                        }))
                      }
                      className="rounded accent-[#1E257F]"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* DOKUMEN PROPOSAL A4 */}
            <div
              className="bg-white border border-gray-200 shadow-sm rounded-2xl p-8 md:p-12 max-w-[210mm] mx-auto text-slate-900 print:border-0 print:shadow-none print:rounded-none print:p-0 print:max-w-none"
              style={{ fontFamily: '"Times New Roman", Times, Georgia, serif', lineHeight: 1.55 }}
            >
              {/* HALAMAN 1: COVER / SAMPUL */}
              <div className="min-h-[245mm] flex flex-col justify-between items-center text-center py-8 border-2 border-double border-slate-800 px-8">
                <div className="space-y-2 mt-4">
                  <p className="text-lg font-bold uppercase tracking-wide">
                    {form.judul_program || `PROGRAM KERJA PANITIA PELAKSANAAN ${getJenisLabel(filterJenis).toUpperCase()}`}
                  </p>
                  <p className="text-base font-bold uppercase">
                    SEMESTER {filterSemester.toUpperCase()}
                  </p>
                  <p className="text-base font-bold uppercase">
                    TAHUN PELAJARAN {filterTahun}
                  </p>
                </div>

                <div className="my-10 flex flex-col items-center">
                  <img
                    src={logoSekolah}
                    alt="Logo Sekolah"
                    className="w-36 h-36 object-contain mb-4"
                  />
                  <p className="text-sm italic text-slate-600">
                    Disusun sebagai Pedoman Operasional Penyelenggaraan Asesmen Sekolah
                  </p>
                </div>

                <div className="space-y-1.5 mb-4">
                  <p className="text-sm font-bold uppercase">Disusun Oleh:</p>
                  <p className="text-sm font-bold uppercase">
                    PANITIA PELAKSANA {filterJenis}
                  </p>
                  <div className="h-4" />
                  <p className="text-lg font-bold uppercase tracking-wide">{namaSekolah}</p>
                  <p className="text-xs text-slate-700 max-w-md mx-auto">{alamatSekolah}</p>
                  <p className="text-sm font-bold pt-2">{filterTahun}</p>
                </div>
              </div>

              {/* HALAMAN 2: LEMBAR PENGESAHAN */}
              <div className="proker-page-break pt-6">
                <h2 className="text-center text-base font-bold uppercase tracking-wide mb-6 underline">
                  LEMBAR PENGESAHAN
                </h2>
                <p className="text-sm text-justify mb-8">
                  Program Kerja Panitia Pelaksanaan <strong>{getJenisLabel(filterJenis)}</strong>{' '}
                  Semester <strong>{filterSemester}</strong> Tahun Pelajaran{' '}
                  <strong>{filterTahun}</strong> di <strong>{namaSekolah}</strong> ini telah
                  diperiksa dan disahkan untuk dipergunakan sebagaimana mestinya.
                </p>

                <div className="text-right text-sm mb-8">
                  <p>
                    {form.kota_penetapan || 'Compreng'}, {formatTanggalIndo(form.tanggal_dokumen)}
                  </p>
                </div>

                {/* Baris 1: Ketua Panitia & Sekretaris */}
                <div className="grid grid-cols-2 gap-8 text-sm text-center mb-12">
                  <div>
                    <p>Ketua Panitia,</p>
                    <div className="h-20" />
                    <p className="font-bold underline">{ketuaNama}</p>
                  </div>
                  <div>
                    <p>Sekretaris,</p>
                    <div className="h-20" />
                    <p className="font-bold underline">{sekretarisNama}</p>
                  </div>
                </div>

                {/* Baris 2: Kepala Sekolah & Opsional Pengawas Pembina */}
                {form.pengawas_nama.trim() ? (
                  <div className="grid grid-cols-2 gap-8 text-sm text-center mt-6">
                    <div>
                      <p>Mengetahui,</p>
                      <p>Pengawas Pembina</p>
                      <div className="h-20" />
                      <p className="font-bold underline">{form.pengawas_nama}</p>
                      {form.pengawas_nip.trim() && (
                        <p className="text-xs">NIP. {form.pengawas_nip}</p>
                      )}
                    </div>
                    <div>
                      <p>Menyetujui,</p>
                      <p>Kepala {namaSekolah}</p>
                      <div className="h-20" />
                      <p className="font-bold underline">{kepalaSekolah}</p>
                      {nipKepsek && <p className="text-xs">NIP. {nipKepsek}</p>}
                    </div>
                  </div>
                ) : (
                  <div className="text-sm text-center mt-6">
                    <p>Menyetujui,</p>
                    <p>Kepala {namaSekolah}</p>
                    <div className="h-20" />
                    <p className="font-bold underline">{kepalaSekolah}</p>
                    {nipKepsek && <p className="text-xs">NIP. {nipKepsek}</p>}
                  </div>
                )}
              </div>

              {/* HALAMAN 3: KATA PENGANTAR & DAFTAR ISI */}
              <div className="proker-page-break pt-4">
                <h2 className="text-center text-base font-bold uppercase mb-5">KATA PENGANTAR</h2>
                <div className="space-y-3 text-sm text-justify">
                  {renderMultiline(form.kata_pengantar).map((p, i) => (
                    <p key={i} className="indent-8">
                      {p}
                    </p>
                  ))}
                </div>
                <div className="mt-8 text-sm text-right">
                  <p>
                    {form.kota_penetapan || 'Compreng'}, {formatTanggalIndo(form.tanggal_dokumen)}
                  </p>
                  <p className="font-bold mt-1">Panitia Pelaksana {filterJenis}</p>
                </div>

                <div className="proker-page-break pt-6">
                  <h2 className="text-center text-base font-bold uppercase mb-5">DAFTAR ISI</h2>
                  <div className="text-sm space-y-1.5">
                    {[
                      'HALAMAN SAMPUL',
                      'LEMBAR PENGESAHAN',
                      'KATA PENGANTAR',
                      'DAFTAR ISI',
                      'BAB I PENDAHULUAN',
                      '    1.1 Latar Belakang',
                      '    1.2 Dasar Hukum',
                      '    1.3 Tujuan',
                      '    1.4 Sasaran',
                      'BAB II KEPANITIAAN DAN PESERTA UJIAN',
                      '    2.1 Susunan Panitia Pelaksana',
                      '    2.2 Uraian Tugas Pokok Panitia',
                      '    2.3 Rekapitulasi Peserta Ujian',
                      'BAB III PELAKSANAAN DAN RENCANA ANGGARAN',
                      '    3.1 Jadwal Kegiatan (Time Schedule)',
                      '    3.2 Ringkasan Jadwal Ujian',
                      '    3.3 Rencana Anggaran Biaya (RAB)',
                      '    3.4 Ringkasan Tata Tertib Pelaksanaan',
                      'BAB IV PENUTUP',
                      ...(form.lampiran_config.skPanitia ? ['LAMPIRAN 1 : Salinan SK Panitia Ujian'] : []),
                      ...(form.lampiran_config.rekapPeserta ? ['LAMPIRAN 2 : Rekapitulasi Peserta Ujian per Kelas'] : []),
                      ...(form.lampiran_config.jadwalUjian ? ['LAMPIRAN 3 : Jadwal Pelaksanaan Ujian'] : []),
                      ...(form.lampiran_config.daftarRuang ? ['LAMPIRAN 4 : Daftar Ruang Pelaksanaan Ujian'] : []),
                      ...(form.lampiran_config.sopUjian ? ['LAMPIRAN 5 : SOP & Tata Tertib Pelaksanaan Ujian'] : []),
                    ].map((entry, idx) => (
                      <div
                        key={idx}
                        className={`flex items-baseline justify-between border-b border-dotted border-slate-300 pb-0.5 ${
                          entry.startsWith('    ') ? 'pl-6 font-normal' : 'font-bold'
                        }`}
                      >
                        <span>{entry.trim()}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* BAB I: PENDAHULUAN */}
              <div className="proker-page-break pt-4 space-y-5 text-sm">
                <div className="text-center font-bold uppercase">
                  <p className="text-base">BAB I</p>
                  <p className="text-base">PENDAHULUAN</p>
                </div>

                <div>
                  <h3 className="font-bold mb-1.5">1.1 Latar Belakang</h3>
                  <div className="space-y-2 text-justify">
                    {renderMultiline(form.latar_belakang).map((p, i) => (
                      <p key={i} className="indent-8">{p}</p>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="font-bold mb-1.5">1.2 Dasar Hukum</h3>
                  <div className="space-y-1 text-justify">
                    {renderMultiline(form.dasar_hukum).map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="font-bold mb-1.5">1.3 Tujuan</h3>
                  <div className="space-y-1 text-justify">
                    {renderMultiline(form.tujuan).map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="font-bold mb-1.5">1.4 Sasaran</h3>
                  <div className="space-y-2 text-justify">
                    {renderMultiline(form.sasaran).map((p, i) => (
                      <p key={i} className="indent-8">{p}</p>
                    ))}
                  </div>
                </div>
              </div>

              {/* BAB II: KEPANITIAAN & PESERTA */}
              <div className="proker-page-break pt-4 space-y-5 text-sm">
                <div className="text-center font-bold uppercase">
                  <p className="text-base">BAB II</p>
                  <p className="text-base">KEPANITIAAN DAN PESERTA UJIAN</p>
                </div>

                <div>
                  <h3 className="font-bold mb-2">2.1 Susunan Panitia Pelaksana</h3>
                  <p className="text-justify mb-2">
                    Berdasarkan Surat Keputusan Kepala {namaSekolah} Nomor{' '}
                    <strong>{skPanitia?.nomor_sk || '....................'}</strong> tanggal{' '}
                    <strong>{formatTanggalIndo(skPanitia?.tanggal_sk)}</strong>, susunan panitia inti
                    pelaksanaan {filterJenis} adalah sebagai berikut:
                  </p>
                  <table className="w-full border-collapse border border-slate-800 text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-800 py-1.5 px-2 w-10">No</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left">Jabatan</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left">Nama Pegawai</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="border border-slate-800 py-1.5 px-2 text-center">1</td>
                        <td className="border border-slate-800 py-1.5 px-2 font-bold">Penanggung Jawab</td>
                        <td className="border border-slate-800 py-1.5 px-2">{kepalaSekolah}</td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 py-1.5 px-2 text-center">2</td>
                        <td className="border border-slate-800 py-1.5 px-2 font-bold">Ketua Panitia</td>
                        <td className="border border-slate-800 py-1.5 px-2">{ketuaNama}</td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 py-1.5 px-2 text-center">3</td>
                        <td className="border border-slate-800 py-1.5 px-2 font-bold">Sekretaris</td>
                        <td className="border border-slate-800 py-1.5 px-2">{sekretarisNama}</td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 py-1.5 px-2 text-center">4</td>
                        <td className="border border-slate-800 py-1.5 px-2 font-bold">Bendahara</td>
                        <td className="border border-slate-800 py-1.5 px-2">{bendaharaNama}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="font-bold mb-1.5">2.2 Uraian Tugas Pokok Panitia</h3>
                  <ul className="list-disc pl-5 space-y-1 text-justify">
                    <li><strong>Penanggung Jawab (Kepala Sekolah):</strong> Memberikan arahan kebijakan, mengesahkan SK &amp; Program Kerja, serta melakukan supervisi pelaksanaan ujian.</li>
                    <li><strong>Ketua Panitia:</strong> Mengoordinasikan seluruh tahapan persiapan, pelaksanaan CBT, pengawasan ruang, hingga pelaporan hasil ujian.</li>
                    <li><strong>Sekretaris:</strong> Menyusun administrasi ujian, jadwal, daftar hadir, berita acara, kartu peserta, serta pengarsipan dokumen.</li>
                    <li><strong>Bendahara:</strong> Menyusun RAB, mengelola anggaran operasional kegiatan, mencatat bukti pengeluaran, serta menyusun laporan keuangan panitia.</li>
                  </ul>
                </div>

                <div className="proker-avoid-break">
                  <h3 className="font-bold mb-2">2.3 Rekapitulasi Peserta Ujian</h3>
                  <table className="w-full border-collapse border border-slate-800 text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-800 py-1.5 px-2 w-10">No</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left">Kelas / Rombel</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-center w-20">Laki-laki</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-center w-20">Perempuan</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-center w-20">Jumlah</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rekapPeserta.map((r, idx) => (
                        <tr key={r.id}>
                          <td className="border border-slate-800 py-1 px-2 text-center">{idx + 1}</td>
                          <td className="border border-slate-800 py-1 px-2">{r.nama_kelas}</td>
                          <td className="border border-slate-800 py-1 px-2 text-center">{r.laki}</td>
                          <td className="border border-slate-800 py-1 px-2 text-center">{r.perempuan}</td>
                          <td className="border border-slate-800 py-1 px-2 text-center font-bold">{r.total}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-100 font-bold">
                        <td colSpan={2} className="border border-slate-800 py-1.5 px-2 text-right">
                          JUMLAH TOTAL PESERTA
                        </td>
                        <td className="border border-slate-800 py-1.5 px-2 text-center">{totalPeserta.laki}</td>
                        <td className="border border-slate-800 py-1.5 px-2 text-center">{totalPeserta.perempuan}</td>
                        <td className="border border-slate-800 py-1.5 px-2 text-center">{totalPeserta.total}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* BAB III: PELAKSANAAN & ANGGARAN */}
              <div className="proker-page-break pt-4 space-y-5 text-sm">
                <div className="text-center font-bold uppercase">
                  <p className="text-base">BAB III</p>
                  <p className="text-base">PELAKSANAAN DAN RENCANA ANGGARAN</p>
                </div>

                <div>
                  <h3 className="font-bold mb-2">3.1 Jadwal Kegiatan (Time Schedule)</h3>
                  <table className="w-full border-collapse border border-slate-800 text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-800 py-1.5 px-2 w-10">No</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-24">Tahap</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left">Uraian Kegiatan</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-32">Tanggal</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-24">Waktu</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-32">Penanggung Jawab</th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.time_schedule.map((row, i) => (
                        <tr key={i}>
                          <td className="border border-slate-800 py-1 px-2 text-center">{i + 1}</td>
                          <td className="border border-slate-800 py-1 px-2 font-bold">{row.tahap}</td>
                          <td className="border border-slate-800 py-1 px-2">{row.kegiatan}</td>
                          <td className="border border-slate-800 py-1 px-2">{formatRentangTanggal(row.tanggal_mulai, row.tanggal_selesai)}</td>
                          <td className="border border-slate-800 py-1 px-2">{row.waktu}</td>
                          <td className="border border-slate-800 py-1 px-2">{row.pj}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="font-bold mb-1.5">3.2 Ringkasan Jadwal Pelaksanaan Ujian</h3>
                  <p className="text-justify">
                    Pelaksanaan {getJenisLabel(filterJenis)} Semester {filterSemester} Tahun Pelajaran{' '}
                    {filterTahun} dijadwalkan sebanyak <strong>{jadwalUjian.length} sesi mata pelajaran</strong>{' '}
                    dengan menggunakan <strong>{dataRuang.length} ruang ujian</strong>. Rincian jadwal
                    lengkap per hari, mata pelajaran, kelas, dan ruang tercantum pada bagian Lampiran.
                  </p>
                </div>

                <div className="proker-avoid-break">
                  <h3 className="font-bold mb-2">3.3 Rencana Anggaran Biaya (RAB)</h3>
                  <table className="w-full border-collapse border border-slate-800 text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-800 py-1.5 px-2 w-10">No</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left">Uraian</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-center w-12">Vol</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-16">Satuan</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-right w-24">Harga Satuan</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-right w-24">Jumlah</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left w-28">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.rab_items.map((row, i) => (
                        <tr key={i}>
                          <td className="border border-slate-800 py-1 px-2 text-center">{i + 1}</td>
                          <td className="border border-slate-800 py-1 px-2">{row.uraian}</td>
                          <td className="border border-slate-800 py-1 px-2 text-center">{row.volume}</td>
                          <td className="border border-slate-800 py-1 px-2">{row.satuan}</td>
                          <td className="border border-slate-800 py-1 px-2 text-right">{formatRupiah(row.harga)}</td>
                          <td className="border border-slate-800 py-1 px-2 text-right font-bold">
                            {formatRupiah((Number(row.volume) || 0) * (Number(row.harga) || 0))}
                          </td>
                          <td className="border border-slate-800 py-1 px-2">{row.keterangan || '-'}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-100 font-bold">
                        <td colSpan={5} className="border border-slate-800 py-1.5 px-2 text-right">
                          TOTAL ANGGARAN
                        </td>
                        <td className="border border-slate-800 py-1.5 px-2 text-right">
                          {formatRupiah(totalRab)}
                        </td>
                        <td className="border border-slate-800 py-1.5 px-2" />
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div>
                  <h3 className="font-bold mb-1.5">3.4 Ringkasan Tata Tertib Pelaksanaan</h3>
                  <div className="space-y-1 text-justify">
                    {renderMultiline(form.tata_tertib_singkat).map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                  </div>
                </div>
              </div>

              {/* BAB IV: PENUTUP */}
              <div className="proker-page-break pt-4 space-y-4 text-sm">
                <div className="text-center font-bold uppercase">
                  <p className="text-base">BAB IV</p>
                  <p className="text-base">PENUTUP</p>
                </div>
                <div className="space-y-3 text-justify">
                  {renderMultiline(form.penutup).map((p, i) => (
                    <p key={i} className="indent-8">{p}</p>
                  ))}
                </div>
              </div>

              {/* LAMPIRAN 1: SALINAN SK PANITIA */}
              {form.lampiran_config.skPanitia && (
                <div className="proker-page-break pt-4 text-sm space-y-4">
                  <p className="text-xs font-bold uppercase tracking-wider">LAMPIRAN 1</p>
                  <h3 className="text-center text-base font-bold uppercase underline">
                    SALINAN RINGKASAN SK PANITIA PELAKSANA {filterJenis}
                  </h3>
                  <table className="w-full border-collapse border border-slate-800 text-xs">
                    <tbody>
                      <tr>
                        <td className="border border-slate-800 py-1.5 px-3 font-bold w-48 bg-slate-50">Nomor SK Pengangkatan</td>
                        <td className="border border-slate-800 py-1.5 px-3">{skPanitia?.nomor_sk || 'Belum diterbitkan'}</td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 py-1.5 px-3 font-bold bg-slate-50">Tanggal Penetapan</td>
                        <td className="border border-slate-800 py-1.5 px-3">{formatTanggalIndo(skPanitia?.tanggal_sk)}</td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 py-1.5 px-3 font-bold bg-slate-50">Periode Ujian</td>
                        <td className="border border-slate-800 py-1.5 px-3">{getJenisLabel(filterJenis)} — Semester {filterSemester} ({filterTahun})</td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 py-1.5 px-3 font-bold bg-slate-50">Ketua Panitia</td>
                        <td className="border border-slate-800 py-1.5 px-3">{ketuaNama}</td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 py-1.5 px-3 font-bold bg-slate-50">Sekretaris</td>
                        <td className="border border-slate-800 py-1.5 px-3">{sekretarisNama}</td>
                      </tr>
                      <tr>
                        <td className="border border-slate-800 py-1.5 px-3 font-bold bg-slate-50">Bendahara</td>
                        <td className="border border-slate-800 py-1.5 px-3">{bendaharaNama}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {/* LAMPIRAN 2: REKAP PESERTA */}
              {form.lampiran_config.rekapPeserta && (
                <div className="proker-page-break pt-4 text-sm space-y-4">
                  <p className="text-xs font-bold uppercase tracking-wider">LAMPIRAN 2</p>
                  <h3 className="text-center text-base font-bold uppercase underline">
                    REKAPITULASI PESERTA UJIAN PER KELAS
                  </h3>
                  <table className="w-full border-collapse border border-slate-800 text-xs">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-800 py-1.5 px-2 w-10">No</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-left">Nama Kelas</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-center w-24">Tingkat</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-center w-20">L</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-center w-20">P</th>
                        <th className="border border-slate-800 py-1.5 px-2 text-center w-20">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rekapPeserta.map((r, idx) => (
                        <tr key={r.id}>
                          <td className="border border-slate-800 py-1 px-2 text-center">{idx + 1}</td>
                          <td className="border border-slate-800 py-1 px-2">{r.nama_kelas}</td>
                          <td className="border border-slate-800 py-1 px-2 text-center">Kelas {r.tingkat}</td>
                          <td className="border border-slate-800 py-1 px-2 text-center">{r.laki}</td>
                          <td className="border border-slate-800 py-1 px-2 text-center">{r.perempuan}</td>
                          <td className="border border-slate-800 py-1 px-2 text-center font-bold">{r.total}</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-100 font-bold">
                        <td colSpan={3} className="border border-slate-800 py-1.5 px-2 text-right">TOTAL</td>
                        <td className="border border-slate-800 py-1.5 px-2 text-center">{totalPeserta.laki}</td>
                        <td className="border border-slate-800 py-1.5 px-2 text-center">{totalPeserta.perempuan}</td>
                        <td className="border border-slate-800 py-1.5 px-2 text-center">{totalPeserta.total}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {/* LAMPIRAN 3: JADWAL UJIAN & PENGAWAS RUANG (LANDSCAPE) */}
              {form.lampiran_config.jadwalUjian && (
                <div className="proker-landscape-page pt-4 text-sm space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider">LAMPIRAN 3</p>
                    <span className="text-[10px] font-sans px-2 py-0.5 rounded bg-indigo-50 text-[#1E257F] font-bold print:hidden">
                      Format Cetak: A4 Landscape
                    </span>
                  </div>
                  <h3 className="text-center text-base font-bold uppercase underline">
                    JADWAL PELAKSANAAN {filterJenis} &amp; PENGAWAS RUANG
                  </h3>
                  {jadwalUjian.length === 0 ? (
                    <p className="text-xs italic text-slate-500 text-center py-6">
                      Belum ada jadwal ujian tercatat di halaman Jadwal Ujian.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse border border-slate-800 text-[11px]">
                        <thead>
                          <tr className="bg-slate-100">
                            <th rowSpan={2} className="border border-slate-800 py-1.5 px-1.5 w-8 text-center">No</th>
                            <th rowSpan={2} className="border border-slate-800 py-1.5 px-2 text-left">Hari, Tanggal</th>
                            <th rowSpan={2} className="border border-slate-800 py-1.5 px-2 text-center">Waktu (WIB)</th>
                            <th rowSpan={2} className="border border-slate-800 py-1.5 px-1.5 text-center">Durasi</th>
                            <th rowSpan={2} className="border border-slate-800 py-1.5 px-1.5 text-center">Jenis</th>
                            <th rowSpan={2} className="border border-slate-800 py-1.5 px-2 text-left">Mata Pelajaran</th>
                            <th colSpan={Math.max(ruangPengawasCols.length, 1)} className="border border-slate-800 py-1 px-2 text-center">
                              Pengawas Ruang
                            </th>
                          </tr>
                          <tr className="bg-slate-100">
                            {ruangPengawasCols.length > 0 ? (
                              ruangPengawasCols.map((r) => (
                                <th key={r.id} className="border border-slate-800 py-1 px-1.5 text-center text-[10px]">
                                  {r.kode_ruang ? `${r.nama_ruang} (${r.kode_ruang})` : r.nama_ruang}
                                </th>
                              ))
                            ) : (
                              <th className="border border-slate-800 py-1 px-1.5 text-center text-[10px]">Pengawas</th>
                            )}
                          </tr>
                        </thead>
                        <tbody>
                          {jadwalUjian.map((j, idx) => (
                            <tr key={j.id}>
                              <td className="border border-slate-800 py-1 px-1.5 text-center">{idx + 1}</td>
                              <td className="border border-slate-800 py-1 px-2 whitespace-nowrap">{formatHariTanggalIndo(j.tanggal_ujian)}</td>
                              <td className="border border-slate-800 py-1 px-2 text-center whitespace-nowrap">
                                {(j.jam_mulai || '').slice(0, 5)}–{(j.jam_selesai || '').slice(0, 5)}
                              </td>
                              <td className="border border-slate-800 py-1 px-1.5 text-center">{j.durasi_menit || '-'}m</td>
                              <td className="border border-slate-800 py-1 px-1.5 text-center font-bold">{j.jenis_ujian || filterJenis}</td>
                              <td className="border border-slate-800 py-1 px-2 font-semibold">{j.data_mapel?.nama_mapel || j.nama_ujian || '-'}</td>
                              {ruangPengawasCols.length > 0 ? (
                                ruangPengawasCols.map((r) => (
                                  <td key={r.id} className="border border-slate-800 py-1 px-1.5 text-center text-[10px]">
                                    {pengawasRuangMap[Number(j.id)]?.[Number(r.id)] || '-'}
                                  </td>
                                ))
                              ) : (
                                <td className="border border-slate-800 py-1 px-1.5 text-center text-[10px]">
                                  {j.pengawas?.nama || '-'}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* LAMPIRAN 4: DAFTAR RUANG */}
              {form.lampiran_config.daftarRuang && (
                <div className="proker-page-break pt-4 text-sm space-y-4">
                  <p className="text-xs font-bold uppercase tracking-wider">LAMPIRAN 4</p>
                  <h3 className="text-center text-base font-bold uppercase underline">
                    DAFTAR RUANG PELAKSANAAN UJIAN
                  </h3>
                  {dataRuang.length === 0 ? (
                    <p className="text-xs italic text-slate-500 text-center py-6">
                      Belum ada data ruang ujian terdaftar.
                    </p>
                  ) : (
                    <table className="w-full border-collapse border border-slate-800 text-xs">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="border border-slate-800 py-1.5 px-2 w-10">No</th>
                          <th className="border border-slate-800 py-1.5 px-2 text-left w-32">Kode Ruang</th>
                          <th className="border border-slate-800 py-1.5 px-2 text-left">Nama Ruang</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dataRuang.map((r, idx) => (
                          <tr key={r.id}>
                            <td className="border border-slate-800 py-1 px-2 text-center">{idx + 1}</td>
                            <td className="border border-slate-800 py-1 px-2 font-bold">{r.kode_ruang || '-'}</td>
                            <td className="border border-slate-800 py-1 px-2">{r.nama_ruang || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}

              {/* LAMPIRAN 5: SOP & TATA TERTIB PELAKSANAAN UJIAN */}
              {form.lampiran_config.sopUjian && (
                <div className="proker-page-break pt-4 text-xs space-y-4">
                  <p className="text-xs font-bold uppercase tracking-wider">LAMPIRAN 5</p>
                  <h3 className="text-center text-sm font-bold uppercase underline">
                    STANDAR OPERASIONAL PROSEDUR (SOP) &amp; TATA TERTIB PELAKSANAAN {filterJenis}
                  </h3>
                  <p className="text-center text-xs font-bold uppercase -mt-2">
                    SEMESTER {filterSemester.toUpperCase()} TAHUN PELAJARAN {filterTahun}
                  </p>

                  <div className="space-y-3 text-justify leading-relaxed">
                    <div>
                      <h4 className="font-bold uppercase mb-1">
                        BAGIAN I: TATA TERTIB PENGAWAS RUANG {filterJenis}
                      </h4>
                      <p className="font-bold mb-1">A. Di Ruang Sekretariat / Panitia {filterJenis}</p>
                      <ol className="list-decimal pl-5 space-y-1">
                        <li>30 menit sebelum {filterJenis} dimulai, Pengawas Ruang telah hadir di ruang sekretariat panitia.</li>
                        <li>Pengawas Ruang menerima penjelasan dan pengarahan teknis pelaksanaan {filterJenis} dari Ketua Panitia.</li>
                        <li>Pengawas Ruang mengisi dan menandatangani pakta integritas pelaksanaan {filterJenis} di hadapan Ketua Panitia.</li>
                        <li>Pengawas Ruang menerima amplop/berkas berisi daftar hadir peserta, berita acara pelaksanaan, serta informasi akses CBT.</li>
                      </ol>

                      <p className="font-bold mt-2.5 mb-1">B. Di Ruang {filterJenis}</p>
                      <p className="italic mb-1">
                        Pengawas masuk ke dalam ruang {filterJenis} 15 (lima belas) menit sebelum waktu pelaksanaan untuk melaksanakan tugas secara berurutan:
                      </p>
                      <ol className="list-decimal pl-5 space-y-1">
                        <li>Memeriksa kesiapan fisik ruang ujian, kebersihan, pencahayaan, serta kestabilan koneksi internet/jaringan.</li>
                        <li>Memimpin apel peserta dan memeriksa kerapian serta kelengkapan seragam peserta {filterJenis}.</li>
                        <li>Meminta peserta memasuki ruang dengan menunjukkan Kartu Peserta, meletakkan tas di bagian depan ruang, serta menempati tempat duduk sesuai nomor.</li>
                        <li>Memastikan setiap peserta hanya membawa 1 Smartphone, Kartu Peserta, dan 1 Ballpoint di tempat duduk masing-masing.</li>
                        <li>Memastikan aplikasi CBT / link soal {filterJenis} telah siap diakses pada perangkat peserta.</li>
                        <li>Membacakan tata tertib {filterJenis} secara jelas di depan seluruh peserta.</li>
                        <li>Memandu peserta melengkapi identitas akun pada aplikasi CBT sesuai kartu peserta serta menandatangani daftar hadir.</li>
                        <li>Memimpin doa bersama, mengingatkan peserta bekerja mandiri dan jujur, lalu mempersilakan peserta mulai mengerjakan soal.</li>
                        <li>Selama {filterJenis} berlangsung, pengawas wajib menjaga ketertiban ruang, memantau integritas peserta melalui aplikasi pengawas CBT, melarang pihak tidak berwenang masuk, serta dilarang merokok, mengobrol, tidur, bermain ponsel pribadi, atau memberi bantuan jawaban kepada peserta.</li>
                        <li>10 menit sebelum waktu selesai, pengawas memberi peringatan sisa waktu kepada peserta.</li>
                        <li>Setelah waktu selesai, pengawas meminta peserta menekan tombol Kirim/Selesai, memverifikasi kelengkapan data jawaban di sistem, mempersilakan peserta keluar tertib, lalu menyerahkan berkas daftar hadir &amp; berita acara ke ruang sekretariat.</li>
                      </ol>
                    </div>

                    <div className="pt-2">
                      <h4 className="font-bold uppercase mb-1">
                        BAGIAN II: TATA TERTIB PESERTA {filterJenis}
                      </h4>
                      <ol className="list-decimal pl-5 space-y-1">
                        <li>15 menit sebelum {filterJenis} dimulai, peserta berbaris di depan ruangan untuk melaksanakan apel.</li>
                        <li>Peserta yang terlambat hanya diperkenankan mengikuti ujian setelah mendapat izin Ketua Panitia tanpa perpanjangan waktu.</li>
                        <li>Peserta hanya diperkenankan membawa 1 Smartphone, Kartu Peserta, dan 1 Ballpoint; dilarang membawa kalkulator, tas, buku, atau catatan ke meja ujian.</li>
                        <li>Jika terjadi kendala perangkat/aplikasi CBT, peserta wajib melapor secara tenang kepada Pengawas Ruang atau Panitia.</li>
                        <li>Peserta wajib mengisi daftar hadir serta mulai membuka soal setelah dipersilakan Pengawas Ruang.</li>
                        <li>Selama ujian berlangsung, peserta hanya boleh meninggalkan ruangan atas izin dan pengawasan Pengawas Ruang.</li>
                        <li>Peserta yang meninggalkan ruangan setelah membaca soal dan tidak kembali hingga waktu habis dinyatakan selesai dengan nilai 0.</li>
                        <li>Peserta wajib berhenti mengerjakan tepat setelah tanda waktu berakhir dan tidak meninggalkan ruangan sebelum diizinkan pengawas.</li>
                        <li>Selama ujian berlangsung, peserta dilarang keras menanyakan jawaban, bekerja sama, memberi/menerima bantuan, membuka tab/aplikasi lain, mencari contekan di internet, atau menukar perangkat dengan peserta lain.</li>
                      </ol>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
