/**
 * 나라 → 그 나라에서 쓰는 말(현지어) 사전. 계획의 "현지어로" 번역이 목표 언어를 고르는 데 써요.
 * `countries.ts`의 모든 나라가 여기 있어야 해요(테스트가 확인). 사전에 없는 나라는 영어만 제안해요.
 *
 * - `code`: 화면의 `lang` 속성과 저장값(`Place.local.lang`)에 쓰는 BCP 47 코드.
 * - `google`: translate.google.com `sl`/`tl` 값. `papago`: papago.naver.com `sk`/`tk` 값 (Papago가 지원하는 언어만 — 없으면 Papago 버튼을 숨겨요).
 *   Papago 지원 언어는 공식 목록을 직접 확인하지 못해 확실한 것만 적었어요(docs/research/translation-providers.md §5).
 */
import { countryByCode, findCountry } from './countries';

export interface LanguageInfo {
  code: string;
  /** 한국어 이름 ("일본어") */
  ko: string;
  /** 그 말로 쓴 이름 ("日本語") */
  native: string;
  google: string;
  papago?: string;
}

export const LANGUAGES: Readonly<Record<string, LanguageInfo>> = {
  ko: { code: 'ko', ko: '한국어', native: '한국어', google: 'ko', papago: 'ko' },
  en: { code: 'en', ko: '영어', native: 'English', google: 'en', papago: 'en' },
  ja: { code: 'ja', ko: '일본어', native: '日本語', google: 'ja', papago: 'ja' },
  'zh-CN': { code: 'zh-CN', ko: '중국어(간체)', native: '简体中文', google: 'zh-CN', papago: 'zh-CN' },
  'zh-TW': { code: 'zh-TW', ko: '중국어(번체)', native: '繁體中文', google: 'zh-TW', papago: 'zh-TW' },
  vi: { code: 'vi', ko: '베트남어', native: 'Tiếng Việt', google: 'vi', papago: 'vi' },
  th: { code: 'th', ko: '태국어', native: 'ไทย', google: 'th', papago: 'th' },
  ms: { code: 'ms', ko: '말레이어', native: 'Bahasa Melayu', google: 'ms' },
  id: { code: 'id', ko: '인도네시아어', native: 'Bahasa Indonesia', google: 'id', papago: 'id' },
  fil: { code: 'fil', ko: '필리핀어', native: 'Filipino', google: 'tl' },
  hi: { code: 'hi', ko: '힌디어', native: 'हिन्दी', google: 'hi' },
  mn: { code: 'mn', ko: '몽골어', native: 'Монгол', google: 'mn' },
  fr: { code: 'fr', ko: '프랑스어', native: 'Français', google: 'fr', papago: 'fr' },
  it: { code: 'it', ko: '이탈리아어', native: 'Italiano', google: 'it', papago: 'it' },
  es: { code: 'es', ko: '스페인어', native: 'Español', google: 'es', papago: 'es' },
  pt: { code: 'pt', ko: '포르투갈어', native: 'Português', google: 'pt' },
  de: { code: 'de', ko: '독일어', native: 'Deutsch', google: 'de', papago: 'de' },
  nl: { code: 'nl', ko: '네덜란드어', native: 'Nederlands', google: 'nl' },
  cs: { code: 'cs', ko: '체코어', native: 'Čeština', google: 'cs' },
  hu: { code: 'hu', ko: '헝가리어', native: 'Magyar', google: 'hu' },
  pl: { code: 'pl', ko: '폴란드어', native: 'Polski', google: 'pl' },
  hr: { code: 'hr', ko: '크로아티아어', native: 'Hrvatski', google: 'hr' },
  el: { code: 'el', ko: '그리스어', native: 'Ελληνικά', google: 'el' },
  tr: { code: 'tr', ko: '튀르키예어', native: 'Türkçe', google: 'tr' },
  da: { code: 'da', ko: '덴마크어', native: 'Dansk', google: 'da' },
  no: { code: 'no', ko: '노르웨이어', native: 'Norsk', google: 'no' },
  sv: { code: 'sv', ko: '스웨덴어', native: 'Svenska', google: 'sv' },
  fi: { code: 'fi', ko: '핀란드어', native: 'Suomi', google: 'fi' },
  is: { code: 'is', ko: '아이슬란드어', native: 'Íslenska', google: 'is' },
  ar: { code: 'ar', ko: '아랍어', native: 'العربية', google: 'ar' },
  sw: { code: 'sw', ko: '스와힐리어', native: 'Kiswahili', google: 'sw' },
  ru: { code: 'ru', ko: '러시아어', native: 'Русский', google: 'ru', papago: 'ru' },
  uz: { code: 'uz', ko: '우즈베크어', native: 'Oʻzbekcha', google: 'uz' },
  kk: { code: 'kk', ko: '카자흐어', native: 'Қазақ тілі', google: 'kk' },
};

