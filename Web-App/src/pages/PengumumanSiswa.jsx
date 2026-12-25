import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import { Megaphone, Search, Calendar, RefreshCw, X, Bell } from 'lucide-react';
import { isPengumumanVisibleForSiswa, formatTargetBadge } from '../utils/pengumumanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function PengumumanSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const [loading, setLoading] = useState(true);
  const [pengumumanList, setPengumumanList] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    fetchPengumuman();
    localStorage.setItem('pengumuman_last_read', new Date().toISOString());
  }, []);

  const fetchPengumuman = async () => {
    setLoading(true);
    try {
      const localUserStr = localStorage.getItem('user_siswa');
      let currentSiswa = null;
      if (localUserStr) {
        try {
          currentSiswa = JSON.parse(localUserStr);
        } catch {
          currentSiswa = null;
        }
      }

      const { data, error } = await supabase
        .from('cms_pengumuman')
        .select('*')
        .eq('status', 'Aktif')
        .order('created_at', { ascending: false });

      if (!error && data) {
        const filtered = data.filter((item) => isPengumumanVisibleForSiswa(item.target, currentSiswa));
        setPengumumanList(filtered);
      }
    } catch (err) {
      console.error('Error fetch pengumuman siswa:', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredList = useMemo(() => {
    if (!searchQuery.trim()) return pengumumanList;
    const q = searchQuery.toLowerCase();
    return pengumumanList.filter(
      (item) =>
        (item.judul || '').toLowerCase().includes(q) ||
        (item.isi || '').toLowerCase().includes(q)
    );
  }, [pengumumanList, searchQuery]);

  const formatDate = (dateStr) => {
    if (!dateStr) return '-';
    return new Date(dateStr).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  };

  return (
    <div className="space-y-[26px]">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Megaphone size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Pengumuman Sekolah
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Informasi dan warta terbaru dari SMP IT Hidayatul Mubtadi-ien.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={fetchPengumuman}
            disabled={loading}
            className="inline-flex items-center justify-center gap-[6px] px-[16px] py-[10px] bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 text-xs font-bold rounded-[10px] transition disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </header>

      {/* Pencarian */}
      <div className="bg-white rounded-[16px] border border-gray-200 shadow-sm p-[16px]">
        <div className="relative flex items-center">
          <Search size={16} className="absolute left-3.5 text-gray-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul atau isi pengumuman..."
            className="w-full pl-10 pr-9 py-2.5 text-[13px] bg-gray-50 focus:bg-white border border-gray-200 rounded-[10px] outline-none focus:ring-2 focus:ring-primary transition"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 text-gray-400 hover:text-gray-600 cursor-pointer"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Daftar Pengumuman */}
      {loading ? (
        <div className="space-y-[16px]">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="bg-white rounded-[16px] border border-gray-200 p-[26px] space-y-3">
              <div className="h-5 w-32 bg-gray-200 rounded-full animate-pulse" />
              <div className="h-5 w-2/3 bg-gray-200 rounded animate-pulse" />
              <div className="h-16 w-full bg-gray-200 rounded-xl animate-pulse" />
            </div>
          ))}
        </div>
      ) : filteredList.length === 0 ? (
        <div className="bg-white rounded-[16px] border border-gray-200 p-14 text-center flex flex-col items-center gap-2">
          <div className="w-14 h-14 rounded-[16px] bg-gray-100 flex items-center justify-center text-gray-400 mb-1">
            <Bell size={28} />
          </div>
          <h3 className="text-sm font-bold text-gray-700">Belum Ada Pengumuman</h3>
          <p className="text-xs text-gray-500 max-w-sm">
            {searchQuery
              ? `Tidak ditemukan pengumuman yang cocok dengan kata kunci "${searchQuery}".`
              : 'Tidak ada informasi atau pengumuman terbaru dari sekolah saat ini.'}
          </p>
        </div>
      ) : (
        <div className="space-y-[16px]">
          {filteredList.map((item) => {
            const badge = formatTargetBadge(item.target, { forStudent: true });
            return (
              <div
                key={item.id}
                className="bg-white rounded-[16px] border border-gray-200 shadow-sm hover:shadow-md transition p-[26px] space-y-[16px]"
              >
                <div className="space-y-[6px]">
                  <div className="flex flex-wrap items-center gap-[10px]">
                    <span
                      className="inline-flex items-center px-[10px] py-[4px] rounded-full text-[11px] font-bold border"
                      style={{
                        backgroundColor: badge.bg,
                        color: badge.text,
                        borderColor: badge.border,
                      }}
                    >
                      {badge.label}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500">
                      <Calendar size={12} />
                      {formatDate(item.created_at)}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-primary leading-snug">
                    {item.judul}
                  </h3>
                </div>

                <div className="border-t border-gray-100 pt-[16px]">
                  <p className="text-[13px] sm:text-sm text-gray-700 leading-[24px] max-w-[68ch] whitespace-pre-line">
                    {item.isi}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
