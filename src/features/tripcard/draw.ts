/**
 * 여행 카드 그리기 (캔버스 2D, 기기 안에서만). 세로 1080×1920 JPEG 한 장이에요.
 * 캔버스로 새로 그린 파일이라 원본 사진의 EXIF(위치·시각)는 남지 않아요.
 * 동선은 그림이에요: 순서만 맞고 실제 위치·거리·방향은 아니에요.
 */
import type { CardStyle, TripCardContent } from './model';

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1920;
export const CARD_QUALITY = 0.88;

// 파일 내용의 색이라 화면 테마(다크)를 따르지 않아요. 값은 tokens.css의 밝은 테마 그림 지도·잉크 색과 같아요.
const COLOR = {
  paper: '#f2e8cf',
  paperEdge: '#e6d7b2',
  fold: 'rgba(120, 92, 40, 0.09)',
  frame: '#fffcf3',
  shadow: 'rgba(60, 40, 10, 0.28)',
  ink: '#182838',
  boardInk: '#2e2a40',
  boardMuted: '#5e566b',
  path: '#c03c6e',
  white: '#ffffff',
  soft: 'rgba(255, 255, 255, 0.78)',
  lime: '#c9e680',
  pink: '#f5bcea',
  empty: '#e9dfc4',
} as const;

const MARGIN = 72;
const FOOTER_H = 268;

export interface CardFonts {
  display: string;
  body: string;
}

export interface CardImages {
  /** 머문 곳 번호 → 사진 (없으면 번호 쪽지로 그려요) */
  stops: ReadonlyMap<number, CanvasImageSource & { width: number; height: number }>;
  /** 사진 모양: 첫 장은 배경, 나머지는 아래 작은 사진 */
  photos: readonly (CanvasImageSource & { width: number; height: number })[];
}

type Ctx = CanvasRenderingContext2D;

const font = (weight: number, size: number, family: string) => `${weight} ${size}px ${family}`;

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** 칸을 꽉 채우게 잘라 그려요 (object-fit: cover, 세로 사진은 위쪽을 조금 더 남겨요) */
function drawCover(ctx: Ctx, image: CardImages['photos'][number], x: number, y: number, w: number, h: number): void {
  const scale = Math.max(w / image.width, h / image.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) * 0.42, sw, sh, x, y, w, h);
}

/** 너비에 맞게 뒤를 줄여요. 이모지·조합 글자가 반으로 잘리지 않게 글자 단위로 잘라요 */
export function ellipsize(text: string, max: number, measure: (value: string) => number): string {
  if (measure(text) <= max) return text;
  const chars = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? Array.from(new Intl.Segmenter('ko', { granularity: 'grapheme' }).segment(text), (part) => part.segment) : Array.from(text);
  while (chars.length > 1) {
    chars.pop();
    const next = `${chars.join('').trimEnd()}…`;
    if (measure(next) <= max) return next;
  }
  return '…';
}

/** 띄어쓰기에서 줄을 나눠요(안 들어가는 긴 낱말은 글자에서). 줄이 넘치면 마지막 줄을 줄여요 */
export function wrapText(text: string, max: number, lines: number, measure: (value: string) => number): string[] {
  const out: string[] = [];
  let line = '';
  const push = (value: string) => {
    if (value) out.push(value);
  };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (measure(next) <= max) {
      line = next;
      continue;
    }
    push(line);
    line = '';
    for (const char of Array.from(word)) {
      if (line && measure(line + char) > max) {
        push(line);
        line = '';
      }
      line += char;
    }
  }
  push(line);
  if (out.length <= lines) return out;
  return [...out.slice(0, lines - 1), ellipsize(out.slice(lines - 1).join(' '), max, measure)];
}

