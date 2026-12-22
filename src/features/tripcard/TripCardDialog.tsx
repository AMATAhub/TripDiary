import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronLeft, Download, Send } from 'lucide-react';
import { usePhotos, usePreferences, useStore } from '@/data/hooks';
import { thresholdsFromPreferences } from '@/domain/photoMatch';
import type { Trip } from '@/domain/types';
import { inNativeWebView } from '@/platform/native/bridge';
import { diaryFlow } from '@/features/diary/diaryFlow';
import { Row, Switch } from '@/features/settings/parts';
import { Button, Dialog, Note, cx, useToast } from '@/ui';
import { type CardStyle, cardFileName, defaultCardStyle, tripCardContent } from './model';
import { renderCard } from './render';
import styles from './tripcard.module.css';

const STYLE_LABEL: Record<CardStyle, string> = { route: '동선', photo: '사진', number: '숫자' };
const STYLES: readonly CardStyle[] = ['route', 'photo', 'number'];

/** 파일이 있는 첫 사진의 작은 그림. 찾는 중이면 undefined, 하나도 없으면 null */
function useFirstThumb(ids: readonly string[]): string | null | undefined {
  const store = useStore();
  const [found, setFound] = useState<{ key: string; url: string | null } | null>(null);
  const key = ids.slice(0, 24).join('|');
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    void (async () => {
      for (const id of key ? key.split('|') : []) {
        const blob = await store.getPhotoBlob(id, 'thumb').catch(() => undefined);
        if (cancelled) return;
        if (blob) {
          url = URL.createObjectURL(blob);
          break;
        }
      }
      if (!cancelled) setFound({ key, url });
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [store, key]);
  return found?.key === key ? found.url : undefined;
}

interface Made {
  url: string;
  file: File;
  alt: string;
}

/**
 * 여행 카드 만들기 창: 모양(동선·사진·숫자)과 보일 것을 고르고 → 세로 이미지 한 장.
 * 이미지는 이 기기 안에서만 만들어요. 저장하거나 보내기 전에는 어디에도 남지 않아요.
 */
export function TripCardDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const store = useStore();
  const toast = useToast();
  const photos = usePhotos(trip.id);
  const { photoMatch } = usePreferences();
  const groupName = useId();
  const [names, setNames] = useState(true);
  const [dates, setDates] = useState(false);
  const flow = useMemo(() => diaryFlow(trip, photos, thresholdsFromPreferences({ distanceM: photoMatch?.distanceM, minutes: photoMatch?.minutes })), [trip, photos, photoMatch?.distanceM, photoMatch?.minutes]);
  const content = useMemo(() => tripCardContent(trip, photos, flow, { names, dates }), [trip, photos, flow, names, dates]);
  const [picked, setPicked] = useState<CardStyle | null>(null);
  const style = picked ?? defaultCardStyle(content);
  const thumb = useFirstThumb(content.photoIds);
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const alive = useRef(true);
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!made) return;
    resultRef.current?.focus();
    return () => URL.revokeObjectURL(made.url);
  }, [made]);

  const inApp = inNativeWebView();
  const canSend = !!made && !inApp && typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [made.file] });

  /** 고를 수 없는 모양의 이유 */
  const blocked: Partial<Record<CardStyle, string>> = {
    ...(content.stops.length === 0 ? { route: '사진이나 방문 기록이 있으면 동선을 그려요.' } : {}),
    ...(thumb === null ? { photo: '이 기기에 사진 파일이 있으면 고를 수 있어요.' } : {}),
  };
  const reasons = [...new Set(STYLES.flatMap((item) => blocked[item] ?? []))];

  const make = async () => {
    setMaking(true);
    try {
      const blob = await renderCard(style, content, (id) => store.getPhotoBlob(id, 'full'));
      if (!alive.current) return;
      const file = new File([blob], cardFileName(content.title), { type: 'image/jpeg' });
      setMade({ url: URL.createObjectURL(blob), file, alt: `${content.title} 카드(${STYLE_LABEL[style]} 모양): ${[content.nights, content.placeCount ? `다녀온 곳 ${content.placeCount}곳` : '', content.photoCount ? `사진 ${content.photoCount}장` : ''].filter(Boolean).join(', ')}` });
    } catch {
      if (alive.current) toast.error('카드를 만들지 못했어요. 다른 모양을 고르거나 잠시 뒤 다시 눌러 주세요.');
    } finally {
      if (alive.current) setMaking(false);
    }
  };

  const save = () => {
    if (!made) return;
    const link = document.createElement('a');
    link.href = made.url;
    link.download = made.file.name;
    link.click();
    toast.show({ message: '카드를 내려받았어요.' });
  };

  const send = async () => {
    if (!made) return;
    try {
      await navigator.share({ files: [made.file] });
    } catch (error) {
      // 보내기 창을 닫은 것은 실패가 아니에요
      if (error instanceof DOMException && error.name === 'AbortError') return;
      toast.error('보내기 창을 열지 못했어요. "저장"으로 내려받아 보내 주세요.');
    }
  };

  if (made) {
    return (
      <Dialog
        open
        onClose={onClose}
        title="여행 카드"
        actions={
          <>
            <Button icon={ChevronLeft} variant="quiet" onClick={() => setMade(null)}>
              다시 고르기
            </Button>
            {inApp ? null : (
              <Button icon={Download} variant={canSend ? 'ghost' : 'primary'} onClick={save}>
                저장
              </Button>
            )}
            {canSend ? (
              <Button icon={Send} variant="primary" onClick={() => void send()}>
                보내기
              </Button>
            ) : null}
          </>
        }
      >
        <div className={styles.result} ref={resultRef} tabIndex={-1}>
          <img src={made.url} alt={made.alt} width={1080} height={1920} className={cx(styles.card, inApp && styles.cardInApp)} draggable={!inApp} />
          {inApp ? <Note>앱에서는 화면을 캡처해서 저장해 주세요.</Note> : null}
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="여행 카드 만들기"
      actions={
        <Button variant="primary" onClick={() => void make()} disabled={making || !!blocked[style]} aria-busy={making}>
          {making ? '만드는 중…' : '카드 만들기'}
        </Button>
      }
    >
      <p className={styles.lead}>사진은 이 기기 안에서만 써요. 숙소와 &lsquo;공유에서 빼기&rsquo;를 켠 장소, 거기서 찍은 사진은 빼요. 위치가 없는 사진은 가려내지 못하니 보내기 전에 한 번 봐 주세요.</p>
      <fieldset className={styles.styles}>
        <legend className="sr-only">카드 모양</legend>
        {STYLES.map((item) => (
          <label key={item} className={styles.tile}>
            <input type="radio" name={groupName} value={item} checked={style === item} disabled={!!blocked[item]} onChange={() => setPicked(item)} className="sr-only" />
            <span className={styles.art} data-style={item} aria-hidden="true">
              {item === 'route' ? (
                <svg viewBox="0 0 70 82">
                  <path d="M14 70C14 44 56 58 56 14" fill="none" stroke="currentColor" strokeWidth="4" strokeDasharray="1 8" strokeLinecap="round" />
                </svg>
              ) : item === 'photo' ? (
                thumb ? <img src={thumb} alt="" /> : null
              ) : (
                content.placeCount || content.nights.replace(/^.*?(\d+)일$/, '$1')
              )}
            </span>
            <span className={styles.tileName}>{STYLE_LABEL[item]}</span>
          </label>
        ))}
      </fieldset>
      {reasons.map((reason) => (
        <p key={reason} className={styles.reason}>
          {reason}
        </p>
      ))}
      <div className={styles.rows}>
        <Row title="장소 이름 보이기" desc="끄면 도시 이름도 빠지고 번호만 나와요. 여행 이름은 그대로 나와요.">
          <Switch label="장소 이름 보이기" checked={names} onChange={setNames} />
        </Row>
        <Row title="날짜 보이기" desc="끄면 언제 다녀왔는지 드러나지 않아요.">
          <Switch label="날짜 보이기" checked={dates} onChange={setDates} />
        </Row>
      </div>
    </Dialog>
  );
}
