import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../../services/supabaseClient';
import KopSurat from '../KopSurat';
import SignatureDisplay, { fetchLatestSignedSop } from './SignatureDisplay';
import Swal from 'sweetalert2';
import { Printer, ArrowLeft, Save, CheckCircle2 } from 'lucide-react';

export default function CbtBeritaAcaraPrint() {
  const { jadwalId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const filterRuangId = searchParams.get('ruangId') || '';
  const filterKelas = searchParams.get('kelas') || '';

  const [jadwal, setJadwal] = useState(null);
  const [filteredRuangNama, setFilteredRuangNama] = useState('');
  const [signedPengawas, setSignedPengawas] = useState(null);
  const [dataLembaga, setDataLembaga] = useState(null);
  const [panitiaData, setPanitiaData] = useState(null);
  const [sopData, setSopData] = useState(null);
  const [beritaAcara, setBeritaAcara] = useState(null);
  const [loading, setLoading] = useState(true);

  const [formData, setFormData] = useState({
    jumlah_terdaftar: 0,
    jumlah_hadir: 0,
    jumlah_tidak_hadir: 0,
    catatan_pelaksanaan: 'Ujian CBT berlangsung tertib, lancar, dan terkendali dengan pengawasan proctoring Edge AI.',
    tanda_tangan_pengawas: '',
  });

  useEffect(() => {
    fetchBeritaAcaraData();
  }, [jadwalId, filterRuangId, filterKelas]);

  const fetchBeritaAcaraData = async () => {
    try {
      setLoading(true);
      let baQuery = supabase
        .from('cbt_berita_acara')
        .select('*, pengawas:pengawas_guru_id(id, nama, nip)')
        .eq('jadwal_id', jadwalId);
      if (filterRuangId && filterRuangId !== 'semua') {
        baQuery = baQuery.eq('ruang_id', Number(filterRuangId));
      }

      const [jRes, lembagaRes, baListRes, panitiaRes, sesiRes, ruangRes] = await Promise.all([
        supabase
          .from('cbt_jadwal_ujian')
          .select(`
            *,
            data_kelas(id, nama_kelas),
            data_mapel(nama_mapel),
            data_ruang(nama_ruang),
            pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama, nip)
          `)
          .eq('id', jadwalId)
          .single(),
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        baQuery.order('id', { ascending: false }).limit(1),
        supabase
          .from('jabatan_guru')
          .select('guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, guru:guru_id(id, nama, nip)'),
        supabase
          .from('cbt_sesi_siswa')
          .select('id, siswa_id, status')
          .eq('jadwal_id', jadwalId),
        filterRuangId && filterRuangId !== 'semua'
          ? supabase.from('data_ruang').select('id, nama_ruang').eq('id', Number(filterRuangId)).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      setJadwal(jRes.data);
      setDataLembaga(lembagaRes.data);
      if (ruangRes?.data?.nama_ruang) {
        setFilteredRuangNama(ruangRes.data.nama_ruang);
      }

      // Pilih Berita Acara yang sesuai filter ruangan (prioritaskan yang sudah ada tanda tangan)
      const baRow = baListRes?.data?.[0] || null;
      if (baRow?.pengawas) {
        setSignedPengawas(baRow.pengawas);
      } else {
        setSignedPengawas(null);
      }

      const listGuruJabatan = panitiaRes.data || [];
      const foundKetua = listGuruJabatan.find(jg => {
        const jRoles = [jg.jabatan_utama, jg.jabatan_lain_1, jg.jabatan_lain_2, jg.jabatan_lain_3];
        return jRoles.some(r => (r || '').toLowerCase().includes('ketua panitia'));
      });
      if (foundKetua) {
        setPanitiaData({ ketua: foundKetua.guru });
      }

      const sop = await fetchLatestSignedSop(supabase, foundKetua?.guru?.id || null);
      setSopData(sop);

      // 3a. Hitung kehadiran sesuai filter Ruang & Kelas yang digunakan di halaman Pengawasan
      let { data: prData } = await supabase
        .from('cbt_peserta_ruang')
        .select(`
          id,
          siswa_id,
          ruang_id,
          data_siswa:siswa_id(id, status_keaktifan, kelas)
        `)
        .eq('jadwal_id', jadwalId);

      if (!prData || prData.length === 0) {
        const { data: latestPR } = await supabase
          .from('cbt_peserta_ruang')
          .select('jadwal_id')
          .order('id', { ascending: false })
          .limit(1);
        if (latestPR && latestPR.length > 0) {
          const { data: fbData } = await supabase
            .from('cbt_peserta_ruang')
            .select(`
              id,
              siswa_id,
              ruang_id,
              data_siswa:siswa_id(id, status_keaktifan, kelas)
            `)
            .eq('jadwal_id', latestPR[0].jadwal_id);
          if (fbData && fbData.length > 0) prData = fbData;
        }
      }

      let filteredSiswaIds = new Set();
      let totalSiswaFiltered = 0;

      const activePR = (prData || []).filter((p) => {
        if (!p.data_siswa) return false;
        if ((p.data_siswa.status_keaktifan || '').trim().toLowerCase() !== 'aktif') return false;
        if (p.data_siswa.kelas === 'Calon Siswa') return false;
        if (filterRuangId && filterRuangId !== 'semua' && String(p.ruang_id) !== String(filterRuangId)) {
          return false;
        }
        if (filterKelas && filterKelas !== 'semua' && String(p.data_siswa.kelas) !== String(filterKelas)) {
          return false;
        }
        return true;
      });

      if (activePR.length > 0 || (prData && prData.length > 0)) {
        activePR.forEach((p) => filteredSiswaIds.add(Number(p.siswa_id || p.data_siswa.id)));
        totalSiswaFiltered = filteredSiswaIds.size;
      } else {
        let qSiswa = supabase
          .from('data_siswa')
          .select('id, kelas')
          .eq('status_keaktifan', 'Aktif')
          .neq('kelas', 'Calon Siswa');
        if (filterKelas && filterKelas !== 'semua') {
          qSiswa = qSiswa.eq('kelas', filterKelas);
        } else if (jRes.data?.data_kelas?.nama_kelas) {
          qSiswa = qSiswa.eq('kelas', jRes.data.data_kelas.nama_kelas);
        }
        const { data: fallbackSiswa } = await qSiswa;
        (fallbackSiswa || []).forEach((s) => filteredSiswaIds.add(Number(s.id)));
        totalSiswaFiltered = filteredSiswaIds.size;
      }

      const sesiHadir = (sesiRes.data || []).filter((s) => {
        if (!['selesai', 'mengerjakan', 'dijeda'].includes(s.status)) return false;
        if (filteredSiswaIds.size > 0 && !filteredSiswaIds.has(Number(s.siswa_id))) return false;
        return true;
      }).length;
      const tdkHadir = Math.max(0, totalSiswaFiltered - sesiHadir);

      if (baRow) {
        setBeritaAcara(baRow);
        // Selalu gunakan hitungan realtime sesuai filter aktif (Ruang & Kelas)
        setFormData({
          jumlah_terdaftar: totalSiswaFiltered,
          jumlah_hadir: sesiHadir,
          jumlah_tidak_hadir: tdkHadir,
          catatan_pelaksanaan: baRow.catatan_pelaksanaan || formData.catatan_pelaksanaan,
          tanda_tangan_pengawas: baRow.tanda_tangan_pengawas || '',
        });
      } else {
        setFormData((prev) => ({
          ...prev,
          jumlah_terdaftar: totalSiswaFiltered,
          jumlah_hadir: sesiHadir,
          jumlah_tidak_hadir: tdkHadir,
        }));
      }
    } catch (err) {
      console.error('Error fetching berita acara data:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveBeritaAcara = async () => {
    try {
      const targetRuangId =
        filterRuangId && filterRuangId !== 'semua'
          ? Number(filterRuangId)
          : jadwal?.ruang_id || null;
      const titimangsa = `${dataLembaga?.kecamatan || 'Compreng'}, ${new Intl.DateTimeFormat(
        'id-ID',
        { day: 'numeric', month: 'long', year: 'numeric' }
      ).format(new Date())}`;

      const payload = {
        jadwal_id: Number(jadwalId),
        ruang_id: targetRuangId,
        pengawas_guru_id: signedPengawas?.id || beritaAcara?.pengawas_guru_id || jadwal?.pengawas_guru_id || null,
        jumlah_terdaftar: formData.jumlah_terdaftar,
        jumlah_hadir: formData.jumlah_hadir,
        jumlah_tidak_hadir: formData.jumlah_tidak_hadir,
        catatan_pelaksanaan: formData.catatan_pelaksanaan,
        tanda_tangan_pengawas: formData.tanda_tangan_pengawas || null,
        titimangsa,
      };

      if (beritaAcara?.id) {
        const { error } = await supabase.from('cbt_berita_acara').update(payload).eq('id', beritaAcara.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('cbt_berita_acara').insert([payload]);
        if (error) throw error;
      }

      Swal.fire({
        icon: 'success',
        title: 'Berita Acara Tersimpan',
        text: 'Data berita acara ujian CBT berhasil diperbarui.',
        timer: 1500,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire('Gagal Menyimpan', err.message, 'error');
    }
  };

  const formatDateIndonesia = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    const months = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  };

  const formattedDate = jadwal?.tanggal_ujian ? formatDateIndonesia(jadwal.tanggal_ujian) : '-';
  const jenisUjianStr = (jadwal?.jenis_ujian || sopData?.jenis_ujian || 'CBT').toUpperCase();
  const titimangsaTempat = sopData?.titimangsa_tempat || (dataLembaga?.kecamatan ? `Kec. ${dataLembaga.kecamatan}` : 'Compreng');
  const titimangsaTanggal = sopData?.titimangsa_tanggal || jadwal?.tanggal_ujian || new Date();

  if (loading) {
    return <div className="p-8 text-center text-gray-500 font-medium">Menyiapkan Berita Acara Ujian Resmi...</div>;
  }

  return (
    <div className="bg-gray-100 min-h-screen py-6 print:py-0 print:bg-white text-gray-900 font-serif leading-relaxed">
      {/* Floating Action Bar */}
      <div className="max-w-4xl mx-auto mb-4 px-4 flex justify-between items-center print:hidden font-sans">
        <button
          onClick={() => navigate('/cbt/jadwal')}
          className="flex items-center gap-1.5 px-4 py-2 bg-white text-gray-700 font-bold text-xs rounded-xl shadow border hover:bg-gray-50 transition"
        >
          <ArrowLeft size={16} /> Kembali ke Jadwal
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={handleSaveBeritaAcara}
            className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow transition"
          >
            <Save size={16} /> Simpan Catatan
          </button>
          <button
            onClick={() => window.print()}
            className="flex items-center gap-2 px-5 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-md transition"
          >
            <Printer size={16} /> Cetak / Unduh (PDF)
          </button>
        </div>
      </div>

      {/* Dokumen Standar A4 Cetak */}
      <div className="max-w-4xl mx-auto bg-white p-10 sm:p-14 shadow-lg rounded-2xl print:shadow-none print:rounded-none print:p-0 print:max-w-none">
        {/* Kop Surat Sekolah Resmi */}
        <KopSurat dataLembaga={dataLembaga} />

        {/* Judul Berita Acara */}
        <div className="text-center my-6 space-y-1">
          <h2 className="text-base font-black text-gray-900 uppercase tracking-wide underline">
            BERITA ACARA PELAKSANAAN UJIAN CBT
          </h2>
          <p className="text-xs font-bold text-gray-700 uppercase">
            PENILAIAN {jenisUjianStr} TAHUN AJARAN {panitiaData?.tahun_ajaran || '2025/2026'}
          </p>
        </div>

        {/* Pernyataan Pembuka */}
        <div className="space-y-4 text-xs font-sans text-justify text-gray-800 leading-relaxed">
          <p>
            Pada hari ini <strong>{jadwal?.hari || 'Senin'}</strong>, tanggal{' '}
            <strong>{formattedDate}</strong>, telah diselenggarakan Penilaian Berbasis Komputer ({jenisUjianStr}) untuk mata pelajaran yang tertera di bawah ini:
          </p>

          <div className="bg-gray-50/70 p-4 rounded-xl border border-gray-200 print:bg-transparent print:p-0 print:border-none space-y-1.5 font-medium">
            <div className="flex">
              <span className="w-48 font-bold">Mata Pelajaran</span>
              <span>: {jadwal?.data_mapel?.nama_mapel}</span>
            </div>
            <div className="flex">
              <span className="w-48 font-bold">Kelas / Rombel</span>
              <span>: {filterKelas && filterKelas !== 'semua' ? filterKelas : (jadwal?.data_kelas?.nama_kelas || 'Semua Kelas')}</span>
            </div>
            <div className="flex">
              <span className="w-48 font-bold">Ruang Pelaksanaan</span>
              <span>: {filteredRuangNama || jadwal?.data_ruang?.nama_ruang || 'Semua Ruangan'}</span>
            </div>
            <div className="flex">
              <span className="w-48 font-bold">Alokasi Waktu Ujian</span>
              <span>
                : {jadwal?.jam_mulai?.slice(0, 5)} s/d {jadwal?.jam_selesai?.slice(0, 5)} WIB ({jadwal?.durasi_menit} Menit)
              </span>
            </div>
            <div className="flex">
              <span className="w-48 font-bold">Pengawas Ruang</span>
              <span>: {signedPengawas?.nama || jadwal?.pengawas?.nama || jadwal?.pengawas?.nama_guru || '-'}</span>
            </div>
          </div>

          <p className="pt-2 font-bold">Statistik Kehadiran Peserta Didik:</p>
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 bg-gray-50 border rounded-xl text-center">
              <span className="text-[10px] text-gray-600 block uppercase font-bold">
                Jumlah Terdaftar
              </span>
              <span className="text-base font-black text-gray-900">
                {formData.jumlah_terdaftar} Siswa
              </span>
            </div>
            <div className="p-3 bg-gray-50 border rounded-xl text-center">
              <span className="text-[10px] text-gray-600 block uppercase font-bold">
                Jumlah Hadir
              </span>
              <span className="text-base font-black text-emerald-700">
                {formData.jumlah_hadir} Siswa
              </span>
            </div>
            <div className="p-3 bg-gray-50 border rounded-xl text-center">
              <span className="text-[10px] text-gray-600 block uppercase font-bold">
                Tidak Hadir
              </span>
              <span className="text-base font-black text-rose-700">
                {formData.jumlah_tidak_hadir} Siswa
              </span>
            </div>
          </div>

          {/* Catatan Pelaksanaan */}
          <div className="pt-2 space-y-1">
            <label className="font-bold block">
              Catatan Pelaksanaan Ujian (Insiden Khusus, Kendala Perangkat, Anomali AI Proctoring):
            </label>
            <textarea
              rows={3}
              value={formData.catatan_pelaksanaan}
              onChange={(e) => setFormData({ ...formData, catatan_pelaksanaan: e.target.value })}
              className="w-full text-xs border rounded-xl p-3 bg-gray-50/50 print:bg-transparent print:border-none print:p-0 print:resize-none outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          <p className="pt-2">
            Demikian Berita Acara Pelaksanaan Ujian ini dibuat dengan sesungguhnya dan ditandatangani oleh Pengawas Ruang bersama Ketua Panitia Ujian untuk dipergunakan sebagaimana mestinya.
          </p>
        </div>

        {/* Titimangsa & Tanda Tangan Resmi */}
        <div className="mt-12 flex justify-between items-start text-xs text-gray-900 font-sans break-inside-avoid">
          {/* Bawah Kiri: Pengawas Ruang Ujian (3b: Mengikuti siapa yang tanda tangan selesai ujian) */}
          <div className="text-center min-w-[200px]">
            <p className="font-bold">Pengawas Ruang Ujian,</p>
            <div className="h-20 flex items-center justify-center my-1">
              <SignatureDisplay
                src={formData.tanda_tangan_pengawas}
                alt="TTD Pengawas Ruang"
                className="max-h-16 max-w-[170px] object-contain"
                svgContainerClassName="h-16 max-w-[170px]"
                fallback={
                  <div className="border border-dashed border-gray-200 rounded p-2 text-[10px] text-gray-400">
                    (Tanda Tangan Pengawas)
                  </div>
                }
              />
            </div>
            <p className="font-bold underline uppercase">
              {signedPengawas?.nama || jadwal?.pengawas?.nama || jadwal?.pengawas?.nama_guru || '( ............................................ )'}
            </p>
            <p className="text-[11px] text-gray-600">
              {(signedPengawas?.nip || jadwal?.pengawas?.nip)
                ? `NIP. ${signedPengawas?.nip || jadwal?.pengawas?.nip}`
                : 'NIP. -'}
            </p>
          </div>

          {/* Bawah Kanan: Titimangsa + Ketua Panitia */}
          <div className="text-center min-w-[220px]">
            <p>
              {titimangsaTempat}, {formatDateIndonesia(titimangsaTanggal)}
            </p>
            <p className="font-bold mt-1">
              Mengetahui,<br />Ketua Panitia Ujian CBT,
            </p>
            <div className="h-20 flex items-center justify-center my-1">
              <SignatureDisplay
                src={sopData?.tanda_tangan_ketua}
                alt="TTD Ketua Panitia"
                className="max-h-16 max-w-[170px] object-contain"
                svgContainerClassName="h-16 max-w-[170px]"
                fallback={<div className="h-16" />}
              />
            </div>
            <p className="font-bold underline uppercase">
              {panitiaData?.ketua?.nama || '( ............................................ )'}
            </p>
            <p className="text-[11px] text-gray-600">
              {panitiaData?.ketua?.nip ? `NIP. ${panitiaData.ketua.nip}` : 'NIP. -'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
