import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Monitor,
  Laptop,
  Smartphone,
  Download,
  CheckCircle2,
  LogIn,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { usePwaInstall } from '../utils/pwaInstallManager';

function detectDeviceCategory() {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = navigator.userAgent || '';
  if (/CrOS/i.test(ua)) return 'chromebook';
  if (/Android/i.test(ua)) return 'mobile-android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'mobile-ios';
  if (/Windows/i.test(ua)) return 'windows';
  return 'other';
}

export default function DownloadAplikasi() {
  const { canPromptInstall, isInstalled, promptInstall } = usePwaInstall();
  const [activePromptKey, setActivePromptKey] = useState(null);
  const deviceCategory = useMemo(() => detectDeviceCategory(), []);

  const loggedInRole = useMemo(() => {
    if (typeof window === 'undefined') return null;
    if (localStorage.getItem('user_guru')) return 'guru';
    if (localStorage.getItem('user_siswa')) return 'siswa';
    return null;
  }, []);

  const showInstallGuide = (target) => {
    if (target === 'windows') {
      Swal.fire({
        icon: 'info',
        title: 'Cara Install PWA di Windows',
        html: `
          <div class="text-left text-xs text-gray-600 space-y-2.5 leading-relaxed">
            <p>Untuk memasang <b>SIAKAD SMP IT HM</b> di Windows melalui <b>Google Chrome</b> (atau Microsoft Edge):</p>
            <ol class="list-decimal pl-5 space-y-1.5">
              <li>Pastikan halaman ini dibuka menggunakan <b>Google Chrome</b> atau <b>Microsoft Edge</b>.</li>
              <li>Klik ikon <b>Install</b> (ikon layar komputer dengan panah unduh) di ujung kanan kolom alamat (address bar) Chrome.</li>
              <li>Atau klik menu titik tiga (<b>⋮</b>) di pojok kanan atas Chrome &rarr; pilih <b>Transmisikan, simpan, dan bagikan</b> (<i>Cast, save, and share</i>) &rarr; klik <b>Instal halaman sebagai aplikasi</b>.</li>
              <li>Klik <b>Instal</b>, maka shortcut berlogo resmi sekolah akan langsung muncul di Desktop &amp; Start Menu Windows.</li>
            </ol>
            <div class="bg-blue-50 border border-blue-200 rounded-lg p-2.5 text-[11px] text-blue-900">
              Jika opsi Install tidak muncul, kemungkinan aplikasi sudah terpasang di perangkat ini (silakan cek Desktop / Start Menu atau klik ikon <b>Buka di aplikasi</b> di address bar Chrome).
            </div>
          </div>
        `,
        confirmButtonText: 'Mengerti',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    if (target === 'chromebook') {
      Swal.fire({
        icon: 'info',
        title: 'Cara Install Aplikasi di Chromebook',
        html: `
          <div class="text-left text-xs text-gray-600 space-y-2.5 leading-relaxed">
            <p>Untuk memasang <b>SIAKAD SMP IT HM</b> di <b>Chromebook (ChromeOS)</b>:</p>
            <ol class="list-decimal pl-5 space-y-1.5">
              <li>Buka halaman ini di browser <b>Google Chrome</b> pada Chromebook.</li>
              <li>Klik ikon <b>Install</b> di ujung kanan address bar, atau klik menu titik tiga (<b>⋮</b>) &rarr; <b>Simpan dan bagikan</b> &rarr; <b>Instal halaman sebagai aplikasi</b>.</li>
              <li>Aplikasi otomatis masuk ke <b>Launcher</b> dan dapat disematkan (<i>Pin</i>) ke <b>Shelf</b> bagian bawah layar.</li>
            </ol>
            <div class="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 text-[11px] text-emerald-900">
              <b>Untuk Admin Chromebook Sekolah:</b> Dapat juga dipasang serentak melalui <i>Google Admin Console &rarr; Devices &rarr; Chrome &rarr; Apps &amp; extensions &rarr; Add by URL</i> (<code>https://smpithm.sch.id</code>).
            </div>
          </div>
        `,
        confirmButtonText: 'Mengerti',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    // target === 'hp'
    const isIos = deviceCategory === 'mobile-ios';
    Swal.fire({
      icon: 'info',
      title: isIos ? 'Cara Install PWA di iPhone / iPad' : 'Cara Install PWA di HP',
      html: isIos
        ? `
          <div class="text-left text-xs text-gray-600 space-y-2.5 leading-relaxed">
            <p>Untuk memasang <b>SIAKAD SMP IT HM</b> di iPhone / iPad melalui <b>Safari</b>:</p>
            <ol class="list-decimal pl-5 space-y-1.5">
              <li>Pastikan halaman ini dibuka menggunakan browser <b>Safari</b>.</li>
              <li>Ketuk tombol <b>Bagikan (Share)</b> di bilah bawah/atas Safari.</li>
              <li>Geser ke bawah lalu pilih <b>Tambahkan ke Layar Utama (Add to Home Screen)</b>.</li>
              <li>Ketuk <b>Tambah (Add)</b> di pojok kanan atas.</li>
            </ol>
          </div>
        `
        : `
          <div class="text-left text-xs text-gray-600 space-y-2.5 leading-relaxed">
            <p><b>Pada HP Android (Google Chrome):</b></p>
            <ol class="list-decimal pl-5 space-y-1">
              <li>Ketuk menu titik tiga (<b>⋮</b>) di pojok kanan atas Chrome.</li>
              <li>Pilih <b>Tambahkan ke layar utama</b> (<i>Add to Home screen</i>) atau <b>Instal aplikasi</b>.</li>
              <li>Ketuk <b>Instal</b> untuk menambahkan ikon ke layar utama HP.</li>
            </ol>
            <p class="pt-1"><b>Pada iPhone / iPad (Safari):</b></p>
            <ol class="list-decimal pl-5 space-y-1">
              <li>Ketuk tombol <b>Bagikan (Share)</b> &rarr; pilih <b>Tambahkan ke Layar Utama</b> &rarr; ketuk <b>Tambah</b>.</li>
            </ol>
          </div>
        `,
      confirmButtonText: 'Mengerti',
      confirmButtonColor: '#1E257F',
    });
  };

  const handleInstallPwa = async (targetKey) => {
    if (isInstalled) {
      Swal.fire({
        icon: 'success',
        title: 'Aplikasi Sudah Terpasang',
        text: 'Anda saat ini sudah membuka SIAKAD SMP IT HM melalui jendela aplikasi terinstal.',
        confirmButtonText: 'Oke',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    if (canPromptInstall) {
      setActivePromptKey(targetKey);
      try {
        const res = await promptInstall();
        if (res.status === 'accepted') {
          Swal.fire({
            icon: 'success',
            title: 'Aplikasi Sedang Diinstal',
            text: 'SIAKAD SMP IT HM sedang dipasang ke perangkat Anda dan akan langsung tampil dengan logo resmi sekolah.',
            timer: 2600,
            showConfirmButton: false,
          });
        }
      } finally {
        setActivePromptKey(null);
      }
      return;
    }

    showInstallGuide(targetKey);
  };

  const installOptions = [
    {
      key: 'windows',
      title: 'Install PWA di Windows',
      subtitle: 'PC & Laptop Windows (Google Chrome / Edge)',
      description:
        'Buka SIAKAD sebagai aplikasi desktop mandiri di Desktop & Start Menu Windows. Langsung masuk ke halaman Login dan otomatis ter-update setiap ada pembaruan.',
      buttonText: 'Install PWA Windows',
      icon: Monitor,
      iconWrapClass: 'bg-[#ECEEFF] text-[#1E257F] border-indigo-200',
      buttonClass: 'bg-[#1E257F] hover:bg-blue-900 text-white',
      recommended: deviceCategory === 'windows',
      type: 'pwa',
    },
    {
      key: 'chromebook',
      title: 'Install di Chromebook',
      subtitle: 'Perangkat ChromeOS (Siswa & Lab Sekolah)',
      description:
        'Pasang aplikasi resmi sekolah langsung ke Launcher dan Shelf Chromebook. Ringan untuk pembelajaran maupun ujian CBT serta mendukung instalasi massal via Admin Console.',
      buttonText: 'Install di Chromebook',
      icon: Laptop,
      iconWrapClass: 'bg-cyan-50 text-cyan-700 border-cyan-200',
      buttonClass: 'bg-cyan-700 hover:bg-cyan-800 text-white',
      recommended: deviceCategory === 'chromebook',
      type: 'pwa',
    },
    {
      key: 'hp',
      title: 'Install PWA di HP',
      subtitle: 'Android (Chrome) & iPhone / iPad (Safari)',
      description:
        'Akses cepat dari layar utama HP tanpa perlu mengunduh berkas besar. Tampilan penuh seperti aplikasi dan selalu otomatis mengikuti versi terbaru dari server.',
      buttonText: 'Install PWA di HP',
      icon: Smartphone,
      iconWrapClass: 'bg-violet-50 text-violet-700 border-violet-200',
      buttonClass: 'bg-violet-700 hover:bg-violet-800 text-white',
      recommended: deviceCategory === 'mobile-ios',
      type: 'pwa',
    },
    {
      key: 'apk',
      title: 'Download APK Android',
      subtitle: 'Aplikasi Native Android (SMP-IT-HM.apk)',
      description:
        'Unduh berkas installer aplikasi Android native SMP IT HM untuk pengalaman maksimal di HP Android, lengkap dengan fitur CBT, presensi, dan pembaruan otomatis.',
      buttonText: 'Download APK',
      icon: Download,
      iconWrapClass: 'bg-[#F2FBEB] text-emerald-700 border-emerald-200',
      buttonClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
      recommended: deviceCategory === 'mobile-android',
      type: 'apk',
      href: '/SMP-IT-HM.apk',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FA] text-gray-800 font-sans">
      {/* Sticky Header */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-gray-200 px-4 sm:px-6 py-3.5">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/"
              className="p-2 rounded-xl text-gray-600 hover:bg-gray-100 hover:text-[#1E257F] transition shrink-0"
              title="Kembali ke Beranda"
              aria-label="Kembali ke Beranda"
            >
              <ArrowLeft size={20} />
            </Link>
            <img
              src="/icons/smpithm-logo-192.png"
              alt="Logo SMP IT Hidayatul Mubtadi-ien"
              className="w-9 h-9 object-contain shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-[#1E257F] leading-tight truncate">
                Download &amp; Install Aplikasi
              </h1>
              <p className="text-[11px] sm:text-xs text-gray-500 truncate">
                SMP IT Hidayatul Mubtadi-ien
              </p>
            </div>
          </div>

          <Link
            to={
              loggedInRole === 'guru'
                ? '/dashboard-guru'
                : loggedInRole === 'siswa'
                  ? '/dashboard-siswa'
                  : '/login-siswa'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1E257F] hover:bg-blue-900 text-white text-xs font-bold shadow-xs transition shrink-0"
          >
            <LogIn size={14} aria-hidden="true" />
            <span>{loggedInRole ? 'Buka Dashboard' : 'Masuk SIAKAD'}</span>
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        {/* Intro Card */}
        <section className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-6">
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-[#F8F9FA] border border-gray-200 flex items-center justify-center p-3 shrink-0 shadow-2xs">
            <img
              src="/icons/smpithm-logo-512.png"
              alt="Logo Original SMP IT Hidayatul Mubtadi-ien"
              className="w-full h-full object-contain"
            />
          </div>
          <div className="text-center sm:text-left space-y-2 flex-1">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#ECEEFF] text-[#1E257F] text-[11px] font-bold">
              <ShieldCheck size={13} aria-hidden="true" />
              <span>Aplikasi Resmi SIAKAD &amp; CBT Sekolah</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-gray-900">
              Pasang SIAKAD SMP IT HM di Perangkat Anda
            </h2>
            <p className="text-xs sm:text-sm text-gray-600 leading-relaxed max-w-2xl">
              Pilih metode instalasi sesuai perangkat yang digunakan. Versi PWA langsung terbuka ke halaman{' '}
              <strong>Login</strong> dalam jendela aplikasi mandiri dan selalu otomatis mengikuti pembaruan terbaru.
            </p>
            {isInstalled && (
              <div className="inline-flex items-center gap-1.5 mt-1 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                <CheckCircle2 size={14} aria-hidden="true" />
                <span>Aplikasi PWA sudah terpasang dan sedang berjalan di perangkat ini.</span>
              </div>
            )}
          </div>
        </section>

        {/* 4 Pilihan Install / Download */}
        <section aria-label="Pilihan Instalasi dan Unduhan Aplikasi" className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {installOptions.map((opt) => {
            const Icon = opt.icon;
            const isBusy = activePromptKey === opt.key;
            return (
              <div
                key={opt.key}
                className={`bg-white rounded-2xl border shadow-sm p-6 flex flex-col justify-between gap-5 transition hover:shadow-md ${
                  opt.recommended ? 'border-[#1E257F]/40 ring-1 ring-[#1E257F]/15' : 'border-gray-200'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className={`w-12 h-12 rounded-xl border flex items-center justify-center shrink-0 ${opt.iconWrapClass}`}>
                      <Icon size={24} aria-hidden="true" />
                    </div>
                    {opt.recommended && (
                      <span className="px-2.5 py-1 rounded-full bg-[#F2FBEB] text-emerald-800 border border-emerald-200 text-[10.5px] font-extrabold">
                        Sesuai Perangkat Anda
                      </span>
                    )}
                  </div>

                  <div>
                    <h3 className="text-base font-extrabold text-gray-900">{opt.title}</h3>
                    <p className="text-xs font-semibold text-gray-500 mt-0.5">{opt.subtitle}</p>
                  </div>

                  <p className="text-xs sm:text-sm text-gray-600 leading-relaxed">{opt.description}</p>
                </div>

                {opt.type === 'apk' ? (
                  <a
                    href={opt.href}
                    download="SMP-IT-HM.apk"
                    className={`w-full py-3 px-4 rounded-xl font-bold text-xs sm:text-sm shadow-sm transition flex items-center justify-center gap-2 ${opt.buttonClass}`}
                  >
                    <Download size={16} aria-hidden="true" />
                    <span>{opt.buttonText}</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleInstallPwa(opt.key)}
                    disabled={isBusy}
                    className={`w-full py-3 px-4 rounded-xl font-bold text-xs sm:text-sm shadow-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${opt.buttonClass}`}
                  >
                    {isBusy ? (
                      <RefreshCw size={16} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <Icon size={16} aria-hidden="true" />
                    )}
                    <span>{isBusy ? 'Menyiapkan Instalasi...' : opt.buttonText}</span>
                  </button>
                )}
              </div>
            );
          })}
        </section>

        {/* Catatan Singkat */}
        <section className="bg-white rounded-2xl border border-gray-200 p-4 sm:p-5 text-xs text-gray-600 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            Gunakan browser <strong>Google Chrome</strong> (Windows, Chromebook, Android) atau{' '}
            <strong>Safari</strong> (iPhone/iPad) untuk proses instalasi PWA terbaik.
          </span>
          <Link to="/" className="text-[#1E257F] font-bold hover:underline shrink-0">
            &larr; Kembali ke Beranda
          </Link>
        </section>
      </main>
    </div>
  );
}