/** 제목: 두 줄 안에 들어갈 때까지 글자를 줄여요. 마지막 줄 아래 y를 돌려줘요 */
function drawTitle(ctx: Ctx, title: string, family: string, x: number, y: number, max: number, size: number, bottom = false): { top: number; bottom: number } {
  let lines: string[] = [];
  let px = size;
  for (; px >= size * 0.62; px -= 6) {
    ctx.font = font(400, px, family);
    lines = wrapText(title, max, 99, (value) => ctx.measureText(value).width);
    if (lines.length <= 2) break;
  }
  if (lines.length > 2) lines = wrapText(title, max, 2, (value) => ctx.measureText(value).width);
  const lead = px * 1.14;
  const top = bottom ? y - lead * lines.length : y;
  lines.forEach((line, index) => ctx.fillText(line, x, top + lead * index + px * 0.9));
  return { top, bottom: top + lead * lines.length };
}

function drawText(ctx: Ctx, text: string, x: number, y: number, max: number): void {
  ctx.fillText(ellipsize(text, max, (value) => ctx.measureText(value).width), x, y);
}

/** 아래 띠: 여행 일수 · 다녀온 곳 · 사진 */
function drawFooter(ctx: Ctx, content: TripCardContent, fonts: CardFonts): void {
  const y = CARD_HEIGHT - FOOTER_H;
  ctx.fillStyle = COLOR.ink;
  ctx.fillRect(0, y, CARD_WIDTH, FOOTER_H);
  const stats = statsOf(content);
  const width = (CARD_WIDTH - MARGIN * 2) / stats.length;
  stats.forEach(([value, label], index) => {
    const x = MARGIN + width * index;
    ctx.fillStyle = COLOR.white;
    ctx.font = font(700, 62, fonts.body);
    drawText(ctx, value, x, y + 100, width - 16);
    ctx.fillStyle = COLOR.soft;
    ctx.font = font(500, 34, fonts.body);
    drawText(ctx, label, x, y + 152, width - 16);
  });
  drawBrand(ctx, fonts, COLOR.soft, y + 222);
}

function drawBrand(ctx: Ctx, fonts: CardFonts, color: string, y: number): void {
  ctx.fillStyle = color;
  ctx.font = font(500, 28, fonts.body);
  ctx.fillText('TripDiary로 남긴 여행', MARGIN, y);
}

/** 0인 숫자는 적지 않아요 */
export function statsOf(content: TripCardContent): [value: string, label: string][] {
  const stats: [string, string][] = [[content.nights, '여행']];
  if (content.placeCount > 0) stats.push([`${content.placeCount}곳`, '다녀온 곳']);
  if (content.photoCount > 0) stats.push([`${content.photoCount}장`, '사진']);
  return stats;
}

// ───────────── 동선 ─────────────

export interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 기울기(도) */
  tilt: number;
}

/** 한 줄에 둘을 놓아도 가운데에서 겹치지 않는 너비 */
const SLOT_MAX_W = 450;
/** 같은 쪽 위아래 사진이 덮이지 않게 한 칸 내려가는 만큼 (높이의 비율) */
const SLOT_STEP = 0.55;

/** 폴라로이드 자리: 왼쪽·오른쪽을 오가며 아래로 내려가요. 칸이 좁으면 사진을 줄여 서로 덮지 않아요 */
export function routeSlots(count: number, top: number, bottom: number): Slot[] {
  if (count <= 0) return [];
  const area = Math.max(200, bottom - top);
  const TILTS = [-4, 3, -2, 4, -3, 2];
  if (count === 1) {
    const h = Math.min(area, 700);
    const w = h / 1.12;
    return [{ x: (CARD_WIDTH - w) / 2, y: top + (area - h) / 2, w, h, tilt: -3 }];
  }
  const w = Math.min(SLOT_MAX_W, area / (1 + SLOT_STEP * (count - 1)) / 1.12);
  const h = w * 1.12;
  const step = Math.min((area - h) / (count - 1), h * 0.86);
  const start = top + (area - h - step * (count - 1)) / 2;
  return Array.from({ length: count }, (_, index) => ({
    x: index % 2 === 0 ? MARGIN + 8 : CARD_WIDTH - MARGIN - 8 - w,
    y: start + step * index,
    w,
    h,
    tilt: TILTS[index % TILTS.length] ?? 0,
  }));
}

