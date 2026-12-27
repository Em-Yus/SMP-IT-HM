import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import MainLayout from './layouts/MainLayout';
import LandingPage from './pages/LandingPage';
import LoginGuru from './pages/LoginGuru';
import DashboardGuru from './pages/DashboardGuru';
import VerifikasiPPDB from './pages/VerifikasiPPDB';
import VerifikasiPendaftaranGuru from './pages/VerifikasiPendaftaranGuru';
import MenungguVerifikasiSPMB from './pages/MenungguVerifikasiSPMB';
import MenungguVerifikasiGuru from './pages/MenungguVerifikasiGuru';
import DataSiswa from './pages/DataSiswa';
import DataSiswaNonaktif from './pages/DataSiswaNonaktif';
import VerValDapoSis from './pages/VerValDapoSis';
import DataPegawai from './pages/DataPegawai';
import DataPegawaiNonaktif from './pages/DataPegawaiNonaktif';
import DataKelas from './pages/DataKelas';
import DataJabatan from './pages/DataJabatan';
import DataLembaga from './pages/DataLembaga';
import DataRuang from './pages/DataRuang';
import MasterJam from './pages/MasterJam';
import MasterJamPresensi from './pages/MasterJamPresensi';
import MataPelajaran from './pages/MataPelajaran';
import DataSurat from './pages/DataSurat';
import JadwalGuru from './pages/JadwalGuru';
import PresensiGuru from './pages/PresensiGuru';
import PresensiSiswa from './pages/PresensiSiswa';
import InputNilai from './pages/InputNilai';
import LegerNilai from './pages/LegerNilai';
import RaporGuru from './pages/RaporGuru';
import KartuSampulRapor from './pages/KartuSampulRapor';
import CatatanWali from './pages/CatatanWali';
import TagihanSiswa from './pages/TagihanSiswa';
import CetakSuratTagihan from './pages/CetakSuratTagihan';
import SuratKepsek from './pages/SuratKepsek';
import SuratKesiswaan from './pages/SuratKesiswaan';
import CmsBeranda from './pages/CmsBeranda';
import CmsGaleri from './pages/CmsGaleri';
import CmsPengumuman from './pages/CmsPengumuman';
import StatistikPlatform from './pages/StatistikPlatform';
import Prestasi from './pages/Prestasi';
import Ekstrakurikuler from './pages/Ekstrakurikuler';
import Kokurikuler from './pages/Kokurikuler';
import GaleriPage from './pages/GaleriPage';
import PendaftaranSiswa from './pages/PendaftaranSiswa';
import PendaftaranGuru from './pages/PendaftaranGuru';
import DownloadAplikasi from './pages/DownloadAplikasi';
import KartuSiswa from './pages/KartuSiswa';
import TujuanPembelajaran from './pages/TujuanPembelajaran';
import KelasMengaji from './pages/KelasMengaji';
import CetakPresensiMengaji from './pages/CetakPresensiMengaji';
import InputBiayaPengembanganMutu from './pages/InputBiayaPengembanganMutu';
import InputPemasukanLainnya from './pages/InputPemasukanLainnya';
import Pengeluaran from './pages/Pengeluaran';
import RekapKeuangan from './pages/RekapKeuangan';
import ProfilGuru from './pages/ProfilGuru';
import MasterJamGuru from './pages/MasterJamGuru';
import CetakQrPresensiGuru from './pages/CetakQrPresensiGuru';
import RekapHonorGuru from './pages/RekapHonorGuru';

// Portal Siswa
import SiswaLayout from './layouts/SiswaLayout';
import LoginSiswa from './pages/LoginSiswa';
import DashboardSiswa from './pages/DashboardSiswa';
import ProfilSiswa from './pages/ProfilSiswa';
import JadwalPelajaranSiswa from './pages/JadwalPelajaranSiswa';
import PresensiSaya from './pages/PresensiSaya';
import MengajiSiswa from './pages/MengajiSiswa';
import NilaiSiswa from './pages/NilaiSiswa';
import RaporSiswa from './pages/RaporSiswa';
import KeuanganSiswa from './pages/KeuanganSiswa';
import PrestasiEkskulSiswa from './pages/PrestasiEkskulSiswa';
import PengumumanSiswa from './pages/PengumumanSiswa';

// Global
import UnderConstruction from './pages/UnderConstruction';
import DataPeriodik from './pages/DataPeriodik';

