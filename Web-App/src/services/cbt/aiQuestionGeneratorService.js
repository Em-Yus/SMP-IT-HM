import { supabase } from '../supabaseClient';

export const MAX_BULK_QUESTIONS = 50;
const BATCH_SIZE = 15;
const STORAGE_KEY_GEMINI = 'cbt_gemini_api_key';

// Urutan prioritas model berdasarkan kuota aktual Free Tier Google AI Studio:
// 1) Gemini 3.1 Flash Lite (500 RPD, 15 RPM) -> utama agar kuota sekolah awet
// 2) Cadangan stabil: Gemini 3.8 Flash (20 RPD), Gemini 4 Hydrogen (20 RPD), Gemini 3 Flash (20 RPD), alias latest
export const GEMINI_MODEL_PRIORITY = [
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
  'gemini-3-flash-preview',
  'gemini-flash-latest',
];

const MODEL_COOLDOWN_UNTIL = new Map();
const RETRY_DELAY_503_MS = 2500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isModelInCooldown(modelName) {
  const until = MODEL_COOLDOWN_UNTIL.get(modelName) || 0;
  return Date.now() < until;
}

function markModelCooldown(modelName, durationMs) {
  if (!modelName || durationMs <= 0) return;
  MODEL_COOLDOWN_UNTIL.set(modelName, Date.now() + durationMs);
}

function isAuthErrorResponse(status, bodyText = '') {
  if (status === 401 || status === 403) return true;
  const lower = String(bodyText || '').toLowerCase();
  return lower.includes('api_key_invalid') || lower.includes('api key not valid');
}

function isDailyQuota429(bodyText = '') {
  const lower = String(bodyText || '').toLowerCase();
  return (
    lower.includes('per day') ||
    lower.includes('daily') ||
    lower.includes('requestsperday') ||
    lower.includes('rpd')
  );
}

function summarizeGeminiFailure(attemptLogs = []) {
  const count503 = attemptLogs.filter((l) => l.status === 503 || l.status === 502 || l.status === 504).length;
  const count429 = attemptLogs.filter((l) => l.status === 429).length;
  const briefDetails = attemptLogs
    .slice(0, 3)
    .map((l) => `${l.model}: ${l.shortReason}`)
    .join('; ');

  if (count503 > 0 && count503 >= count429) {
    return `Server Google Gemini sedang padat/gangguan sementara (503). Silakan tunggu sebentar lalu coba lagi. [${briefDetails}]`;
  }
  if (count429 > 0) {
    return `Kuota sementara (RPM/RPD) Google Gemini sedang penuh (429). Tunggu 1 menit atau periksa batas kuota di Google AI Studio. [${briefDetails}]`;
  }
  return `Gagal memanggil Google Gemini API (${briefDetails || 'tidak ada respons valid'}). Pastikan Google Gemini API Key di menu Identitas Lembaga valid dan kuota masih tersedia.`;
}

/**
 * Pemanggil Google Gemini API terpusat dengan:
 * - Urutan model hemat kuota (prioritas Gemini 3.1 Flash Lite 500 RPD)
 * - Cooldown sementara untuk model 429/404 agar batch berikutnya tidak membuang request
 * - Auto-retry 1x jeda 2,5 detik khusus gangguan server sementara (503)
 * - Fast-fail untuk API Key tidak valid (401/403) & ringkasan error jujur
 */
export async function callGeminiWithSmartFallback({
  apiKey,
  body,
  timeoutMs = 55000,
  models = GEMINI_MODEL_PRIORITY,
  validateAndExtract,
  onStatusNotice = null,
}) {
  const activeModels = models.filter((m) => !isModelInCooldown(m));
  // Jika semua model sedang dalam cooldown, tetap coba daftar penuh agar tidak terkunci permanen
  const candidateModels = activeModels.length > 0 ? activeModels : models;
  const attemptLogs = [];

  for (const modelName of candidateModels) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    for (let attempt = 1; attempt <= 2; attempt++) {
      let tid = null;
      try {
        const controller = new AbortController();
        tid = setTimeout(() => controller.abort(), timeoutMs);

        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(body),
        });
        clearTimeout(tid);
        tid = null;

        if (res.ok) {
          const data = await res.json();
          const textContent = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          const extracted = validateAndExtract ? validateAndExtract(textContent, modelName) : textContent;
          if (extracted) {
            // Hapus cooldown jika model kembali sehat
            MODEL_COOLDOWN_UNTIL.delete(modelName);
            return { result: extracted, model: modelName };
          }
          attemptLogs.push({ model: modelName, status: 200, shortReason: 'format respons tidak valid' });
          break; // Pindah ke model cadangan berikutnya
        }

        const errText = await res.text().catch(() => '');

        // 401/403: API Key bermasalah -> berhenti seketika, jangan buang request ke model lain
        if (isAuthErrorResponse(res.status, errText)) {
          throw new Error(
            `Google Gemini API Key tidak valid atau ditolak server (HTTP ${res.status}). Periksa kembali API Key di menu Identitas Lembaga.`
          );
        }

        // 503 (atau 502/504): Server Google sibuk sesaat -> Auto-retry 1x setelah jeda 2,5 detik
        if (res.status === 503 || res.status === 502 || res.status === 504) {
          if (attempt === 1) {
            if (typeof onStatusNotice === 'function') {
              onStatusNotice(
                `Server AI (${modelName}) sedang padat (503). Mencoba ulang otomatis dalam 2,5 detik...`
              );
            }
            await sleep(RETRY_DELAY_503_MS);
            continue;
          }
          markModelCooldown(modelName, 45 * 1000);
          attemptLogs.push({ model: modelName, status: res.status, shortReason: `HTTP ${res.status} (server sibuk)` });
          break;
        }

        // 429: Kuota penuh -> cooldown (15 menit untuk RPD harian, 2 menit untuk RPM) & langsung pindah model cadangan
        if (res.status === 429) {
          const cooldownMs = isDailyQuota429(errText) ? 15 * 60 * 1000 : 2 * 60 * 1000;
          markModelCooldown(modelName, cooldownMs);
          attemptLogs.push({ model: modelName, status: 429, shortReason: '429 (kuota penuh)' });
          break;
        }

        // 404: Model tidak tersedia di proyek ini -> cooldown 30 menit & langsung skip
        if (res.status === 404) {
          markModelCooldown(modelName, 30 * 60 * 1000);
          attemptLogs.push({ model: modelName, status: 404, shortReason: '404 (tidak tersedia)' });
          break;
        }

        attemptLogs.push({ model: modelName, status: res.status, shortReason: `HTTP ${res.status}` });
        break;
      } catch (err) {
        if (tid) clearTimeout(tid);
        // Teruskan langsung error fatal API Key
        if (err?.message && err.message.includes('API Key tidak valid')) {
          throw err;
        }
        const isTimeout = err?.name === 'AbortError';
        attemptLogs.push({
          model: modelName,
          status: 0,
          shortReason: isTimeout ? 'timeout' : err?.message || 'koneksi terputus',
        });
        break;
      }
    }
  }

  throw new Error(summarizeGeminiFailure(attemptLogs));
}

