/**
 * 나라·도시 사전. 여행 만들기 자동 완성, 세계지도 색칠(ISO 숫자 코드), 시간대 기본값에 써요.
 * 사전에 없는 곳도 직접 입력할 수 있어요 (그때는 지도 색칠만 빠져요).
 */

export interface CountryEntry {
  /** ISO 3166-1 숫자 코드 (세계지도 데이터 id) */
  code: string;
  ko: string;
  en: string;
}

export const COUNTRIES: readonly CountryEntry[] = [
  { code: '410', ko: '한국', en: 'South Korea' },
  { code: '392', ko: '일본', en: 'Japan' },
  { code: '156', ko: '중국', en: 'China' },
  { code: '158', ko: '대만', en: 'Taiwan' },
  { code: '344', ko: '홍콩', en: 'Hong Kong' },
  { code: '704', ko: '베트남', en: 'Vietnam' },
  { code: '764', ko: '태국', en: 'Thailand' },
  { code: '702', ko: '싱가포르', en: 'Singapore' },
  { code: '458', ko: '말레이시아', en: 'Malaysia' },
  { code: '360', ko: '인도네시아', en: 'Indonesia' },
  { code: '608', ko: '필리핀', en: 'Philippines' },
  { code: '356', ko: '인도', en: 'India' },
  { code: '496', ko: '몽골', en: 'Mongolia' },
  { code: '250', ko: '프랑스', en: 'France' },
  { code: '380', ko: '이탈리아', en: 'Italy' },
  { code: '724', ko: '스페인', en: 'Spain' },
  { code: '620', ko: '포르투갈', en: 'Portugal' },
  { code: '826', ko: '영국', en: 'United Kingdom' },
  { code: '372', ko: '아일랜드', en: 'Ireland' },
  { code: '276', ko: '독일', en: 'Germany' },
  { code: '528', ko: '네덜란드', en: 'Netherlands' },
  { code: '056', ko: '벨기에', en: 'Belgium' },
  { code: '756', ko: '스위스', en: 'Switzerland' },
  { code: '040', ko: '오스트리아', en: 'Austria' },
  { code: '203', ko: '체코', en: 'Czechia' },
  { code: '348', ko: '헝가리', en: 'Hungary' },
  { code: '616', ko: '폴란드', en: 'Poland' },
  { code: '191', ko: '크로아티아', en: 'Croatia' },
  { code: '300', ko: '그리스', en: 'Greece' },
  { code: '792', ko: '튀르키예', en: 'Türkiye' },
  { code: '208', ko: '덴마크', en: 'Denmark' },
  { code: '578', ko: '노르웨이', en: 'Norway' },
  { code: '752', ko: '스웨덴', en: 'Sweden' },
  { code: '246', ko: '핀란드', en: 'Finland' },
  { code: '352', ko: '아이슬란드', en: 'Iceland' },
  { code: '840', ko: '미국', en: 'United States' },
  { code: '124', ko: '캐나다', en: 'Canada' },
  { code: '484', ko: '멕시코', en: 'Mexico' },
  { code: '604', ko: '페루', en: 'Peru' },
  { code: '076', ko: '브라질', en: 'Brazil' },
  { code: '032', ko: '아르헨티나', en: 'Argentina' },
  { code: '152', ko: '칠레', en: 'Chile' },
  { code: '036', ko: '호주', en: 'Australia' },
  { code: '554', ko: '뉴질랜드', en: 'New Zealand' },
  { code: '784', ko: '아랍에미리트', en: 'United Arab Emirates' },
  { code: '818', ko: '이집트', en: 'Egypt' },
  { code: '504', ko: '모로코', en: 'Morocco' },
  { code: '710', ko: '남아프리카공화국', en: 'South Africa' },
  { code: '404', ko: '케냐', en: 'Kenya' },
  { code: '834', ko: '탄자니아', en: 'Tanzania' },
  { code: '446', ko: '마카오', en: 'Macau' },
  { code: '860', ko: '우즈베키스탄', en: 'Uzbekistan' },
  { code: '398', ko: '카자흐스탄', en: 'Kazakhstan' },
  { code: '580', ko: '북마리아나 제도', en: 'Northern Mariana Islands' },
  { code: '316', ko: '괌', en: 'Guam' },
];

export interface CityEntry {
  ko: string;
  en: string;
  countryCode: string;
  lat: number;
  lng: number;
  timezone: string;
}

