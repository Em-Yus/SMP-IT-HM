import { useEffect, useRef } from 'react';

/**
 * Mengukur tinggi Sticky Page Header secara dinamis (termasuk saat wrap di layar kecil)
 * lalu menyimpannya ke CSS custom property `--page-header-h` pada root dokumen
 * agar `.sticky-page-thead` selalu nyangkut tepat di bawah header halaman.
 */
export function useStickyPageHeader() {
  const headerRef = useRef(null);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return undefined;

    const syncHeight = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty('--page-header-h', `${h}px`);
      }
    };

    syncHeight();

    let ro = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncHeight);
      ro.observe(el);
    }
    window.addEventListener('resize', syncHeight);

    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', syncHeight);
      document.documentElement.style.removeProperty('--page-header-h');
    };
  }, []);

  return headerRef;
}
