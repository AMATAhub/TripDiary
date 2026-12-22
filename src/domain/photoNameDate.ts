/**
 * 사진 파일 이름에서 촬영 시각·번호 읽기 (순수 함수).
 * 메신저나 앱을 거치며 EXIF가 지워져도 카메라가 붙인 이름은 남는 때가 많아요. 사실(EXIF)이 아니라 추정이라 확인한 순간으로 저장하지 않아요.
 * 카카오톡·WhatsApp 등은 이름의 날짜가 "보낸 날"이라 쓰지 않아요.
 */
import { isValidDate, isValidTime } from './date';

export interface NameTime {
  /** YYYY-MM-DDTHH:mm:ss 벽시계 값 */
  wall: string;
  /** 이름의 시각이 UTC예요 (Pixel의 PXL_) */
  utc?: boolean;
}

/** 이름 맨 앞이 카메라·화면 저장이 붙이는 말인 것만 (IMG_20190501_101112, 20190501_101112, Screenshot_20190501-101112 …) */
const CAMERA = /^(?:(IMG|VID|MVIMG|PANO|BURST|PXL|DSC|DSCF|P|Screenshot|Screen_Recording|Photo|photo)[_ -]?)?((?:19|20)\d{2})[-_.]?(\d{2})[-_.]?(\d{2})[-_ T.]{1,4}(\d{2})[-_.:]?(\d{2})[-_.:]?(\d{2})(?!\d{4})/;

export function timeFromFileName(fileName: string): NameTime | undefined {
  const match = CAMERA.exec(fileName.trim());
  if (!match) return undefined;
  const [, prefix, year, month, day, hour, minute, second] = match;
  const date = `${year}-${month}-${day}`;
  if (!isValidDate(date) || !isValidTime(`${hour}:${minute}`) || Number(second) > 59) return undefined;
  return { wall: `${date}T${hour}:${minute}:${second}`, ...(prefix === 'PXL' ? { utc: true } : {}) };
}

/** 이름 끝 번호 (IMG_1234.JPG → {prefix: 'IMG_', number: 1234}). 앞부분이 같은 것끼리만 견줘요 */
export function fileNumber(fileName: string): { prefix: string; number: number } | undefined {
  const base = fileName.trim().replace(/\.[A-Za-z0-9]{2,5}$/, '');
  const match = /^(.*?)(\d{1,9})$/.exec(base);
  return match ? { prefix: match[1] as string, number: Number(match[2]) } : undefined;
}

/**
 * 이름 번호가 이어지는 방향: 이웃한 두 이름 중 번호가 커지는 비율 (견줄 짝이 3개보다 적으면 undefined).
 * 앞부분이 다른 이름끼리는 견주지 않아요.
 */
export function risingShare(fileNames: readonly string[]): number | undefined {
  let up = 0;
  let pairs = 0;
  for (let i = 1; i < fileNames.length; i += 1) {
    const a = fileNumber(fileNames[i - 1] as string);
    const b = fileNumber(fileNames[i] as string);
    if (!a || !b || a.prefix !== b.prefix || a.number === b.number) continue;
    pairs += 1;
    if (b.number > a.number) up += 1;
  }
  return pairs >= 3 ? up / pairs : undefined;
}

/** later의 이름 번호가 모두 earlier보다 앞인지 (나중에 올렸지만 먼저 찍은 사진) */
export function namesComeBefore(later: readonly string[], earlier: readonly string[]): boolean {
  const a = later.map(fileNumber);
  const b = earlier.map(fileNumber);
  const prefix = a[0]?.prefix;
  if (a.length === 0 || b.length === 0 || prefix === undefined) return false;
  if (![...a, ...b].every((item) => item?.prefix === prefix)) return false;
  return Math.max(...a.map((item) => item?.number ?? 0)) < Math.min(...b.map((item) => item?.number ?? 0));
}