export const CITIES: readonly CityEntry[] = [
  { ko: '서울', en: 'Seoul', countryCode: '410', lat: 37.5665, lng: 126.978, timezone: 'Asia/Seoul' },
  { ko: '부산', en: 'Busan', countryCode: '410', lat: 35.1796, lng: 129.0756, timezone: 'Asia/Seoul' },
  { ko: '제주', en: 'Jeju', countryCode: '410', lat: 33.4996, lng: 126.5312, timezone: 'Asia/Seoul' },
  { ko: '강릉', en: 'Gangneung', countryCode: '410', lat: 37.7519, lng: 128.8761, timezone: 'Asia/Seoul' },
  { ko: '경주', en: 'Gyeongju', countryCode: '410', lat: 35.8562, lng: 129.2247, timezone: 'Asia/Seoul' },
  { ko: '교토', en: 'Kyoto', countryCode: '392', lat: 35.0116, lng: 135.7681, timezone: 'Asia/Tokyo' },
  { ko: '도쿄', en: 'Tokyo', countryCode: '392', lat: 35.6762, lng: 139.6503, timezone: 'Asia/Tokyo' },
  { ko: '오사카', en: 'Osaka', countryCode: '392', lat: 34.6937, lng: 135.5023, timezone: 'Asia/Tokyo' },
  { ko: '후쿠오카', en: 'Fukuoka', countryCode: '392', lat: 33.5902, lng: 130.4017, timezone: 'Asia/Tokyo' },
  { ko: '삿포로', en: 'Sapporo', countryCode: '392', lat: 43.0618, lng: 141.3545, timezone: 'Asia/Tokyo' },
  { ko: '오키나와', en: 'Okinawa', countryCode: '392', lat: 26.2124, lng: 127.6809, timezone: 'Asia/Tokyo' },
  { ko: '타이베이', en: 'Taipei', countryCode: '158', lat: 25.033, lng: 121.5654, timezone: 'Asia/Taipei' },
  { ko: '홍콩', en: 'Hong Kong', countryCode: '344', lat: 22.3193, lng: 114.1694, timezone: 'Asia/Hong_Kong' },
  { ko: '상하이', en: 'Shanghai', countryCode: '156', lat: 31.2304, lng: 121.4737, timezone: 'Asia/Shanghai' },
  { ko: '다낭', en: 'Da Nang', countryCode: '704', lat: 16.0544, lng: 108.2022, timezone: 'Asia/Ho_Chi_Minh' },
  { ko: '하노이', en: 'Hanoi', countryCode: '704', lat: 21.0278, lng: 105.8342, timezone: 'Asia/Ho_Chi_Minh' },
  { ko: '방콕', en: 'Bangkok', countryCode: '764', lat: 13.7563, lng: 100.5018, timezone: 'Asia/Bangkok' },
  { ko: '치앙마이', en: 'Chiang Mai', countryCode: '764', lat: 18.7883, lng: 98.9853, timezone: 'Asia/Bangkok' },
  { ko: '싱가포르', en: 'Singapore', countryCode: '702', lat: 1.3521, lng: 103.8198, timezone: 'Asia/Singapore' },
  { ko: '발리', en: 'Bali', countryCode: '360', lat: -8.4095, lng: 115.1889, timezone: 'Asia/Makassar' },
  { ko: '세부', en: 'Cebu', countryCode: '608', lat: 10.3157, lng: 123.8854, timezone: 'Asia/Manila' },
  { ko: '파리', en: 'Paris', countryCode: '250', lat: 48.8566, lng: 2.3522, timezone: 'Europe/Paris' },
  { ko: '니스', en: 'Nice', countryCode: '250', lat: 43.7102, lng: 7.262, timezone: 'Europe/Paris' },
  { ko: '로마', en: 'Rome', countryCode: '380', lat: 41.9028, lng: 12.4964, timezone: 'Europe/Rome' },
  { ko: '밀라노', en: 'Milan', countryCode: '380', lat: 45.4642, lng: 9.19, timezone: 'Europe/Rome' },
  { ko: '피렌체', en: 'Florence', countryCode: '380', lat: 43.7696, lng: 11.2558, timezone: 'Europe/Rome' },
  { ko: '베네치아', en: 'Venice', countryCode: '380', lat: 45.4408, lng: 12.3155, timezone: 'Europe/Rome' },
  { ko: '바르셀로나', en: 'Barcelona', countryCode: '724', lat: 41.3874, lng: 2.1686, timezone: 'Europe/Madrid' },
  { ko: '마드리드', en: 'Madrid', countryCode: '724', lat: 40.4168, lng: -3.7038, timezone: 'Europe/Madrid' },
  { ko: '리스본', en: 'Lisbon', countryCode: '620', lat: 38.7223, lng: -9.1393, timezone: 'Europe/Lisbon' },
  { ko: '포르투', en: 'Porto', countryCode: '620', lat: 41.1579, lng: -8.6291, timezone: 'Europe/Lisbon' },
  { ko: '런던', en: 'London', countryCode: '826', lat: 51.5072, lng: -0.1276, timezone: 'Europe/London' },
  { ko: '에든버러', en: 'Edinburgh', countryCode: '826', lat: 55.9533, lng: -3.1883, timezone: 'Europe/London' },
  { ko: '베를린', en: 'Berlin', countryCode: '276', lat: 52.52, lng: 13.405, timezone: 'Europe/Berlin' },
  { ko: '뮌헨', en: 'Munich', countryCode: '276', lat: 48.1351, lng: 11.582, timezone: 'Europe/Berlin' },
  { ko: '암스테르담', en: 'Amsterdam', countryCode: '528', lat: 52.3676, lng: 4.9041, timezone: 'Europe/Amsterdam' },
  { ko: '취리히', en: 'Zurich', countryCode: '756', lat: 47.3769, lng: 8.5417, timezone: 'Europe/Zurich' },
  { ko: '인터라켄', en: 'Interlaken', countryCode: '756', lat: 46.6863, lng: 7.8632, timezone: 'Europe/Zurich' },
  { ko: '빈', en: 'Vienna', countryCode: '040', lat: 48.2082, lng: 16.3738, timezone: 'Europe/Vienna' },
  { ko: '프라하', en: 'Prague', countryCode: '203', lat: 50.0755, lng: 14.4378, timezone: 'Europe/Prague' },
  { ko: '부다페스트', en: 'Budapest', countryCode: '348', lat: 47.4979, lng: 19.0402, timezone: 'Europe/Budapest' },
  { ko: '두브로브니크', en: 'Dubrovnik', countryCode: '191', lat: 42.6507, lng: 18.0944, timezone: 'Europe/Zagreb' },
  { ko: '아테네', en: 'Athens', countryCode: '300', lat: 37.9838, lng: 23.7275, timezone: 'Europe/Athens' },
  { ko: '산토리니', en: 'Santorini', countryCode: '300', lat: 36.3932, lng: 25.4615, timezone: 'Europe/Athens' },
  { ko: '이스탄불', en: 'Istanbul', countryCode: '792', lat: 41.0082, lng: 28.9784, timezone: 'Europe/Istanbul' },
  { ko: '코펜하겐', en: 'Copenhagen', countryCode: '208', lat: 55.6761, lng: 12.5683, timezone: 'Europe/Copenhagen' },
  { ko: '레이캬비크', en: 'Reykjavik', countryCode: '352', lat: 64.1466, lng: -21.9426, timezone: 'Atlantic/Reykjavik' },
  { ko: '뉴욕', en: 'New York', countryCode: '840', lat: 40.7128, lng: -74.006, timezone: 'America/New_York' },
  { ko: '로스앤젤레스', en: 'Los Angeles', countryCode: '840', lat: 34.0522, lng: -118.2437, timezone: 'America/Los_Angeles' },
  { ko: '샌프란시스코', en: 'San Francisco', countryCode: '840', lat: 37.7749, lng: -122.4194, timezone: 'America/Los_Angeles' },
  { ko: '하와이', en: 'Hawaii', countryCode: '840', lat: 21.3069, lng: -157.8583, timezone: 'Pacific/Honolulu' },
  { ko: '밴쿠버', en: 'Vancouver', countryCode: '124', lat: 49.2827, lng: -123.1207, timezone: 'America/Vancouver' },
  { ko: '칸쿤', en: 'Cancun', countryCode: '484', lat: 21.1619, lng: -86.8515, timezone: 'America/Cancun' },
  { ko: '시드니', en: 'Sydney', countryCode: '036', lat: -33.8688, lng: 151.2093, timezone: 'Australia/Sydney' },
  { ko: '멜버른', en: 'Melbourne', countryCode: '036', lat: -37.8136, lng: 144.9631, timezone: 'Australia/Melbourne' },
  { ko: '오클랜드', en: 'Auckland', countryCode: '554', lat: -36.8509, lng: 174.7645, timezone: 'Pacific/Auckland' },
  { ko: '두바이', en: 'Dubai', countryCode: '784', lat: 25.2048, lng: 55.2708, timezone: 'Asia/Dubai' },
  { ko: '카이로', en: 'Cairo', countryCode: '818', lat: 30.0444, lng: 31.2357, timezone: 'Africa/Cairo' },
  { ko: '마라케시', en: 'Marrakesh', countryCode: '504', lat: 31.6295, lng: -7.9811, timezone: 'Africa/Casablanca' },
  // 탐색 월별 추천(monthlyPicks.json)에 나오는 도시
  { ko: '가오슝', en: 'Kaohsiung', countryCode: '158', lat: 22.6273, lng: 120.3014, timezone: 'Asia/Taipei' },
  { ko: '오키나와', en: 'Okinawa', countryCode: '392', lat: 26.2124, lng: 127.6809, timezone: 'Asia/Tokyo' },
  { ko: '푸꾸옥', en: 'Phu Quoc', countryCode: '704', lat: 10.2233, lng: 103.9586, timezone: 'Asia/Ho_Chi_Minh' },
  { ko: '나트랑', en: 'Nha Trang', countryCode: '704', lat: 12.2388, lng: 109.1967, timezone: 'Asia/Ho_Chi_Minh' },
  { ko: '마카오', en: 'Macau', countryCode: '446', lat: 22.1987, lng: 113.5439, timezone: 'Asia/Macau' },
  { ko: '창원', en: 'Changwon', countryCode: '410', lat: 35.2281, lng: 128.6811, timezone: 'Asia/Seoul' },
  { ko: '속초', en: 'Sokcho', countryCode: '410', lat: 38.207, lng: 128.5918, timezone: 'Asia/Seoul' },
  { ko: '사마르칸트', en: 'Samarkand', countryCode: '860', lat: 39.6542, lng: 66.9597, timezone: 'Asia/Samarkand' },
  { ko: '알마티', en: 'Almaty', countryCode: '398', lat: 43.2389, lng: 76.8897, timezone: 'Asia/Almaty' },
  { ko: '울란바토르', en: 'Ulaanbaatar', countryCode: '496', lat: 47.8864, lng: 106.9057, timezone: 'Asia/Ulaanbaatar' },
  { ko: '칭다오', en: 'Qingdao', countryCode: '156', lat: 36.0671, lng: 120.3826, timezone: 'Asia/Shanghai' },
  { ko: '베이징', en: 'Beijing', countryCode: '156', lat: 39.9042, lng: 116.4074, timezone: 'Asia/Shanghai' },
  { ko: '장자제', en: 'Zhangjiajie', countryCode: '156', lat: 29.117, lng: 110.479, timezone: 'Asia/Shanghai' },
  { ko: '밴프', en: 'Banff', countryCode: '124', lat: 51.1784, lng: -115.5708, timezone: 'America/Edmonton' },
  { ko: '퀸스타운', en: 'Queenstown', countryCode: '554', lat: -45.0312, lng: 168.6626, timezone: 'Pacific/Auckland' },
  { ko: '사이판', en: 'Saipan', countryCode: '580', lat: 15.1833, lng: 145.75, timezone: 'Pacific/Saipan' },
  { ko: '막탄', en: 'Mactan (Cebu)', countryCode: '608', lat: 10.3103, lng: 123.9494, timezone: 'Asia/Manila' },
  { ko: '보홀', en: 'Bohol', countryCode: '608', lat: 9.579, lng: 123.745, timezone: 'Asia/Manila' },
  { ko: '트롬쇠', en: 'Tromsø', countryCode: '578', lat: 69.6496, lng: 18.956, timezone: 'Europe/Oslo' },
  { ko: '베르겐', en: 'Bergen', countryCode: '578', lat: 60.3913, lng: 5.3221, timezone: 'Europe/Oslo' },
  { ko: '코타키나발루', en: 'Kota Kinabalu', countryCode: '458', lat: 5.9804, lng: 116.0735, timezone: 'Asia/Kuching' },
  { ko: '푸껫', en: 'Phuket', countryCode: '764', lat: 7.8804, lng: 98.3923, timezone: 'Asia/Bangkok' },
  { ko: '괌', en: 'Guam', countryCode: '316', lat: 13.4443, lng: 144.7937, timezone: 'Pacific/Guam' },
  { ko: '퀘벡시티', en: 'Quebec City', countryCode: '124', lat: 46.8139, lng: -71.208, timezone: 'America/Toronto' },
  { ko: '하얼빈', en: 'Harbin', countryCode: '156', lat: 45.7576, lng: 126.6409, timezone: 'Asia/Shanghai' },
  { ko: '호놀룰루', en: 'Honolulu', countryCode: '840', lat: 21.3069, lng: -157.8583, timezone: 'Pacific/Honolulu' },
];

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, '');