function extractRetrySeconds(errorBody = '') {
  const match = String(errorBody).match(/retry\s+after\s+(\d+)\s*s/i);
  if (match && match[1]) {
    const sec = parseInt(match[1], 10);
    if (!Number.isNaN(sec) && sec > 0) return Math.min(sec + 2, 60);
  }
  return 46;
}

/**
 * Ambil API Key Gemini opsional dari localStorage atau env
 */
export function getSavedGeminiApiKey() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY_GEMINI);
    if (saved && saved.trim()) return saved.trim();
  } catch (e) {
    // ignore storage error
  }
  return import.meta.env?.VITE_GEMINI_API_KEY || '';
}

/**
 * Simpan API Key Gemini opsional ke localStorage
 */
export function saveGeminiApiKey(key) {
  try {
    if (!key || !key.trim()) {
      localStorage.removeItem(STORAGE_KEY_GEMINI);
    } else {
      localStorage.setItem(STORAGE_KEY_GEMINI, key.trim());
    }
  } catch (e) {
    // ignore storage error
  }
}

/**
 * Ambil Google Gemini API Key Terpusat Sekolah dari Database Supabase (data_lembaga)
 * Sehingga cukup 1x disimpan oleh Admin/Guru, seluruh akun guru di Web & Mobile otomatis memakainya.
 */
export async function fetchSchoolGeminiApiKey() {
  try {
    const { data } = await supabase
      .from('data_lembaga')
      .select('*')
      .limit(1)
      .maybeSingle();

    const dbKey =
      (typeof data?.gemini_api_key === 'string' && data.gemini_api_key.trim()) ||
      (typeof data?.legalitas_lembaga?.cbt_gemini_api_key === 'string' &&
        data.legalitas_lembaga.cbt_gemini_api_key.trim()) ||
      '';

    if (dbKey) {
      saveGeminiApiKey(dbKey);
      return dbKey;
    }
  } catch (e) {
    // ignore network error and fallback to local/env
  }
  return getSavedGeminiApiKey();
}

/**
 * Simpan Google Gemini API Key Terpusat ke Database Sekolah (data_lembaga) & localStorage
 */
export async function saveSchoolGeminiApiKey(key) {
  const trimmed = String(key || '').trim();
  saveGeminiApiKey(trimmed);

  try {
    const { data: existing } = await supabase
      .from('data_lembaga')
      .select('*')
      .limit(1)
      .maybeSingle();

    if (existing?.id) {
      const updatedLegalitas = {
        ...(existing.legalitas_lembaga && typeof existing.legalitas_lembaga === 'object'
          ? existing.legalitas_lembaga
          : {}),
        cbt_gemini_api_key: trimmed || null,
      };

      // Coba update keduanya (jika kolom gemini_api_key sudah ada), fallback ke legalitas_lembaga jika belum
      const hasDedicatedCol = Object.prototype.hasOwnProperty.call(existing, 'gemini_api_key');
      const updatePayload = hasDedicatedCol
        ? { gemini_api_key: trimmed || null, legalitas_lembaga: updatedLegalitas }
        : { legalitas_lembaga: updatedLegalitas };

      await supabase.from('data_lembaga').update(updatePayload).eq('id', existing.id);
    }
  } catch (e) {
    console.warn('Gagal menyimpan Gemini API Key ke database sekolah:', e);
  }
}

/**
 * Bersihkan kata kerja operasional dari kalimat Tujuan Pembelajaran (TP)
 * untuk mengekstrak inti materi/kompetensi
 */
function extractCoreTopicFromTP(tpText = '') {
  let clean = String(tpText || '').trim();
  clean = clean.replace(
    /^(peserta didik|siswa)\s+(dapat|mampu|diharapkan dapat|diharapkan mampu)\s+/i,
    ''
  );
  clean = clean.replace(
    /^(memahami|menjelaskan|menganalisis|mengidentifikasi|mengenal|mendeskripsikan|menerapkan|menentukan|menghitung|menyelesaikan|membuat|mengevaluasi|membandingkan|menguraikan)\s+(dan\s+(memahami|menjelaskan|menganalisis|menggunakan|menerapkan|menentukan|menghitung)\s+)?/i,
    ''
  );
  clean = clean.replace(/\.$/, '').trim();
  return clean || String(tpText || 'materi pembelajaran').trim();
}

/**
 * Bangun URL Gambar Ilustrasi AI Edukatif (Tanpa API Key)
 * Dapat dipanggil untuk per-butir soal yang membutuhkan gambar maupun tombol Generate Gambar di editor soal
 */
