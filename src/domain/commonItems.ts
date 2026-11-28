/**
 * 공용 일정 샘플: 어느 여행지에서나 일정 사이사이에 넣는 것들(잠·식사·이동·여행 준비 등).
 * 일정 만들기 ② 일정 선택의 검색에서 여행지와 상관없이 나와요. 고른 빈 시간에 "빠른 채우기" 일정으로 들어가요(가고 싶은 곳 수에는 안 들어가요).
 *
 * 항목은 여행 일정표 안내들을 다시 확인해 골랐어요(2026-11-27):
 * - 공항까지 이동 시간·체크인 시간을 넉넉히, 지도 앱 예상의 1.5~2배를 이동으로 잡기, 하루 1~2시간 여유 블록 비워 두기,
 *   식사·휴식·재충전 시간 확보, 환전(공항 소액·현지 ATM), eSIM 확인, 짐 정리 — Trip.com 해외여행 체크리스트, 비즈폼 일정표 양식,
 *   ClickUp·Stippl 일정표 가이드, AhaSlides 일정 예시, 트립스토어 일정표 가이드.
 */
import type { BlockKind } from './dayPlan';

export interface CommonItem {
  /** 고유 키 (검색·테스트용) */
  key: string;
  name: string;
  /** 빠른 채우기 종류(색·아이콘) */
  kind: BlockKind;
  /** 보통 걸리는 시간(분) — 빈 시간을 1칸만 골랐을 때 참고로 보여 줘요 */
  minutes: number;
  /** 검색에 함께 걸리는 다른 말 */
  keywords: string;
  hint: string;
}

export const COMMON_ITEMS: readonly CommonItem[] = [
  { key: 'sleep', name: '취침', kind: 'sleep', minutes: 480, keywords: '잠 수면 밤', hint: '밤 잠자기' },
  { key: 'nap', name: '낮잠·숙소 휴식', kind: 'rest', minutes: 60, keywords: '휴식 쉬기 재충전', hint: '오후에 숙소에서 쉬기' },
  { key: 'breakfast', name: '아침 식사', kind: 'meal', minutes: 60, keywords: '조식 밥 식사', hint: '호텔 조식·근처 식당' },
  { key: 'lunch', name: '점심 식사', kind: 'meal', minutes: 60, keywords: '밥 식사', hint: '점심' },
  { key: 'dinner', name: '저녁 식사', kind: 'meal', minutes: 90, keywords: '밥 식사 석식', hint: '저녁' },
  { key: 'cafe', name: '카페·간식', kind: 'meal', minutes: 45, keywords: '커피 디저트 쉬기', hint: '쉬어 가기' },
  { key: 'getready', name: '씻기·외출 준비', kind: 'rest', minutes: 45, keywords: '샤워 준비 여행 준비', hint: '아침 준비' },
  { key: 'packing', name: '짐 싸기·정리', kind: 'rest', minutes: 30, keywords: '짐 정리 캐리어 여행 준비', hint: '체크아웃 전·출발 전' },
  { key: 'checkin', name: '숙소 체크인·짐 맡기기', kind: 'move', minutes: 30, keywords: '호텔 체크인 짐', hint: '보통 오후 3시 이후' },
  { key: 'checkout', name: '숙소 체크아웃', kind: 'move', minutes: 30, keywords: '호텔 체크아웃 짐', hint: '보통 오전 11시 전' },
  { key: 'to-airport', name: '공항 이동', kind: 'move', minutes: 90, keywords: '공항 가기 이동 택시 버스', hint: '지도 예상 시간의 1.5~2배로' },
  { key: 'departure', name: '출국 수속·탑승 대기', kind: 'move', minutes: 150, keywords: '공항 체크인 수속 출국 심사 면세', hint: '국제선은 출발 2시간 30분 전 도착' },
  { key: 'arrival', name: '입국 심사·짐 찾기', kind: 'move', minutes: 60, keywords: '공항 도착 입국 수하물', hint: '도착 뒤 1시간쯤' },
  { key: 'transit', name: '이동(대중교통·택시)', kind: 'move', minutes: 30, keywords: '이동 지하철 버스 택시 그랩', hint: '다음 장소로' },
  { key: 'rentcar-pick', name: '렌터카 픽업', kind: 'move', minutes: 45, keywords: '렌트카 차 빌리기', hint: '서류·보험 확인' },
  { key: 'rentcar-return', name: '렌터카 반납', kind: 'move', minutes: 45, keywords: '렌트카 반납 주유', hint: '주유 후 반납' },
  { key: 'exchange', name: '환전·ATM', kind: 'free', minutes: 30, keywords: '환전 돈 현금 ATM 인출', hint: '공항은 소액만' },
  { key: 'esim', name: '유심·eSIM 개통', kind: 'free', minutes: 20, keywords: '유심 이심 eSIM 데이터 와이파이', hint: '도착하자마자' },
  { key: 'market', name: '마트·편의점 장보기', kind: 'free', minutes: 45, keywords: '마트 장보기 편의점 쇼핑', hint: '물·간식·생필품' },
  { key: 'souvenir', name: '기념품 쇼핑', kind: 'free', minutes: 60, keywords: '기념품 선물 쇼핑', hint: '마지막 날 오전에 많이 해요' },
  { key: 'massage', name: '마사지·스파', kind: 'rest', minutes: 90, keywords: '마사지 스파 휴식', hint: '이동 많은 날 저녁' },
  { key: 'pool', name: '수영장·숙소 부대시설', kind: 'rest', minutes: 90, keywords: '수영장 풀 호텔 쉬기', hint: '휴양지에서' },
  { key: 'laundry', name: '빨래', kind: 'rest', minutes: 60, keywords: '세탁 빨래 코인세탁', hint: '긴 여행 중간에' },
  { key: 'buffer', name: '여유 시간', kind: 'free', minutes: 60, keywords: '여유 비워두기 버퍼 지연 쉬기', hint: '지연·피로 대비 1~2시간' },
];

/** 이름·다른 말로 찾아요 (빈 검색어면 모두) */
export function searchCommonItems(query: string): CommonItem[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, '');
  if (!q) return [...COMMON_ITEMS];
  return COMMON_ITEMS.filter((item) => `${item.name}${item.keywords}`.toLowerCase().replace(/\s+/g, '').includes(q));
}
