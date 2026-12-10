import { useMemo } from 'react';
import { Camera, Check, CheckCheck, ImagePlus, Pencil, PenLine, Plus, Trash2 } from 'lucide-react';
import { type LocalDate, diffDays, formatDuration, timeToMinutes } from '@/domain/date';
import { fieldPath } from '@/data/hooks';
import type { PhotoMeta, Trip, Visit } from '@/domain/types';
import { usePresenceRow } from '@/features/collab-presence';
import { Button, Chip, EmptyState, Icon, IconButton, cx } from '@/ui';
import { ROW_STATUS_LABEL, type RowStatus, type TimelineRow, buildDayTimeline, hasDayNote, photoTime, timelineRowStatus } from './model';
import { PhotoThumb } from './PhotoThumb';
import type { VisitDraft } from './useDiaryActions';
import styles from './diary.module.css';

interface Props {
  trip: Trip;
  date: LocalDate;
  today: LocalDate;
  photos: readonly PhotoMeta[];
  overlay: boolean;
  onOpenPhotos: (ids: string[], index: number) => void;
  onWriteVisit: (draft: VisitDraft) => void;
  onMarkVisited: (row: TimelineRow) => void;
  onDeleteVisit: (visit: Visit) => void;
  onImport: () => void;
  onWriteNote: () => void;
}

const STRIP = 4;

