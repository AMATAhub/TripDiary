/**
 * 홈 "지역 둘러보기" 카드의 나라 → 지역 → 명소·축제 사전.
 *
 * ⚠ 자체 작성 참고 정보예요. 오래 이어져 온, 널리 알려진 사실만 골라 우리 말로 짧게 적었어요(확인 2026-11).
 * - 축제·계절은 "매년 7월", "3월 말~4월 초 무렵"처럼 달·계절만 적어요. 해마다 바뀌는 정확한 날짜는 적지 않아요.
 * - 중단됐거나 이어질지 확실하지 않은 행사(예: 제주 들불축제)는 넣지 않았어요.
 * - "공식 사이트" 주소는 확실히 아는 곳만 적고, 나머지는 비워 둬요(화면에서 링크를 숨겨요).
 * - 나라·도시는 `countries.ts`의 COUNTRIES·CITIES에 있는 것만 써요(단위 테스트가 확인해요).
 * 화면에는 "참고 정보 · 일정은 공식 사이트에서 확인하세요 · 확인 2026-11"을 함께 보여 줘요.
 */
import { CITIES, countryByCode } from './countries';

export type RegionItemKind = 'spot' | 'festival' | 'season';

export const REGION_ITEM_KIND_LABEL: Record<RegionItemKind, string> = { spot: '명소', festival: '축제·행사', season: '계절' };

/** 이 사전을 마지막으로 확인한 달 */
export const REGION_GUIDE_CHECKED = '2026-11';

export interface RegionItem {
  /** 사전 전체에서 고유: `<지역 id>-<항목>` */
  id: string;
  kind: RegionItemKind;
  name: string;
  /** 우리가 쓴 한 줄 설명 */
  summary: string;
  /** 축제·계절: 보통 열리는 달·계절 ("매년 7월"). 정확한 날짜는 적지 않아요. */
  when?: string;
  /** 공식 사이트(https) — 확실할 때만 */
  url?: string;
  /** 정말 그 장소를 찍은 보유 사진일 때만 (`asset:/img/…`). 없으면 이름으로 만든 그림을 그려요. */
  image?: string;
}

export interface RegionGuide {
  /** 도시 영문 이름으로 만든 id (예: 'kyoto') */
  id: string;
  /** CITIES의 한국어 도시 이름 */
  city: string;
  countryCode: string;
  items: RegionItem[];
}

export interface RegionCountry {
  code: string;
  name: string;
  regions: RegionGuide[];
}

type RawItem = Omit<RegionItem, 'id'> & { id: string };

const KYOTO_A = 'asset:/img/kyoto-a.webp';
const KYOTO_B = 'asset:/img/kyoto-b.webp';

