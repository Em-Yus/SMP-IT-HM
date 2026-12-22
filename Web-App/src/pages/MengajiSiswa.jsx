import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import { BookOpen, Users, MapPin, UserCheck, Search, RefreshCw } from 'lucide-react';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

function normalizeJk(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s.startsWith('l')) return 'L';
  if (s.startsWith('p')) return 'P';
  return '-';
}

export default function MengajiSiswa() {
  const stickyHeaderRef = useStickyPageHeader();

  const [namaKelasMengaji, setNamaKelasMengaji] = useState('');
  const [kelasMengaji, setKelasMengaji] = useState(null);
  const [temanSatuKelas, setTemanSatuKelas] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [userData, setUserData] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');

  const fetchKelasMengaji = async (silent = false) => {
    if (silent) setIsRefreshing(true);
    else setIsLoading(true);

    try {
      const session = localStorage.getItem('user_siswa');
      if (!session) throw new Error('Sesi tidak ditemukan. Silakan login kembali.');
      const parsed = JSON.parse(session);
      setUserData(parsed);

      const { data: siswaData, error: errSiswa } = await supabase
        .from('data_siswa')
        .select('kelas_mengaji')
        .eq('nipd', parsed.nipd)
        .maybeSingle();

      if (errSiswa) throw errSiswa;

      const assignedName = String(siswaData?.kelas_mengaji || '').trim();
      setNamaKelasMengaji(assignedName);

      if (!assignedName) {
        setKelasMengaji(null);
        setTemanSatuKelas([]);
        return;
      }

      const [detailRes, temanRes] = await Promise.all([
        supabase
          .from('data_kelas_mengaji')
          .select('*, data_ruang(nama_ruang)')
          .eq('nama_kelas', assignedName)
          .maybeSingle(),
        supabase
          .from('data_siswa')
          .select('id, nama, nipd, jenis_kelamin, kelas')
          .eq('kelas_mengaji', assignedName)
          .eq('status_keaktifan', 'Aktif')
          .order('nama', { ascending: true }),
      ]);

      if (detailRes.error) throw detailRes.error;
      if (temanRes.error) throw temanRes.error;

      setKelasMengaji(detailRes.data || null);
      setTemanSatuKelas(temanRes.data || []);
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Gagal memuat data kelas mengaji.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchKelasMengaji(false);
  }, []);

  const filteredTeman = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return temanSatuKelas;
    return temanSatuKelas.filter(
      (t) =>
        String(t.nama || '').toLowerCase().includes(q) ||
        String(t.kelas || '').toLowerCase().includes(q)
    );
  }, [temanSatuKelas, searchTerm]);

  return (
    <div className="min-h-full bg-bgSoft">
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Kelas Mengaji
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Informasi kelompok belajar mengaji dan teman satu kelompok.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchKelasMengaji(true)}
            disabled={isRefreshing || isLoading}
            aria-busy={isRefreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-bold transition disabled:opacity-60 shrink-0"
          >
            <RefreshCw
              className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-primary' : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'Memuat...' : 'Muat Ulang'}</span>
          </button>
        </div>
      </header>

      <div className="space-y-6 pb-8">
        {isLoading ? (
          <div
            className="grid grid-cols-1 lg:grid-cols-[1fr_1.618fr] gap-6 animate-pulse"
            role="status"
            aria-live="polite"
          >
            <span className="sr-only">Memuat data kelas mengaji...</span>
            <div className="space-y-4">
              <div className="h-52 rounded-2xl bg-gray-200" />
              <div className="h-24 rounded-2xl bg-gray-200" />
            </div>
            <div className="h-96 rounded-2xl bg-gray-200" />
          </div>
        ) : !namaKelasMengaji ? (
          <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center shadow-sm">
            <BookOpen className="w-12 h-12 mx-auto text-gray-300 mb-3" aria-hidden="true" />
            <h3 className="text-base font-bold text-gray-800">Belum Ada Kelas Mengaji</h3>
            <p className="text-xs sm:text-sm text-gray-500 max-w-md mx-auto mt-1.5">
              Kamu belum dimasukkan ke dalam kelompok kelas mengaji. Silakan hubungi guru atau admin
              sekolah untuk penempatan kelompok.
            </p>
          </div>
        ) : (
          <div
            className={`grid grid-cols-1 lg:grid-cols-[1fr_1.618fr] gap-6 items-start transition-opacity ${
              isRefreshing ? 'opacity-60 pointer-events-none' : ''
            }`}
          >
            {/* Kolom Info Kelas */}
            <div className="space-y-4">
              <section className="rounded-2xl bg-primary p-6 text-white shadow-sm relative overflow-hidden">
                <BookOpen
                  className="absolute -right-4 -bottom-4 opacity-10 pointer-events-none"
                  size={128}
                  aria-hidden="true"
                />
                <div className="relative z-10 space-y-5">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-200">
                      Kelompok Mengaji Kamu
                    </p>
                    <h3 className="text-2xl sm:text-3xl font-extrabold mt-1">{namaKelasMengaji}</h3>
                    {kelasMengaji?.tingkat ? (
                      <span className="inline-flex items-center mt-2.5 px-3 py-1 rounded-full bg-secondary text-primary text-xs font-extrabold">
                        Tingkat {kelasMengaji.tingkat}
                      </span>
                    ) : null}
                  </div>

                  <dl className="space-y-3 pt-4 border-t border-white/15">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                        <UserCheck className="w-4 h-4 text-white" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[11px] text-indigo-200">Guru Pengajar</dt>
                        <dd className="text-sm font-bold text-white truncate">
                          {kelasMengaji?.guru_pengajar || 'Belum ditentukan'}
                        </dd>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4 text-white" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[11px] text-indigo-200">Ruang / Tempat</dt>
                        <dd className="text-sm font-bold text-white truncate">
                          {kelasMengaji?.data_ruang?.nama_ruang || 'Belum ditentukan'}
                        </dd>
                      </div>
                    </div>
                  </dl>
                </div>
              </section>

              <div className="rounded-2xl bg-white border border-gray-200 p-5 shadow-sm">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                  Total Anggota Kelompok
                </p>
                <p className="mt-1.5 text-2xl font-extrabold text-primary tabular-nums">
                  {temanSatuKelas.length} Santri
                </p>
                <p className="mt-1 text-xs text-gray-600">Santri aktif dalam kelompok ini</p>
              </div>
            </div>

            {/* Kolom Daftar Teman */}
            <section className="rounded-2xl bg-white border border-gray-200 shadow-sm overflow-hidden">
              <div className="px-5 py-4 bg-bgSoft border-b border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-gray-900">Teman Satu Kelompok</h3>
                    <p className="text-xs text-gray-600 tabular-nums">
                      Menampilkan {filteredTeman.length} dari {temanSatuKelas.length} santri
                    </p>
                  </div>
                </div>

                <search className="relative w-full sm:w-60">
                  <Search
                    className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <label htmlFor="cari-teman-mengaji" className="sr-only">
                    Cari nama teman atau kelas reguler
                  </label>
                  <input
                    id="cari-teman-mengaji"
                    type="search"
                    placeholder="Cari nama teman..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full min-h-[38px] pl-9 pr-3 py-1.5 border border-gray-200 rounded-xl bg-white text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </search>
              </div>

              {filteredTeman.length === 0 ? (
                <div className="py-12 px-4 text-center text-sm text-gray-500">
                  Tidak ada teman yang sesuai pencarian.
                </div>
              ) : (
                <ul className="divide-y divide-gray-100 max-h-[540px] overflow-y-auto scrollbar-custom">
                  {filteredTeman.map((teman) => {
                    const isMe = String(teman.nipd) === String(userData?.nipd);
                    const jk = normalizeJk(teman.jenis_kelamin);
                    return (
                      <li
                        key={teman.id}
                        className={`px-5 py-3 flex items-center gap-3.5 transition-colors ${
                          isMe ? 'bg-primaryContainer/55' : 'hover:bg-gray-50'
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 ${
                            jk === 'L'
                              ? 'bg-primaryContainer text-primary'
                              : jk === 'P'
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {String(teman.nama || 'S').charAt(0).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-bold text-gray-900 truncate">{teman.nama}</p>
                            {isMe && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-secondary text-primary text-[10px] font-extrabold shrink-0">
                                Kamu
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-600 mt-0.5">
                            Kelas Reguler: {teman.kelas || '-'}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
