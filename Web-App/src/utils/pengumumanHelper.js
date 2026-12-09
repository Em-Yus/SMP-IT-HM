/**
 * Helper untuk logika filter & formatting target audiens Pengumuman
 * Mendukung: Semua, Guru, Semua Siswa, Kelas Tertentu, dan 1 atau Beberapa Siswa Terpilih
 */

/**
 * Menyusun string target untuk 1 atau beberapa siswa terpilih.
 * Format tetap diawali `Siswa:` agar 100% kompatibel dengan seluruh filter,
 * realtime listener, dan layanan push notification.
 */
export const buildTargetSiswaString = (siswaList = []) => {
  const uniqueMap = new Map();
  (siswaList || []).forEach((s) => {
    if (!s || s.id === undefined || s.id === null) return;
    const key = String(s.id);
    if (!uniqueMap.has(key)) uniqueMap.set(key, s);
  });

  const entries = Array.from(uniqueMap.values()).map((s) => {
    const idPart = `[${s.id}]`;
    const nipdClean = String(s.nipd || '').trim();
    const nipdPart = nipdClean ? ` [${nipdClean}]` : '';
    const namaClean = String(s.nama || 'Siswa').replace(/;/g, ',').trim();
    const kelasClean = String(s.kelas || '-').replace(/;/g, ',').trim();
    return `${idPart}${nipdPart} ${namaClean} (${kelasClean})`;
  });

  if (entries.length === 0) return '';
  return `Siswa: ${entries.join(' ; ')}`;
};

/**
 * Mem-parse string target berawalan `Siswa:` menjadi daftar penerima terstruktur.
 * Mendukung 1 siswa maupun beberapa siswa yang dipisahkan tanda `;`.
 */
export const parseTargetSiswaEntries = (targetStr) => {
  if (!targetStr) return [];
  const t = String(targetStr).trim();
  if (!t.startsWith('Siswa:')) return [];

  const body = t.replace(/^Siswa:\s*/, '').trim();
  if (!body) return [];

  return body
    .split(/\s*;\s*/)
    .map((segment) => segment.trim())
    .filter(Boolean)
    .map((segment) => {
      const bracketTokens = [];
      const regex = /\[([^\]]+)\]/g;
      let m;
      while ((m = regex.exec(segment)) !== null) {
        bracketTokens.push(String(m[1]).trim());
      }

      const id = bracketTokens[0] && /^\d+$/.test(bracketTokens[0]) ? bracketTokens[0] : null;
      const nipd = bracketTokens[1] && bracketTokens[1] !== '-' ? bracketTokens[1] : null;
      const display = segment.replace(/^(\[[^\]]+\]\s*)+/, '').trim() || segment;

      return { id, nipd, tokens: bracketTokens, display, raw: segment };
    });
};

export const isPengumumanVisibleForSiswa = (targetStr, siswa) => {
  if (!targetStr) return true;
  const t = String(targetStr).trim();

  // 1. Publik / Semua Pengguna / Semua Siswa
  if (t === 'Semua' || t === 'Publik' || t === 'Siswa') return true;

  // 2. Khusus Guru
  if (t === 'Guru') return false;

  if (!siswa) return false;

  // 3. Khusus 1 atau Beberapa Siswa Terpilih
  if (t.startsWith('Siswa:')) {
    const sId = String(siswa.id || '').trim();
    const sNipd = String(siswa.nipd || '').trim();
    const sNisn = String(siswa.nisn || '').trim();

    const entries = parseTargetSiswaEntries(t);
    const hasStructuredTokens = entries.some((e) => e.tokens.length > 0);

    if (hasStructuredTokens) {
      return entries.some((e) => {
        if (sId && e.id && e.id === sId) return true;
        if (sNipd && e.nipd && e.nipd === sNipd) return true;
        if (sNisn && e.nipd && e.nipd === sNisn) return true;
        if (sNipd && e.tokens.includes(sNipd)) return true;
        if (sNisn && e.tokens.includes(sNisn)) return true;
        return false;
      });
    }

    // Fallback format legacy tanpa tanda kurung siku
    if (sNipd && t.includes(sNipd)) return true;
    if (sNisn && t.includes(sNisn)) return true;
    return false;
  }

  // 4. Khusus Kelas Tertentu (Tingkat atau Rombel)
  if (t.startsWith('Kelas:')) {
    const targetKelas = t.replace('Kelas:', '').trim().toLowerCase();
    const siswaKelas = String(siswa.kelas || '').trim().toLowerCase();

    if (!siswaKelas) return false;

    if (siswaKelas === targetKelas) return true;

    const cleanTarget = targetKelas.replace(/^kelas\s*/, '');
    const cleanSiswa = siswaKelas.replace(/^kelas\s*/, '');

    if (cleanTarget === cleanSiswa) return true;

    const getTingkat = (val) => {
      if (val.includes('viii') || val.includes('8')) return '8';
      if (val.includes('vii') || val.includes('7')) return '7';
      if (val.includes('ix') || val.includes('9')) return '9';
      return val;
    };

    const targetTingkat = getTingkat(cleanTarget);
    const siswaTingkat = getTingkat(cleanSiswa);

    if (['7', '8', '9'].includes(targetTingkat) && targetTingkat === siswaTingkat) {
      const targetHasRombel = /[a-z]/i.test(cleanTarget.replace(/^(vii|viii|ix|[789])/i, ''));
      if (!targetHasRombel) {
        return true;
      }
    }

    return false;
  }

  return false;
};