/** 나라 순서 = 화면의 나라 목록 순서, 도시 순서 = 지역 목록 순서 */
const RAW: { city: string; items: RawItem[] }[] = [
  // ───── 일본 ─────
  {
    city: '교토',
    items: [
      { id: 'higashiyama', kind: 'spot', name: '히가시야마·산넨자카', summary: '야사카탑을 지나 돌계단 골목이 이어지는 옛 거리예요', image: KYOTO_A },
      { id: 'kiyomizudera', kind: 'spot', name: '기요미즈데라', summary: '절벽 위 나무 무대에서 교토 시내가 내려다보여요', url: 'https://www.kiyomizudera.or.jp/' },
      { id: 'fushimi-inari', kind: 'spot', name: '후시미 이나리 신사', summary: '붉은 도리이 수천 개가 산길을 따라 이어져요', url: 'https://inari.jp/', image: KYOTO_B },
      { id: 'arashiyama', kind: 'spot', name: '아라시야마', summary: '대나무 숲길과 도게쓰교 다리를 함께 걸어요' },
      { id: 'gion-matsuri', kind: 'festival', name: '기온 마쓰리', summary: '야사카 신사의 여름 축제로, 커다란 수레 행렬이 시내를 지나요', when: '매년 7월' },
      { id: 'aoi-matsuri', kind: 'festival', name: '아오이 마쓰리', summary: '헤이안 시대 옷차림의 행렬이 교토 고쇼에서 신사까지 걸어가요', when: '매년 5월' },
      { id: 'jidai-matsuri', kind: 'festival', name: '지다이 마쓰리', summary: '시대별 옷차림 행렬이 헤이안 신궁까지 이어지는 가을 축제예요', when: '매년 10월' },
      { id: 'autumn-leaves', kind: 'season', name: '단풍', summary: '도후쿠지·에이칸도 같은 절이 붉게 물들어요', when: '11월 중순~12월 초 무렵' },
    ],
  },
  {
    city: '도쿄',
    items: [
      { id: 'sensoji', kind: 'spot', name: '아사쿠사 센소지', summary: '가미나리몬과 나카미세 상점가를 지나 닿는 오래된 절이에요', url: 'https://www.senso-ji.jp/' },
      { id: 'meiji-jingu', kind: 'spot', name: '메이지 신궁', summary: '하라주쿠 바로 옆, 큰 숲에 둘러싸인 신사예요', url: 'https://www.meijijingu.or.jp/' },
      { id: 'shibuya', kind: 'spot', name: '시부야 스크램블 교차로', summary: '사방에서 사람이 한꺼번에 건너는 도쿄의 상징 같은 교차로예요' },
      { id: 'skytree', kind: 'spot', name: '도쿄 스카이트리', summary: '높은 전망대에서 맑은 날엔 후지산까지 보여요', url: 'https://www.tokyo-skytree.jp/' },
      { id: 'sanja-matsuri', kind: 'festival', name: '산자 마쓰리', summary: '아사쿠사 신사의 축제로 가마(미코시)들이 거리를 누벼요', when: '매년 5월' },
      { id: 'sumidagawa-fireworks', kind: 'festival', name: '스미다강 불꽃놀이', summary: '아사쿠사 부근 강변에서 열리는 오래된 여름 불꽃 축제예요', when: '매년 7월' },
      { id: 'cherry-blossom', kind: 'season', name: '벚꽃', summary: '우에노 공원과 지도리가후치 해자 길이 벚꽃으로 덮여요', when: '3월 말~4월 초 무렵' },
    ],
  },
  {
    city: '오사카',
    items: [
      { id: 'osaka-castle', kind: 'spot', name: '오사카성', summary: '넓은 해자와 공원에 둘러싸인 천수각이 있는 성이에요', url: 'https://www.osakacastle.net/' },
      { id: 'dotonbori', kind: 'spot', name: '도톤보리', summary: '운하를 따라 큰 간판과 먹거리 가게가 늘어선 번화가예요' },
      { id: 'shinsekai', kind: 'spot', name: '신세카이', summary: '쓰텐카쿠 타워 아래 꼬치튀김 가게가 모인 옛 동네예요' },
      { id: 'usj', kind: 'spot', name: '유니버설 스튜디오 재팬', summary: '영화와 게임 속 세계를 옮겨 놓은 테마파크예요', url: 'https://www.usj.co.jp/' },
      { id: 'tenjin-matsuri', kind: 'festival', name: '덴진 마쓰리', summary: '오사카 덴만궁의 여름 축제로 강 위 배 행렬과 불꽃이 이어져요', when: '매년 7월' },
      { id: 'castle-blossom', kind: 'season', name: '오사카성 공원 벚꽃', summary: '성 둘레 공원에 벚나무가 많아 봄 산책이 좋아요', when: '3월 말~4월 초 무렵' },
    ],
  },
  {
    city: '삿포로',
    items: [
      { id: 'odori-park', kind: 'spot', name: '오도리 공원', summary: '도심을 가로지르는 긴 공원으로 계절마다 행사가 열려요' },
      { id: 'clock-tower', kind: 'spot', name: '삿포로 시계탑', summary: '19세기 목조 건물로 삿포로를 대표하는 풍경이에요' },
      { id: 'mt-moiwa', kind: 'spot', name: '모이와산 전망대', summary: '로프웨이로 올라가 삿포로 시내 야경을 봐요' },
      { id: 'otaru', kind: 'spot', name: '오타루 운하', summary: '기차로 가까운 항구 마을로 운하와 유리 공방이 유명해요' },
      { id: 'snow-festival', kind: 'festival', name: '삿포로 눈 축제', summary: '오도리 공원 등지에 커다란 눈·얼음 조각이 늘어서요', when: '매년 2월', url: 'https://www.snowfes.com/' },
      { id: 'yosakoi-soran', kind: 'festival', name: '요사코이 소란 마쓰리', summary: '팀마다 의상과 춤을 맞춰 거리에서 겨루는 축제예요', when: '매년 6월' },
      { id: 'summer', kind: 'season', name: '여름', summary: '한여름에도 서늘한 편이라 오도리 공원 야외 맥주 정원이 붐벼요', when: '7~8월' },
    ],
  },
  // ───── 한국 ─────
  {
    city: '서울',
    items: [
      { id: 'gyeongbokgung', kind: 'spot', name: '경복궁', summary: '조선의 법궁으로 광화문과 근정전, 경회루를 둘러봐요' },
      { id: 'bukchon', kind: 'spot', name: '북촌 한옥마을', summary: '주민이 사는 한옥 골목이라 조용히 걸어요' },
      { id: 'namsan', kind: 'spot', name: 'N서울타워', summary: '남산 꼭대기 전망대에서 서울 전체를 내려다봐요' },
      { id: 'cheonggyecheon', kind: 'spot', name: '청계천', summary: '도심을 흐르는 물길을 따라 걷는 산책로예요' },
      { id: 'lotus-lantern', kind: 'festival', name: '연등회', summary: '부처님오신날을 앞두고 등을 든 행렬이 종로를 지나요', when: '매년 봄 (부처님오신날 무렵)' },
      { id: 'yeouido-flowers', kind: 'festival', name: '여의도 봄꽃축제', summary: '국회 뒤 윤중로 벚꽃길을 걸으며 봄꽃을 즐겨요', when: '매년 봄 (4월 무렵)' },
      { id: 'fireworks', kind: 'festival', name: '서울세계불꽃축제', summary: '여의도 한강공원에서 여러 나라 팀이 불꽃을 쏘아 올려요', when: '매년 가을 (9~10월 무렵)' },
      { id: 'palace-autumn', kind: 'season', name: '고궁 단풍', summary: '경복궁·창덕궁 같은 고궁이 단풍으로 물들어요', when: '10월 말~11월 초 무렵' },
    ],
  },
  {
    city: '부산',
    items: [
      { id: 'haeundae', kind: 'spot', name: '해운대 해수욕장', summary: '도심 가까이 길게 펼쳐진 모래사장이에요' },
      { id: 'gamcheon', kind: 'spot', name: '감천문화마을', summary: '산비탈에 알록달록한 집이 계단처럼 모인 마을이에요' },
      { id: 'jagalchi', kind: 'spot', name: '자갈치시장', summary: '바닷가 수산시장에서 회와 해산물을 맛봐요' },
      { id: 'gwangalli', kind: 'spot', name: '광안리와 광안대교', summary: '밤이면 불이 들어오는 다리를 해변에서 바라봐요' },
      { id: 'biff', kind: 'festival', name: '부산국제영화제', summary: '해운대·센텀시티 일대에서 아시아 영화를 중심으로 상영해요', when: '매년 가을 (9~10월 무렵)', url: 'https://www.biff.kr/' },
      { id: 'fireworks', kind: 'festival', name: '부산불꽃축제', summary: '광안리 바다 위로 불꽃을 쏘아 올리는 축제예요', when: '매년 가을 (10~11월 무렵)' },
    ],
  },
  {
    city: '제주',
    items: [
      { id: 'seongsan', kind: 'spot', name: '성산일출봉', summary: '바다에서 솟은 분화구 봉우리로 해돋이 명소예요' },
      { id: 'hallasan', kind: 'spot', name: '한라산', summary: '남한에서 가장 높은 산으로 계절마다 다른 숲길이 펼쳐져요' },
      { id: 'udo', kind: 'spot', name: '우도', summary: '성산항에서 배로 건너가는 작은 섬으로 맑은 바다가 유명해요' },
      { id: 'hyeopjae', kind: 'spot', name: '협재 해수욕장', summary: '비양도가 보이는 서쪽 바다로 물빛이 맑아요' },
      { id: 'canola', kind: 'season', name: '유채꽃', summary: '섬 곳곳 들판이 노란 유채꽃으로 덮여요', when: '3~4월 무렵' },
      { id: 'tamna', kind: 'festival', name: '탐라문화제', summary: '제주의 전통 문화와 민속을 잇는 오래된 축제예요', when: '매년 가을 (10월 무렵)' },
    ],
  },
  {
    city: '경주',
    items: [
      { id: 'bulguksa', kind: 'spot', name: '불국사', summary: '다보탑과 석가탑이 있는 신라 시대 절이에요' },
      { id: 'seokguram', kind: 'spot', name: '석굴암', summary: '토함산 위 석굴 안에 본존불이 모셔져 있어요' },
      { id: 'daereungwon', kind: 'spot', name: '대릉원', summary: '커다란 신라 왕릉 사이를 걷는 고분 공원이에요' },
      { id: 'donggung', kind: 'spot', name: '동궁과 월지', summary: '연못에 비친 전각 야경이 아름다워요' },
      { id: 'bomun-blossom', kind: 'season', name: '보문호 벚꽃', summary: '보문호 호숫가 길이 벚꽃 터널이 돼요', when: '3월 말~4월 초 무렵' },
      { id: 'silla', kind: 'festival', name: '신라문화제', summary: '신라 천년의 역사를 주제로 한 경주의 대표 가을 축제예요', when: '매년 가을 (10월 무렵)' },
    ],
  },
  // ───── 대만 ─────
  {
    city: '타이베이',
    items: [
      { id: 'taipei-101', kind: 'spot', name: '타이베이 101', summary: '높은 전망대에서 도시와 둘러싼 산이 함께 보여요', url: 'https://www.taipei-101.com.tw/' },
      { id: 'npm', kind: 'spot', name: '국립고궁박물원', summary: '중국 황실 소장품을 모은 박물관이에요', url: 'https://www.npm.gov.tw/' },
      { id: 'shilin', kind: 'spot', name: '스린 야시장', summary: '타이베이에서 손꼽히게 큰 야시장으로 길거리 음식이 많아요' },
      { id: 'cks-memorial', kind: 'spot', name: '중정기념당', summary: '넓은 광장과 하얀 기념당, 근위병 교대식으로 알려져 있어요' },
      { id: 'jiufen', kind: 'spot', name: '지우펀', summary: '산비탈 홍등 골목과 찻집이 있는 근교 마을이에요' },
      { id: 'pingxi-lantern', kind: 'festival', name: '핑시 천등 축제', summary: '소원을 적은 천등을 하늘로 날려 보내는 행사예요', when: '매년 정월대보름 무렵 (2~3월)' },
    ],
  },
  // ───── 베트남 ─────
  {
    city: '다낭',
    items: [
      { id: 'my-khe', kind: 'spot', name: '미케 해변', summary: '도심과 맞닿은 긴 모래 해변이에요' },
      { id: 'ba-na', kind: 'spot', name: '바나힐', summary: '케이블카로 오르는 산 위 테마파크로 손 모양 다리가 유명해요' },
      { id: 'marble-mountains', kind: 'spot', name: '오행산', summary: '대리석 산속 동굴과 사원을 계단으로 오르내려요' },
      { id: 'hoi-an', kind: 'spot', name: '호이안 구시가지', summary: '등불이 걸린 옛 무역항 거리로 다낭에서 가까워요' },
      { id: 'dragon-bridge', kind: 'spot', name: '용다리', summary: '용 모양 다리로 주말 밤에 불과 물을 뿜는 공연이 있어요' },
      { id: 'hoi-an-lantern', kind: 'festival', name: '호이안 등불 밤', summary: '보름밤 구시가지 강가에 등불을 띄워요', when: '매달 음력 보름 무렵' },
      { id: 'dry-season', kind: 'season', name: '건기', summary: '비가 적고 바다가 잔잔해 해변에서 보내기 좋아요', when: '2~8월 무렵' },
    ],
  },
  {
    city: '하노이',
    items: [
      { id: 'hoan-kiem', kind: 'spot', name: '호안끼엠 호수', summary: '구시가지 가운데 호수로 붉은 다리 건너 사당이 있어요' },
      { id: 'old-quarter', kind: 'spot', name: '구시가지', summary: '거리마다 파는 물건이 달랐던 좁은 골목이 이어져요' },
      { id: 'temple-of-literature', kind: 'spot', name: '문묘', summary: '베트남 최초의 대학이 있던 유교 사당이에요' },
      { id: 'ba-dinh', kind: 'spot', name: '바딘 광장', summary: '호찌민 묘소와 한기둥 사원이 가까이 모여 있어요' },
      { id: 'ha-long', kind: 'spot', name: '하롱베이', summary: '석회암 섬이 수없이 떠 있는 바다로 하노이에서 다녀와요' },
      { id: 'tet', kind: 'festival', name: '뗏 (설)', summary: '거리가 꽃과 장식으로 가득해지고 문을 닫는 가게가 많아요', when: '매년 음력 설 무렵 (1~2월)' },
    ],
  },
  // ───── 태국 ─────
  {
    city: '방콕',
    items: [
      { id: 'grand-palace', kind: 'spot', name: '왕궁과 왓 프라깨우', summary: '에메랄드 불상을 모신 사원과 왕궁이에요. 복장 규정이 있어요' },
      { id: 'wat-pho', kind: 'spot', name: '왓 포', summary: '커다란 와불과 전통 마사지로 알려진 사원이에요' },
      { id: 'wat-arun', kind: 'spot', name: '왓 아룬', summary: '짜오프라야강 건너편, 도자기 조각으로 꾸민 탑이 있는 사원이에요' },
      { id: 'chatuchak', kind: 'spot', name: '짜뚜짝 주말 시장', summary: '주말에 열리는 아주 큰 시장이에요' },
      { id: 'songkran', kind: 'festival', name: '송끄란', summary: '태국 설날로 거리 곳곳에서 물을 뿌리며 축하해요', when: '매년 4월' },
      { id: 'loy-krathong', kind: 'festival', name: '로이끄라통', summary: '강에 연꽃 모양 등(끄라통)을 띄우는 보름밤 축제예요', when: '매년 11월 무렵' },
      { id: 'cool-season', kind: 'season', name: '건기', summary: '비교적 선선하고 비가 적어 걷기 좋아요', when: '11~2월 무렵' },
    ],
  },
  {
    city: '치앙마이',
    items: [
      { id: 'doi-suthep', kind: 'spot', name: '도이 수텝 사원', summary: '산 위 황금 탑에서 치앙마이 시내가 보여요' },
      { id: 'old-city', kind: 'spot', name: '올드시티', summary: '해자로 둘러싸인 구시가지에 오래된 사원이 모여 있어요' },
      { id: 'sunday-market', kind: 'spot', name: '일요 야시장', summary: '일요일 저녁 타패 문 앞 거리가 수공예 시장이 돼요' },
      { id: 'yi-peng', kind: 'festival', name: '이펭', summary: '하늘로 풍등을 날리는 란나 지방의 축제예요', when: '매년 11월 무렵' },
      { id: 'flower-festival', kind: 'festival', name: '치앙마이 꽃 축제', summary: '꽃으로 꾸민 수레 행렬이 시내를 지나요', when: '매년 2월' },
      { id: 'cool-season', kind: 'season', name: '건기', summary: '선선한 아침 공기와 맑은 하늘이 이어져요', when: '11~2월 무렵' },
    ],
  },
  // ───── 인도네시아 ─────
  {
    city: '발리',
    items: [
      { id: 'ubud', kind: 'spot', name: '우붓', summary: '논과 숲 사이 예술 마을로 공방과 전통 공연이 많아요' },
      { id: 'tegallalang', kind: 'spot', name: '뜨갈랄랑 계단식 논', summary: '골짜기를 따라 층층이 이어진 논 풍경이에요' },
      { id: 'uluwatu', kind: 'spot', name: '울루와뚜 사원', summary: '절벽 위 사원으로 해 질 녘 케착 춤 공연이 열려요' },
      { id: 'tanah-lot', kind: 'spot', name: '따나롯 사원', summary: '바다 위 바위에 세운 사원으로 일몰 명소예요' },
      { id: 'nyepi', kind: 'festival', name: '녜삐 (침묵의 날)', summary: '발리 새해로 하루 동안 섬 전체가 불을 끄고 외출을 멈춰요', when: '매년 3월 무렵' },
      { id: 'arts-festival', kind: 'festival', name: '발리 예술 축제', summary: '덴파사르에서 전통 춤과 음악 공연이 이어져요', when: '매년 6~7월' },
      { id: 'dry-season', kind: 'season', name: '건기', summary: '맑은 날이 많아 해변과 논 풍경이 가장 좋아요', when: '5~9월 무렵' },
    ],
  },
  // ───── 프랑스 ─────
  {
    city: '파리',
    items: [
      { id: 'louvre', kind: 'spot', name: '루브르 박물관', summary: '유리 피라미드 아래로 들어가는 큰 미술관이에요', url: 'https://www.louvre.fr/' },
      { id: 'eiffel', kind: 'spot', name: '에펠탑', summary: '샹드마르스 공원이나 강 건너 트로카데로에서 보기 좋아요', url: 'https://www.toureiffel.paris/' },
      { id: 'orsay', kind: 'spot', name: '오르세 미술관', summary: '옛 기차역 건물에 인상파 작품이 많은 미술관이에요', url: 'https://www.musee-orsay.fr/' },
      { id: 'montmartre', kind: 'spot', name: '몽마르트르', summary: '사크레쾨르 대성당이 있는 언덕 동네예요' },
      { id: 'notre-dame', kind: 'spot', name: '노트르담 대성당', summary: '화재 뒤 복원을 마치고 다시 문을 연 시테섬의 대성당이에요' },
      { id: 'fete-musique', kind: 'festival', name: '페트 드 라 뮈지크', summary: '하짓날 거리 곳곳에서 누구나 연주하는 음악 축제예요', when: '매년 6월' },
      { id: 'bastille-day', kind: 'festival', name: '혁명기념일', summary: '샹젤리제 행진과 에펠탑 불꽃으로 축하하는 국경일이에요', when: '매년 7월' },
    ],
  },
  {
    city: '니스',
    items: [
      { id: 'promenade', kind: 'spot', name: '영국인 산책로', summary: '바다를 따라 길게 이어진 해변 산책로예요' },
      { id: 'vieux-nice', kind: 'spot', name: '구시가지와 살레야 시장', summary: '좁은 골목과 꽃·먹거리 시장이 있는 옛 동네예요' },
      { id: 'castle-hill', kind: 'spot', name: '캐슬 힐', summary: '언덕 위 공원에서 니스 해안이 한눈에 보여요' },
      { id: 'eze', kind: 'spot', name: '에즈 마을', summary: '바다 위 바위산에 자리한 중세 마을로 니스에서 가까워요' },
      { id: 'carnival', kind: 'festival', name: '니스 카니발', summary: '커다란 인형 수레와 꽃 던지기 행렬이 이어지는 겨울 축제예요', when: '매년 2월' },
      { id: 'jazz', kind: 'festival', name: '니스 재즈 페스티벌', summary: '여름밤 바닷가 무대에서 열리는 재즈 공연이에요', when: '매년 7월' },
    ],
  },
  // ───── 이탈리아 ─────
  {
    city: '로마',
    items: [
      { id: 'colosseum', kind: 'spot', name: '콜로세움', summary: '고대 로마 원형 경기장으로 포로 로마노와 함께 둘러봐요', url: 'https://colosseo.it/' },
      { id: 'vatican', kind: 'spot', name: '바티칸 박물관', summary: '시스티나 성당 천장화로 이어지는 박물관이에요', url: 'https://www.museivaticani.va/' },
      { id: 'trevi', kind: 'spot', name: '트레비 분수', summary: '동전을 던지면 로마에 다시 온다는 이야기가 있는 분수예요' },
      { id: 'pantheon', kind: 'spot', name: '판테온', summary: '천장 가운데 둥근 구멍으로 빛이 들어오는 고대 신전이에요' },
      { id: 'trastevere', kind: 'spot', name: '트라스테베레', summary: '강 건너 골목마다 식당이 모인 동네예요' },
      { id: 'natale-di-roma', kind: 'festival', name: '로마 건국 기념일', summary: '고대 로마 복장 행렬 등으로 도시의 생일을 기념해요', when: '매년 4월' },
    ],
  },
  {
    city: '피렌체',
    items: [
      { id: 'duomo', kind: 'spot', name: '두오모', summary: '붉은 돔에 올라 시내를 내려다볼 수 있는 대성당이에요' },
      { id: 'uffizi', kind: 'spot', name: '우피치 미술관', summary: '르네상스 회화를 모은 미술관이에요', url: 'https://www.uffizi.it/' },
      { id: 'ponte-vecchio', kind: 'spot', name: '폰테 베키오', summary: '다리 위에 보석 가게가 늘어선 오래된 다리예요' },
      { id: 'piazzale-michelangelo', kind: 'spot', name: '미켈란젤로 광장', summary: '언덕 위 광장에서 해 질 녘 시내 풍경을 봐요' },
      { id: 'scoppio-del-carro', kind: 'festival', name: '스코피오 델 카로', summary: '부활절 아침 두오모 앞에서 수레에 불꽃을 터뜨리는 행사예요', when: '매년 부활절 (3~4월)' },
      { id: 'calcio-storico', kind: 'festival', name: '칼초 스토리코', summary: '르네상스 옷차림으로 겨루는 거친 옛 공놀이 경기예요', when: '매년 6월' },
    ],
  },
  {
    city: '베네치아',
    items: [
      { id: 'san-marco', kind: 'spot', name: '산마르코 광장', summary: '대성당과 종탑, 두칼레 궁전이 모인 광장이에요' },
      { id: 'rialto', kind: 'spot', name: '리알토 다리', summary: '대운하를 건너는 오래된 돌다리예요' },
      { id: 'burano', kind: 'spot', name: '부라노섬', summary: '알록달록한 집과 레이스로 유명한 작은 섬이에요' },
      { id: 'carnival', kind: 'festival', name: '베네치아 카니발', summary: '가면과 옛 의상을 차려입은 사람들이 도시를 채워요', when: '매년 2월 무렵 (사순절 전)' },
      { id: 'redentore', kind: 'festival', name: '레덴토레 축제', summary: '운하 위에 배를 띄우고 밤 불꽃을 보는 여름 축제예요', when: '매년 7월' },
      { id: 'film-festival', kind: 'festival', name: '베네치아 국제영화제', summary: '리도섬에서 열리는 오래된 국제 영화제예요', when: '매년 8월 말~9월 초' },
    ],
  },
  // ───── 스페인 ─────
  {
    city: '바르셀로나',
    items: [
      { id: 'sagrada-familia', kind: 'spot', name: '사그라다 파밀리아', summary: '가우디가 설계해 지금도 짓고 있는 성당이에요', url: 'https://sagradafamilia.org/' },
      { id: 'park-guell', kind: 'spot', name: '구엘 공원', summary: '타일 장식 벤치와 도시 전망이 있는 가우디의 공원이에요' },
      { id: 'casa-batllo', kind: 'spot', name: '카사 바트요', summary: '뼈와 비늘을 닮은 외관의 가우디 건축이에요', url: 'https://www.casabatllo.es/' },
      { id: 'gothic-quarter', kind: 'spot', name: '고딕 지구', summary: '대성당 주변 중세 골목이 이어지는 구시가지예요' },
      { id: 'barceloneta', kind: 'spot', name: '바르셀로네타 해변', summary: '도심에서 걸어갈 수 있는 바닷가예요' },
      { id: 'sant-jordi', kind: 'festival', name: '산 조르디의 날', summary: '거리에 책과 장미를 파는 가판대가 늘어서는 날이에요', when: '매년 4월' },
      { id: 'la-merce', kind: 'festival', name: '라 메르세 축제', summary: '인간 탑 쌓기와 불꽃 행렬이 이어지는 도시 축제예요', when: '매년 9월' },
    ],
  },
  {
    city: '마드리드',
    items: [
      { id: 'prado', kind: 'spot', name: '프라도 미술관', summary: '벨라스케스·고야 작품으로 알려진 미술관이에요', url: 'https://www.museodelprado.es/' },
      { id: 'retiro', kind: 'spot', name: '레티로 공원', summary: '호수에서 보트를 탈 수 있는 도심 공원이에요' },
      { id: 'royal-palace', kind: 'spot', name: '마드리드 왕궁', summary: '화려하게 꾸민 방들을 둘러볼 수 있는 왕궁이에요' },
      { id: 'plaza-mayor', kind: 'spot', name: '마요르 광장', summary: '회랑으로 둘러싸인 네모난 옛 광장이에요' },
      { id: 'rastro', kind: 'spot', name: '엘 라스트로', summary: '일요일 오전에 열리는 큰 벼룩시장이에요' },
      { id: 'san-isidro', kind: 'festival', name: '산 이시드로 축제', summary: '마드리드 수호성인 축제로 전통 의상과 공연이 이어져요', when: '매년 5월' },
    ],
  },
  // ───── 포르투갈 ─────
  {
    city: '리스본',
    items: [
      { id: 'belem', kind: 'spot', name: '벨렝 지구', summary: '벨렝 탑과 제로니무스 수도원이 있는 강변 지역이에요' },
      { id: 'alfama', kind: 'spot', name: '알파마', summary: '언덕 골목마다 파두 음악이 흐르는 오래된 동네예요' },
      { id: 'tram-28', kind: 'spot', name: '28번 트램', summary: '노란 트램을 타고 언덕 위 옛 동네를 지나요' },
      { id: 'sao-jorge', kind: 'spot', name: '상 조르즈 성', summary: '언덕 꼭대기 성벽에서 시내와 강이 보여요' },
      { id: 'santo-antonio', kind: 'festival', name: '산투 안토니우 축제', summary: '골목마다 정어리 굽는 냄새와 행진이 이어지는 여름 축제예요', when: '매년 6월' },
    ],
  },
  {
    city: '포르투',
    items: [
      { id: 'ribeira', kind: 'spot', name: '히베이라', summary: '도루강 변 알록달록한 집들이 늘어선 강가예요' },
      { id: 'dom-luis', kind: 'spot', name: '동 루이스 1세 다리', summary: '두 층으로 된 철교로 위층에서 강 풍경이 좋아요' },
      { id: 'lello', kind: 'spot', name: '렐루 서점', summary: '붉은 나선 계단으로 유명한 오래된 서점이에요' },
      { id: 'port-cellars', kind: 'spot', name: '포트와인 셀러', summary: '강 건너 빌라 노바 드 가이아에서 포트와인을 맛봐요' },
      { id: 'sao-joao', kind: 'festival', name: '상 주앙 축제', summary: '밤새 거리에서 장난감 망치를 두드리며 즐기는 여름 축제예요', when: '매년 6월' },
    ],
  },
  // ───── 체코 ─────
  {
    city: '프라하',
    items: [
      { id: 'castle', kind: 'spot', name: '프라하 성', summary: '성 비투스 대성당이 있는 언덕 위 큰 성이에요', url: 'https://www.hrad.cz/' },
      { id: 'charles-bridge', kind: 'spot', name: '카를교', summary: '성인 조각상이 늘어선 오래된 돌다리예요' },
      { id: 'old-town-square', kind: 'spot', name: '구시가지 광장', summary: '천문시계가 정시마다 움직이는 광장이에요' },
      { id: 'petrin', kind: 'spot', name: '페트린 언덕', summary: '푸니쿨라로 올라 전망대와 정원을 둘러봐요' },
      { id: 'prague-spring', kind: 'festival', name: '프라하의 봄 국제 음악 축제', summary: '클래식 연주자들이 모이는 오래된 음악 축제예요', when: '매년 5~6월' },
      { id: 'christmas-market', kind: 'festival', name: '크리스마스 마켓', summary: '구시가지 광장에 트리와 노점이 서는 겨울 장터예요', when: '매년 겨울 (12월 무렵)' },
    ],
  },
  // ───── 스위스 ─────
  {
    city: '인터라켄',
    items: [
      { id: 'jungfraujoch', kind: 'spot', name: '융프라우요흐', summary: '산악 열차로 오르는 높은 전망대와 빙하예요', url: 'https://www.jungfrau.ch/' },
      { id: 'harder-kulm', kind: 'spot', name: '하더 쿨름', summary: '푸니쿨라로 올라 두 호수와 알프스를 내려다봐요' },
      { id: 'lauterbrunnen', kind: 'spot', name: '라우터브루넨', summary: '절벽에서 폭포가 떨어지는 골짜기 마을이에요' },
      { id: 'lakes', kind: 'spot', name: '툰 호수와 브리엔츠 호수', summary: '유람선으로 호숫가 마을을 둘러봐요' },
      { id: 'hiking', kind: 'season', name: '하이킹', summary: '높은 산길까지 눈이 녹아 걷기 좋은 때예요', when: '6~9월 무렵' },
    ],
  },
  {
    city: '취리히',
    items: [
      { id: 'old-town', kind: 'spot', name: '구시가지', summary: '리마트강 양쪽으로 좁은 골목과 교회가 이어져요' },
      { id: 'lake', kind: 'spot', name: '취리히 호수', summary: '호숫가 산책로와 유람선이 있어요' },
      { id: 'bahnhofstrasse', kind: 'spot', name: '반호프슈트라세', summary: '역에서 호수까지 이어지는 쇼핑 거리예요' },
      { id: 'sechselaeuten', kind: 'festival', name: '젝세로이텐', summary: '겨울을 상징하는 눈사람 인형을 태우는 봄맞이 행사예요', when: '매년 4월' },
      { id: 'street-parade', kind: 'festival', name: '스트리트 퍼레이드', summary: '호숫가를 따라 음악 트럭이 행진하는 큰 거리 축제예요', when: '매년 8월' },
    ],
  },
  // ───── 미국 ─────
  {
    city: '뉴욕',
    items: [
      { id: 'central-park', kind: 'spot', name: '센트럴파크', summary: '맨해튼 한가운데 넓은 공원으로 산책과 자전거가 좋아요', url: 'https://www.centralparknyc.org/' },
      { id: 'met', kind: 'spot', name: '메트로폴리탄 미술관', summary: '고대부터 현대까지 모은 큰 미술관이에요', url: 'https://www.metmuseum.org/' },
      { id: 'brooklyn-bridge', kind: 'spot', name: '브루클린 브리지', summary: '걸어서 건너며 맨해튼 스카이라인을 봐요' },
      { id: 'times-square', kind: 'spot', name: '타임스스퀘어', summary: '전광판이 둘러싼 브로드웨이 극장가 한가운데예요' },
      { id: 'statue-of-liberty', kind: 'spot', name: '자유의 여신상', summary: '배를 타고 리버티섬에 건너가 볼 수 있어요' },
      { id: 'thanksgiving-parade', kind: 'festival', name: '메이시스 추수감사절 퍼레이드', summary: '대형 풍선 인형이 맨해튼 거리를 지나요', when: '매년 11월 (추수감사절)' },
      { id: 'new-year', kind: 'festival', name: '타임스스퀘어 새해 카운트다운', summary: '자정에 맞춰 빛나는 공이 내려오는 새해맞이예요', when: '매년 연말' },
    ],
  },
  {
    city: '샌프란시스코',
    items: [
      { id: 'golden-gate', kind: 'spot', name: '금문교', summary: '붉은 현수교를 걷거나 자전거로 건너요' },
      { id: 'alcatraz', kind: 'spot', name: '알카트라즈섬', summary: '배를 타고 들어가는 옛 감옥 섬이에요' },
      { id: 'cable-car', kind: 'spot', name: '케이블카', summary: '가파른 언덕길을 오르내리는 오래된 케이블카예요' },
      { id: 'fishermans-wharf', kind: 'spot', name: '피셔맨스 워프', summary: '부두를 따라 해산물 가게가 있고 바다사자를 볼 수 있어요' },
    ],
  },
  {
    city: '하와이',
    items: [
      { id: 'waikiki', kind: 'spot', name: '와이키키 해변', summary: '호텔이 늘어선 오아후의 대표 해변이에요' },
      { id: 'diamond-head', kind: 'spot', name: '다이아몬드 헤드', summary: '분화구 가장자리까지 걸어 올라 해변을 내려다봐요' },
      { id: 'pearl-harbor', kind: 'spot', name: '진주만', summary: '제2차 세계대전 기념관이 있는 항구예요' },
      { id: 'hanauma-bay', kind: 'spot', name: '하나우마 베이', summary: '산호초가 있는 만으로 스노클링 명소예요' },
      { id: 'merrie-monarch', kind: 'festival', name: '메리 모나크 페스티벌', summary: '빅아일랜드 힐로에서 열리는 훌라 경연 축제예요', when: '매년 부활절 무렵 (3~4월)' },
      { id: 'aloha-festivals', kind: 'festival', name: '알로하 페스티벌', summary: '하와이 문화를 기리는 퍼레이드와 거리 축제예요', when: '매년 9월' },
    ],
  },
  // ───── 호주 ─────
  {
    city: '시드니',
    items: [
      { id: 'opera-house', kind: 'spot', name: '시드니 오페라 하우스', summary: '조개껍데기 모양 지붕의 공연장이에요', url: 'https://www.sydneyoperahouse.com/' },
      { id: 'harbour-bridge', kind: 'spot', name: '하버 브리지', summary: '걸어서 건너거나 꼭대기에 오르는 투어가 있어요' },
      { id: 'bondi', kind: 'spot', name: '본다이 비치', summary: '해안 절벽 산책로가 이어지는 해변이에요' },
      { id: 'blue-mountains', kind: 'spot', name: '블루마운틴', summary: '기차로 다녀오는 근교 국립공원으로 세 자매봉이 유명해요' },
      { id: 'vivid', kind: 'festival', name: '비비드 시드니', summary: '오페라 하우스 등 건물에 빛을 비추는 겨울 축제예요', when: '매년 5~6월', url: 'https://www.vividsydney.com/' },
      { id: 'new-year', kind: 'festival', name: '새해맞이 불꽃', summary: '하버 브리지 위로 쏘아 올리는 새해 불꽃이에요', when: '매년 연말' },
    ],
  },
  // ───── 아이슬란드 ─────
  {
    city: '레이캬비크',
    items: [
      { id: 'hallgrimskirkja', kind: 'spot', name: '할그림스키르캬', summary: '현무암 기둥을 닮은 교회로 탑 위 전망대가 있어요' },
      { id: 'harpa', kind: 'spot', name: '하르파', summary: '유리 벽이 빛나는 바닷가 콘서트홀이에요' },
      { id: 'golden-circle', kind: 'spot', name: '골든 서클', summary: '싱벨리르·게이시르·굴포스 폭포를 하루에 도는 길이에요' },
      { id: 'culture-night', kind: 'festival', name: '문화의 밤', summary: '시내 곳곳에서 공연과 전시가 열리고 불꽃으로 마무리해요', when: '매년 8월' },
      { id: 'aurora', kind: 'season', name: '오로라', summary: '밤이 긴 때라 맑은 날 오로라를 기다려 볼 수 있어요', when: '9~3월 무렵' },
      { id: 'midnight-sun', kind: 'season', name: '백야', summary: '자정 무렵에도 하늘이 밝아요', when: '6월 무렵' },
    ],
  },
];