export function buildAiImageUrl(promptOrQuestionText = '', seed = null) {
  let cleanText = String(promptOrQuestionText || '')
    .replace(/\$\$[\s\S]*?\$\$/g, ' math formula ')
    .replace(/\$[^$]*\$/g, ' math expression ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[{}_^]/g, ' ')
    .replace(/perhatikan\s+(gambar|ilustrasi|diagram|skema|bagan|tabel)\s+(berikut|di\s+bawah\s+ini)[!.:,]*/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanText) {
    cleanText = 'school educational learning concept illustration';
  }

  // Batasi panjang prompt agar URL selalu aman dan fokus pada inti visual
  const shortDesc = cleanText.slice(0, 160);
  const finalPrompt = `Clean educational school textbook illustration diagram of: ${shortDesc}, flat vector instructional style, clean white background, clear visual details, no text clutter`;
  const finalSeed =
    typeof seed === 'number' && !Number.isNaN(seed)
      ? Math.abs(Math.floor(seed)) + 101
      : Math.floor(Math.random() * 899999) + 100000;

  return `https://image.pollinations.ai/prompt/${encodeURIComponent(
    finalPrompt
  )}?width=640&height=360&nologo=true&seed=${finalSeed}`;
}

/**
 * Deteksi apakah suatu TP atau pertanyaan secara alami membutuhkan visual/gambar
 */
function shouldQuestionHaveImageByTopic(tpText = '', pertanyaan = '', indexSeed = 0) {
  const combined = `${tpText} ${pertanyaan}`.toLowerCase();
  if (
    /perhatikan\s+(gambar|ilustrasi|diagram|skema|bagan|peta|grafik|rangkaian|penampang)/i.test(
      pertanyaan
    )
  ) {
    return true;
  }
  if (
    /(bangun\s+datar|bangun\s+ruang|geometri|segitiga|segiempat|lingkaran|persegi|kubus|balok|prisma|limas|tabung|kerucut|bola|sudut|garis|koordinat|grafik|diagram|peta|atlas|globe|anatomi|sel|jaringan|organ|pencernaan|pernapasan|peredaran|ekosistem|rantai\s+makanan|jaring\s+makanan|siklus|tata\s+surya|planet|gerhana|rangkaian\s+listrik|magnet|optik|cahaya|lensa|cermin|gelombang|mikroskop|alat\s+ukur|jangka\s+sorong|mikrometer|perangkat\s+keras|hardware|topologi|jaringan\s+komputer|struktur|ilustrasi|poster|iklan|infografis|ragam\s+hias|menggambar|melukis|patung|gerakan\s+olahraga|senam|renang|bola\s+besar|bola\s+kecil)/i.test(
      combined
    )
  ) {
    return true;
  }
  // Untuk topik umum lainnya, berikan variasi sekitar 1 dari 3 soal menggunakan ilustrasi kontekstual
  return indexSeed % 3 === 1;
}

/**
 * Sanitasi kode SVG agar 100% kompatibel dengan Web & Android react-native-svg
 * (Mencegah crash native Android pada <marker orient="auto-start-reverse"> atau tanpa orient).
 */
export function sanitizeSvgXmlForCrossPlatform(rawXml = '') {
  if (!rawXml) return '';
  let xml = String(rawXml).trim();

  // Hapus tag berbahaya / tidak didukung react-native-svg
  xml = xml.replace(/<script[\s\S]*?<\/script>/gi, '');
  xml = xml.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '');

  // KRITIS ANDROID: react-native-svg MarkerView.java hanya menerima orient="auto" atau angka derajat
  xml = xml.replace(/<marker\b([^>]*)>/gi, (_full, attrs = '') => {
    let fixed = attrs;
    const orientRegex = /\borient\s*=\s*(['"])([^'"]*)\1/i;
    const m = fixed.match(orientRegex);
    if (m) {
      const val = m[2].trim();
      if (val !== 'auto' && !/^[+-]?\d+(?:\.\d+)?$/.test(val)) {
        fixed = fixed.replace(orientRegex, 'orient="auto"');
      }
    } else {
      fixed = `${fixed} orient="auto"`;
    }
    return `<marker${fixed}>`;
  });

  // Normalisasi atribut yang melempar exception di Android react-native-svg bila nilainya tidak standar
  const validFillRules = new Set(['evenodd', 'nonzero']);
  const validFontWeights = new Set(['normal', 'bold', '100', '200', '300', '400', '500', '600', '700', '800', '900', 'bolder', 'lighter']);
  const validTextAnchors = new Set(['start', 'middle', 'end']);
  const validLinecaps = new Set(['butt', 'round', 'square']);
  const validLinejoins = new Set(['miter', 'round', 'bevel']);

  xml = xml.replace(/\b(fill-rule|clip-rule)\s*=\s*(['"])([^'"]*)\2/gi, (_, attr, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `${attr}="${validFillRules.has(clean) ? clean : 'nonzero'}"`;
  });
  xml = xml.replace(/\btextLength\s*=\s*(['"])\s*-[^'"]*\1/gi, '');
  xml = xml.replace(/\bfont-weight\s*=\s*(['"])([^'"]*)\1/gi, (_, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `font-weight="${validFontWeights.has(clean) ? clean : 'normal'}"`;
  });
  xml = xml.replace(/\btext-anchor\s*=\s*(['"])([^'"]*)\1/gi, (_, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `text-anchor="${validTextAnchors.has(clean) ? clean : 'start'}"`;
  });
  xml = xml.replace(/\bstroke-linecap\s*=\s*(['"])([^'"]*)\1/gi, (_, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `stroke-linecap="${validLinecaps.has(clean) ? clean : 'butt'}"`;
  });
  xml = xml.replace(/\bstroke-linejoin\s*=\s*(['"])([^'"]*)\1/gi, (_, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `stroke-linejoin="${validLinejoins.has(clean) ? clean : 'miter'}"`;
  });

  // Perbaiki typo AI: <circle y="..."> menjadi cy="..."
  xml = xml.replace(/<(circle|ellipse)\b([^>]*)>/gi, (full, tag, attrs) => {
    if (!/\bcy\s*=/i.test(attrs) && /\by\s*=/i.test(attrs)) {
      return `<${tag}${attrs.replace(/\by(\s*=)/i, 'cy$1')}>`;
    }
    return full;
  });

  return xml;
}

/**
 * Konversi kode SVG edukatif dari AI menjadi Data URL (tajam, bebas limit 45 detik Pollinations)
 */
function svgToDataUrl(rawSvg = '') {
  const str = String(rawSvg || '').trim();
  const match = str.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return null;
  let svg = match[0];
  if (!/xmlns=/i.test(svg)) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bwidth=/i.test(svg.split('>')[0])) {
    svg = svg.replace(/<svg/i, '<svg width="640" height="300"');
  }
  svg = sanitizeSvgXmlForCrossPlatform(svg);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * Generate 1 diagram/ilustrasi SVG edukatif menggunakan Google Gemini API Sekolah
 * (Bebas batas 45 detik Pollinations & 100% sesuai teks pertanyaan soal)
 */
export async function generateAiDiagramImage(promptOrQuestionText = '') {
  const geminiKey = getSavedGeminiApiKey() || (await fetchSchoolGeminiApiKey());
  if (!geminiKey) {
    throw new Error('Google Gemini API Key sekolah belum diatur di menu Identitas Lembaga.');
  }

  const prompt = `Buat ilustrasi/diagram vektor edukatif untuk soal ujian SMP berikut:
"${String(promptOrQuestionText || 'materi pembelajaran').trim()}"

Aturan Wajib:
- Kembalikan HANYA kode SVG murni valid: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 300">...</svg>
- Latar belakang putih bersih (#ffffff), desain rapi, berwarna modern & edukatif, label teks Bahasa Indonesia jelas terbaca.
- Kompatibel Android SVG 1.1: JANGAN gunakan orient="auto-start-reverse" pada <marker> (wajib pakai orient="auto"), jangan gunakan <foreignObject> atau <script>.
- Jangan sertakan teks penjelasan di luar tag <svg>...</svg>.`;

  const { result } = await callGeminiWithSmartFallback({
    apiKey: geminiKey,
    timeoutMs: 40000,
    body: {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.7 },
    },
    validateAndExtract: (textContent) => svgToDataUrl(textContent),
  });

  return result;
}

/**
 * Resolusi akhir apakah butir soal menggunakan gambar_url berdasarkan imageMode & respons AI
 */
function resolveItemImage({ rawItem, tpText, pertanyaan, namaMapel, imageMode = 'auto', indexSeed = 0 }) {
  if (imageMode === 'none') {
    return { butuh_gambar: false, gambar_url: null };
  }

  // Prioritas 1: Gunakan diagram SVG akurat yang langsung dibuat oleh Google Gemini
  const svgDataUrl = rawItem?.svg_diagram ? svgToDataUrl(rawItem.svg_diagram) : null;
  if (svgDataUrl) {
    return {
      butuh_gambar: true,
      gambar_url: svgDataUrl,
    };
  }

  // Jangan gunakan Pollinations image URL karena terkena batas "Free limit reached (1 image / 45s)"
  return { butuh_gambar: false, gambar_url: null };
}

/**
 * Fallback Generator Cerdas Kontekstual Kurikulum SMP (digunakan jika koneksi cloud AI terputus/timeout)
 */
function generateContextualFallbackItem({
  jenisSoal,
  tpText,
  namaMapel,
  tingkatKelas,
  cognitiveLevel,
  isMatematika,
  imageMode = 'auto',
  indexSeed,
}) {
  const coreTopic = extractCoreTopicFromTP(tpText);
  const fullTp = String(tpText || coreTopic).trim();
  const keys = ['A', 'B', 'C', 'D'];
  const chosenKey = keys[indexSeed % 4];

  const attachImageMeta = (itemObj, customVisualPrompt = '') => {
    const imgInfo = resolveItemImage({
      rawItem: customVisualPrompt
        ? { butuh_gambar: true, image_prompt: customVisualPrompt }
        : null,
      tpText: fullTp,
      pertanyaan: itemObj.pertanyaan,
      namaMapel,
      imageMode,
      indexSeed,
    });
    return {
      ...itemObj,
      butuh_gambar: imgInfo.butuh_gambar,
      gambar_url: imgInfo.gambar_url,
    };
  };

  // Jika Mata Pelajaran Matematika, hasilkan soal dengan notasi LaTeX ($...$) yang bervariasi
  if (isMatematika) {
    const a = ((indexSeed * 3) % 7) + 2;
    const b = ((indexSeed * 5) % 9) + 3;
    const xVal = ((indexSeed * 2) % 6) + 2;
    const c = a * xVal + b;

    if (jenisSoal === 'pg') {
      const variants = [
        {
          q: `Berdasarkan kompetensi "${coreTopic}" pada Kelas ${tingkatKelas}, diketahui persamaan linear $${a}x + ${b} = ${c}$. Nilai $x$ yang memenuhi persamaan tersebut adalah...`,
          correct: `$x = ${xVal}$`,
          distractors: [`$x = ${xVal + 2}$`, `$x = ${Math.max(1, xVal - 1)}$`, `$x = ${xVal + 4}$`],
          visualPrompt: '',
        },
        {
          q: `Dalam penerapan materi "${coreTopic}", jika suatu fungsi dinyatakan dengan $f(x) = ${a}x - ${b}$, maka nilai dari $f(${xVal})$ adalah...`,
          correct: `$${a * xVal - b}$`,
          distractors: [`$${a * xVal + b}$`, `$${a + xVal - b}$`, `$${(a + 1) * xVal - b}$`],
          visualPrompt: '',
        },
        {
          q: `Perhatikan gambar ilustrasi bangun datar terkait "${coreTopic}" berikut! Sebuah bangun persegi panjang memiliki ukuran panjang $(${a}x + 1)\\text{ cm}$ dan lebar $${b}\\text{ cm}$. Jika $x = ${xVal}$, maka luas bangun tersebut adalah...`,
          correct: `$${(a * xVal + 1) * b}\\text{ cm}^2$`,
          distractors: [
            `$${(a * xVal + 1 + b) * 2}\\text{ cm}^2$`,
            `$${a * xVal * b}\\text{ cm}^2$`,
            `$${(a * xVal + b) * 2}\\text{ cm}^2$`,
          ],
          visualPrompt: `Geometric rectangle diagram with length and width measurement lines for mathematics class`,
        },
        {
          q: `Terkait tujuan pembelajaran "${coreTopic}", hasil penyederhanaan bentuk aljabar dari $${a}(x + ${b}) + ${xVal}x$ adalah...`,
          correct: `$${a + xVal}x + ${a * b}$`,
          distractors: [
            `$${a + xVal}x + ${b}$`,
            `$${a * xVal}x + ${a * b}$`,
            `$${a}x + ${a * b + xVal}$`,
          ],
          visualPrompt: '',
        },
      ];
      const v = variants[indexSeed % variants.length];
      const optionsMap = {};
      let dIdx = 0;
      keys.forEach((k) => {
        if (k === chosenKey) {
          optionsMap[k] = v.correct;
        } else {
          optionsMap[k] = v.distractors[dIdx++];
        }
      });

      return attachImageMeta(
        {
          jenis_soal: 'pg',
          pertanyaan: v.q,
          opsi_a: optionsMap.A,
          opsi_b: optionsMap.B,
          opsi_c: optionsMap.C,
          opsi_d: optionsMap.D,
          kunci_jawaban: chosenKey,
          rubrik_esai: '',
          tp_sumber: fullTp,
        },
        v.visualPrompt
      );
    }

    if (jenisSoal === 'isian') {
      return attachImageMeta({
        jenis_soal: 'isian',
        pertanyaan: `Pada materi "${coreTopic}", tentukan nilai $x$ yang memenuhi persamaan $${a}x + ${b} = ${c}$!`,
        opsi_a: '',
        opsi_b: '',
        opsi_c: '',
        opsi_d: '',
        kunci_jawaban: `${xVal}`,
        rubrik_esai: '',
        tp_sumber: fullTp,
      });
    }

    return attachImageMeta({
      jenis_soal: 'esai',
      pertanyaan: `Jelaskan langkah-langkah penyelesaian masalah matematika terkait "${coreTopic}" jika diketahui persamaan $${a}x + ${b} = ${c}$, lalu buktikan kebenaran hasilnya dengan substitusi!`,
      opsi_a: '',
      opsi_b: '',
      opsi_c: '',
      opsi_d: '',
      kunci_jawaban: '',
      rubrik_esai: `1) Menguraikan konsep ${coreTopic} dengan benar; 2) Mengurangkan kedua ruas dengan ${b} sehingga diperoleh $${a}x = ${c - b}$; 3) Membagi kedua ruas dengan ${a} sehingga diperoleh $x = ${xVal}$; 4) Membuktikan substitusi $${a}(${xVal}) + ${b} = ${c}$ bernilai benar.`,
      tp_sumber: fullTp,
    });
  }

  // Untuk Mata Pelajaran Umum (Selain Matematika)
  if (jenisSoal === 'pg') {
    const stems = [
      `Perhatikan pernyataan berikut terkait materi ${namaMapel} Kelas ${tingkatKelas}! Dalam mempelajari "${coreTopic}", langkah atau prinsip utama yang paling tepat diterapkan adalah...`,
      `Perhatikan ilustrasi fenomena terkait "${coreTopic}" pada mata pelajaran ${namaMapel} berikut! Berdasarkan konsep yang benar, kesimpulan analisis yang tepat bagi siswa Kelas ${tingkatKelas} adalah...`,
      `Mengapa pemahaman mengenai "${coreTopic}" sangat penting dalam penerapan materi ${namaMapel} di kehidupan sehari-hari?`,
      `Manakah di antara contoh kasus berikut yang merupakan penerapan langsung dari konsep "${coreTopic}" secara tepat?`,
    ];

    const correctAnswers = [
      `Menerapkan konsep ${coreTopic} secara sistematis sesuai kaidah dan prosedur pada mata pelajaran ${namaMapel}`,
      `Mengidentifikasi unsur-unsur utama dalam ${coreTopic} serta menghubungkannya dengan konteks permasalahan secara akurat`,
      `Membantu menyelesaikan permasalahan praktis yang berkaitan dengan ${coreTopic} secara efektif dan terukur`,
      `Menggunakan prinsip kerja ${coreTopic} untuk menganalisis data dan menarik kesimpulan yang valid`,
    ];

    const distractorPool = [
      `Mengabaikan tahapan dasar dalam ${coreTopic} dan hanya berfokus pada hasil akhir tanpa verifikasi`,
      `Menghafalkan istilah pada ${coreTopic} tanpa memahami fungsi maupun penerapannya dalam konteks nyata`,
      `Mengganti prosedur utama ${coreTopic} dengan asumsi subjektif yang tidak berkaitan dengan materi ${namaMapel}`,
    ];

    const vIdx = indexSeed % stems.length;
    const optionsMap = {};
    let dIdx = 0;
    keys.forEach((k) => {
      if (k === chosenKey) {
        optionsMap[k] = correctAnswers[vIdx];
      } else {
        optionsMap[k] = distractorPool[dIdx++];
      }
    });

    return attachImageMeta(
      {
        jenis_soal: 'pg',
        pertanyaan: stems[vIdx],
        opsi_a: optionsMap.A,
        opsi_b: optionsMap.B,
        opsi_c: optionsMap.C,
        opsi_d: optionsMap.D,
        kunci_jawaban: chosenKey,
        rubrik_esai: '',
        tp_sumber: fullTp,
      },
      vIdx === 1 ? `Educational illustration of ${coreTopic} in ${namaMapel}` : ''
    );
  }

  if (jenisSoal === 'isian') {
    return attachImageMeta({
      jenis_soal: 'isian',
      pertanyaan: `Sebutkan konsep atau istilah utama yang dipelajari pada tujuan pembelajaran: "${fullTp}" dalam mata pelajaran ${namaMapel}!`,
      opsi_a: '',
      opsi_b: '',
      opsi_c: '',
      opsi_d: '',
      kunci_jawaban: coreTopic,
      rubrik_esai: '',
      tp_sumber: fullTp,
    });
  }

  return attachImageMeta({
    jenis_soal: 'esai',
    pertanyaan: `Jelaskan secara lengkap bagaimana penerapan konsep "${coreTopic}" dalam mata pelajaran ${namaMapel} Kelas ${tingkatKelas}, serta berikan contoh nyata penggunaannya! (${cognitiveLevel || 'Menengah/Susah'})`,
    opsi_a: '',
    opsi_b: '',
    opsi_c: '',
    opsi_d: '',
    kunci_jawaban: '',
    rubrik_esai: `1) Menjelaskan pengertian dan konsep dasar ${coreTopic} dengan tepat; 2) Menguraikan cara kerja atau tahapan penerapan ${coreTopic}; 3) Memberikan minimal satu contoh penerapan nyata yang relevan dengan materi ${namaMapel} Kelas ${tingkatKelas}.`,
    tp_sumber: fullTp,
  });
}

/**
 * Ekstrak objek JSON dari respons teks LLM (menangani blok markdown ```json ... ```)
 */
function parseJsonFromLLMText(rawText) {
  if (!rawText) return null;
  let cleaned = String(rawText).trim();

  // Hilangkan pembungkus ```json ... ``` jika ada
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  try {
    return JSON.parse(cleaned);
  } catch (e) {
    // Cari kurung kurawal pertama dan terakhir atau kurung siku
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch (err2) {
        // ignore
      }
    }
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      try {
        return { soal: JSON.parse(cleaned.slice(firstBracket, lastBracket + 1)) };
      } catch (err3) {
        // ignore
      }
    }
  }
  return null;
}

/**
 * Validasi & normalisasi item soal hasil AI agar selalu lengkap dan opsi PG tidak kembar
 */
function normalizeAndValidateItem(rawItem, spec, context, indexSeed) {
  if (!rawItem || typeof rawItem !== 'object') {
    return generateContextualFallbackItem({
      ...context,
      jenisSoal: spec.jenis_soal,
      tpText: spec.tp_text,
      indexSeed,
    });
  }

  const jenis = spec.jenis_soal;
  const pertanyaan = String(rawItem.pertanyaan || '').trim();
  if (!pertanyaan || pertanyaan.length < 10) {
    return generateContextualFallbackItem({
      ...context,
      jenisSoal: spec.jenis_soal,
      tpText: spec.tp_text,
      indexSeed,
    });
  }

  const imgInfo = resolveItemImage({
    rawItem,
    tpText: spec.tp_text,
    pertanyaan,
    namaMapel: context.namaMapel,
    imageMode: context.imageMode || 'auto',
    indexSeed,
  });

  if (jenis === 'pg') {
    const a = String(rawItem.opsi_a || '').trim();
    const b = String(rawItem.opsi_b || '').trim();
    const c = String(rawItem.opsi_c || '').trim();
    const d = String(rawItem.opsi_d || '').trim();
    const uniqueOpts = new Set([a.toLowerCase(), b.toLowerCase(), c.toLowerCase(), d.toLowerCase()]);

    // Pastikan ke-4 opsi terisi dan tidak ada yang kembar identik
    if (!a || !b || !c || !d || uniqueOpts.size < 4) {
      return generateContextualFallbackItem({
        ...context,
        jenisSoal: 'pg',
        tpText: spec.tp_text,
        indexSeed,
      });
    }

    let kunci = String(rawItem.kunci_jawaban || 'A').trim().toUpperCase();
    if (!['A', 'B', 'C', 'D'].includes(kunci)) kunci = 'A';

    return {
      jenis_soal: 'pg',
      pertanyaan,
      opsi_a: a,
      opsi_b: b,
      opsi_c: c,
      opsi_d: d,
      kunci_jawaban: kunci,
      rubrik_esai: '',
      tp_sumber: spec.tp_text,
      butuh_gambar: imgInfo.butuh_gambar,
      gambar_url: imgInfo.gambar_url,
    };
  }

  if (jenis === 'isian') {
    const kunci = String(rawItem.kunci_jawaban || '').trim();
    if (!kunci) {
      return generateContextualFallbackItem({
        ...context,
        jenisSoal: 'isian',
        tpText: spec.tp_text,
        indexSeed,
      });
    }
    return {
      jenis_soal: 'isian',
      pertanyaan,
      opsi_a: '',
      opsi_b: '',
      opsi_c: '',
      opsi_d: '',
      kunci_jawaban: kunci,
      rubrik_esai: '',
      tp_sumber: spec.tp_text,
      butuh_gambar: imgInfo.butuh_gambar,
      gambar_url: imgInfo.gambar_url,
    };
  }

  // Esai
  const rubrik = String(rawItem.rubrik_esai || rawItem.kunci_jawaban || '').trim();
  if (!rubrik) {
    return generateContextualFallbackItem({
      ...context,
      jenisSoal: 'esai',
      tpText: spec.tp_text,
      indexSeed,
    });
  }

  return {
    jenis_soal: 'esai',
    pertanyaan,
    opsi_a: '',
    opsi_b: '',
    opsi_c: '',
    opsi_d: '',
    kunci_jawaban: '',
    rubrik_esai: rubrik,
    tp_sumber: spec.tp_text,
    butuh_gambar: imgInfo.butuh_gambar,
    gambar_url: imgInfo.gambar_url,
  };
}

/**
 * Susun prompt sistem & user untuk satu batch soal
 */
function buildBatchPrompt(batchSpecs, context) {
  const {
    namaMapel,
    tingkatKelas,
    jenisUjian,
    cognitiveLevel,
    isMatematika,
    customInstruction,
    imageMode = 'auto',
    minEsaiWords = 5,
  } = context;

  const rawMinEsai = parseInt(minEsaiWords, 10);
  const safeMinEsaiWords = Number.isNaN(rawMinEsai) ? 5 : Math.max(1, Math.min(50, rawMinEsai));
  const maxIsianWords = Math.max(1, safeMinEsaiWords - 1);

  const mathInstruction = isMatematika
    ? 'PENTING UNTUK MATEMATIKA: Bungkus semua rumus, ekspresi aljabar, pecahan, pangkat, akar, atau persamaan matematika menggunakan tanda dolar tunggal $...$ (format LaTeX KaTeX, contoh: $\\frac{2}{3}$, $x^2 + 5x + 6 = 0$, $\\sqrt{144}$).'
    : 'JANGAN gunakan kode LaTeX matematika ($...$) kecuali benar-benar diperlukan.';

  const imageInstruction =
    imageMode === 'none'
      ? 'Set "butuh_gambar": false dan "svg_diagram": "" untuk semua soal.'
      : imageMode === 'all'
        ? `Set "butuh_gambar": true untuk SEMUA soal, dan WAJIB buat ilustrasi/diagram vektor edukatif pada field "svg_diagram" berupa kode <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 300">...</svg> yang rapi, berwarna modern, latar putih (#ffffff), teks mudah dibaca, kompatibel SVG 1.1 Android (bila pakai <marker> wajib orient="auto", DILARANG orient="auto-start-reverse" maupun <foreignObject>), dan 100% sesuai dengan isi soal tersebut.`
        : `PENENTUAN GAMBAR DIAGRAM SVG OTOMATIS ("butuh_gambar" & "svg_diagram"):
   - Analisis setiap butir soal: hanya set "butuh_gambar": true jika soal tersebut BENAR-BENAR terbantu oleh ilustrasi/diagram visual (contoh: ilustrasi toolbar/ikon aplikasi, tabel data, flowchart, bangun geometri dengan ukuran, rangkaian listrik, grafik, atau bagan konsep).
   - Jika "butuh_gambar": true, WAJIB isi "svg_diagram" dengan kode <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 300">...</svg> yang bersih, rapi, berwarna edukatif, berlatar putih (#ffffff), kompatibel SVG 1.1 Android (bila pakai <marker> wajib orient="auto", DILARANG orient="auto-start-reverse" maupun <foreignObject>), dan 100% relevan dengan soal (tidak boleh kosong).
   - Jika soal cukup dengan teks saja, set "butuh_gambar": false dan "svg_diagram": "".`;

  const systemPrompt = `Anda adalah Pakar Penyusun Soal Ujian CBT Kurikulum Merdeka tingkat SMP di Indonesia.
Tugas Anda adalah membuat butir soal ujian berkualitas tinggi yang setara dengan soal ujian resmi sekolah berdasarkan daftar Tujuan Pembelajaran (TP) yang diberikan.
Aturan Wajib:
1. Bahasa Indonesia yang baku, jelas, edukatif, dan sesuai tingkat perkembangan siswa SMP Kelas ${tingkatKelas || '7/8/9'}.
2. KUALITAS & KONTEKSTUALITAS SOAL (SANGAT PENTING):
   - Setiap soal WAJIB menguji pemahaman materi NYATA dan SPESIFIK (gunakan studi kasus konkrit, contoh rumus/fungsi nyata seperti VLOOKUP/IF/SUM, potongan pseudocode/kode program, data tabel/peristiwa, fenomena alam/sosial, atau istilah teknis asli).
   - DILARANG KERAS membuat soal meta/generik seperti "Dalam mempelajari materi X, langkah utama yang paling tepat diterapkan adalah..." atau "Mengapa pemahaman mengenai X sangat penting dalam kehidupan sehari-hari?".
3. Untuk soal Pilihan Ganda ("pg"):
   - Wajib memiliki 4 pilihan jawaban ("opsi_a", "opsi_b", "opsi_c", "opsi_d") yang RINGKAS, SPESIFIK, masuk akal secara keilmuan, dan setara panjangnya.
   - DILARANG KERAS membuat opsi pengecoh negatif buatan seperti "Mengabaikan tahapan dasar...", "Menghafalkan istilah tanpa memahami...", atau "Mengganti prosedur dengan asumsi subjektif...".
   - DILARANG membuat opsi jawaban yang kembar/sama!
   - Sebarkan letak "kunci_jawaban" secara acak merata antara "A", "B", "C", dan "D".
4. Untuk soal Jawaban Singkat ("isian"):
   - Pertanyaan WAJIB menuntut jawaban singkat, padat, dan eksak MAKSIMAL ${maxIsianWords} kata (harus di bawah batas minimal Esai yaitu ${safeMinEsaiWords} kata).
   - Isi "kunci_jawaban" dengan jawaban singkat yang tepat maksimal ${maxIsianWords} kata per alternatif. DILARANG membuat kunci jawaban singkat sepanjang ${safeMinEsaiWords} kata atau lebih.
5. Untuk soal Esai / Uraian ("esai"):
   - ${safeMinEsaiWords <= 1 ? 'Pertanyaan menuntut jawaban terbuka/uraian yang jelas (mendukung jawaban ringkas maupun panjang).' : `Pertanyaan WAJIB menuntut uraian penalaran/penjelasan komprehensif (bukan sekadar jawaban singkat ${maxIsianWords} kata).`}
   - Isi "rubrik_esai" dengan pedoman jawaban/uraian ${safeMinEsaiWords <= 1 ? 'yang jelas dan tepat' : `MINIMAL ${safeMinEsaiWords} kata`} yang memuat konsep kunci, langkah penyelesaian, dan indikator penilaian untuk koreksi AI.
6. ${mathInstruction}
7. ${imageInstruction}
8. Kembalikan HANYA JSON murni yang valid dengan struktur:
{
  "soal": [
    {
      "jenis_soal": "pg" | "isian" | "esai",
      "pertanyaan": "...",
      "opsi_a": "...",
      "opsi_b": "...",
      "opsi_c": "...",
      "opsi_d": "...",
      "kunci_jawaban": "A" | "B" | "C" | "D" | "jawaban singkat",
      "rubrik_esai": "...",
      "butuh_gambar": true | false,
      "svg_diagram": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 640 300'>...</svg> jika butuh_gambar true, selain itu string kosong"
    }
  ]
}`;

  const requestedListText = batchSpecs
    .map(
      (item, idx) =>
        `${idx + 1}. Jenis: "${item.jenis_soal.toUpperCase()}" | Tujuan Pembelajaran (TP): "${item.tp_text}"`
    )
    .join('\n');

  const userPrompt = `Mata Pelajaran: ${namaMapel || 'Umum'}
Tingkat Kelas: SMP Kelas ${tingkatKelas || '7'}
Jenis Evaluasi: ${jenisUjian || 'Ujian Sekolah / CBT'}
Tingkat Kesulitan: ${cognitiveLevel || 'Campuran (Mudah, Menengah, Susah)'}
${customInstruction ? `Instruksi Tambahan Guru: ${customInstruction}\n` : ''}
Buatkan tepat ${batchSpecs.length} butir soal berbeda yang berkorespondensi urut 1-ke-1 dengan daftar spesifikasi berikut:
${requestedListText}

Pastikan setiap soal benar-benar menguji Tujuan Pembelajaran (TP) pada nomor tersebut dan kembalikan dalam format JSON {"soal": [...]} dengan tepat ${batchSpecs.length} elemen.`;

  return { systemPrompt, userPrompt };
}

/**
 * Panggil AI untuk 1 batch spesifikasi soal (Gemini API -> Pollinations Cloud AI dengan Auto-Retry)
 */
async function requestBatchFromAI(batchSpecs, context, batchOffset = 0, progressMeta = null) {
  const { systemPrompt, userPrompt } = buildBatchPrompt(batchSpecs, context);
  const geminiKey = getSavedGeminiApiKey() || (await fetchSchoolGeminiApiKey());

  // 1. Jika ada Google Gemini API Key (Prioritas Utama: Gemini 3.1 Flash Lite 500 RPD + Auto-Retry 503 + Cooldown)
  if (geminiKey) {
    const { result } = await callGeminiWithSmartFallback({
      apiKey: geminiKey,
      timeoutMs: 60000,
      body: {
        contents: [
          {
            role: 'user',
            parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }],
          },
        ],
        generationConfig: {
          temperature: 0.7,
          responseMimeType: 'application/json',
        },
      },
      validateAndExtract: (textContent) => {
        const parsed = parseJsonFromLLMText(textContent);
        const items = Array.isArray(parsed?.soal)
          ? parsed.soal
          : Array.isArray(parsed)
          ? parsed
          : null;
        if (items && items.length > 0) {
          return batchSpecs.map((spec, idx) =>
            normalizeAndValidateItem(items[idx], spec, context, batchOffset + idx)
          );
        }
        return null;
      },
      onStatusNotice: (noticeText) => {
        if (progressMeta?.onProgress) {
          progressMeta.onProgress({
            completed: progressMeta.completed,
            total: progressMeta.total,
            batchIndex: progressMeta.batchIndex,
            totalBatches: progressMeta.totalBatches,
            stageText: noticeText,
          });
        }
      },
    });
    return result;
  }

  // 2. Cloud AI Tanpa API Key (Pollinations OpenAI-compatible Endpoint + Auto-Retry jika antrean 45 detik)
  let lastCloudError = '';
  const maxAttempts = 2;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 75000);

      const res = await fetch('https://text.pollinations.ai/openai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: 'openai',
          temperature: 0.7,
          seed: Math.floor(Math.random() * 100000),
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          response_format: { type: 'json_object' },
        }),
      });

      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        const rawContent = data?.choices?.[0]?.message?.content || '';
        const parsed = parseJsonFromLLMText(rawContent);
        const items = Array.isArray(parsed?.soal) ? parsed.soal : Array.isArray(parsed) ? parsed : null;

        if (items && items.length > 0) {
          return batchSpecs.map((spec, idx) =>
            normalizeAndValidateItem(items[idx], spec, context, batchOffset + idx)
          );
        }
        lastCloudError = 'Format JSON respons AI tidak valid.';
      } else {
        const errBody = await res.text().catch(() => '');
        if ((res.status === 402 || res.status === 429) && attempt < maxAttempts) {
          const waitSec = extractRetrySeconds(errBody);
          for (let s = waitSec; s > 0; s--) {
            if (progressMeta?.onProgress) {
              progressMeta.onProgress({
                completed: progressMeta.completed,
                total: progressMeta.total,
                batchIndex: progressMeta.batchIndex,
                totalBatches: progressMeta.totalBatches,
                stageText: `Antrean AI Cloud gratis penuh (1 permintaan / 45 detik per IP). Mencoba ulang otomatis dalam ${s} detik...`,
              });
            }
            await sleep(1000);
          }
          continue;
        }
        lastCloudError =
          res.status === 402 || res.status === 429
            ? 'Batas antrean AI Cloud gratis tercapai (1 permintaan per 45 detik per IP sekolah).'
            : `Server AI mengembalikan status ${res.status}.`;
      }
    } catch (err) {
      lastCloudError =
        err?.name === 'AbortError'
          ? 'Waktu tunggu AI Cloud habis (timeout).'
          : err?.message || 'Koneksi ke AI Cloud terputus.';
    }
  }

  throw new Error(
    `Gagal menyusun soal dengan AI Cloud: ${lastCloudError} Silakan tunggu ±45 detik lalu coba lagi, atau masukkan Google Gemini API Key gratis (dari aistudio.google.com) pada kolom API Key agar hasil instan dan setara Gemini Desktop.`
  );
}

