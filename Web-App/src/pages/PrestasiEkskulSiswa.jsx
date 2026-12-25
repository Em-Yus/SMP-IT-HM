import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { Trophy, Medal, Star, Activity, RefreshCw, Filter } from 'lucide-react';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function PrestasiEkskulSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const [userData, setUserData] = useState(null);
  
  const [prestasiList, setPrestasiList] = useState([]);
  const [ekskulList, setEkskulList] = useState([]);
  const [kokuList, setKokuList] = useState([]);
  
  const [isLoading, setIsLoading] = useState(true);

  // Filters
  const currentYear = new Date().getFullYear();
  const defaultTahun = new Date().getMonth() >= 6 ? `${currentYear}/${currentYear + 1}` : `${currentYear - 1}/${currentYear}`;
  
  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState('Ganjil');

  useEffect(() => {
    const session = localStorage.getItem('user_siswa');
    if (session) {
      setUserData(JSON.parse(session));
    }
  }, []);

  useEffect(() => {
    if (userData) {
      fetchData();
    }
  }, [userData, filterTahun, filterSemester]);

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const nipd = userData.nipd;
      const siswaId = userData.id;

      // 1. Fetch Prestasi
      let { data: prestasiData, error: errPrestasi } = await supabase
        .from('prestasi_siswa')
        .select('*')
        .eq('nipd', nipd)
        .order('created_at', { ascending: false });

      if (errPrestasi) {
        // Fallback tabel lain
        const { data: data2 } = await supabase
          .from('prestasi-siswa')
          .select('*')
          .eq('nipd', nipd)
          .order('created_at', { ascending: false });
        prestasiData = data2;
      }
      setPrestasiList(prestasiData || []);

      // 2. Fetch Ekskul
      const { data: ekskulData, error: ekskulError } = await supabase
        .from('anggota_ekskul')
        .select(`*, data_ekskul(*)`)
        .eq('siswa_id', siswaId);
        
      if (ekskulError) {
         console.error('Supabase Ekskul Error:', ekskulError);
      }
        
      let myEkskulData = ekskulData || [];
      // Filter by tahun_ajaran and semester using JS
      myEkskulData = myEkskulData.filter(e => 
         (e.tahun_ajaran === filterTahun && e.semester === filterSemester) ||
         (e.data_ekskul && e.data_ekskul.tahun_ajaran === filterTahun && e.data_ekskul.semester === filterSemester)
      );

      if (myEkskulData.length > 0) {
         const eksIds = myEkskulData.map(e => e.ekskul_id);
         const { data: allAnggota } = await supabase
            .from('anggota_ekskul')
            .select('ekskul_id, data_siswa(nama, kelas)')
            .in('ekskul_id', eksIds);
         
         myEkskulData = myEkskulData.map(e => ({
            ...e,
            anggota: allAnggota ? allAnggota.filter(a => a.ekskul_id === e.ekskul_id).map(a => ({
               nama_siswa: a.data_siswa?.nama,
               kelas: a.data_siswa?.kelas
            })).sort((a, b) => (a.kelas || '').localeCompare(b.kelas || '') || (a.nama_siswa || '').localeCompare(b.nama_siswa || '')) : []
         }));
      }
      setEkskulList(myEkskulData);

      // 3. Fetch Kokurikuler (P5)
      const { data: kokuData } = await supabase
        .from('anggota_kokurikuler')
        .select(`*, data_kokurikuler(*)`)
        .eq('siswa_id', siswaId);

      let myKokuData = kokuData || [];
      myKokuData = myKokuData.filter(k => 
         (k.tahun_ajaran === filterTahun && k.semester === filterSemester) ||
         (k.data_kokurikuler && k.data_kokurikuler.tahun_ajaran === filterTahun && k.data_kokurikuler.semester === filterSemester)
      );
      setKokuList(myKokuData);

    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data prestasi dan ekskul.' });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-[26px] pb-10">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Trophy size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Prestasi &amp; Kegiatan
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Daftar capaian prestasi dan keaktifan ekstrakurikuler &amp; Projek P5.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={fetchData}
            disabled={isLoading}
            className="bg-white border border-gray-200 text-gray-700 px-[16px] py-[10px] rounded-[10px] font-bold hover:bg-gray-50 transition flex items-center gap-[6px] text-xs disabled:opacity-50"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Muat Ulang
          </button>
        </div>
      </header>

      {/* Filter Bar */}
      <div className="bg-white p-[16px] rounded-[16px] shadow-sm border border-gray-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-[16px]">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-gray-600">
          <Filter size={14} className="text-primary" /> Filter Periode Kegiatan:
        </div>
        <div className="grid grid-cols-2 w-full sm:flex sm:w-auto items-center gap-[10px]">
          <select
            value={filterSemester}
            onChange={(e) => setFilterSemester(e.target.value)}
            className="w-full sm:w-auto px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:bg-white outline-none text-xs font-semibold text-gray-700 cursor-pointer"
          >
            <option value="Ganjil">Semester Ganjil</option>
            <option value="Genap">Semester Genap</option>
          </select>
          <select
            value={filterTahun}
            onChange={(e) => setFilterTahun(e.target.value)}
            className="w-full sm:w-auto px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-[10px] focus:ring-2 focus:ring-primary focus:bg-white outline-none text-xs font-semibold text-gray-700 cursor-pointer"
          >
            <option value={`${currentYear - 1}/${currentYear}`}>{currentYear - 1}/{currentYear}</option>
            <option value={`${currentYear}/${currentYear + 1}`}>{currentYear}/{currentYear + 1}</option>
            <option value={`${currentYear + 1}/${currentYear + 2}`}>{currentYear + 1}/{currentYear + 2}</option>
          </select>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-[26px]">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="bg-white rounded-[16px] border border-gray-200 p-[26px] space-y-4">
              <div className="h-5 w-44 bg-gray-200 rounded animate-pulse" />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-[16px]">
                <div className="h-24 bg-gray-200 rounded-xl animate-pulse" />
                <div className="h-24 bg-gray-200 rounded-xl animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-[26px]">
          {/* BAGIAN PRESTASI */}
          <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-hidden">
            <div className="p-[16px] border-b border-gray-200 bg-gray-50 flex items-center gap-[10px]">
              <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Medal size={20} />
              </div>
              <div>
                <h3 className="font-bold text-primary text-base">Catatan Prestasi</h3>
                <p className="text-xs text-gray-500">Seluruh prestasi akademik &amp; non-akademik yang pernah diraih (Semua Tahun).</p>
              </div>
            </div>

            <div className="p-[26px]">
              {prestasiList.length === 0 ? (
                <div className="text-center py-12 bg-gray-50 rounded-[16px] border border-dashed border-gray-200">
                  <Trophy className="mx-auto text-gray-300 mb-3" size={40} />
                  <h4 className="text-gray-600 font-bold text-sm">Belum Ada Data Prestasi</h4>
                  <p className="text-gray-500 text-xs mt-1">Ayo terus semangat belajar dan berkarya untuk meraih prestasi!</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-[16px]">
                  {prestasiList.map((item) => (
                    <div key={item.id} className="border border-gray-200 rounded-[16px] p-[16px] flex gap-[16px] hover:shadow-md transition bg-white group">
                      <div className="w-16 h-16 rounded-[10px] bg-primaryContainer flex items-center justify-center text-primary shrink-0 border border-indigo-200 overflow-hidden relative">
                        {item.foto_bukti ? (
                          <img src={item.foto_bukti} alt="Bukti" className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                        ) : (
                          <Trophy size={26} />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="font-bold text-gray-900 text-sm leading-snug group-hover:text-primary transition">{item.nama_prestasi}</h4>
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          <span className="px-[10px] py-[2px] rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 uppercase">{item.peringkat}</span>
                          <span className="px-[10px] py-[2px] rounded-full text-[10px] font-bold bg-primaryContainer text-primary uppercase">{item.tingkat}</span>
                          <span className="px-[10px] py-[2px] rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 uppercase">{item.jenis_prestasi}</span>
                        </div>
                        <div className="mt-2.5 text-xs text-gray-500 grid grid-cols-2 gap-y-1">
                          <div><span className="font-semibold text-gray-700">Tahun:</span> {item.tahun}</div>
                          <div><span className="font-semibold text-gray-700">Penyelenggara:</span> {item.penyelenggara || '-'}</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-[26px]">
            {/* BAGIAN EKSKUL */}
            <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-hidden">
              <div className="p-[16px] border-b border-gray-200 bg-gray-50 flex items-center gap-[10px]">
                <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Activity size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-primary text-base">Keaktifan Ekstrakurikuler</h3>
                  <p className="text-xs text-gray-500">Tahun Ajaran {filterTahun} Semester {filterSemester}</p>
                </div>
              </div>
              <div className="p-[26px]">
                 {ekskulList.length === 0 ? (
                   <div className="text-center py-8 text-gray-500 text-sm italic">
                     Kamu belum terdaftar di ekstrakurikuler manapun pada periode ini.
                   </div>
                 ) : (
                   <div className="space-y-3">
                     {ekskulList.map((eks, idx) => {
                       let rawTingkat = eks.tingkat || '';
                       let rawDesc = eks.deskripsi || eks.keterangan || '';
                       if (!rawTingkat && rawDesc) {
                         const match = rawDesc.match(/^\[Tingkat:\s*([^\]]+)\]\s*/i);
                         if (match) {
                           rawTingkat = match[1];
                           rawDesc = rawDesc.replace(match[0], '');
                         }
                       }
                       const tingkatList = Array.isArray(rawTingkat) 
                         ? rawTingkat 
                         : (typeof rawTingkat === 'string' && rawTingkat ? rawTingkat.split(',').map(t => t.trim()).filter(Boolean) : []);

                       return (
                       <div key={idx} className="p-4 bg-gray-50 rounded-xl border border-gray-100">
                         <div className="flex justify-between items-start flex-wrap gap-2">
                           <div className="font-bold text-gray-800 text-base">{eks.data_ekskul?.nama_ekskul}</div>
                           <div className="flex items-center gap-1.5 flex-wrap">
                             {tingkatList.map((lvl, lIdx) => (
                               <span key={lIdx} className="bg-emerald-100 text-emerald-800 text-xs px-2.5 py-0.5 rounded-full font-bold">
                                 Tingkat {lvl}
                               </span>
                             ))}
                             {eks.predikat && (
                               <span className="bg-blue-100 text-blue-800 text-xs px-2.5 py-0.5 rounded-full font-bold">
                                 Predikat: {eks.predikat}
                               </span>
                             )}
                           </div>
                         </div>
                         <div className="text-sm text-gray-600 mt-1"><span className="font-semibold">Pembina:</span> {eks.data_ekskul?.pembina_nama || eks.data_ekskul?.pembina || '-'}</div>
                         <div className="text-sm text-gray-600 mt-1"><span className="font-semibold">Jadwal:</span> {eks.data_ekskul?.hari_pelaksanaan || '-'} ({eks.data_ekskul?.jam_pelaksanaan || '-'})</div>
                         {rawDesc ? (
                           <div className="text-sm text-gray-600 mt-1"><span className="font-semibold">Capaian:</span> {rawDesc}</div>
                         ) : null}
                         
                         {eks.anggota && eks.anggota.length > 0 && (
                           <div className="mt-3 pt-3 border-t border-gray-200">
                              <div className="font-semibold text-sm text-gray-700 mb-2 flex justify-between items-center">
                                <span>Daftar Teman (Anggota)</span>
                                <span className="bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full text-xs font-bold">{eks.anggota.length} Siswa</span>
                              </div>
                              <ul className="space-y-1.5 max-h-40 overflow-y-auto custom-scrollbar pr-2">
                                {eks.anggota.map((a, i) => (
                                  <li key={i} className="text-xs text-gray-600 flex justify-between items-center">
                                    <span className="flex items-center gap-2">
                                      <div className="w-5 h-5 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-[10px]">{a.nama_siswa?.charAt(0) || '?'}</div>
                                      {a.nama_siswa}
                                    </span>
                                    <span className="text-gray-400 font-medium">{a.kelas}</span>
                                  </li>
                                ))}
                              </ul>
                           </div>
                         )}
                       </div>
                      );
                    })}
                   </div>
                 )}
              </div>
            </div>

            {/* BAGIAN KOKURIKULER (P5) */}
            <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-hidden">
              <div className="p-[16px] border-b border-gray-200 bg-gray-50 flex items-center gap-[10px]">
                <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <Star size={20} />
                </div>
                <div>
                  <h3 className="font-bold text-primary text-base">Kokurikuler (Projek P5)</h3>
                  <p className="text-xs text-gray-500">Tahun Ajaran {filterTahun} Semester {filterSemester}</p>
                </div>
              </div>
              <div className="p-[26px]">
                 {kokuList.length === 0 ? (
                   <div className="text-center py-8 text-gray-500 text-sm italic">
                     Belum ada data kegiatan Projek P5 pada periode ini.
                   </div>
                 ) : (
                   <div className="space-y-3">
                     {kokuList.map((koku, idx) => (
                       <div key={idx} className="p-4 bg-gray-50 rounded-xl border border-gray-100">
                         <div className="font-bold text-gray-800 text-base">{koku.data_kokurikuler?.nama_kegiatan}</div>
                         <div className="text-sm text-gray-600 mt-1"><span className="font-semibold">Fasilitator:</span> {koku.data_kokurikuler?.fasilitator || '-'}</div>
                       </div>
                     ))}
                   </div>
                 )}
              </div>
            </div>
          </div>

        </div>
      )}

    </div>
  );
}
