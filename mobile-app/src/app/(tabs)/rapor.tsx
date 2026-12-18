import React, { useState, useEffect } from 'react';
import {   View, Text, StyleSheet, ScrollView, ActivityIndicator, TouchableOpacity , DeviceEventEmitter , ToastAndroid, Platform, RefreshControl } from 'react-native';
import { supabase } from '../../../services/supabaseClient';
import { FileText, ChevronLeft, Award } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Animatable from 'react-native-animatable';
import { router } from 'expo-router';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { filterMapelForRapor, resolveMapelKkm, isScoreBelowKkm } from '../../utils/nilaiHelper';

export default function RaporScreen() {
  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh();
  const [loading, setLoading] = useState(true);
  const [raporData, setRaporData] = useState<any[]>([]);
  const [rataRata, setRataRata] = useState(0);

  useEffect(() => {
    fetchRapor();
  
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      console.log('Global refresh triggered in ' + 'src\app\(tabs)\rapor.tsx');
      if (Platform.OS === 'android') { ToastAndroid.show('Memperbarui data...', ToastAndroid.SHORT); }
    fetchRapor();
  
    });

    return () => listener.remove();
  }, []);

  const fetchRapor = async () => {
    try {
      const AsyncStorage = require('@react-native-async-storage/async-storage').default;
      const localUserStr = await AsyncStorage.getItem('user_siswa');
      const { data: { session } } = await supabase.auth.getSession();
      
      let user = null;
      if (localUserStr) {
        user = JSON.parse(localUserStr);
      } else if (session?.user?.email) {
        const { data } = await supabase.from('data_siswa').select('*').eq('email', session.user.email).maybeSingle();
        user = data;
      }

      if (!user) {
        setLoading(false);
        return;
      }

      const nipd = user.nipd || user.nisn || user.nis;

      if (nipd) {
        const { data: nilaiRes } = await supabase
          .from('nilai_siswa')
          .select('*')
          .eq('nipd', nipd);
          
        const { data: mapelRes } = await supabase
          .from('data_mapel')
          .select('id, nama_mapel, urutan, kkm_mapel(kkm_akademik)')
          .not('urutan', 'is', null);
          
        if (nilaiRes) {
          const validMapels = filterMapelForRapor(mapelRes || []);
          const mapelDict: Record<string, { nama: string; urutan: number; kkm: number }> = {};
          validMapels.forEach((m: any) => {
            mapelDict[String(m.id)] = {
              nama: m.nama_mapel,
              urutan: Number(m.urutan),
              kkm: resolveMapelKkm(m),
            };
          });

          // Kelompokkan nilai hanya untuk mapel yang memiliki urutan valid di data_mapel
          const mapelGroups: Record<string, any> = {};
          let totalScore = 0;
          let countScore = 0;

          nilaiRes.forEach((n: any) => {
            const idMapel = String(n.id_mapel);
            const mapelInfo = mapelDict[idMapel];
            if (!mapelInfo) return;

            if (!mapelGroups[idMapel]) {
              mapelGroups[idMapel] = {
                id_mapel: idMapel,
                nama_mapel: mapelInfo.nama,
                urutan: mapelInfo.urutan,
                kkm: mapelInfo.kkm,
                total: 0,
                count: 0
              };
            }
            const val = Number(n.nilai_siswa) || 0;
            mapelGroups[idMapel].total += val;
            mapelGroups[idMapel].count += 1;
            
            totalScore += val;
            countScore += 1;
          });

          const summary = Object.values(mapelGroups).map((g: any) => ({
            ...g,
            rataRata: Math.round(g.total / g.count)
          }));
          
          summary.sort((a, b) => a.urutan - b.urutan);
          
          setRaporData(summary);
          setRataRata(countScore > 0 ? Math.round(totalScore / countScore) : 0);
        }
      }
      
      setLoading(false);
    } catch (err) {
      console.error(err);
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <ChevronLeft size={24} color="#1f2937" />
        </TouchableOpacity>
        <View style={styles.headerTextContainer}>
          <Text style={styles.headerTitle}>Rapor Digital</Text>
          <Text style={styles.headerSubtitle}>Ringkasan nilai rata-rata tiap pelajaran</Text>
        </View>
      </View>

      <ScrollView refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={onPullRefresh} colors={['#1E257F']} tintColor="#1E257F" />} contentContainerStyle={styles.contentContainer} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#6366f1" />
          </View>
        ) : (
          <Animatable.View animation="fadeInUp" duration={600}>
            {/* Hero Card */}
            <LinearGradient colors={['#6366f1', '#2a2c87']} style={styles.heroCard} start={{x: 0, y: 0}} end={{x: 1, y: 1}}>
              <Award size={80} color="rgba(255,255,255,0.2)" style={styles.heroIconBg} />
              <Text style={styles.heroSubtitle}>Nilai Rata-rata Keseluruhan</Text>
              <Text style={styles.heroTitle}>{rataRata}</Text>
            </LinearGradient>

            <Text style={styles.sectionTitle}>Rapor per Pelajaran</Text>

            {raporData.length === 0 ? (
              <View style={styles.emptyBox}>
                <FileText size={48} color="#9ca3af" />
                <Text style={styles.emptyTitle}>Belum Ada Rapor</Text>
                <Text style={styles.emptyText}>Belum ada nilai yang bisa dirangkum menjadi rapor.</Text>
              </View>
            ) : (
              raporData.map((item, idx) => {
                const belowKkm = isScoreBelowKkm(item.rataRata, item.kkm);
                return (
                <Animatable.View 
                  key={`rapor-${item.id_mapel}`} 
                  animation="fadeInUp" 
                  delay={idx * 50}
                  duration={400}
                >
                  <View style={[styles.card, belowKkm && styles.cardBelowKkm]}>
                    <View style={styles.cardContent}>
                      <Text style={styles.mapelText}>{item.nama_mapel}</Text>
                      <Text style={styles.jenisText}>
                        {item.count} Penilaian • KKM {item.kkm ?? 75}
                        {belowKkm ? ' (Di bawah KKM)' : ''}
                      </Text>
                    </View>
                    <View style={[styles.nilaiBadge, belowKkm && styles.nilaiBadgeBelowKkm]}>
                      <Text style={[styles.nilaiText, belowKkm && styles.nilaiTextBelowKkm]}>{item.rataRata}</Text>
                    </View>
                  </View>
                </Animatable.View>
                );
              })
            )}
          </Animatable.View>
        )}
        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#daffcc' },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingTop: 48, paddingHorizontal: 20, paddingBottom: 20,
    backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#daffcc',
  },
  backBtn: { padding: 8, marginRight: 12, marginLeft: -8, backgroundColor: '#daffcc', borderRadius: 12 },
  headerTextContainer: { flex: 1 },
  headerTitle: { fontSize: 22, fontWeight: 'bold', color: '#111827' },
  headerSubtitle: { fontSize: 14, color: '#6b7280', marginTop: 2 },
  contentContainer: { padding: 20 },
  centerBox: { marginTop: 100, alignItems: 'center', justifyContent: 'center' },
  heroCard: {
    padding: 24, borderRadius: 24, overflow: 'hidden', position: 'relative', marginBottom: 24,
    elevation: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.15, shadowRadius: 10,
  },
  heroIconBg: { position: 'absolute', right: -10, bottom: -10, transform: [{ scale: 1.2 }] },
  heroSubtitle: { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '600', marginBottom: 4 },
  heroTitle: { color: '#fff', fontSize: 40, fontWeight: 'bold' },
  sectionTitle: { fontSize: 16, fontWeight: 'bold', color: '#374151', marginBottom: 12, paddingLeft: 4 },
  card: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 16, borderRadius: 16, marginBottom: 12,
    elevation: 2, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 4,
  },
  cardBelowKkm: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  cardContent: { flex: 1 },
  mapelText: { fontSize: 16, fontWeight: 'bold', color: '#1f2937', marginBottom: 4 },
  jenisText: { fontSize: 13, color: '#6b7280' },
  nilaiBadge: { backgroundColor: '#6366f1', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 12 },
  nilaiBadgeBelowKkm: { backgroundColor: '#FEE2E2', borderWidth: 1, borderColor: '#FCA5A5' },
  nilaiText: { color: '#fff', fontWeight: 'bold', fontSize: 16 },
  nilaiTextBelowKkm: { color: '#B91C1C' },
  emptyBox: { alignItems: 'center', padding: 30, backgroundColor: '#fff', borderRadius: 24, marginTop: 10 },
  emptyTitle: { fontSize: 18, fontWeight: 'bold', color: '#1f2937', marginTop: 16, marginBottom: 8 },
  emptyText: { color: '#6b7280', textAlign: 'center' },
});