export const REGION_GUIDES: readonly RegionGuide[] = RAW.flatMap(({ city, items }) => {
  const entry = CITIES.find((candidate) => candidate.ko === city);
  if (!entry) return [];
  const id = entry.en.toLowerCase().replace(/\s+/g, '-');
  return [{ id, city: entry.ko, countryCode: entry.countryCode, items: items.map((item) => ({ ...item, id: `${id}-${item.id}` })) }];
});

/** 사전에 있는 나라(사전 순서)와 그 나라의 지역들 */
export const REGION_COUNTRIES: readonly RegionCountry[] = REGION_GUIDES.reduce<RegionCountry[]>((list, region) => {
  const found = list.find((country) => country.code === region.countryCode);
  if (found) found.regions.push(region);
  else list.push({ code: region.countryCode, name: countryByCode(region.countryCode)?.ko ?? region.countryCode, regions: [region] });
  return list;
}, []);

export function findRegionGuide(id: string): RegionGuide | undefined {
  return REGION_GUIDES.find((region) => region.id === id);
}

/**
 * 처음 고를 지역: 다음(또는 지금) 여행의 목적지 도시가 사전에 있으면 그 지역, 나라만 있으면 그 나라의 첫 지역,
 * 둘 다 없으면 사전의 첫 나라·첫 지역이에요.
 */
export function defaultRegionGuide(destination?: { city: string; countryCode: string }): RegionGuide {
  const first = REGION_GUIDES[0];
  if (!first) throw new Error('지역 사전이 비어 있어요');
  if (!destination) return first;
  return (
    REGION_GUIDES.find((region) => region.city === destination.city && region.countryCode === destination.countryCode) ??
    REGION_GUIDES.find((region) => region.countryCode === destination.countryCode) ??
    first
  );
}
