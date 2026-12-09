import React from 'react';

/**
 * Ambil data SOP terbaru yang memiliki tanda_tangan_ketua valid.
 * Jika baris terbaru belum memiliki TTD, cari baris sebelumnya yang sudah memiliki TTD,
 * dan fallback ke cbt_persetujuan_guru milik Ketua Panitia jika diperlukan.
 */
export async function fetchLatestSignedSop(supabase, ketuaGuruId = null) {
  const { data: sopRows } = await supabase
    .from('cbt_sop_persetujuan')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(10);

  const list = sopRows || [];
  const signedRow = list.find((row) => row?.tanda_tangan_ketua && String(row.tanda_tangan_ketua).trim() !== '');
  const latestRow = list[0] || null;

  let mergedSop = latestRow ? { ...latestRow } : null;
  if (signedRow) {
    mergedSop = {
      ...(latestRow || signedRow),
      tanda_tangan_ketua: signedRow.tanda_tangan_ketua,
    };
  }

  // Fallback terakhir: cek tanda_tangan_guru milik Ketua Panitia di cbt_persetujuan_guru
  if ((!mergedSop || !mergedSop.tanda_tangan_ketua) && ketuaGuruId) {
    const { data: pgRow } = await supabase
      .from('cbt_persetujuan_guru')
      .select('tanda_tangan_guru')
      .eq('guru_id', Number(ketuaGuruId))
      .not('tanda_tangan_guru', 'is', null)
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pgRow?.tanda_tangan_guru) {
      mergedSop = {
        ...(mergedSop || {}),
        tanda_tangan_ketua: pgRow.tanda_tangan_guru,
      };
    }
  }

  return mergedSop;
}

/**
 * Menampilkan tanda tangan digital baik berupa Data URL/URL gambar (PNG dari Web-App)
 * maupun string SVG mentah (<svg ...> dari Mobile-App).
 */
export default function SignatureDisplay({
  src,
  alt = 'Tanda Tangan',
  className = 'max-h-16 max-w-[170px] object-contain',
  svgContainerClassName = 'h-16 max-w-[170px]',
  fallback = null,
}) {
  const clean = typeof src === 'string' ? src.trim() : '';
  if (!clean) return fallback;

  if (clean.startsWith('<svg')) {
    return (
      <div
        aria-label={alt}
        className={`inline-flex items-center justify-center overflow-hidden ${svgContainerClassName} [&_svg]:max-h-full [&_svg]:max-w-full [&_svg]:w-auto [&_svg]:h-auto`}
        dangerouslySetInnerHTML={{ __html: clean }}
      />
    );
  }

  return <img src={clean} alt={alt} className={className} />;
}
