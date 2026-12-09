import { supabase } from '../services/supabaseClient';
import { resolveStudentBiayaMutu } from './biayaMutuHelper';

/**
 * Helper untuk validasi kelayakan keuangan siswa mengikuti ujian CBT.
 * Ketentuan:
 * 1. Pelunasan keuangan merupakan syarat mutlak mengikuti ujian.
 * 2. Jika semester 1 (PSTS Ganjil, PSAS), wajib melunasi minimal 50% dari total biaya 1 tahun.
 * 3. Jika semester 2 (PSTS Genap, PSAT, PSAJ), wajib melunasi 100% dari total biaya 1 tahun.
 * 4. Siswa yang belum memenuhi syarat otomatis DITOLAK hak akses ujiannya,
 *    KECUALI terdapat persetujuan / dispensasi resmi dari Kepala Sekolah.
 */

export const SEMESTER_UJIAN_MAP = {
  'PSTS Ganjil': { semester: 1, wajibPersen: 0.5, label: 'Semester 1 (50%)' },
  'PSAS': { semester: 1, wajibPersen: 0.5, label: 'Semester 1 (50%)' },
  'PSTS Genap': { semester: 2, wajibPersen: 1.0, label: 'Semester 2 (100%)' },
  'PSAT': { semester: 2, wajibPersen: 1.0, label: 'Semester 2 (100%)' },
  'PSAJ': { semester: 2, wajibPersen: 1.0, label: 'Semester 2 (100%)' },
};

function matchesStudentDispensasi(row, siswa) {
  if (!row || !siswa) return false;
  const rowNipd = String(row.nipd || '').trim();
  const studentNipd = String(siswa.nipd || '').trim();
  const studentId = String(siswa.id || '').trim();
  const metaSiswaId = String(row.meta_data?.siswa_id || '').trim();
  const metaNipd = String(row.meta_data?.nipd || '').trim();

  if (studentId && (rowNipd === studentId || metaSiswaId === studentId)) {
    return true;
  }
  if (studentNipd && (rowNipd === studentNipd || metaNipd === studentNipd)) {
    return true;
  }
  return false;
}

async function sendRealtimeBroadcastOnce(channelName, eventName, payload) {
  try {
    const ch = supabase.channel(channelName);
    await ch.send({
      type: 'broadcast',
      event: eventName,
      payload,
    });
    setTimeout(() => {
      try {
        supabase.removeChannel(ch);
      } catch (_e) {}
    }, 1500);
  } catch (_e) {}
}

const ELIGIBILITY_CACHE = new Map();
const ELIGIBILITY_INFLIGHT = new Map();
let BIAYA_MUTU_CONFIG_CACHE = { data: null, expiresAt: 0 };

export function clearSiswaEligibilityCache(siswaId) {
  if (siswaId === undefined || siswaId === null) {
    ELIGIBILITY_CACHE.clear();
    return;
  }
  const prefix = `${String(siswaId)}|`;
  for (const key of ELIGIBILITY_CACHE.keys()) {
    if (key.startsWith(prefix)) ELIGIBILITY_CACHE.delete(key);
  }
}

/**
 * Cek kelayakan akses ujian CBT siswa
 * @param {number|string} siswaId 
 * @param {object} options { jadwalId, tanggalUjian, namaUjian, jenisUjian, forcedSemester, forceRefresh }
 */
