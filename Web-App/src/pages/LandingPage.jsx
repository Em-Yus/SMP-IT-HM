import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Menu, X, Megaphone, MapPin, Mail, CheckCircle2, ArrowRight, Sparkles } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import { isBosItem } from '../utils/biayaMutuHelper';

export default function LandingPage() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const [pengumuman, setPengumuman] = useState([]);
  const [galeri, setGaleri] = useState([]);

  const [heroImg, setHeroImg] = useState('');
  const [profilImg, setProfilImg] = useState('https://images.unsplash.com/photo-1577896337627-8013880e9819?ixlib=rb-1.2.1&auto=format&fit=crop&w=800&q=80');
  const [tagline, setTagline] = useState('Mengaji - Berprestasi - Berakhlaq Terpuji');
  const [sejarah1, setSejarah1] = useState('Didirikan pada tahun 2019 oleh Ust. Ahmad Nurudin atas keprihatinan sahabatnya, Ust. Ahmad Syathori, terhadap anak-anak lulusan SD yang belum mampu membaca Al-Qur\'an.');
  const [sejarah2, setSejarah2] = useState('Sejak awal, sekolah ini berfokus pada pendidikan Islam berbasis pesantren, agar siswa tidak malu belajar agama dari nol.');

  const [loggedInRole, setLoggedInRole] = useState(null);

  const convertToDirectLink = (url) => {
    if (!url) return "";
    if (url.includes('drive.google.com')) {
      let match = url.match(/\/d\/(.+?)(\/|$)/);
      if (match) return "https://drive.google.com/uc?export=view&id=" + match[1];
      match = url.match(/id=(.+?)($|&)/);
      if (match) return "https://drive.google.com/uc?export=view&id=" + match[1];
    }
    return url;
  };

  useEffect(() => {
    // Check if user is logged in
    if (localStorage.getItem('user_guru')) {
      setLoggedInRole('guru');
    } else if (localStorage.getItem('user_siswa')) {
      setLoggedInRole('siswa');
    }

    const handleScroll = () => {
      setIsScrolled(window.scrollY > 50);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    const fetchCmsData = async () => {
      try {
        // Coba fetch dari Supabase untuk Pengumuman Publik
        const { data: pengumumanData } = await supabase
          .from('cms_pengumuman')
          .select('*')
          .eq('status', 'Aktif')
          .in('target', ['Publik', 'Semua'])
          .order('created_at', { ascending: false });

        if (pengumumanData) {
          setPengumuman(pengumumanData);
        }

        // Coba fetch dari Supabase untuk Galeri
        const { data: galeriData } = await supabase
          .from('cms_galeri')
          .select('*')
          .order('album_date', { ascending: false })
          .limit(5);

        if (galeriData && galeriData.length > 0) {
          setGaleri(galeriData);
        }

        // Coba fetch dari Supabase untuk Beranda
        const { data: berandaData, error: berandaError } = await supabase
          .from('cms_beranda')
          .select('*')
          .eq('id', 1)
          .single();

        if (!berandaError && berandaData) {
          if (berandaData.hero_img) setHeroImg(convertToDirectLink(berandaData.hero_img));
          if (berandaData.profil_img) setProfilImg(convertToDirectLink(berandaData.profil_img));
          if (berandaData.tagline) setTagline(berandaData.tagline);
          if (berandaData.sejarah_1) setSejarah1(berandaData.sejarah_1);
          if (berandaData.sejarah_2) setSejarah2(berandaData.sejarah_2);
        } else {
          // Fallback dari Google Apps Script jika cms_beranda belum ada isinya (opsional)
          const gasUrl = "https://script.google.com/macros/s/AKfycbw7eSoHxYApJJ8ht18mWXHHl_ZOcb7BteVgUp5xb-348wS0GX5rQWqackypGsPKDcKR-w/exec?type=landing";
          const res = await fetch(gasUrl);
          const result = await res.json();
          if (result.status === 'success') {
            const data = result.data;
            if (data.hero && !berandaData?.hero_img) setHeroImg(convertToDirectLink(data.hero));
            if (data.profil && !berandaData?.profil_img) setProfilImg(convertToDirectLink(data.profil));
            if ((!galeriData || galeriData.length === 0) && data.galeri) {
              const mappedGaleri = data.galeri.map((g, i) => ({ id: i, url: convertToDirectLink(g.url) }));
              setGaleri(mappedGaleri);
            }
          }
        }
      } catch (err) {
        console.error('Failed to fetch CMS Data', err);
      }
    };
    fetchCmsData();
  }, []);

  // Fetch Dinamis Biaya PPM dari Supabase
  const [biayaPPM, setBiayaPPM] = useState({ k7: 1000000, k8: 500000, k9: 1000000 });
  const [tahunPPM, setTahunPPM] = useState('2026/2027');

  useEffect(() => {
    const fetchBPM = async () => {
      try {
        const { data, error } = await supabase
          .from('biaya_pengembangan_mutu')
          .select('tipe_siswa, data_anggaran, tahun_pelajaran')
          .eq('semester', 'Tahunan')
          .order('tahun_pelajaran', { ascending: false });

        if (!error && data && data.length > 0) {
          const latestYear = data[0].tahun_pelajaran;
          setTahunPPM(latestYear);

          const latestData = data.filter(d => d.tahun_pelajaran === latestYear);
          const siswaBaruConf = latestData.find(d => d.tipe_siswa === 'Siswa Baru') || latestData[0];
          const items = Array.isArray(siswaBaruConf?.data_anggaran) ? siswaBaruConf.data_anggaran : [];

          let k7 = 0, k8 = 0, k9 = 0;
          items.forEach(curr => {
            if (isBosItem(curr)) return;
            k7 += Number(curr.tingkat7 ?? curr.kelas7 ?? 0) || 0;
            k8 += Number(curr.tingkat8 ?? curr.kelas8 ?? 0) || 0;
            k9 += Number(curr.tingkat9 ?? curr.kelas9 ?? 0) || 0;
          });

          setBiayaPPM({
            k7: k7 || 1100000,
            k8: k8 || 600000,
            k9: k9 || 1100000,
          });
        }
      } catch (err) {
        console.error('Failed to fetch Biaya PPM', err);
      }
    };
    fetchBPM();
  }, []);

  // Use Intersection Observer for Reveal Animation
  useEffect(() => {
    const reveals = document.querySelectorAll('.reveal, .reveal-left, .reveal-right, .reveal-scale');
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('active');
          }
        });
      },
      { threshold: 0.1 }
    );
    reveals.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="bg-[#F8F9FA] text-[#1A1818] font-sans antialiased">
      {/* NAVBAR */}
      <nav className={`fixed w-full z-50 transition-all duration-300 ${isScrolled ? 'glass-nav py-2.5' : 'transparent-nav py-4'}`}>
        <div className="max-w-7xl mx-auto px-5 sm:px-6 flex justify-between items-center">
          <a href="#" className="flex items-center gap-3 group">
            <img
              src="/icons/smpithm-logo-192.png"
              alt="Logo SMP IT Hidayatul Mubtadi-ien"
              className="w-11 h-11 object-contain landing-logo-drop transition-transform duration-300 group-hover:scale-105"
            />
            <div className="flex flex-col">
              <span className={`brand-text text-base sm:text-lg font-extrabold transition-colors leading-tight tracking-wide ${isScrolled ? 'brand-text-main' : ''}`}>
                SMP IT
              </span>
              <span className={`brand-text text-xs sm:text-sm font-semibold transition-colors leading-tight ${isScrolled ? 'brand-text-sub' : ''}`}>
                Hidayatul Mubtadi-ien
              </span>
            </div>
          </a>

          {/* Desktop Menu */}
          <div className="hidden md:flex items-center gap-7">
            <div className="flex items-center space-x-7 font-semibold text-sm">
              <a href="#hero-section" className="nav-item transition-colors duration-200">Beranda</a>
              <a href="#profil" className="nav-item transition-colors duration-200">Profil</a>
              <a href="#akademik" className="nav-item transition-colors duration-200">Akademik</a>
              <a href="#ppdb" className="nav-item transition-colors duration-200">PPDB</a>
              <a href="#kontak" className="nav-item transition-colors duration-200">Kontak</a>
              <Link to="/download" className="nav-item transition-colors duration-200">Download</Link>
            </div>
            {loggedInRole ? (
              <Link
                to={loggedInRole === 'guru' ? '/dashboard-guru' : '/dashboard-siswa'}
                className="bg-[#84D43F] hover:bg-[#93e050] text-[#14195C] px-5 py-2.5 rounded-full font-extrabold transition-all duration-200 hover:-translate-y-0.5 hover-glow shadow-md text-sm flex items-center gap-2"
              >
                <i className="fas fa-columns" aria-hidden="true"></i>
                <span>Dashboard</span>
              </Link>
            ) : (
              <Link
                to="/login-siswa"
                className="bg-[#84D43F] hover:bg-[#93e050] text-[#14195C] px-5 py-2.5 rounded-full font-extrabold transition-all duration-200 hover:-translate-y-0.5 hover-glow shadow-md text-sm flex items-center gap-2"
              >
                <i className="fas fa-sign-in-alt" aria-hidden="true"></i>
                <span>Login / Daftar</span>
              </Link>
            )}
          </div>

          {/* Mobile Menu Button */}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label={isMobileMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
            aria-expanded={isMobileMenuOpen}
            className={`md:hidden p-2 rounded-xl transition-colors cursor-pointer ${isScrolled
                ? 'text-[#1E257F] bg-[#ECEEFF]/70 hover:bg-[#ECEEFF]'
                : 'text-white bg-white/15 hover:bg-white/25 backdrop-blur-xs'
              }`}
          >
            {isMobileMenuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>

        {/* Mobile Menu */}
        {isMobileMenuOpen && (
          <div className="md:hidden bg-white/95 backdrop-blur-xl border-t border-slate-200 mt-2.5 shadow-xl absolute w-full text-slate-700 rounded-b-3xl overflow-hidden">
            <div className="py-2 px-3 space-y-0.5 font-semibold text-sm">
              <a href="#hero-section" onClick={() => setIsMobileMenuOpen(false)} className="block py-2.5 px-4 rounded-xl hover:bg-[#ECEEFF] hover:text-[#1E257F] transition">Beranda</a>
              <a href="#profil" onClick={() => setIsMobileMenuOpen(false)} className="block py-2.5 px-4 rounded-xl hover:bg-[#ECEEFF] hover:text-[#1E257F] transition">Profil</a>
              <a href="#akademik" onClick={() => setIsMobileMenuOpen(false)} className="block py-2.5 px-4 rounded-xl hover:bg-[#ECEEFF] hover:text-[#1E257F] transition">Akademik</a>
              <a href="#ppdb" onClick={() => setIsMobileMenuOpen(false)} className="block py-2.5 px-4 rounded-xl hover:bg-[#ECEEFF] hover:text-[#1E257F] transition">PPDB</a>
              <a href="#kontak" onClick={() => setIsMobileMenuOpen(false)} className="block py-2.5 px-4 rounded-xl hover:bg-[#ECEEFF] hover:text-[#1E257F] transition">Kontak</a>
              <Link to="/download" onClick={() => setIsMobileMenuOpen(false)} className="block py-2.5 px-4 rounded-xl hover:bg-[#ECEEFF] hover:text-[#1E257F] transition">Download</Link>
            </div>
            <div className="border-t border-slate-100 p-4">
              {loggedInRole ? (
                <Link
                  to={loggedInRole === 'guru' ? '/dashboard-guru' : '/dashboard-siswa'}
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="block text-center bg-[#84D43F] hover:bg-[#93e050] text-[#14195C] py-3 rounded-full font-extrabold shadow-sm transition"
                >
                  Buka Dashboard
                </Link>
              ) : (
                <Link
                  to="/login-siswa"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="block text-center bg-[#1E257F] hover:bg-[#14195C] text-white py-3 rounded-full font-extrabold shadow-sm transition"
                >
                  Login / Daftar
                </Link>
              )}
            </div>
          </div>
        )}
      </nav>

      {/* HERO SECTION */}
      <section
        id="hero-section"
        className="relative min-h-[100svh] flex items-center justify-center parallax text-center px-5 sm:px-6 pt-28 pb-32 sm:pb-40 overflow-hidden bg-[#14195C]"
        style={heroImg ? { backgroundImage: `url('${heroImg}')` } : {}}
      >
        <div className="hero-overlay"></div>
        <div className="absolute inset-0 landing-dot-pattern opacity-45 z-[2] pointer-events-none" aria-hidden="true"></div>
        <div className="absolute top-24 left-8 w-72 h-72 bg-white/10 rounded-full blur-3xl float-anim z-[2] pointer-events-none" style={{ animationDelay: '0s' }} aria-hidden="true"></div>
        <div className="absolute bottom-24 right-8 w-96 h-96 bg-[#84D43F]/20 rounded-full blur-3xl float-anim z-[2] pointer-events-none" style={{ animationDelay: '2s' }} aria-hidden="true"></div>

        <div className="relative z-20 text-white max-w-4xl mx-auto">
          <span className="inline-flex items-center gap-2 bg-[#84D43F] text-[#14195C] px-4 py-1.5 rounded-full text-xs sm:text-sm font-extrabold tracking-wider mb-5 uppercase shadow-lg">
            <Sparkles size={14} aria-hidden="true" />
            <span>NPSN: 70004822</span>
          </span>

          <h1 className="text-4xl sm:text-5xl md:text-6xl font-extrabold mb-5 leading-[1.12] tracking-tight drop-shadow-md">
            SMP IT <br />
            <span className="text-[#a8ec6e]">Hidayatul Mubtadi-ien</span>
          </h1>

          {pengumuman.length > 0 && (
            <div className="bg-amber-300/95 text-[#14195C] rounded-2xl p-5 mb-7 text-left max-w-2xl mx-auto shadow-xl backdrop-blur-md border border-amber-200/90">
              <h3 className="font-extrabold flex items-center gap-2 mb-2.5 text-sm sm:text-base uppercase tracking-wide">
                <span className="w-7 h-7 rounded-xl bg-[#14195C] text-amber-300 flex items-center justify-center shrink-0">
                  <Megaphone size={15} aria-hidden="true" />
                </span>
                <span>Pengumuman Terbaru</span>
              </h3>
              <ul className="space-y-2.5">
                {pengumuman.map(p => (
                  <li key={p.id} className="border-l-[3px] border-[#1E257F] pl-3">
                    <strong className="block text-xs uppercase tracking-wider text-[#1E257F]/85 font-extrabold">{p.judul}</strong>
                    <span className="text-sm sm:text-base font-semibold leading-snug">{p.isi}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-lg sm:text-xl md:text-2xl font-light text-white/95 mb-9 italic drop-shadow-sm max-w-2xl mx-auto reveal" style={{ transitionDelay: '0.15s' }}>
            &ldquo;{tagline}&rdquo;
          </p>

          <div className="flex flex-col sm:flex-row gap-3.5 justify-center items-center">
            <Link
              to="/pendaftaran-siswa"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-[#84D43F] hover:bg-[#93e050] text-[#14195C] px-8 py-3.5 rounded-full font-extrabold transition-all duration-200 hover:-translate-y-0.5 hover-glow shadow-lg"
            >
              <span>Daftar Sekarang</span>
              <ArrowRight size={17} aria-hidden="true" />
            </Link>
            <a
              href="#profil"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 bg-white/10 hover:bg-white text-white hover:text-[#1E257F] border border-white/60 hover:border-white backdrop-blur-sm px-8 py-3.5 rounded-full font-bold transition-all duration-200 shadow-lg"
            >
              <span>Tentang Kami</span>
            </a>
          </div>
        </div>

        {/* Bottom Smooth Wave Seamlessly Matching #F8F9FA */}
        <div className="absolute bottom-0 left-0 w-full overflow-hidden leading-none z-10 -mb-px" aria-hidden="true">
          <svg className="relative block w-full h-[76px] sm:h-[110px] md:h-[136px]" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 320" preserveAspectRatio="none">
            <path fill="#F8F9FA" fillOpacity="1" d="M0,192L48,202.7C96,213,192,235,288,229.3C384,224,480,192,576,170.7C672,149,768,139,864,154.7C960,171,1056,213,1152,218.7C1248,224,1344,192,1392,176L1440,160V320H1392C1344,320,1248,320,1152,320C1056,320,960,320,864,320C768,320,672,320,576,320C480,320,384,320,288,320C192,320,96,320,48,320H0Z"></path>
          </svg>
        </div>
      </section>

      {/* PROFIL SEKOLAH */}
      <section id="profil" className="py-20 sm:py-24 bg-[#F8F9FA]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6">
          <div className="text-center mb-14 reveal">
            <span className="inline-block px-3.5 py-1 rounded-full bg-[#ECEEFF] text-[#1E257F] text-xs font-extrabold uppercase tracking-widest mb-3">
              Profil Lembaga
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-[#1E257F] mb-3">Profil Sekolah</h2>
            <div className="w-20 h-1.5 bg-gradient-to-r from-[#1E257F] to-[#84D43F] mx-auto rounded-full"></div>
          </div>

          <div className="grid md:grid-cols-2 gap-10 lg:gap-14 items-center">
            <div className="reveal-left relative">
              <div className="absolute -inset-2.5 rounded-[2rem] bg-gradient-to-tr from-[#1E257F]/15 via-transparent to-[#84D43F]/25 pointer-events-none" aria-hidden="true"></div>
              <div className="relative rounded-3xl overflow-hidden border border-slate-200/80 bg-white p-2 landing-card-elevated">
                <img
                  src={profilImg}
                  alt="Kegiatan Belajar SMP IT Hidayatul Mubtadi-ien"
                  referrerPolicy="no-referrer"
                  className="rounded-2xl w-full h-80 sm:h-96 object-cover transition-transform duration-500 hover:scale-[1.03]"
                />
              </div>
            </div>

            <div className="reveal-right space-y-5">
              <div className="bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-7 landing-card-shadow">
                <div className="flex items-center gap-3 mb-3">
                  <span className="w-1.5 h-7 rounded-full bg-[#84D43F]"></span>
                  <h3 className="text-xl sm:text-2xl font-extrabold text-[#1E257F]">Tentang SMP IT HM</h3>
                </div>
                <p className="text-[#475569] leading-relaxed text-sm sm:text-base">
                  SMP IT Hidayatul Mubtadi-ien (SMP IT HM) adalah lembaga pendidikan menengah pertama berbasis Islam terpadu yang memadukan kurikulum nasional (Kurikulum Merdeka) dengan penguatan nilai-nilai kepesantrenan. Kami berkomitmen mencetak generasi Qur&apos;ani yang berakhlak mulia, unggul dalam ilmu pengetahuan, dan cakap dalam teknologi digital.
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-6 sm:p-7 landing-card-shadow">
                <div className="flex items-center gap-3 mb-3">
                  <span className="w-1.5 h-7 rounded-full bg-[#1E257F]"></span>
                  <h3 className="text-xl sm:text-2xl font-extrabold text-[#1E257F]">Sejarah Singkat</h3>
                </div>
                <p className="text-[#475569] leading-relaxed text-sm sm:text-base mb-3.5">
                  {sejarah1}
                </p>
                <p className="text-[#475569] leading-relaxed text-sm sm:text-base">
                  {sejarah2}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* AKADEMIK & PROGRAM */}
      <section id="akademik" className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-5 sm:px-6">
          <div className="text-center mb-14 reveal">
            <span className="inline-block px-3.5 py-1 rounded-full bg-[#F2FBEB] text-emerald-800 border border-[#84D43F]/40 text-xs font-extrabold uppercase tracking-widest mb-3">
              Kurikulum &amp; Program
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-[#1E257F] mb-3">Akademik &amp; Program Unggulan</h2>
            <div className="w-20 h-1.5 bg-gradient-to-r from-[#1E257F] to-[#84D43F] mx-auto rounded-full mb-4"></div>
            <p className="text-[#6C757D] max-w-2xl mx-auto text-sm sm:text-base">
              Kurikulum Merdeka dengan penguatan nilai-nilai pesantren, Al-Qur&apos;an, dan Kitab Salaf.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                icon: 'fas fa-quran',
                title: "Tartil Al-Qur'an",
                desc: "Target kelulusan khatam Al-Qur'an dengan bacaan yang fasih.",
              },
              {
                icon: 'fas fa-laptop-code',
                title: 'Informatika & AI',
                desc: 'Multimedia, Canva, Pemrograman Dasar, dan Pengenalan AI.',
              },
              {
                icon: 'fas fa-book-open',
                title: 'Kitab Kuning',
                desc: 'Mempelajari Nahwu Shorof (Jurumiyah), Taisirul Kholaq, & Mabadiul Fiqih.',
              },
              {
                icon: 'fas fa-film',
                title: 'Filmaking',
                desc: 'Proyek khusus kelas 9 untuk mengembangkan kreativitas digital.',
              },
            ].map((prog, idx) => (
              <div
                key={prog.title}
                style={{ transitionDelay: `${idx * 0.06}s` }}
                className="bg-[#F8F9FA] p-7 rounded-2xl border border-slate-200/80 text-center hover:bg-[#1E257F] hover:border-[#1E257F] hover:text-white hover:-translate-y-1.5 group transition-all duration-300 landing-card-shadow reveal"
              >
                <div className="w-16 h-16 bg-[#ECEEFF] text-[#1E257F] rounded-2xl flex items-center justify-center mx-auto mb-5 border border-indigo-100 group-hover:bg-[#84D43F] group-hover:text-[#14195C] group-hover:border-[#84D43F] transition-colors duration-300">
                  <i className={`${prog.icon} text-2xl`} aria-hidden="true"></i>
                </div>
                <h3 className="font-extrabold text-lg mb-2 text-[#1A1818] group-hover:text-white transition-colors">
                  {prog.title}
                </h3>
                <p className="text-sm text-[#6C757D] group-hover:text-white/85 leading-relaxed transition-colors">
                  {prog.desc}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-14 landing-ekskul-banner rounded-3xl p-8 sm:p-10 md:p-12 text-white relative overflow-hidden reveal">
            <div className="absolute inset-0 landing-dot-pattern opacity-35 pointer-events-none" aria-hidden="true"></div>
            <div className="absolute -top-20 -right-20 w-72 h-72 rounded-full bg-[#84D43F]/20 blur-2xl pointer-events-none" aria-hidden="true"></div>
            <div className="relative z-10 grid md:grid-cols-2 gap-8 lg:gap-12 items-center">
              <div>
                <span className="inline-block px-3 py-1 rounded-full bg-white/15 border border-white/20 text-[#a8ec6e] text-xs font-bold uppercase tracking-wider mb-3">
                  Pengembangan Bakat &amp; Karakter
                </span>
                <h3 className="text-2xl sm:text-3xl font-extrabold mb-3">Kegiatan Ekstrakurikuler</h3>
                <p className="mb-6 text-white/85 text-sm sm:text-base leading-relaxed">
                  Kami menyeimbangkan akademik dengan kegiatan positif untuk membangun karakter dan kepemimpinan siswa.
                </p>
                <ul className="space-y-2.5">
                  {[
                    { icon: 'fas fa-star', label: 'OSIS (Aktif sejak 2023)' },
                    { icon: 'fas fa-campground', label: 'Pramuka (Gema Pramuka Juara Umum)' },
                    { icon: 'fas fa-drum', label: 'Hadroh (Seni Musik Islam)' },
                    { icon: 'fas fa-running', label: 'Senam Bersama & Olahraga' },
                  ].map((ekskul) => (
                    <li
                      key={ekskul.label}
                      className="flex items-center gap-3 bg-white/10 border border-white/15 rounded-xl px-4 py-2.5 text-sm font-medium backdrop-blur-xs"
                    >
                      <i className={`${ekskul.icon} text-[#84D43F] w-5 text-center shrink-0`} aria-hidden="true"></i>
                      <span>{ekskul.label}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex justify-center md:justify-end">
                <div className="bg-white/12 backdrop-blur-md p-7 sm:p-8 rounded-2xl border border-white/20 text-center max-w-xs w-full shadow-xl">
                  <div className="w-12 h-12 rounded-2xl bg-[#84D43F] text-[#14195C] flex items-center justify-center mx-auto mb-4 shadow-md">
                    <i className="fas fa-trophy text-xl" aria-hidden="true"></i>
                  </div>
                  <h4 className="text-4xl sm:text-5xl font-extrabold text-[#84D43F] mb-2">6+ Piala</h4>
                  <p className="font-semibold text-white">Diraih pada Gema Pramuka 2023 &amp; 2024</p>
                  <p className="text-xs mt-2 text-white/75">(Juara 1, 2, dan 3)</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* STATISTIK SISWA */}
      <section
        className="py-20 relative parallax"
        style={{ backgroundImage: "url('https://images.unsplash.com/photo-1577896337627-8013880e9819?ixlib=rb-1.2.1&auto=format&fit=crop&w=1950&q=80')" }}
      >
        <div className="absolute inset-0 landing-stats-scrim"></div>
        <div className="max-w-7xl mx-auto px-5 sm:px-6 relative z-10 text-center text-white">
          <span className="inline-block px-3.5 py-1 rounded-full bg-white/15 border border-white/20 text-[#a8ec6e] text-xs font-extrabold uppercase tracking-widest mb-3">
            Capaian Lembaga
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold mb-12">Pertumbuhan Siswa Pesat</h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
            {[
              { value: '12', label: 'Siswa Awal (2019)', delay: '0s' },
              { value: '114', label: 'Total Siswa Saat Ini', delay: '0.08s' },
              { value: '39', label: 'Siswa Baru 2024', delay: '0.16s' },
              { value: '7', label: 'Guru Mengaji', delay: '0.24s' },
            ].map((stat) => (
              <div
                key={stat.label}
                style={{ transitionDelay: stat.delay }}
                className="reveal-scale bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-6 sm:p-7 shadow-lg"
              >
                <div className="text-4xl sm:text-5xl font-extrabold text-[#84D43F] mb-2 leading-none">
                  {stat.value}
                </div>
                <div className="text-xs sm:text-sm font-semibold text-white/90 uppercase tracking-wide">
                  {stat.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* PPDB */}
      <section id="ppdb" className="py-20 sm:py-24 bg-white">
        <div className="max-w-7xl mx-auto px-5 sm:px-6">
          <div className="grid md:grid-cols-2 gap-12 lg:gap-16 items-start">
            <div className="reveal">
              <span className="inline-block px-3.5 py-1 rounded-full bg-[#ECEEFF] text-[#1E257F] text-xs font-extrabold uppercase tracking-widest mb-3">
                Informasi Pendaftaran
              </span>
              <h2 className="text-3xl sm:text-4xl font-extrabold text-[#1E257F] mb-4">
                Penerimaan Peserta Didik Baru
              </h2>
              <p className="text-[#6C757D] mb-6 leading-relaxed">
                Bergabunglah bersama kami untuk mencetak generasi Qur&apos;ani yang berprestasi dan berteknologi.
              </p>

              <div className="bg-[#ECEEFF]/65 p-5 sm:p-6 rounded-2xl border border-indigo-200/70 border-l-4 border-l-[#84D43F] mb-7">
                <h4 className="font-extrabold text-[#1E257F] mb-1 text-sm sm:text-base">
                  Jadwal Pendaftaran ({tahunPPM})
                </h4>
                <p className="text-[#334155] font-semibold">
                  Januari &ndash; Juni {tahunPPM.split('/')[0] || '2027'}
                </p>
              </div>

              <h4 className="font-extrabold text-lg mb-4 text-[#1E257F]">Syarat Pendaftaran:</h4>
              <ul className="space-y-3 text-[#475569] mb-8">
                {['Ijazah SD/MI', 'Fotokopi KK & Akta Lahir', 'Pas Foto'].map((syarat) => (
                  <li key={syarat} className="flex items-center gap-3 text-sm sm:text-base font-medium">
                    <span className="w-6 h-6 rounded-full bg-[#F2FBEB] border border-[#84D43F]/50 text-emerald-700 flex items-center justify-center shrink-0">
                      <CheckCircle2 size={14} aria-hidden="true" />
                    </span>
                    <span>{syarat}</span>
                  </li>
                ))}
              </ul>

              <a
                href="https://wa.me/6285321732223"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 bg-[#1E257F] hover:bg-[#14195C] text-white px-8 py-3.5 rounded-full font-extrabold transition-all duration-200 hover:-translate-y-0.5 shadow-lg"
              >
                <i className="fab fa-whatsapp text-lg text-[#84D43F]" aria-hidden="true"></i>
                <span>Hubungi Panitia</span>
              </a>
            </div>

            <div className="bg-white rounded-3xl landing-card-elevated p-7 sm:p-9 border border-slate-200/80 reveal relative overflow-hidden">
              <div className="absolute top-0 right-0 bg-[#84D43F] text-[#14195C] px-5 py-1.5 rounded-bl-2xl font-extrabold text-xs tracking-wider uppercase shadow-sm">
                SPP GRATIS
              </div>
              <div className="pt-4 sm:pt-2 text-center mb-6">
                <h3 className="text-2xl font-extrabold text-[#1E257F] mb-1.5">Biaya PPM ({tahunPPM})</h3>
                <p className="text-[#6C757D] text-sm">Pembayaran Pengembangan Mutu (Dapat Dicicil)</p>
              </div>

              <div className="space-y-3">
                {[
                  { kelas: 'Kelas 7', nominal: biayaPPM.k7 },
                  { kelas: 'Kelas 8', nominal: biayaPPM.k8 },
                  { kelas: 'Kelas 9', nominal: biayaPPM.k9 },
                ].map((row) => (
                  <div
                    key={row.kelas}
                    className="flex justify-between items-center bg-[#F8F9FA] border border-slate-200/80 rounded-xl px-4 py-3.5"
                  >
                    <span className="font-bold text-[#334155]">{row.kelas}</span>
                    <span className="font-extrabold text-[#1E257F] text-lg sm:text-xl">
                      Rp {row.nominal.toLocaleString('id-ID')}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-6 bg-[#ECEEFF]/60 border border-indigo-100 p-4 rounded-2xl text-center text-xs sm:text-sm text-[#475569] space-y-1">
                <p className="font-bold text-[#1E257F]">Pembayaran via Transfer Bank / QRIS</p>
                <p>Tersedia layanan Login Siswa/Wali untuk cek pembayaran &amp; raport digital.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* GALERI */}
      <section className="py-20 sm:py-24 bg-[#F8F9FA]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6">
          <div className="text-center mb-12 reveal">
            <span className="inline-block px-3.5 py-1 rounded-full bg-[#ECEEFF] text-[#1E257F] text-xs font-extrabold uppercase tracking-widest mb-3">
              Dokumentasi Sekolah
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-[#1E257F] mb-3">Galeri Kegiatan</h2>
            <div className="w-20 h-1.5 bg-gradient-to-r from-[#1E257F] to-[#84D43F] mx-auto rounded-full"></div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5 auto-rows-[190px] sm:auto-rows-[210px] mb-10">
            {galeri.length > 0 ? (
              galeri.map((item, index) => (
                <div
                  key={item.id}
                  className={`${index === 0 ? 'col-span-2 row-span-2' : ''} rounded-2xl overflow-hidden border border-slate-200/80 bg-white landing-card-shadow group`}
                >
                  <img
                    src={item.url}
                    alt={`Galeri Kegiatan ${index + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </div>
              ))
            ) : (
              [1, 2, 3, 4, 5].map((_, idx) => (
                <div
                  key={idx}
                  className={`${idx === 0 ? 'col-span-2 row-span-2' : ''} rounded-2xl overflow-hidden border border-slate-200/80 landing-card-shadow skeleton`}
                ></div>
              ))
            )}
          </div>

          <div className="text-center">
            <Link
              to="/galeri"
              className="inline-flex items-center gap-2 border-2 border-[#1E257F] text-[#1E257F] hover:bg-[#1E257F] hover:text-white font-extrabold py-3 px-8 rounded-full transition-all duration-200 shadow-xs"
            >
              <span>Lihat Semua Galeri</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer id="kontak" className="landing-footer text-white pt-14 pb-8 border-t-4 border-[#84D43F]">
        <div className="max-w-7xl mx-auto px-5 sm:px-6">
          <div className="flex items-center gap-3.5 pb-8 mb-8 border-b border-white/15">
            <img
              src="/icons/smpithm-logo-192.png"
              alt="Logo SMP IT Hidayatul Mubtadi-ien"
              className="w-12 h-12 object-contain landing-logo-drop shrink-0"
            />
            <div>
              <h3 className="text-lg font-extrabold tracking-wide leading-tight">
                SMP IT Hidayatul Mubtadi-ien
              </h3>
              <p className="text-xs sm:text-sm text-white/75 mt-0.5">
                Mengaji &bull; Berprestasi &bull; Berakhlaq Terpuji
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-6 lg:gap-8 mb-10">
            <div className="bg-white/[0.06] border border-white/10 rounded-2xl p-6">
              <h3 className="text-base font-extrabold mb-3.5 text-[#84D43F] flex items-center gap-2">
                <MapPin size={18} aria-hidden="true" />
                <span>Lokasi Kampus</span>
              </h3>
              <p className="leading-relaxed text-white/85 text-sm">
                Dusun Sukaseneng RT 026 RW 010 <br />
                Desa Compreng, Kec. Compreng <br />
                Kabupaten Subang &ndash; 41258
              </p>
            </div>

            <div className="bg-white/[0.06] border border-white/10 rounded-2xl p-6">
              <h3 className="text-base font-extrabold mb-3.5 text-[#84D43F]">Hubungi Kami</h3>
              <ul className="space-y-3 text-white/85 text-sm">
                <li>
                  <a
                    href="https://wa.me/6285321732223"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 group hover:text-[#84D43F] transition-colors"
                  >
                    <span className="w-8 h-8 rounded-xl bg-white/10 group-hover:bg-[#84D43F] text-[#84D43F] group-hover:text-[#14195C] flex items-center justify-center shrink-0 transition-colors">
                      <i className="fab fa-whatsapp text-base" aria-hidden="true"></i>
                    </span>
                    <span className="font-medium">+62 853-2173-2223</span>
                  </a>
                </li>
                <li>
                  <a
                    href="mailto:smpit.mubtadihidayatul58@gmail.com"
                    className="flex items-center gap-3 group hover:text-[#84D43F] transition-colors"
                  >
                    <span className="w-8 h-8 rounded-xl bg-white/10 group-hover:bg-[#84D43F] text-[#84D43F] group-hover:text-[#14195C] flex items-center justify-center shrink-0 transition-colors">
                      <Mail size={15} aria-hidden="true" />
                    </span>
                    <span className="break-all font-medium">smpit.mubtadihidayatul58@gmail.com</span>
                  </a>
                </li>
              </ul>
            </div>

            <div className="bg-white/[0.06] border border-white/10 rounded-2xl p-6">
              <h3 className="text-base font-extrabold mb-3.5 text-[#84D43F]">Media Sosial</h3>
              <ul className="space-y-2.5 text-white/85 text-sm">
                <li>
                  <a
                    href="https://www.instagram.com/smp.it_hm/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 p-2 -mx-2 rounded-xl hover:bg-white/10 hover:text-white transition-colors group"
                  >
                    <span className="w-8 h-8 rounded-xl bg-white/10 group-hover:bg-[#84D43F] text-[#84D43F] group-hover:text-[#14195C] flex items-center justify-center shrink-0 transition-colors">
                      <i className="fab fa-instagram text-base" aria-hidden="true"></i>
                    </span>
                    <div className="min-w-0">
                      <span className="block font-bold text-xs text-white/70 leading-none">Instagram</span>
                      <span className="block font-semibold text-sm truncate">@smp.it_hm</span>
                    </div>
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.facebook.com/profile.php?id=100063489356545"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 p-2 -mx-2 rounded-xl hover:bg-white/10 hover:text-white transition-colors group"
                  >
                    <span className="w-8 h-8 rounded-xl bg-white/10 group-hover:bg-[#84D43F] text-[#84D43F] group-hover:text-[#14195C] flex items-center justify-center shrink-0 transition-colors">
                      <i className="fab fa-facebook-f text-sm" aria-hidden="true"></i>
                    </span>
                    <div className="min-w-0">
                      <span className="block font-bold text-xs text-white/70 leading-none">Facebook</span>
                      <span className="block font-semibold text-sm truncate">SMPIT Hidayatul Mubtadi-ien</span>
                    </div>
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.tiktok.com/@smp.it_hm"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 p-2 -mx-2 rounded-xl hover:bg-white/10 hover:text-white transition-colors group"
                  >
                    <span className="w-8 h-8 rounded-xl bg-white/10 group-hover:bg-[#84D43F] text-[#84D43F] group-hover:text-[#14195C] flex items-center justify-center shrink-0 transition-colors">
                      <i className="fab fa-tiktok text-sm" aria-hidden="true"></i>
                    </span>
                    <div className="min-w-0">
                      <span className="block font-bold text-xs text-white/70 leading-none">TikTok</span>
                      <span className="block font-semibold text-sm truncate">@smp.it_hm</span>
                    </div>
                  </a>
                </li>
              </ul>
            </div>
          </div>

          <div className="border-t border-white/15 pt-6 text-center text-xs sm:text-sm text-white/65 flex flex-col md:flex-row justify-between items-center gap-2">
            <p>&copy; 2026 SMP IT Hidayatul Mubtadi-ien. All rights reserved.</p>
            <p>Sistem Informasi Sekolah Terpadu (SIST)</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