function drawPath(ctx: Ctx, slots: readonly Slot[], startY: number, endY: number): void {
  const centers = slots.map((slot) => ({ x: slot.x + slot.w / 2, y: slot.y + slot.h / 2 }));
  const first = centers[0];
  const last = centers.at(-1);
  if (!first || !last) return;
  ctx.save();
  ctx.strokeStyle = COLOR.path;
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.setLineDash([1, 27]);
  ctx.beginPath();
  ctx.moveTo(first.x + 260, startY);
  let before = { x: first.x + 260, y: startY };
  const curve = (to: { x: number; y: number }) => {
    const mid = (before.y + to.y) / 2;
    ctx.bezierCurveTo(before.x, mid, to.x, mid, to.x, to.y);
    before = to;
  };
  centers.forEach(curve);
  curve({ x: last.x < CARD_WIDTH / 2 ? CARD_WIDTH - 200 : 200, y: endY });
  ctx.stroke();
  ctx.restore();
}

function drawPolaroid(ctx: Ctx, slot: Slot, stop: TripCardContent['stops'][number], image: CardImages['photos'][number] | undefined, fonts: CardFonts): void {
  const pad = Math.round(slot.w * 0.055);
  const caption = Math.round(slot.h * 0.21);
  ctx.save();
  ctx.translate(slot.x + slot.w / 2, slot.y + slot.h / 2);
  ctx.rotate((slot.tilt * Math.PI) / 180);
  ctx.translate(-slot.w / 2, -slot.h / 2);
  ctx.shadowColor = COLOR.shadow;
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = COLOR.frame;
  ctx.fillRect(0, 0, slot.w, slot.h);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  const pw = slot.w - pad * 2;
  const ph = slot.h - pad - caption;
  if (image) drawCover(ctx, image, pad, pad, pw, ph);
  else {
    ctx.fillStyle = COLOR.empty;
    ctx.fillRect(pad, pad, pw, ph);
    ctx.fillStyle = COLOR.boardMuted;
    ctx.textAlign = 'center';
    ctx.font = font(400, Math.round(ph * 0.5), fonts.display);
    ctx.fillText(String(stop.no), slot.w / 2, pad + ph * 0.66);
  }
  if (stop.name) {
    ctx.fillStyle = COLOR.boardInk;
    ctx.textAlign = 'center';
    // 긴 이름은 글자를 조금 줄여 보고, 그래도 넘치면 뒤를 줄여요
    let size = Math.round(caption * 0.58);
    const smallest = size * 0.68;
    ctx.font = font(400, size, fonts.display);
    while (size > smallest && ctx.measureText(stop.name).width > pw) {
      size -= 1;
      ctx.font = font(400, size, fonts.display);
    }
    drawText(ctx, stop.name, slot.w / 2, slot.h - caption * 0.32, pw);
  }
  // 순서 번호
  const r = Math.round(slot.w * 0.085);
  ctx.beginPath();
  ctx.arc(pad * 0.7, pad * 0.7, r, 0, Math.PI * 2);
  ctx.fillStyle = COLOR.path;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = COLOR.frame;
  ctx.stroke();
  ctx.fillStyle = COLOR.white;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(700, Math.round(r * 1.12), fonts.body);
  ctx.fillText(String(stop.no), pad * 0.7, pad * 0.7 + r * 0.06);
  ctx.restore();
}

function drawPaper(ctx: Ctx): void {
  const shade = ctx.createRadialGradient(CARD_WIDTH * 0.5, CARD_HEIGHT * 0.42, 300, CARD_WIDTH * 0.5, CARD_HEIGHT * 0.45, 1250);
  shade.addColorStop(0, COLOR.paper);
  shade.addColorStop(1, COLOR.paperEdge);
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  // 접은 자국
  ctx.fillStyle = COLOR.fold;
  for (const x of [CARD_WIDTH / 3, (CARD_WIDTH / 3) * 2]) ctx.fillRect(x, 0, 3, CARD_HEIGHT);
  for (const y of [640, 1240]) ctx.fillRect(0, y, CARD_WIDTH, 3);
}