export const formatTargetBadge = (targetStr, options = {}) => {
  const { forStudent = false } = options;

  if (!targetStr) {
    return {
      label: 'Semua',
      color: 'bg-blue-50 text-blue-700 border-blue-200',
      bg: '#eff6ff',
      text: '#1d4ed8',
      border: '#bfdbfe',
      recipients: [],
    };
  }
  const t = String(targetStr).trim();

  if (t === 'Semua' || t === 'Publik') {
    return {
      label: 'Semua (Guru & Siswa)',
      color: 'bg-blue-50 text-blue-700 border-blue-200',
      bg: '#eff6ff',
      text: '#1d4ed8',
      border: '#bfdbfe',
      recipients: [],
    };
  }
  if (t === 'Guru') {
    return {
      label: 'Khusus Guru',
      color: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      bg: '#eef2ff',
      text: '#4338ca',
      border: '#c7d2fe',
      recipients: [],
    };
  }
  if (t === 'Siswa') {
    return {
      label: 'Semua Siswa',
      color: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      bg: '#ecfdf5',
      text: '#047857',
      border: '#a7f3d0',
      recipients: [],
    };
  }
  if (t.startsWith('Kelas:')) {
    const kName = t.replace('Kelas:', '').trim();
    const isTingkat = ['7', '8', '9'].includes(kName);
    return {
      label: isTingkat ? `Kelas ${kName} (Semua Rombel)` : `Kelas ${kName}`,
      color: 'bg-amber-50 text-amber-700 border-amber-200',
      bg: '#fffbeb',
      text: '#b45309',
      border: '#fde68a',
      recipients: [],
    };
  }
  if (t.startsWith('Siswa:')) {
    const entries = parseTargetSiswaEntries(t);
    const recipients = entries.map((e) => e.display).filter(Boolean);

    if (forStudent) {
      return {
        label: recipients.length > 1 ? 'Siswa Terpilih' : 'Khusus Untuk Kamu',
        color: 'bg-purple-50 text-purple-700 border-purple-200',
        bg: '#faf5ff',
        text: '#7e22ce',
        border: '#e9d5ff',
        recipients: [],
      };
    }

    if (recipients.length > 1) {
      return {
        label: `${recipients.length} Siswa Terpilih`,
        color: 'bg-purple-50 text-purple-700 border-purple-200',
        bg: '#faf5ff',
        text: '#7e22ce',
        border: '#e9d5ff',
        recipients,
      };
    }

    const cleaned = recipients[0] || t.replace(/^Siswa:\s*(\[[^\]]+\]\s*)+/, '');
    return {
      label: `Siswa: ${cleaned}`,
      color: 'bg-purple-50 text-purple-700 border-purple-200',
      bg: '#faf5ff',
      text: '#7e22ce',
      border: '#e9d5ff',
      recipients,
    };
  }

  return {
    label: t,
    color: 'bg-gray-100 text-gray-700 border-gray-200',
    bg: '#f3f4f6',
    text: '#374151',
    border: '#e5e7eb',
    recipients: [],
  };
};