// Modul CBT (Computer-Based Test)
import CbtSkPanitia from './pages/cbt/CbtSkPanitia';
import CbtProgramKerja from './pages/cbt/CbtProgramKerja';
import CbtPaketSoal from './pages/cbt/CbtPaketSoal';
import CbtTataTertibPengawas from './pages/cbt/CbtTataTertibPengawas';
import CbtTataTertibGuru from './pages/cbt/CbtTataTertibGuru';
import CbtSopUjian from './pages/cbt/CbtSopUjian';
import CbtJadwalUjian from './pages/cbt/CbtJadwalUjian';
import CbtBankSoal from './pages/cbt/CbtBankSoal';
import CbtKisiKisi from './pages/cbt/CbtKisiKisi';
import CbtRuangPeserta from './pages/cbt/CbtRuangPeserta';
import CbtPengaturanUjian from './pages/cbt/CbtPengaturanUjian';
import CbtRuangPengawas from './pages/cbt/CbtRuangPengawas';
import CbtLegerNilai from './pages/cbt/CbtLegerNilai';
import CbtDaftarRemedial from './pages/cbt/CbtDaftarRemedial';
import CbtUjianSiswa from './pages/cbt/CbtUjianSiswa';
import CbtJadwalSiswa from './pages/cbt/CbtJadwalSiswa';
import CbtDaftarHadirPrint from './components/cbt/CbtDaftarHadirPrint';
import CbtBeritaAcaraPrint from './components/cbt/CbtBeritaAcaraPrint';
import CbtKisiKisiSiswa from './pages/cbt/CbtKisiKisiSiswa';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Rute Utama & Login */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/download" element={<DownloadAplikasi />} />
        <Route path="/install" element={<Navigate to="/download" replace />} />
        <Route path="/galeri" element={<GaleriPage />} />
        <Route path="/pendaftaran-siswa" element={<PendaftaranSiswa />} />
        <Route path="/pendaftaran-guru" element={<PendaftaranGuru />} />
        <Route path="/login-guru" element={<LoginGuru />} />
        <Route path="/login-siswa" element={<LoginSiswa />} />

        {/* Rute Utama dengan MainLayout (Untuk Pegawai/Guru/Admin) */}
        <Route element={<MainLayout />}>
          <Route path="/" element={<DashboardGuru />} />
          <Route path="/profil-guru" element={<ProfilGuru />} />
          <Route path="/dashboard-guru" element={<DashboardGuru />} />
          <Route path="/verifikasi-ppdb" element={<VerifikasiPPDB />} />
          <Route path="/verifikasi-guru" element={<VerifikasiPendaftaranGuru />} />
          <Route path="/data-siswa" element={<DataSiswa />} />
          <Route path="/verval-daposis" element={<VerValDapoSis />} />
          <Route path="/verval-dapodik" element={<VerValDapoSis />} />
          <Route path="/siswa-nonaktif" element={<DataSiswaNonaktif />} />
          <Route path="/data-pegawai" element={<DataPegawai />} />
          <Route path="/pegawai-nonaktif" element={<DataPegawaiNonaktif />} />
          <Route path="/data-jabatan" element={<DataJabatan />} />
          <Route path="/data-lembaga" element={<DataLembaga />} />
          <Route path="/data-ruang" element={<DataRuang />} />
          <Route path="/master-jam" element={<MasterJam />} />
          <Route path="/master-jam-presensi" element={<MasterJamPresensi />} />
          <Route path="/master-data-presensi" element={<MasterJamPresensi />} />
          <Route path="/master-presensi" element={<MasterJamPresensi />} />
          <Route path="/data-kelas" element={<DataKelas />} />
          <Route path="/mata-pelajaran" element={<MataPelajaran />} />
          <Route path="/data-surat" element={<DataSurat />} />
          <Route path="/jadwal-guru" element={<JadwalGuru />} />
          <Route path="/presensi-guru" element={<PresensiGuru />} />
          <Route path="/input-nilai" element={<InputNilai />} />
          <Route path="/leger-nilai" element={<LegerNilai />} />
          <Route path="/catatan-wali" element={<CatatanWali />} />
          <Route path="/rapor-guru" element={<RaporGuru />} />
          <Route path="/kartu-sampul-rapor" element={<KartuSampulRapor />} />
          <Route path="/tagihan-siswa" element={<TagihanSiswa />} />
          <Route path="/cetak-surat-tagihan" element={<CetakSuratTagihan />} />
          <Route path="/surat-tagihan" element={<CetakSuratTagihan />} />
          <Route path="/rekap-bayar" element={<Navigate to="/rekap-keuangan" replace />} />
          <Route path="/pemasukan-lainnya" element={<InputPemasukanLainnya />} />
          <Route path="/pengeluaran" element={<Pengeluaran />} />
          <Route path="/rekap-keuangan" element={<RekapKeuangan />} />
          <Route path="/surat-kepsek" element={<UnderConstruction />} />
          <Route path="/surat-kesiswaan" element={<SuratKesiswaan />} />
          <Route path="/input-biaya-pengembangan-mutu" element={<InputBiayaPengembanganMutu />} />
          <Route path="/master-jam-guru" element={<MasterJamGuru />} />
          <Route path="/cetak-qr-presensi-guru" element={<CetakQrPresensiGuru />} />
          <Route path="/rekap-honor-guru" element={<RekapHonorGuru />} />
          
          {/* CMS & Publikasi */}
          <Route path="/cms-beranda" element={<CmsBeranda />} />
          <Route path="/cms-galeri" element={<CmsGaleri />} />
          <Route path="/cms-pengumuman" element={<CmsPengumuman />} />
          <Route path="/statistik-platform" element={<StatistikPlatform />} />
          
          {/* Menu Tambahan (Pengembangan) */}
          <Route path="/data-periodik-siswa" element={<DataPeriodik />} />
          <Route path="/tujuan-pembelajaran" element={<TujuanPembelajaran />} />
          <Route path="/ekstrakurikuler" element={<Ekstrakurikuler />} />
          <Route path="/kokurikuler" element={<Kokurikuler />} />
          <Route path="/kelas-mengaji" element={<KelasMengaji />} />
          <Route path="/kelas-mengaji/cetak-presensi" element={<CetakPresensiMengaji />} />
          <Route path="/presensi-mengaji" element={<UnderConstruction />} />
          <Route path="/presensi-siswa" element={<PresensiSiswa />} />
          <Route path="/prestasi" element={<Prestasi />} />
          <Route path="/kartu-siswa" element={<KartuSiswa />} />
          {/* Menu CBT (Computer-Based Test) */}
          <Route path="/cbt/sk-panitia" element={<CbtSkPanitia />} />
          <Route path="/cbt/program-kerja" element={<CbtProgramKerja />} />
          <Route path="/cbt/paket-soal" element={<CbtPaketSoal />} />
          <Route path="/cbt/tata-tertib-pengawas" element={<CbtTataTertibPengawas />} />
          <Route path="/cbt/tata-tertib-ujian" element={<CbtTataTertibGuru />} />
          <Route path="/cbt/sop-ujian" element={<CbtSopUjian />} />
          <Route path="/cbt/jadwal" element={<CbtJadwalUjian />} />
          <Route path="/cbt/bank-soal" element={<CbtBankSoal />} />
          <Route path="/cbt/kisi-kisi" element={<CbtKisiKisi />} />
          <Route path="/cbt/ruang-peserta" element={<CbtRuangPeserta />} />
          <Route path="/cbt/pengaturan-ujian" element={<CbtPengaturanUjian />} />
          <Route path="/cbt/pengawas/:jadwalId" element={<CbtRuangPengawas />} />
          <Route path="/cbt/nilai/:jadwalId" element={<CbtLegerNilai />} />
          <Route path="/cbt/remedial" element={<CbtDaftarRemedial />} />

          <Route path="*" element={<UnderConstruction />} />
        </Route>

        {/* Rute Standalone Dokumen Cetak CBT */}
        <Route path="/cbt/cetak/hadir-peserta/:jadwalId" element={<CbtDaftarHadirPrint type="peserta" />} />
        <Route path="/cbt/cetak/hadir-pengawas/:jadwalId" element={<CbtDaftarHadirPrint type="pengawas" />} />
        <Route path="/cbt/cetak/berita-acara/:jadwalId" element={<CbtBeritaAcaraPrint />} />

        {/* Klien Ujian Siswa (Layar Penuh Tanpa Sidebar) */}
        <Route path="/cbt/ujian/:jadwalId" element={<CbtUjianSiswa />} />

        {/* Halaman Menunggu Verifikasi SPMB (Calon Siswa) & Guru */}
        <Route path="/menunggu-verifikasi-spmb" element={<MenungguVerifikasiSPMB />} />
        <Route path="/menunggu-verifikasi-guru" element={<MenungguVerifikasiGuru />} />

        {/* Rute Utama dengan SiswaLayout (Untuk Siswa) */}
        <Route element={<SiswaLayout />}>
          <Route path="/dashboard-siswa" element={<DashboardSiswa />} />
          <Route path="/verifikasi-ppdb-osis" element={<VerifikasiPPDB />} />
          <Route path="/profil-siswa" element={<ProfilSiswa />} />
          <Route path="/cbt/jadwal-siswa" element={<CbtJadwalSiswa />} />
          <Route path="/cbt-jadwal-siswa" element={<CbtJadwalSiswa />} />
          <Route path="/cbt/kisi-kisi-siswa" element={<CbtKisiKisiSiswa />} />
          <Route path="/jadwal-pelajaran-siswa" element={<JadwalPelajaranSiswa />} />
          <Route path="/presensi-saya" element={<PresensiSaya />} />
          <Route path="/mengaji-siswa" element={<MengajiSiswa />} />
          <Route path="/nilai-siswa" element={<NilaiSiswa />} />
          <Route path="/rapor-siswa" element={<RaporSiswa />} />
          <Route path="/tagihan-saya" element={<KeuanganSiswa />} />
          <Route path="/prestasi-ekskul-siswa" element={<PrestasiEkskulSiswa />} />
          <Route path="/pengumuman-siswa" element={<PengumumanSiswa />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
