import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '../../services/supabaseClient';
import Swal from 'sweetalert2';
import {
  Video, ShieldAlert, ShieldCheck, Clock, Users, ArrowLeft,
  AlertTriangle, MessageSquare, PlusCircle, PauseCircle, PlayCircle,
  Ban, RotateCcw, Lock, Unlock, CheckCircle2, RefreshCw, Eye, StopCircle, Radio, MicOff, Camera,
  Building, Printer, FileText, X, Search, PenTool
} from 'lucide-react';
import SignatureCanvas from '../../components/cbt/SignatureCanvas';
import {
  calculateCbtFinalScore,
  resolveCbtSkemaKonversi,
  DEFAULT_CBT_KKM,
  fetchMapelKkm,
} from '../../services/cbt/scoringService';
import {
  evaluateShortAnswer,
  evaluateAnswersBatchWithAI,
  evaluateEssayLocalFallback,
} from '../../services/cbt/aiGradingService';
import { getSapaanPegawai } from '../../utils/sapaanHelper';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';

/**
 * Teks otomatis bergeser kanan-ke-kiri (marquee) HANYA jika panjang teks melebihi lebar wadahnya.
 */
function MarqueeText({ children, className = '', as: Tag = 'span' }) {
  const containerRef = useRef(null);
  const measureRef = useRef(null);
  const [overflowState, setOverflowState] = useState({ isOverflow: false, duration: 8 });

  useEffect(() => {
    const check = () => {
      const container = containerRef.current;
      const measure = measureRef.current;
      if (!container || !measure) return;
      const cs = window.getComputedStyle(container);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      const availableW = container.clientWidth - padX;
      const sw = measure.scrollWidth;
      const isOver = availableW > 0 && sw > availableW + 0.5;
      const dur = Math.max(5.5, Number(((sw + 24) / 28).toFixed(2)));
      setOverflowState((prev) =>
        prev.isOverflow === isOver && Math.abs(prev.duration - dur) < 0.2
          ? prev
          : { isOverflow: isOver, duration: dur }
      );
    };

    check();
    const rafId = requestAnimationFrame(check);
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(check).catch(() => {});
    }
    let ro;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(check);
      ro.observe(containerRef.current);
      if (measureRef.current) ro.observe(measureRef.current);
    }
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [children]);

  return (
    <Tag ref={containerRef} className={`cbt-marquee-wrap block overflow-hidden whitespace-nowrap ${className}`}>
      {overflowState.isOverflow ? (
        <span
          className="cbt-marquee-track"
          style={{ '--marquee-duration': `${overflowState.duration}s` }}
        >
          <span ref={measureRef} className="inline-block pr-6">{children}</span>
          <span aria-hidden="true" className="inline-block pr-6">{children}</span>
        </span>
      ) : (
        <span ref={measureRef} className="inline-block">{children}</span>
      )}
    </Tag>
  );
}
import { autoFinalizeExpiredCbtSessions } from '../../services/cbt/cbtAutoFinalizeService';
import {
  resolveJadwalRemedialSusulanFlags,
  extractRemedialBaseScore,
  countAnsweredQuestions,
  fetchRegularPassingContextForJadwals,
  computeMinRegularPassingScoreFromRows,
  applyRemedialSusulanScoreRule,
} from '../../utils/cbtRemedialSusulanHelper';

