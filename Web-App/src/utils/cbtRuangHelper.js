/**
 * Helper Pengaturan Ruang Ujian CBT:
 * 1. Pengacakan ruang otomatis merata per kelas (Stratified Round-Robin)
 * 2. Pengurutan kursi acak antar kelas di setiap ruangan (Interleaved Seating)
 * 3. Cetak Denah Tempat Duduk (1 Ruang = 1 Lembar A4 + Foto Siswa)
 * 4. Cetak Kartu Meja sesuai Denah (Siap Potong & Tempel)
 */

const shuffleArray = (arr) => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

const escapeHtml = (str) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const getInitials = (nama = '') => {
  const parts = String(nama).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
};

/**
 * 1b. Acak ruang otomatis MERATA per kelas ke seluruh ruangan aktif.
 * - Setiap kelas (mis. VII-A, VII-B, VIII-A, VIII-B, IX-A, dst.) dibagikan
 *   round-robin ke seluruh ruangan aktif dengan kursor ruangan berlanjut,
 *   sehingga jumlah siswa tiap kelas DAN total siswa di setiap ruangan merata (selisih maks 1).
 */
export const distributeStudentsEvenlyByClass = (siswaList = [], activeRoomIds = []) => {
  if (!activeRoomIds.length || !siswaList.length) return {};

  const byClass = new Map();
  siswaList.forEach((s) => {
    const k = String(s.kelas || 'Tanpa Kelas').trim();
    if (!byClass.has(k)) byClass.set(k, []);
    byClass.get(k).push(s);
  });

  const sortedClassKeys = Array.from(byClass.keys()).sort((a, b) =>
    a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
  );

  const newMap = {};
  let roomCursor = 0;

  sortedClassKeys.forEach((kelasKey) => {
    const shuffledClassStudents = shuffleArray(byClass.get(kelasKey));
    shuffledClassStudents.forEach((siswa) => {
      const rId = activeRoomIds[roomCursor % activeRoomIds.length];
      newMap[String(siswa.id)] = String(rId);
      roomCursor++;
    });
  });

  return newMap;
};

/**
 * 2a. Susun urutan kursi (nomor_meja 1..N per ruangan).
 * - Jika modeRuang === 'acak' atau 'custom':
 *   Urutan siswa di dalam setiap ruangan diacak/diselang-seling ANTAR KELAS
 *   (tidak mengelompokkan satu kelas berurutan).
 * - Jika modeRuang === 'default':
 *   Urutkan berdasarkan kelas lalu nama A-Z.
 */
export const buildRoomSeatingOrder = (
  siswaList = [],
  alokasiRuangMap = {},
  ruangList = [],
  modeRuang = 'default',
  existingSeatMap = {}
) => {
  const byRoom = new Map();

  siswaList.forEach((s) => {
    const rId = alokasiRuangMap[String(s.id)];
    if (!rId) return;
    const key = String(rId);
    if (!byRoom.has(key)) byRoom.set(key, []);
    byRoom.get(key).push(s);
  });

  const orderedRooms = Array.from(byRoom.entries())
    .map(([ruangId, students]) => {
      const rObj = (ruangList || []).find((r) => String(r.id) === String(ruangId));
      const ruangNama = rObj?.nama_ruang || `Ruang ${ruangId}`;

      let seated = [];
      if (modeRuang === 'acak' || modeRuang === 'custom') {
        // Kelompokkan per kelas, acak isi tiap kelas, lalu selang-seling antar kelas (interleave)
        const classBuckets = new Map();
        students.forEach((st) => {
          const k = String(st.kelas || 'Lainnya');
          if (!classBuckets.has(k)) classBuckets.set(k, []);
          classBuckets.get(k).push(st);
        });

        const queues = Array.from(classBuckets.entries()).map(([kelas, arr]) => ({
          kelas,
          items: shuffleArray(arr),
        }));

        // Urutkan bucket terbesar dulu + acak tie agar selang-seling maksimal
        while (queues.some((q) => q.items.length > 0)) {
          const activeQueues = shuffleArray(queues.filter((q) => q.items.length > 0)).sort(
            (a, b) => b.items.length - a.items.length
          );
          for (const q of activeQueues) {
            if (q.items.length > 0) {
              seated.push(q.items.shift());
            }
          }
        }
      } else {
        seated = [...students].sort((a, b) => {
          const seatA = existingSeatMap?.[String(a.id)];
          const seatB = existingSeatMap?.[String(b.id)];
          if (seatA && seatB && seatA !== seatB) return seatA - seatB;
          const kCmp = String(a.kelas || '').localeCompare(String(b.kelas || ''), 'id', {
            numeric: true,
          });
          if (kCmp !== 0) return kCmp;
          return String(a.nama || '').localeCompare(String(b.nama || ''), 'id');
        });
      }

      return {
        ruangId: Number(ruangId),
        ruangNama,
        seats: seated.map((siswa, idx) => ({
          ...siswa,
          ruang_id: Number(ruangId),
          ruang_nama: ruangNama,
          nomor_meja: idx + 1,
        })),
      };
    })
    .sort((a, b) =>
      String(a.ruangNama).localeCompare(String(b.ruangNama), 'id', { numeric: true })
    );

  return orderedRooms;
};

