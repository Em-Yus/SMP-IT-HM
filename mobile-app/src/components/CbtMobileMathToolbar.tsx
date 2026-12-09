import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import {
  Calculator,
  Compass,
  BarChart2,
  Sparkles,
  HelpCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react-native';
import CbtMobileMathText from './CbtMobileMathText';

export type MathTargetField =
  | 'pertanyaan'
  | 'opsi_a'
  | 'opsi_b'
  | 'opsi_c'
  | 'opsi_d'
  | 'kunci_jawaban'
  | 'rubrik_esai';

export const MATH_SMP_TEMPLATES = {
  aljabar: {
    name: 'Aritmetika & Aljabar',
    icon: Calculator,
    items: [
      { label: 'Pecahan', latex: '\\frac{a}{b}', preview: '\\frac{a}{b}', desc: 'Pecahan biasa' },
      { label: 'Pecahan Campuran', latex: '1\\frac{a}{b}', preview: '1\\frac{a}{b}', desc: 'Pecahan campuran' },
      { label: 'Kuadrat', latex: 'x^2', preview: 'x^2', desc: 'Pangkat 2' },
      { label: 'Pangkat n', latex: 'x^{n}', preview: 'x^n', desc: 'Pangkat bilangan' },
      { label: 'Akar Kuadrat', latex: '\\sqrt{x}', preview: '\\sqrt{x}', desc: 'Akar pangkat 2' },
      { label: 'Akar Pangkat n', latex: '\\sqrt[n]{x}', preview: '\\sqrt[3]{x}', desc: 'Bentuk akar pangkat n' },
      { label: 'Perkalian', latex: '\\times', preview: '\\times', desc: 'Simbol kali' },
      { label: 'Pembagian', latex: '\\div', preview: '\\div', desc: 'Simbol bagi' },
      { label: 'Plus-Minus', latex: '\\pm', preview: '\\pm', desc: 'Lebih kurang / plus-minus' },
      { label: 'Persen', latex: '\\%', preview: '\\%', desc: 'Persentase' },
      { label: 'Tidak Sama', latex: '\\neq', preview: '\\neq', desc: 'Tidak sama dengan' },
      { label: 'Kira-kira', latex: '\\approx', preview: '\\approx', desc: 'Mendekati / kira-kira' },
      { label: 'Nilai Mutlak', latex: '|x|', preview: '|x|', desc: 'Nilai mutlak' },
      { label: 'Kuadratik', latex: 'ax^2 + bx + c = 0', preview: 'ax^2+bx+c=0', desc: 'Bentuk umum persamaan kuadrat' },
    ],
  },
  geometri: {
    name: 'Geometri & Pengukuran',
    icon: Compass,
    items: [
      { label: 'Derajat', latex: '^{\\circ}', preview: '30^\\circ', desc: 'Derajat sudut/suhu' },
      { label: 'Pi (π)', latex: '\\pi', preview: '\\pi', desc: 'Konstanta lingkaran' },
      { label: 'Sudut', latex: '\\angle ABC', preview: '\\angle ABC', desc: 'Notasi sudut' },
      { label: 'Segitiga', latex: '\\triangle ABC', preview: '\\triangle ABC', desc: 'Notasi bangun segitiga' },
      { label: 'Tegak Lurus', latex: '\\perp', preview: '\\perp', desc: 'Garis tegak lurus' },
      { label: 'Sejajar', latex: '\\parallel', preview: '\\parallel', desc: 'Dua garis sejajar' },
      { label: 'Sebangun', latex: '\\sim', preview: '\\sim', desc: 'Kesebangunan' },
      { label: 'Kongruen', latex: '\\cong', preview: '\\cong', desc: 'Kekongruenan' },
      { label: 'Panjang Busur', latex: '\\overparen{AB}', preview: '\\overparen{AB}', desc: 'Busur lingkaran' },
      { label: 'Luas (cm²)', latex: '\\text{cm}^2', preview: '\\text{cm}^2', desc: 'Satuan luas' },
      { label: 'Volume (cm³)', latex: '\\text{cm}^3', preview: '\\text{cm}^3', desc: 'Satuan volume' },
      { label: 'Alpha (α)', latex: '\\alpha', preview: '\\alpha', desc: 'Sudut alpha' },
      { label: 'Beta (β)', latex: '\\beta', preview: '\\beta', desc: 'Sudut beta' },
      { label: 'Theta (θ)', latex: '\\theta', preview: '\\theta', desc: 'Sudut theta' },
    ],
  },
  himpunan: {
    name: 'Himpunan & Statistik',
    icon: BarChart2,
    items: [
      { label: 'Irisan (∩)', latex: '\\cap', preview: 'A \\cap B', desc: 'Irisan dua himpunan' },
      { label: 'Gabungan (∪)', latex: '\\cup', preview: 'A \\cup B', desc: 'Gabungan dua himpunan' },
      { label: 'Elemen (∈)', latex: '\\in', preview: 'x \\in A', desc: 'Anggota himpunan' },
      { label: 'Bukan Elemen (∉)', latex: '\\notin', preview: 'x \\notin A', desc: 'Bukan anggota' },
      { label: 'Bagian (⊂)', latex: '\\subset', preview: 'A \\subset B', desc: 'Himpunan bagian' },
      { label: 'Himpunan Kosong', latex: '\\emptyset', preview: '\\emptyset', desc: 'Himpunan tanpa anggota' },
      { label: 'Rata-rata (x̄)', latex: '\\bar{x}', preview: '\\bar{x}', desc: 'Mean / rata-rata data' },
      { label: 'Kurang Dari/Sama', latex: '\\le', preview: '\\le', desc: 'Kurang dari atau sama dengan' },
      { label: 'Lebih Dari/Sama', latex: '\\ge', preview: '\\ge', desc: 'Lebih dari atau sama dengan' },
      { label: 'Jumlah (∑)', latex: '\\sum', preview: '\\sum', desc: 'Notasi sigma penjumlahan' },
      { label: 'Tak Hingga (∞)', latex: '\\infty', preview: '\\infty', desc: 'Simbol infinity' },
    ],
  },
};

const TARGET_OPTIONS: Array<{ key: MathTargetField; label: string; forJenis?: Array<'pg' | 'isian' | 'esai'> }> = [
  { key: 'pertanyaan', label: 'Pertanyaan' },
  { key: 'opsi_a', label: 'Opsi A', forJenis: ['pg'] },
  { key: 'opsi_b', label: 'Opsi B', forJenis: ['pg'] },
  { key: 'opsi_c', label: 'Opsi C', forJenis: ['pg'] },
  { key: 'opsi_d', label: 'Opsi D', forJenis: ['pg'] },
  { key: 'kunci_jawaban', label: 'Kunci Singkat', forJenis: ['isian'] },
  { key: 'rubrik_esai', label: 'Rubrik Esai', forJenis: ['esai'] },
];

interface CbtMobileMathToolbarProps {
  onInsert: (latex: string, target: MathTargetField) => void;
  activeTarget: MathTargetField;
  onChangeTarget?: (target: MathTargetField) => void;
  jenisSoal?: 'pg' | 'isian' | 'esai';
}

export default function CbtMobileMathToolbar({
  onInsert,
  activeTarget = 'pertanyaan',
  onChangeTarget,
  jenisSoal = 'pg',
}: CbtMobileMathToolbarProps) {
  const [activeTab, setActiveTab] = useState<'aljabar' | 'geometri' | 'himpunan'>('aljabar');
  const [isExpanded, setIsExpanded] = useState(true);
  const [showGuide, setShowGuide] = useState(false);

  const visibleTargets = TARGET_OPTIONS.filter(
    (t) => !t.forJenis || t.forJenis.includes(jenisSoal)
  );

  const handleItemClick = (latex: string) => {
    const codeToInsert = `$${latex}$`;
    onInsert(codeToInsert, activeTarget);
  };

  const handleWrapMath = () => {
    onInsert('$$', activeTarget);
  };

  const activeTargetLabel =
    TARGET_OPTIONS.find((t) => t.key === activeTarget)?.label || 'Pertanyaan';

  return (
    <View style={styles.container}>
      {/* Header Toolbar */}
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <View style={styles.iconBox}>
            <Calculator size={15} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.titleWrap}>
              <Text style={styles.titleText}>Bilah Alat Matematika SMP</Text>
              <View style={styles.badgeMtk}>
                <Text style={styles.badgeMtkText}>KaTeX & LaTeX</Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.guideBtn}
            onPress={() => setShowGuide(!showGuide)}
          >
            <HelpCircle size={13} color="#4f46e5" />
            <Text style={styles.guideBtnText}>Panduan</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.collapseBtn}
            onPress={() => setIsExpanded(!isExpanded)}
          >
            {isExpanded ? (
              <ChevronUp size={16} color="#475569" />
            ) : (
              <ChevronDown size={16} color="#475569" />
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Target Input Selector Chips */}
      {onChangeTarget && (
        <View style={styles.targetRow}>
          <Text style={styles.targetLabel}>Target:</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.targetChipsScroll}
          >
            {visibleTargets.map((t) => {
              const isSel = activeTarget === t.key;
              return (
                <TouchableOpacity
                  key={t.key}
                  style={[styles.targetChip, isSel && styles.targetChipActive]}
                  onPress={() => onChangeTarget(t.key)}
                >
                  <Text style={[styles.targetChipText, isSel && styles.targetChipTextActive]}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Guide Panel */}
      {showGuide && (
        <View style={styles.guidePanel}>
          <View style={styles.guideHeader}>
            <Sparkles size={14} color="#4f46e5" />
            <Text style={styles.guideTitle}>Cara Menulis Rumus Matematika di Soal:</Text>
          </View>
          <Text style={styles.guideBullet}>
            • Ketuk tombol rumus di bawah atau apit rumus dengan tanda dolar{' '}
            <Text style={styles.codeInline}>$...$</Text> untuk rumus sejajar teks.
          </Text>
          <Text style={styles.guideBullet}>
            • Gunakan tanda dolar ganda <Text style={styles.codeInline}>$$...$$</Text> untuk rumus baris tersendiri di tengah.
          </Text>
          <View style={styles.guideExampleRow}>
            <Text style={styles.guideExampleLabel}>Contoh Pecahan: </Text>
            <Text style={styles.codeInline}>$\frac&#123;3&#125;&#123;4&#125;$</Text>
            <Text style={styles.guideExampleLabel}> → </Text>
            <CbtMobileMathText text="$\frac{3}{4}$" inline />
          </View>
          <View style={styles.guideExampleRow}>
            <Text style={styles.guideExampleLabel}>Contoh Akar & Pangkat: </Text>
            <Text style={styles.codeInline}>$\sqrt&#123;x^2 + y^2&#125;$</Text>
            <Text style={styles.guideExampleLabel}> → </Text>
            <CbtMobileMathText text="$\sqrt{x^2 + y^2}$" inline />
          </View>
          <View style={styles.guideExampleRow}>
            <Text style={styles.guideExampleLabel}>Contoh Geometri & Derajat: </Text>
            <Text style={styles.codeInline}>$\angle B = 90^\circ$</Text>
            <Text style={styles.guideExampleLabel}> → </Text>
            <CbtMobileMathText text="$\angle B = 90^\circ$" inline />
          </View>
        </View>
      )}

      {/* Categories Tab & Formula Grid */}
      {isExpanded && (
        <View style={styles.bodyWrap}>
          {/* Category Tabs */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabsScroll}
          >
            {(Object.entries(MATH_SMP_TEMPLATES) as Array<[keyof typeof MATH_SMP_TEMPLATES, typeof MATH_SMP_TEMPLATES['aljabar']]>).map(
              ([key, cat]) => {
                const Icon = cat.icon;
                const isActive = activeTab === key;
                return (
                  <TouchableOpacity
                    key={key}
                    style={[styles.catTab, isActive && styles.catTabActive]}
                    onPress={() => setActiveTab(key)}
                  >
                    <Icon size={13} color={isActive ? '#fff' : '#475569'} />
                    <Text style={[styles.catTabText, isActive && styles.catTabTextActive]}>
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                );
              }
            )}
          </ScrollView>

          {/* Formula Buttons Grid */}
          <View style={styles.gridBox}>
            <View style={styles.gridInner}>
              {MATH_SMP_TEMPLATES[activeTab]?.items.map((item, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={styles.mathItemBtn}
                  onPress={() => handleItemClick(item.latex)}
                >
                  <CbtMobileMathText
                    text={`$${item.preview}$`}
                    style={styles.mathItemPreview}
                    inline
                  />
                  <Text style={styles.mathItemLabel} numberOfLines={1}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Footer Info & Block Formula Button */}
          <View style={styles.footerRow}>
            <Text style={styles.footerInfoText}>
              Menyisipkan ke:{' '}
              <Text style={styles.footerTargetHighlight}>{activeTargetLabel}</Text>
            </Text>
            <TouchableOpacity onPress={handleWrapMath}>
              <Text style={styles.wrapMathBtnText}>+ Blok Formula $$...$$</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e0e7ff',
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#e0e7ff',
    gap: 8,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  iconBox: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#4f46e5',
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  titleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e293b',
  },
  badgeMtk: {
    backgroundColor: '#e0e7ff',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
  },
  badgeMtkText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#4338ca',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  guideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ffffff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#c7d2fe',
  },
  guideBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4f46e5',
  },
  collapseBtn: {
    padding: 4,
    borderRadius: 6,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  targetLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  targetChipsScroll: {
    gap: 6,
    paddingVertical: 2,
  },
  targetChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  targetChipActive: {
    backgroundColor: '#eef2ff',
    borderColor: '#4f46e5',
  },
  targetChipText: {
    fontSize: 10,
    fontWeight: '600',
    color: '#64748b',
  },
  targetChipTextActive: {
    color: '#4338ca',
    fontWeight: '800',
  },
  guidePanel: {
    marginTop: 10,
    padding: 10,
    backgroundColor: '#eef2ff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 10,
    gap: 4,
  },
  guideHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  guideTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: '#312e81',
  },
  guideBullet: {
    fontSize: 11,
    color: '#334155',
    lineHeight: 16,
  },
  codeInline: {
    fontFamily: 'monospace',
    fontSize: 10,
    backgroundColor: '#ffffff',
    color: '#4338ca',
    fontWeight: '700',
  },
  guideExampleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: 2,
  },
  guideExampleLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#334155',
  },
  bodyWrap: {
    marginTop: 10,
    gap: 8,
  },
  tabsScroll: {
    gap: 6,
    paddingBottom: 2,
  },
  catTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  catTabActive: {
    backgroundColor: '#4f46e5',
    borderColor: '#4f46e5',
  },
  catTabText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#475569',
  },
  catTabTextActive: {
    color: '#ffffff',
  },
  gridBox: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    padding: 6,
  },
  gridInner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  mathItemBtn: {
    width: '31.5%',
    minHeight: 48,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#f1f5f9',
    backgroundColor: '#f8fafc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mathItemPreview: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1e293b',
  },
  mathItemLabel: {
    fontSize: 9,
    fontWeight: '600',
    color: '#64748b',
    marginTop: 2,
    textAlign: 'center',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  footerInfoText: {
    fontSize: 10,
    color: '#64748b',
  },
  footerTargetHighlight: {
    fontWeight: '800',
    color: '#4f46e5',
  },
  wrapMathBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4f46e5',
  },
});

