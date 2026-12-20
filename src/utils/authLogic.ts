import type { SubjectData } from '../types/study.ts';

export const AUTH_USERS_STORAGE_KEY = 'meridian_auth_users_v1';
export const AUTH_SESSION_STORAGE_KEY = 'meridian_auth_session_v1';
export const USER_STATE_STORAGE_PREFIX = 'meridian_user_state_v1_';

export function getUserStateStorageKey(userId: string): string {
  const safeId = (userId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${USER_STATE_STORAGE_PREFIX}${safeId}`;
}

export type StudySystemCategory =
  | 'international'
  | 'arab_world'
  | 'europe'
  | 'asia_pacific'
  | 'americas_africa'
  | 'other';

export const STUDY_SYSTEM_CATEGORY_ORDER: StudySystemCategory[] = [
  'international',
  'arab_world',
  'europe',
  'asia_pacific',
  'americas_africa',
  'other',
];

export const STUDY_SYSTEM_CATEGORY_LABELS: Record<
  StudySystemCategory,
  { labelAr: string; labelEn: string }
> = {
  international: {
    labelAr: 'الأنظمة الدولية',
    labelEn: 'International Systems',
  },
  arab_world: {
    labelAr: 'مصر والعالم العربي',
    labelEn: 'Egypt & Arab World',
  },
  europe: {
    labelAr: 'أوروبا',
    labelEn: 'Europe',
  },
  asia_pacific: {
    labelAr: 'آسيا والمحيط الهادئ',
    labelEn: 'Asia & Pacific',
  },
  americas_africa: {
    labelAr: 'الأمريكتان وأفريقيا',
    labelEn: 'Americas & Africa',
  },
  other: {
    labelAr: 'نظام مخصص',
    labelEn: 'Custom Fallback',
  },
};

export interface StudySystemOption {
  id: string;
  category: StudySystemCategory;
  labelAr: string;
  labelEn: string;
  countryHint: string;
  queryName: string;
  keywords?: string[];
}

export const STUDY_SYSTEM_OPTIONS: StudySystemOption[] = [
  // =========================================================================
  // 1) International Systems (الأنظمة الدولية)
  // =========================================================================
  {
    id: 'ib',
    category: 'international',
    labelAr: 'البكالوريا الدولية (IB)',
    labelEn: 'International Baccalaureate (IB — PYP / MYP / DP)',
    countryHint: 'دولي',
    queryName: 'International Baccalaureate (IB — PYP / MYP / DP) (ibo.org)',
    keywords: ['ib', 'pyp', 'myp', 'dp', 'tok', 'international baccalaureate'],
  },
  {
    id: 'ig_gcse',
    category: 'international',
    labelAr: 'النظام البريطاني الدولي (IGCSE / A-Level)',
    labelEn: 'British Curriculum (IGCSE / O-Level / AS & A-Level — Cambridge, Edexcel, OxfordAQA)',
    countryHint: 'دولي / بريطانيا',
    queryName:
      'British Curriculum IGCSE / O-Level / AS & A-Level (Cambridge International, Pearson Edexcel, OxfordAQA)',
    keywords: ['ig', 'igcse', 'o-level', 'a-level', 'as', 'cambridge', 'edexcel', 'oxfordaqa', 'british'],
  },
  {
    id: 'american_diploma',
    category: 'international',
    labelAr: 'الدبلومة الأمريكية (SAT / AP / ACT)',
    labelEn: 'American Diploma (High School / SAT / AP / ACT)',
    countryHint: 'دولي / أمريكا',
    queryName: 'American Diploma (High School / SAT / AP / ACT) (collegeboard.org)',
    keywords: ['american', 'us', 'sat', 'ap', 'act', 'est', 'collegeboard', 'diploma'],
  },
  {
    id: 'french_bac_intl',
    category: 'international',
    labelAr: 'البكالوريا الفرنسية الدولية (AEFE)',
    labelEn: 'French Baccalaureate (Baccalauréat Français — AEFE)',
    countryHint: 'دولي / فرنسا',
    queryName: 'French Baccalaureate (Baccalauréat Français — AEFE)',
    keywords: ['french', 'bac', 'baccalaureat', 'aefe', 'lycee', 'فرنسي'],
  },
  {
    id: 'german_abitur_intl',
    category: 'international',
    labelAr: 'الأبيتور الألماني الدولي (Abitur)',
    labelEn: 'German Abitur (Deutsche Auslandsschulen)',
    countryHint: 'دولي / ألمانيا',
    queryName: 'German Abitur (Deutsche Auslandsschulen / KMK)',
    keywords: ['german', 'abitur', 'deutsche', 'das', 'الماني', 'ألماني'],
  },
  {
    id: 'canadian_intl',
    category: 'international',
    labelAr: 'المنهج الكندي الدولي (OSSD / Alberta / BC)',
    labelEn: 'Canadian Curriculum (OSSD / Alberta / BC)',
    countryHint: 'دولي / كندا',
    queryName: 'Canadian International Curriculum (OSSD / Alberta / British Columbia)',
    keywords: ['canada', 'canadian', 'ossd', 'ontario', 'alberta', 'bc', 'كندي'],
  },
  {
    id: 'australian_intl',
    category: 'international',
    labelAr: 'المنهج الأسترالي الدولي (ATAR / VCE / HSC)',
    labelEn: 'Australian Curriculum (ATAR / VCE / HSC)',
    countryHint: 'دولي / أستراليا',
    queryName: 'Australian Curriculum (ATAR / VCE / HSC)',
    keywords: ['australia', 'australian', 'atar', 'vce', 'hsc', 'أسترالي', 'استرالي'],
  },
  {
    id: 'indian_intl',
    category: 'international',
    labelAr: 'المنهج الهندي الدولي (CBSE / ICSE / ISC)',
    labelEn: 'Indian International (CBSE / ICSE / ISC)',
    countryHint: 'دولي / الهند',
    queryName: 'Indian International Curriculum (CBSE / ICSE / ISC)',
    keywords: ['india', 'indian', 'cbse', 'icse', 'isc', 'هندي'],
  },

  // =========================================================================
  // 2) Egypt & Arab World (مصر والعالم العربي)
  // =========================================================================
  {
    id: 'eg_baccalaureate',
    category: 'arab_world',
    labelAr: 'البكالوريا المصرية الجديدة',
    labelEn: 'Egyptian Baccalaureate System',
    countryHint: 'مصر',
    queryName: 'Egyptian Baccalaureate System (وزارة التربية والتعليم المصرية - moe.gov.eg)',
    keywords: ['egypt', 'مصر', 'بكالوريا', 'اولى ثانوي', 'أولى ثانوي', 'ثانوي'],
  },
  {
    id: 'eg_general_secondary',
    category: 'arab_world',
    labelAr: 'الثانوية العامة / المنهج المصري',
    labelEn: 'Egyptian National Curriculum',
    countryHint: 'مصر',
    queryName: 'Egyptian National Curriculum / Thanaweya Amma (وزارة التربية والتعليم المصرية - moe.gov.eg)',
    keywords: ['egypt', 'مصر', 'ثانوية عامة', 'thanaweya', 'المنهج المصري'],
  },
  {
    id: 'eg_azhar',
    category: 'arab_world',
    labelAr: 'الأزهر الشريف',
    labelEn: 'Al-Azhar Curriculum',
    countryHint: 'مصر',
    queryName: 'Al-Azhar Al-Sharif Official Curriculum (الأزهر الشريف - azhar.eg)',
    keywords: ['azhar', 'egypt', 'أزهر', 'ازهر', 'مصر', 'شرعي', 'ثانوية أزهرية'],
  },
  {
    id: 'eg_stem',
    category: 'arab_world',
    labelAr: 'مدارس المتفوقين STEM',
    labelEn: 'STEM Egypt Schools',
    countryHint: 'مصر',
    queryName: 'STEM Egypt Schools Official Curriculum (مدارس المتفوقين في العلوم والتكنولوجيا - moe.gov.eg)',
    keywords: ['stem', 'egypt', 'متفوقين', 'مصر', 'علوم وتكنولوجيا'],
  },
  {
    id: 'saudi',
    category: 'arab_world',
    labelAr: 'المنهج السعودي — مسارات',
    labelEn: 'Saudi Arabia National Curriculum (Masarat)',
    countryHint: 'السعودية',
    queryName: 'Saudi Arabia National Curriculum — Masarat (وزارة التعليم السعودية - moe.gov.sa)',
    keywords: ['saudi', 'ksa', 'masarat', 'سعودي', 'مسارات', 'قدرات', 'تحصيلي'],
  },
  {
    id: 'uae',
    category: 'arab_world',
    labelAr: 'المنهج الإماراتي — MOE',
    labelEn: 'UAE National Curriculum (MOE)',
    countryHint: 'الإمارات',
    queryName: 'UAE Ministry of Education Curriculum (moe.gov.ae)',
    keywords: ['uae', 'emirates', 'امارات', 'إمارات', 'emsat'],
  },
  {
    id: 'qatar',
    category: 'arab_world',
    labelAr: 'المنهج القطري',
    labelEn: 'Qatar National Curriculum (MOEHE)',
    countryHint: 'قطر',
    queryName: 'Qatar Ministry of Education and Higher Education Curriculum (edu.gov.qa)',
    keywords: ['qatar', 'قطر', 'قطري', 'moehe'],
  },
  {
    id: 'kuwait',
    category: 'arab_world',
    labelAr: 'المنهج الكويتي',
    labelEn: 'Kuwait National Curriculum (MOE)',
    countryHint: 'الكويت',
    queryName: 'Kuwait Ministry of Education Curriculum (moe.edu.kw)',
    keywords: ['kuwait', 'كويت', 'كويتي'],
  },
  {
    id: 'bahrain',
    category: 'arab_world',
    labelAr: 'المنهج البحريني',
    labelEn: 'Bahrain National Curriculum (MOE)',
    countryHint: 'البحرين',
    queryName: 'Bahrain Ministry of Education Curriculum (moe.gov.bh)',
    keywords: ['bahrain', 'بحرين', 'بحريني'],
  },
  {
    id: 'oman',
    category: 'arab_world',
    labelAr: 'المنهج العُماني',
    labelEn: 'Oman National Curriculum (MOE)',
    countryHint: 'عُمان',
    queryName: 'Oman Ministry of Education Curriculum (home.moe.gov.om)',
    keywords: ['oman', 'عمان', 'عُمان', 'عماني', 'دبلوم التعليم العام'],
  },
  {
    id: 'jordan',
    category: 'arab_world',
    labelAr: 'المنهج الأردني — توجيهي',
    labelEn: 'Jordan National Curriculum (Tawjihi)',
    countryHint: 'الأردن',
    queryName: 'Jordanian Ministry of Education Curriculum — Tawjihi (moe.gov.jo)',
    keywords: ['jordan', 'tawjihi', 'أردن', 'اردن', 'توجيهي'],
  },
  {
    id: 'palestine',
    category: 'arab_world',
    labelAr: 'المنهج الفلسطيني — توجيهي',
    labelEn: 'Palestine National Curriculum (Tawjihi)',
    countryHint: 'فلسطين',
    queryName: 'Palestinian Ministry of Education Curriculum — Tawjihi (moe.pna.ps)',
    keywords: ['palestine', 'tawjihi', 'فلسطين', 'توجيهي', 'إنجاز'],
  },
  {
    id: 'lebanon',
    category: 'arab_world',
    labelAr: 'البكالوريا اللبنانية',
    labelEn: 'Lebanese Baccalaureate',
    countryHint: 'لبنان',
    queryName: 'Lebanese Baccalaureate Official Curriculum (mehe.gov.lb)',
    keywords: ['lebanon', 'lebanese', 'لبنان', 'بكالوريا لبنانية', 'ترمينال'],
  },
  {
    id: 'iraq',
    category: 'arab_world',
    labelAr: 'المنهج العراقي',
    labelEn: 'Iraq National Curriculum',
    countryHint: 'العراق',
    queryName: 'Iraq Ministry of Education Curriculum (السادس الإعدادي - moedu.gov.iq)',
    keywords: ['iraq', 'عراق', 'عراقي', 'سادس اعدادي', 'سادس إعدادي'],
  },
  {
    id: 'morocco',
    category: 'arab_world',
    labelAr: 'الباكالوريا المغربية',
    labelEn: 'Moroccan Baccalaureate',
    countryHint: 'المغرب',
    queryName: 'Moroccan Baccalaureate Official Curriculum (men.gov.ma)',
    keywords: ['morocco', 'maroc', 'bac', 'مغرب', 'باكالوريا', 'بكالوريا مغربية'],
  },
  {
    id: 'tunisia',
    category: 'arab_world',
    labelAr: 'الباكالوريا التونسية',
    labelEn: 'Tunisian Baccalaureate',
    countryHint: 'تونس',
    queryName: 'Tunisian Baccalaureate Official Curriculum (education.gov.tn)',
    keywords: ['tunisia', 'tunisie', 'bac', 'تونس', 'باكالوريا', 'بكالوريا تونسية'],
  },
  {
    id: 'algeria',
    category: 'arab_world',
    labelAr: 'البكالوريا الجزائرية',
    labelEn: 'Algerian Baccalaureate',
    countryHint: 'الجزائر',
    queryName: 'Algerian Baccalaureate Official Curriculum (education.gov.dz)',
    keywords: ['algeria', 'algerie', 'bac', 'جزائر', 'بكالوريا جزائرية', 'باك'],
  },
  {
    id: 'sudan',
    category: 'arab_world',
    labelAr: 'المنهج السوداني',
    labelEn: 'Sudan National Curriculum',
    countryHint: 'السودان',
    queryName: 'Sudan National Curriculum / Sudanese Secondary Certificate (الشهادة السودانية)',
    keywords: ['sudan', 'سودان', 'شهادة سودانية'],
  },
  {
    id: 'libya',
    category: 'arab_world',
    labelAr: 'المنهج الليبي',
    labelEn: 'Libya National Curriculum',
    countryHint: 'ليبيا',
    queryName: 'Libya Ministry of Education Curriculum (الشهادة الثانوية الليبية - moe.gov.ly)',
    keywords: ['libya', 'ليبيا', 'ليبي'],
  },
  {
    id: 'yemen',
    category: 'arab_world',
    labelAr: 'المنهج اليمني',
    labelEn: 'Yemen National Curriculum',
    countryHint: 'اليمن',
    queryName: 'Yemen Ministry of Education Curriculum (الثانوية العامة اليمنية)',
    keywords: ['yemen', 'يمن', 'يمني'],
  },
  {
    id: 'syria',
    category: 'arab_world',
    labelAr: 'المنهج السوري',
    labelEn: 'Syria National Curriculum',
    countryHint: 'سوريا',
    queryName: 'Syria Ministry of Education Curriculum (البكالوريا السورية - moed.gov.sy)',
    keywords: ['syria', 'سوريا', 'سوري', 'بكالوريا سورية'],
  },

  // =========================================================================
  // 3) Europe (أوروبا)
  // =========================================================================
  {
    id: 'uk_national',
    category: 'europe',
    labelAr: 'المنهج البريطاني الوطني (GCSE / A-Level)',
    labelEn: 'UK National Curriculum (GCSE / A-Level)',
    countryHint: 'المملكة المتحدة',
    queryName: 'UK National Curriculum (GCSE / A-Level — gov.uk)',
    keywords: ['uk', 'britain', 'england', 'gcse', 'a-level', 'بريطانيا', 'انجلترا'],
  },
  {
    id: 'france',
    category: 'europe',
    labelAr: 'فرنسا (Baccalauréat)',
    labelEn: 'France (Baccalauréat)',
    countryHint: 'فرنسا',
    queryName: 'France National Curriculum — Baccalauréat (education.gouv.fr)',
    keywords: ['france', 'baccalaureat', 'lycee', 'فرنسا'],
  },
  {
    id: 'germany',
    category: 'europe',
    labelAr: 'ألمانيا (Abitur)',
    labelEn: 'Germany (Abitur)',
    countryHint: 'ألمانيا',
    queryName: 'Germany National Curriculum — Abitur (Gymnasium / KMK)',
    keywords: ['germany', 'deutschland', 'abitur', 'gymnasium', 'ألمانيا', 'المانيا'],
  },
  {
    id: 'italy',
    category: 'europe',
    labelAr: 'إيطاليا (Maturità)',
    labelEn: 'Italy (Maturità)',
    countryHint: 'إيطاليا',
    queryName: 'Italy National Curriculum — Maturità / Esame di Stato (miur.gov.it)',
    keywords: ['italy', 'maturita', 'إيطاليا', 'ايطاليا'],
  },
  {
    id: 'spain',
    category: 'europe',
    labelAr: 'إسبانيا (Bachillerato)',
    labelEn: 'Spain (Bachillerato)',
    countryHint: 'إسبانيا',
    queryName: 'Spain National Curriculum — Bachillerato / EBAU (educacionfpydeportes.gob.es)',
    keywords: ['spain', 'bachillerato', 'ebau', 'selectividad', 'إسبانيا', 'اسبانيا'],
  },
  {
    id: 'netherlands',
    category: 'europe',
    labelAr: 'هولندا (VWO / HAVO)',
    labelEn: 'Netherlands (VWO / HAVO)',
    countryHint: 'هولندا',
    queryName: 'Netherlands National Curriculum — VWO / HAVO (rijksoverheid.nl)',
    keywords: ['netherlands', 'holland', 'vwo', 'havo', 'هولندا'],
  },
  {
    id: 'switzerland',
    category: 'europe',
    labelAr: 'سويسرا (Matura)',
    labelEn: 'Switzerland (Matura)',
    countryHint: 'سويسرا',
    queryName: 'Switzerland National Curriculum — Matura / Maturité (edk.ch)',
    keywords: ['switzerland', 'swiss', 'matura', 'maturite', 'سويسرا'],
  },
  {
    id: 'belgium',
    category: 'europe',
    labelAr: 'بلجيكا (CESS / ASO)',
    labelEn: 'Belgium (CESS / ASO)',
    countryHint: 'بلجيكا',
    queryName: 'Belgium Secondary Curriculum (CESS / ASO / TSO)',
    keywords: ['belgium', 'cess', 'aso', 'بلجيكا'],
  },
  {
    id: 'poland',
    category: 'europe',
    labelAr: 'بولندا (Matura)',
    labelEn: 'Poland (Matura)',
    countryHint: 'بولندا',
    queryName: 'Poland National Curriculum — Matura (gov.pl / CKE)',
    keywords: ['poland', 'polish', 'matura', 'بولندا'],
  },
  {
    id: 'sweden',
    category: 'europe',
    labelAr: 'السويد (Gymnasieexamen)',
    labelEn: 'Sweden (Gymnasieskola)',
    countryHint: 'السويد',
    queryName: 'Sweden Upper Secondary Curriculum — Gymnasieskola (skolverket.se)',
    keywords: ['sweden', 'gymnasium', 'skolverket', 'السويد'],
  },
  {
    id: 'norway',
    category: 'europe',
    labelAr: 'النرويج (Videregående / VGS)',
    labelEn: 'Norway (Videregående / VGS)',
    countryHint: 'النرويج',
    queryName: 'Norway Upper Secondary Curriculum — Videregående / VGS (udir.no)',
    keywords: ['norway', 'vgs', 'videregaende', 'النرويج'],
  },
  {
    id: 'denmark',
    category: 'europe',
    labelAr: 'الدنمارك (STX / HF / HTX / HHX)',
    labelEn: 'Denmark (STX / HF / HTX / HHX)',
    countryHint: 'الدنمارك',
    queryName: 'Denmark Upper Secondary Curriculum — STX / HF / HTX / HHX (uvm.dk)',
    keywords: ['denmark', 'stx', 'htx', 'hhx', 'الدنمارك'],
  },
  {
    id: 'finland',
    category: 'europe',
    labelAr: 'فنلندا (Matriculation Exam)',
    labelEn: 'Finland (Ylioppilastutkinto)',
    countryHint: 'فنلندا',
    queryName: 'Finland National Curriculum — Lukio / Ylioppilastutkinto (oph.fi)',
    keywords: ['finland', 'lukio', 'ylioppilastutkinto', 'فنلندا'],
  },
  {
    id: 'ireland',
    category: 'europe',
    labelAr: 'أيرلندا (Leaving Certificate)',
    labelEn: 'Ireland (Leaving Certificate)',
    countryHint: 'أيرلندا',
    queryName: 'Ireland National Curriculum — Leaving Certificate (curriculumonline.ie)',
    keywords: ['ireland', 'leaving cert', 'أيرلندا', 'ايرلندا'],
  },
  {
    id: 'austria',
    category: 'europe',
    labelAr: 'النمسا (Matura / Reifeprüfung)',
    labelEn: 'Austria (Matura / Reifeprüfung)',
    countryHint: 'النمسا',
    queryName: 'Austria National Curriculum — Matura / Reifeprüfung (bmbwf.gv.at)',
    keywords: ['austria', 'matura', 'reifeprüfung', 'النمسا'],
  },
  {
    id: 'greece',
    category: 'europe',
    labelAr: 'اليونان (Panhellenic / Apolytirio)',
    labelEn: 'Greece (Panhellenic / Apolytirio)',
    countryHint: 'اليونان',
    queryName: 'Greece National Curriculum — Lykeio / Panhellenic Exams (minedu.gov.gr)',
    keywords: ['greece', 'panhellenic', 'apolytirio', 'اليونان'],
  },
  {
    id: 'portugal',
    category: 'europe',
    labelAr: 'البرتغال (Ensino Secundário)',
    labelEn: 'Portugal (Ensino Secundário)',
    countryHint: 'البرتغال',
    queryName: 'Portugal National Curriculum — Ensino Secundário (dge.mec.pt)',
    keywords: ['portugal', 'ensino secundario', 'البرتغال'],
  },
  {
    id: 'russia',
    category: 'europe',
    labelAr: 'روسيا (EGE)',
    labelEn: 'Russia (EGE — Unified State Exam)',
    countryHint: 'روسيا',
    queryName: 'Russia National Curriculum — EGE (Unified State Exam)',
    keywords: ['russia', 'ege', 'егэ', 'روسيا'],
  },
  {
    id: 'turkey',
    category: 'europe',
    labelAr: 'تركيا (YKS / TYT / AYT)',
    labelEn: 'Turkey (YKS / TYT / AYT)',
    countryHint: 'تركيا',
    queryName: 'Turkey National Curriculum — MEB / YKS / TYT / AYT',
    keywords: ['turkey', 'turkiye', 'yks', 'tyt', 'ayt', 'meb', 'تركيا'],
  },

  // =========================================================================
  // 4) Asia & Pacific (آسيا والمحيط الهادئ)
  // =========================================================================
  {
    id: 'singapore',
    category: 'asia_pacific',
    labelAr: 'سنغافورة (O-Level / A-Level)',
    labelEn: 'Singapore (O-Level / A-Level)',
    countryHint: 'سنغافورة',
    queryName: 'Singapore MOE Curriculum (GCE O-Level / A-Level — moe.gov.sg)',
    keywords: ['singapore', 'o-level', 'a-level', 'seab', 'سنغافورة'],
  },
  {
    id: 'china',
    category: 'asia_pacific',
    labelAr: 'الصين (Gaokao)',
    labelEn: 'China (Gaokao)',
    countryHint: 'الصين',
    queryName: 'China National Curriculum — Gaokao (moe.gov.cn)',
    keywords: ['china', 'gaokao', 'الصين'],
  },
  {
    id: 'japan',
    category: 'asia_pacific',
    labelAr: 'اليابان (Kyotsu Test)',
    labelEn: 'Japan (Japanese National Curriculum / Kyotsu Test)',
    countryHint: 'اليابان',
    queryName: 'Japan National Curriculum — MEXT / Kyotsu Test (mext.go.jp)',
    keywords: ['japan', 'mext', 'kyotsu', 'اليابان'],
  },
  {
    id: 'south_korea',
    category: 'asia_pacific',
    labelAr: 'كوريا الجنوبية (CSAT / Suneung)',
    labelEn: 'South Korea (CSAT / Suneung)',
    countryHint: 'كوريا الجنوبية',
    queryName: 'South Korea National Curriculum — CSAT / Suneung (moe.go.kr)',
    keywords: ['korea', 'south korea', 'csat', 'suneung', 'كوريا'],
  },
  {
    id: 'india',
    category: 'asia_pacific',
    labelAr: 'الهند (CBSE / ICSE / State Boards)',
    labelEn: 'India (CBSE / ICSE / State Boards)',
    countryHint: 'الهند',
    queryName: 'India National Curriculum — CBSE / ICSE / NCERT (ncert.nic.in)',
    keywords: ['india', 'cbse', 'icse', 'ncert', 'state board', 'الهند'],
  },
  {
    id: 'pakistan',
    category: 'asia_pacific',
    labelAr: 'باكستان (Matric / FSc)',
    labelEn: 'Pakistan (Matric / FSc)',
    countryHint: 'باكستان',
    queryName: 'Pakistan National Curriculum — Matric / FSc (FBISE)',
    keywords: ['pakistan', 'matric', 'fsc', 'fbise', 'باكستان'],
  },
  {
    id: 'malaysia',
    category: 'asia_pacific',
    labelAr: 'ماليزيا (SPM / STPM)',
    labelEn: 'Malaysia (SPM / STPM)',
    countryHint: 'ماليزيا',
    queryName: 'Malaysia National Curriculum — SPM / STPM (moe.gov.my)',
    keywords: ['malaysia', 'spm', 'stpm', 'ماليزيا'],
  },
  {
    id: 'indonesia',
    category: 'asia_pacific',
    labelAr: 'إندونيسيا (Kurikulum Merdeka)',
    labelEn: 'Indonesia (Kurikulum Merdeka / SMA)',
    countryHint: 'إندونيسيا',
    queryName: 'Indonesia National Curriculum — Kurikulum Merdeka / SMA (kemdikbud.go.id)',
    keywords: ['indonesia', 'merdeka', 'sma', 'snbt', 'إندونيسيا', 'اندونيسيا'],
  },
  {
    id: 'philippines',
    category: 'asia_pacific',
    labelAr: 'الفلبين (K–12)',
    labelEn: 'Philippines (K–12)',
    countryHint: 'الفلبين',
    queryName: 'Philippines DepEd K–12 Curriculum (deped.gov.ph)',
    keywords: ['philippines', 'k12', 'k-12', 'deped', 'الفلبين'],
  },
  {
    id: 'vietnam',
    category: 'asia_pacific',
    labelAr: 'فيتنام (THPT)',
    labelEn: 'Vietnam (National Curriculum / THPT)',
    countryHint: 'فيتنام',
    queryName: 'Vietnam National Curriculum — THPT (moet.gov.vn)',
    keywords: ['vietnam', 'thpt', 'فيتنام'],
  },
  {
    id: 'thailand',
    category: 'asia_pacific',
    labelAr: 'تايلاند (M.6 / TCAS)',
    labelEn: 'Thailand (M.6 / TCAS)',
    countryHint: 'تايلاند',
    queryName: 'Thailand National Curriculum — OBEC / M.6 / TCAS',
    keywords: ['thailand', 'tcas', 'm6', 'تايلاند'],
  },
  {
    id: 'taiwan',
    category: 'asia_pacific',
    labelAr: 'تايوان (GSAT / AST)',
    labelEn: 'Taiwan (GSAT / AST)',
    countryHint: 'تايوان',
    queryName: 'Taiwan National Curriculum — GSAT / AST (moe.edu.tw)',
    keywords: ['taiwan', 'gsat', 'ast', 'تايوان'],
  },
  {
    id: 'hong_kong',
    category: 'asia_pacific',
    labelAr: 'هونغ كونغ (HKDSE)',
    labelEn: 'Hong Kong (HKDSE)',
    countryHint: 'هونغ كونغ',
    queryName: 'Hong Kong Diploma of Secondary Education — HKDSE (hkeaa.edu.hk)',
    keywords: ['hong kong', 'hkdse', 'dse', 'هونج كونج', 'هونغ كونغ'],
  },
  {
    id: 'new_zealand',
    category: 'asia_pacific',
    labelAr: 'نيوزيلندا (NCEA)',
    labelEn: 'New Zealand (NCEA)',
    countryHint: 'نيوزيلندا',
    queryName: 'New Zealand National Curriculum — NCEA (nzqa.govt.nz)',
    keywords: ['new zealand', 'nz', 'ncea', 'nzqa', 'نيوزيلندا'],
  },

  // =========================================================================
  // 5) Americas & Africa (الأمريكتان وأفريقيا)
  // =========================================================================
  {
    id: 'usa',
    category: 'americas_africa',
    labelAr: 'الولايات المتحدة (High School Diploma)',
    labelEn: 'United States (State High School Diploma)',
    countryHint: 'الولايات المتحدة',
    queryName: 'United States State High School Diploma Curriculum (Common Core / NGSS)',
    keywords: ['usa', 'us', 'united states', 'high school', 'common core', 'أمريكا', 'امريكا'],
  },
  {
    id: 'canada',
    category: 'americas_africa',
    labelAr: 'كندا (Provincial Curricula)',
    labelEn: 'Canada (Provincial Curricula)',
    countryHint: 'كندا',
    queryName: 'Canada Provincial High School Curricula (OSSD / Alberta / BC)',
    keywords: ['canada', 'provincial', 'ossd', 'كندا'],
  },
  {
    id: 'mexico',
    category: 'americas_africa',
    labelAr: 'المكسيك (Bachillerato)',
    labelEn: 'Mexico (Bachillerato / SEP)',
    countryHint: 'المكسيك',
    queryName: 'Mexico National Curriculum — Educación Media Superior / Bachillerato (sep.gob.mx)',
    keywords: ['mexico', 'bachillerato', 'sep', 'المكسيك'],
  },
  {
    id: 'brazil',
    category: 'americas_africa',
    labelAr: 'البرازيل (ENEM)',
    labelEn: 'Brazil (ENEM / Ensino Médio)',
    countryHint: 'البرازيل',
    queryName: 'Brazil National Curriculum — Ensino Médio / ENEM (BNCC)',
    keywords: ['brazil', 'brasil', 'enem', 'bncc', 'البرازيل'],
  },
  {
    id: 'argentina',
    category: 'americas_africa',
    labelAr: 'الأرجنتين (Educación Secundaria)',
    labelEn: 'Argentina (Educación Secundaria)',
    countryHint: 'الأرجنتين',
    queryName: 'Argentina National Curriculum — Educación Secundaria',
    keywords: ['argentina', 'secundaria', 'الأرجنتين', 'الارجنتين'],
  },
  {
    id: 'chile',
    category: 'americas_africa',
    labelAr: 'تشيلي (PAES / Educación Media)',
    labelEn: 'Chile (PAES / Educación Media)',
    countryHint: 'تشيلي',
    queryName: 'Chile National Curriculum — Educación Media / PAES (mineduc.cl)',
    keywords: ['chile', 'paes', 'تشيلي'],
  },
  {
    id: 'colombia',
    category: 'americas_africa',
    labelAr: 'كولومبيا (ICFES / Saber 11)',
    labelEn: 'Colombia (ICFES / Saber 11)',
    countryHint: 'كولومبيا',
    queryName: 'Colombia National Curriculum — ICFES / Saber 11 (mineducacion.gov.co)',
    keywords: ['colombia', 'icfes', 'saber 11', 'كولومبيا'],
  },
  {
    id: 'south_africa',
    category: 'americas_africa',
    labelAr: 'جنوب أفريقيا (NSC / IEB)',
    labelEn: 'South Africa (NSC / IEB)',
    countryHint: 'جنوب أفريقيا',
    queryName: 'South Africa National Senior Certificate — NSC / IEB (education.gov.za)',
    keywords: ['south africa', 'nsc', 'ieb', 'matric', 'جنوب أفريقيا', 'جنوب افريقيا'],
  },
  {
    id: 'nigeria',
    category: 'americas_africa',
    labelAr: 'نيجيريا (WAEC / NECO)',
    labelEn: 'Nigeria (WAEC / NECO)',
    countryHint: 'نيجيريا',
    queryName: 'Nigeria Senior Secondary Curriculum — WAEC / NECO (NERDC)',
    keywords: ['nigeria', 'waec', 'neco', 'nerdc', 'نيجيريا'],
  },
  {
    id: 'kenya',
    category: 'americas_africa',
    labelAr: 'كينيا (KCSE / CBC)',
    labelEn: 'Kenya (KCSE / CBC)',
    countryHint: 'كينيا',
    queryName: 'Kenya National Curriculum — KCSE / CBC (KICD)',
    keywords: ['kenya', 'kcse', 'cbc', 'kicd', 'كينيا'],
  },
  {
    id: 'ghana',
    category: 'americas_africa',
    labelAr: 'غانا (WASSCE)',
    labelEn: 'Ghana (WASSCE)',
    countryHint: 'غانا',
    queryName: 'Ghana Senior High School Curriculum — WASSCE (NaCCA)',
    keywords: ['ghana', 'wassce', 'nacca', 'غانا'],
  },
  {
    id: 'ethiopia',
    category: 'americas_africa',
    labelAr: 'إثيوبيا (ESSLCE)',
    labelEn: 'Ethiopia (ESSLCE / National Curriculum)',
    countryHint: 'إثيوبيا',
    queryName: 'Ethiopia National Curriculum — ESSLCE (moe.gov.et)',
    keywords: ['ethiopia', 'esslce', 'إثيوبيا', 'اثيوبيا'],
  },

  // =========================================================================
  // 6) Custom Fallback
  // =========================================================================
  {
    id: 'other',
    category: 'other',
    labelAr: 'أخرى / Other (اكتب نظامك الدراسي)',
    labelEn: 'Other — Enter your study system manually',
    countryHint: 'مخصص',
    queryName: 'Other Official National Curriculum',
    keywords: ['other', 'custom', 'أخرى', 'اخرى', 'مخصص', 'غير ذلك'],
  },
];

const LEGACY_STUDY_SYSTEM_ALIASES: Record<string, StudySystemOption> = {
  gulf_other: {
    id: 'gulf_other',
    category: 'arab_world',
    labelAr: 'مناهج الخليج (الكويت / قطر / البحرين / عُمان)',
    labelEn: 'GCC National Curriculum',
    countryHint: 'دول الخليج',
    queryName: 'GCC Ministry of Education Curriculum (Kuwait / Qatar / Bahrain / Oman)',
  },
};

export function filterStudySystemOptions(query: string): StudySystemOption[] {
  const normalizedQuery = normalizeAuthName(query);
  if (!normalizedQuery) return STUDY_SYSTEM_OPTIONS;

  const tokens = normalizedQuery.split(' ').filter(Boolean);
  const matches = STUDY_SYSTEM_OPTIONS.filter((opt) => {
    if (opt.id === 'other') return false;
    const catMeta = STUDY_SYSTEM_CATEGORY_LABELS[opt.category];
    const haystack = normalizeAuthName(
      [
        opt.labelAr,
        opt.labelEn,
        opt.countryHint,
        opt.queryName,
        catMeta.labelAr,
        catMeta.labelEn,
        ...(opt.keywords || []),
      ].join(' ')
    );
    return tokens.every((tok) => haystack.includes(tok));
  });

  const otherOption = STUDY_SYSTEM_OPTIONS.find((opt) => opt.id === 'other');
  return otherOption ? [...matches, otherOption] : matches;
}

export interface YearOfStudyOption {
  id: string;
  labelAr: string;
  labelEn: string;
  stageGroup: 'primary' | 'preparatory' | 'secondary';
}

export const YEAR_OF_STUDY_OPTIONS: YearOfStudyOption[] = [
  // Primary (3rd - 6th)
  { id: 'grade_3', labelAr: 'الصف الثالث الابتدائي', labelEn: 'Grade 3 / Year 4', stageGroup: 'primary' },
  { id: 'grade_4', labelAr: 'الصف الرابع الابتدائي', labelEn: 'Grade 4 / Year 5', stageGroup: 'primary' },
  { id: 'grade_5', labelAr: 'الصف الخامس الابتدائي', labelEn: 'Grade 5 / Year 6', stageGroup: 'primary' },
  { id: 'grade_6', labelAr: 'الصف السادس الابتدائي', labelEn: 'Grade 6 / Year 7', stageGroup: 'primary' },
  // Preparatory / Middle School (7th - 9th)
  { id: 'grade_7', labelAr: 'الصف الأول الإعدادي', labelEn: 'Grade 7 / Year 8', stageGroup: 'preparatory' },
  { id: 'grade_8', labelAr: 'الصف الثاني الإعدادي', labelEn: 'Grade 8 / Year 9', stageGroup: 'preparatory' },
  { id: 'grade_9', labelAr: 'الصف الثالث الإعدادي', labelEn: 'Grade 9 / Year 10 (IGCSE Year 1)', stageGroup: 'preparatory' },
  // Secondary / Pre-College (10th - 12th)
  { id: 'grade_10', labelAr: 'الصف الأول الثانوي', labelEn: 'Grade 10 / Year 11 (IGCSE / MYP5)', stageGroup: 'secondary' },
  { id: 'grade_11', labelAr: 'الصف الثاني الثانوي', labelEn: 'Grade 11 / Year 12 (AS / IB DP1)', stageGroup: 'secondary' },
  { id: 'grade_12', labelAr: 'الصف الثالث الثانوي (قبل الجامعة)', labelEn: 'Grade 12 / Year 13 (A-Level / IB DP2 / Senior)', stageGroup: 'secondary' },
];

export const STAGE_GROUP_LABELS_AR: Record<YearOfStudyOption['stageGroup'], string> = {
  primary: 'المرحلة الابتدائية (3 - 6 ابتدائي)',
  preparatory: 'المرحلة الإعدادية / المتوسطة',
  secondary: 'المرحلة الثانوية (حتى قبل الجامعة)',
};

export interface AuthUserAccount {
  id: string;
  name: string;
  nameNormalized: string;
  yearOfBirth: number;
  studySystem: string;
  studySystemLabel: string;
  customStudySystem?: string;
  yearOfStudy: string;
  yearOfStudyLabel: string;
  passwordHash: string;
  passwordSalt: string;
  subjectsInitialized: boolean;
  discoveredWithFallback?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AuthSession =
  | { mode: 'user'; userId: string; loggedInAt: string }
  | { mode: 'guest'; loggedInAt: string };

export interface DiscoveredSubjectPayload {
  id: string;
  nameAr: string;
  nameEn: string;
  description: string;
  branches?: string[];
  isStrictArabic?: boolean;
}

export interface DiscoverSubjectsApiResponse {
  ok: boolean;
  subjects: DiscoveredSubjectPayload[];
  fallbackUsed: boolean;
  source?: 'web_search' | 'direct_ai' | 'preset';
  model?: string;
  reason?: string;
  error?: string;
}

export function normalizeAuthName(name: string): string {
  return (name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .toLowerCase();
}

export function extractFirstNameForGreeting(fullName: string): string {
  const clean = (fullName || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '';
  return clean.split(' ')[0].slice(0, 32);
}

/**
 * Generates a warm, natural, occasional student-name personalization rule for AI prompts.
 * - Returns '' when studentName is empty (e.g., Guest Mode).
 * - In strict Arabic-only subjects, strips any Latin characters so the zero-foreign rule is NEVER breached.
 */
export function buildStudentNamePersonalizationRule(
  studentName: string | undefined,
  strictArabic = false,
  englishMode = false
): string {
  const first = extractFirstNameForGreeting(studentName || '');
  if (!first) return '';

  if (strictArabic) {
    const arabicOnlyName = first
      .replace(/[A-Za-z0-9_'"`()\[\]{}<>/\\|~@#$%^&*+=.:;?!,-]+/g, '')
      .trim();
    if (!arabicOnlyName) return '';
    return `ملاحظة تواصل شخصي دافئ: اسم الطالب هو «${arabicOnlyName}». نادِ الطالب باسمه بلطف وبشكل طبيعي من حين لآخر فقط (مثلاً في بداية الشرح أو عند التشجيع أو توضيح نقطة مهمة)، وممنوع تكرار اسمه في كل جملة أو فقرة. التزم التزاماً مطلقاً بالعامية المصرية الخالصة بدون أي كلمات إنجليزية أو حروف لاتينية.`;
  }

  if (englishMode) {
    return `Personalization note: The student's first name is "${first}". Use it warmly and sparingly (e.g., in the greeting, an encouraging tip, or a key takeaway) without repeating it in every sentence.`;
  }

  return `ملاحظة تواصل شخصي دافئ: اسم الطالب هو «${first}». نادِ الطالب باسمه بلطف وبشكل طبيعي من حين لآخر فقط (مثلاً في الترحيب أو التشجيع أو عند توضيح فكرة مهمة)، وممنوع تماماً تكرار اسمه في كل جملة حتى يبدو الحوار طبيعياً وودوداً.`;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generatePasswordSalt(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const arr = new Uint8Array(16);
    globalThis.crypto.getRandomValues(arr);
    return bytesToHex(arr);
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 18)}`;
}

export async function hashPasswordWithSalt(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (
    typeof globalThis.crypto !== 'undefined' &&
    globalThis.crypto.subtle &&
    typeof TextEncoder !== 'undefined'
  ) {
    const encoded = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return bytesToHex(new Uint8Array(digest));
  }
  // Deterministic fallback hash only for environments without Web Crypto Subtle
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function verifyPasswordWithSalt(
  password: string,
  salt: string,
  expectedHash: string
): Promise<boolean> {
  const actual = await hashPasswordWithSalt(password, salt);
  if (actual.length !== expectedHash.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i += 1) {
    diff |= actual.charCodeAt(i) ^ expectedHash.charCodeAt(i);
  }
  return diff === 0;
}

export function loadAuthUsers(): AuthUserAccount[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(AUTH_USERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (u): u is AuthUserAccount =>
        Boolean(u) &&
        typeof u === 'object' &&
        typeof u.id === 'string' &&
        typeof u.name === 'string' &&
        typeof u.passwordHash === 'string' &&
        typeof u.passwordSalt === 'string'
    );
  } catch {
    return [];
  }
}

export function saveAuthUsers(users: AuthUserAccount[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(AUTH_USERS_STORAGE_KEY, JSON.stringify(users));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadAuthSession(): AuthSession | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.mode === 'guest') {
      return {
        mode: 'guest',
        loggedInAt: typeof parsed.loggedInAt === 'string' ? parsed.loggedInAt : new Date().toISOString(),
      };
    }
    if (parsed.mode === 'user' && typeof parsed.userId === 'string' && parsed.userId.trim()) {
      return {
        mode: 'user',
        userId: parsed.userId,
        loggedInAt: typeof parsed.loggedInAt === 'string' ? parsed.loggedInAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAuthSession(session: AuthSession | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (!session) {
      window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function validateSignUpInput(input: {
  name: string;
  yearOfBirth: string;
  studySystem: string;
  customStudySystem?: string;
  yearOfStudy: string;
  password: string;
}): { ok: true; yearOfBirthNum: number } | { ok: false; message: string } {
  const cleanName = (input.name || '').trim();
  if (cleanName.length < 2) {
    return { ok: false, message: 'من فضلك اكتب اسمك (حرفين على الأقل).' };
  }
  const yob = Number.parseInt((input.yearOfBirth || '').trim(), 10);
  const currentYear = new Date().getFullYear();
  if (!Number.isFinite(yob) || yob < 1950 || yob > currentYear - 4) {
    return {
      ok: false,
      message: `يرجى إدخال سنة ميلاد صحيحة (بين 1950 و ${currentYear - 4}).`,
    };
  }
  if (!input.studySystem || !input.studySystem.trim()) {
    return { ok: false, message: 'يرجى اختيار النظام الدراسي.' };
  }
  if (input.studySystem === 'other' && !(input.customStudySystem || '').trim()) {
    return { ok: false, message: 'يرجى كتابة اسم النظام الدراسي أو الدولة.' };
  }
  if (!input.yearOfStudy || !input.yearOfStudy.trim()) {
    return { ok: false, message: 'يرجى اختيار السنة الدراسية.' };
  }
  if ((input.password || '').length < 6) {
    return { ok: false, message: 'كلمة المرور يجب أن تكون 6 أحرف أو أرقام على الأقل.' };
  }
  return { ok: true, yearOfBirthNum: yob };
}

export function mapDiscoveredSubjectsToSubjectData(
  items: DiscoveredSubjectPayload[]
): SubjectData[] {
  const now = Date.now();
  return items
    .filter((item) => item && typeof item.id === 'string' && (item.nameAr || item.nameEn))
    .map((item, sIdx) => {
      const branches = Array.isArray(item.branches)
        ? item.branches
            .map((b) => (typeof b === 'string' ? b.trim() : ''))
            .filter(Boolean)
            .map((branchTitle, bIdx) => ({
              id: `branch_${now}_${sIdx}_${bIdx}`,
              title: branchTitle,
              lessons: [],
              subBranches: [],
            }))
        : [];
      return {
        id: item.id,
        nameAr: (item.nameAr || item.nameEn).trim(),
        nameEn: (item.nameEn || item.nameAr).trim(),
        description: (item.description || '').trim(),
        branches,
        isStrictArabic: item.isStrictArabic === true,
      };
    });
}

export function getStudySystemOption(systemId: string): StudySystemOption | undefined {
  return (
    STUDY_SYSTEM_OPTIONS.find((opt) => opt.id === systemId) ||
    LEGACY_STUDY_SYSTEM_ALIASES[systemId]
  );
}

export function getYearOfStudyOption(yearId: string): YearOfStudyOption | undefined {
  return YEAR_OF_STUDY_OPTIONS.find((opt) => opt.id === yearId);
}

export function buildDiscoveryFallbackNotice(
  studySystemLabel: string,
  yearOfStudyLabel?: string
): string {
  const label = yearOfStudyLabel
    ? `${studySystemLabel} · ${yearOfStudyLabel}`
    : studySystemLabel;
  return `تعذر جلب مواد «${label}» تلقائياً، تم تحميل القائمة الافتراضية — يمكنك تعديلها أو إعادة المحاولة.`;
}

export async function discoverOfficialSubjectsFromApi(params: {
  studySystem: string;
  customStudySystem?: string;
  yearOfStudy: string;
  preferredModel?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<DiscoverSubjectsApiResponse> {
  const sysOpt = getStudySystemOption(params.studySystem);
  const yearOpt = getYearOfStudyOption(params.yearOfStudy);

  const studySystemLabel =
    params.studySystem === 'other' && params.customStudySystem?.trim()
      ? params.customStudySystem.trim()
      : sysOpt?.labelAr || params.studySystem;
  const yearOfStudyLabel = yearOpt?.labelAr || params.yearOfStudy;

  const studySystemQuery =
    params.studySystem === 'other' && params.customStudySystem?.trim()
      ? params.customStudySystem.trim()
      : sysOpt
        ? sysOpt.queryName
        : params.studySystem;

  const yearOfStudyQuery = yearOpt
    ? `${yearOpt.labelAr} (${yearOpt.labelEn})`
    : params.yearOfStudy;

  const fetchImpl = params.fetchFn || fetch;
  const timeoutMs =
    typeof params.timeoutMs === 'number' && params.timeoutMs > 0
      ? params.timeoutMs
      : 95_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const requestPayload = {
    studySystem: studySystemQuery,
    customStudySystem: params.customStudySystem?.trim() || undefined,
    yearOfStudy: yearOfStudyQuery,
    ...(params.preferredModel?.trim() ? { preferredModel: params.preferredModel.trim() } : {}),
  };
  console.log('[curriculumDiscovery] Fetching official subjects:', requestPayload);

  try {
    const resp = await fetchImpl('/api/curriculum/discover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestPayload),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const errData = (await resp.json().catch(() => null)) as { error?: unknown } | null;
      const errText =
        typeof errData?.error === 'string' && errData.error.trim()
          ? errData.error.trim()
          : `HTTP ${resp.status}`;
      console.warn('[curriculumDiscovery] API HTTP failure:', resp.status, errText);
      return {
        ok: false,
        subjects: [],
        fallbackUsed: true,
        reason: `http_${resp.status}`,
        error: `${buildDiscoveryFallbackNotice(studySystemLabel, yearOfStudyLabel)} (${errText})`,
      };
    }

    const data = (await resp.json().catch(() => null)) as DiscoverSubjectsApiResponse | null;
    console.log('[curriculumDiscovery] API response:', data);
    console.log('[curriculumDiscovery] Parsed subjects:', data?.subjects ?? []);

    if (
      !data ||
      data.ok !== true ||
      !Array.isArray(data.subjects) ||
      data.subjects.length < 3
    ) {
      const reason = data?.reason || 'invalid_or_empty_result';
      console.warn('[curriculumDiscovery] Falling back to defaults:', {
        reason,
        error: data?.error,
        count: Array.isArray(data?.subjects) ? data.subjects.length : 0,
      });
      return {
        ok: false,
        subjects: [],
        fallbackUsed: true,
        reason,
        error:
          data?.error ||
          `${buildDiscoveryFallbackNotice(studySystemLabel, yearOfStudyLabel)} (${reason})`,
      };
    }

    return {
      ok: true,
      subjects: data.subjects,
      fallbackUsed: Boolean(data.fallbackUsed),
      source: data.source || (data.fallbackUsed ? 'preset' : 'web_search'),
      model: data.model,
      reason: data.reason,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[curriculumDiscovery] Fetch exception:', {
      reason: isAbort ? 'timeout' : 'network_error',
      error: message,
    });
    return {
      ok: false,
      subjects: [],
      fallbackUsed: true,
      reason: isAbort ? 'timeout' : 'network_error',
      error: isAbort
        ? `${buildDiscoveryFallbackNotice(studySystemLabel, yearOfStudyLabel)} (انتهت مهلة الاتصال)`
        : `${buildDiscoveryFallbackNotice(studySystemLabel, yearOfStudyLabel)} (${message || 'network_error'})`,
    };
  } finally {
    clearTimeout(timer);
  }
}