/** ISO 3166-1 숫자 코드 → 쓰는 말 (앞에 있을수록 먼저 제안해요) */
export const COUNTRY_LANGUAGES: Readonly<Record<string, readonly string[]>> = {
  '410': ['ko'],
  '392': ['ja'],
  '156': ['zh-CN'],
  '158': ['zh-TW'],
  '344': ['zh-TW', 'en'],
  '446': ['zh-TW', 'pt'],
  '860': ['uz', 'ru'],
  '398': ['kk', 'ru'],
  '580': ['en'],
  '316': ['en'],
  '704': ['vi'],
  '764': ['th'],
  '702': ['en', 'zh-CN', 'ms'],
  '458': ['ms', 'en'],
  '360': ['id'],
  '608': ['fil', 'en'],
  '356': ['hi', 'en'],
  '496': ['mn'],
  '250': ['fr'],
  '380': ['it'],
  '724': ['es'],
  '620': ['pt'],
  '826': ['en'],
  '372': ['en'],
  '276': ['de'],
  '528': ['nl'],
  '056': ['nl', 'fr', 'de'],
  '756': ['de', 'fr', 'it'],
  '040': ['de'],
  '203': ['cs'],
  '348': ['hu'],
  '616': ['pl'],
  '191': ['hr'],
  '300': ['el'],
  '792': ['tr'],
  '208': ['da'],
  '578': ['no'],
  '752': ['sv'],
  '246': ['fi'],
  '352': ['is'],
  '840': ['en'],
  '124': ['en', 'fr'],
  '484': ['es'],
  '604': ['es'],
  '076': ['pt'],
  '032': ['es'],
  '152': ['es'],
  '036': ['en'],
  '554': ['en'],
  '784': ['ar', 'en'],
  '818': ['ar'],
  '504': ['ar', 'fr'],
  '710': ['en'],
  '404': ['sw', 'en'],
  '834': ['sw', 'en'],
};

export function languageByCode(code: string): LanguageInfo | undefined {
  return LANGUAGES[code];
}

/** 목적지의 나라 코드. `countryCode`가 비어 있으면 나라 이름으로 찾아요. 모르면 ''. */
export function destinationCountryCode(destination: { country?: string; countryCode?: string } | undefined): string {
  if (!destination) return '';
  if (destination.countryCode && countryByCode(destination.countryCode)) return destination.countryCode;
  return findCountry(destination.country ?? '')?.code ?? '';
}

/**
 * 번역할 수 있는 목표 언어 목록. 그 나라 말(한국어 제외)을 앞에, 영어를 뒤에 둬요.
 * 한국이거나 나라를 모르면 영어만이에요. 항상 1개 이상이고, 첫 항목이 기본값이에요.
 */
export function translationTargets(countryCode: string): LanguageInfo[] {
  const local = (COUNTRY_LANGUAGES[countryCode] ?? []).filter((code) => code !== 'ko');
  const codes = local.includes('en') ? local : [...local, 'en'];
  return codes.map((code) => LANGUAGES[code]).filter((info): info is LanguageInfo => !!info);
}