function drawRoute(ctx: Ctx, content: TripCardContent, images: CardImages, fonts: CardFonts): void {
  drawPaper(ctx);
  ctx.fillStyle = COLOR.boardInk;
  let y = drawTitle(ctx, content.title, fonts.display, MARGIN, 118, CARD_WIDTH - MARGIN * 2, 116).bottom;
  const sub = [content.cities, content.dates].filter(Boolean).join(' · ');
  if (sub) {
    ctx.fillStyle = COLOR.boardMuted;
    ctx.font = font(500, 40, fonts.body);
    drawText(ctx, sub, MARGIN, y + 48, CARD_WIDTH - MARGIN * 2);
    y += 60;
  }
  const footerTop = CARD_HEIGHT - FOOTER_H;
  const more = content.moreStops > 0;
  const slots = routeSlots(content.stops.length, y + 56, footerTop - (more ? 104 : 60));
  drawPath(ctx, slots, y + 40, footerTop - 26);
  content.stops.forEach((stop, index) => {
    const slot = slots[index];
    if (slot) drawPolaroid(ctx, slot, stop, images.stops.get(stop.no), fonts);
  });
  if (more) {
    const text = `그리고 ${content.moreStops}곳 더`;
    ctx.font = font(400, 50, fonts.display);
    const w = ctx.measureText(text).width + 56;
    const left = content.stops.length % 2 === 1;
    const x = left ? CARD_WIDTH - MARGIN - w : MARGIN;
    roundRect(ctx, x, footerTop - 104, w, 74, 37);
    ctx.fillStyle = COLOR.frame;
    ctx.fill();
    ctx.fillStyle = COLOR.boardInk;
    ctx.fillText(text, x + 28, footerTop - 51);
  }
  drawFooter(ctx, content, fonts);
}

// ───────────── 사진 ─────────────

function stopNames(content: TripCardContent): string[] {
  return [...new Set(content.stops.flatMap((stop) => (stop.name ? [stop.name] : [])))];
}

