import { CalendarClock, ImagePlus, MapPinned } from 'lucide-react';
import { formatDayNumber, formatMonthDay, formatTimeKo, weekdayKo, zonedNow } from '@/domain/date';
import { isFramePlace, isFlightPlace } from '@/domain/dayPlan';
import { placeById, scheduleForDate, tripDayNumber, visitedScheduleItems } from '@/domain/trip';
import type { PhotoMeta, Trip } from '@/domain/types';
import { planNowIndex } from '@/domain/widget';
import { Button, Card, CardHead, Chip, LinkButton, cx } from '@/ui';
import styles from './diary.module.css';

/**
 * 여행 중 다이어리 맨 위: 오늘 일정. 지금 시각 다음 일정에 "지금"을 붙이고, 다녀온 곳은 "다녀옴"으로 보여요
 * (홈 "오늘 일정"과 같은 규칙: 방문 기록·사진으로 판단).
 */
export function TodayPlanCard({ trip, today, now, photos, onOrganizePhotos }: { trip: Trip; today: string; now: Date; photos: readonly PhotoMeta[]; onOrganizePhotos?: () => void }) {
  const items = scheduleForDate(trip, today);
  const visited = visitedScheduleItems(trip, today, photos);
  const nowTime = zonedNow(now, trip.timezone).time;
  // 항공편·식사 같은 뼈대 일정은 목록에는 보이되, "N곳 중 M곳 다녀옴"과 "지금" 표시에서는 빼요
  const isFrame = (placeId: string) => isFramePlace(placeById(trip, placeId));
  const places = items.filter((item) => !isFrame(item.placeId));
  // 홈 화면 위젯과 같은 규칙이에요 (src/domain/widget.ts)
  const currentIndex = planNowIndex(trip, items, nowTime, visited);
  const day = tripDayNumber(trip, today);
  const done = places.filter((item) => visited.has(item.id)).length;
  return (
    <Card variant="strong" className={styles.todayPlan} labelledBy="diary-today-plan">
      <CardHead
        id="diary-today-plan"
        icon={CalendarClock}
        title="오늘 일정"
        level={2}
        right={
          <div className={styles.todayPlanActions}>
            {onOrganizePhotos ? (
              <Button size="sm" icon={ImagePlus} onClick={onOrganizePhotos}>
                오늘 사진 정리
              </Button>
            ) : null}
            <LinkButton to={`/plan?trip=${trip.id}&date=${today}`} size="sm" icon={MapPinned}>
              일정 고치기
            </LinkButton>
          </div>
        }
      />
      <p className={styles.todayPlanMeta}>
        {day ? `${formatDayNumber(day)} · ` : ''}
        {formatMonthDay(today)} ({weekdayKo(today)}) · 현지 {formatTimeKo(nowTime)}
        {places.length > 0 ? ` · ${places.length}곳 중 ${done}곳 다녀옴` : ''}
      </p>
      {items.length === 0 ? (
        <p className={styles.todayPlanEmpty}>오늘은 정해 둔 일정이 없어요. 일정 고치기에서 장소를 넣어 보세요.</p>
      ) : (
        <ol className={styles.todayPlanList} aria-label="오늘 일정 목록">
          {items.map((item, index) => {
            const place = placeById(trip, item.placeId);
            const isNow = index === currentIndex;
            return (
              <li key={item.id} className={cx(styles.todayPlanItem, isNow && styles.todayPlanNow, visited.has(item.id) && styles.todayPlanDone)}>
                <span className={styles.todayPlanTime}>
                  {item.start}
                  <span>{item.end}</span>
                </span>
                <span className={styles.todayPlanName}>
                  {place?.name ?? '장소'}
                  {place?.category ? <span>{place.category}</span> : null}
                </span>
                {isFlightPlace(place) ? (
                  <Chip>항공편</Chip>
                ) : visited.has(item.id) ? (
                  <Chip variant="pink">다녀옴</Chip>
                ) : isNow ? (
                  <Chip variant="lime">지금</Chip>
                ) : (
                  <Chip>계획</Chip>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