/**
 * Susun ulang roomsWithSeats untuk keperluan cetak langsung dari state modal (mengikuti nomor_meja tersimpan jika ada).
 */
export const buildRoomsForPrint = (
  siswaList = [],
  alokasiRuangMap = {},
  ruangList = [],
  modeRuang = 'default',
  existingSeatMap = {}
) => {
  const hasSavedSeats = Object.keys(existingSeatMap || {}).length > 0;
  if (!hasSavedSeats) {
    return buildRoomSeatingOrder(siswaList, alokasiRuangMap, ruangList, modeRuang);
  }

  const byRoom = new Map();
  siswaList.forEach((s) => {
    const rId = alokasiRuangMap[String(s.id)];
    if (!rId) return;
    const key = String(rId);
    if (!byRoom.has(key)) byRoom.set(key, []);
    byRoom.get(key).push(s);
  });

  return Array.from(byRoom.entries())
    .map(([ruangId, students]) => {
      const rObj = (ruangList || []).find((r) => String(r.id) === String(ruangId));
      const ruangNama = rObj?.nama_ruang || `Ruang ${ruangId}`;
      const sorted = [...students].sort((a, b) => {
        const sA = existingSeatMap[String(a.id)] ?? 9999;
        const sB = existingSeatMap[String(b.id)] ?? 9999;
        if (sA !== sB) return sA - sB;
        return String(a.nama || '').localeCompare(String(b.nama || ''), 'id');
      });
      return {
        ruangId: Number(ruangId),
        ruangNama,
        seats: sorted.map((siswa, idx) => ({
          ...siswa,
          ruang_id: Number(ruangId),
          ruang_nama: ruangNama,
          nomor_meja: existingSeatMap[String(siswa.id)] || idx + 1,
        })),
      };
    })
    .sort((a, b) =>
      String(a.ruangNama).localeCompare(String(b.ruangNama), 'id', { numeric: true })
    );
};

/**
 * 1c. Generate HTML Cetak Denah Tempat Duduk Semua Ruangan (1 Ruang = 1 Lembar A4 Landscape)
 * Aturan Layout:
 * 1. Papan tulis lebar 50% dari lebar halaman, posisi tepat di tengah (tidak stretch).
 * 2. Meja pengawas berada di samping papan tulis, lebar 25% (setengah lebar papan tulis),
 *    dengan jarak ke baris peserta sepanjang tinggi meja pengawas.
 * 3. Di samping meja pengawas terdapat pintu ruang.
 * 4. 1 baris berisi 8 orang siswa (8 kolom, jarak horizontal space-between).
 * 5. Card peserta berbentuk portrait (lebar paten 33.5mm, tinggi rapat mengikuti isi),
 *    foto tetap 2x3 cm (20mm x 30mm), ukuran font seragam 1 halaman (otomatis disesuaikan agar
 *    1 ruangan pas dalam 1 lembar A4 Landscape, teks panjang lanjut ke baris berikutnya).
 * 6. Urutan zig-zag (ular): baris ganjil kiri -> kanan, baris genap kanan -> kiri.
 */
