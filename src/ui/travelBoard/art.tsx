/**
 * 그림 여행 지도의 손그림 — 모두 이 저장소에서 직접 그린 SVG예요(외부 그림·서체 없음, 저작권 걱정 없음).
 * 스티커(이동 수단·숙소)·출발 깃발·도착 핀·날 도장·낙서(언덕·파도·나무·구름·별·나침반…).
 * 모두 꾸밈이라 화면 읽기에서는 숨겨요(같은 내용은 머문 곳 목록 글로 읽어요).
 */
import type { BoardMode, DoodleKind } from './layout';
import styles from '../TravelBoardMap.module.css';

/** 24칸 그림판 기준 아이콘 선 (스티커 안) */
const ICONS: Record<BoardMode | 'house', { d: string; fill?: string; dots?: [number, number, number][] }> = {
  // 운동화 옆모습
  walk: { d: 'M3 15.8c0-2.7 1.1-5.3 2.5-6.8l3.6 2.3c2.4 1.2 5.6 1.8 8.5 2.3 2 .4 3.4 1.6 3.4 3.3V18H3zM3 18h18M9.2 11.8l1.3-1.7M11.8 12.7l1-1.6M14.6 13.4l.8-1.4', fill: 'M3 15.8c0-2.7 1.1-5.3 2.5-6.8l3.6 2.3c2.4 1.2 5.6 1.8 8.5 2.3 2 .4 3.4 1.6 3.4 3.3V18H3z' },
  // 동그란 버스
  transit: { d: 'M5.2 4.6h13.6a1.7 1.7 0 0 1 1.7 1.7v10.6H3.5V6.3a1.7 1.7 0 0 1 1.7-1.7zM3.5 11.2h17M12 4.8v6.2M3.5 14h2M18.5 14h2', fill: 'M5.2 4.6h13.6a1.7 1.7 0 0 1 1.7 1.7v10.6H3.5V6.3a1.7 1.7 0 0 1 1.7-1.7z', dots: [[7.4, 18.6, 1.8], [16.6, 18.6, 1.8]] },
  // 작은 자동차
  drive: { d: 'M3 16.2v-3.3c0-.9.6-1.6 1.4-1.8l2.6-.7 2-3.5c.3-.5.8-.8 1.4-.8h3.4c.6 0 1.1.3 1.4.8l2 3.5 2.4.7c.8.2 1.4.9 1.4 1.8v3.3zM8.7 10.4l1.4-2.5h3.9l1.4 2.5z', fill: 'M3 16.2v-3.3c0-.9.6-1.6 1.4-1.8l2.6-.7 2-3.5c.3-.5.8-.8 1.4-.8h3.4c.6 0 1.1.3 1.4.8l2 3.5 2.4.7c.8.2 1.4.9 1.4 1.8v3.3z', dots: [[7.6, 16.8, 2], [16.4, 16.8, 2]] },
  // 앞코가 둥근 고속 열차
  train: { d: 'M2.8 6.4h9.4c4.6 0 8.2 3.6 9 7.4.2 1-.6 1.8-1.6 1.8H2.8zM2.8 10.4h5M10.6 10.4h5.8M2.8 18.6h18.4M6 15.8v2.6M12 15.8v2.6M18 15.8v2.6', fill: 'M2.8 6.4h9.4c4.6 0 8.2 3.6 9 7.4.2 1-.6 1.8-1.6 1.8H2.8z' },
  // 비행기 (오른쪽으로)
  flight: { d: 'M21 12.3c0-.8-.7-1.3-1.5-1.3h-4.7L9.9 4H8l2.4 7H6.2L4.6 8.8H3.2l.9 3.4-.9 3.4h1.4l1.6-2.2h4.2L8 20h1.9l4.9-7h4.7c.8 0 1.5-.5 1.5-.7z', fill: 'M21 12.3c0-.8-.7-1.3-1.5-1.3h-4.7L9.9 4H8l2.4 7H6.2L4.6 8.8H3.2l.9 3.4-.9 3.4h1.4l1.6-2.2h4.2L8 20h1.9l4.9-7h4.7c.8 0 1.5-.5 1.5-.7z' },
  // 어디로인지 모르는 이동: 꼬불 화살표
  unknown: { d: 'M4 17c2-6 6-8.4 9-6.4s1.2 6-2 4.2c-2.6-1.5.6-8.3 7.6-8.3M16.4 4.4l2.4 2.1-2 2.6' },
  // 밤을 지나 다음 날로: 초승달 + 별
  night: { d: 'M15.4 4.2a7.6 7.6 0 1 0 4.4 12.6 6.1 6.1 0 0 1-4.4-12.6zM6.2 4.6l.5 1.3 1.4.5-1.4.5-.5 1.3-.5-1.3-1.4-.5 1.4-.5z', fill: 'M15.4 4.2a7.6 7.6 0 1 0 4.4 12.6 6.1 6.1 0 0 1-4.4-12.6z' },
  // 숙소: 작은 집
  house: { d: 'M3.8 11.4L12 4.6l8.2 6.8M6 9.8V19h12V9.8M10.4 19v-4.4h3.2V19', fill: 'M6 9.8L12 5l6 4.8V19H6z' },
};