/**
 * Fungsi Utama: Generate Soal Massal dari Daftar Tujuan Pembelajaran (TP)
 * Mendukung hingga 50 soal sekaligus dengan pembagian merata antar TP & auto-batching
 */
export async function generateQuestionsFromTP({
  tpList = [],
  jumlahPg = 0,
  jumlahIsian = 0,
  jumlahEsai = 0,
  namaMapel = 'Mata Pelajaran',
  tingkatKelas = '7',
  jenisUjian = 'PSTS',
  cognitiveLevel = 'Campuran Proporsional (Mudah, Menengah, Susah)',
  isMatematika = false,
  customInstruction = '',
  imageMode = 'auto',
  minEsaiWords = 5,
  onProgress = null,
}) {
  const cleanTpList = (tpList || [])
    .map((tp) => (typeof tp === 'string' ? tp.trim() : String(tp?.tujuan_pembelajaran || '').trim()))
    .filter(Boolean);

  if (cleanTpList.length === 0) {
    throw new Error('Pilih minimal 1 Tujuan Pembelajaran (TP) terlebih dahulu.');
  }

  const pgCount = Math.max(0, parseInt(jumlahPg, 10) || 0);
  const isianCount = Math.max(0, parseInt(jumlahIsian, 10) || 0);
  const esaiCount = Math.max(0, parseInt(jumlahEsai, 10) || 0);
  const totalRequested = pgCount + isianCount + esaiCount;

  if (totalRequested <= 0) {
    throw new Error('Masukkan jumlah butir soal (PG, Isian Singkat, atau Esai) minimal 1 soal.');
  }

  if (totalRequested > MAX_BULK_QUESTIONS) {
    throw new Error(`Maksimal generate sekaligus adalah ${MAX_BULK_QUESTIONS} butir soal.`);
  }

  // Distribusi merata (round-robin) setiap jenis soal ke daftar TP yang dipilih
  const allSpecs = [];
  let tpCursor = 0;

  for (let i = 0; i < pgCount; i++) {
    allSpecs.push({
      jenis_soal: 'pg',
      tp_text: cleanTpList[tpCursor % cleanTpList.length],
    });
    tpCursor++;
  }
  for (let i = 0; i < isianCount; i++) {
    allSpecs.push({
      jenis_soal: 'isian',
      tp_text: cleanTpList[tpCursor % cleanTpList.length],
    });
    tpCursor++;
  }
  for (let i = 0; i < esaiCount; i++) {
    allSpecs.push({
      jenis_soal: 'esai',
      tp_text: cleanTpList[tpCursor % cleanTpList.length],
    });
    tpCursor++;
  }

  // Pecah ke dalam gelombang (batches) @10 soal agar cepat & tidak terpotong (truncated)
  const batches = [];
  for (let i = 0; i < allSpecs.length; i += BATCH_SIZE) {
    batches.push(allSpecs.slice(i, i + BATCH_SIZE));
  }

  const context = {
    namaMapel,
    tingkatKelas,
    jenisUjian,
    cognitiveLevel,
    isMatematika,
    customInstruction,
    imageMode,
    minEsaiWords,
  };

  const results = [];

  for (let bIdx = 0; bIdx < batches.length; bIdx++) {
    const batch = batches[bIdx];
    if (typeof onProgress === 'function') {
      onProgress({
        completed: results.length,
        total: totalRequested,
        batchIndex: bIdx + 1,
        totalBatches: batches.length,
        stageText: `Menyusun soal dengan AI (Gelombang ${bIdx + 1}/${batches.length} • ${results.length}/${totalRequested} soal)...`,
      });
    }

    const batchItems = await requestBatchFromAI(batch, context, results.length, {
      onProgress,
      completed: results.length,
      total: totalRequested,
      batchIndex: bIdx + 1,
      totalBatches: batches.length,
    });
    results.push(...batchItems);
  }

  if (typeof onProgress === 'function') {
    onProgress({
      completed: results.length,
      total: totalRequested,
      batchIndex: batches.length,
      totalBatches: batches.length,
      stageText: `Selesai menyusun ${results.length} butir soal!`,
    });
  }

  return results;
}

