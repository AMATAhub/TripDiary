import { memo } from 'react';
import { type BoardMove, type BoardStop, TravelBoardMap } from '@/ui/TravelBoardMap';
import styles from './photoflow.module.css';

/** 완성된 그림 여행 지도의 모양만 보여 주는 고정 견본 (사진·네트워크 없음, 꾸밈이라 화면 읽기·키보드에서는 빠져요) */
const STOPS: readonly BoardStop[] = [
  { id: 's1', name: '카페', time: '09:10', photoCount: 3, day: 'd1', dayLabel: '1일 차', daySub: '첫째 날' },
  { id: 's2', name: '시장', time: '11:30', photoCount: 2, day: 'd1', dayLabel: '1일 차' },
  { id: 's3', name: '전망대', time: '15:20', photoCount: 4, day: 'd1', dayLabel: '1일 차' },
  { id: 's4', name: '해변', time: '10:00', photoCount: 5, day: 'd2', dayLabel: '2일 차', daySub: '둘째 날' },
  { id: 's5', name: '미술관', time: '13:40', photoCount: 2, day: 'd2', dayLabel: '2일 차' },
  { id: 's6', name: '숙소', time: '19:00', photoCount: 1, day: 'd2', dayLabel: '2일 차', lodging: true },
];
const MOVES: readonly (BoardMove | undefined)[] = [
  { mode: 'walk', text: '' },
  { mode: 'transit', text: '' },
  { mode: 'night', text: '' },
  { mode: 'drive', text: '' },
  { mode: 'walk', text: '' },
];
/** 견본 사진 자리의 색 (그림 지도 스티커 색 토큰을 돌려 써요 — 다크 모드에서도 토큰이 바뀌어요) */
const tint = (stop: BoardStop) => `var(--board-sticker-${((Number(stop.id.slice(1)) || 1) - 1) % 5 + 1})`;

const renderPhoto = (stop: BoardStop) => <span className={styles.samplePhoto} style={{ background: `linear-gradient(160deg, ${tint(stop)}, var(--board-paper-shade))` }} />;

/** 고르기 상자 안쪽 배경: 가운데로 갈수록 옅어져서 글자는 그대로 또렷해요 */
export const SampleBoard = memo(function SampleBoard() {
  return (
    <div className={styles.pickBg} aria-hidden="true" inert>
      <TravelBoardMap stops={STOPS} moves={MOVES} renderPhoto={renderPhoto} label="견본 지도" seed="sample" className={styles.pickBoard} />
    </div>
  );
});
