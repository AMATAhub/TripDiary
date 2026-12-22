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

/**
 * 이름으로만 찾는 도시 (여행지 이름 → 좌표·시간대, 자동 완성). 사진 위치에서 가까운 도시를 고를 때는 쓰지 않아요 —
 * 서울 여행 사진이 인천으로, 교토 여행이 나라로 바뀌어 보이지 않게요.
 */
export const NAMED_CITIES: readonly CityEntry[] = [
  { ko: '인천', en: 'Incheon', countryCode: '410', lat: 37.4563, lng: 126.7052, timezone: 'Asia/Seoul' },
  { ko: '수원', en: 'Suwon', countryCode: '410', lat: 37.2636, lng: 127.0286, timezone: 'Asia/Seoul' },
  { ko: '대구', en: 'Daegu', countryCode: '410', lat: 35.8714, lng: 128.6014, timezone: 'Asia/Seoul' },
  { ko: '대전', en: 'Daejeon', countryCode: '410', lat: 36.3504, lng: 127.3845, timezone: 'Asia/Seoul' },
  { ko: '광주', en: 'Gwangju', countryCode: '410', lat: 35.1595, lng: 126.8526, timezone: 'Asia/Seoul' },
  { ko: '울산', en: 'Ulsan', countryCode: '410', lat: 35.5384, lng: 129.3114, timezone: 'Asia/Seoul' },
  { ko: '여수', en: 'Yeosu', countryCode: '410', lat: 34.7604, lng: 127.6622, timezone: 'Asia/Seoul' },
  { ko: '순천', en: 'Suncheon', countryCode: '410', lat: 34.9506, lng: 127.4872, timezone: 'Asia/Seoul' },
  { ko: '전주', en: 'Jeonju', countryCode: '410', lat: 35.8242, lng: 127.148, timezone: 'Asia/Seoul' },
  { ko: '군산', en: 'Gunsan', countryCode: '410', lat: 35.9676, lng: 126.7369, timezone: 'Asia/Seoul' },
  { ko: '목포', en: 'Mokpo', countryCode: '410', lat: 34.8118, lng: 126.3922, timezone: 'Asia/Seoul' },
  { ko: '통영', en: 'Tongyeong', countryCode: '410', lat: 34.8544, lng: 128.4332, timezone: 'Asia/Seoul' },
  { ko: '거제', en: 'Geoje', countryCode: '410', lat: 34.8806, lng: 128.6211, timezone: 'Asia/Seoul' },
  { ko: '남해', en: 'Namhae', countryCode: '410', lat: 34.8376, lng: 127.8924, timezone: 'Asia/Seoul' },
  { ko: '포항', en: 'Pohang', countryCode: '410', lat: 36.019, lng: 129.3435, timezone: 'Asia/Seoul' },
  { ko: '안동', en: 'Andong', countryCode: '410', lat: 36.5684, lng: 128.7294, timezone: 'Asia/Seoul' },
  { ko: '춘천', en: 'Chuncheon', countryCode: '410', lat: 37.8813, lng: 127.7298, timezone: 'Asia/Seoul' },
  { ko: '양양', en: 'Yangyang', countryCode: '410', lat: 38.0754, lng: 128.6191, timezone: 'Asia/Seoul' },
  { ko: '평창', en: 'Pyeongchang', countryCode: '410', lat: 37.3708, lng: 128.3903, timezone: 'Asia/Seoul' },
  { ko: '태안', en: 'Taean', countryCode: '410', lat: 36.7456, lng: 126.298, timezone: 'Asia/Seoul' },
  { ko: '공주', en: 'Gongju', countryCode: '410', lat: 36.4466, lng: 127.119, timezone: 'Asia/Seoul' },
  { ko: '부여', en: 'Buyeo', countryCode: '410', lat: 36.2757, lng: 126.9098, timezone: 'Asia/Seoul' },
  { ko: '단양', en: 'Danyang', countryCode: '410', lat: 36.9845, lng: 128.3655, timezone: 'Asia/Seoul' },
  { ko: '담양', en: 'Damyang', countryCode: '410', lat: 35.3211, lng: 126.9882, timezone: 'Asia/Seoul' },
  { ko: '보성', en: 'Boseong', countryCode: '410', lat: 34.7715, lng: 127.0799, timezone: 'Asia/Seoul' },
  { ko: '가평', en: 'Gapyeong', countryCode: '410', lat: 37.8315, lng: 127.5095, timezone: 'Asia/Seoul' },
  { ko: '파주', en: 'Paju', countryCode: '410', lat: 37.7599, lng: 126.7802, timezone: 'Asia/Seoul' },
  { ko: '강화', en: 'Ganghwa', countryCode: '410', lat: 37.7466, lng: 126.4878, timezone: 'Asia/Seoul' },
  { ko: '서귀포', en: 'Seogwipo', countryCode: '410', lat: 33.2541, lng: 126.5601, timezone: 'Asia/Seoul' },
  { ko: '울릉도', en: 'Ulleungdo', countryCode: '410', lat: 37.4844, lng: 130.9057, timezone: 'Asia/Seoul' },
  { ko: '나라', en: 'Nara', countryCode: '392', lat: 34.6851, lng: 135.8048, timezone: 'Asia/Tokyo' },
  { ko: '고베', en: 'Kobe', countryCode: '392', lat: 34.6901, lng: 135.1956, timezone: 'Asia/Tokyo' },
  { ko: '나고야', en: 'Nagoya', countryCode: '392', lat: 35.1815, lng: 136.9066, timezone: 'Asia/Tokyo' },
  { ko: '히로시마', en: 'Hiroshima', countryCode: '392', lat: 34.3853, lng: 132.4553, timezone: 'Asia/Tokyo' },
  { ko: '요코하마', en: 'Yokohama', countryCode: '392', lat: 35.4437, lng: 139.638, timezone: 'Asia/Tokyo' },
  { ko: '가마쿠라', en: 'Kamakura', countryCode: '392', lat: 35.3192, lng: 139.5467, timezone: 'Asia/Tokyo' },
  { ko: '하코네', en: 'Hakone', countryCode: '392', lat: 35.2324, lng: 139.1069, timezone: 'Asia/Tokyo' },
  { ko: '닛코', en: 'Nikko', countryCode: '392', lat: 36.7199, lng: 139.6982, timezone: 'Asia/Tokyo' },
  { ko: '가나자와', en: 'Kanazawa', countryCode: '392', lat: 36.5613, lng: 136.6562, timezone: 'Asia/Tokyo' },
  { ko: '다카야마', en: 'Takayama', countryCode: '392', lat: 36.1461, lng: 137.2522, timezone: 'Asia/Tokyo' },
  { ko: '센다이', en: 'Sendai', countryCode: '392', lat: 38.2682, lng: 140.8694, timezone: 'Asia/Tokyo' },
  { ko: '하코다테', en: 'Hakodate', countryCode: '392', lat: 41.7687, lng: 140.7288, timezone: 'Asia/Tokyo' },
  { ko: '오타루', en: 'Otaru', countryCode: '392', lat: 43.1907, lng: 140.9947, timezone: 'Asia/Tokyo' },
  { ko: '비에이', en: 'Biei', countryCode: '392', lat: 43.5883, lng: 142.467, timezone: 'Asia/Tokyo' },
  { ko: '유후인', en: 'Yufuin', countryCode: '392', lat: 33.2663, lng: 131.3566, timezone: 'Asia/Tokyo' },
  { ko: '벳푸', en: 'Beppu', countryCode: '392', lat: 33.2846, lng: 131.4912, timezone: 'Asia/Tokyo' },
  { ko: '나가사키', en: 'Nagasaki', countryCode: '392', lat: 32.7503, lng: 129.8777, timezone: 'Asia/Tokyo' },
  { ko: '구마모토', en: 'Kumamoto', countryCode: '392', lat: 32.8032, lng: 130.7079, timezone: 'Asia/Tokyo' },
  { ko: '가고시마', en: 'Kagoshima', countryCode: '392', lat: 31.5966, lng: 130.5571, timezone: 'Asia/Tokyo' },
  { ko: '마쓰야마', en: 'Matsuyama', countryCode: '392', lat: 33.8392, lng: 132.7657, timezone: 'Asia/Tokyo' },
  { ko: '다카마쓰', en: 'Takamatsu', countryCode: '392', lat: 34.3428, lng: 134.0466, timezone: 'Asia/Tokyo' },
  { ko: '기타큐슈', en: 'Kitakyushu', countryCode: '392', lat: 33.8834, lng: 130.8751, timezone: 'Asia/Tokyo' },
  { ko: '이시가키', en: 'Ishigaki', countryCode: '392', lat: 24.3448, lng: 124.1572, timezone: 'Asia/Tokyo' },
  { ko: '미야코지마', en: 'Miyakojima', countryCode: '392', lat: 24.8055, lng: 125.2811, timezone: 'Asia/Tokyo' },
  { ko: '쓰시마', en: 'Tsushima', countryCode: '392', lat: 34.2028, lng: 129.2875, timezone: 'Asia/Tokyo' },
  { ko: '타이중', en: 'Taichung', countryCode: '158', lat: 24.1477, lng: 120.6736, timezone: 'Asia/Taipei' },
  { ko: '타이난', en: 'Tainan', countryCode: '158', lat: 22.9999, lng: 120.227, timezone: 'Asia/Taipei' },
  { ko: '화롄', en: 'Hualien', countryCode: '158', lat: 23.9872, lng: 121.6016, timezone: 'Asia/Taipei' },
  { ko: '시안', en: "Xi'an", countryCode: '156', lat: 34.3416, lng: 108.9398, timezone: 'Asia/Shanghai' },
  { ko: '청두', en: 'Chengdu', countryCode: '156', lat: 30.5728, lng: 104.0668, timezone: 'Asia/Shanghai' },
  { ko: '항저우', en: 'Hangzhou', countryCode: '156', lat: 30.2741, lng: 120.1551, timezone: 'Asia/Shanghai' },
  { ko: '광저우', en: 'Guangzhou', countryCode: '156', lat: 23.1291, lng: 113.2644, timezone: 'Asia/Shanghai' },
  { ko: '호찌민', en: 'Ho Chi Minh City', countryCode: '704', lat: 10.8231, lng: 106.6297, timezone: 'Asia/Ho_Chi_Minh' },
  { ko: '달랏', en: 'Da Lat', countryCode: '704', lat: 11.9404, lng: 108.4583, timezone: 'Asia/Ho_Chi_Minh' },
  { ko: '호이안', en: 'Hoi An', countryCode: '704', lat: 15.8801, lng: 108.338, timezone: 'Asia/Ho_Chi_Minh' },
  { ko: '사파', en: 'Sa Pa', countryCode: '704', lat: 22.3364, lng: 103.8438, timezone: 'Asia/Ho_Chi_Minh' },
  { ko: '하롱', en: 'Ha Long', countryCode: '704', lat: 20.9517, lng: 107.0748, timezone: 'Asia/Ho_Chi_Minh' },
  { ko: '파타야', en: 'Pattaya', countryCode: '764', lat: 12.9236, lng: 100.8825, timezone: 'Asia/Bangkok' },
  { ko: '끄라비', en: 'Krabi', countryCode: '764', lat: 8.0863, lng: 98.9063, timezone: 'Asia/Bangkok' },
  { ko: '코사무이', en: 'Koh Samui', countryCode: '764', lat: 9.512, lng: 100.0136, timezone: 'Asia/Bangkok' },
  { ko: '빠이', en: 'Pai', countryCode: '764', lat: 19.3583, lng: 98.4418, timezone: 'Asia/Bangkok' },
  { ko: '우붓', en: 'Ubud', countryCode: '360', lat: -8.5069, lng: 115.2625, timezone: 'Asia/Makassar' },
  { ko: '자카르타', en: 'Jakarta', countryCode: '360', lat: -6.2088, lng: 106.8456, timezone: 'Asia/Jakarta' },
  { ko: '족자카르타', en: 'Yogyakarta', countryCode: '360', lat: -7.7956, lng: 110.3695, timezone: 'Asia/Jakarta' },
  { ko: '마닐라', en: 'Manila', countryCode: '608', lat: 14.5995, lng: 120.9842, timezone: 'Asia/Manila' },
  { ko: '보라카이', en: 'Boracay', countryCode: '608', lat: 11.9674, lng: 121.9248, timezone: 'Asia/Manila' },
  { ko: '쿠알라룸푸르', en: 'Kuala Lumpur', countryCode: '458', lat: 3.139, lng: 101.6869, timezone: 'Asia/Kuala_Lumpur' },
  { ko: '페낭', en: 'Penang', countryCode: '458', lat: 5.4141, lng: 100.3288, timezone: 'Asia/Kuala_Lumpur' },
  { ko: '리옹', en: 'Lyon', countryCode: '250', lat: 45.764, lng: 4.8357, timezone: 'Europe/Paris' },
  { ko: '스트라스부르', en: 'Strasbourg', countryCode: '250', lat: 48.5734, lng: 7.7521, timezone: 'Europe/Paris' },
  { ko: '나폴리', en: 'Naples', countryCode: '380', lat: 40.8518, lng: 14.2681, timezone: 'Europe/Rome' },
  { ko: '포지타노', en: 'Positano', countryCode: '380', lat: 40.6281, lng: 14.485, timezone: 'Europe/Rome' },
  { ko: '세비야', en: 'Seville', countryCode: '724', lat: 37.3891, lng: -5.9845, timezone: 'Europe/Madrid' },
  { ko: '그라나다', en: 'Granada', countryCode: '724', lat: 37.1773, lng: -3.5986, timezone: 'Europe/Madrid' },
  { ko: '톨레도', en: 'Toledo', countryCode: '724', lat: 39.8628, lng: -4.0273, timezone: 'Europe/Madrid' },
  { ko: '프랑크푸르트', en: 'Frankfurt', countryCode: '276', lat: 50.1109, lng: 8.6821, timezone: 'Europe/Berlin' },
  { ko: '함부르크', en: 'Hamburg', countryCode: '276', lat: 53.5511, lng: 9.9937, timezone: 'Europe/Berlin' },
  { ko: '루체른', en: 'Lucerne', countryCode: '756', lat: 47.0502, lng: 8.3093, timezone: 'Europe/Zurich' },
  { ko: '제네바', en: 'Geneva', countryCode: '756', lat: 46.2044, lng: 6.1432, timezone: 'Europe/Zurich' },
  { ko: '체르마트', en: 'Zermatt', countryCode: '756', lat: 46.0207, lng: 7.7491, timezone: 'Europe/Zurich' },
  { ko: '잘츠부르크', en: 'Salzburg', countryCode: '040', lat: 47.8095, lng: 13.055, timezone: 'Europe/Vienna' },
  { ko: '할슈타트', en: 'Hallstatt', countryCode: '040', lat: 47.5622, lng: 13.6493, timezone: 'Europe/Vienna' },
  { ko: '카파도키아', en: 'Cappadocia', countryCode: '792', lat: 38.6431, lng: 34.8289, timezone: 'Europe/Istanbul' },
  { ko: '오슬로', en: 'Oslo', countryCode: '578', lat: 59.9139, lng: 10.7522, timezone: 'Europe/Oslo' },
  { ko: '라스베이거스', en: 'Las Vegas', countryCode: '840', lat: 36.1699, lng: -115.1398, timezone: 'America/Los_Angeles' },
  { ko: '시애틀', en: 'Seattle', countryCode: '840', lat: 47.6062, lng: -122.3321, timezone: 'America/Los_Angeles' },
  { ko: '보스턴', en: 'Boston', countryCode: '840', lat: 42.3601, lng: -71.0589, timezone: 'America/New_York' },
  { ko: '시카고', en: 'Chicago', countryCode: '840', lat: 41.8781, lng: -87.6298, timezone: 'America/Chicago' },
  { ko: '토론토', en: 'Toronto', countryCode: '124', lat: 43.6532, lng: -79.3832, timezone: 'America/Toronto' },
  { ko: '브리즈번', en: 'Brisbane', countryCode: '036', lat: -27.4698, lng: 153.0251, timezone: 'Australia/Brisbane' },
  { ko: '골드코스트', en: 'Gold Coast', countryCode: '036', lat: -28.0167, lng: 153.4, timezone: 'Australia/Brisbane' },
  { ko: '케언즈', en: 'Cairns', countryCode: '036', lat: -16.9186, lng: 145.7781, timezone: 'Australia/Brisbane' },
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
  const same = (city: CityEntry) => normalize(city.ko) === key || normalize(city.en) === key;
  return CITIES.find(same) ?? NAMED_CITIES.find(same);
}

export function searchCities(query: string, limit = 6): CityEntry[] {
  const key = normalize(query);
  if (!key) return [];
  const all = [...CITIES, ...NAMED_CITIES];
  const starts = all.filter((city) => normalize(city.ko).startsWith(key) || normalize(city.en).startsWith(key));
  const contains = all.filter((city) => !starts.includes(city) && (normalize(city.ko).includes(key) || normalize(city.en).includes(key)));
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