export async function checkSiswaCbtExamEligibility(siswaId, options = {}) {
  const sidKey = String(siswaId || '');
  const resolveSemesterCacheKey = () => {
    if (options.forcedSemester) return `SEM${Number(options.forcedSemester)}`;
    const combined = `${options.jenisUjian || ''} ${options.namaUjian || ''}`.toUpperCase().trim();
    if (combined.includes('GENAP') || combined.includes('PSAT') || combined.includes('PSAJ')) return 'SEM2';
    if (combined.includes('GANJIL') || combined.includes('PSAS') || combined.includes('PSTS')) return 'SEM1';
    if (options.tanggalUjian) {
      const m = new Date(options.tanggalUjian).getMonth() + 1;
      if (Number.isFinite(m)) return m >= 7 ? 'SEM1' : 'SEM2';
    }
    const curMonth = new Date().getMonth() + 1;
    return curMonth >= 7 ? 'SEM1' : 'SEM2';
  };
  const cacheKey = `${sidKey}|${resolveSemesterCacheKey()}`;
  const now = Date.now();

  if (!options.forceRefresh && sidKey) {
    const cached = ELIGIBILITY_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.result;
    }
    const inflight = ELIGIBILITY_INFLIGHT.get(cacheKey);
    if (inflight) {
      return inflight;
    }
  }

  const runCheck = async () => {
  try {
    const currentYear = new Date().getFullYear();
    const defaultTahun = new Date().getMonth() >= 6 
      ? `${currentYear}/${currentYear + 1}` 
      : `${currentYear - 1}/${currentYear}`;

    // 1. Ambil data siswa
    const { data: siswa, error: errSiswa } = await supabase
      .from('data_siswa')
      .select('id, nama, nipd, nisn, kelas, status_siswa, tahun_ajaran, tanggal_masuk')
      .eq('id', siswaId)
      .maybeSingle();

    if (errSiswa) throw errSiswa;
    if (!siswa) {
      return {
        isEligible: false,
        reason: 'CHECK_ERROR',
        sisaTunggakan: 0,
        errorMessage: 'Data siswa tidak ditemukan di sistem.',
      };
    }

    // Siswa Cabang dikecualikan dari tagihan sekolah induk (sinkron dengan Mobile-App & TagihanSiswa)
    if (String(siswa.status_siswa || '').trim().toLowerCase() === 'cabang') {
      return {
        isEligible: true,
        reason: 'CABANG',
        siswa,
        sisaTunggakan: 0,
        hasDispensasiKepsek: false,
      };
    }

    const tahunSiswa = siswa.tahun_ajaran || defaultTahun;

    // 2. Tentukan tingkat siswa
    let tingkat = 7;
    const k = String(siswa.kelas || '').toUpperCase();
    if (k.includes('VIII') || k.includes('8')) tingkat = 8;
    else if (k.includes('IX') || k.includes('9')) tingkat = 9;
    else if (k.includes('VII') || k.includes('7')) tingkat = 7;

    // 3, 4, 5. Ambil konfigurasi anggaran (di-cache 5 menit), pemasukan, dan saldo secara paralel
    const hasFreshBiayaCache =
      !options.forceRefresh &&
      Array.isArray(BIAYA_MUTU_CONFIG_CACHE.data) &&
      BIAYA_MUTU_CONFIG_CACHE.expiresAt > Date.now();

    const [configsRes, pemasukanRes, saldoRes] = await Promise.all([
      hasFreshBiayaCache
        ? Promise.resolve({ data: BIAYA_MUTU_CONFIG_CACHE.data, error: null })
        : supabase
            .from('biaya_pengembangan_mutu')
            .select('data_anggaran, tipe_siswa, tahun_pelajaran, semester')
            .eq('semester', 'Tahunan'),
      supabase
        .from('tb_pemasukan_siswa')
        .select('nominal')
        .eq('siswa_id', siswa.id)
        .eq('tahun_pelajaran', tahunSiswa),
      supabase
        .from('tb_saldo_siswa')
        .select('saldo_sebelumnya, subsidi_pip')
        .eq('siswa_id', siswa.id)
        .eq('tahun_pelajaran', tahunSiswa)
        .maybeSingle(),
    ]);

    if (configsRes.error) throw configsRes.error;
    if (!hasFreshBiayaCache && Array.isArray(configsRes.data)) {
      BIAYA_MUTU_CONFIG_CACHE = { data: configsRes.data, expiresAt: Date.now() + 300000 };
    }
    if (pemasukanRes.error) throw pemasukanRes.error;
    if (saldoRes.error) throw saldoRes.error;

    const { totalHarus1Tahun } = resolveStudentBiayaMutu({
      siswa,
      allConfigs: configsRes.data || [],
      defaultTahun,
      tingkat,
      forcedTahun: tahunSiswa,
    });

    const totalBayar = (pemasukanRes.data || []).reduce((sum, p) => sum + (Number(p.nominal) || 0), 0);
    const saldoPrev = Number(saldoRes.data?.saldo_sebelumnya) || 0;
    const subsidiPip = Number(saldoRes.data?.subsidi_pip) || 0;
    const totalSudahBayar = totalBayar + saldoPrev + subsidiPip;

    // 6. Tentukan Semester ujian yang sedang ditempuh
    let semester = 1;
    let targetPersen = 0.5;

    let resolvedNamaUjian = options.namaUjian || '';
    let resolvedJenisUjian = options.jenisUjian || '';
    let resolvedTanggalUjian = options.tanggalUjian || '';

    if (options.jadwalId && !resolvedNamaUjian && !resolvedJenisUjian) {
      const { data: jData } = await supabase
        .from('cbt_jadwal_ujian')
        .select('nama_ujian, jenis_ujian, tanggal_ujian')
        .eq('id', options.jadwalId)
        .maybeSingle();
      if (jData) {
        resolvedNamaUjian = jData.nama_ujian || '';
        resolvedJenisUjian = jData.jenis_ujian || '';
        resolvedTanggalUjian = jData.tanggal_ujian || resolvedTanggalUjian;
      }
    }

    if (options.forcedSemester) {
      semester = Number(options.forcedSemester);
      targetPersen = semester === 1 ? 0.5 : 1.0;
    } else {
      const combinedUjian = `${resolvedJenisUjian} ${resolvedNamaUjian}`.toUpperCase();
      if (combinedUjian.includes('GENAP') || combinedUjian.includes('PSAT') || combinedUjian.includes('PSAJ')) {
        semester = 2;
        targetPersen = 1.0;
      } else if (combinedUjian.includes('GANJIL') || combinedUjian.includes('PSAS') || combinedUjian.includes('PSTS')) {
        semester = 1;
        targetPersen = 0.5;
      } else if (resolvedTanggalUjian) {
        const month = new Date(resolvedTanggalUjian).getMonth() + 1;
        semester = month >= 7 ? 1 : 2;
        targetPersen = semester === 1 ? 0.5 : 1.0;
      } else {
        const currentMonth = new Date().getMonth() + 1;
        semester = currentMonth >= 7 ? 1 : 2;
        targetPersen = semester === 1 ? 0.5 : 1.0;
      }
    }

    const targetWajib = Math.round(totalHarus1Tahun * targetPersen);
    const sisaTunggakan = Math.max(0, targetWajib - totalSudahBayar);

    // Jika sudah lunas memenuhi syarat (50% untuk semester 1, 100% untuk semester 2)
    if (sisaTunggakan === 0) {
      return {
        isEligible: true,
        reason: 'LUNAS',
        siswa,
        semester,
        totalHarus1Tahun,
        targetWajib,
        totalSudahBayar,
        sisaTunggakan: 0,
        hasDispensasiKepsek: false
      };
    }

    // 7. Jika belum lunas, CEK APAKAH ADA PERSETUJUAN DARI KEPALA SEKOLAH
    const { data: allDispensasi, error: dispErr } = await supabase
      .from('data_surat')
      .select('id, nipd, meta_data, created_at')
      .eq('jenis_surat', 'DISPENSASI_UJIAN')
      .order('created_at', { ascending: false });

    if (dispErr) throw dispErr;

    const dispensasi = (allDispensasi || []).find((d) => matchesStudentDispensasi(d, siswa));
    const isApprovedByKepsek = !!(
      dispensasi && 
      (dispensasi.meta_data?.status === 'DISETUJUI' || !dispensasi.meta_data?.status)
    );

    if (isApprovedByKepsek) {
      return {
        isEligible: true,
        reason: 'DISPENSASI_KEPSEK',
        siswa,
        semester,
        totalHarus1Tahun,
        targetWajib,
        totalSudahBayar,
        sisaTunggakan,
        hasDispensasiKepsek: true,
        dispensasiDetail: dispensasi.meta_data
      };
    }

    // DITOLAK HAK AKSES UJIAN
    return {
      isEligible: false,
      reason: 'BELUM_LUNAS',
      siswa,
      semester,
      totalHarus1Tahun,
      targetWajib,
      totalSudahBayar,
      sisaTunggakan,
      hasDispensasiKepsek: false
    };

  } catch (err) {
    console.error('Error checking CBT exam financial eligibility:', err);
    // Fail-closed: jangan meloloskan akses secara otomatis jika gagal verifikasi ke server
    return {
      isEligible: false,
      reason: 'CHECK_ERROR',
      sisaTunggakan: 0,
      errorMessage: err?.message || 'Gagal memverifikasi status administrasi keuangan. Periksa koneksi internet dan coba lagi.',
    };
  }
  };

  const promise = runCheck()
    .then((result) => {
      if (sidKey && result && result.reason !== 'CHECK_ERROR') {
        const ttl =
          result.reason === 'LUNAS' || result.reason === 'CABANG'
            ? 300000
            : result.reason === 'DISPENSASI_KEPSEK'
            ? 60000
            : 15000;
        ELIGIBILITY_CACHE.set(cacheKey, { result, expiresAt: Date.now() + ttl });
      }
      return result;
    })
    .finally(() => {
      ELIGIBILITY_INFLIGHT.delete(cacheKey);
    });

  if (sidKey) {
    ELIGIBILITY_INFLIGHT.set(cacheKey, promise);
  }
  return promise;
}

