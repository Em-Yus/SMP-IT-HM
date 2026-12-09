import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../services/supabaseClient';
import { Megaphone, Search, Calendar, RefreshCw, X, Bell } from 'lucide-react';
import { isPengumumanVisibleForSiswa, formatTargetBadge } from '../utils/pengumumanHelper';

export default function PengumumanSiswa() {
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
    <div className="space-y-5 max-w-5xl mx-auto">
      {/* Header Halaman */}
      <div className="bg-[#1E257F] text-white rounded-2xl p-5 sm:p-6 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
            <Megaphone size={24} className="text-[#84D43F]" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-black tracking-tight">Pengumuman Sekolah</h1>
            <p className="text-xs text-indigo-200 mt-0.5">
              Informasi dan warta terbaru dari SMP IT Hidayatul Mubtadi-ien
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={fetchPengumuman}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-white/15 hover:bg-white/25 text-white text-xs font-bold rounded-xl transition cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Muat Ulang</span>
        </button>
      </div>

      {/* Pencarian */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-3.5">
        <div className="relative flex items-center">
          <Search size={16} className="absolute left-3.5 text-gray-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari judul atau isi pengumuman..."
            className="w-full pl-10 pr-9 py-2 text-xs sm:text-sm bg-[#F8F9FA] focus:bg-white border border-gray-200 rounded-xl outline-none focus:ring-2 focus:ring-[#1E257F] transition"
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
        <div className="bg-white rounded-2xl border border-gray-200 p-14 text-center text-gray-500 flex flex-col items-center gap-3">
          <RefreshCw size={28} className="animate-spin text-[#1E257F]" />
          <p className="text-xs font-semibold">Memuat pengumuman sekolah...</p>
        </div>
      ) : filteredList.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-14 text-center flex flex-col items-center gap-2">
          <div className="w-14 h-14 rounded-2xl bg-gray-100 flex items-center justify-center text-gray-400 mb-1">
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
        <div className="space-y-4">
          {filteredList.map((item) => {
            const badge = formatTargetBadge(item.target, { forStudent: true });
            return (
              <div
                key={item.id}
                className="bg-white rounded-2xl border border-gray-200 shadow-sm hover:shadow-md transition p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border"
                        style={{
                          backgroundColor: badge.bg,
                          color: badge.text,
                          borderColor: badge.border,
                        }}
                      >
                        {badge.label}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-500">
                        <Calendar size={12} />
                        {formatDate(item.created_at)}
                      </span>
                    </div>
                    <h2 className="text-base font-extrabold text-gray-900 leading-snug">
                      {item.judul}
                    </h2>
                  </div>
                </div>

                <div className="border-t border-gray-100 pt-3">
                  <p className="text-sm text-gray-700 leading-relaxed whitespace-pre-line">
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