export default function CbtRuangPengawas() {
  const { jadwalId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const stickyHeaderRef = useStickyPageHeader();

  const urlRuangId = searchParams.get('ruangId') || 'semua';
  const urlKelas = searchParams.get('kelas') || 'semua';
  const [selectedRuangId, setSelectedRuangId] = useState(urlRuangId);
  const [selectedKelas, setSelectedKelas] = useState(urlKelas);
  const [modeFilter, setModeFilter] = useState('semua'); // 'semua' | 'remedial_susulan' | 'remedial' | 'susulan'
  const [searchQuery, setSearchQuery] = useState('');
  const [ruangList, setRuangList] = useState([]);
  const [activeRuangTabs, setActiveRuangTabs] = useState([]);

  const [jadwal, setJadwal] = useState(null);
  const [mapelKkm, setMapelKkm] = useState(DEFAULT_CBT_KKM);
  const [sesiList, setSesiList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [initialLoading, setInitialLoading] = useState(true);

  // Live Video Feed & Kehadiran Siswa Realtime
  const [liveVideoFeeds, setLiveVideoFeeds] = useState({}); // { [siswaId]: { image, timestamp, faceStatus } }
  const [studentPresence, setStudentPresence] = useState({}); // { [siswaId]: { timestamp, isOpen, sisaDetik, isTimerPaused, lastUpdatedTs } }
  const [previewStudent, setPreviewStudent] = useState(null);
  const [nowTs, setNowTs] = useState(Date.now());
  const [isGlobalTimerPaused, setIsGlobalTimerPaused] = useState(false);

  // Timer deteksi liveness & tick detik waktu ujian (update setiap 1 detik)
  useEffect(() => {
    const t = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Sinkron status hentikan_timer global agar countdown pengawas akurat & tidak melompat-lompat
  useEffect(() => {
    const loadTimerSetting = async () => {
      try {
        const { data } = await supabase
          .from('cbt_pengaturan_ujian')
          .select('hentikan_timer')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data) setIsGlobalTimerPaused(Boolean(data.hentikan_timer));
      } catch (_e) {}
    };
    loadTimerSetting();

    const settingChan = supabase
      .channel(`cbt_pengawas_setting_${jadwalId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cbt_pengaturan_ujian' },
        (payload) => {
          if (payload?.new && payload.new.hentikan_timer !== undefined) {
            setIsGlobalTimerPaused(Boolean(payload.new.hentikan_timer));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(settingChan);
    };
  }, [jadwalId]);

  // Modal Kirim Pesan
  const [isMsgModalOpen, setIsMsgModalOpen] = useState(false);
  const [targetSesi, setTargetSesi] = useState(null); // null = Pesan Global
  const [pesanTeks, setPesanTeks] = useState('');

  // Modal Tanda Tangan Pengawas Selesai Ujian (3b & 4b)
  const [currentGuru, setCurrentGuru] = useState(() => {
    try {
      const s = localStorage.getItem('user_guru') || localStorage.getItem('user');
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  });
  const [isSignModalOpen, setIsSignModalOpen] = useState(false);
  const [signCatatan, setSignCatatan] = useState(
    'Ujian CBT berlangsung tertib, lancar, dan terkendali.'
  );
  const [signDataUrl, setSignDataUrl] = useState('');
  const [savingSign, setSavingSign] = useState(false);

  useEffect(() => {
    setInitialLoading(true);
    fetchJadwalAndSessions();

    let debounceRefreshTimer = null;
    const scheduleSessionsOnlyRefresh = () => {
      if (debounceRefreshTimer) clearTimeout(debounceRefreshTimer);
      debounceRefreshTimer = setTimeout(async () => {
        try {
          const { data: sesiData } = await supabase
            .from('cbt_sesi_siswa')
            .select('*')
            .eq('jadwal_id', jadwalId);
          if (!sesiData) return;
          const sesiMap = new Map();
          sesiData.forEach((s) => sesiMap.set(String(s.siswa_id), s));
          setSesiList((prev) =>
            prev.map((st) => {
              const found = sesiMap.get(String(st.id));
              if (!found) {
                return {
                  ...st,
                  sesi: {
                    id: null,
                    siswa_id: st.id,
                    status: 'belum_mulai',
                    sisa_detik: st.sesi?.sisa_detik || 5400,
                    total_pelanggaran: 0,
                    nilai_akhir: 0,
                  },
                };
              }
              return { ...st, sesi: found };
            })
          );
        } catch (_err) {}
      }, 2500);
    };

    // 1. Setup Supabase Realtime Postgres Changes (Patch langsung di memori = 0 query DB pada setiap update timer/status!)
    const dbChannel = supabase
      .channel(`cbt_pengawas_db_${jadwalId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'cbt_sesi_siswa', filter: `jadwal_id=eq.${jadwalId}` },
        (payload) => {
          const row = payload?.new;
          if ((payload?.eventType === 'UPDATE' || payload?.eventType === 'INSERT') && row?.siswa_id) {
            let matched = false;
            setSesiList((prev) =>
              prev.map((st) => {
                if (String(st.id) === String(row.siswa_id)) {
                  matched = true;
                  return { ...st, sesi: { ...(st.sesi || {}), ...row } };
                }
                return st;
              })
            );
            if (!matched) scheduleSessionsOnlyRefresh();
          } else {
            scheduleSessionsOnlyRefresh();
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'cbt_jadwal_ujian', filter: `id=eq.${jadwalId}` },
        (payload) => {
          if (payload?.new) {
            setJadwal((prev) => (prev ? { ...prev, ...payload.new } : payload.new));
          }
        }
      )
      .subscribe();

    // 2. Setup Realtime Broadcast untuk Menerima Live Video Kamera & Status Kehadiran Siswa
    const examChannel = supabase
      .channel(`cbt_exam_${jadwalId}`)
      .on('broadcast', { event: 'student_video_feed' }, ({ payload }) => {
        if (payload?.siswaId) {
          const now = Date.now();
          if (payload.cameraEnabled === false) {
            setLiveVideoFeeds((prev) => {
              if (!prev[payload.siswaId]) return prev;
              const next = { ...prev };
              delete next[payload.siswaId];
              return next;
            });
          } else if (payload.image) {
            setLiveVideoFeeds((prev) => ({
              ...prev,
              [payload.siswaId]: {
                image: payload.image,
                timestamp: payload.timestamp || now,
                receivedAt: now,
                faceStatus: payload.faceStatus || 'normal',
              },
            }));
          }
          setStudentPresence((prev) => ({
            ...prev,
            [payload.siswaId]: {
              timestamp: payload.timestamp || now,
              isOpen: payload.isOpen !== false,
              sisaDetik: payload.sisaDetik !== undefined ? payload.sisaDetik : prev[payload.siswaId]?.sisaDetik,
              isTimerPaused: payload.isTimerPaused !== undefined ? Boolean(payload.isTimerPaused) : prev[payload.siswaId]?.isTimerPaused,
              lastUpdatedTs: now,
            },
          }));
        }
      })
      .on('broadcast', { event: 'student_presence' }, ({ payload }) => {
        if (payload?.siswaId) {
          const now = Date.now();
          setStudentPresence((prev) => ({
            ...prev,
            [payload.siswaId]: {
              timestamp: payload.timestamp || now,
              isOpen: payload.isOpen !== false,
              sisaDetik: payload.sisaDetik !== undefined ? payload.sisaDetik : prev[payload.siswaId]?.sisaDetik,
              isTimerPaused: payload.isTimerPaused !== undefined ? Boolean(payload.isTimerPaused) : prev[payload.siswaId]?.isTimerPaused,
              lastUpdatedTs: now,
            },
          }));
        }
      })
      .subscribe();

    // 3. Subscribe channel command pengawas -> siswa & kirim sinyal hemat `proctor_watching` (tiap 30 detik, anti-duplikasi antar pengawas)
    let lastPeerProctorPingAt = 0;
    let proctorWatchInterval = null;
    const sendProctorWatchingPing = (force = false) => {
      const now = Date.now();
      if (!force && now - lastPeerProctorPingAt < 20000) return;
      try {
        cmdChannel
          .send({
            type: 'broadcast',
            event: 'proctor_watching',
            payload: { jadwalId, ts: now },
          })
          .catch(() => {});
      } catch (_e) {}
    };

    const cmdChannel = supabase
      .channel(`cbt_exam_cmd_${jadwalId}`)
      .on('broadcast', { event: 'proctor_watching' }, () => {
        lastPeerProctorPingAt = Date.now();
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          sendProctorWatchingPing(true);
          if (proctorWatchInterval) clearInterval(proctorWatchInterval);
          proctorWatchInterval = setInterval(() => sendProctorWatchingPing(false), 30000);
        }
      });

    // 4. Pemantau batas waktu penyelesaian otomatis (tiap 60 detik saat ruang pengawas terbuka)
    const autoFinalizeInterval = setInterval(async () => {
      const res = await autoFinalizeExpiredCbtSessions(supabase, { jadwalId, force: true });
      if (res?.finalizedCount > 0) {
        fetchJadwalAndSessions(false);
      }
    }, 60000);

    return () => {
      if (debounceRefreshTimer) clearTimeout(debounceRefreshTimer);
      if (proctorWatchInterval) clearInterval(proctorWatchInterval);
      clearInterval(autoFinalizeInterval);
      supabase.removeChannel(dbChannel);
      supabase.removeChannel(examChannel);
      supabase.removeChannel(cmdChannel);
    };
  }, [jadwalId]);

  const fetchJadwalAndSessions = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      // Selesaikan otomatis sesi lama yang sudah melewati batas (18.00 WIB fleksibel / jam_selesai ketat)
      await autoFinalizeExpiredCbtSessions(supabase, { jadwalId });

      // Ambil data jadwal, master ruang, master kelas, peserta ruang, dan sesi siswa secara PARALEL
      const [jRes, rRes, kRes, prRes, sesiRes] = await Promise.all([
        supabase
          .from('cbt_jadwal_ujian')
          .select(`
            *,
            data_kelas(id, nama_kelas),
            data_mapel(nama_mapel),
            data_ruang(id, nama_ruang),
            pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama),
            cbt_bank_soal(total_soal)
          `)
          .eq('id', jadwalId)
          .single(),
        supabase.from('data_ruang').select('id, nama_ruang').order('id'),
        supabase.from('data_kelas').select('id, nama_kelas, ruang_id, data_ruang(id, nama_ruang)').order('id'),
        supabase
          .from('cbt_peserta_ruang')
          .select(`
            id,
            jadwal_id,
            siswa_id,
            ruang_id,
            nomor_meja,
            data_ruang(id, nama_ruang)
          `)
          .eq('jadwal_id', jadwalId),
        supabase.from('cbt_sesi_siswa').select('*').eq('jadwal_id', jadwalId),
      ]);

      const { data: jData, error: jErr } = jRes;
      if (jErr) throw jErr;
      setJadwal(jData);
      if (jData?.mapel_id) {
        const fetchedKkm = await fetchMapelKkm(supabase, jData.mapel_id, DEFAULT_CBT_KKM);
        setMapelKkm(fetchedKkm);
      } else {
        setMapelKkm(DEFAULT_CBT_KKM);
      }

      const rList = rRes.data || [];
      setRuangList(rList);

      const kelasList = kRes.data || [];
      const kelasMap = {};
      kelasList.forEach((k) => {
        if (k.nama_kelas) {
          kelasMap[k.nama_kelas.trim().toLowerCase()] = {
            ruang_id: k.ruang_id,
            ruang_nama: k.data_ruang?.nama_ruang || rList.find((r) => r.id === k.ruang_id)?.nama_ruang || `Ruang ${k.ruang_id}`
          };
        }
      });

      let pRuangData = prRes.data || [];

      // Fallback: Jika jadwal ini belum memiliki entri cbt_peserta_ruang tersendiri,
      // gunakan alokasi ruang peserta terakhir yang sudah pernah disimpan di jadwal lain
      if (!pRuangData || pRuangData.length === 0) {
        const { data: latestPR } = await supabase
          .from('cbt_peserta_ruang')
          .select('jadwal_id')
          .order('id', { ascending: false })
          .limit(1);

        if (latestPR && latestPR.length > 0) {
          const fallbackJId = latestPR[0].jadwal_id;
          const { data: fbData } = await supabase
            .from('cbt_peserta_ruang')
            .select(`
              id,
              jadwal_id,
              siswa_id,
              ruang_id,
              nomor_meja,
              data_ruang(id, nama_ruang)
            `)
            .eq('jadwal_id', fallbackJId);

          if (fbData && fbData.length > 0) {
            pRuangData = fbData;
          }
        }
      }

      const pRuangMap = new Map();
      (pRuangData || []).forEach((p) => {
        pRuangMap.set(String(p.siswa_id), {
          ruang_id: p.ruang_id,
          nomor_meja: p.nomor_meja,
          ruang_nama: p.data_ruang?.nama_ruang || (rList || []).find((r) => r.id === p.ruang_id)?.nama_ruang || `Ruang ${p.ruang_id}`
        });
      });

      const hasPesertaRuang = pRuangData && pRuangData.length > 0;

      // Ambil data siswa yang mengikuti ujian (berdasarkan kelas jadwal atau semua aktif)
      // PENTING: Jika hasPesertaRuang adalah true, JANGAN batasi ke kelas jadwal tunggal,
      // karena alokasi ruang ujian diatur lintas kelas (bisa berisi siswa kelas 7, 8, dan 9 sekaligus).
      let q = supabase
        .from('data_siswa')
        .select('id, nama, nisn, nipd, foto_url, kelas, status_keaktifan')
        .eq('status_keaktifan', 'Aktif')
        .neq('kelas', 'Calon Siswa')
        .order('nama');

      if (!hasPesertaRuang && jData.data_kelas?.nama_kelas) {
        q = q.eq('kelas', jData.data_kelas.nama_kelas);
      }

      const { data: rawSiswa } = await q;

      // Helper Smart Ruang Matcher jika tidak ada di data_kelas langsung
      const getSmartRuang = (sKelas) => {
        const kLower = (sKelas || '').trim().toLowerCase();
        const nonKantor = (rList || []).filter((r) => {
          const nr = (r.nama_ruang || '').toLowerCase();
          return !nr.includes('kantor') && !nr.includes('teras');
        });
        if (kLower.includes('vii') || kLower.startsWith('7')) {
          const r7 = nonKantor.find((r) => r.nama_ruang.toLowerCase().includes('7') || r.nama_ruang.toLowerCase().includes('vii'));
          if (r7) return { id: r7.id, nama_ruang: r7.nama_ruang };
        }
        if (kLower.includes('viii') || kLower.startsWith('8')) {
          const r8 = nonKantor.find((r) => r.nama_ruang.toLowerCase().includes('8') || r.nama_ruang.toLowerCase().includes('viii'));
          if (r8) return { id: r8.id, nama_ruang: r8.nama_ruang };
        }
        if (kLower.includes('ix-a') || kLower.includes('9-a') || kLower.includes('9a')) {
          const r9a = nonKantor.find((r) => {
            const nr = r.nama_ruang.toLowerCase().replace(/[\s-]/g, '');
            return nr.includes('9a') || nr.includes('ixa');
          });
          if (r9a) return { id: r9a.id, nama_ruang: r9a.nama_ruang };
        }
        if (kLower.includes('ix-b') || kLower.includes('9-b') || kLower.includes('9b')) {
          const r9b = nonKantor.find((r) => {
            const nr = r.nama_ruang.toLowerCase().replace(/[\s-]/g, '');
            return nr.includes('9b') || nr.includes('ixb');
          });
          if (r9b) return { id: r9b.id, nama_ruang: r9b.nama_ruang };
        }
        if (kLower.includes('ix') || kLower.startsWith('9')) {
          const r9 = nonKantor.find((r) => r.nama_ruang.toLowerCase().includes('9') || r.nama_ruang.toLowerCase().includes('ix'));
          if (r9) return { id: r9.id, nama_ruang: r9.nama_ruang };
        }
        return { id: jData.ruang_id || 1, nama_ruang: jData.data_ruang?.nama_ruang || 'Ruang CBT' };
      };

      const distinctRuangMap = new Map();

      // Jika cbt_peserta_ruang memiliki data → jadikan source of truth mutlak (lepas dari kelas_id)
      // Hanya siswa yang terdaftar di pengaturan ruang yang ditampilkan.
      // Jika tidak ada → fallback ke logika kelas / heuristik.
      const targetSiswaList = hasPesertaRuang
        ? (rawSiswa || []).filter(s => pRuangMap.has(String(s.id)))
        : (rawSiswa || []);

      const mappedSiswa = targetSiswaList.map((s) => {
        const pAlloc = pRuangMap.get(String(s.id));
        let rId;
        let rNama;

        // 1. Pengecekan terlebih dahulu ke pengaturan ruang ujian pada halaman jadwal ujian
        if (pAlloc) {
          rId = pAlloc.ruang_id;
          rNama = pAlloc.ruang_nama;
        } else {
          // 2. Default: mengecek kelas siswa, sesuaikan dengan melihat data_kelas pada database
          const sKelas = (s.kelas || '').trim().toLowerCase();
          const kInfo = kelasMap[sKelas];
          if (kInfo && kInfo.ruang_id) {
            rId = kInfo.ruang_id;
            rNama = kInfo.ruang_nama;
          } else {
            const smart = getSmartRuang(s.kelas);
            rId = smart.id;
            rNama = smart.nama_ruang;
          }
        }

        if (!distinctRuangMap.has(String(rId))) {
          distinctRuangMap.set(String(rId), rNama);
        }

        return {
          ...s,
          ruang_id: rId,
          ruang_nama: rNama,
        };
      });

      // Kelompokkan siswa berdasarkan ruangan dan urutkan sesuai abjad nama siswa (A-Z)
      // Nomor meja dibedakan per ruangan, mulai dari 1 untuk setiap ruangan
      const siswaByRuang = {};
      mappedSiswa.forEach((sw) => {
        const rKey = String(sw.ruang_id);
        if (!siswaByRuang[rKey]) siswaByRuang[rKey] = [];
        siswaByRuang[rKey].push(sw);
      });

      const allSiswa = [];
      Object.keys(siswaByRuang).forEach((rKey) => {
        const listInRuang = siswaByRuang[rKey];
        listInRuang.sort((a, b) => (a.nama || a.nama_lengkap || '').localeCompare(b.nama || b.nama_lengkap || ''));
        listInRuang.forEach((sw, idx) => {
          allSiswa.push({
            ...sw,
            nomor_meja: idx + 1,
          });
        });
      });

      // Bangun daftar tab ruangan aktif
      // Jika ada pengaturan ruang → urutkan tab sesuai urutan ruang di cbt_peserta_ruang (bukan distinctRuangMap acak)
      let tabs;
      if (hasPesertaRuang) {
        // Urutkan berdasarkan urutan kemunculan di pRuangData (sesuai pengaturan ruang di jadwal)
        const orderedRuangMap = new Map();
        pRuangData.forEach((p) => {
          const key = String(p.ruang_id);
          if (!orderedRuangMap.has(key)) {
            orderedRuangMap.set(key, p.data_ruang?.nama_ruang || (rList || []).find(r => r.id === p.ruang_id)?.nama_ruang || `Ruang ${p.ruang_id}`);
          }
        });
        tabs = Array.from(orderedRuangMap.entries()).map(([id, nama]) => ({ id, nama }));
      } else {
        tabs = Array.from(distinctRuangMap.entries()).map(([id, nama]) => ({ id, nama }));
      }
      setActiveRuangTabs(tabs);
      if ((!urlRuangId || urlRuangId === 'semua') && tabs.length > 0) {
        setSelectedRuangId(tabs[0].id);
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.set('ruangId', tabs[0].id);
          return next;
        }, { replace: true });
      }

      // 4. Gunakan sesi pengerjaan siswa yang sudah diambil secara paralel di atas
      const sesiData = sesiRes?.data || [];

      const sesiMap = new Map();
      (sesiData || []).forEach((s) => sesiMap.set(s.siswa_id, s));

      const combined = allSiswa.map((siswa) => {
        const s = sesiMap.get(siswa.id) || {
          id: null,
          siswa_id: siswa.id,
          status: 'belum_mulai',
          sisa_detik: (jData.durasi_menit || 90) * 60,
          total_pelanggaran: 0,
          nilai_akhir: 0,
        };
        return {
          ...siswa,
          nama: siswa.nama || siswa.nama_lengkap || 'Siswa',
          sesi: s,
        };
      });

      // Urutkan daftar sesi: jika satu ruangan urutkan nomor meja (1..N); jika semua ruangan urutkan nama ruangan lalu nomor meja
      combined.sort((a, b) => {
        if (String(a.ruang_id) !== String(b.ruang_id)) {
          return String(a.ruang_nama || '').localeCompare(String(b.ruang_nama || ''));
        }
        return (a.nomor_meja || 0) - (b.nomor_meja || 0);
      });

      setSesiList(combined);
    } catch (err) {
      console.error('Error fetching pengawas data:', err);
    } finally {
      if (showLoading) {
        setLoading(false);
        setInitialLoading(false);
      }
    }
  };

  // Daftar kelas unik dari sesi (jika ruangan dipilih, sesuaikan hanya kelas yang ada di ruangan tersebut)
  const distinctKelasList = React.useMemo(() => {
    const list = selectedRuangId && selectedRuangId !== 'semua'
      ? sesiList.filter((s) => String(s.ruang_id) === String(selectedRuangId))
      : sesiList;
    return Array.from(new Set(list.map((s) => s.kelas).filter(Boolean))).sort();
  }, [sesiList, selectedRuangId]);

  // Reset filter kelas jika kelas terpilih tidak ada di ruangan yang baru dipilih
  useEffect(() => {
    if (selectedKelas !== 'semua' && distinctKelasList.length > 0 && !distinctKelasList.includes(selectedKelas)) {
      setSelectedKelas('semua');
      const p = {};
      if (selectedRuangId !== 'semua') p.ruangId = selectedRuangId;
      setSearchParams(p);
    }
  }, [distinctKelasList, selectedKelas, selectedRuangId]);

  const { bukaRemedial, bukaSusulan } = resolveJadwalRemedialSusulanFlags(jadwal);

  const getStudentMakeupMeta = React.useCallback(
    (sesi) => {
      const status = sesi?.status || 'belum_mulai';
      const hasRealSesi = Boolean(sesi?.id);
      const nilaiAkhir =
        sesi?.nilai_akhir !== null && sesi?.nilai_akhir !== undefined && sesi?.nilai_akhir !== ''
          ? Number(sesi.nilai_akhir)
          : null;
      const isSelesai = status === 'selesai';
      const isBelumTuntas =
        isSelesai && nilaiAkhir !== null && !Number.isNaN(nilaiAkhir) && nilaiAkhir < mapelKkm;
      const isWaitingRemedial = Boolean(bukaRemedial && isBelumTuntas);
      const isWaitingSusulan = Boolean(bukaSusulan && (!hasRealSesi || status === 'belum_mulai'));
      const isSessionRemedial = Boolean(sesi?.is_remedial);
      const isSessionSusulan = Boolean(sesi?.is_susulan);
      const isRemedialParticipant = isWaitingRemedial || isSessionRemedial;
      const isSusulanParticipant = isWaitingSusulan || isSessionSusulan;
      return {
        isBelumTuntas,
        isWaitingRemedial,
        isWaitingSusulan,
        isSessionRemedial,
        isSessionSusulan,
        isRemedialParticipant,
        isSusulanParticipant,
        isMakeupParticipant: isRemedialParticipant || isSusulanParticipant,
      };
    },
    [bukaRemedial, bukaSusulan, mapelKkm]
  );

  // Filter sesi dasar (ruangan, kelas, dan pencarian nama/NISN) sebelum filter mode Remedial/Susulan
  const baseDisplayedSesiList = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sesiList.filter((s) => {
      if (selectedRuangId && selectedRuangId !== 'semua' && String(s.ruang_id) !== String(selectedRuangId)) {
        return false;
      }
      if (selectedKelas && selectedKelas !== 'semua' && s.kelas !== selectedKelas) {
        return false;
      }
      if (q) {
        const nama = (s.nama || s.nama_lengkap || '').toLowerCase();
        const nisn = (s.nisn || '').toLowerCase();
        const nipd = (s.nipd || '').toLowerCase();
        const meja = String(s.nomor_meja || '');
        if (!nama.includes(q) && !nisn.includes(q) && !nipd.includes(q) && meja !== q) {
          return false;
        }
      }
      return true;
    });
  }, [sesiList, selectedRuangId, selectedKelas, searchQuery]);

  const makeupCounts = React.useMemo(() => {
    let remedial = 0;
    let susulan = 0;
    let combined = 0;
    baseDisplayedSesiList.forEach((s) => {
      const m = getStudentMakeupMeta(s.sesi);
      if (m.isRemedialParticipant) remedial += 1;
      if (m.isSusulanParticipant) susulan += 1;
      if (m.isMakeupParticipant) combined += 1;
    });
    return { remedial, susulan, combined };
  }, [baseDisplayedSesiList, getStudentMakeupMeta]);

  const showMakeupFilterBar = bukaRemedial || bukaSusulan || makeupCounts.combined > 0;

  useEffect(() => {
    if (!showMakeupFilterBar && modeFilter !== 'semua') {
      setModeFilter('semua');
    }
  }, [showMakeupFilterBar, modeFilter]);

  // Filter sesi akhir termasuk filter Remedial / Susulan
  const displayedSesiList = React.useMemo(() => {
    if (modeFilter === 'semua') return baseDisplayedSesiList;
    return baseDisplayedSesiList.filter((s) => {
      const m = getStudentMakeupMeta(s.sesi);
      if (modeFilter === 'remedial') return m.isRemedialParticipant;
      if (modeFilter === 'susulan') return m.isSusulanParticipant;
      if (modeFilter === 'remedial_susulan') return m.isMakeupParticipant;
      return true;
    });
  }, [baseDisplayedSesiList, modeFilter, getStudentMakeupMeta]);

  // ==========================================
  // KONTROL GLOBAL RUANG PENGAWASAN
  // ==========================================

  // 1. Kirim Pesan Massal
  const handleOpenGlobalMsg = () => {
    setTargetSesi(null);
    setPesanTeks('');
    setIsMsgModalOpen(true);
  };

  // Helper untuk mengecek apakah siswa sedang membuka halaman lembar ujian secara aktif (toleransi 45 detik, kebal beda jam perangkat)
  const isStudentPageOpen = (siswaId) => {
    const presence = studentPresence[siswaId];
    if (!presence) return false;
    if (presence.isOpen === false) return false;
    return (nowTs - (presence.lastUpdatedTs || presence.timestamp || 0)) < 45000;
  };

  // Helper kirim broadcast command 0ms ke perangkat siswa melalui channel yang sudah tersubscribe
  const sendExamCommand = (event, payload) => {
    try {
      const existingCmd = supabase
        .getChannels()
        .find((c) => c.topic === `realtime:cbt_exam_cmd_${jadwalId}`);
      const cmdChan = existingCmd || supabase.channel(`cbt_exam_cmd_${jadwalId}`);
      cmdChan
        .send({
          type: 'broadcast',
          event,
          payload,
        })
        .catch(() => {});
    } catch (_e) {}
  };

  // Helper penentuan tingkat kelas siswa (7/8/9) untuk pencocokan bank soal saat hitung nilai paksa selesai
  const resolveStudentTingkat = (kelasStr) => {
    const upper = String(kelasStr || '').toUpperCase().trim();
    if (!upper) return '';
    if (upper.includes('VII') && !upper.includes('VIII')) return '7';
    if (upper.includes('VIII')) return '8';
    if (upper.includes('IX')) return '9';
    const m = upper.match(/\b([789])\b/);
    return m ? m[1] : '';
  };

  // Helper menyelesaikan sesi peserta dari sisi pengawas: hitung skor jawaban tersimpan, set status='selesai', waktu_selesai, sisa_detik=0, & broadcast instan
  const finishSessionsFromProctor = async (targetStudents) => {
    const validTargets = (targetStudents || []).filter((s) => s?.sesi?.id);
    if (validTargets.length === 0) return;

    const nowIso = new Date().toISOString();
    const sesiIds = validTargets.map((s) => s.sesi.id);

    // 1. Ambil seluruh jawaban yang sudah tersimpan & bank soal yang relevan untuk mapel jadwal ini
    let banks = [];
    let soalsByBank = new Map();
    let answersBySesi = new Map();
    let mapelKkm = DEFAULT_CBT_KKM;

    try {
      const bankQueries = [];
      if (jadwal?.bank_soal_id) {
        bankQueries.push(
          supabase
            .from('cbt_bank_soal')
            .select('id, tingkat_kelas, skema_konversi')
            .eq('id', jadwal.bank_soal_id)
        );
      }
      if (jadwal?.mapel_id) {
        bankQueries.push(
          supabase
            .from('cbt_bank_soal')
            .select('id, tingkat_kelas, skema_konversi')
            .eq('mapel_id', jadwal.mapel_id)
            .order('id', { ascending: false })
        );
      }
      // Chunk cbt_jawaban_siswa per 20 sesi agar tidak terpotong batas 1.000 baris Supabase
      const ansChunks = [];
      for (let i = 0; i < sesiIds.length; i += 20) {
        ansChunks.push(
          supabase.from('cbt_jawaban_siswa').select('*').in('sesi_id', sesiIds.slice(i, i + 20))
        );
      }
      const [ansResults, bankResults, fetchedKkm] = await Promise.all([
        Promise.all(ansChunks),
        Promise.all(bankQueries),
        fetchMapelKkm(supabase, jadwal?.mapel_id, DEFAULT_CBT_KKM),
      ]);
      mapelKkm = fetchedKkm;

      ansResults.forEach((ansRes) => {
        (ansRes.data || []).forEach((a) => {
          const key = String(a.sesi_id);
          if (!answersBySesi.has(key)) answersBySesi.set(key, []);
          answersBySesi.get(key).push(a);
        });
      });

      const seenBankIds = new Set();
      bankResults.forEach((r) => {
        (r.data || []).forEach((b) => {
          if (!seenBankIds.has(b.id)) {
            seenBankIds.add(b.id);
            banks.push(b);
          }
        });
      });

      if (banks.length > 0) {
        const { data: allSoals } = await supabase
          .from('cbt_soal')
          .select('id, bank_soal_id, jenis_soal, pertanyaan, kunci_jawaban, rubrik_esai, bobot_nilai')
          .in('bank_soal_id', banks.map((b) => b.id));
        (allSoals || []).forEach((sl) => {
          const bKey = String(sl.bank_soal_id);
          if (!soalsByBank.has(bKey)) soalsByBank.set(bKey, []);
          soalsByBank.get(bKey).push(sl);
        });
      }
    } catch (_e) {}

    // 1b. Pre-koreksi AI Semantik ter-deduplikasi untuk seluruh Jawaban Singkat & Esai siswa target
    const proctorAiItems = [];
    validTargets.forEach((student) => {
      const sesiId = student.sesi.id;
      const tingkat = resolveStudentTingkat(student.kelas);
      const matchedBank =
        banks.find((b) => jadwal?.bank_soal_id && b.id === jadwal.bank_soal_id && (!b.tingkat_kelas || b.tingkat_kelas === 'Semua' || String(b.tingkat_kelas) === tingkat)) ||
        banks.find((b) => tingkat && String(b.tingkat_kelas) === tingkat) ||
        banks.find((b) => b.tingkat_kelas === 'Semua') ||
        banks[0];
      const bankSoals = matchedBank ? soalsByBank.get(String(matchedBank.id)) || [] : [];
      const studentAnswers = answersBySesi.get(String(sesiId)) || [];
      const ansMap = new Map();
      studentAnswers.forEach((a) => ansMap.set(String(a.soal_id), a));

      bankSoals.forEach((soal) => {
        if (soal.jenis_soal !== 'isian' && soal.jenis_soal !== 'esai') return;
        const ansRow = ansMap.get(String(soal.id));
        if (ansRow?.status_koreksi === 'manual_guru') return;
        const userAns = String(ansRow?.jawaban_siswa || '').trim();
        if (!userAns) return;
        proctorAiItems.push({
          itemId: `${sesiId}_${soal.id}`,
          soalId: soal.id,
          jenisSoal: soal.jenis_soal,
          questionText: soal.pertanyaan || '',
          keyAnswer: soal.kunci_jawaban || '',
          rubricText: soal.rubrik_esai || '',
          studentAnswer: userAns,
          maxScore: parseFloat(soal.bobot_nilai || 1),
        });
      });
    });

    const proctorAiRes =
      proctorAiItems.length > 0
        ? await evaluateAnswersBatchWithAI(proctorAiItems, {
            timeoutMs: 9000,
            subjectName: jadwal?.data_mapel?.nama_mapel || jadwal?.nama_ujian || '',
          })
        : null;

    const hasSpecialMakeupTarget = validTargets.some((s) =>
      Boolean(s?.sesi?.is_remedial || s?.sesi?.is_susulan)
    );
    const regularPassingCtx = hasSpecialMakeupTarget
      ? await fetchRegularPassingContextForJadwals(supabase, [jadwal?.id || jadwalId])
      : null;

    // 2. Proses pembaruan status + nilai setiap sesi secara paralel
    await Promise.all(
      validTargets.map(async (student) => {
        const sesiId = student.sesi.id;
        const tingkat = resolveStudentTingkat(student.kelas);
        const matchedBank =
          banks.find((b) => jadwal?.bank_soal_id && b.id === jadwal.bank_soal_id && (!b.tingkat_kelas || b.tingkat_kelas === 'Semua' || String(b.tingkat_kelas) === tingkat)) ||
          banks.find((b) => tingkat && String(b.tingkat_kelas) === tingkat) ||
          banks.find((b) => b.tingkat_kelas === 'Semua') ||
          banks[0];

        const bankSoals = matchedBank ? soalsByBank.get(String(matchedBank.id)) || [] : [];
        const studentAnswers = answersBySesi.get(String(sesiId)) || [];
        const ansMap = new Map();
        studentAnswers.forEach((a) => ansMap.set(String(a.soal_id), a));

        let updatePayload = {
          status: 'selesai',
          waktu_selesai: nowIso,
          sisa_detik: 0,
        };

        if (bankSoals.length > 0) {
          let totalSkorPg = 0;
          let maxBobotPg = 0;
          let countPg = 0;
          let totalSkorIsian = 0;
          let maxBobotIsian = 0;
          let countIsian = 0;
          let totalSkorEsai = 0;
          let maxBobotEsai = 0;
          let countEsai = 0;
          const gradedAnswerUpserts = [];

          for (const soal of bankSoals) {
            const ansRow = ansMap.get(String(soal.id));
            const userAns = ansRow?.jawaban_siswa || '';
            const bobot = parseFloat(soal.bobot_nilai || 1);

            if (soal.jenis_soal === 'pg') {
              countPg++;
              maxBobotPg += bobot;
              const isBenar =
                String(userAns).trim() !== '' &&
                String(userAns).trim().toUpperCase() === String(soal.kunci_jawaban || '').trim().toUpperCase();
              const skor = isBenar ? bobot : 0;
              totalSkorPg += skor;
              if (ansRow) {
                gradedAnswerUpserts.push({
                  sesi_id: sesiId,
                  soal_id: soal.id,
                  jawaban_siswa: userAns,
                  is_benar: isBenar,
                  skor_final_guru: skor,
                  status_koreksi: 'otomatis_ai',
                  updated_at: nowIso,
                });
              }
            } else if (soal.jenis_soal === 'isian') {
              countIsian++;
              maxBobotIsian += bobot;
              if (ansRow?.status_koreksi === 'manual_guru') {
                totalSkorIsian += Number(ansRow?.skor_final_guru ?? ansRow?.skor_ai ?? 0);
              } else {
                const evalRes =
                  proctorAiRes?.resultsMap?.get(`${sesiId}_${soal.id}`) ||
                  evaluateShortAnswer(userAns, soal.kunci_jawaban, bobot);
                totalSkorIsian += evalRes.score;
                if (ansRow) {
                  gradedAnswerUpserts.push({
                    sesi_id: sesiId,
                    soal_id: soal.id,
                    jawaban_siswa: userAns,
                    is_benar: evalRes.isCorrect,
                    skor_ai: evalRes.score,
                    feedback_ai: evalRes.feedback || null,
                    skor_final_guru: evalRes.score,
                    status_koreksi: 'otomatis_ai',
                    updated_at: nowIso,
                  });
                }
              }
            } else if (soal.jenis_soal === 'esai') {
              countEsai++;
              maxBobotEsai += bobot;
              if (ansRow?.status_koreksi === 'manual_guru') {
                totalSkorEsai += Number(ansRow?.skor_final_guru ?? ansRow?.skor_ai ?? 0);
              } else if (String(userAns).trim() !== '') {
                const evalRes =
                  proctorAiRes?.resultsMap?.get(`${sesiId}_${soal.id}`) ||
                  evaluateEssayLocalFallback({
                    rubricText: soal.rubrik_esai || '',
                    studentAnswer: userAns,
                    maxScore: bobot,
                  });
                totalSkorEsai += evalRes.score;
                if (ansRow) {
                  gradedAnswerUpserts.push({
                    sesi_id: sesiId,
                    soal_id: soal.id,
                    jawaban_siswa: userAns,
                    is_benar: evalRes.isCorrect,
                    skor_ai: evalRes.score,
                    feedback_ai: evalRes.feedback || null,
                    skor_final_guru: evalRes.score,
                    status_koreksi: 'otomatis_ai',
                    updated_at: nowIso,
                  });
                }
              } else {
                const existingEsaiScore = Number(ansRow?.skor_final_guru ?? ansRow?.skor_ai ?? 0);
                totalSkorEsai += existingEsaiScore;
              }
            }
          }

          if (gradedAnswerUpserts.length > 0) {
            try {
              await supabase
                .from('cbt_jawaban_siswa')
                .upsert(gradedAnswerUpserts, { onConflict: 'sesi_id, soal_id' });
            } catch (_e) {}
          }

          const skema = resolveCbtSkemaKonversi({
            bankSkema: matchedBank?.skema_konversi,
            jadwalBankSkema: jadwal?.cbt_bank_soal?.skema_konversi,
            jadwalSkema: jadwal?.skema_konversi,
          });
          const scoreRes = calculateCbtFinalScore({
            skorPg: totalSkorPg,
            maxBobotPg: maxBobotPg,
            countPg: countPg,
            skorIsian: totalSkorIsian,
            maxBobotIsian: maxBobotIsian,
            countIsian: countIsian,
            skorEsai: totalSkorEsai,
            maxBobotEsai: maxBobotEsai,
            countEsai: countEsai,
            skemaKonversi: skema,
            kkm: mapelKkm,
          });

          const isRemedialProctor = Boolean(student?.sesi?.is_remedial);
          const isSusulanProctor = Boolean(student?.sesi?.is_susulan);
          let finalNilaiProctor = scoreRes.finalScore;
          if (isRemedialProctor || isSusulanProctor) {
            const minPassInfo = computeMinRegularPassingScoreFromRows({
              sesiRows: regularPassingCtx?.sesiRowsByJadwal?.get(String(jadwal?.id || jadwalId)) || [],
              studentMetaById: regularPassingCtx?.studentMetaById || null,
              kelasTingkatByName: regularPassingCtx?.kelasTingkatByName || null,
              targetKelas: student.kelas || '',
              kkm: mapelKkm,
            });
            finalNilaiProctor = applyRemedialSusulanScoreRule({
              rawAverage: scoreRes.rawAverage,
              fallbackScore: scoreRes.finalScore,
              answeredCount: countAnsweredQuestions(studentAnswers),
              kkm: mapelKkm,
              minPassingScore: minPassInfo.minPassingScore,
              minPassingScope: minPassInfo.scope,
              isRemedial: isRemedialProctor,
              isSusulan: isSusulanProctor,
              baseScore: extractRemedialBaseScore(student?.sesi?.catatan_pengawas),
            }).finalScore;
          }

          updatePayload = {
            ...updatePayload,
            skor_pg: totalSkorPg,
            skor_isian: totalSkorIsian,
            skor_esai: totalSkorEsai,
            nilai_akhir: finalNilaiProctor,
          };
        }

        const { error } = await supabase
          .from('cbt_sesi_siswa')
          .update(updatePayload)
          .eq('id', sesiId);
        if (error) throw error;

        // Broadcast instan agar perangkat siswa langsung berpindah ke halaman Jadwal Ujian
        sendExamCommand('student_block_status', {
          sesiId,
          siswaId: student.id,
          status: 'selesai',
          finishedByProctor: true,
        });
      })
    );
  };

  // Helper untuk menghitung sisa waktu berjalan (dengan detik realtime yang sinkron dengan status jeda)
  const getLiveSisaDetik = (siswa) => {
    const sesi = siswa.sesi;
    if (!sesi?.id) return 0;
    if (sesi.status === 'selesai') return 0;
    const presence = studentPresence[siswa.id];
    const timerPaused = isGlobalTimerPaused || Boolean(presence?.isTimerPaused);

    if (presence?.sisaDetik !== undefined && presence.lastUpdatedTs) {
      if (sesi.status === 'mengerjakan' && !timerPaused) {
        const elapsed = Math.max(0, Math.floor((nowTs - presence.lastUpdatedTs) / 1000));
        return Math.max(0, presence.sisaDetik - elapsed);
      }
      return Math.max(0, presence.sisaDetik);
    }
    return Math.max(0, sesi.sisa_detik || 0);
  };

  // Helper format detik ke MM:SS atau HH:MM:SS
  const formatTimeWithSeconds = (totalSeconds) => {
    if (totalSeconds === undefined || totalSeconds === null || totalSeconds < 0) return '00:00';
    const total = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mStr = String(m).padStart(2, '0');
    const sStr = String(s).padStart(2, '0');
    if (h > 0) {
      return `${String(h).padStart(2, '0')}:${mStr}:${sStr}`;
    }
    return `${mStr}:${sStr}`;
  };

  // Pop-up Dinamis Penambahan Menit (Ditengah Layar)
  const promptAddExtraTime = async (defaultMinutes = 10, targetName = null) => {
    const { value: minutes } = await Swal.fire({
      title: 'Tambah Waktu Ujian',
      position: 'center',
      customClass: {
        popup: 'rounded-3xl shadow-2xl p-6',
        confirmButton: 'rounded-xl font-bold px-5 py-2.5',
        cancelButton: 'rounded-xl font-semibold px-4 py-2.5',
      },
      html: `
        <div style="font-size: 13px; color: #475569; margin-bottom: 12px;">
          ${targetName ? `Tambahkan durasi untuk <b>${targetName}</b>:` : 'Tambahkan durasi pengerjaan untuk <b>seluruh siswa aktif</b> di ruangan ini:'}
        </div>
        <div style="display: flex; gap: 8px; justify-content: center; margin-bottom: 14px;">
          <button type="button" class="swal-quick-btn" data-min="5" style="padding: 6px 12px; border-radius: 8px; border: 1px solid #cbd5e1; background: #f8fafc; font-size: 12px; font-weight: bold; cursor: pointer; color: #334155;">+5 Menit</button>
          <button type="button" class="swal-quick-btn" data-min="10" style="padding: 6px 12px; border-radius: 8px; border: 1px solid #cbd5e1; background: #f8fafc; font-size: 12px; font-weight: bold; cursor: pointer; color: #334155;">+10 Menit</button>
          <button type="button" class="swal-quick-btn" data-min="15" style="padding: 6px 12px; border-radius: 8px; border: 1px solid #cbd5e1; background: #f8fafc; font-size: 12px; font-weight: bold; cursor: pointer; color: #334155;">+15 Menit</button>
          <button type="button" class="swal-quick-btn" data-min="30" style="padding: 6px 12px; border-radius: 8px; border: 1px solid #cbd5e1; background: #f8fafc; font-size: 12px; font-weight: bold; cursor: pointer; color: #334155;">+30 Menit</button>
        </div>
        <div style="font-size: 12px; color: #64748b; margin-bottom: 4px;">Atau ketik jumlah menit manual:</div>
      `,
      input: 'number',
      inputValue: defaultMinutes,
      inputAttributes: {
        min: '1',
        max: '180',
        step: '1',
        style: 'text-align: center; font-size: 16px; font-weight: bold;'
      },
      didOpen: () => {
        const input = Swal.getInput();
        document.querySelectorAll('.swal-quick-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const m = btn.getAttribute('data-min');
            if (input && m) {
              input.value = m;
              input.focus();
            }
          });
        });
      },
      showCancelButton: true,
      confirmButtonText: 'Tambahkan Waktu',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#10b981',
      inputValidator: (val) => {
        const num = parseInt(val, 10);
        if (!val || isNaN(num) || num <= 0) {
          return 'Masukkan jumlah menit yang valid (minimal 1 menit)!';
        }
      }
    });

    return minutes ? parseInt(minutes, 10) : null;
  };

  // 2. Tambah Waktu Massal Seluruh Siswa di Ruangan Terpilih
  const handleAddExtraTimeGlobal = async () => {
    const activeSessions = displayedSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'mengerjakan');
    if (activeSessions.length === 0) {
      Swal.fire('Info', 'Tidak ada siswa yang sedang aktif mengerjakan di ruangan ini.', 'info');
      return;
    }

    const minutes = await promptAddExtraTime(10);
    if (!minutes) return;

    try {
      const promises = activeSessions.map(async (s) => {
        const baseSisa = getLiveSisaDetik(s) || s.sesi.sisa_detik || 0;
        const newSisa = baseSisa + (minutes * 60);
        await supabase
          .from('cbt_sesi_siswa')
          .update({ sisa_detik: newSisa })
          .eq('id', s.sesi.id);
        sendExamCommand('add_extra_time', {
          sesiId: s.sesi.id,
          siswaId: s.id,
          newSisa,
        });
      });

      await Promise.all(promises);

      Swal.fire({
        icon: 'success',
        title: `+${minutes} Menit Berhasil Ditambahkan`,
        text: `Waktu pengerjaan ${activeSessions.length} siswa telah ditambah ${minutes} menit.`,
        timer: 1500,
        showConfirmButton: false
      });
      fetchJadwalAndSessions(false);
    } catch (err) {
      Swal.fire('Error', err.message, 'error');
    }
  };

  // 3. Jeda / Lanjutkan Seluruh Siswa Serentak
  const handleTogglePauseGlobal = async (action) => {
    const targetStatus = action === 'pause' ? 'dijeda' : 'mengerjakan';
    const filterFrom = action === 'pause' ? 'mengerjakan' : 'dijeda';

    const targetSessions = displayedSesiList.filter(s => s.sesi?.id && s.sesi?.status === filterFrom);
    if (targetSessions.length === 0) {
      Swal.fire('Info', `Tidak ada siswa berstatus '${filterFrom}'.`, 'info');
      return;
    }

    const confirm = await Swal.fire({
      title: action === 'pause' ? 'Jeda Seluruh Siswa?' : 'Lanjutkan Seluruh Siswa?',
      text: `${targetSessions.length} siswa akan di-${action === 'pause' ? 'jeda' : 'lanjutkan'} serentak.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Jalankan!',
      confirmButtonColor: action === 'pause' ? '#f59e0b' : '#10b981',
    });

    if (confirm.isConfirmed) {
      try {
        const promises = targetSessions.map(async (s) => {
          await supabase.from('cbt_sesi_siswa').update({ status: targetStatus }).eq('id', s.sesi.id);
          sendExamCommand('student_block_status', {
            sesiId: s.sesi.id,
            siswaId: s.id,
            status: targetStatus,
          });
        });
        await Promise.all(promises);
        fetchJadwalAndSessions(false);
      } catch (err) {
        Swal.fire('Error', err.message, 'error');
      }
    }
  };

  // Helper query string untuk Cetak Dokumen (meneruskan filter Ruang & Kelas aktif)
  const buildPrintQueryString = () => {
    const params = new URLSearchParams();
    if (selectedRuangId && selectedRuangId !== 'semua') params.set('ruangId', selectedRuangId);
    if (selectedKelas && selectedKelas !== 'semua') params.set('kelas', selectedKelas);
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  };

  // Buka Modal Tanda Tangan Pengawas Selesai Ujian
  const handleOpenSignModal = async () => {
    setIsSignModalOpen(true);
    try {
      const targetRuangId =
        selectedRuangId && selectedRuangId !== 'semua'
          ? Number(selectedRuangId)
          : jadwal?.ruang_id || null;
      let q = supabase
        .from('cbt_berita_acara')
        .select('id, catatan_pelaksanaan, tanda_tangan_pengawas')
        .eq('jadwal_id', jadwalId);
      if (targetRuangId) {
        q = q.eq('ruang_id', targetRuangId);
      } else {
        q = q.is('ruang_id', null);
      }
      const { data: existingBa } = await q.maybeSingle();
      if (existingBa) {
        if (existingBa.catatan_pelaksanaan) setSignCatatan(existingBa.catatan_pelaksanaan);
        if (existingBa.tanda_tangan_pengawas) setSignDataUrl(existingBa.tanda_tangan_pengawas);
      } else {
        setSignDataUrl('');
      }
    } catch (e) {
      console.error('Error load existing BA for sign:', e);
    }
  };

  // Simpan Tanda Tangan Pengawas Selesai Ujian ke cbt_berita_acara
  const handleSavePengawasSign = async (sigImage) => {
    const finalSig = sigImage || signDataUrl;
    if (!finalSig) {
      Swal.fire('Peringatan', 'Silakan bubuhkan tanda tangan terlebih dahulu.', 'warning');
      return;
    }
    setSavingSign(true);
    try {
      const targetRuangId =
        selectedRuangId && selectedRuangId !== 'semua'
          ? Number(selectedRuangId)
          : jadwal?.ruang_id || null;

      const totalTerdaftar = displayedSesiList.length;
      const totalHadir = displayedSesiList.filter(
        (s) => s.sesi?.status === 'mengerjakan' || s.sesi?.status === 'selesai' || s.sesi?.status === 'dijeda'
      ).length;
      const totalTidakHadir = Math.max(0, totalTerdaftar - totalHadir);

      const { data: lembagaData } = await supabase
        .from('data_lembaga')
        .select('kecamatan')
        .limit(1)
        .maybeSingle();

      const titimangsa = `${lembagaData?.kecamatan || 'Compreng'}, ${new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date())}`;

      const payload = {
        jadwal_id: Number(jadwalId),
        ruang_id: targetRuangId,
        pengawas_guru_id: currentGuru?.id ? Number(currentGuru.id) : jadwal?.pengawas_guru_id || null,
        jumlah_terdaftar: totalTerdaftar,
        jumlah_hadir: totalHadir,
        jumlah_tidak_hadir: totalTidakHadir,
        catatan_pelaksanaan: signCatatan,
        tanda_tangan_pengawas: finalSig,
        titimangsa,
      };

      let existingQuery = supabase
        .from('cbt_berita_acara')
        .select('id')
        .eq('jadwal_id', Number(jadwalId));
      if (targetRuangId) {
        existingQuery = existingQuery.eq('ruang_id', targetRuangId);
      } else {
        existingQuery = existingQuery.is('ruang_id', null);
      }
      const { data: existingRow } = await existingQuery.maybeSingle();

      if (existingRow?.id) {
        const { error } = await supabase
          .from('cbt_berita_acara')
          .update(payload)
          .eq('id', existingRow.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('cbt_berita_acara').insert([payload]);
        if (error) throw error;
      }

      setSignDataUrl(finalSig);
      setIsSignModalOpen(false);
      Swal.fire({
        icon: 'success',
        title: 'Tanda Tangan Tersimpan',
        text: `Pengesahan pengawas (${currentGuru?.nama || 'Pengawas'}) telah disimpan dan otomatis muncul di Berita Acara & Daftar Hadir.`,
      });
    } catch (err) {
      Swal.fire('Gagal Menyimpan', err.message || 'Gagal menyimpan tanda tangan pengawas.', 'error');
    } finally {
      setSavingSign(false);
    }
  };

  // 4. Selesai Semua / Hentikan Ujian Serentak (termasuk siswa mengerjakan, dijeda, maupun diblokir)
  const handleStopAllGlobal = async () => {
    const activeSessions = displayedSesiList.filter(
      (s) => s.sesi?.id && ['mengerjakan', 'dijeda', 'diblokir'].includes(s.sesi?.status)
    );
    if (activeSessions.length === 0) {
      Swal.fire('Info', 'Tidak ada siswa yang sedang aktif ujian.', 'info');
      return;
    }

    const confirm = await Swal.fire({
      title: 'Selesaikan Ujian Seluruh Siswa?',
      text: `Seluruh sesi pengerjaan (${activeSessions.length} siswa) akan diselesaikan, nilai dihitung, dan siswa langsung diarahkan kembali ke halaman Jadwal Ujian.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Selesaikan Semua!',
      confirmButtonColor: '#d33',
    });

    if (confirm.isConfirmed) {
      try {
        await finishSessionsFromProctor(activeSessions);
        fetchJadwalAndSessions(false);
        const signConfirm = await Swal.fire({
          title: 'Ujian Selesai!',
          text: `${activeSessions.length} peserta telah diselesaikan. Apakah ${getSapaanPegawai()} ingin menandatangani Berita Acara & Daftar Hadir sekarang?`,
          icon: 'success',
          showCancelButton: true,
          confirmButtonText: 'Ya, Tanda Tangani',
          cancelButtonText: 'Nanti Saja',
          confirmButtonColor: '#1E257F',
        });
        if (signConfirm.isConfirmed) {
          handleOpenSignModal();
        }
      } catch (err) {
        Swal.fire('Error', err.message, 'error');
      }
    }
  };

  // 5. Blokir / Buka Blokir Serentak (Sesuai Tombol Card Siswa)
  const handleToggleBlockGlobal = async () => {
    const blockedSessions = displayedSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'diblokir');
    const activeSessions = displayedSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'mengerjakan');

    if (blockedSessions.length > 0 && activeSessions.length === 0) {
      const confirm = await Swal.fire({
        title: 'Buka Blokir Seluruh Siswa?',
        text: `${blockedSessions.length} siswa diblokir akan diizinkan kembali melanjutkan ujian.`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Ya, Buka Blokir Semua!',
        confirmButtonColor: '#10b981',
      });
      if (confirm.isConfirmed) {
        try {
          const promises = blockedSessions.map(async (s) => {
            await supabase.from('cbt_sesi_siswa').update({ status: 'mengerjakan' }).eq('id', s.sesi.id);
            sendExamCommand('student_block_status', {
              sesiId: s.sesi.id,
              siswaId: s.id,
              status: 'mengerjakan',
            });
          });
          await Promise.all(promises);
          Swal.fire('Berhasil', 'Seluruh blokir siswa telah dibuka.', 'success');
          fetchJadwalAndSessions(false);
        } catch (err) {
          Swal.fire('Error', err.message, 'error');
        }
      }
    } else {
      const confirm = await Swal.fire({
        title: 'Blokir Seluruh Siswa Aktif?',
        text: `${activeSessions.length} siswa aktif akan diblokir dari pengerjaan ujian.`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Ya, Blokir Semua!',
        confirmButtonColor: '#d33',
      });
      if (confirm.isConfirmed) {
        try {
          const promises = activeSessions.map(async (s) => {
            await supabase.from('cbt_sesi_siswa').update({ status: 'diblokir' }).eq('id', s.sesi.id);
            sendExamCommand('student_block_status', {
              sesiId: s.sesi.id,
              siswaId: s.id,
              status: 'diblokir',
            });
          });
          await Promise.all(promises);
          Swal.fire('Berhasil', 'Seluruh peserta aktif telah diblokir.', 'success');
          fetchJadwalAndSessions(false);
        } catch (err) {
          Swal.fire('Error', err.message, 'error');
        }
      }
    }
  };

  // 6. Force Selesai / Mulai Lagi Serentak (Sesuai Tombol Card Siswa)
  const handleStopOrRestartGlobal = async () => {
    const finishedSessions = displayedSesiList.filter(s => s.sesi?.id && s.sesi?.status === 'selesai');
    const activeSessions = displayedSesiList.filter(
      (s) => s.sesi?.id && ['mengerjakan', 'dijeda', 'diblokir'].includes(s.sesi?.status)
    );

    if (finishedSessions.length > 0 && activeSessions.length === 0) {
      const confirm = await Swal.fire({
        title: 'Mulai Lagi Ujian Seluruh Siswa?',
        text: `${finishedSessions.length} siswa yang telah selesai akan diulang dari awal (seluruh jawaban & nilai di-reset ke 0).`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Ya, Ulang dari Awal!',
        confirmButtonColor: '#2563eb',
      });
      if (confirm.isConfirmed) {
        try {
          const durationSecs = (jadwal?.durasi_menit || 90) * 60;
          const sesiIds = finishedSessions.map((s) => s.sesi.id);
          // 1. Hapus seluruh jawaban siswa & log pelanggaran/tanda tangan lama
          await supabase.from('cbt_jawaban_siswa').delete().in('sesi_id', sesiIds);
          await supabase.from('cbt_log_pelanggaran').delete().in('sesi_id', sesiIds);

          // 2. Reset skor, nilai akhir, pelanggaran ke 0, perbarui waktu_mulai, dan kembalikan waktu penuh
          const { error: resetErr } = await supabase
            .from('cbt_sesi_siswa')
            .update({
              status: 'mengerjakan',
              waktu_mulai: new Date().toISOString(),
              waktu_selesai: null,
              sisa_detik: durationSecs,
              skor_pg: 0,
              skor_isian: 0,
              skor_esai: 0,
              nilai_akhir: 0,
              total_pelanggaran: 0,
            })
            .in('id', sesiIds);
          if (resetErr) throw resetErr;

          Swal.fire('Berhasil', 'Seluruh peserta telah di-reset (jawaban kosong & nilai 0) untuk mulai dari awal.', 'success');
          fetchJadwalAndSessions(false);
        } catch (err) {
          Swal.fire('Error', err.message, 'error');
        }
      }
    } else {
      handleStopAllGlobal();
    }
  };

  // ==========================================
  // KONTROL PER-GRID PESERTA
  // ==========================================

  const handleAddExtraTime = async (sesi, studentName = 'siswa') => {
    if (!sesi?.id) {
      Swal.fire('Info', 'Siswa belum memulai ujian.', 'info');
      return;
    }

    const minutes = await promptAddExtraTime(10, studentName);
    if (!minutes) return;

    try {
      const addedSeconds = minutes * 60;
      const matchedStudent = displayedSesiList.find((s) => s.sesi?.id === sesi.id);
      const baseSisa = matchedStudent ? getLiveSisaDetik(matchedStudent) : (sesi.sisa_detik || 0);
      const newSisa = baseSisa + addedSeconds;

      const { error } = await supabase
        .from('cbt_sesi_siswa')
        .update({ sisa_detik: newSisa })
        .eq('id', sesi.id);

      if (error) throw error;

      sendExamCommand('add_extra_time', {
        sesiId: sesi.id,
        siswaId: sesi.siswa_id,
        newSisa,
      });

      Swal.fire({
        icon: 'success',
        title: `+${minutes} Menit Ditambahkan`,
        timer: 1200,
        showConfirmButton: false,
      });
      fetchJadwalAndSessions(false);
    } catch (err) {
      Swal.fire('Gagal', err.message, 'error');
    }
  };

  const handleTogglePause = async (sesi) => {
    if (!sesi?.id) return;
    const newStatus = sesi.status === 'dijeda' ? 'mengerjakan' : 'dijeda';
    try {
      const { error } = await supabase
        .from('cbt_sesi_siswa')
        .update({ status: newStatus })
        .eq('id', sesi.id);

      if (error) throw error;
      sendExamCommand('student_block_status', {
        sesiId: sesi.id,
        siswaId: sesi.siswa_id,
        status: newStatus,
      });
      fetchJadwalAndSessions(false);
    } catch (err) {
      Swal.fire('Gagal', err.message, 'error');
    }
  };

  const handleStopSingle = async (siswaObj) => {
    const sesi = siswaObj?.sesi || siswaObj;
    if (!sesi?.id) {
      Swal.fire('Info', 'Siswa belum memulai ujian.', 'info');
      return;
    }
    const studentName = siswaObj?.nama || siswaObj?.nama_lengkap || 'siswa ini';
    const confirm = await Swal.fire({
      title: 'Selesaikan Ujian Siswa Ini?',
      text: `Sesi ujian ${studentName} akan diakhiri, nilai dihitung, dan siswa langsung kembali ke halaman Jadwal Ujian.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Selesaikan',
      confirmButtonColor: '#d33',
    });
    if (confirm.isConfirmed) {
      try {
        const targetItem = siswaObj?.sesi ? siswaObj : { id: sesi.siswa_id, kelas: '', sesi };
        await finishSessionsFromProctor([targetItem]);
        Swal.fire({
          icon: 'success',
          title: 'Ujian Diselesaikan',
          text: `Status ujian ${studentName} telah diubah menjadi Selesai.`,
          timer: 1400,
          showConfirmButton: false,
        });
        fetchJadwalAndSessions(false);
      } catch (err) {
        Swal.fire('Gagal', err.message, 'error');
      }
    }
  };

  const handleRestartSingle = async (sesi, studentName = 'Siswa') => {
    if (!sesi?.id) return;
    const confirm = await Swal.fire({
      title: 'Mulai Lagi Ujian dari Awal?',
      html: `Apakah ${getSapaanPegawai()} yakin ingin mengulang ujian <b>${studentName}</b> dari awal?<br/><span class="text-xs text-rose-600 font-semibold">Seluruh jawaban sebelumnya akan dikosongkan dan nilai di-reset ke 0.</span>`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Ulang dari Awal',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#2563eb',
    });

    if (confirm.isConfirmed) {
      try {
        const durationSecs = (jadwal?.durasi_menit || 90) * 60;
        // 1. Hapus seluruh jawaban & log pelanggaran/tanda tangan sesi ini
        await supabase.from('cbt_jawaban_siswa').delete().eq('sesi_id', sesi.id);
        await supabase.from('cbt_log_pelanggaran').delete().eq('sesi_id', sesi.id);

        // 2. Reset sesi ke awal (nilai 0, waktu penuh, pelanggaran 0, waktu_mulai baru)
        const { error } = await supabase
          .from('cbt_sesi_siswa')
          .update({
            status: 'mengerjakan',
            waktu_mulai: new Date().toISOString(),
            waktu_selesai: null,
            sisa_detik: durationSecs,
            skor_pg: 0,
            skor_isian: 0,
            skor_esai: 0,
            nilai_akhir: 0,
            total_pelanggaran: 0,
          })
          .eq('id', sesi.id);

        if (error) throw error;
        Swal.fire({
          icon: 'success',
          title: 'Ujian Diulang dari Awal',
          text: `Jawaban & nilai ${studentName} telah di-reset ke 0 dan dapat memulai ulang sekarang.`,
          timer: 1800,
          showConfirmButton: false,
        });
        fetchJadwalAndSessions(false);
      } catch (err) {
        Swal.fire('Gagal', err.message, 'error');
      }
    }
  };

  const handleToggleBlock = async (sesi) => {
    if (!sesi?.id) return;
    const isBlocking = sesi.status !== 'diblokir';

    const confirm = await Swal.fire({
      title: isBlocking ? 'Blokir Sesi Ujian Siswa?' : 'Izinkan / Buka Blokir Sesi?',
      text: isBlocking
        ? 'Siswa akan langsung terkunci dan muncul peringatan pemblokiran pada layar ujian.'
        : 'Siswa dapat kembali melanjutkan ujian.',
      icon: isBlocking ? 'warning' : 'question',
      showCancelButton: true,
      confirmButtonText: isBlocking ? 'Ya, Blokir!' : 'Ya, Izinkan Kembali',
      confirmButtonColor: isBlocking ? '#d33' : '#2a2c87',
    });

    if (confirm.isConfirmed) {
      try {
        const { error } = await supabase
          .from('cbt_sesi_siswa')
          .update({ status: isBlocking ? 'diblokir' : 'mengerjakan' })
          .eq('id', sesi.id);

        if (error) throw error;

        // Broadcast instan ke channel ujian siswa (0ms latency)
        sendExamCommand('student_block_status', {
          sesiId: sesi.id,
          siswaId: sesi.siswa_id,
          status: isBlocking ? 'diblokir' : 'mengerjakan',
        });

        Swal.fire('Berhasil', isBlocking ? 'Siswa telah diblokir.' : 'Siswa diizinkan kembali.', 'success');
        fetchJadwalAndSessions(false);
      } catch (err) {
        Swal.fire('Gagal', err.message, 'error');
      }
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!pesanTeks.trim()) return;

    try {
      const msgText = pesanTeks.trim();
      const existingCmd = supabase.getChannels().find((c) => c.topic === `realtime:cbt_exam_cmd_${jadwalId}`);
      const cmdChan = existingCmd || supabase.channel(`cbt_exam_cmd_${jadwalId}`);

      const targets = targetSesi?.id
        ? [{ sesiId: targetSesi.id, siswaId: targetSesi.siswa_id }]
        : displayedSesiList
            .filter((s) => s.sesi?.id)
            .map((s) => ({ sesiId: s.sesi.id, siswaId: s.id }));

      if (targets.length === 0) {
        Swal.fire('Info', 'Belum ada sesi ujian siswa yang aktif untuk dikirimi pesan.', 'info');
        return;
      }

      // 1. Simpan pesan ke cbt_log_pelanggaran (jenis_pelanggaran = 'pesan_pengawas') sebagai jalur DB 100% aman
      await supabase.from('cbt_log_pelanggaran').insert(
        targets.map((t) => ({
          sesi_id: t.sesiId,
          jenis_pelanggaran: 'pesan_pengawas',
          durasi_detik: 0,
          keterangan: msgText,
        }))
      );

      // 2. Broadcast instan ke channel yang sudah subscribed (0ms latency ke Web & Mobile)
      targets.forEach((t) => {
        cmdChan
          .send({
            type: 'broadcast',
            event: 'proctor_message',
            payload: {
              sesiId: t.sesiId,
              siswaId: t.siswaId,
              message: msgText,
              timestamp: Date.now(),
            },
          })
          .catch(() => {});
      });

      Swal.fire({
        icon: 'success',
        title: 'Pesan Peringatan Terkirim',
        text: 'Pesan akan langsung tampil di layar ujian siswa.',
        timer: 1500,
        showConfirmButton: false,
      });
      setIsMsgModalOpen(false);
      setPesanTeks('');
    } catch (err) {
      Swal.fire('Gagal Mengirim', err.message, 'error');
    }
  };

  // Ringkasan berdasarkan siswa yang sedang dimonitor
  const totalSiswa = displayedSesiList.length;
  const sedangMengerjakanAktif = displayedSesiList.filter(
    (s) => s.sesi?.status === 'mengerjakan' && isStudentPageOpen(s.id)
  ).length;
  const sudahSelesai = displayedSesiList.filter((s) => {
    if (s.sesi?.status !== 'selesai') return false;
    return !getStudentMakeupMeta(s.sesi).isWaitingRemedial;
  }).length;
  const diblokir = displayedSesiList.filter((s) => s.sesi?.status === 'diblokir').length;
  const totalPelanggaran = displayedSesiList.reduce((acc, s) => acc + (s.sesi?.total_pelanggaran || 0), 0);

  // White Screen Loader saat pertama kali membuka halaman pengawasan sebelum card siap ditampilkan
  if (initialLoading) {
    return (
      <div
        className="fixed inset-0 z-50 bg-white min-h-[100dvh] w-full flex flex-col items-center justify-center p-6"
        role="status"
        aria-live="polite"
      >
        <progress aria-label="Memuat ruang pengawasan" className="cbt-loading-spinner" />
        <p className="mt-4 text-sm font-extrabold text-[#1E257F]">Memuat Ruang Pengawasan...</p>
        <p className="mt-1 text-xs text-slate-400 text-center">
          Menyiapkan data peserta dan koneksi realtime
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-16 space-y-[26px]">
      {/* Sticky Page Header (Standar SMP IT HM 4B + Golden Ratio Action Hierarchy) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate('/cbt/jadwal')}
              className="w-[42px] h-[42px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 flex items-center justify-center shrink-0 transition cursor-pointer"
              title="Kembali ke Jadwal Ujian"
              aria-label="Kembali ke Jadwal Ujian"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Radio size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <MarqueeText as="h1" className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] font-bold text-primary tracking-[-0.015em] max-w-full">
                  {jadwal?.nama_ujian || 'Pengawasan Ujian CBT'}
                </MarqueeText>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-full text-[10px] font-bold uppercase tracking-wider animate-pulse">
                  <Radio size={11} />
                  <span>Live Monitor</span>
                </span>
                {bukaRemedial && (
                  <span className="px-2.5 py-0.5 bg-amber-50 border border-amber-200 text-amber-800 rounded-full text-[10px] font-bold uppercase tracking-wider">
                    ● Remedial Aktif
                  </span>
                )}
                {bukaSusulan && (
                  <span className="px-2.5 py-0.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-full text-[10px] font-bold uppercase tracking-wider">
                    ● Susulan Aktif
                  </span>
                )}
              </div>
              <MarqueeText as="p" className="text-[13px] leading-[21px] text-gray-600 mt-1 max-w-full">
                Kelas: <strong className="text-gray-900">{jadwal?.data_kelas?.nama_kelas || '-'}</strong> • Mapel:{' '}
                <strong className="text-gray-900">{jadwal?.data_mapel?.nama_mapel || '-'}</strong> • Pengawas:{' '}
                <strong className="text-gray-900">{jadwal?.pengawas?.nama || '-'}</strong>
              </MarqueeText>
            </div>
          </div>

          {/* Action Hierarchy: Maksimal 1 Primary CTA Solid (TTD Selesai), lainnya Secondary */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => navigate(`/cbt/cetak/hadir-peserta/${jadwalId}${buildPrintQueryString()}`)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-gray-50 text-gray-700 font-semibold text-[13px] leading-none rounded-[10px] border border-gray-200 transition cursor-pointer"
              title="Cetak Daftar Hadir Peserta sesuai filter aktif"
            >
              <Printer size={15} className="text-gray-500 shrink-0" />
              <span>Hadir Peserta</span>
            </button>
            <button
              type="button"
              onClick={() => navigate(`/cbt/cetak/berita-acara/${jadwalId}${buildPrintQueryString()}`)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-white hover:bg-gray-50 text-gray-700 font-semibold text-[13px] leading-none rounded-[10px] border border-gray-200 transition cursor-pointer"
              title="Cetak Berita Acara Ujian sesuai filter aktif"
            >
              <FileText size={15} className="text-gray-500 shrink-0" />
              <span>Berita Acara</span>
            </button>
            <button
              type="button"
              onClick={handleOpenSignModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-primary hover:bg-indigo-900 text-white font-bold text-[13px] leading-none rounded-[10px] shadow-xs transition cursor-pointer"
              title="Tanda Tangan Pengawas Selesai Ujian"
            >
              <PenTool size={15} className="shrink-0" />
              <span>TTD Selesai</span>
            </button>
          </div>
        </div>
      </header>

      {/* 4 Kartu KPI Seragam Putih (Anti Pastel Pelangi — Standar SMP IT HM 4C + Golden Ratio) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 sm:p-[26px] rounded-[16px] border border-gray-200 shadow-sm">
          <p className="text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600">Total Peserta</p>
          <p className="text-[26px] leading-[34px] font-extrabold text-primary tabular-nums mt-1.5">{totalSiswa}</p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Terdaftar pada filter aktif</p>
        </div>
        <div className="bg-white p-4 sm:p-[26px] rounded-[16px] border border-gray-200 shadow-sm">
          <p className="text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600">Sedang Aktif</p>
          <p className="text-[26px] leading-[34px] font-extrabold text-emerald-700 tabular-nums mt-1.5">{sedangMengerjakanAktif}</p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Mengerjakan soal CBT</p>
        </div>
        <div className="bg-white p-4 sm:p-[26px] rounded-[16px] border border-gray-200 shadow-sm">
          <p className="text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600">Sudah Selesai</p>
          <p className="text-[26px] leading-[34px] font-extrabold text-gray-900 tabular-nums mt-1.5">{sudahSelesai}</p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Sesi ujian terkumpul</p>
        </div>
        <div className="bg-white p-4 sm:p-[26px] rounded-[16px] border border-gray-200 shadow-sm">
          <p className="text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600">Terblokir</p>
          <p className="text-[26px] leading-[34px] font-extrabold text-rose-700 tabular-nums mt-1.5">{diblokir}</p>
          <p className="text-[13px] leading-[21px] text-gray-600 mt-1">Perlu verifikasi pengawas</p>
        </div>
      </div>

      {/* Panel Filter Ruang, Kelas, & Pencarian (Law of Proximity: label 6px di atas kontrol) */}
      <div className="bg-white p-4 sm:p-[26px] rounded-[16px] shadow-sm border border-gray-200 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-end">
          {/* Dropdown Ruang */}
          <div>
            <label htmlFor="pengawas-filter-ruang" className="block text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600 mb-1.5">
              Ruang Ujian
            </label>
            <div className="relative flex items-center bg-gray-50 border border-gray-200 rounded-[10px] px-3.5 py-2.5 focus-within:ring-2 focus-within:ring-primary focus-within:bg-white transition">
              <Building size={15} className="text-primary shrink-0 mr-2 pointer-events-none" />
              <select
                id="pengawas-filter-ruang"
                value={selectedRuangId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedRuangId(val);
                  const p = {};
                  if (val !== 'semua') p.ruangId = val;
                  if (selectedKelas !== 'semua') p.kelas = selectedKelas;
                  setSearchParams(p);
                }}
                className="w-full min-w-0 bg-transparent text-[13px] leading-[21px] font-semibold text-gray-800 focus:outline-none cursor-pointer truncate pr-1"
              >
                <option value="semua">Semua Ruangan ({sesiList.length})</option>
                {activeRuangTabs.map((tab) => {
                  const count = sesiList.filter((s) => String(s.ruang_id) === String(tab.id)).length;
                  return (
                    <option key={tab.id} value={tab.id}>
                      {tab.nama} ({count})
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Dropdown Kelas */}
          <div>
            <label htmlFor="pengawas-filter-kelas" className="block text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600 mb-1.5">
              Kelas / Rombel
            </label>
            <div className="relative flex items-center bg-gray-50 border border-gray-200 rounded-[10px] px-3.5 py-2.5 focus-within:ring-2 focus-within:ring-primary focus-within:bg-white transition">
              <Users size={15} className="text-primary shrink-0 mr-2 pointer-events-none" />
              <select
                id="pengawas-filter-kelas"
                value={selectedKelas}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedKelas(val);
                  const p = {};
                  if (selectedRuangId !== 'semua') p.ruangId = selectedRuangId;
                  if (val !== 'semua') p.kelas = val;
                  setSearchParams(p);
                }}
                className="w-full min-w-0 bg-transparent text-[13px] leading-[21px] font-semibold text-gray-800 focus:outline-none cursor-pointer truncate pr-1"
              >
                <option value="semua">
                  Semua Kelas ({selectedRuangId !== 'semua' ? sesiList.filter(s => String(s.ruang_id) === String(selectedRuangId)).length : sesiList.length})
                </option>
                {distinctKelasList.map((k) => {
                  const count = sesiList.filter((s) => {
                    if (selectedRuangId !== 'semua' && String(s.ruang_id) !== String(selectedRuangId)) return false;
                    return s.kelas === k;
                  }).length;
                  return (
                    <option key={k} value={k}>
                      Kelas {k} ({count})
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Pencarian Nama Siswa / NISN */}
          <div className="sm:col-span-2 lg:col-span-1">
            <label htmlFor="pengawas-filter-search" className="block text-[10px] leading-[16px] font-bold uppercase tracking-[0.04em] text-gray-600 mb-1.5">
              Cari Peserta
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                <input
                  id="pengawas-filter-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama siswa / NISN..."
                  className="w-full pl-9 pr-8 py-2.5 text-[13px] leading-[21px] rounded-[10px] border border-gray-200 bg-gray-50 focus:bg-white text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-primary transition"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 rounded-full cursor-pointer"
                    title="Hapus pencarian"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              {(searchQuery || selectedRuangId !== 'semua' || selectedKelas !== 'semua') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedRuangId('semua');
                    setSelectedKelas('semua');
                    setSearchParams({});
                  }}
                  className="px-3.5 py-2.5 text-[13px] leading-[21px] font-semibold rounded-[10px] bg-primaryContainer text-primary hover:bg-indigo-100 transition shrink-0 cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Baris Filter Cepat Remedial & Susulan (muncul saat mode Remedial/Susulan aktif atau ada peserta remedial/susulan) */}
        {showMakeupFilterBar && (
          <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 mr-1">Filter Peserta:</span>
            {[
              { key: 'semua', label: `Semua (${baseDisplayedSesiList.length})`, activeCls: 'bg-primary text-white border-primary' },
              { key: 'remedial_susulan', label: `Remedial & Susulan (${makeupCounts.combined})`, activeCls: 'bg-indigo-600 text-white border-indigo-600' },
              { key: 'remedial', label: `Remedial (${makeupCounts.remedial})`, activeCls: 'bg-amber-600 text-white border-amber-600' },
              { key: 'susulan', label: `Susulan (${makeupCounts.susulan})`, activeCls: 'bg-rose-600 text-white border-rose-600' },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setModeFilter(tab.key)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                  modeFilter === tab.key
                    ? tab.activeCls
                    : 'bg-gray-50 hover:bg-gray-100 text-gray-700 border-gray-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Banner Pemberitahuan jika Hentikan Timer Global Aktif */}
      {isGlobalTimerPaused && (
        <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-2.5 rounded-2xl flex items-center justify-between gap-3 text-xs font-bold shadow-2xs">
          <div className="flex items-center gap-2">
            <PauseCircle size={16} className="text-amber-600 shrink-0" />
            <span>
              Timer Ujian sedang DIJEDA (pengaturan "Hentikan Timer Ujian" aktif). Matikan di Pengaturan Ujian agar waktu countdown berjalan.
            </span>
          </div>
        </div>
      )}

      {/* Kontrol Pengawasan Serentak (Persis Gambar 1) */}
      <div className="bg-[#0b1329] text-white px-6 py-3.5 rounded-2xl shadow-md flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-slate-800/90 rounded-xl text-blue-400">
            <Video size={18} />
          </div>
          <div>
            <span className="text-xs font-bold block text-white">Kontrol Pengawasan Serentak</span>
            <span className="text-[10px] text-emerald-400 font-semibold block">
              Berlaku hanya untuk {displayedSesiList.length} siswa dalam filter aktif ({selectedKelas !== 'semua' ? selectedKelas : 'Semua Kelas'} • {selectedRuangId !== 'semua' ? (ruangList.find(r => String(r.id) === String(selectedRuangId))?.nama_ruang || `Ruang ${selectedRuangId}`) : 'Semua Ruangan'})
            </span>
          </div>
        </div>

        {(() => {
          const isAnyPaused = displayedSesiList.some(s => s.sesi?.status === 'dijeda');
          const isAnyRunning = displayedSesiList.some(s => s.sesi?.status === 'mengerjakan');
          const isAnyBlocked = displayedSesiList.some(s => s.sesi?.status === 'diblokir');
          const startedSessions = displayedSesiList.filter(s => s.sesi?.id && s.sesi?.status !== 'belum_mulai');
          const hasUnfinishedActive = displayedSesiList.some(s => s.sesi?.id && ['mengerjakan', 'dijeda', 'diblokir'].includes(s.sesi?.status));
          const hasWaitingMakeup = displayedSesiList.some((s) => {
            const m = getStudentMakeupMeta(s.sesi);
            return m.isWaitingRemedial || m.isWaitingSusulan;
          });
          const isAllFinished =
            startedSessions.length > 0 &&
            !hasUnfinishedActive &&
            !hasWaitingMakeup &&
            startedSessions.every(s => s.sesi?.status === 'selesai');

          return (
            <div className="flex flex-wrap items-center gap-2">
              {/* 1. Pesan Massal (Biru Muda Icon) */}
              <button
                onClick={handleOpenGlobalMsg}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs rounded-full border border-slate-700 transition"
              >
                <MessageSquare size={13} className="text-blue-400" />
                <span>Pesan Masal</span>
              </button>

              {/* 2. + Waktu Semua (Hijau Icon) */}
              <button
                onClick={handleAddExtraTimeGlobal}
                className="flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs rounded-full border border-slate-700 transition"
              >
                <PlusCircle size={13} className="text-emerald-400" />
                <span>+ Waktu Semua</span>
              </button>

              {/* 3. Jeda / Lanjutkan Semua (Orange / Hijau Icon) */}
              <button
                onClick={() => handleTogglePauseGlobal(isAnyPaused && !isAnyRunning ? 'resume' : 'pause')}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 font-semibold text-xs rounded-full border transition ${
                  isAnyPaused && !isAnyRunning
                    ? 'text-emerald-400 border-emerald-500/60'
                    : 'text-amber-400 border-amber-500/60'
                }`}
              >
                {isAnyPaused && !isAnyRunning ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
                <span>{isAnyPaused && !isAnyRunning ? 'Lanjutkan Semua' : 'Jeda Semua'}</span>
              </button>

              {/* 4. Blokir / Buka Blokir Semua (Merah / Hijau Icon) */}
              <button
                onClick={handleToggleBlockGlobal}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 font-semibold text-xs rounded-full border transition ${
                  isAnyBlocked && !isAnyRunning
                    ? 'text-emerald-400 border-emerald-500/60'
                    : 'text-rose-400 border-rose-500/60'
                }`}
              >
                {isAnyBlocked && !isAnyRunning ? <Unlock size={13} /> : <Lock size={13} />}
                <span>{isAnyBlocked && !isAnyRunning ? 'Buka Blokir Semua' : 'Blokir Semua'}</span>
              </button>

              {/* 5. Force Selesai / Mulai Lagi Semua (Merah / Biru) */}
              <button
                onClick={handleStopOrRestartGlobal}
                className={`flex items-center gap-1.5 px-4 py-1.5 text-white font-bold text-xs rounded-full shadow transition ${
                  isAllFinished
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : 'bg-rose-700 hover:bg-rose-800'
                }`}
              >
                {isAllFinished ? <RotateCcw size={13} /> : <Ban size={13} />}
                <span>{isAllFinished ? 'Mulai Lagi Semua' : 'Selesai Semua'}</span>
              </button>
            </div>
          );
        })()}
      </div>

      {/* Grid Multi-Card Pengawasan: lebar card konstan 152px, otomatis turun baris jika tidak muat */}
      {loading ? (
        <div className="bg-white rounded-2xl flex flex-col items-center justify-center min-h-[40vh] p-6" role="status" aria-live="polite">
          <progress aria-label="Memuat daftar peserta" className="cbt-loading-spinner" />
          <p className="mt-3 text-xs font-bold text-[#1E257F]">Memuat daftar peserta...</p>
        </div>
      ) : displayedSesiList.length === 0 ? (
        <div className="bg-white rounded-2xl p-12 text-center text-slate-400 font-medium">
          {searchQuery ? `Tidak ada siswa yang cocok dengan pencarian "${searchQuery}".` : 'Tidak ada peserta ujian pada filter ini.'}
        </div>
      ) : (
        <div className="cbt-proctor-grid">
          {displayedSesiList.map((siswa) => {
            const sesi = siswa.sesi;
            const isMengerjakan = sesi?.status === 'mengerjakan';
            const isSelesai = sesi?.status === 'selesai';
            const isDijeda = sesi?.status === 'dijeda';
            const isDiblokir = sesi?.status === 'diblokir';
            const isBlocked = isDiblokir;
            const studentDisplayName = String(siswa.nama || siswa.nama_lengkap || 'Nama Siswa');
            const sisaMenit = Math.max(0, Math.floor((sesi?.sisa_detik || 0) / 60));

            const liveFeed = liveVideoFeeds[siswa.id];
            const isFeedRecent = (liveFeed?.receivedAt || liveFeed?.timestamp) && (nowTs - (liveFeed.receivedAt || liveFeed.timestamp) < 45000);
            const hasLiveVideo = Boolean(liveFeed?.image && isFeedRecent);

            const isPageOpen = isStudentPageOpen(siswa.id);
            const isAktif = isMengerjakan && isPageOpen;
            const makeup = getStudentMakeupMeta(sesi);

            const statusText = isAktif
              ? 'Aktif'
              : makeup.isWaitingRemedial
                ? 'Remedial'
                : isSelesai
                  ? 'Selesai'
                  : isDijeda
                    ? 'Dijeda'
                    : isDiblokir
                      ? 'Diblokir'
                      : isMengerjakan
                        ? 'Tidak Aktif'
                        : makeup.isWaitingSusulan
                          ? 'Susulan'
                          : 'Belum Mulai';

            const statusPillCls = isAktif
              ? 'bg-emerald-600/90'
              : makeup.isWaitingRemedial
                ? 'bg-amber-500/95'
                : isSelesai
                  ? 'bg-purple-700/90'
                  : isDijeda
                    ? 'bg-amber-600/90'
                    : isDiblokir
                      ? 'bg-rose-600/90'
                      : isMengerjakan
                        ? 'bg-slate-600/90'
                        : makeup.isWaitingSusulan
                          ? 'bg-rose-600/95'
                          : 'bg-slate-500/80';

            const makeupModeBadge =
              !makeup.isWaitingRemedial && !makeup.isWaitingSusulan
                ? makeup.isSessionRemedial
                  ? { label: 'REMEDIAL', cls: 'bg-amber-500/95 text-white' }
                  : makeup.isSessionSusulan
                    ? { label: 'SUSULAN', cls: 'bg-rose-600/95 text-white' }
                    : null
                : null;

            const liveSisa = getLiveSisaDetik(siswa);
            const waktuText = sesi?.id ? formatTimeWithSeconds(liveSisa) : 'Waktu';

            return (
              <div
                key={siswa.id}
                className={`cbt-proctor-card relative rounded-2xl shadow-md hover:shadow-xl transition-shadow duration-200 cursor-pointer
                  ${hasLiveVideo && liveFeed.faceStatus !== 'normal'
                    ? 'ring-2 ring-rose-500 ring-offset-1'
                    : hasLiveVideo
                      ? 'ring-1 ring-emerald-400/60'
                      : makeup.isWaitingRemedial
                        ? 'ring-2 ring-amber-400/90'
                        : makeup.isWaitingSusulan
                          ? 'ring-2 ring-rose-400/90'
                          : 'ring-1 ring-gray-200'
                  }`}
                onClick={() => setPreviewStudent({ ...siswa, liveFeed })}
              >
                {/* ── LAYER 0: Video / Foto / Inisial — full card ── */}
                <div className="absolute inset-0 bg-slate-700">
                  {hasLiveVideo ? (
                    <img
                      src={liveFeed.image}
                      alt={studentDisplayName}
                      className="block absolute inset-0 w-full h-full object-cover -scale-x-100"
                    />
                  ) : siswa.foto_url ? (
                    <img
                      src={siswa.foto_url}
                      alt={studentDisplayName}
                      className="block absolute inset-0 w-full h-full object-cover"
                    />
                  ) : (
                    <div className={`absolute inset-0 flex items-center justify-center text-xl font-black text-white/60
                      ${isMengerjakan ? 'bg-emerald-800' : makeup.isWaitingRemedial ? 'bg-amber-800' : makeup.isWaitingSusulan ? 'bg-rose-900' : isSelesai ? 'bg-purple-900' : isDijeda ? 'bg-amber-900' : isDiblokir ? 'bg-rose-900' : 'bg-slate-700'}`}
                    >
                      {studentDisplayName.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  {/* Gradient: atas+bawah gelap agar semua overlay terbaca */}
                  <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-transparent to-black/75 pointer-events-none" />
                </div>

                {/* ── LAYER 1: Pills Kiri Atas (Kelas & No. Meja - Tidak Tertutup) ── */}
                <div className="absolute top-1.5 left-1.5 flex flex-col items-start gap-1 z-10 pointer-events-none max-w-[68px]">
                  <MarqueeText className="max-w-full bg-black/60 backdrop-blur-sm text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full leading-none shadow-xs">
                    {siswa.kelas || 'Kelas'}
                  </MarqueeText>
                  <MarqueeText className="max-w-full bg-black/60 backdrop-blur-sm text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full leading-none shadow-xs">
                    {siswa.nomor_meja ? `Meja ${siswa.nomor_meja}` : 'Meja -'}
                  </MarqueeText>
                </div>

                {/* ── LAYER 1: Pills Kanan Atas (Status & Sisa Waktu Berdetik - Tidak Tertutup) ── */}
                <div className="absolute top-1.5 right-1.5 flex flex-col items-end gap-1 z-10 pointer-events-none max-w-[74px]">
                  <MarqueeText className={`max-w-full text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full leading-none shadow-xs ${statusPillCls}`}>
                    {statusText}
                  </MarqueeText>
                  {makeupModeBadge && (
                    <MarqueeText className={`max-w-full text-[8px] font-black px-1.5 py-0.5 rounded-full leading-none shadow-xs uppercase ${makeupModeBadge.cls}`}>
                      {makeupModeBadge.label}
                    </MarqueeText>
                  )}
                  <MarqueeText className="max-w-full bg-black/60 backdrop-blur-sm text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full leading-none shadow-xs font-mono">
                    {waktuText}
                  </MarqueeText>
                </div>

                {/* Live dot — tengah atas */}
                {hasLiveVideo && (
                  <span className="absolute top-2 left-1/2 -translate-x-1/2 flex h-2 w-2 z-10">
                    <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${liveFeed.faceStatus !== 'normal' ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                    <span className={`relative inline-flex rounded-full h-2 w-2 ${liveFeed.faceStatus !== 'normal' ? 'bg-rose-500' : 'bg-emerald-500'}`} />
                  </span>
                )}

                  {/* Anomali Banner */}
                  {hasLiveVideo && liveFeed.faceStatus !== 'normal' && (
                    <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-center pointer-events-none">
                      <span className="bg-rose-600/90 text-white text-[8px] font-black px-2 py-0.5 rounded-full uppercase tracking-widest animate-pulse">
                        ⚠ ANOMALI
                      </span>
                    </div>
                  )}

                {/* ── LAYER 2: Info + Tombol — absolute bottom overlay ── */}
                <div
                  className="absolute bottom-0 inset-x-0 px-1.5 pb-1 pt-0.5 flex flex-col gap-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Pill Nama */}
                  <MarqueeText as="div" className="bg-black/55 backdrop-blur-sm text-white text-[9px] font-bold px-2 py-0.5 rounded-full text-center">
                    {studentDisplayName}
                  </MarqueeText>
                  {/* Pill NISN & NIPD */}
                  <MarqueeText as="div" className="bg-black/55 backdrop-blur-sm text-white/90 text-[8px] font-mono px-2 py-0.5 rounded-full text-center">
                    {[siswa.nisn && `NISN: ${siswa.nisn}`, siswa.nipd && `NIPD: ${siswa.nipd}`].filter(Boolean).join(' · ') || '—'}
                  </MarqueeText>
                  {/* 5 Tombol Aksi */}
                  <div className="flex gap-0.5 mt-1">
                    {/* 1. Pesan (Biru Muda) */}
                    <button
                      onClick={(e) => { e.stopPropagation(); setTargetSesi(sesi); setIsMsgModalOpen(true); }}
                      title="Kirim Pesan"
                      className="flex-1 flex items-center justify-center py-1.5 rounded-md bg-blue-100 hover:bg-blue-200 text-blue-600 transition"
                    >
                      <MessageSquare size={13} />
                    </button>
                    {/* 2. Tambah Waktu (Hijau) */}
                    <button
                      onClick={(e) => { e.stopPropagation(); handleAddExtraTime(sesi, studentDisplayName); }}
                      title="Tambah Waktu"
                      className="flex-1 flex items-center justify-center py-1.5 rounded-md bg-[#00e676] hover:bg-green-500 text-white transition"
                    >
                      <PlusCircle size={13} />
                    </button>
                    {/* 3. Jeda / Lanjutkan */}
                    {isDijeda ? (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleTogglePause(sesi); }}
                        title="Lanjutkan"
                        className="flex-1 flex items-center justify-center py-1.5 rounded-md bg-[#16a34a] hover:bg-green-700 text-white transition"
                      >
                        <PlayCircle size={13} />
                      </button>
                    ) : (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleTogglePause(sesi); }}
                        title="Jeda"
                        className="flex-1 flex items-center justify-center py-1.5 rounded-md bg-[#ff9100] hover:bg-orange-500 text-white transition"
                      >
                        <PauseCircle size={13} />
                      </button>
                    )}
                    {/* 4. Blokir / Buka Blokir (Gembok Terbuka Hijau / Gembok Tertutup Merah) */}
                    <button
                      onClick={(e) => { e.stopPropagation(); handleToggleBlock(sesi); }}
                      title={isBlocked ? 'Buka Blokir' : 'Blokir'}
                      className={`flex-1 flex items-center justify-center py-1.5 rounded-md transition shadow-xs ${isBlocked
                        ? 'bg-rose-600 hover:bg-rose-700 text-white'
                        : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        }`}
                    >
                      {isBlocked ? <Lock size={13} /> : <Unlock size={13} />}
                    </button>
                    {/* 5. Force Selesai / Mulai Lagi (Panah Melingkar untuk Selesai) */}
                    {isSelesai ? (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleRestartSingle(sesi, studentDisplayName); }}
                        title="Mulai Lagi Ujian"
                        className="flex-1 flex items-center justify-center py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white transition shadow-xs"
                      >
                        <RotateCcw size={13} />
                      </button>
                    ) : (
                      <button
                        onClick={(e) => { e.stopPropagation(); handleStopSingle(siswa); }}
                        title="Selesai Ujian"
                        className="flex-1 flex items-center justify-center py-1.5 rounded-md bg-[#be123c] hover:bg-rose-800 text-white transition"
                      >
                        <Ban size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}



      {/* Modal Kirim Pesan Pengawas (Global atau Per Siswa) */}
      {isMsgModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95">
            <h3 className="text-base font-bold text-primary mb-1 flex items-center gap-2">
              <MessageSquare size={18} />
              <span>{targetSesi ? 'Kirim Pesan ke Siswa' : 'Kirim Pesan Masal ke Seluruh Siswa'}</span>
            </h3>
            <p className="text-xs text-gray-500 mb-4">
              {targetSesi
                ? 'Peringatan akan tampil sebagai banner modal di layar ujian siswa yang bersangkutan.'
                : 'Peringatan akan disiarkan ke seluruh layar ujian siswa di ruangan ini.'}
            </p>

            <form onSubmit={handleSendMessage} className="space-y-4">
              <textarea
                rows={3}
                placeholder="Misal: Harap tertib, jangan menoleh atau membuka aplikasi lain selama ujian berlangsung!"
                value={pesanTeks}
                onChange={(e) => setPesanTeks(e.target.value)}
                className="w-full text-xs border rounded-xl p-3 outline-none focus:ring-2 focus:ring-primary"
                required
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsMsgModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-md"
                >
                  Kirim Peringatan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Zoom/Preview Video Live Siswa */}
      {previewStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
          <div className="bg-slate-900 border border-slate-700 text-white rounded-3xl p-6 w-full max-w-lg shadow-2xl animate-in zoom-in-95">
            {/* Header Modal */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400">
                  <Camera size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white leading-tight">
                    {previewStudent.nama || previewStudent.nama_lengkap || 'Siswa'}
                  </h3>
                  <p className="text-xs text-slate-400">
                    Kelas: <span className="text-white font-semibold">{previewStudent.kelas || '-'}</span> • Meja:{' '}
                    <span className="text-white font-semibold">#{previewStudent.nomor_meja || '-'}</span> • NISN:{' '}
                    <span className="text-white font-semibold">{previewStudent.nisn || '-'}</span>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setPreviewStudent(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
              >
                <X size={20} />
              </button>
            </div>

            {/* Video Viewport */}
            <div className="my-5 relative rounded-2xl overflow-hidden bg-black aspect-video flex items-center justify-center border border-slate-800 shadow-inner">
              {liveVideoFeeds[previewStudent.id]?.image ? (
                <>
                  <img
                    src={liveVideoFeeds[previewStudent.id].image}
                    alt={previewStudent.nama}
                    className="w-full h-full object-cover -scale-x-100"
                  />
                  {/* Badge Status Live */}
                  <div className="absolute top-3 left-3 flex items-center gap-2 px-2.5 py-1 bg-black/70 backdrop-blur-md rounded-lg text-[10px] font-black tracking-wider text-emerald-400 border border-emerald-500/30">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping"></span>
                    <span>LIVE STREAM</span>
                  </div>

                  {/* Telemetry Status AI Face */}
                  <div className={`absolute top-3 right-3 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider backdrop-blur-md border ${liveVideoFeeds[previewStudent.id].faceStatus === 'normal'
                    ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/40'
                    : 'bg-rose-950/80 text-rose-300 border-rose-500/50 animate-pulse'
                    }`}>
                    AI: {liveVideoFeeds[previewStudent.id].faceStatus === 'normal' ? 'WAJAH NORMAL' : `ANOMALI (${liveVideoFeeds[previewStudent.id].faceStatus})`}
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center justify-center p-8 text-center text-slate-500">
                  <div className="w-16 h-16 rounded-full bg-slate-800 flex items-center justify-center text-slate-400 mb-3">
                    <Camera size={28} />
                  </div>
                  <p className="text-sm font-bold text-slate-300">Kamera Belum Aktif / Offline</p>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs">
                    Siswa belum membuka lembar ujian atau kamera siswa belum diizinkan browser.
                  </p>
                </div>
              )}
            </div>

            {/* Quick Actions for this Student */}
            <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-400">
                Status Ujian:{' '}
                <strong className="text-white capitalize">
                  {previewStudent.sesi?.status || 'Belum Mulai'}
                </strong>
              </span>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setTargetSesi(previewStudent.sesi);
                    setIsMsgModalOpen(true);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition flex items-center gap-1.5"
                >
                  <MessageSquare size={13} />
                  <span>Kirim Pesan</span>
                </button>
                <button
                  onClick={() => handleAddExtraTime(previewStudent.sesi, previewStudent.nama || previewStudent.nama_lengkap)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition flex items-center gap-1.5"
                >
                  <PlusCircle size={13} />
                  <span>Tambah Waktu</span>
                </button>
                <button
                  onClick={() => handleToggleBlock(previewStudent.sesi)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${previewStudent.sesi?.status === 'diblokir'
                    ? 'bg-rose-600 hover:bg-rose-700 text-white'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    }`}
                >
                  {previewStudent.sesi?.status === 'diblokir' ? <Lock size={13} /> : <Unlock size={13} />}
                  <span>{previewStudent.sesi?.status === 'diblokir' ? 'Buka Blokir' : 'Blokir'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tanda Tangan Pengawas Selesai Ujian (3b & 4b) */}
      {isSignModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-gray-200 overflow-hidden">
            <div className="bg-[#1E257F] text-white px-5 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black">Pengesahan & Tanda Tangan Pengawas</h3>
                <p className="text-[11px] text-indigo-200 mt-0.5">
                  Nama & TTD {getSapaanPegawai()} akan otomatis tercantum di Berita Acara & Daftar Hadir
                </p>
              </div>
              <button
                onClick={() => setIsSignModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/15 transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-indigo-50 border border-indigo-100 rounded-xl p-3 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-gray-500">Pengawas Penandatangan:</span>
                  <span className="font-bold text-[#1E257F]">{currentGuru?.nama || 'Pengawas Login'}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Filter Aktif:</span>
                  <span className="font-bold text-gray-800">
                    {selectedRuangId !== 'semua'
                      ? activeRuangTabs.find((t) => String(t.id) === String(selectedRuangId))?.nama || 'Ruang Terpilih'
                      : 'Semua Ruangan'}
                    {selectedKelas !== 'semua' ? ` • Kelas ${selectedKelas}` : ''}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-500">Rekap Peserta (Filter Aktif):</span>
                  <span className="font-bold text-emerald-700">
                    {displayedSesiList.filter((s) => ['mengerjakan', 'selesai', 'dijeda'].includes(s.sesi?.status)).length} Hadir / {displayedSesiList.length} Terdaftar
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Catatan Pelaksanaan Ujian
                </label>
                <textarea
                  rows={2}
                  value={signCatatan}
                  onChange={(e) => setSignCatatan(e.target.value)}
                  className="w-full text-xs border border-gray-200 rounded-xl p-2.5 bg-gray-50 focus:bg-white outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Tanda Tangan Pengawas
                </label>
                <SignatureCanvas
                  initialValue={signDataUrl}
                  height={160}
                  onChange={(dataUrl) => setSignDataUrl(dataUrl || '')}
                  onClear={() => setSignDataUrl('')}
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsSignModalOpen(false)}
                  disabled={savingSign}
                  className="px-4 py-2.5 text-xs font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl transition cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => handleSavePengawasSign(signDataUrl)}
                  disabled={!signDataUrl || savingSign}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#1E257F] hover:bg-blue-900 disabled:bg-gray-300 disabled:cursor-not-allowed text-white text-xs font-extrabold rounded-xl shadow transition cursor-pointer"
                >
                  <CheckCircle2 size={15} />
                  <span>{savingSign ? 'Menyimpan...' : 'Simpan Pengesahan'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
