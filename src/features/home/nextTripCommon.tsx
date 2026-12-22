import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useStore } from '@/data/hooks';
import { dateInTimeZone, deviceTimeZone, parseDate } from '@/domain/date';
import { pickGuide } from '@/domain/destinations';
import { Button, Card, Chip, Cover, RouteMap, cx, useToast } from '@/ui';
import styles from './home.module.css';

/**
 * 다음 여행 카드 사진 표지(새 디자인)의 그려질 너비: 모바일은 화면 폭(카드 여백 뺀 값), 태블릿은 반, 데스크톱은 홈 격자 4칸쯤.
 * 이 사진이 홈 첫 화면의 우선순위 사진(LCP 후보)이에요 → 바로, 높은 우선순위로 받아요 (src/app/lcpHint.ts FIRST_RUN_HINTS['/']와 같은 sizes).
 * 홈의 우선순위 사진은 이 한 장이에요(둘이면 첫 화면에서 대역폭을 나눠 써서 LCP가 늦어져요).
 */
export const NEXT_MEDIA_SIZES = '(max-width: 767px) calc(100vw - 28px), (max-width: 1199px) 50vw, 30vw';

/** 옛 디자인·추천 카드의 사진 칸(object-fit: cover라 "높이 × 1.5"와 너비 중 큰 쪽): 390~412px 화면에서 약 180×182px → 270px */
export const CLASSIC_NEXT_MEDIA_SIZES = '(max-width: 767px) 270px, 250px';

export type SamplePhoto = { image: string; name: string; credit: { author: string; license: string } | null };

/**
 * 여행에 사진이 없을 때 쓰는 여행지 샘플 사진(일정 샘플 장소 사진). 샘플 목록은 커서 필요할 때만 따로 불러요(첫 화면 코드에 넣지 않아요).
 */
export function useCitySamplePhoto(city: string | undefined, needed: boolean): SamplePhoto | null {
  const [photo, setPhoto] = useState<SamplePhoto | null>(null);
  useEffect(() => {
    if (!needed || !city) {
      setPhoto(null);
      return undefined;
    }
    let alive = true;
    void import('@/platform/citySamples').then(
      ({ citySamplePhoto }) => alive && setPhoto(citySamplePhoto(city)),
      () => alive && setPhoto(null),
    );
    return () => {
      alive = false;
    };
  }, [city, needed]);
  return photo;
}

/** 체험용 샘플 지우기 (설정 › 화면·데이터의 '샘플 여행 지우기'와 같은 동작, 되돌리기 가능) */
export function useRemoveSamples(): () => void {
  const store = useStore();
  const toast = useToast();
  return () => {
    const samples = store.getState().trips.filter((trip) => trip.isSample);
    const undos = samples.map((trip) => store.removeTrip(trip.id));
    const before = store.getState().preferences.sampleDismissed;
    store.updatePreferences((p) => ({ ...p, sampleDismissed: true }));
    toast.undo('체험용 샘플을 지웠어요. 내 여행은 그대로예요.', () => {
      undos.forEach((undo) => undo());
      store.updatePreferences((p) => ({ ...p, sampleDismissed: before }));
    });
  };
}

/** 여행이 없을 때: 이번 달 추천 도시 (두 디자인 같이 써요) */
export function SuggestionCard({ now }: { now: Date }) {
  const navigate = useNavigate();
  const today = parseDate(dateInTimeZone(now, deviceTimeZone()));
  const guide = pickGuide(today.m, today.d);
  if (!guide) return null;
  return (
    <Card variant="strong" labelledBy="home-next">
      <div className={styles.dim}>
        <div className={styles.nextHead}>
          <h2 className={`display ${styles.nextPlace}`} id="home-next">
            {guide.city}, {guide.country}
          </h2>
        </div>
        <p className={styles.nextMeta}>
          {today.m}월에 가기 좋아요 · 추천 {guide.days}일 · 날짜는 다음 화면에서 선택해요
        </p>
        <div className={styles.nextRow}>
          <div className={styles.tags} style={{ justifyContent: 'flex-start' }}>
            {guide.tags.map((tag) => (
              <Chip key={tag}>{tag}</Chip>
            ))}
          </div>
        </div>
      </div>
      <div className={styles.nextMedia} style={{ position: 'relative' }}>
        <div className={cx(styles.mediaBox, styles.dim)}>
          <RouteMap points={[{ name: guide.city, lat: guide.lat, lng: guide.lng }]} label={`${guide.city} 위치`} />
        </div>
        <div className={cx(styles.mediaBox, styles.dim)}>
          <Cover src={guide.image} seed={guide.city} sizes={CLASSIC_NEXT_MEDIA_SIZES} priority />
          <p className={styles.caption}>
            {guide.summary}
          </p>
        </div>
        <Button variant="primary" className={styles.suggestCta} onClick={() => navigate(`/trips/new?city=${encodeURIComponent(guide.city)}`)}>
          {guide.city} 여행 만들기
        </Button>
      </div>
    </Card>
  );
}