export function findCountry(query: string): CountryEntry | undefined {
  const key = normalize(query);
  if (!key) return undefined;
  return COUNTRIES.find((country) => normalize(country.ko) === key || normalize(country.en) === key || country.code === key);
}

export function countryByCode(code: string): CountryEntry | undefined {
  return COUNTRIES.find((country) => country.code === code);
}

export function findCity(query: string): CityEntry | undefined {
  const key = normalize(query);
  if (!key) return undefined;
  return CITIES.find((city) => normalize(city.ko) === key || normalize(city.en) === key);
}

export function searchCities(query: string, limit = 6): CityEntry[] {
  const key = normalize(query);
  if (!key) return [];
  const starts = CITIES.filter((city) => normalize(city.ko).startsWith(key) || normalize(city.en).startsWith(key));
  const contains = CITIES.filter((city) => !starts.includes(city) && (normalize(city.ko).includes(key) || normalize(city.en).includes(key)));
  return [...starts, ...contains].slice(0, limit);
}

/** 도시 이름으로 목적지 정보를 채워요. 사전에 없으면 입력값 그대로. */
export function resolveDestination(city: string, country = ''): { city: string; country: string; countryCode: string; lat?: number; lng?: number; timezone?: string } {
  const entry = findCity(city);
  if (entry) {
    return { city: entry.ko, country: countryByCode(entry.countryCode)?.ko ?? country, countryCode: entry.countryCode, lat: entry.lat, lng: entry.lng, timezone: entry.timezone };
  }
  const countryEntry = findCountry(country);
  return { city: city.trim(), country: countryEntry?.ko ?? country.trim(), countryCode: countryEntry?.code ?? '' };
}