/** 스티커 바탕색 (5가지 파스텔) */
const STICKER_TONE: Record<BoardMode | 'house', number> = { walk: 2, transit: 3, drive: 4, train: 2, flight: 1, unknown: 5, night: 4, house: 1 };

function IconLines({ kind }: { kind: BoardMode | 'house' }) {
  const icon = ICONS[kind];
  return (
    <>
      {icon.fill ? <path d={icon.fill} className={styles.iconFill} /> : null}
      <path d={icon.d} className={styles.iconLine} />
      {icon.dots?.map(([x, y, r]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={r} className={styles.iconDot} />)}
    </>
  );
}

/** 둥근 다이컷 스티커 (가운데 0,0 · 지름 size) */
export function Sticker({ mode, size, tilt = 0 }: { mode: BoardMode | 'house'; size: number; tilt?: number }) {
  const r = size / 2;
  return (
    <g transform={`rotate(${tilt})`}>
      <circle r={r} className={styles.stickerRim} />
      <circle r={r - 2.6} className={styles[`tone${STICKER_TONE[mode]}`]} />
      <g transform={`translate(${-r * 0.62} ${-r * 0.62}) scale(${(r * 1.24) / 24})`}>
        <IconLines kind={mode} />
      </g>
    </g>
  );
}

/** 폴라로이드 귀퉁이에 붙이는 숙소 스티커 (HTML 안 작은 SVG) */
export function HouseSticker() {
  return (
    <svg className={styles.house} viewBox="-12 -12 24 24" aria-hidden="true" focusable="false">
      <Sticker mode="house" size={23} tilt={8} />
    </svg>
  );
}

/** 출발 깃발 (기둥 아래가 0,0): 펄럭이는 천에 "출발" */
export function StartFlag() {
  return (
    <g className={styles.marker}>
      <ellipse cx={0.5} cy={1.5} rx={7} ry={2.2} className={styles.groundShadow} />
      <path d="M0.5 1.5C0 -14 0.9 -30 0.2 -48" className={styles.pole} />
      <path d="M0.6 -47C9 -50.6 17 -43.4 42 -46.8L40.6 -26.4C17 -23.6 9.4 -30.4 0.8 -27.6Z" className={styles.flagCloth} />
      <circle cx={0.2} cy={-49.4} r={2.3} className={styles.poleCap} />
      <text x={20.5} y={-31.6} className={styles.flagText}>
        출발
      </text>
    </g>
  );
}

/** 도착 핀 (핀 끝이 0,0) */
export function EndPin() {
  return (
    <g className={styles.marker}>
      <ellipse cx={0} cy={0.5} rx={7} ry={2.2} className={styles.groundShadow} />
      <path d="M0 0C-2.6 -7.6 -11 -13.6 -11 -22.6A11 11 0 1 1 11 -22.6C11 -13.6 2.6 -7.6 0 0Z" className={styles.pinBody} />
      <path d="M0 -29.2l2 4.3 4.6.5-3.4 3.1 1 4.6L0 -19l-4.2 2.3 1-4.6-3.4-3.1 4.6-.5z" className={styles.pinStar} />
      <text x={15} y={-19} className={styles.markerText}>
        도착
      </text>
    </g>
  );
}

/** "n일 차" 고무 도장 (가운데 0,0) */
export function DayStamp({ w, h, title, sub }: { w: number; h: number; title: string; sub?: string }) {
  return (
    <g className={styles.stamp}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={7} className={styles.stampOuter} />
      <rect x={-w / 2 + 3.5} y={-h / 2 + 3.5} width={w - 7} height={h - 7} rx={4.5} className={styles.stampInner} />
      <text x={0} y={sub ? -1.5 : 5} className={styles.stampTitle}>
        {title}
      </text>
      {sub ? (
        <text x={0} y={13} className={styles.stampSub}>
          {sub}
        </text>
      ) : null}
    </g>
  );
}

/** 48칸 그림판 낙서: 선(ink) + 연한 물감(wash) */
const DOODLES: Record<DoodleKind, { ink: string; wash?: string; washTone?: number; solid?: string }> = {
  hills: { ink: 'M2 36c5-9 11-12 17-5 4-8 10-12 16-7 4 3 8 7 11 12M8 41l1.2-3.2M14 42l1-3M31 41l1.4-3M37 42.5l.8-2.8', wash: 'M2 36c5-9 11-12 17-5 4-8 10-12 16-7 4 3 8 7 11 12z', washTone: 2 },
  waves: { ink: 'M3 17c4-4 8-4 11.5 0s8 4 11.5 0 8-4 11.5 0 5.5 3 7 2.6M5 27c4-4 8-4 11.5 0s8 4 11.5 0 8-4 11.5 0M3 37c4-4 8-4 11.5 0s8 4 11.5 0 8-4 11.5 0 5.5 3 7 2.6' },
  tree: { ink: 'M24 45V28.5M24 34l-4.6-3.4M24 31.6l4-2.6M24.4 6.5c7 .2 12.4 5 12 11.4-.3 6-5.4 10-12.2 9.9C17.4 27.6 12 23.8 12 17.8c0-6.4 5.2-11.5 12.4-11.3z', wash: 'M24.4 6.5c7 .2 12.4 5 12 11.4-.3 6-5.4 10-12.2 9.9C17.4 27.6 12 23.8 12 17.8c0-6.4 5.2-11.5 12.4-11.3z', washTone: 2 },
  mountain: { ink: 'M3 41L17.6 15.4l7.4 10.4 5-6.4L45 41zM13.2 23.2l4.4-7.8 4.4 6.2-3-1.2z', wash: 'M3 41L17.6 15.4l7.4 10.4 5-6.4L45 41z', washTone: 3 },
  cloud: { ink: 'M11 33c-5.4.2-7.6-6.2-3.2-9.2-.3-6.2 7-8.4 10.4-4.2 2.2-6.4 12.6-6.4 14.4.4 6.4-1 9.4 6.4 4.8 10.4-1 1.8-3 2.6-5.2 2.6z', wash: 'M11 33c-5.4.2-7.6-6.2-3.2-9.2-.3-6.2 7-8.4 10.4-4.2 2.2-6.4 12.6-6.4 14.4.4 6.4-1 9.4 6.4 4.8 10.4-1 1.8-3 2.6-5.2 2.6z', washTone: 3 },
  star: { ink: 'M24 5.6l5.2 11 12 1.6-8.8 8.2 2.4 11.8L24 32.4l-10.8 5.8 2.4-11.8-8.8-8.2 12-1.6z', wash: 'M24 5.6l5.2 11 12 1.6-8.8 8.2 2.4 11.8L24 32.4l-10.8 5.8 2.4-11.8-8.8-8.2 12-1.6z', washTone: 4 },
  sparkle: { ink: 'M24 7c1.2 9.2 4.4 13.4 14.4 16.6-10 2.2-13.2 6.4-14.4 16.4-1.2-10-4.4-14.2-14.4-16.4C19.6 20.4 22.8 16.2 24 7z', wash: 'M24 7c1.2 9.2 4.4 13.4 14.4 16.6-10 2.2-13.2 6.4-14.4 16.4-1.2-10-4.4-14.2-14.4-16.4C19.6 20.4 22.8 16.2 24 7z', washTone: 4 },
  compass: { ink: 'M24 9.6c9.4-.2 16.6 7 16.4 16.4-.2 9-7.4 16-16.6 15.8-9-.2-15.8-7.4-15.6-16.2C8.4 16.6 15.2 9.8 24 9.6zM24 13.4v3M24 36v3M11.6 25.6h3M33.4 25.6h3M21.6 7V1.4l4.8 5.6V1.4', wash: 'M24 13.6l3.4 12-3.4 12-3.4-12z', washTone: 1, solid: 'M24 13.6l3.4 12h-6.8z' },
  camera: { ink: 'M7 17.6h8l3-4.4h11.4l3 4.4H41v19.6H7zM24 21.4c3.6 0 6 2.6 6 5.8s-2.6 5.8-6 5.8-6-2.6-6-5.8 2.6-5.8 6-5.8zM35 21.4h2.4', wash: 'M7 17.6h8l3-4.4h11.4l3 4.4H41v19.6H7z', washTone: 5 },
  food: { ink: 'M24 8.4c4.2-.2 16.4 19.8 16 24.2-.4 4-6.4 5.8-16.2 5.8-9.6 0-15.8-1.8-15.8-6 0-4.2 11.8-23.8 16-24z', wash: 'M24 8.4c4.2-.2 16.4 19.8 16 24.2-.4 4-6.4 5.8-16.2 5.8-9.6 0-15.8-1.8-15.8-6 0-4.2 11.8-23.8 16-24z', washTone: 0, solid: 'M18.6 29.4h10.8v9H18.6z' },
  bird: { ink: 'M6 22c3.6-4.4 7.6-4.4 10.2-.2 2.8-4.2 6.6-4.2 10 .2M24 32c2.6-3 5.4-3 7.4-.2 2-2.8 4.8-2.8 7.4.2' },
  heart: { ink: 'M24 39C14.4 32 8 26.8 8 19.6c0-5 4-8.4 8.2-8.4 3.8 0 6 2.6 7.8 5.8 1.8-3.2 4-5.8 7.8-5.8 4.2 0 8.2 3.4 8.2 8.4 0 7.2-6.4 12.4-16 19.4z', wash: 'M24 39C14.4 32 8 26.8 8 19.6c0-5 4-8.4 8.2-8.4 3.8 0 6 2.6 7.8 5.8 1.8-3.2 4-5.8 7.8-5.8 4.2 0 8.2 3.4 8.2 8.4 0 7.2-6.4 12.4-16 19.4z', washTone: 0 },
  sun: { ink: 'M24 16.2c4.4 0 7.8 3.4 7.8 7.8s-3.4 7.8-7.8 7.8-7.8-3.4-7.8-7.8 3.4-7.8 7.8-7.8zM24 6v5M24 37v5M6 24h5M37 24h5M11.4 11.4l3.4 3.4M33.2 33.2l3.4 3.4M36.6 11.4l-3.4 3.4M14.8 33.2l-3.4 3.4', wash: 'M24 16.2c4.4 0 7.8 3.4 7.8 7.8s-3.4 7.8-7.8 7.8-7.8-3.4-7.8-7.8 3.4-7.8 7.8-7.8z', washTone: 4 },
};

export function Doodle({ kind, x, y, size, rotate }: { kind: DoodleKind; x: number; y: number; size: number; rotate: number }) {
  const art = DOODLES[kind];
  const k = size / 48;
  return (
    <g transform={`translate(${(x - size / 2).toFixed(1)} ${(y - size / 2).toFixed(1)}) rotate(${rotate} ${(size / 2).toFixed(1)} ${(size / 2).toFixed(1)}) scale(${k.toFixed(3)})`} className={styles.doodle}>
      {art.wash ? <path d={art.wash} className={styles[`wash${art.washTone ?? 1}`]} /> : null}
      {art.solid ? <path d={art.solid} className={styles.doodleSolid} /> : null}
      <path d={art.ink} className={styles.doodleInk} />
    </g>
  );
}
