import { useState, useEffect, useRef, useId } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import {
  Menu,
  X,
  LogOut,
  Search,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';

export default function AppSidebarLayout({
  portalTitle = 'SIAKAD',
  portalBadge = '',
  schoolName = 'SMP IT HM',
  logoUrl,
  storageKey = 'siakad_sidebar_collapsed',
  groups = [],
  searchQuery = '',
  onSearchChange,
  searchPlaceholder = 'Cari menu...',
  onLogout,
  topBannerExpanded = null,
  topBannerCompact = null,
  navLabel = 'Menu navigasi utama',
}) {
  const location = useLocation();
  const searchInputId = useId();
  const sidebarId = useId();

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );
  const [isCollapsed, setIsCollapsed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === 'true';
    } catch {
      return false;
    }
  });
  const [collapsedGroups, setCollapsedGroups] = useState(() => {
    try {
      const saved = localStorage.getItem(`${storageKey}_groups`);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [tooltip, setTooltip] = useState(null);

  const searchInputRef = useRef(null);
  const mainWrapperRef = useRef(null);
  const mobileOpenBtnRef = useRef(null);
  const mobileCloseBtnRef = useRef(null);
  const wasMobileOpenRef = useRef(false);

  const isCompact = isCollapsed && isDesktop;

  // Sinkronkan breakpoint desktop/mobile agar drawer mobile selalu tampil penuh
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const handleChange = (e) => {
      setIsDesktop(e.matches);
      if (e.matches) {
        setIsMobileMenuOpen(false);
      }
    };
    setIsDesktop(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Simpan preferensi collapse/expand sidebar
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, String(isCollapsed));
    } catch {
      // Abaikan jika storage tidak tersedia
    }
    if (!isCollapsed) {
      setTooltip(null);
    }
  }, [isCollapsed, storageKey]);

  // Simpan preferensi lipat grup menu
  useEffect(() => {
    try {
      localStorage.setItem(`${storageKey}_groups`, JSON.stringify(collapsedGroups));
    } catch {
      // Abaikan jika storage tidak tersedia
    }
  }, [collapsedGroups, storageKey]);

  // Tutup drawer mobile saat berpindah halaman dan pastikan grup rute aktif terbuka
  useEffect(() => {
    setIsMobileMenuOpen(false);
    setTooltip(null);

    const activeGroup = groups.find((g) =>
      g.items.some((item) => item.to === location.pathname)
    );
    if (activeGroup) {
      const groupKey = activeGroup.id || activeGroup.group;
      setCollapsedGroups((prev) => {
        if (!prev[groupKey]) return prev;
        const next = { ...prev };
        delete next[groupKey];
        return next;
      });
    }
  }, [location.pathname, groups]);

  // Terapkan inert pada konten utama, tombol Escape, & pemulihan fokus saat drawer mobile aktif
  useEffect(() => {
    const mainEl = mainWrapperRef.current;
    if (mainEl) {
      mainEl.inert = isMobileMenuOpen && !isDesktop;
    }

    if (isMobileMenuOpen && !isDesktop) {
      wasMobileOpenRef.current = true;
      requestAnimationFrame(() => {
        mobileCloseBtnRef.current?.focus();
      });

      const handleKeyDown = (e) => {
        if (e.key === 'Escape') {
          setIsMobileMenuOpen(false);
        }
      };
      document.addEventListener('keydown', handleKeyDown);
      return () => {
        document.removeEventListener('keydown', handleKeyDown);
        if (mainEl) mainEl.inert = false;
      };
    }

    if (wasMobileOpenRef.current && !isMobileMenuOpen) {
      wasMobileOpenRef.current = false;
      mobileOpenBtnRef.current?.focus();
    }

    return undefined;
  }, [isMobileMenuOpen, isDesktop]);

  const isActive = (path) => location.pathname === path;

  const toggleSidebarCollapse = () => {
    setTooltip(null);
    setIsCollapsed((prev) => !prev);
  };

  const handleCompactSearchClick = () => {
    setTooltip(null);
    setIsCollapsed(false);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  };

  const toggleGroupCollapse = (groupKey) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupKey]: !prev[groupKey],
    }));
  };

  const showTooltip = (e, label) => {
    if (!isCompact) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setTooltip({
      label,
      top: rect.top + rect.height / 2,
      left: rect.right + 10,
    });
  };

  const hideTooltip = () => setTooltip(null);

  const totalVisibleItems = groups.reduce((acc, g) => acc + g.items.length, 0);
  const trimmedQuery = searchQuery.trim();

  return (
    <div className="flex h-screen overflow-hidden relative bg-bgSoft text-gray-800 font-sans print:h-auto print:overflow-visible">
      {/* Skip link aksesibilitas keyboard */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-primary focus:text-white focus:text-xs focus:font-bold focus:shadow-lg"
      >
        Lewati ke konten utama
      </a>

      {/* OVERLAY MOBILE DRAWER */}
      {isMobileMenuOpen && (
        <div
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
          className="fixed inset-0 bg-slate-900/55 backdrop-blur-[1px] z-40 transition-opacity duration-200 md:hidden print:hidden"
        />
      )}

      {/* SIDEBAR UTAMA (Desktop Collapse/Expand + Mobile Drawer) */}
      <aside
        id={sidebarId}
        role={!isDesktop && isMobileMenuOpen ? 'dialog' : undefined}
        aria-modal={!isDesktop && isMobileMenuOpen ? 'true' : undefined}
        aria-label={!isDesktop && isMobileMenuOpen ? navLabel : undefined}
        className={`fixed inset-y-0 right-0 z-50 w-[min(288px,85vw)] bg-white border-l md:border-l-0 md:border-r border-gray-200 shadow-xl md:shadow-none flex flex-col transform transition-all duration-200 ease-out motion-reduce:transition-none md:translate-x-0 md:static md:inset-auto shrink-0 print:hidden ${
          isMobileMenuOpen ? 'translate-x-0' : 'translate-x-full'
        } ${isCompact ? 'md:w-[76px]' : 'md:w-64'}`}
      >
        {/* HEADER BRAND & TOMBOL COLLAPSE/EXPAND */}
        <div
          className={`h-[72px] flex items-center border-b border-gray-200 shrink-0 bg-white ${
            isCompact ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <div className={`flex items-center min-w-0 ${isCompact ? 'justify-center' : 'gap-2.5'}`}>
            <img
              src={logoUrl}
              alt={`Logo ${schoolName}`}
              width={36}
              height={36}
              className="w-9 h-9 object-contain shrink-0"
            />
            {!isCompact && (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-primary text-sm leading-tight tracking-tight truncate">
                    {portalTitle}
                  </span>
                  {portalBadge && (
                    <span className="px-1.5 py-0.5 rounded-md bg-secondary text-primary text-[9px] font-extrabold uppercase tracking-wider shrink-0">
                      {portalBadge}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-gray-500 truncate max-w-[132px] mt-0.5">
                  {schoolName}
                </p>
              </div>
            )}
          </div>

          {/* Tombol Ciutkan (Desktop Expanded) */}
          {!isCompact && (
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              aria-label="Ciutkan sidebar"
              aria-expanded="true"
              aria-controls={sidebarId}
              title="Ciutkan sidebar"
              className="hidden md:inline-flex items-center justify-center w-8 h-8 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-surface hover:text-primary transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 shrink-0"
            >
              <PanelLeftClose size={17} aria-hidden="true" />
            </button>
          )}

          {/* Tombol Tutup (Mobile Drawer) */}
          <button
            ref={mobileCloseBtnRef}
            type="button"
            onClick={() => setIsMobileMenuOpen(false)}
            aria-label="Tutup menu navigasi"
            className="md:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg text-gray-600 hover:bg-gray-100 hover:text-primary transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 shrink-0"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {/* KONTROL PENCARIAN & EXPAND (Compact vs Expanded) */}
        <div className={`border-b border-gray-200 shrink-0 ${isCompact ? 'py-2.5 px-2' : 'px-3.5 py-3'}`}>
          {isCompact ? (
            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                onMouseEnter={(e) => showTooltip(e, 'Perluas Sidebar')}
                onMouseLeave={hideTooltip}
                onFocus={(e) => showTooltip(e, 'Perluas Sidebar')}
                onBlur={hideTooltip}
                aria-label="Perluas sidebar"
                aria-expanded="false"
                aria-controls={sidebarId}
                className="w-11 h-10 rounded-xl border border-gray-200 bg-surface text-primary hover:bg-primaryContainer flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <PanelLeftOpen size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={handleCompactSearchClick}
                onMouseEnter={(e) => showTooltip(e, 'Cari Menu')}
                onMouseLeave={hideTooltip}
                onFocus={(e) => showTooltip(e, 'Cari Menu')}
                onBlur={hideTooltip}
                aria-label="Buka pencarian menu"
                className="w-11 h-10 rounded-xl text-gray-600 hover:bg-surface hover:text-primary flex items-center justify-center transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Search size={18} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <div className="relative">
              <label htmlFor={searchInputId} className="sr-only">
                Cari menu navigasi
              </label>
              <Search
                size={15}
                aria-hidden="true"
                className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
              />
              <input
                ref={searchInputRef}
                id={searchInputId}
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={searchPlaceholder}
                autoComplete="off"
                className="w-full min-h-[38px] bg-gray-50 border border-gray-200 rounded-xl pl-9 pr-8 py-2 text-xs font-medium text-gray-800 placeholder-gray-500 outline-none focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/20 transition [&::-webkit-search-cancel-button]:appearance-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Hapus kata kunci pencarian"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-gray-500 hover:text-gray-800 rounded-lg hover:bg-gray-200/70 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
              <span className="sr-only" aria-live="polite">
                {trimmedQuery ? `Ditemukan ${totalVisibleItems} menu.` : ''}
              </span>
            </div>
          )}
        </div>

        {/* DAFTAR NAVIGASI */}
        <nav
          aria-label={navLabel}
          onScroll={hideTooltip}
          className={`flex-1 overflow-y-auto scrollbar-custom pb-6 ${
            isCompact ? 'py-3 px-2' : 'py-3 px-3'
          }`}
        >
          {/* Banner khusus atas (mis. Ujian CBT Aktif Siswa) */}
          {isCompact ? topBannerCompact : topBannerExpanded}

          {groups.length === 0 ? (
            !isCompact && (
              <div className="py-10 px-3 text-center">
                <div className="w-10 h-10 bg-gray-100 text-gray-400 rounded-xl flex items-center justify-center mx-auto mb-2.5">
                  <Search size={18} aria-hidden="true" />
                </div>
                <p className="text-xs font-bold text-gray-700">Menu tidak ditemukan</p>
                <p className="text-[11px] text-gray-500 mt-1">
                  Tidak ada menu yang cocok dengan &ldquo;{searchQuery}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="mt-3 inline-flex items-center px-3 py-1.5 rounded-lg bg-primaryContainer text-primary text-xs font-bold hover:bg-primary hover:text-white transition"
                >
                  Reset Pencarian
                </button>
              </div>
            )
          ) : (
            <div className={isCompact ? 'space-y-2' : 'space-y-3'}>
              {groups.map((menuGroup, idx) => {
                const groupKey = menuGroup.id || menuGroup.group;
                const listId = `${sidebarId}-group-${idx}`;
                const isGroupCollapsed =
                  !isCompact && !trimmedQuery && Boolean(collapsedGroups[groupKey]);

                return (
                  <div
                    key={groupKey}
                    className={
                      isCompact && idx > 0 ? 'pt-2 border-t border-gray-200/80' : ''
                    }
                  >
                    {!isCompact && (
                      <button
                        type="button"
                        onClick={() => toggleGroupCollapse(groupKey)}
                        aria-expanded={!isGroupCollapsed}
                        aria-controls={listId}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-gray-500 uppercase tracking-wider hover:bg-surface hover:text-primary transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                      >
                        <span className="truncate">{menuGroup.group}</span>
                        <ChevronDown
                          size={14}
                          aria-hidden="true"
                          className={`shrink-0 text-gray-400 transition-transform duration-150 ${
                            isGroupCollapsed ? '-rotate-90' : 'rotate-0'
                          }`}
                        />
                      </button>
                    )}

                    <ul
                      id={listId}
                      hidden={isGroupCollapsed}
                      className={isCompact ? 'space-y-1' : 'mt-1 space-y-0.5'}
                    >
                      {menuGroup.items.map((item) => {
                        const Icon = item.icon;
                        const active = isActive(item.to);

                        return (
                          <li key={item.to}>
                            <Link
                              to={item.to}
                              aria-current={active ? 'page' : undefined}
                              aria-label={isCompact ? item.label : undefined}
                              onClick={() => {
                                hideTooltip();
                                setIsMobileMenuOpen(false);
                              }}
                              onMouseEnter={(e) => showTooltip(e, item.label)}
                              onMouseLeave={hideTooltip}
                              onFocus={(e) => showTooltip(e, item.label)}
                              onBlur={hideTooltip}
                              className={`relative flex items-center rounded-xl transition group text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                                isCompact
                                  ? 'w-11 h-11 mx-auto justify-center'
                                  : 'gap-2.5 px-3 py-2.5'
                              } ${
                                active
                                  ? 'bg-primary text-white font-semibold shadow-sm'
                                  : 'text-gray-700 hover:bg-surface hover:text-primary font-medium'
                              }`}
                            >
                              {active && !isCompact && (
                                <span
                                  aria-hidden="true"
                                  className="absolute left-1 top-1/2 -translate-y-1/2 w-1 h-5 rounded-full bg-secondary"
                                />
                              )}
                              <Icon
                                size={18}
                                aria-hidden="true"
                                className={`shrink-0 transition ${
                                  active
                                    ? 'text-white'
                                    : 'text-gray-500 group-hover:text-primary'
                                }`}
                              />
                              {!isCompact && (
                                <span className="truncate leading-snug">{item.label}</span>
                              )}
                              {active && isCompact && (
                                <span
                                  aria-hidden="true"
                                  className="absolute right-1.5 top-1.5 w-2 h-2 rounded-full bg-secondary"
                                />
                              )}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </nav>

        {/* FOOTER KELUAR */}
        <div
          className={`border-t border-gray-200 shrink-0 bg-white flex items-center gap-2 ${
            isCompact ? 'p-2.5 justify-center' : 'p-3.5'
          }`}
        >
          <button
            type="button"
            onClick={onLogout}
            onMouseEnter={(e) => showTooltip(e, 'Keluar')}
            onMouseLeave={hideTooltip}
            onFocus={(e) => showTooltip(e, 'Keluar')}
            onBlur={hideTooltip}
            aria-label={isCompact ? 'Keluar dari akun' : undefined}
            className={`flex items-center justify-center rounded-xl text-red-700 hover:bg-red-50 border border-transparent hover:border-red-200 transition font-semibold text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${
              isCompact ? 'w-11 h-11' : 'flex-1 gap-2 py-2.5 px-3'
            }`}
          >
            <LogOut size={18} aria-hidden="true" />
            {!isCompact && <span>Keluar</span>}
          </button>

          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(false)}
            aria-label="Tutup menu"
            className="md:hidden inline-flex items-center justify-center w-10 h-10 text-gray-600 hover:bg-gray-100 rounded-xl transition bg-gray-50 border border-gray-200"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </aside>

      {/* FLOATING TOOLTIP (Mode Compact Desktop, anti terpotong scroll) */}
      {isCompact && tooltip && (
        <div
          role="tooltip"
          style={{ top: tooltip.top, left: tooltip.left }}
          className="fixed z-50 -translate-y-1/2 pointer-events-none bg-[#1A1818] text-white text-xs font-semibold px-2.5 py-1.5 rounded-lg shadow-lg whitespace-nowrap"
        >
          {tooltip.label}
        </div>
      )}

      {/* AREA KONTEN UTAMA */}
      <div
        ref={mainWrapperRef}
        className="flex-1 flex flex-col min-w-0 overflow-hidden print:overflow-visible"
      >
        {/* TOPBAR MOBILE WEB */}
        <header className="h-16 bg-white border-b border-gray-200 flex items-center justify-between px-4 md:hidden z-20 shrink-0 print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={logoUrl}
              alt={`Logo ${schoolName}`}
              width={32}
              height={32}
              className="w-8 h-8 object-contain shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-primary text-sm leading-tight truncate">
                  {portalTitle}
                </span>
                {portalBadge && (
                  <span className="px-1.5 py-0.5 rounded-md bg-secondary text-primary text-[9px] font-extrabold uppercase shrink-0">
                    {portalBadge}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-gray-500 truncate">{schoolName}</p>
            </div>
          </div>

          <button
            ref={mobileOpenBtnRef}
            type="button"
            onClick={() => setIsMobileMenuOpen(true)}
            aria-label="Buka menu navigasi"
            aria-expanded={isMobileMenuOpen}
            aria-controls={sidebarId}
            className="inline-flex items-center justify-center w-11 h-11 text-primary hover:bg-surface rounded-xl border border-gray-200 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 shrink-0"
          >
            <Menu size={22} aria-hidden="true" />
          </button>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 overflow-x-hidden overflow-y-auto bg-bgSoft p-4 md:p-8 print:p-0 print:overflow-visible print:bg-white focus:outline-none"
        >
          <Outlet />
        </main>
      </div>
    </div>
  );
}