/**
 * Memberikan persetujuan / dispensasi ujian oleh Kepala Sekolah
 */
export async function grantDispensasiKepsek(siswa, options = {}) {
  const currentYear = new Date().getFullYear();
  const payload = {
    jenis_surat: 'DISPENSASI_UJIAN',
    nomor_urut: 1,
    tahun: currentYear,
    nipd: siswa.nipd || String(siswa.id),
    nama_pihak: siswa.nama,
    tipe_pihak: 'SISWA',
    meta_data: {
      siswa_id: siswa.id,
      nama_siswa: siswa.nama,
      kelas: siswa.kelas,
      nipd: siswa.nipd,
      status: 'DISETUJUI',
      disetujui_oleh: options.namaKepsek || 'Kepala Sekolah',
      tanggal_persetujuan: new Date().toISOString().split('T')[0],
      catatan: options.catatan || 'Disetujui mengikuti ujian CBT oleh Kepala Sekolah.',
      agenda_ujian: options.agendaUjian || 'Ujian CBT',
      sisa_tunggakan: options.sisaTunggakan || 0
    }
  };

  // Cek apakah sudah pernah ada (cocok nipd maupun meta_data.siswa_id)
  const { data: allDispensasi } = await supabase
    .from('data_surat')
    .select('id, nipd, meta_data')
    .eq('jenis_surat', 'DISPENSASI_UJIAN');

  const existing = (allDispensasi || []).find((d) => matchesStudentDispensasi(d, siswa));

  if (existing?.id) {
    return await supabase
      .from('data_surat')
      .update(payload)
      .eq('id', existing.id);
  } else {
    return await supabase
      .from('data_surat')
      .insert([payload]);
  }
}