function PhotoStrip({ trip, photos, onOpen }: { trip: Trip; photos: readonly PhotoMeta[]; onOpen: (ids: string[], index: number) => void }) {
  const ids = photos.map((photo) => photo.id);
  const shown = photos.slice(0, STRIP);
  const rest = photos.length - shown.length;
  return (
    <div className={styles.strip}>
      {shown.map((photo, index) => {
        const time = photoTime(photo, trip.timezone);
        const last = rest > 0 && index === shown.length - 1;
        return (
          <span key={photo.id} className={styles.stripItem}>
            <PhotoThumb photo={photo} label={`${time ? `${time} ` : ''}사진 크게 보기${last ? `, 사진 ${rest}장 더 있어요` : ''}`} onOpen={() => onOpen(ids, index)} />
            {last ? (
              <span className={styles.stripMore} aria-hidden="true">
                +{rest}
              </span>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}

const STATUS_CLASS: Record<RowStatus, string | undefined> = {
  planned: styles.statusPlanned,
  visited: undefined,
  'off-plan': styles.statusOff,
};

/** 줄 상태 칩: 계획(연두 테두리) · 다녀옴(분홍 채움) · 계획 밖(분홍 테두리). 글자로도 구분해요. */
export function StatusChip({ status }: { status: RowStatus }) {
  return (
    <Chip variant={status === 'visited' ? 'pink' : 'light'} className={cx(styles.statusChip, STATUS_CLASS[status])}>
      {ROW_STATUS_LABEL[status]}
    </Chip>
  );
}

/** 방문 기록 한 건 (고치기·지우기) — 비교 보기와 이야기 보기가 같이 써요. 같이 쓰는 여행이면 다른 멤버가 고치는 중일 때 줄에 표시해요. */
export function VisitEntry({ visit, onWriteVisit, onDeleteVisit }: { visit: Visit; onWriteVisit: (draft: VisitDraft) => void; onDeleteVisit: (visit: Visit) => void }) {
  const presence = usePresenceRow<HTMLDivElement>(fieldPath('visits', visit.id));
  return (
    <div ref={presence.ref} className={cx(styles.visit, presence.className)} style={presence.style} {...presence.props}>
      <p className={styles.tlMeta}>
        <Icon icon={Check} size={13} />
        <span>다녀옴{visit.time ? ` ${visit.time}` : ''}</span>
      </p>
      <p className={styles.tlTitle}>{visit.title}</p>
      {visit.memo ? <p className={styles.visitMemo}>{visit.memo}</p> : null}
      <div className={styles.visitTools}>
        <IconButton
          icon={Pencil}
          size="sm"
          variant="bare"
          label={`${visit.title} 기록 고치기`}
          onClick={() => onWriteVisit({ id: visit.id, date: visit.date, title: visit.title, time: visit.time, placeId: visit.placeId, memo: visit.memo })}
        />
        <IconButton icon={Trash2} size="sm" variant="bare" label={`${visit.title} 기록 지우기`} onClick={() => onDeleteVisit(visit)} />
      </div>
      {presence.overlay}
      {presence.description}
    </div>
  );
}

/** 아직 기록이 없는 계획 줄: "다녀왔어요" · "기록 쓰기" (지어내지 않고 사용자가 눌러야 다녀옴이 돼요) */
export function PendingActions({ row, date, placeName, onMarkVisited, onWriteVisit }: { row: TimelineRow; date: LocalDate; placeName: string; onMarkVisited: (row: TimelineRow) => void; onWriteVisit: (draft: VisitDraft) => void }) {
  return (
    <div className={styles.pendingActions}>
      {/* 화면 글자("다녀왔어요")가 이름에 그대로 들어가도록 장소 이름은 앞에 숨겨 붙여요 (label-content-name-mismatch) */}
      <Button size="sm" variant="ghost" icon={CheckCheck} className={styles.markButton} onClick={() => onMarkVisited(row)}>
        <span className="sr-only">{placeName} </span>
        다녀왔어요
      </Button>
      <Button size="sm" variant="quiet" onClick={() => onWriteVisit({ date, title: placeName, time: row.plan?.start, placeId: row.plan?.placeId, memo: '' })} aria-label={`${placeName} 방문 기록 쓰기`}>
        기록 쓰기
      </Button>
    </div>
  );
}

/**
 * 계획과 기록이 한 타임라인.
 * 같은 줄 왼쪽(연두)은 가려던 곳, 오른쪽(분홍)은 실제로 다녀온 기록과 사진이에요.
 */
export function DayTimeline({ trip, date, today, photos, overlay, onOpenPhotos, onWriteVisit, onMarkVisited, onDeleteVisit, onImport, onWriteNote }: Props) {
  const timeline = useMemo(() => buildDayTimeline(trip, date, photos), [trip, date, photos]);
  const future = diffDays(today, date) > 0;
  const rows = overlay ? timeline.rows : timeline.rows.filter((row) => row.visits.length > 0 || row.photos.length > 0);
  const empty = rows.length === 0 && timeline.loose.length === 0;
  // 감상만 저장한 날: 하루 전체가 비었다고 하지 않고, 다녀온 곳·사진이 없다는 것만 말해요
  const noteSaved = hasDayNote(trip, date);

  if (empty) {
    return (
      <EmptyState
        icon={PenLine}
        title={!overlay && timeline.plannedCount > 0 ? '이 날 다녀온 기록이 아직 없어요' : future ? '아직 오지 않은 날이에요' : noteSaved ? '다녀온 곳과 사진은 아직 없어요' : '오늘의 순간을 남겨 볼까요?'}
        body={future ? '여행이 시작되면 다녀온 곳과 사진이 여기에 쌓여요. 감상은 미리 적어 둘 수 있어요.' : noteSaved ? '감상은 저장돼 있어요. 다녀온 곳이나 사진도 더할 수 있어요.' : '다녀온 곳을 적거나, 사진을 가져오거나, 한 줄 감상만 남겨도 좋아요.'}
        actions={
          <>
            <Button size="sm" icon={Plus} onClick={() => onWriteVisit({ date, title: '', memo: '' })}>
              방문 기록
            </Button>
            <Button size="sm" icon={ImagePlus} onClick={onImport}>
              사진 가져오기
            </Button>
            {noteSaved ? null : (
              <Button size="sm" variant="quiet" onClick={onWriteNote}>
                감상 쓰기
              </Button>
            )}
          </>
        }
      />
    );
  }

  return (
    <div className={cx(styles.timeline, !overlay && styles.timelineSolo)}>
      <div className={styles.tlHead} aria-hidden="true">
        <span />
        {overlay ? (
          <span className={styles.tlHeadPlan}>
            <span className={styles.dot_lime} />
            가려던 여행
          </span>
        ) : null}
        <span className={styles.tlHeadRecord}>
          <span className={styles.dot_pink} />
          다녀온 여행
        </span>
      </div>
      <ol className={styles.tlList} aria-label={overlay ? '계획과 기록 타임라인' : '다녀온 기록 타임라인'}>
        {rows.map((row) => {
          const recorded = row.visits.length > 0 || row.photos.length > 0;
          const status = timelineRowStatus(row);
          const placeName = row.place?.name ?? row.visits[0]?.title ?? '장소';
          return (
            <li key={row.key} className={styles.tlRow}>
              <span className={styles.tlTime}>{row.time ?? '—'}</span>
              {overlay ? (
                <div className={cx(styles.tlCell, row.plan ? (status === 'visited' ? styles.tlPlanDone : styles.tlPlan) : styles.tlGhost)}>
                  {row.plan ? (
                    <>
                      <div className={styles.tlCellHead}>
                        <p className={styles.tlMeta}>
                          <span className="sr-only">계획: </span>
                          {row.plan.start}–{row.plan.end} · {formatDuration(timeToMinutes(row.plan.end) - timeToMinutes(row.plan.start))}
                        </p>
                        <StatusChip status={status} />
                      </div>
                      <p className={styles.tlTitle}>{placeName}</p>
                      {row.place ? <p className={styles.tlSub}>{row.place.category}</p> : null}
                    </>
                  ) : (
                    <div className={styles.tlCellHead}>
                      <p className={styles.tlSub}>계획에 없던 곳</p>
                      <StatusChip status={status} />
                    </div>
                  )}
                </div>
              ) : null}
              <div className={cx(styles.tlCell, recorded ? styles.tlRecord : styles.tlPending)}>
                {!overlay ? (
                  <div className={styles.tlCellHead}>
                    <span className={styles.tlSub}>{row.plan ? `계획 ${row.plan.start}–${row.plan.end}` : '계획에 없던 곳'}</span>
                    <StatusChip status={status} />
                  </div>
                ) : null}
                {row.visits.map((visit) => (
                  <VisitEntry key={visit.id} visit={visit} onWriteVisit={onWriteVisit} onDeleteVisit={onDeleteVisit} />
                ))}
                {row.visits.length === 0 && row.photos.length > 0 ? (
                  <p className={styles.tlMeta}>
                    <Icon icon={Camera} size={13} />
                    <span>사진으로 남겼어요 · {placeName}</span>
                  </p>
                ) : null}
                {row.photos.length > 0 ? <PhotoStrip trip={trip} photos={row.photos} onOpen={onOpenPhotos} /> : null}
                {!recorded ? (
                  future ? (
                    <p className={styles.tlSub}>아직 다녀오기 전이에요</p>
                  ) : (
                    <PendingActions row={row} date={date} placeName={placeName} onMarkVisited={onMarkVisited} onWriteVisit={onWriteVisit} />
                  )
                ) : row.visits.length === 0 ? (
                  <Button size="sm" variant="quiet" onClick={() => onWriteVisit({ date, title: placeName, time: row.time, placeId: row.place?.id, memo: '' })}>
                    방문 기록으로 남기기
                  </Button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      {timeline.loose.length > 0 ? (
        <section className={styles.loose} aria-label={`따로 남긴 사진 ${timeline.loose.length}장`}>
          <p className={styles.looseTitle}>
            <Chip variant="pink">따로 남긴 사진 {timeline.loose.length}</Chip>
            <span className={styles.tlSub}>일정이나 방문에 묶이지 않은 이 날의 사진이에요.</span>
          </p>
          <PhotoStrip trip={trip} photos={timeline.loose} onOpen={onOpenPhotos} />
        </section>
      ) : null}
    </div>
  );
}