export const generateDenahTempatDudukHtml = ({
  roomsWithSeats = [],
  lembaga = null,
  jenisUjian = 'UJIAN CBT',
  tahunAjaran = '',
}) => {
  const namaSekolah = escapeHtml(lembaga?.nama_sekolah || lembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN');
  const alamatSekolah = escapeHtml(lembaga?.alamat || '');
  const logoUrl = lembaga?.logo_url || '';
  const COLS = 8;

  const pagesHtml = roomsWithSeats
    .map((room, roomIdx) => {
      // Hitung komposisi per kelas di ruang ini
      const kelasCount = {};
      room.seats.forEach((s) => {
        const k = s.kelas || '-';
        kelasCount[k] = (kelasCount[k] || 0) + 1;
      });
      const komposisiStr = Object.entries(kelasCount)
        .sort(([a], [b]) => a.localeCompare(b, 'id', { numeric: true }))
        .map(([k, cnt]) => `${escapeHtml(k)}: ${cnt}`)
        .join(' • ');

      // Susun grid 8 siswa/baris dengan urutan zig-zag:
      // Baris ganjil (rowIndex 0, 2, 4...): kiri -> kanan
      // Baris genap  (rowIndex 1, 3, 5...): kanan -> kiri (rata kanan jika baris belum penuh)
      const rowCount = Math.max(1, Math.ceil(room.seats.length / COLS));

      // Tentukan ukuran font seragam & jarak per jumlah baris agar 1 ruang PASTI muat 1 lembar A4 Landscape
      // dengan foto tetap 2x3 cm (20mm x 30mm)
      const preset =
        rowCount <= 2
          ? { fontSizePt: 12, deskH: '8.5mm', rowGap: '4mm', logoPx: '30px' }
          : rowCount === 3
          ? { fontSizePt: 8.5, deskH: '6.5mm', rowGap: '3mm', logoPx: '24px' }
          : rowCount === 4
          ? { fontSizePt: 6, deskH: '4.8mm', rowGap: '2mm', logoPx: '20px' }
          : { fontSizePt: 5, deskH: '4mm', rowGap: '1.2mm', logoPx: '18px' };

      const gridCells = [];
      for (let i = 0; i < room.seats.length; i += COLS) {
        const rowIndex = Math.floor(i / COLS);
        const chunk = room.seats.slice(i, i + COLS);
        const emptyCount = COLS - chunk.length;
        const isEvenRow = rowIndex % 2 === 1;

        if (isEvenRow) {
          for (let e = 0; e < emptyCount; e++) gridCells.push(null);
          [...chunk].reverse().forEach((seat) => gridCells.push(seat));
        } else {
          chunk.forEach((seat) => gridCells.push(seat));
          for (let e = 0; e < emptyCount; e++) gridCells.push(null);
        }
      }

      const seatsHtml = gridCells
        .map((s) => {
          if (!s) {
            return `<div class="seat-empty"></div>`;
          }
          const photoHtml = s.foto_url
            ? `<img src="${escapeHtml(s.foto_url)}" class="seat-photo" alt="${escapeHtml(s.nama || '')}" />`
            : `<div class="seat-avatar">${escapeHtml(getInitials(s.nama))}</div>`;
          const nipdNisnText = `${escapeHtml(s.nipd || '-')} / ${escapeHtml(s.nisn || '-')}`;
          return `
            <div class="seat-card">
              <div class="seat-row-no">MEJA ${String(s.nomor_meja).padStart(2, '0')}</div>
              <div class="seat-card-body">
                ${photoHtml}
                <div class="seat-row-name">${escapeHtml(s.nama || '-')}</div>
                <div class="seat-row-id">${nipdNisnText}</div>
              </div>
              <div class="seat-row-kelas">${escapeHtml(s.kelas || '-')}</div>
            </div>
          `;
        })
        .join('');

      const pageBreakClass = roomIdx < roomsWithSeats.length - 1 ? 'page-break' : '';

      return `
        <div
          class="room-page ${pageBreakClass}"
          data-init-font="${preset.fontSizePt}"
          style="--denah-font-size: ${preset.fontSizePt}pt; --desk-h: ${preset.deskH}; --grid-row-gap: ${preset.rowGap}; --logo-size: ${preset.logoPx};"
        >
          <div class="room-inner">
            <div class="doc-header">
              ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" class="school-logo" />` : ''}
              <div class="header-text">
                <div class="school-name">${namaSekolah}</div>
                ${alamatSekolah ? `<div class="school-addr">${alamatSekolah}</div>` : ''}
                <div class="doc-title">DENAH TEMPAT DUDUK ${escapeHtml(String(jenisUjian).toUpperCase())} ${escapeHtml(tahunAjaran)}</div>
              </div>
            </div>

            <div class="room-meta">
              <div class="room-badge">${escapeHtml(room.ruangNama)}</div>
              <div class="room-stats">
                <strong>Total: ${room.seats.length} Peserta</strong>
                ${komposisiStr ? `<span class="sep">|</span><span>${komposisiStr}</span>` : ''}
              </div>
            </div>

            <div class="front-area">
              <div class="board-row">
                <div class="board-box">PAPAN TULIS</div>
              </div>
              <div class="desk-door-row">
                <div class="door-box">
                  <span class="door-arc"></span>
                  <span class="door-label">PINTU</span>
                </div>
                <div class="proctor-desk">MEJA PENGAWAS</div>
              </div>
            </div>

            <div class="seats-grid">
              ${seatsHtml}
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <title>Denah Tempat Duduk Ujian - ${namaSekolah}</title>
      <style>
        @page { size: A4 landscape; margin: 4mm; }
        * { box-sizing: border-box; }
        body {
          margin: 0;
          padding: 0;
          font-family: 'Segoe UI', Arial, sans-serif;
          color: #1A1818;
          background: #fff;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        /* Preview Kertas A4 Landscape di Layar (Browser) */
        .preview-toolbar {
          display: none;
        }
        @media screen {
          body {
            background: #e2e8f0;
            padding: 14px 16px 28px;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 16px;
            min-width: max-content;
          }
          .preview-toolbar {
            width: 297mm;
            display: flex;
            align-items: center;
            justify-content: space-between;
            background: #1E257F;
            color: #fff;
            padding: 8px 14px;
            border-radius: 10px;
            box-shadow: 0 4px 14px rgba(30, 37, 127, 0.25);
            font-size: 12px;
          }
          .preview-toolbar .meta {
            display: flex;
            align-items: center;
            gap: 8px;
            font-weight: 700;
          }
          .preview-toolbar .a4-pill {
            background: rgba(255, 255, 255, 0.18);
            padding: 3px 10px;
            border-radius: 999px;
            font-size: 11px;
            font-weight: 800;
          }
          .preview-toolbar .print-btn {
            background: #84D43F;
            color: #14532d;
            border: none;
            border-radius: 8px;
            padding: 6px 14px;
            font-size: 12px;
            font-weight: 800;
            cursor: pointer;
          }
          .preview-toolbar .print-btn:hover {
            background: #73c32f;
          }
          .room-page {
            width: 297mm;
            height: 210mm;
            padding: 4mm;
            background: #ffffff;
            box-shadow: 0 10px 28px rgba(15, 23, 42, 0.18);
            border-radius: 2px;
            overflow: hidden;
          }
        }
        @media print {
          body {
            background: #ffffff;
            padding: 0;
            display: block;
          }
          .preview-toolbar {
            display: none !important;
          }
          .room-page {
            width: 100%;
            height: 201mm;
            padding: 0;
            margin: 0;
            box-shadow: none;
            border-radius: 0;
            overflow: hidden;
          }
        }
        .room-page {
          font-size: var(--denah-font-size, 8.5pt);
          display: flex;
          flex-direction: column;
        }
        .room-inner {
          width: 100%;
          display: flex;
          flex-direction: column;
        }
        .page-break { page-break-after: always; break-after: page; }

        /* Kop & Header (Font Seragam = var(--denah-font-size)) */
        .doc-header {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          border-bottom: 1.5px solid #1E257F;
          padding-bottom: 2px;
          margin-bottom: 2.5px;
        }
        .school-logo {
          width: var(--logo-size, 24px);
          height: var(--logo-size, 24px);
          object-fit: contain;
          flex-shrink: 0;
        }
        .header-text { text-align: center; }
        .school-name { font-size: var(--denah-font-size); font-weight: 900; color: #1E257F; line-height: 1.1; }
        .school-addr { font-size: var(--denah-font-size); color: #555; line-height: 1.1; display: none; }
        .doc-title { font-size: var(--denah-font-size); font-weight: 800; color: #111; line-height: 1.1; }
        .room-meta {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          background: #EEF2FF;
          border: 1px solid #C7D2FE;
          border-radius: 5px;
          padding: 2px 8px;
          margin-bottom: 3px;
        }
        .room-badge {
          background: #1E257F;
          color: #fff;
          font-weight: 900;
          font-size: var(--denah-font-size);
          padding: 1px 7px;
          border-radius: 4px;
          line-height: 1.12;
          flex-shrink: 0;
        }
        .room-stats {
          font-size: var(--denah-font-size);
          color: #1E257F;
          line-height: 1.12;
          text-align: right;
        }
        .room-stats .sep { margin: 0 4px; color: #94a3b8; }

        /* Area Depan Kelas:
           - Papan Tulis lebar 50% tepat di tengah (tidak stretch)
           - Meja Pengawas di samping papan tulis, lebar 25% (setengah papan tulis), tinggi = var(--desk-h)
           - Pintu di samping meja pengawas
           - Jarak meja pengawas ke baris peserta = var(--desk-h) (persis sepanjang tinggi meja pengawas) */
        .front-area {
          width: 100%;
          margin-bottom: var(--desk-h, 6.5mm);
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .board-row {
          width: 100%;
          display: flex;
          justify-content: center;
        }
        .board-box {
          width: 50%;
          flex: 0 0 50%;
          text-align: center;
          background: #1e293b;
          color: #fff;
          font-size: var(--denah-font-size);
          font-weight: 800;
          letter-spacing: 0.6px;
          padding: 1.5px 8px;
          line-height: 1.12;
          border-radius: 4px;
        }
        .desk-door-row {
          width: 100%;
          display: flex;
          align-items: stretch;
          justify-content: flex-start;
          gap: 5px;
        }
        .door-box {
          height: var(--desk-h, 6.5mm);
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 4px;
          padding: 0 8px;
          background: #F1F5F9;
          border: 1.2px dashed #475569;
          border-radius: 4px;
          color: #334155;
          font-size: var(--denah-font-size);
          font-weight: 800;
          line-height: 1;
          flex-shrink: 0;
        }
        .door-arc {
          display: inline-block;
          width: 8px;
          height: 8px;
          border-top: 1.8px solid #475569;
          border-right: 1.8px solid #475569;
          border-top-right-radius: 8px;
        }
        .proctor-desk {
          width: 25%;
          flex: 0 0 25%;
          height: var(--desk-h, 6.5mm);
          text-align: center;
          background: #FEF3C7;
          border: 1.2px solid #D97706;
          color: #92400E;
          font-size: var(--denah-font-size);
          font-weight: 800;
          line-height: 1;
          padding: 0 6px;
          border-radius: 4px;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        /* Grid 8 Siswa per Baris (1 Ruangan = 1 Halaman A4 Landscape):
           - Lebar card dipatenkan 33.5mm, tinggi rapat mengikuti isi
           - Jarak horizontal space-between lurus dengan tepi halaman
           - Font seragam (var(--denah-font-size)), teks panjang otomatis lanjut ke baris berikutnya
           - Foto tetap tepat 2x3 cm (20mm x 30mm) */
        .seats-grid {
          width: 100%;
          display: grid;
          grid-template-columns: repeat(8, 33.5mm);
          justify-content: space-between;
          align-items: stretch;
          row-gap: var(--grid-row-gap, 3mm);
        }
        .seat-empty {
          width: 33.5mm;
          visibility: hidden;
        }
        .seat-card {
          width: 33.5mm;
          height: auto;
          border: 1px solid #94a3b8;
          border-radius: 5px;
          background: #fff;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          text-align: center;
          break-inside: avoid;
        }
        /* Baris 1: Nomor Meja */
        .seat-row-no {
          background: #1E257F;
          color: #ffffff;
          font-size: var(--denah-font-size);
          font-weight: 900;
          padding: 1.2px 2px;
          line-height: 1.08;
          flex-shrink: 0;
        }
        /* Isi Tengah Card (Rapat pas isi: Foto 2x3 cm -> Nama -> NIPD/NISN) */
        .seat-card-body {
          flex: 1;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: flex-start;
          gap: 1px;
          padding: 1.5px 1.5px;
        }
        /* Foto Peserta: Tetap 2x3 cm (20mm x 30mm) */
        .seat-photo {
          display: block;
          width: 20mm;
          height: 30mm;
          object-fit: cover;
          object-position: top center;
          border-radius: 3px;
          border: 0.8px solid #cbd5e1;
          flex-shrink: 0;
        }
        .seat-avatar {
          width: 20mm;
          height: 30mm;
          border-radius: 3px;
          background: #E2E8F0;
          color: #475569;
          font-size: var(--denah-font-size);
          font-weight: 800;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 0.8px solid #cbd5e1;
          flex-shrink: 0;
        }
        /* Baris 2: Nama Peserta (teks panjang otomatis turun ke baris berikutnya) */
        .seat-row-name {
          width: 100%;
          font-size: var(--denah-font-size);
          font-weight: 800;
          color: #0f172a;
          line-height: 1.06;
          overflow-wrap: break-word;
          word-break: break-word;
          hyphens: auto;
        }
        /* Baris 3: NIPD / NISN (rapat di bawah nama, teks panjang turun ke baris berikutnya) */
        .seat-row-id {
          width: 100%;
          font-size: var(--denah-font-size);
          font-weight: 600;
          font-variant-numeric: tabular-nums;
          color: #334155;
          line-height: 1.05;
          overflow-wrap: break-word;
          word-break: break-word;
          padding-top: 1px;
          border-top: 0.6px dashed #e2e8f0;
        }
        /* Baris 4: Kelas */
        .seat-row-kelas {
          background: #dcfce7;
          color: #15803d;
          border-top: 0.6px solid #bbf7d0;
          font-size: var(--denah-font-size);
          font-weight: 900;
          padding: 1.2px 2px;
          line-height: 1.08;
          overflow-wrap: break-word;
          flex-shrink: 0;
        }
      </style>
    </head>
    <body>
      <div class="preview-toolbar">
        <div class="meta">
          <span>Preview Denah Tempat Duduk</span>
          <span class="a4-pill">1 Ruang = 1 Lembar A4 Landscape (297 × 210 mm)</span>
        </div>
        <button type="button" class="print-btn" onclick="window.print()">Cetak / Simpan PDF</button>
      </div>
      ${pagesHtml}
      <script>
        (function fitRoomsToSingleA4() {
          function runFit() {
            document.querySelectorAll('.room-page').forEach(function (page) {
              var inner = page.querySelector('.room-inner');
              if (!inner) return;
              var style = window.getComputedStyle(page);
              var padTop = parseFloat(style.paddingTop) || 0;
              var padBottom = parseFloat(style.paddingBottom) || 0;
              var availH = page.clientHeight - padTop - padBottom;
              if (availH <= 0) return;

              var pt = parseFloat(page.getAttribute('data-init-font')) || 8.5;
              // Turunkan font seragam bertahap 0.25pt hanya jika ada nama ekstra panjang yg membuat isi melebihi 1 lembar A4
              while (inner.scrollHeight > availH && pt > 4.5) {
                pt = Math.round((pt - 0.25) * 100) / 100;
                page.style.setProperty('--denah-font-size', pt + 'pt');
              }
            });
          }
          if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', runFit);
          } else {
            runFit();
          }
          window.addEventListener('load', runFit);
        })();
      </script>
    </body>
    </html>
  `;
};

/**
 * 1d. Generate HTML Cetak Kartu Tempel Meja sesuai Denah (2 kolom x 4 baris = 8 kartu / lembar A4)
 */
export const generateKartuMejaHtml = ({
  roomsWithSeats = [],
  lembaga = null,
  jenisUjian = 'UJIAN CBT',
  tahunAjaran = '',
}) => {
  const namaSekolah = escapeHtml(lembaga?.nama_sekolah || 'SMP IT HIDAYATUL MUBTADI-IEN');
  const logoUrl = lembaga?.logo_url || '';

  const allSeats = [];
  roomsWithSeats.forEach((room) => {
    room.seats.forEach((seat) => allSeats.push(seat));
  });

  // Bagi 8 kartu per lembar A4
  const pages = [];
  for (let i = 0; i < allSeats.length; i += 8) {
    pages.push(allSeats.slice(i, i + 8));
  }

  const pagesHtml = pages
    .map((chunk, pIdx) => {
      const cardsHtml = chunk
        .map((s) => {
          const photoHtml = s.foto_url
            ? `<img src="${escapeHtml(s.foto_url)}" class="card-photo" alt="${escapeHtml(s.nama)}" />`
            : `<div class="card-avatar">${escapeHtml(getInitials(s.nama))}</div>`;

          return `
            <div class="desk-card">
              <div class="card-head">
                ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" class="card-logo" />` : ''}
                <div class="card-head-text">
                  <div class="card-school">${namaSekolah}</div>
                  <div class="card-sub">KARTU MEJA ${escapeHtml(String(jenisUjian).toUpperCase())} ${escapeHtml(tahunAjaran)}</div>
                </div>
              </div>
              <div class="card-room-bar">
                <span class="card-ruang">${escapeHtml(s.ruang_nama)}</span>
                <span class="card-meja">MEJA ${String(s.nomor_meja).padStart(2, '0')}</span>
              </div>
              <div class="card-content">
                ${photoHtml}
                <div class="card-details">
                  <div class="card-name">${escapeHtml(s.nama)}</div>
                  <div class="card-meta"><span>Kelas</span><strong>: ${escapeHtml(s.kelas || '-')}</strong></div>
                  <div class="card-meta"><span>NIPD</span><strong>: ${escapeHtml(s.nipd || '-')}</strong></div>
                  <div class="card-meta"><span>NISN</span><strong>: ${escapeHtml(s.nisn || '-')}</strong></div>
                </div>
              </div>
            </div>
          `;
        })
        .join('');

      const pageBreakClass = pIdx < pages.length - 1 ? 'page-break' : '';
      return `<div class="card-page ${pageBreakClass}">${cardsHtml}</div>`;
    })
    .join('');

  return `
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <title>Kartu Meja Ujian - ${namaSekolah}</title>
      <style>
        @page { size: A4 portrait; margin: 10mm; }
        * { box-sizing: border-box; }
        body {
          margin: 0;
          padding: 0;
          font-family: 'Segoe UI', Arial, sans-serif;
          color: #1A1818;
          background: #fff;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .card-page {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 8mm 6mm;
          align-content: start;
        }
        .page-break { page-break-after: always; break-after: page; }
        .desk-card {
          border: 1.5px dashed #1E257F;
          border-radius: 10px;
          overflow: hidden;
          background: #fff;
          height: 62mm;
          display: flex;
          flex-direction: column;
          break-inside: avoid;
        }
        .card-head {
          background: #1E257F;
          color: #fff;
          padding: 5px 8px;
          display: flex;
          align-items: center;
          gap: 7px;
        }
        .card-logo { width: 22px; height: 22px; object-fit: contain; background: #fff; border-radius: 4px; padding: 1px; }
        .card-head-text { flex: 1; min-width: 0; }
        .card-school { font-size: 8pt; font-weight: 900; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .card-sub { font-size: 6.5pt; color: #c7d2fe; font-weight: 700; letter-spacing: 0.4px; }
        .card-room-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: #EEF2FF;
          border-bottom: 1px solid #C7D2FE;
          padding: 4px 8px;
        }
        .card-ruang { font-size: 8.5pt; font-weight: 900; color: #1E257F; }
        .card-meja {
          background: #84D43F;
          color: #14532d;
          font-size: 9pt;
          font-weight: 900;
          padding: 1px 8px;
          border-radius: 5px;
        }
        .card-content {
          flex: 1;
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 7px 9px;
        }
        .card-photo {
          width: 48px;
          height: 64px;
          object-fit: cover;
          border-radius: 6px;
          border: 1.2px solid #cbd5e1;
          flex-shrink: 0;
        }
        .card-avatar {
          width: 48px;
          height: 64px;
          border-radius: 6px;
          background: #E2E8F0;
          color: #475569;
          font-size: 14pt;
          font-weight: 900;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .card-details { flex: 1; min-width: 0; }
        .card-name {
          font-size: 9.5pt;
          font-weight: 900;
          color: #0f172a;
          line-height: 1.2;
          margin-bottom: 5px;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .card-meta {
          display: flex;
          font-size: 7.5pt;
          color: #475569;
          line-height: 1.35;
        }
        .card-meta span { width: 38px; flex-shrink: 0; }
        .card-meta strong { color: #1e293b; font-weight: 700; }
      </style>
    </head>
    <body>
      ${pagesHtml}
    </body>
    </html>
  `;
};