/**
 * Mencabut persetujuan / dispensasi ujian Kepala Sekolah:
 * 1. Menghapus seluruh baris DISPENSASI_UJIAN milik siswa (baik cocok nipd maupun meta_data.siswa_id).
 * 2. Menjeda (status = 'dijeda') sesi ujian CBT siswa yang sedang aktif agar jawaban & sisa waktu tersimpan aman.
 * 3. Mengirim broadcast realtime 'dispensasi_revoked' agar siswa langsung keluar dari halaman pengerjaan.
 */
export async function revokeDispensasiKepsek(siswa) {
  const { data: allDispensasi, error: fetchErr } = await supabase
    .from('data_surat')
    .select('id, nipd, meta_data')
    .eq('jenis_surat', 'DISPENSASI_UJIAN');

  if (fetchErr) return { data: null, error: fetchErr };

  const matchingIds = (allDispensasi || [])
    .filter((d) => matchesStudentDispensasi(d, siswa))
    .map((d) => d.id)
    .filter(Boolean);

  if (matchingIds.length > 0) {
    const { error: delErr } = await supabase
      .from('data_surat')
      .delete()
      .in('id', matchingIds);
    if (delErr) return { data: null, error: delErr };
  }

  // Hentikan/jeda sesi ujian yang masih aktif milik siswa dan kirim sinyal realtime keluar instan
  if (siswa?.id) {
    try {
      const { data: activeSessions } = await supabase
        .from('cbt_sesi_siswa')
        .select('id, jadwal_id, status')
        .eq('siswa_id', siswa.id)
        .in('status', ['mengerjakan', 'diblokir', 'belum_mulai']);

      const sessions = activeSessions || [];
      const uniqueJadwalIds = Array.from(new Set(sessions.map((s) => s.jadwal_id).filter(Boolean)));

      // 1. Kirim broadcast 'dispensasi_revoked' terlebih dahulu (0ms) agar siswa melihat pesan pencabutan izin yang tepat
      await Promise.all([
        sendRealtimeBroadcastOnce(`cbt_dispensasi_siswa_${siswa.id}`, 'dispensasi_revoked', {
          siswaId: siswa.id,
          reason: 'Izin ujian CBT dicabut oleh Kepala Sekolah.',
          timestamp: Date.now(),
        }),
        ...uniqueJadwalIds.map((jId) =>
          sendRealtimeBroadcastOnce(`cbt_exam_cmd_${jId}`, 'dispensasi_revoked', {
            siswaId: siswa.id,
            reason: 'Izin ujian CBT dicabut oleh Kepala Sekolah.',
            timestamp: Date.now(),
          })
        ),
      ]);

      // 2. Pastikan sesi aktif di DB juga berstatus 'dijeda' + catat log agar siswa yang offline/reconnect tetap keluar
      if (sessions.length > 0) {
        const sessionIds = sessions.map((s) => s.id);
        await supabase
          .from('cbt_sesi_siswa')
          .update({ status: 'dijeda' })
          .in('id', sessionIds);

        try {
          await supabase.from('cbt_log_pelanggaran').insert(
            sessionIds.map((sid) => ({
              sesi_id: sid,
              jenis_pelanggaran: 'izin_dicabut_kepsek',
              durasi_detik: 0,
              keterangan: 'Izin dispensasi ujian CBT dicabut oleh Kepala Sekolah.',
            }))
          );
        } catch (_logErr) {}
      }
    } catch (kickErr) {
      console.warn('Gagal broadcast/jeda sesi saat mencabut dispensasi:', kickErr);
    }
  }

  return { data: { deletedIds: matchingIds }, error: null };
}

