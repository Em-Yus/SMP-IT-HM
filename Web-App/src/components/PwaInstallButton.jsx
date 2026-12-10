import { useState } from 'react';
import { MonitorDown } from 'lucide-react';
import Swal from 'sweetalert2';
import { usePwaInstall } from '../utils/pwaInstallManager';

export default function PwaInstallButton({
  variant = 'login',
  isScrolled = false,
  className = '',
  label = 'Install Aplikasi',
  onAfterClick,
}) {
  const { canPromptInstall, isInstalled, promptInstall } = usePwaInstall();
  const [isPrompting, setIsPrompting] = useState(false);

  // Otomatis sembunyikan bila aplikasi sudah dibuka dari jendela aplikasi terinstal (standalone)
  if (isInstalled) return null;

  const handleClick = async () => {
    if (typeof onAfterClick === 'function') onAfterClick();

    if (canPromptInstall) {
      setIsPrompting(true);
      try {
        const res = await promptInstall();
        if (res.status === 'accepted') {
          Swal.fire({
            icon: 'success',
            title: 'Aplikasi Sedang Diinstal',
            text: 'SIAKAD SMP IT HM akan muncul di Desktop / Start Menu (Windows) atau Launcher / Shelf (Chromebook) perangkat Anda.',
            timer: 2600,
            showConfirmButton: false,
          });
        }
      } finally {
        setIsPrompting(false);
      }
      return;
    }

    // Panduan ringkas bila prompt browser belum tersedia (mis. sudah terinstal di Chrome / beda browser)
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isIos = /iPad|iPhone|iPod/i.test(ua);
    const guideHtml = isIos
      ? `
        <div class="text-left text-xs text-gray-600 space-y-2 leading-relaxed">
          <p>Untuk memasang aplikasi di perangkat iOS/iPadOS melalui Safari:</p>
          <ol class="list-decimal pl-5 space-y-1">
            <li>Tekan tombol <b>Bagikan (Share)</b> di bilah bawah/atas Safari.</li>
            <li>Pilih <b>Tambahkan ke Layar Utama (Add to Home Screen)</b>.</li>
            <li>Tekan <b>Tambah (Add)</b> di pojok kanan atas.</li>
          </ol>
        </div>
      `
      : `
        <div class="text-left text-xs text-gray-600 space-y-2.5 leading-relaxed">
          <p>Untuk memasang <b>SIAKAD SMP IT HM</b> di <b>Windows</b> atau <b>Chromebook</b> melalui <b>Google Chrome</b> (atau Microsoft Edge):</p>
          <ol class="list-decimal pl-5 space-y-1.5">
            <li>Klik ikon <b>Install</b> (ikon layar komputer dengan panah unduh) di ujung kanan kolom alamat (address bar) Chrome.</li>
            <li>Atau klik menu titik tiga (<b>⋮</b>) di pojok kanan atas Chrome &rarr; pilih <b>Transmisikan, simpan, dan bagikan</b> (<i>Cast, save, and share</i>) &rarr; klik <b>Instal halaman sebagai aplikasi</b>.</li>
            <li>Klik <b>Instal</b>, maka ikon shortcut akan otomatis muncul di Desktop &amp; Start Menu Windows atau Launcher / Shelf Chromebook.</li>
          </ol>
          <div class="bg-blue-50 border border-blue-200 rounded-lg p-2.5 text-[11px] text-blue-900">
            Jika menu Install tidak muncul, kemungkinan aplikasi sudah terpasang di perangkat ini (silakan cek Desktop / Start Menu / Launcher atau klik ikon <b>Buka di aplikasi</b> di address bar Chrome).
          </div>
        </div>
      `;

    Swal.fire({
      icon: 'info',
      title: 'Cara Install Aplikasi di Perangkat',
      html: guideHtml,
      confirmButtonText: 'Mengerti',
      confirmButtonColor: '#1E257F',
    });
  };

  if (variant === 'navbar') {
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={isPrompting}
        title="Install SIAKAD SMP IT HM sebagai aplikasi Windows / Chromebook"
        className={`px-4 py-2 rounded-full font-bold transition transform hover:scale-105 shadow-sm text-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
          isScrolled
            ? 'bg-indigo-50 hover:bg-indigo-100 text-[#1E257F] border border-indigo-200'
            : 'bg-white/15 hover:bg-white/25 text-white border border-white/35 backdrop-blur-xs'
        } ${className}`}
      >
        <MonitorDown size={15} aria-hidden="true" />
        <span>{isPrompting ? 'Memproses...' : label}</span>
      </button>
    );
  }

  if (variant === 'mobile-menu') {
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={isPrompting}
        className={`w-full flex items-center justify-center gap-2 bg-indigo-50 hover:bg-indigo-100 text-[#1E257F] border border-indigo-200 py-2.5 rounded-lg font-bold text-sm transition cursor-pointer disabled:opacity-60 ${className}`}
      >
        <MonitorDown size={16} aria-hidden="true" />
        <span>{isPrompting ? 'Memproses...' : label}</span>
      </button>
    );
  }

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={isPrompting}
        title="Install SIAKAD SMP IT HM sebagai aplikasi Windows / Chromebook"
        className={`w-full flex items-center justify-center gap-2 bg-indigo-50 hover:bg-indigo-100 text-primary border border-indigo-200 py-2 px-3 rounded-lg transition font-semibold text-xs cursor-pointer disabled:opacity-60 print:hidden ${className}`}
      >
        <MonitorDown size={15} aria-hidden="true" />
        <span>{isPrompting ? 'Memproses...' : label}</span>
      </button>
    );
  }

  // Default: variant === 'login'
  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={isPrompting}
      title="Install SIAKAD SMP IT HM di Windows / Chromebook melalui Chrome"
      className={`w-full flex items-center justify-center gap-2 bg-indigo-50/80 hover:bg-indigo-100 text-primary border border-indigo-200 py-2.5 px-4 rounded-xl font-semibold text-xs sm:text-sm transition cursor-pointer disabled:opacity-60 ${className}`}
    >
      <MonitorDown size={16} aria-hidden="true" />
      <span>{isPrompting ? 'Menyiapkan Instalasi...' : label}</span>
    </button>
  );
}