function drawPhoto(ctx: Ctx, content: TripCardContent, images: CardImages, fonts: CardFonts): void {
  const [hero, ...rest] = images.photos;
  ctx.fillStyle = COLOR.ink;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  if (hero) drawCover(ctx, hero, 0, 0, CARD_WIDTH, CARD_HEIGHT);
  // 가장 밝은 사진에서도 흰 글자가 읽히게 아래쪽을 진하게
  const scrim = ctx.createLinearGradient(0, CARD_HEIGHT * 0.42, 0, CARD_HEIGHT);
  scrim.addColorStop(0, 'rgba(12, 22, 30, 0)');
  scrim.addColorStop(0.42, 'rgba(12, 22, 30, 0.66)');
  scrim.addColorStop(1, 'rgba(12, 22, 30, 0.86)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, CARD_HEIGHT * 0.42, CARD_WIDTH, CARD_HEIGHT * 0.58);

  let y = CARD_HEIGHT - 72;
  drawBrand(ctx, fonts, COLOR.soft, y);
  y -= 70;
  const small = rest.slice(0, 3);
  if (small.length > 0) {
    const gap = 24;
    const w = (CARD_WIDTH - MARGIN * 2 - gap * 2) / 3;
    const h = w * 0.78;
    small.forEach((image, index) => {
      const x = MARGIN + (w + gap) * index;
      ctx.save();
      roundRect(ctx, x, y - h, w, h, 26);
      ctx.clip();
      drawCover(ctx, image, x, y - h, w, h);
      ctx.restore();
      roundRect(ctx, x, y - h, w, h, 26);
      ctx.lineWidth = 5;
      ctx.strokeStyle = COLOR.white;
      ctx.stroke();
    });
    y -= h + 56;
  } else y -= 16;
  ctx.fillStyle = COLOR.white;
  ctx.font = font(500, 40, fonts.body);
  const names = stopNames(content).slice(0, 4).join(' · ');
  for (const line of [names, content.dates]) {
    if (!line) continue;
    drawText(ctx, line, MARGIN, y, CARD_WIDTH - MARGIN * 2);
    y -= 60;
  }
  ctx.font = font(700, 44, fonts.body);
  drawText(ctx, [...statsOf(content).map(([value], index) => (index === 2 ? `사진 ${value}` : value))].join(' · '), MARGIN, y, CARD_WIDTH - MARGIN * 2);
  drawTitle(ctx, content.title, fonts.display, MARGIN, y - 52, CARD_WIDTH - MARGIN * 2, 128, true);
}

// ───────────── 숫자 ─────────────

function drawNumber(ctx: Ctx, content: TripCardContent, fonts: CardFonts): void {
  ctx.fillStyle = COLOR.ink;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.fillStyle = COLOR.white;
  const title = drawTitle(ctx, content.title, fonts.display, MARGIN, 150, CARD_WIDTH - MARGIN * 2, 116);
  const sub = [content.cities, content.dates].filter(Boolean).join(' · ');
  if (sub) {
    ctx.fillStyle = COLOR.soft;
    ctx.font = font(500, 40, fonts.body);
    drawText(ctx, sub, MARGIN, title.bottom + 48, CARD_WIDTH - MARGIN * 2);
  }
  // 큰 숫자: 다녀온 곳이 없으면 여행한 날
  const places = content.placeCount > 0;
  const big = places ? String(content.placeCount) : String(content.nights === '당일' ? 1 : Number(/(\d+)일/.exec(content.nights)?.[1] ?? 1));
  let size = 640;
  ctx.font = font(800, size, fonts.body);
  while (size > 260 && ctx.measureText(big).width > CARD_WIDTH - MARGIN * 2) {
    size -= 20;
    ctx.font = font(800, size, fonts.body);
  }
  ctx.fillStyle = COLOR.lime;
  ctx.fillText(big, MARGIN - size * 0.05, 1130);
  ctx.fillStyle = COLOR.white;
  ctx.font = font(700, 70, fonts.body);
  ctx.fillText(places ? '곳을 다녀왔어요' : '일 동안 여행했어요', MARGIN, 1258);
  const names = stopNames(content).join(' · ');
  if (names) {
    ctx.fillStyle = COLOR.soft;
    ctx.font = font(500, 40, fonts.body);
    wrapText(names, CARD_WIDTH - MARGIN * 2, 2, (value) => ctx.measureText(value).width).forEach((line, index) => ctx.fillText(line, MARGIN, 1334 + index * 58));
  }

  const rows = statsOf(content).filter(([, label]) => label !== '다녀온 곳' && (places || label !== '여행'));
  if (content.cityCount > 1) rows.push([`${content.cityCount}곳`, '도시']);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  if (rows.length > 0) ctx.fillRect(MARGIN, 1450, CARD_WIDTH - MARGIN * 2, 3);
  const width = (CARD_WIDTH - MARGIN * 2) / Math.max(1, rows.length);
  rows.forEach(([value, label], index) => {
    const x = MARGIN + width * index;
    ctx.fillStyle = COLOR.pink;
    ctx.font = font(700, 72, fonts.body);
    drawText(ctx, value, x, 1572, width - 16);
    ctx.fillStyle = COLOR.soft;
    ctx.font = font(500, 36, fonts.body);
    drawText(ctx, label, x, 1630, width - 16);
  });
  drawBrand(ctx, fonts, COLOR.soft, CARD_HEIGHT - 96);
}

export function drawCard(ctx: Ctx, style: CardStyle, content: TripCardContent, images: CardImages, fonts: CardFonts): void {
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (style === 'route') drawRoute(ctx, content, images, fonts);
  else if (style === 'photo') drawPhoto(ctx, content, images, fonts);
  else drawNumber(ctx, content, fonts);
}