/** ISO 숫자 코드 → 두 글자 코드(국기 이모지용). 사전(COUNTRIES)에 있는 나라만 */
const ALPHA2: Readonly<Record<string, string>> = {
  '410': 'KR',
  '392': 'JP',
  '156': 'CN',
  '158': 'TW',
  '344': 'HK',
  '704': 'VN',
  '764': 'TH',
  '702': 'SG',
  '458': 'MY',
  '360': 'ID',
  '608': 'PH',
  '356': 'IN',
  '496': 'MN',
  '250': 'FR',
  '380': 'IT',
  '724': 'ES',
  '620': 'PT',
  '826': 'GB',
  '372': 'IE',
  '276': 'DE',
  '528': 'NL',
  '056': 'BE',
  '756': 'CH',
  '040': 'AT',
  '203': 'CZ',
  '348': 'HU',
  '616': 'PL',
  '191': 'HR',
  '300': 'GR',
  '792': 'TR',
  '208': 'DK',
  '578': 'NO',
  '752': 'SE',
  '246': 'FI',
  '352': 'IS',
  '840': 'US',
  '124': 'CA',
  '484': 'MX',
  '604': 'PE',
  '076': 'BR',
  '032': 'AR',
  '152': 'CL',
  '036': 'AU',
  '554': 'NZ',
  '784': 'AE',
  '818': 'EG',
  '504': 'MA',
  '710': 'ZA',
  '404': 'KE',
  '834': 'TZ',
  '446': 'MO',
  '860': 'UZ',
  '398': 'KZ',
  '580': 'MP',
  '316': 'GU',
};

/** 나라 국기 이모지(🇫🇷). 사전에 없는 나라는 빈 문자열이라 이름만 보여요 */
export function flagEmoji(code: string | undefined): string {
  const alpha = code ? ALPHA2[code] : undefined;
  if (!alpha) return '';
  return String.fromCodePoint(...[...alpha].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}
