/**
 * Menghasilkan blok CSS @font-face untuk font Amiri khusus Aksara Arab
 * dengan skala 150% (1.5x ukuran Aksara Latin) agar cetakan popup (window.open)
 * tetap konsisten dengan standar tipografi SIAKAD.
 */
export function getArabicPrintFontCss() {
  const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  return `
    @font-face {
      font-family: 'AmiriArabic';
      src: url('${origin}/fonts/Amiri-Arabic-Regular.woff2') format('woff2'),
           url('${origin}/fonts/Amiri-Arabic-Regular.woff') format('woff'),
           local('Amiri'),
           local('Traditional Arabic'),
           local('Geeza Pro');
      font-weight: 100 500;
      font-style: normal;
      font-display: swap;
      size-adjust: 150%;
      unicode-range: U+0600-06FF, U+0750-077F, U+0870-08FF, U+FB50-FDFF, U+FE70-FEFF;
    }
    @font-face {
      font-family: 'AmiriArabic';
      src: url('${origin}/fonts/Amiri-Arabic-Bold.woff2') format('woff2'),
           url('${origin}/fonts/Amiri-Arabic-Bold.woff') format('woff'),
           local('Amiri Bold'),
           local('Amiri'),
           local('Traditional Arabic Bold');
      font-weight: 600 900;
      font-style: normal;
      font-display: swap;
      size-adjust: 150%;
      unicode-range: U+0600-06FF, U+0750-077F, U+0870-08FF, U+FB50-FDFF, U+FE70-FEFF;
    }
  `;
}
