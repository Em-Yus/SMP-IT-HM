import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {
  ArrowLeft,
  ChevronUp,
  ChevronDown,
  CheckCircle2,
  FileText,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react-native';
import { supabase } from '../../../services/supabaseClient';
import {
  getDefaultSemester,
  getDefaultTahunPelajaran,
  getDaftarTahunPelajaran,
} from '../../utils/nilaiHelper';
import { getLocalDate } from '../../utils/dateUtils';

const DEFAULT_JENIS = ['PSTS', 'PSAS', 'PSAT', 'PSAJ'];

const JENIS_LABEL_MAP: Record<string, string> = {
  PSTS: 'PSTS (Penilaian Sumatif Tengah Semester)',
  PSAS: 'PSAS (Penilaian Sumatif Akhir Semester)',
  PSAT: 'PSAT (Penilaian Sumatif Akhir Tahun)',
  PSAJ: 'PSAJ (Penilaian Sumatif Akhir Jenjang)',
};

interface ScheduleRow {
  tahap: string;
  kegiatan: string;
  tanggal_mulai?: string;
  tanggal_selesai?: string;
  waktu: string;
  pj: string;
}

interface RabRow {
  uraian: string;
  volume: number;
  satuan: string;
  harga: number;
  keterangan?: string;
}

interface LampiranConfig {
  skPanitia: boolean;
  rekapPeserta: boolean;
  jadwalUjian: boolean;
  daftarRuang: boolean;
  sopUjian: boolean;
}

interface ProgramForm {
  judul_program: string;
  tanggal_dokumen: string;
  kota_penetapan: string;
  pengawas_nama: string;
  pengawas_nip: string;
  kata_pengantar: string;
  latar_belakang: string;
  dasar_hukum: string;
  tujuan: string;
  sasaran: string;
  tata_tertib_singkat: string;
  penutup: string;
  time_schedule: ScheduleRow[];
  rab_items: RabRow[];
  lampiran_config: LampiranConfig;
}

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTanggalIndo(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatRupiah(num: number): string {
  const n = Number(num) || 0;
  return `Rp ${n.toLocaleString('id-ID')}`;
}

function toUtcMs(dateStr?: string): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function computeWaktuRelatif(
  tglMulai?: string,
  tglSelesai?: string,
  hariHMulai?: string,
  hariHSelesai?: string
): string {
  const startMs = toUtcMs(tglMulai);
  const anchorStartMs = toUtcMs(hariHMulai);
  if (startMs === null || anchorStartMs === null) return '';
  const endMs = toUtcMs(tglSelesai) ?? startMs;
  const anchorEndMs = toUtcMs(hariHSelesai) ?? anchorStartMs;

  const labelSingle = (ms: number) => {
    if (ms < anchorStartMs) return `H${Math.round((ms - anchorStartMs) / 86400000)}`;
    if (ms <= anchorEndMs) return 'Hari H';
    return `H+${Math.round((ms - anchorEndMs) / 86400000)}`;
  };

  if (endMs <= startMs) return labelSingle(startMs);
  const lStart = labelSingle(startMs);
  const lEnd = labelSingle(endMs);
  if (lStart === 'Hari H' && lEnd === 'Hari H') {
    const durasi = Math.round((endMs - startMs) / 86400000) + 1;
    return `Hari H (${durasi} Hari)`;
  }
  return `${lStart} s.d. ${lEnd}`;
}

function formatRentangTanggal(tglMulai?: string, tglSelesai?: string): string {
  if (!tglMulai) return '-';
  const fmt = (s: string) => {
    const d = new Date(`${s}T00:00:00`);
    if (Number.isNaN(d.getTime())) return s;
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  };
  if (!tglSelesai || tglSelesai === tglMulai) return fmt(tglMulai);
  return `${fmt(tglMulai)} – ${fmt(tglSelesai)}`;
}

function buildDefaults(
  jenisUjian: string,
  semester: string,
  tahunAjaran: string,
  namaSekolah: string,
  kota: string
): ProgramForm {
  const sekolah = namaSekolah || 'SMP IT Hidayatul Mubtadi-ien';
  const jenisLabel = JENIS_LABEL_MAP[jenisUjian] || jenisUjian;
  const semText = `Semester ${semester}`;

  return {
    judul_program: `PROGRAM KERJA PANITIA PELAKSANAAN ${jenisLabel.toUpperCase()}`,
    tanggal_dokumen: getLocalDate(),
    kota_penetapan: kota || 'Compreng',
    pengawas_nama: '',
    pengawas_nip: '',
    kata_pengantar: `Puji syukur kehadirat Allah SWT yang telah melimpahkan rahmat dan hidayah-Nya sehingga penyusunan Program Kerja Panitia Pelaksanaan ${jenisLabel} ${semText} Tahun Pelajaran ${tahunAjaran} di ${sekolah} dapat diselesaikan dengan baik.\n\nProgram kerja ini disusun sebagai pedoman operasional bagi seluruh panitia, guru mata pelajaran, dan pengawas ruang agar pelaksanaan asesmen berjalan tertib, objektif, dan akuntabel.`,
    latar_belakang: `Evaluasi hasil belajar peserta didik merupakan bagian integral dari proses pendidikan untuk mengukur ketercapaian tujuan pembelajaran.\n\nDalam rangka menjamin mutu penyelenggaraan ${jenisLabel} ${semText} Tahun Pelajaran ${tahunAjaran} di ${sekolah}, diperlukan perencanaan sistematis mulai dari tahap persiapan, pelaksanaan CBT, pengolahan nilai, hingga pelaporan hasil asesmen.`,
    dasar_hukum: `1. Undang-Undang Nomor 20 Tahun 2003 tentang Sistem Pendidikan Nasional.\n2. PP Nomor 57 Tahun 2021 jo. PP Nomor 4 Tahun 2022 tentang Standar Nasional Pendidikan.\n3. Permendikbudristek Nomor 21 Tahun 2022 tentang Standar Penilaian Pendidikan.\n4. Kalender Pendidikan ${sekolah} Tahun Pelajaran ${tahunAjaran}.\n5. SK Kepala ${sekolah} tentang Pembentukan Panitia ${jenisUjian} ${semText} Tahun Pelajaran ${tahunAjaran}.`,
    tujuan: `1. Memberikan pedoman kerja yang terarah dan terukur bagi panitia pelaksana ${jenisUjian}.\n2. Mengukur capaian kompetensi peserta didik selama ${semText} Tahun Pelajaran ${tahunAjaran} secara objektif.\n3. Menyediakan data hasil belajar untuk perbaikan pembelajaran, remedial, dan penyusunan rapor.\n4. Menjamin ketertiban administrasi dan pelaporan asesmen kepada Kepala Sekolah dan Pengawas Pembina.`,
    sasaran: `Seluruh peserta didik aktif ${sekolah} kelas VII, VIII, dan IX pada Tahun Pelajaran ${tahunAjaran}, serta seluruh guru dan tenaga kependidikan yang bertugas sebagai pembuat soal, proktor CBT, dan pengawas ruang.`,
    tata_tertib_singkat: `1. Peserta hadir di ruang ujian paling lambat 15 menit sebelum ujian dimulai.\n2. Peserta login ke sistem CBT dengan akun masing-masing dan dilarang bekerja sama atau menyontek.\n3. Pengawas ruang memantau jalannya ujian dan mengisi berita acara.\n4. Peserta berhalangan hadir dengan alasan sah wajib mengikuti ujian susulan sesuai jadwal panitia.`,
    penutup: `Demikian Program Kerja Panitia Pelaksanaan ${jenisLabel} ${semText} Tahun Pelajaran ${tahunAjaran} ${sekolah} ini disusun sebagai acuan pelaksanaan tugas.\n\nAtas dukungan dan kerja sama Kepala Sekolah, Pengawas Pembina, serta Dewan Guru, kami ucapkan terima kasih.`,
    time_schedule: [
      { tahap: 'Persiapan', kegiatan: 'Rapat pembentukan panitia & penerbitan SK', waktu: 'H-21 s.d. H-18', pj: 'Kepsek & Ketua' },
      { tahap: 'Persiapan', kegiatan: 'Penyusunan Program Kerja, SOP, & Jadwal Ujian', waktu: 'H-17 s.d. H-14', pj: 'Ketua & Sekretaris' },
      { tahap: 'Persiapan', kegiatan: 'Input bank soal CBT & verifikasi kisi-kisi', waktu: 'H-14 s.d. H-5', pj: 'Guru Mapel' },
      { tahap: 'Persiapan', kegiatan: 'Penyiapan ruang, kartu peserta, & uji coba CBT', waktu: 'H-4 s.d. H-1', pj: 'Panitia & Proktor' },
      { tahap: 'Pelaksanaan', kegiatan: `Pelaksanaan ${jenisUjian} Utama Berbasis CBT`, waktu: 'Hari H (6 Hari)', pj: 'Panitia & Pengawas' },
      { tahap: 'Pelaksanaan', kegiatan: 'Pelaksanaan Ujian Susulan & Remedial', waktu: 'H+1 s.d. H+3', pj: 'Panitia & Guru' },
      { tahap: 'Pelaporan', kegiatan: 'Pengolahan nilai, leger, & laporan hasil ujian', waktu: 'H+4 s.d. H+7', pj: 'Sekretaris & Bendahara' },
    ],
    rab_items: [
      { uraian: 'Honorarium Ketua Panitia', volume: 1, satuan: 'Orang', harga: 0 },
      { uraian: 'Honorarium Sekretaris Panitia', volume: 1, satuan: 'Orang', harga: 0 },
      { uraian: 'Honorarium Bendahara Panitia', volume: 1, satuan: 'Orang', harga: 0 },
      { uraian: 'Penggandaan Administrasi & Kartu Peserta', volume: 1, satuan: 'Paket', harga: 0 },
      { uraian: 'ATK & Perlengkapan Ruang Ujian', volume: 1, satuan: 'Paket', harga: 0 },
      { uraian: 'Konsumsi Panitia & Pengawas', volume: 6, satuan: 'Hari', harga: 0 },
    ],
    lampiran_config: {
      skPanitia: true,
      rekapPeserta: true,
      jadwalUjian: true,
      daftarRuang: true,
      sopUjian: true,
    },
  };
}

export default function ProgramKerjaUjianScreen() {
  const insets = useSafeAreaInsets();
  const defaultTahun = useMemo(() => getDefaultTahunPelajaran(), []);
  const defaultSemester = useMemo(() => getDefaultSemester(), []);
  const daftarTahun = useMemo(() => getDaftarTahunPelajaran(), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [filterJenis, setFilterJenis] = useState('PSAS');
  const [activeTab, setActiveTab] = useState<'narasi' | 'jadwal_rab' | 'lampiran'>('narasi');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [canEdit, setCanEdit] = useState(false);
  const [recordId, setRecordId] = useState<number | null>(null);
  const [hariHMulai, setHariHMulai] = useState('');
  const [hariHSelesai, setHariHSelesai] = useState('');

  const [dataLembaga, setDataLembaga] = useState<any>(null);
  const [skPanitia, setSkPanitia] = useState<any>(null);
  const [rekapPeserta, setRekapPeserta] = useState<any[]>([]);
  const [jadwalUjian, setJadwalUjian] = useState<any[]>([]);
  const [pengawasRuangMap, setPengawasRuangMap] = useState<Record<number, Record<number, string>>>({});
  const [dataRuang, setDataRuang] = useState<any[]>([]);
  const [honorMap, setHonorMap] = useState<Record<string, number>>({});

  const [form, setForm] = useState<ProgramForm>(() =>
    buildDefaults('PSAS', defaultSemester, defaultTahun, 'SMP IT Hidayatul Mubtadi-ien', 'Compreng')
  );

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      try {
        const userStr = await AsyncStorage.getItem('user_guru');
        const userObj = userStr ? JSON.parse(userStr) : null;
        if (userObj?.id) {
          const { data: jg } = await supabase
            .from('jabatan_guru')
            .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3')
            .eq('guru_id', userObj.id)
            .maybeSingle();
          const roles = [
            jg?.jabatan_utama,
            jg?.jabatan_lain_1,
            jg?.jabatan_lain_2,
            jg?.jabatan_lain_3,
          ]
            .filter(Boolean)
            .map((r) => String(r).toLowerCase());
          const editor =
            userObj?.role === 'admin' ||
            roles.some(
              (r) =>
                r.includes('kepala sekolah') ||
                r.includes('kepsek') ||
                r.includes('operator') ||
                r.includes('admin') ||
                r.includes('waka') ||
                r.includes('kurikulum') ||
                r.includes('panitia') ||
                r.includes('sekretaris') ||
                r.includes('bendahara')
            );
          setCanEdit(editor);
        }

        const [lembagaRes, kelasRes, siswaRes, ruangRes, jabRes] = await Promise.all([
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
        ]);

        if (lembagaRes.data) setDataLembaga(lembagaRes.data);
        setDataRuang(ruangRes.data || []);

        const activeSiswa = siswaRes.data || [];
        const normKelas = (v: any) => String(v || '').trim().toLowerCase();
        const rekap = (kelasRes.data || []).map((k: any) => {
          const targetKey = normKelas(k.nama_kelas);
          const inK = activeSiswa.filter((s: any) => normKelas(s.kelas) === targetKey);
          const laki = inK.filter((s: any) => {
            const jk = String(s.jenis_kelamin || '').trim().toLowerCase();
            return jk === 'l' || jk.includes('laki');
          }).length;
          return {
            id: k.id,
            nama_kelas: k.nama_kelas,
            tingkat: k.tingkat,
            laki,
            perempuan: inK.length - laki,
            total: inK.length,
          };
        });
        setRekapPeserta(rekap);

        const hMap: Record<string, number> = {};
        (jabRes.data || []).forEach((j: any) => {
          const k = String(j.nama_jabatan || '').toLowerCase();
          if (k) hMap[k] = Number(j.honor) || 0;
        });
        setHonorMap(hMap);
      } catch (err) {
        console.error('Gagal memuat master Program Kerja mobile:', err);
      } finally {
        setLoading(false);
      }
    };
    init();
  }, []);

  const fetchPeriodData = async () => {
    setLoading(true);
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
          .select('jadwal_id, ruang_id, pengawas_guru_id, data_guru(id, nama, tanggal_keluar)'),
      ]);

      setSkPanitia(skRes.data || null);
      const allJadwal = jadwalRes.data || [];
      const matchedJenis = allJadwal.filter(
        (j: any) =>
          String(j.jenis_ujian || '').trim().toLowerCase() ===
          String(filterJenis || '').trim().toLowerCase()
      );
      const loadedJadwal = matchedJenis.length > 0 ? matchedJenis : allJadwal;
      setJadwalUjian(loadedJadwal);

      const pMap: Record<number, Record<number, string>> = {};
      (baRes.data || []).forEach((item: any) => {
        if (!item.jadwal_id || !item.ruang_id || item.data_guru?.tanggal_keluar) return;
        const jKey = Number(item.jadwal_id);
        if (!pMap[jKey]) pMap[jKey] = {};
        if (item.data_guru?.nama) pMap[jKey][Number(item.ruang_id)] = item.data_guru.nama;
      });
      setPengawasRuangMap(pMap);

      const jadwalDates = loadedJadwal
        .map((j: any) => String(j.tanggal_ujian || '').slice(0, 10))
        .filter((d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort();
      const savedSch = Array.isArray(prokerRes.data?.time_schedule)
        ? prokerRes.data.time_schedule
        : [];
      const savedHariH = savedSch.find(
        (r: any) =>
          String(r.waktu || '').toLowerCase().startsWith('hari h') &&
          /^\d{4}-\d{2}-\d{2}$/.test(String(r.tanggal_mulai || ''))
      );
      setHariHMulai(savedHariH?.tanggal_mulai || jadwalDates[0] || '');
      setHariHSelesai(
        savedHariH?.tanggal_selesai ||
          savedHariH?.tanggal_mulai ||
          jadwalDates[jadwalDates.length - 1] ||
          jadwalDates[0] ||
          ''
      );

      const defaults = buildDefaults(
        filterJenis,
        filterSemester,
        filterTahun,
        dataLembaga?.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien',
        dataLembaga?.kecamatan || 'Compreng'
      );

      const findHonor = (kw: string) => {
        const entry = Object.entries(honorMap).find(([k]) => k.includes(kw));
        return entry ? entry[1] : 0;
      };
      defaults.rab_items = defaults.rab_items.map((item) => {
        const u = item.uraian.toLowerCase();
        if (u.includes('ketua panitia')) return { ...item, harga: findHonor('ketua panitia') };
        if (u.includes('sekretaris panitia')) return { ...item, harga: findHonor('sekretaris panitia') };
        if (u.includes('bendahara panitia')) return { ...item, harga: findHonor('bendahara panitia') };
        return item;
      });

      if (!prokerRes.error && prokerRes.data) {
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
            ...defaults.lampiran_config,
            ...(d.lampiran_config || {}),
          },
        });
      } else {
        setRecordId(null);
        setForm(defaults);
      }
    } catch (err) {
      console.error('Gagal muat periode Program Kerja:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPeriodData();
  }, [filterTahun, filterSemester, filterJenis]);

  const totalRab = useMemo(
    () =>
      form.rab_items.reduce(
        (sum, r) => sum + (Number(r.volume) || 0) * (Number(r.harga) || 0),
        0
      ),
    [form.rab_items]
  );

  const totalPeserta = useMemo(
    () =>
      rekapPeserta.reduce(
        (acc, r) => ({
          laki: acc.laki + r.laki,
          perempuan: acc.perempuan + r.perempuan,
          total: acc.total + r.total,
        }),
        { laki: 0, perempuan: 0, total: 0 }
      ),
    [rekapPeserta]
  );

  const moveScheduleRow = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0) return;
    setForm((prev) => {
      if (toIdx >= prev.time_schedule.length) return prev;
      const next = [...prev.time_schedule];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, time_schedule: next };
    });
  };

  const moveRabRow = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0) return;
    setForm((prev) => {
      if (toIdx >= prev.rab_items.length) return prev;
      const next = [...prev.rab_items];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return { ...prev, rab_items: next };
    });
  };

  const handleSave = async () => {
    if (!canEdit) return;
    setSaving(true);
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
      Alert.alert('Berhasil', 'Program Kerja Panitia Ujian berhasil disimpan.');
    } catch (err: any) {
      Alert.alert(
        'Gagal Menyimpan',
        err?.message || 'Pastikan script Backend/setup_cbt_program_kerja.sql sudah dijalankan.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handlePrintPdf = async () => {
    setPrinting(true);
    try {
      const namaSekolah = dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN';
      const alamat = dataLembaga?.alamat || 'Compreng, Kabupaten Subang, Jawa Barat';
      const kepsek = dataLembaga?.kepala_sekolah || 'Kepala Sekolah';
      const nipKepsek = dataLembaga?.nip_kepsek || '';
      const ketua = skPanitia?.ketua_nama || '................................';
      const sek = skPanitia?.sekretaris_nama || '................................';
      const bend = skPanitia?.bendahara_nama || '................................';
      const jenisLabel = JENIS_LABEL_MAP[filterJenis] || filterJenis;

      const toParagraphs = (text: string, indent = false) =>
        String(text || '')
          .split('\n')
          .filter((l) => l.trim())
          .map((l) => `<p class="${indent ? 'indent' : ''}">${escapeHtml(l)}</p>`)
          .join('');

      const pesertaRows = rekapPeserta
        .map(
          (r, i) =>
            `<tr><td class="c">${i + 1}</td><td>${escapeHtml(r.nama_kelas)}</td><td class="c">${r.laki}</td><td class="c">${r.perempuan}</td><td class="c b">${r.total}</td></tr>`
        )
        .join('');

      const scheduleRows = form.time_schedule
        .map(
          (r, i) =>
            `<tr><td class="c">${i + 1}</td><td class="b">${escapeHtml(r.tahap)}</td><td>${escapeHtml(r.kegiatan)}</td><td>${escapeHtml(formatRentangTanggal(r.tanggal_mulai, r.tanggal_selesai))}</td><td>${escapeHtml(r.waktu)}</td><td>${escapeHtml(r.pj)}</td></tr>`
        )
        .join('');

      const rabRows = form.rab_items
        .map(
          (r, i) =>
            `<tr><td class="c">${i + 1}</td><td>${escapeHtml(r.uraian)}</td><td class="c">${r.volume}</td><td>${escapeHtml(r.satuan)}</td><td class="r">${formatRupiah(r.harga)}</td><td class="r b">${formatRupiah((Number(r.volume) || 0) * (Number(r.harga) || 0))}</td><td>${escapeHtml(r.keterangan || '-')}</td></tr>`
        )
        .join('');

      const usedRuangIds = new Set<number>();
      jadwalUjian.forEach((j: any) => {
        const m = pengawasRuangMap[Number(j.id)];
        if (m) Object.keys(m).forEach((rid) => usedRuangIds.add(Number(rid)));
      });
      const ruangCols = (
        usedRuangIds.size > 0
          ? dataRuang.filter((r: any) => usedRuangIds.has(Number(r.id)))
          : dataRuang.filter((r: any) => {
              const nr = String(r.nama_ruang || '').trim().toLowerCase();
              return nr !== 'kantor' && nr !== 'teras' && nr !== 'teras kantor';
            })
      ).sort((a: any, b: any) =>
        String(a.kode_ruang || a.nama_ruang || '').localeCompare(
          String(b.kode_ruang || b.nama_ruang || ''),
          'id',
          { numeric: true }
        )
      );
      const ruangSubHeaders =
        ruangCols.length > 0
          ? ruangCols
              .map(
                (r: any) =>
                  `<th>${escapeHtml(r.kode_ruang ? `${r.nama_ruang} (${r.kode_ruang})` : r.nama_ruang)}</th>`
              )
              .join('')
          : '<th>Pengawas</th>';

      const jadwalRows = jadwalUjian
        .map((j: any, i: number) => {
          const rCells =
            ruangCols.length > 0
              ? ruangCols
                  .map(
                    (r: any) =>
                      `<td class="c">${escapeHtml(pengawasRuangMap[Number(j.id)]?.[Number(r.id)] || '-')}</td>`
                  )
                  .join('')
              : `<td class="c">${escapeHtml(j.pengawas?.nama || '-')}</td>`;
          return `<tr><td class="c">${i + 1}</td><td>${escapeHtml(formatTanggalIndo(j.tanggal_ujian))}</td><td class="c">${escapeHtml((j.jam_mulai || '').slice(0, 5))}–${escapeHtml((j.jam_selesai || '').slice(0, 5))}</td><td class="c">${escapeHtml(String(j.durasi_menit || '-'))}m</td><td class="c b">${escapeHtml(j.jenis_ujian || filterJenis)}</td><td>${escapeHtml(j.data_mapel?.nama_mapel || j.nama_ujian || '-')}</td>${rCells}</tr>`;
        })
        .join('');

      const ruangRows = dataRuang
        .map(
          (r: any, i: number) =>
            `<tr><td class="c">${i + 1}</td><td class="b">${escapeHtml(r.kode_ruang || '-')}</td><td>${escapeHtml(r.nama_ruang || '-')}</td></tr>`
        )
        .join('');

      const pengawasBlock = form.pengawas_nama.trim()
        ? `<table class="sig"><tr><td>Mengetahui,<br/>Pengawas Pembina<div class="sp"></div><u><b>${escapeHtml(form.pengawas_nama)}</b></u>${form.pengawas_nip.trim() ? `<br/><small>NIP. ${escapeHtml(form.pengawas_nip)}</small>` : ''}</td><td>Menyetujui,<br/>Kepala ${escapeHtml(namaSekolah)}<div class="sp"></div><u><b>${escapeHtml(kepsek)}</b></u>${nipKepsek ? `<br/><small>NIP. ${escapeHtml(nipKepsek)}</small>` : ''}</td></tr></table>`
        : `<div class="c" style="margin-top:24px;">Menyetujui,<br/>Kepala ${escapeHtml(namaSekolah)}<div class="sp"></div><u><b>${escapeHtml(kepsek)}</b></u>${nipKepsek ? `<br/><small>NIP. ${escapeHtml(nipKepsek)}</small>` : ''}</div>`;

      const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /><style>
        @page {
          size: A4 portrait;
          margin: 2cm 2cm 2.2cm 2.2cm;
          @bottom-center {
            content: "Halaman " counter(page) " dari " counter(pages);
            font-family: "Times New Roman", serif;
            font-size: 9.5pt;
            color: #475569;
          }
        }
        @page :first {
          @bottom-center { content: none; }
        }
        @page prokerLandscape {
          size: A4 landscape;
          margin: 1.5cm 1.5cm 2cm 1.5cm;
          @bottom-center {
            content: "Halaman " counter(page) " dari " counter(pages);
            font-family: "Times New Roman", serif;
            font-size: 9.5pt;
            color: #475569;
          }
        }
        .pb-land { page: prokerLandscape; page-break-before: always; }
        body { font-family: "Times New Roman", serif; font-size: 12pt; line-height: 1.5; color: #111; }
        .pb { page-break-before: always; }
        .c { text-align: center; } .r { text-align: right; } .b { font-weight: bold; }
        .indent { text-indent: 28px; text-align: justify; margin: 6px 0; }
        p { text-align: justify; margin: 5px 0; }
        h2 { text-align: center; font-size: 13pt; text-transform: uppercase; margin: 0 0 12px 0; }
        h3 { font-size: 12pt; margin: 14px 0 6px 0; }
        .cover { border: 3px double #111; padding: 36px 24px; min-height: 235mm; display: flex; flex-direction: column; justify-content: space-between; text-align: center; }
        table.grid { width: 100%; border-collapse: collapse; font-size: 10.5pt; margin-top: 6px; }
        table.grid th, table.grid td { border: 1px solid #222; padding: 5px 7px; }
        table.grid th { background: #f1f5f9; }
        table.sig { width: 100%; border-collapse: collapse; margin-top: 20px; text-align: center; }
        table.sig td { width: 50%; vertical-align: top; }
        .sp { height: 64px; }
      </style></head><body>
        <div class="cover">
          <div>
            <div style="font-size:15pt;font-weight:bold;text-transform:uppercase;">${escapeHtml(form.judul_program)}</div>
            <div style="font-size:13pt;font-weight:bold;margin-top:8px;">SEMESTER ${escapeHtml(filterSemester.toUpperCase())}</div>
            <div style="font-size:13pt;font-weight:bold;">TAHUN PELAJARAN ${escapeHtml(filterTahun)}</div>
          </div>
          <div><p class="c" style="font-style:italic;">Pedoman Operasional Penyelenggaraan Asesmen Sekolah</p></div>
          <div>
            <div class="b">PANITIA PELAKSANA ${escapeHtml(filterJenis)}</div>
            <div style="font-size:14pt;font-weight:bold;margin-top:10px;text-transform:uppercase;">${escapeHtml(namaSekolah)}</div>
            <div style="font-size:10pt;">${escapeHtml(alamat)}</div>
            <div class="b" style="margin-top:8px;">${escapeHtml(filterTahun)}</div>
          </div>
        </div>

        <div class="pb">
          <h2><u>LEMBAR PENGESAHAN</u></h2>
          <p>Program Kerja Panitia Pelaksanaan <b>${escapeHtml(jenisLabel)}</b> Semester <b>${escapeHtml(filterSemester)}</b> Tahun Pelajaran <b>${escapeHtml(filterTahun)}</b> di <b>${escapeHtml(namaSekolah)}</b> ini telah diperiksa dan disahkan untuk dipergunakan sebagaimana mestinya.</p>
          <p class="r" style="margin-top:18px;">${escapeHtml(form.kota_penetapan)}, ${escapeHtml(formatTanggalIndo(form.tanggal_dokumen))}</p>
          <table class="sig"><tr><td>Ketua Panitia,<div class="sp"></div><u><b>${escapeHtml(ketua)}</b></u></td><td>Sekretaris,<div class="sp"></div><u><b>${escapeHtml(sek)}</b></u></td></tr></table>
          ${pengawasBlock}
        </div>

        <div class="pb">
          <h2>KATA PENGANTAR</h2>
          ${toParagraphs(form.kata_pengantar, true)}
          <p class="r" style="margin-top:24px;">${escapeHtml(form.kota_penetapan)}, ${escapeHtml(formatTanggalIndo(form.tanggal_dokumen))}<br/><b>Panitia Pelaksana ${escapeHtml(filterJenis)}</b></p>
        </div>

        <div class="pb">
          <h2>BAB I<br/>PENDAHULUAN</h2>
          <h3>1.1 Latar Belakang</h3>${toParagraphs(form.latar_belakang, true)}
          <h3>1.2 Dasar Hukum</h3>${toParagraphs(form.dasar_hukum)}
          <h3>1.3 Tujuan</h3>${toParagraphs(form.tujuan)}
          <h3>1.4 Sasaran</h3>${toParagraphs(form.sasaran, true)}
        </div>

        <div class="pb">
          <h2>BAB II<br/>KEPANITIAAN DAN PESERTA UJIAN</h2>
          <h3>2.1 Susunan Panitia Pelaksana</h3>
          <table class="grid"><thead><tr><th style="width:36px;">No</th><th>Jabatan</th><th>Nama</th></tr></thead><tbody>
            <tr><td class="c">1</td><td class="b">Penanggung Jawab</td><td>${escapeHtml(kepsek)}</td></tr>
            <tr><td class="c">2</td><td class="b">Ketua Panitia</td><td>${escapeHtml(ketua)}</td></tr>
            <tr><td class="c">3</td><td class="b">Sekretaris</td><td>${escapeHtml(sek)}</td></tr>
            <tr><td class="c">4</td><td class="b">Bendahara</td><td>${escapeHtml(bend)}</td></tr>
          </tbody></table>
          <h3>2.2 Rekapitulasi Peserta Ujian</h3>
          <table class="grid"><thead><tr><th style="width:36px;">No</th><th>Kelas</th><th>L</th><th>P</th><th>Total</th></tr></thead><tbody>
            ${pesertaRows}
            <tr style="background:#f1f5f9;" class="b"><td colspan="2" class="r">JUMLAH TOTAL</td><td class="c">${totalPeserta.laki}</td><td class="c">${totalPeserta.perempuan}</td><td class="c">${totalPeserta.total}</td></tr>
          </tbody></table>
        </div>

        <div class="pb">
          <h2>BAB III<br/>PELAKSANAAN DAN RENCANA ANGGARAN</h2>
          <h3>3.1 Jadwal Kegiatan (Time Schedule)</h3>
          <table class="grid"><thead><tr><th style="width:36px;">No</th><th>Tahap</th><th>Kegiatan</th><th>Tanggal</th><th>Waktu</th><th>PJ</th></tr></thead><tbody>${scheduleRows}</tbody></table>
          <h3>3.2 Rencana Anggaran Biaya (RAB)</h3>
          <table class="grid"><thead><tr><th style="width:36px;">No</th><th>Uraian</th><th>Vol</th><th>Satuan</th><th>Harga</th><th>Jumlah</th><th>Keterangan</th></tr></thead><tbody>
            ${rabRows}
            <tr style="background:#f1f5f9;" class="b"><td colspan="5" class="r">TOTAL ANGGARAN</td><td class="r">${formatRupiah(totalRab)}</td><td></td></tr>
          </tbody></table>
          <h3>3.3 Ringkasan Tata Tertib</h3>${toParagraphs(form.tata_tertib_singkat)}
        </div>

        <div class="pb">
          <h2>BAB IV<br/>PENUTUP</h2>
          ${toParagraphs(form.penutup, true)}
        </div>

        ${form.lampiran_config.skPanitia ? `<div class="pb"><h3>LAMPIRAN 1 — RINGKASAN SK PANITIA</h3><table class="grid"><tbody><tr><td class="b">Nomor SK</td><td>${escapeHtml(skPanitia?.nomor_sk || 'Belum diterbitkan')}</td></tr><tr><td class="b">Tanggal SK</td><td>${escapeHtml(formatTanggalIndo(skPanitia?.tanggal_sk))}</td></tr><tr><td class="b">Ketua Panitia</td><td>${escapeHtml(ketua)}</td></tr><tr><td class="b">Sekretaris</td><td>${escapeHtml(sek)}</td></tr><tr><td class="b">Bendahara</td><td>${escapeHtml(bend)}</td></tr></tbody></table></div>` : ''}
        ${form.lampiran_config.rekapPeserta ? `<div class="pb"><h3>LAMPIRAN 2 — REKAPITULASI PESERTA PER KELAS</h3><table class="grid"><thead><tr><th>No</th><th>Kelas</th><th>L</th><th>P</th><th>Total</th></tr></thead><tbody>${pesertaRows}<tr style="background:#f1f5f9;" class="b"><td colspan="2" class="r">TOTAL</td><td class="c">${totalPeserta.laki}</td><td class="c">${totalPeserta.perempuan}</td><td class="c">${totalPeserta.total}</td></tr></tbody></table></div>` : ''}
        ${form.lampiran_config.jadwalUjian ? `<div class="pb-land"><h3>LAMPIRAN 3 — JADWAL PELAKSANAAN ${escapeHtml(filterJenis)} &amp; PENGAWAS RUANG</h3>${jadwalUjian.length === 0 ? '<p>Belum ada jadwal ujian.</p>' : `<table class="grid" style="font-size:9pt;"><thead><tr><th rowspan="2">No</th><th rowspan="2">Tanggal</th><th rowspan="2">Waktu</th><th rowspan="2">Durasi</th><th rowspan="2">Jenis</th><th rowspan="2">Mapel</th><th colspan="${Math.max(ruangCols.length, 1)}">Pengawas Ruang</th></tr><tr>${ruangSubHeaders}</tr></thead><tbody>${jadwalRows}</tbody></table>`}</div>` : ''}
        ${form.lampiran_config.daftarRuang ? `<div class="pb"><h3>LAMPIRAN 4 — DAFTAR RUANG UJIAN</h3>${dataRuang.length === 0 ? '<p>Belum ada data ruang.</p>' : `<table class="grid"><thead><tr><th>No</th><th>Kode</th><th>Nama Ruang</th></tr></thead><tbody>${ruangRows}</tbody></table>`}</div>` : ''}
        ${form.lampiran_config.sopUjian ? `<div class="pb"><h3>LAMPIRAN 5 — SOP &amp; TATA TERTIB PELAKSANAAN ${escapeHtml(filterJenis)}</h3><p class="b">BAGIAN I: TATA TERTIB PENGAWAS RUANG</p><ol style="font-size:10.5pt;padding-left:18px;"><li>Hadir 30 menit sebelum ujian di ruang sekretariat, menerima pengarahan Ketua Panitia, dan mengambil berkas daftar hadir &amp; berita acara.</li><li>Masuk ruang ujian 15 menit sebelum mulai, memeriksa kesiapan ruang &amp; jaringan, memimpin apel, memeriksa kartu peserta, dan membacakan tata tertib.</li><li>Memandu login CBT, memastikan daftar hadir ditandatangani, memimpin doa, dan memantau jalannya ujian secara jujur &amp; tertib.</li><li>Dilarang merokok, mengobrol, tidur, bermain ponsel pribadi, atau membantu jawaban peserta.</li><li>Memberi peringatan 10 menit sebelum selesai, memverifikasi pengiriman jawaban CBT, lalu menyerahkan berkas ke sekretariat.</li></ol><p class="b">BAGIAN II: TATA TERTIB PESERTA</p><ol style="font-size:10.5pt;padding-left:18px;"><li>Hadir 15 menit sebelum ujian untuk apel; peserta terlambat wajib izin Ketua Panitia tanpa tambahan waktu.</li><li>Hanya membawa 1 Smartphone, Kartu Peserta, dan 1 Ballpoint; tas, buku, catatan, dan kalkulator diletakkan di depan kelas.</li><li>Wajib mengisi daftar hadir, mulai mengerjakan setelah diizinkan pengawas, dan melapor tertib bila terjadi kendala teknis.</li><li>Dilarang keras bekerja sama, bertanya jawaban, membuka tab/aplikasi lain, mencari contekan di internet, atau menukar perangkat.</li><li>Berhenti mengerjakan tepat waktu dan meninggalkan ruang setelah jawaban terkirim serta diizinkan pengawas.</li></ol></div>` : ''}
      </body></html>`;

      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: `Program Kerja ${filterJenis} ${filterTahun}`,
        });
      } else {
        await Print.printAsync({ html });
      }
    } catch (err: any) {
      Alert.alert('Gagal Cetak PDF', err?.message || 'Tidak dapat membuat dokumen PDF.');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />
      <View style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <ArrowLeft size={20} color="#FFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Program Kerja Ujian
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            Proposal administrasi panitia &amp; lampiran A4
          </Text>
        </View>
        <TouchableOpacity onPress={fetchPeriodData} style={styles.iconBtn}>
          <RefreshCw size={18} color="#FFF" />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={{ padding: 14, paddingBottom: 110 }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Filter Periode */}
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>PERIODE &amp; JENIS UJIAN</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
              {daftarTahun.map((tp) => (
                <TouchableOpacity
                  key={tp}
                  onPress={() => setFilterTahun(tp)}
                  style={[styles.chip, filterTahun === tp && styles.chipActive]}
                >
                  <Text style={[styles.chipText, filterTahun === tp && styles.chipTextActive]}>{tp}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
              {(['Ganjil', 'Genap'] as const).map((sem) => (
                <TouchableOpacity
                  key={sem}
                  onPress={() => setFilterSemester(sem)}
                  style={[styles.chip, { flex: 1, alignItems: 'center' }, filterSemester === sem && styles.chipActive]}
                >
                  <Text style={[styles.chipText, filterSemester === sem && styles.chipTextActive]}>
                    Semester {sem}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {DEFAULT_JENIS.map((j) => (
                <TouchableOpacity
                  key={j}
                  onPress={() => setFilterJenis(j)}
                  style={[styles.chip, filterJenis === j && styles.chipActive]}
                >
                  <Text style={[styles.chipText, filterJenis === j && styles.chipTextActive]}>{j}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.statusRow}>
              <CheckCircle2 size={14} color={recordId ? '#059669' : '#4F46E5'} />
              <Text style={styles.statusText}>
                {recordId ? 'Tersimpan di Database' : 'Template Otomatis'} • {totalPeserta.total} siswa • {jadwalUjian.length} sesi • {formatRupiah(totalRab)}
              </Text>
            </View>
          </View>

          {/* Tabs */}
          <View style={styles.tabRow}>
            {[
              { id: 'narasi', label: '1. Narasi' },
              { id: 'jadwal_rab', label: '2. Jadwal & RAB' },
              { id: 'lampiran', label: '3. Lampiran' },
            ].map((t) => (
              <TouchableOpacity
                key={t.id}
                onPress={() => setActiveTab(t.id as any)}
                style={[styles.tabBtn, activeTab === t.id && styles.tabBtnActive]}
              >
                <Text style={[styles.tabText, activeTab === t.id && styles.tabTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {loading ? (
            <View style={{ paddingVertical: 40, alignItems: 'center' }}>
              <ActivityIndicator size="large" color="#1E257F" />
              <Text style={{ marginTop: 10, color: '#64748B', fontSize: 12 }}>Memuat dokumen...</Text>
            </View>
          ) : activeTab === 'narasi' ? (
            <View style={styles.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <Text style={styles.cardTitle}>Identitas &amp; Narasi BAB I–IV</Text>
                {canEdit && (
                  <TouchableOpacity
                    onPress={() =>
                      setForm(
                        buildDefaults(
                          filterJenis,
                          filterSemester,
                          filterTahun,
                          dataLembaga?.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien',
                          dataLembaga?.kecamatan || 'Compreng'
                        )
                      )
                    }
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                  >
                    <RotateCcw size={13} color="#1E257F" />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#1E257F' }}>Reset</Text>
                  </TouchableOpacity>
                )}
              </View>

              <Text style={styles.label}>Judul Program Kerja</Text>
              <TextInput
                style={styles.input}
                value={form.judul_program}
                editable={canEdit}
                onChangeText={(v) => setForm({ ...form, judul_program: v })}
              />

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Kota Penetapan</Text>
                  <TextInput
                    style={styles.input}
                    value={form.kota_penetapan}
                    editable={canEdit}
                    onChangeText={(v) => setForm({ ...form, kota_penetapan: v })}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.label}>Tanggal (YYYY-MM-DD)</Text>
                  <TextInput
                    style={styles.input}
                    value={form.tanggal_dokumen}
                    editable={canEdit}
                    onChangeText={(v) => setForm({ ...form, tanggal_dokumen: v })}
                  />
                </View>
              </View>

              <Text style={styles.label}>Nama Pengawas Pembina (Opsional)</Text>
              <TextInput
                style={styles.input}
                value={form.pengawas_nama}
                editable={canEdit}
                placeholder="Kosongkan jika tidak dicantumkan"
                onChangeText={(v) => setForm({ ...form, pengawas_nama: v })}
              />

              <Text style={styles.label}>NIP Pengawas Pembina (Opsional)</Text>
              <TextInput
                style={styles.input}
                value={form.pengawas_nip}
                editable={canEdit}
                placeholder="NIP Pengawas"
                onChangeText={(v) => setForm({ ...form, pengawas_nip: v })}
              />

              {(
                [
                  ['kata_pengantar', 'Kata Pengantar'],
                  ['latar_belakang', 'BAB I — Latar Belakang'],
                  ['dasar_hukum', 'BAB I — Dasar Hukum'],
                  ['tujuan', 'BAB I — Tujuan'],
                  ['sasaran', 'BAB I — Sasaran'],
                  ['tata_tertib_singkat', 'BAB III — Ringkasan Tata Tertib'],
                  ['penutup', 'BAB IV — Penutup'],
                ] as [keyof ProgramForm, string][]
              ).map(([key, label]) => (
                <View key={key}>
                  <Text style={styles.label}>{label}</Text>
                  <TextInput
                    style={[styles.input, styles.textArea]}
                    multiline
                    textAlignVertical="top"
                    value={String(form[key] || '')}
                    editable={canEdit}
                    onChangeText={(v) => setForm({ ...form, [key]: v })}
                  />
                </View>
              ))}
            </View>
          ) : activeTab === 'jadwal_rab' ? (
            <>
              <View style={styles.card}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <Text style={styles.cardTitle}>Time Schedule Kegiatan</Text>
                  {canEdit && (
                    <TouchableOpacity
                      onPress={() =>
                        setForm((prev) => ({
                          ...prev,
                          time_schedule: [
                            ...prev.time_schedule,
                            { tahap: 'Pelaksanaan', kegiatan: '', waktu: '', pj: 'Panitia' },
                          ],
                        }))
                      }
                      style={styles.addBtn}
                    >
                      <Plus size={13} color="#1E257F" />
                      <Text style={styles.addBtnText}>Tambah</Text>
                    </TouchableOpacity>
                  )}
                </View>

                <View style={{ backgroundColor: '#EEF2FF', borderRadius: 10, padding: 10, marginBottom: 10 }}>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: '#1E257F', marginBottom: 6 }}>
                    PATOKAN HARI H UJIAN (YYYY-MM-DD)
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TextInput
                      style={[styles.input, { flex: 1, marginBottom: 0 }]}
                      value={hariHMulai}
                      editable={canEdit}
                      placeholder="Mulai: 2026-12-07"
                      onChangeText={(v) => {
                        setHariHMulai(v);
                        setForm((prev) => ({
                          ...prev,
                          time_schedule: prev.time_schedule.map((r) => {
                            if (!r.tanggal_mulai) return r;
                            const auto = computeWaktuRelatif(r.tanggal_mulai, r.tanggal_selesai, v, hariHSelesai || v);
                            return auto ? { ...r, waktu: auto } : r;
                          }),
                        }));
                      }}
                    />
                    <TextInput
                      style={[styles.input, { flex: 1, marginBottom: 0 }]}
                      value={hariHSelesai}
                      editable={canEdit}
                      placeholder="Selesai: 2026-12-12"
                      onChangeText={(v) => {
                        setHariHSelesai(v);
                        setForm((prev) => ({
                          ...prev,
                          time_schedule: prev.time_schedule.map((r) => {
                            if (!r.tanggal_mulai) return r;
                            const auto = computeWaktuRelatif(r.tanggal_mulai, r.tanggal_selesai, hariHMulai, v || hariHMulai);
                            return auto ? { ...r, waktu: auto } : r;
                          }),
                        }));
                      }}
                    />
                  </View>
                </View>

                {form.time_schedule.map((row, idx) => (
                  <View key={idx} style={styles.rowBox}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#1E257F' }}>
                        #{idx + 1} • {row.tahap}
                      </Text>
                      {canEdit && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          <TouchableOpacity
                            disabled={idx === 0}
                            onPress={() => moveScheduleRow(idx, idx - 1)}
                            style={{ opacity: idx === 0 ? 0.3 : 1 }}
                          >
                            <ChevronUp size={16} color="#1E257F" />
                          </TouchableOpacity>
                          <TouchableOpacity
                            disabled={idx === form.time_schedule.length - 1}
                            onPress={() => moveScheduleRow(idx, idx + 1)}
                            style={{ opacity: idx === form.time_schedule.length - 1 ? 0.3 : 1 }}
                          >
                            <ChevronDown size={16} color="#1E257F" />
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() =>
                              setForm((prev) => ({
                                ...prev,
                                time_schedule: prev.time_schedule.filter((_, i) => i !== idx),
                              }))
                            }
                          >
                            <Trash2 size={14} color="#DC2626" />
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                    <TextInput
                      style={styles.input}
                      value={row.kegiatan}
                      editable={canEdit}
                      placeholder="Uraian kegiatan"
                      onChangeText={(v) =>
                        setForm((prev) => ({
                          ...prev,
                          time_schedule: prev.time_schedule.map((r, i) =>
                            i === idx ? { ...r, kegiatan: v } : r
                          ),
                        }))
                      }
                    />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        value={row.tanggal_mulai || ''}
                        editable={canEdit}
                        placeholder="Tgl Mulai (YYYY-MM-DD)"
                        onChangeText={(v) =>
                          setForm((prev) => ({
                            ...prev,
                            time_schedule: prev.time_schedule.map((r, i) => {
                              if (i !== idx) return r;
                              const auto = computeWaktuRelatif(v, r.tanggal_selesai, hariHMulai, hariHSelesai || hariHMulai);
                              return { ...r, tanggal_mulai: v, waktu: auto || r.waktu };
                            }),
                          }))
                        }
                      />
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        value={row.tanggal_selesai || ''}
                        editable={canEdit}
                        placeholder="Tgl Selesai (opsional)"
                        onChangeText={(v) =>
                          setForm((prev) => ({
                            ...prev,
                            time_schedule: prev.time_schedule.map((r, i) => {
                              if (i !== idx) return r;
                              const auto = computeWaktuRelatif(r.tanggal_mulai, v, hariHMulai, hariHSelesai || hariHMulai);
                              return { ...r, tanggal_selesai: v, waktu: auto || r.waktu };
                            }),
                          }))
                        }
                      />
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        value={row.waktu}
                        editable={canEdit}
                        placeholder="Waktu (otomatis H- / Hari H / H+)"
                        onChangeText={(v) =>
                          setForm((prev) => ({
                            ...prev,
                            time_schedule: prev.time_schedule.map((r, i) =>
                              i === idx ? { ...r, waktu: v } : r
                            ),
                          }))
                        }
                      />
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        value={row.pj}
                        editable={canEdit}
                        placeholder="Penanggung Jawab"
                        onChangeText={(v) =>
                          setForm((prev) => ({
                            ...prev,
                            time_schedule: prev.time_schedule.map((r, i) =>
                              i === idx ? { ...r, pj: v } : r
                            ),
                          }))
                        }
                      />
                    </View>
                  </View>
                ))}
              </View>

              <View style={styles.card}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <Text style={styles.cardTitle}>Rencana Anggaran Biaya (RAB)</Text>
                  {canEdit && (
                    <TouchableOpacity
                      onPress={() =>
                        setForm((prev) => ({
                          ...prev,
                          rab_items: [...prev.rab_items, { uraian: '', volume: 1, satuan: 'Paket', harga: 0 }],
                        }))
                      }
                      style={styles.addBtn}
                    >
                      <Plus size={13} color="#1E257F" />
                      <Text style={styles.addBtnText}>Tambah</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {form.rab_items.map((row, idx) => (
                  <View key={idx} style={styles.rowBox}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#059669' }}>
                        Subtotal: {formatRupiah((Number(row.volume) || 0) * (Number(row.harga) || 0))}
                      </Text>
                      {canEdit && (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          <TouchableOpacity
                            disabled={idx === 0}
                            onPress={() => moveRabRow(idx, idx - 1)}
                            style={{ opacity: idx === 0 ? 0.3 : 1 }}
                          >
                            <ChevronUp size={16} color="#1E257F" />
                          </TouchableOpacity>
                          <TouchableOpacity
                            disabled={idx === form.rab_items.length - 1}
                            onPress={() => moveRabRow(idx, idx + 1)}
                            style={{ opacity: idx === form.rab_items.length - 1 ? 0.3 : 1 }}
                          >
                            <ChevronDown size={16} color="#1E257F" />
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() =>
                              setForm((prev) => ({
                                ...prev,
                                rab_items: prev.rab_items.filter((_, i) => i !== idx),
                              }))
                            }
                          >
                            <Trash2 size={14} color="#DC2626" />
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                    <TextInput
                      style={styles.input}
                      value={row.uraian}
                      editable={canEdit}
                      placeholder="Uraian pos anggaran"
                      onChangeText={(v) =>
                        setForm((prev) => ({
                          ...prev,
                          rab_items: prev.rab_items.map((r, i) =>
                            i === idx ? { ...r, uraian: v } : r
                          ),
                        }))
                      }
                    />
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TextInput
                        style={[styles.input, { width: 62 }]}
                        keyboardType="numeric"
                        value={String(row.volume)}
                        editable={canEdit}
                        placeholder="Vol"
                        onChangeText={(v) =>
                          setForm((prev) => ({
                            ...prev,
                            rab_items: prev.rab_items.map((r, i) =>
                              i === idx ? { ...r, volume: Number(v) || 0 } : r
                            ),
                          }))
                        }
                      />
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        value={row.satuan}
                        editable={canEdit}
                        placeholder="Satuan"
                        onChangeText={(v) =>
                          setForm((prev) => ({
                            ...prev,
                            rab_items: prev.rab_items.map((r, i) =>
                              i === idx ? { ...r, satuan: v } : r
                            ),
                          }))
                        }
                      />
                      <TextInput
                        style={[styles.input, { flex: 1.4 }]}
                        keyboardType="numeric"
                        value={String(row.harga)}
                        editable={canEdit}
                        placeholder="Harga Rp"
                        onChangeText={(v) =>
                          setForm((prev) => ({
                            ...prev,
                            rab_items: prev.rab_items.map((r, i) =>
                              i === idx ? { ...r, harga: Number(v) || 0 } : r
                            ),
                          }))
                        }
                      />
                    </View>
                    <TextInput
                      style={styles.input}
                      value={row.keterangan || ''}
                      editable={canEdit}
                      placeholder="Keterangan (opsional)"
                      onChangeText={(v) =>
                        setForm((prev) => ({
                          ...prev,
                          rab_items: prev.rab_items.map((r, i) =>
                            i === idx ? { ...r, keterangan: v } : r
                          ),
                        }))
                      }
                    />
                  </View>
                ))}

                <View style={styles.totalBar}>
                  <Text style={styles.totalLabel}>TOTAL ANGGARAN</Text>
                  <Text style={styles.totalValue}>{formatRupiah(totalRab)}</Text>
                </View>
              </View>
            </>
          ) : (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Lampiran Otomatis pada Cetak PDF</Text>
              <Text style={{ fontSize: 12, color: '#64748B', marginBottom: 12 }}>
                Aktifkan lampiran yang ingin disertakan pada proposal A4.
              </Text>
              {(
                [
                  ['skPanitia', 'Lampiran 1: Salinan SK Panitia', skPanitia?.nomor_sk || 'Belum ada SK'],
                  ['rekapPeserta', 'Lampiran 2: Rekap Peserta per Kelas', `${totalPeserta.total} siswa aktif (${rekapPeserta.length} rombel)`],
                  ['jadwalUjian', 'Lampiran 3: Jadwal Pelaksanaan Ujian', `${jadwalUjian.length} sesi ujian`],
                  ['daftarRuang', 'Lampiran 4: Daftar Ruang Ujian', `${dataRuang.length} ruang terdaftar`],
                  ['sopUjian', 'Lampiran 5: SOP & Tata Tertib Ujian', `SOP Pengawas Ruang & Tata Tertib Peserta ${filterJenis}`],
                ] as [keyof LampiranConfig, string, string][]
              ).map(([key, title, sub]) => (
                <View key={key} style={styles.switchRow}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>{title}</Text>
                    <Text style={{ fontSize: 11, color: '#64748B' }}>{sub}</Text>
                  </View>
                  <Switch
                    value={form.lampiran_config[key]}
                    onValueChange={(v) =>
                      setForm((prev) => ({
                        ...prev,
                        lampiran_config: { ...prev.lampiran_config, [key]: v },
                      }))
                    }
                    trackColor={{ false: '#CBD5E1', true: '#1E257F' }}
                  />
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Bottom Action Bar */}
      <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        {canEdit && (
          <TouchableOpacity
            onPress={handleSave}
            disabled={saving}
            style={[styles.actionBtn, { backgroundColor: '#059669' }]}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#FFF" />
            ) : (
              <>
                <Save size={16} color="#FFF" />
                <Text style={styles.actionBtnText}>Simpan</Text>
              </>
            )}
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={handlePrintPdf}
          disabled={printing}
          style={[styles.actionBtn, { backgroundColor: '#1E257F' }]}
        >
          {printing ? (
            <ActivityIndicator size="small" color="#FFF" />
          ) : (
            <>
              <Printer size={16} color="#FFF" />
              <Text style={styles.actionBtnText}>Cetak / PDF (A4)</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 14,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: '#FFF', fontSize: 17, fontWeight: '800' },
  headerSub: { color: '#CBD5E1', fontSize: 11, marginTop: 1 },
  card: {
    backgroundColor: '#FFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 12,
  },
  sectionLabel: { fontSize: 10, fontWeight: '800', color: '#64748B', marginBottom: 8, letterSpacing: 0.6 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#1E257F' },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    marginRight: 6,
  },
  chipActive: { backgroundColor: '#1E257F' },
  chipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  chipTextActive: { color: '#FFF' },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  statusText: { fontSize: 11, fontWeight: '600', color: '#475569', flex: 1 },
  tabRow: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  tabText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  tabTextActive: { color: '#FFF' },
  label: { fontSize: 11, fontWeight: '700', color: '#334155', marginBottom: 4, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 12,
    color: '#0F172A',
    backgroundColor: '#FFF',
    marginBottom: 6,
  },
  textArea: { minHeight: 88 },
  rowBox: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    marginBottom: 8,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#EEF2FF',
  },
  addBtnText: { fontSize: 11, fontWeight: '700', color: '#1E257F' },
  totalBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  totalLabel: { fontSize: 12, fontWeight: '800', color: '#334155' },
  totalValue: { fontSize: 14, fontWeight: '800', color: '#1E257F' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    backgroundColor: '#FFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
  },
  actionBtnText: { color: '#FFF', fontSize: 13, fontWeight: '800' },
});
