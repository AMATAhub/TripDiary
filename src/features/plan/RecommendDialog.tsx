import { formatMonthDay } from '@/domain/date';
import { farPlacesMessage, placesFarFromDestinations } from '@/domain/destinationFit';
import type { AutoScheduleResult } from '@/domain/schedule';
import type { ScheduleItem, Trip } from '@/domain/types';
import { Button, Chip, Dialog, Note } from '@/ui';
import styles from './plan.module.css';

const when = (item: ScheduleItem) => `${formatMonthDay(item.date)} ${item.start}`;

/** 추천 미리보기: 무엇이 새로 들어가고, 무엇이 옮겨지고, 무엇이 빠지는지 보여 준 뒤에만 적용해요. */
export function RecommendDialog({ trip, result, open, onClose, onApply }: { trip: Trip; result: AutoScheduleResult | null; open: boolean; onClose: () => void; onApply: () => void }) {
  const nameOf = (placeId: string) => trip.places.find((place) => place.id === placeId)?.name ?? '장소';
  const summary = result?.summary;
  const far = placesFarFromDestinations(trip);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={trip.schedule.length > 0 ? '고정하지 않은 일정 다시 추천' : '추천 일정 만들기'}
      wide
      actions={
        result && !result.noChange ? (
          <>
            <Button variant="quiet" onClick={onClose}>
              취소
            </Button>
            <Button variant="primary" onClick={onApply}>
              일정에 적용
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>닫기</Button>
        )
      }
    >
      {result && summary ? (
        <div className={styles.preview}>
          <ul className={styles.previewChips} aria-label="바뀌는 점 요약">
            <li><Chip variant="lime">새로 넣음 {summary.added}</Chip></li>
            <li><Chip variant={summary.moved > 0 ? 'warn' : 'light'}>시각 바뀜 {summary.moved}</Chip></li>
            <li><Chip variant={summary.removed > 0 ? 'warn' : 'light'}>빠짐 {summary.removed}</Chip></li>
            <li><Chip>그대로 {summary.unchanged}</Chip></li>
            <li><Chip variant={summary.unplaced > 0 ? 'warn' : 'light'}>못 넣음 {summary.unplaced}</Chip></li>
          </ul>
          <p className={styles.fineNote}>고정한 일정, 직접 정한 시각, 예약 날짜·시각은 옮기지 않아요. 이동 시간은 직선거리로 계산한 추정이에요. 적용한 뒤에도 되돌릴 수 있어요.</p>
          {far.length > 0 ? <Note tone="warn">{farPlacesMessage(far, trip.destinations.map((destination) => destination.city).join('·'))}</Note> : null}
          {result.noChange ? <Note>지금 일정과 달라지는 것이 없어요.</Note> : null}
          {result.diff.removed.length > 0 ? (
            <Note tone="warn">
              직접 넣은 일정이 있다면 확인해 주세요. 아래 일정은 넣을 자리가 없거나 같은 장소가 두 번 있어서 빠져요.
            </Note>
          ) : null}
          <PreviewList title="빠지는 일정" items={result.diff.removed.map((item) => ({ key: item.id, text: `${nameOf(item.placeId)} · ${when(item)}` }))} />
          <PreviewList title="시각이 바뀌는 일정" items={[...result.diff.moved].sort((a, b) => (a.after.date + a.after.start).localeCompare(b.after.date + b.after.start)).map(({ before, after }) => ({ key: after.id, text: `${nameOf(after.placeId)} · ${when(before)} → ${when(after)}` }))} />
          <PreviewList title="새로 넣는 일정" items={[...result.diff.added].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map((item) => ({ key: item.id, text: `${nameOf(item.placeId)} · ${when(item)}${item.fixed ? ' · 예약 시각(고정)' : ''}` }))} />
          <PreviewList title="넣지 못한 장소" items={result.unplaced.map((entry) => ({ key: entry.placeId, text: `${nameOf(entry.placeId)} — ${entry.message}` }))} />
        </div>
      ) : (
        <p>조건을 확인하고 있어요…</p>
      )}
    </Dialog>
  );
}

function PreviewList({ title, items }: { title: string; items: { key: string; text: string }[] }) {
  if (items.length === 0) return null;
  return (
    <section className={styles.previewSection}>
      <h3 className={styles.previewTitle}>
        {title} {items.length}
      </h3>
      <ul className={styles.previewList}>
        {items.map((item) => (
          <li key={item.key}>{item.text}</li>
        ))}
      </ul>
    </section>
  );
}
