import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileBadge, FileText, FileCheck, Layers, BookOpen, CalendarDays, ClipboardList, ListChecks, DoorOpen, Settings } from 'lucide-react';
import { menusConfig as menus } from '../utils/menuConfig';
import AppSidebarLayout from '../components/AppSidebarLayout';
import { trackWebPlatformUsage } from '../utils/platformTracker';

export default function MainLayout() {
  const navigate = useNavigate();

  const [permissions, setPermissions] = useState([]);
  const [userRoles, setUserRoles] = useState([]);
  const [isWaliKelas, setIsWaliKelas] = useState(false);
  const [logoUrl, setLogoUrl] = useState(
    () => localStorage.getItem('school_logo_url') || 'https://www.e-ujian.com/smpithm/logo'
  );
  const [schoolName, setSchoolName] = useState(
    () => localStorage.getItem('school_name') || 'SMP IT HM'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [cbtStatus, setCbtStatus] = useState(() => {
    try {
      const saved = localStorage.getItem('cbt_status');
      if (saved) return JSON.parse(saved);
    } catch (_) {}
    return {
      hasKetuaPanitia: false,
      isKetuaSignedSop: false,
      isKetuaUser: false,
      isPanitiaMember: false,
      isManagerUser: false,
      loaded: false,
    };
  });

  useEffect(() => {
    const userSession = localStorage.getItem('user_guru');
    if (!userSession) {
      navigate('/login-guru');
      return;
    }

    const perms = localStorage.getItem('user_permissions');
    if (perms) {
      try {
        setPermissions(JSON.parse(perms));
      } catch (_) {}
    }
    const storedRoles = localStorage.getItem('user_roles');
    if (storedRoles) {
      try {
        setUserRoles(JSON.parse(storedRoles));
      } catch (_) {}
    }

    const syncPermissions = async () => {
      try {
        const userObj = JSON.parse(userSession);
        const { supabase } = await import('../services/supabaseClient');

        // Cek status keaktifan pegawai & penugasan wali kelas
        if (userObj && userObj.id) {
          const [{ data: guruCheck }, { data: waliCheck }] = await Promise.all([
            supabase
              .from('data_guru')
              .select('tanggal_keluar')
              .eq('id', userObj.id)
              .maybeSingle(),
            supabase
              .from('data_kelas')
              .select('id')
              .eq('wali_kelas_id', userObj.id)
              .limit(1),
          ]);
          if (guruCheck && guruCheck.tanggal_keluar) {
            localStorage.clear();
            navigate('/login-guru');
            return;
          }
          setIsWaliKelas(Boolean(waliCheck && waliCheck.length > 0));
        }

        let currentUserRoles = [];
        const { data: jabatanGuru } = await supabase
          .from('jabatan_guru')
          .select('*')
          .eq('guru_id', userObj.id)
          .maybeSingle();

        if (jabatanGuru) {
          let userPermissions = [];
          if (Array.isArray(jabatanGuru.hak_akses)) {
            userPermissions = [...jabatanGuru.hak_akses];
          }

          const roles = [
            jabatanGuru.jabatan_utama,
            jabatanGuru.jabatan_lain_1,
            jabatanGuru.jabatan_lain_2,
            jabatanGuru.jabatan_lain_3,
          ].filter(Boolean);
          currentUserRoles = roles;
          setUserRoles(roles);
          localStorage.setItem('user_roles', JSON.stringify(roles));

          if (roles.length > 0) {
            const { data: listJabatan } = await supabase
              .from('data_jabatan')
              .select('hak_akses')
              .in('nama_jabatan', roles);
            if (listJabatan) {
              listJabatan.forEach((item) => {
                if (Array.isArray(item.hak_akses)) {
                  userPermissions = [...userPermissions, ...item.hak_akses];
                }
              });
            }
          }
          const finalPerms = [...new Set(userPermissions)];
          setPermissions(finalPerms);
          localStorage.setItem('user_permissions', JSON.stringify(finalPerms));
        }

        // Catat sesi platform perangkat guru secara senyap (throttled 10 menit)
        if (userObj?.id) {
          trackWebPlatformUsage({
            userRole: 'guru',
            userId: userObj.id,
            userName: userObj.nama || '',
            userInfo: currentUserRoles[0] || userObj.role || '',
          });
        }

        // Sinkronisasi logo & nama sekolah
        const { data: lembaga } = await supabase
          .from('data_lembaga')
          .select('logo_url, nama_lembaga')
          .limit(1)
          .maybeSingle();
        if (lembaga?.logo_url) {
          setLogoUrl(lembaga.logo_url);
          localStorage.setItem('school_logo_url', lembaga.logo_url);
        }
        if (lembaga?.nama_lembaga) {
          setSchoolName(lembaga.nama_lembaga);
          localStorage.setItem('school_name', lembaga.nama_lembaga);
        }

        // Sinkronisasi aturan kemunculan menu Ujian CBT
        try {
          let hasKetuaPanitia = false;
          let ketuaGuruId = null;

          const { data: listGuruJabatan } = await supabase
            .from('jabatan_guru')
            .select(
              'guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3'
            );

          const foundKetua = listGuruJabatan?.find((jg) => {
            const jRoles = [
              jg.jabatan_utama,
              jg.jabatan_lain_1,
              jg.jabatan_lain_2,
              jg.jabatan_lain_3,
            ];
            return jRoles.some((r) => (r || '').toLowerCase().includes('ketua panitia'));
          });

          if (foundKetua) {
            hasKetuaPanitia = true;
            ketuaGuruId = foundKetua.guru_id;
          }

          // Fallback: cek juga arsip SK Pengangkatan Panitia yang masih aktif
          let activeSkPanitia = null;
          try {
            const { data: skAktif } = await supabase
              .from('cbt_sk_panitia')
              .select('id, status, ketua_guru_id, ketua_nama, sekretaris_guru_id, bendahara_guru_id')
              .neq('status', 'diberhentikan')
              .order('updated_at', { ascending: false })
              .limit(1)
              .maybeSingle();
            if (skAktif && (skAktif.ketua_guru_id || skAktif.ketua_nama)) {
              activeSkPanitia = skAktif;
              hasKetuaPanitia = true;
              if (!ketuaGuruId && skAktif.ketua_guru_id) {
                ketuaGuruId = skAktif.ketua_guru_id;
              }
            }
          } catch (_) {}

          let isKetuaSignedSop = false;
          if (hasKetuaPanitia) {
            const { data: sop } = await supabase
              .from('cbt_sop_persetujuan')
              .select('id, tanda_tangan_ketua, is_approved, is_tata_tertib_approved')
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle();

            isKetuaSignedSop = Boolean(
              sop && (sop.tanda_tangan_ketua || sop.is_approved || sop.is_tata_tertib_approved)
            );
          }

          const isManagerUser =
            userObj?.role === 'admin' ||
            currentUserRoles.some((r) => {
              const lower = (r || '').toLowerCase();
              return (
                lower.includes('kepala sekolah') ||
                lower.includes('kepsek') ||
                lower.includes('operator') ||
                lower.includes('admin') ||
                lower.includes('waka') ||
                lower.includes('kurikulum')
              );
            });

          const isKetuaUser =
            Number(ketuaGuruId) === Number(userObj?.id) ||
            userObj?.role === 'admin' ||
            currentUserRoles.some((r) => (r || '').toLowerCase().includes('ketua panitia'));

          const isPanitiaMember =
            isKetuaUser ||
            isManagerUser ||
            Boolean(
              activeSkPanitia &&
                (Number(activeSkPanitia.ketua_guru_id) === Number(userObj?.id) ||
                  Number(activeSkPanitia.sekretaris_guru_id) === Number(userObj?.id) ||
                  Number(activeSkPanitia.bendahara_guru_id) === Number(userObj?.id))
            ) ||
            currentUserRoles.some((r) => {
              const lower = (r || '').toLowerCase();
              return (
                lower.includes('sekretaris') ||
                lower.includes('bendahara panitia')
              );
            });

          const newCbtStatus = {
            hasKetuaPanitia,
            isKetuaSignedSop,
            isKetuaUser,
            isPanitiaMember,
            isManagerUser,
            loaded: true,
          };

          setCbtStatus(newCbtStatus);
          localStorage.setItem('cbt_status', JSON.stringify(newCbtStatus));
        } catch (cbtErr) {
          console.error('Failed to sync CBT menu status:', cbtErr);
        }
      } catch (e) {
        console.error('Failed to sync permissions:', e);
      }
    };

    syncPermissions();
    const handleCbtSkUpdated = () => {
      syncPermissions();
    };
    window.addEventListener('cbt-sk-updated', handleCbtSkUpdated);
    return () => {
      window.removeEventListener('cbt-sk-updated', handleCbtSkUpdated);
    };
  }, [navigate]);

  const handleLogout = () => {
    localStorage.removeItem('user_guru');
    navigate('/login-guru');
  };

  const hasAccess = (path) => {
    // Menu Utama (Dashboard & Profil Saya) selalu terbuka bagi pegawai aktif
    if (path === '/dashboard-guru' || path === '/profil-guru') {
      return true;
    }

    // Menu CBT mengikuti status penunjukan Ketua Panitia & pengesahan SOP
    if (path === '/cbt/sk-panitia' || path === '/cbt/program-kerja') {
      return true;
    }
    if (path === '/cbt/ruang-peserta' || path === '/cbt/pengaturan-ujian') {
      return cbtStatus.isManagerUser || cbtStatus.isPanitiaMember;
    }
    if (
      path === '/cbt/sop-ujian' ||
      path === '/cbt/paket-soal' ||
      path === '/cbt/bank-soal' ||
      path === '/cbt/kisi-kisi' ||
      path === '/cbt/jadwal'
    ) {
      return (
        cbtStatus.isManagerUser ||
        (cbtStatus.hasKetuaPanitia && (cbtStatus.isPanitiaMember || cbtStatus.isKetuaSignedSop))
      );
    }
    if (path === '/cbt/remedial') {
      return true;
    }
    if (path.startsWith('/cbt/')) {
      return cbtStatus.hasKetuaPanitia;
    }

    // Statistik Platform khusus pimpinan/pengelola utama
    if (path === '/statistik-platform') {
      const userSession = localStorage.getItem('user_guru');
      const userObj = userSession ? JSON.parse(userSession) : null;
      if (userObj?.role === 'admin' || permissions.includes('*')) return true;
      return userRoles.some((r) => {
        const lower = (r || '').toLowerCase();
        return (
          lower.includes('kepala sekolah') ||
          lower.includes('kepsek') ||
          lower.includes('operator') ||
          lower.includes('admin') ||
          lower.includes('waka') ||
          lower.includes('kurikulum')
        );
      });
    }

    // Cetak QR & Master Jam Kerja Guru khusus pimpinan/pengelola utama
    if (path === '/cetak-qr-presensi-guru' || path === '/master-jam-guru') {
      const userSession = localStorage.getItem('user_guru');
      const userObj = userSession ? JSON.parse(userSession) : null;
      if (userObj?.role === 'admin') return true;
      return userRoles.some((r) => {
        const lower = (r || '').toLowerCase();
        return (
          lower.includes('kepala sekolah') ||
          lower.includes('kepsek') ||
          lower.includes('bendahara') ||
          lower.includes('waka') ||
          lower.includes('kurikulum') ||
          lower.includes('operator') ||
          lower.includes('admin')
        );
      });
    }

    // Rekap Honor Guru dapat diakses seluruh guru
    if (path === '/rekap-honor-guru') {
      return true;
    }

    // Akses Keuangan: Bendahara, Kepala Sekolah, Operator, Admin
    if (
      path === '/pengeluaran' ||
      path === '/rekap-keuangan' ||
      path === '/cetak-surat-tagihan' ||
      path === '/surat-tagihan'
    ) {
      const userSession = localStorage.getItem('user_guru');
      const userObj = userSession ? JSON.parse(userSession) : null;
      if (userObj?.role === 'admin') return true;
      const isFinanceRole = userRoles.some((r) => {
        const lower = (r || '').toLowerCase();
        return (
          lower.includes('bendahara') ||
          lower.includes('kepala sekolah') ||
          lower.includes('kepsek') ||
          lower.includes('operator') ||
          lower.includes('admin')
        );
      });
      if (isFinanceRole) return true;
    }

    // Leger Nilai: Wali Kelas + Operator, Admin, Kepsek, Waka Kurikulum
    if (path === '/leger-nilai') {
      const userSession = localStorage.getItem('user_guru');
      const userObj = userSession ? JSON.parse(userSession) : null;
      if (
        userObj?.role === 'admin' ||
        permissions.includes('*') ||
        permissions.includes('/leger-nilai') ||
        permissions.includes('/rapor-guru') ||
        isWaliKelas
      ) {
        return true;
      }
      const hasLegerRole = userRoles.some((r) => {
        const lower = (r || '').toLowerCase();
        return (
          lower.includes('operator') ||
          lower.includes('admin') ||
          lower.includes('kepala sekolah') ||
          lower.includes('kepsek') ||
          lower.includes('waka') ||
          lower.includes('kurikulum') ||
          lower.includes('wali kelas')
        );
      });
      if (hasLegerRole) return true;
    }

    // Kartu Sampul Rapor mengikuti akses Cetak Rapor / Cetak Kartu Siswa
    if (path === '/kartu-sampul-rapor') {
      if (
        permissions.includes('*') ||
        permissions.includes('/kartu-sampul-rapor') ||
        permissions.includes('/rapor-guru') ||
        permissions.includes('/kartu-siswa')
      ) {
        return true;
      }
    }

    if (permissions.includes('*')) return true;
    return permissions.includes(path);
  };

  const filteredMenus = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const processedMenus = menus.map((group) => {
      if (group.group === 'Ujian CBT & Asesmen') {
        const items = [
          { to: '/cbt/sk-panitia', icon: FileBadge, label: 'SK Panitia Ujian' },
          { to: '/cbt/program-kerja', icon: FileText, label: 'Program Kerja' },
        ];
        if (
          cbtStatus.isManagerUser ||
          (cbtStatus.hasKetuaPanitia && (cbtStatus.isPanitiaMember || cbtStatus.isKetuaSignedSop))
        ) {
          items.push({ to: '/cbt/sop-ujian', icon: FileCheck, label: 'SOP' });
          items.push({ to: '/cbt/paket-soal', icon: Layers, label: 'Paket Soal' });
          items.push({ to: '/cbt/bank-soal', icon: BookOpen, label: 'Butir Soal' });
          items.push({ to: '/cbt/kisi-kisi', icon: ListChecks, label: 'Kisi-Kisi Soal' });
          if (cbtStatus.isManagerUser || cbtStatus.isPanitiaMember) {
            items.push({ to: '/cbt/ruang-peserta', icon: DoorOpen, label: 'Pengaturan Ruang' });
            items.push({ to: '/cbt/pengaturan-ujian', icon: Settings, label: 'Pengaturan Ujian' });
          }
          items.push({ to: '/cbt/jadwal', icon: CalendarDays, label: 'Jadwal Ujian' });
        }
        items.push({ to: '/cbt/remedial', icon: ClipboardList, label: 'Daftar Remedial' });
        return { ...group, items };
      }
      return group;
    });

    return processedMenus
      .map((group) => {
        const filteredItems = group.items.filter((item) => {
          if (!hasAccess(item.to)) return false;
          if (!q) return true;
          return (
            item.label.toLowerCase().includes(q) ||
            group.group.toLowerCase().includes(q)
          );
        });

        return { ...group, items: filteredItems };
      })
      .filter((group) => group.items.length > 0);
  }, [searchQuery, permissions, userRoles, cbtStatus, isWaliKelas]);

  return (
    <AppSidebarLayout
      portalTitle="SIAKAD"
      schoolName={schoolName}
      logoUrl={logoUrl}
      storageKey="siakad_sidebar_guru_collapsed"
      groups={filteredMenus}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder="Cari menu pegawai..."
      onLogout={handleLogout}
      navLabel="Menu navigasi pegawai"
    />
  );
}
