import { type RefObject, useId, useMemo } from 'react';
import { Camera, Clock3, Images, ImagePlus, PenLine, Plus } from 'lucide-react';
import { type LocalDate, diffDays } from '@/domain/date';
import type { PhotoMeta, Trip, Visit } from '@/domain/types';
import { PresenceScope } from '@/features/collab-presence';
import { Button, EmptyState, Icon, cx } from '@/ui';
import { DayTimeline, PendingActions, StatusChip, VisitEntry } from './DayTimeline';
import { type TimelineRow, buildDayTimeline, hasDayNote, photoLinkLabel, photoTime, timelineRowStatus } from './model';
import { NotesCard } from './NotesCard';
import { PhotoThumb } from './PhotoThumb';
import type { VisitDraft } from './useDiaryActions';
import styles from './diary.module.css';

interface Props {
  trip: Trip;
  date: LocalDate;
  today: LocalDate;
  photos: readonly PhotoMeta[];
  /** "계획과 비교"를 켜면 예전 두 칸 비교(가려던 여행 / 다녀온 여행)를 그대로 보여 줘요 */
  compare: boolean;
  /** 여행이 아직 시작되지 않았어요 (모든 날이 앞으로) */
  notStarted: boolean;
  notesRef: RefObject<HTMLTextAreaElement | null>;
  onOpenPhotos: (ids: string[], index: number) => void;
  onWriteVisit: (draft: VisitDraft) => void;
  onMarkVisited: (row: TimelineRow) => void;
  onDeleteVisit: (visit: Visit) => void;
  onImport: () => void;
  onWriteNote: () => void;
  onShowAlbum: () => void;
}

/** 그날의 사진 칸에 바로 보여 줄 장수 (나머지는 앨범에서) */
const DAY_PHOTOS = 12;

/** 그날의 사진: 시각순, 첫 장은 그날을 대표하는 큰 사진 */
function DayPhotos({ trip, photos, onOpen, onImport, onShowAlbum }: { trip: Trip; photos: readonly PhotoMeta[]; onOpen: (ids: string[], index: number) => void; onImport: () => void; onShowAlbum: () => void }) {
  const id = useId();
  const ids = photos.map((photo) => photo.id);
  const shown = photos.slice(0, DAY_PHOTOS);
  return (
    <section className={styles.storySection} aria-labelledby={id}>
      <div className={styles.storyHead}>
        <h3 className={styles.storyHeading} id={id}>
          <Icon icon={Camera} size={15} />
          그날의 사진
          <span className={styles.storyCount}>{photos.length}</span>
        </h3>
        <Button size="sm" variant="quiet" icon={ImagePlus} onClick={onImport}>
          {photos.length > 0 ? '사진 더 가져오기' : '사진 가져오기'}
        </Button>
      </div>
      {photos.length > 0 ? (
        <>
          <div className={styles.dayPhotos}>
            {shown.map((photo, index) => {
              const time = photoTime(photo, trip.timezone);
              return (
                <PhotoThumb
                  key={photo.id}
                  photo={photo}
                  large={index === 0}
                  className={index === 0 ? styles.dayPhotoLead : undefined}
                  label={`${time ? `${time} ` : ''}사진 · ${photoLinkLabel(trip, photo)} · 크게 보기`}
                  onOpen={() => onOpen(ids, index)}
                />
              );
            })}
          </div>
          {photos.length > shown.length ? (
            <Button size="sm" variant="quiet" icon={Images} onClick={onShowAlbum} className={styles.storyMore}>
              이 날 사진 모두 보기 ({photos.length}장)
            </Button>
          ) : null}
        </>
      ) : (
        <p className={styles.storyEmpty}>이 날의 사진이 아직 없어요. 사진을 가져오면 찍은 시각에 맞춰 여기에 모여요.</p>
      )}
    </section>
  );
}

/**
 * 이야기 보기의 시간순 기록: 한 칸짜리 목록이지만 줄마다 계획·다녀옴·계획 밖 칩은 그대로예요.
 * 계획만 있는 줄은 연두 점선, 다녀온 줄은 분홍. 지어낸 방문은 없어요(사용자가 "다녀왔어요"를 눌러야 다녀옴).
 */
function StoryTimeline({ rows, date, future, onOpenPhotos, onWriteVisit, onMarkVisited, onDeleteVisit }: {
  rows: readonly TimelineRow[];
  date: LocalDate;
  future: boolean;
  onOpenPhotos: (ids: string[], index: number) => void;
  onWriteVisit: (draft: VisitDraft) => void;
  onMarkVisited: (row: TimelineRow) => void;
  onDeleteVisit: (visit: Visit) => void;
}) {
  return (
    <ol className={styles.storyList} aria-label="그날의 타임라인">
      {rows.map((row) => {
        const status = timelineRowStatus(row);
        const placeName = row.place?.name ?? row.visits[0]?.title ?? '장소';
        const ids = row.photos.map((photo) => photo.id);
        return (
          <li key={row.key} className={styles.storyRow}>
            <span className={styles.tlTime}>{row.time ?? '—'}</span>
            <div className={cx(styles.tlCell, status === 'planned' ? styles.storyPlanned : styles.tlRecord)}>
              <div className={styles.tlCellHead}>
                <span className={styles.tlSub}>{row.plan ? `계획 ${row.plan.start}–${row.plan.end}` : '계획에 없던 곳'}</span>
                <StatusChip status={status} />
              </div>
              {status === 'planned' ? <p className={styles.tlTitle}>{placeName}</p> : null}
              {row.visits.map((visit) => (
                <VisitEntry key={visit.id} visit={visit} onWriteVisit={onWriteVisit} onDeleteVisit={onDeleteVisit} />
              ))}
              {row.visits.length === 0 && row.photos.length > 0 ? (
                <p className={styles.tlMeta}>
                  <Icon icon={Camera} size={13} />
                  <span>사진으로 남겼어요 · {placeName}</span>
                </p>
              ) : null}
              <div className={styles.storyRowTools}>
                {row.photos.length > 0 ? (
                  <Button size="sm" variant="quiet" icon={Images} onClick={() => onOpenPhotos(ids, 0)} aria-label={`${placeName} 사진 ${row.photos.length}장 보기`}>
                    사진 {row.photos.length}장
                  </Button>
                ) : null}
                {status === 'planned' && !future ? <PendingActions row={row} date={date} placeName={placeName} onMarkVisited={onMarkVisited} onWriteVisit={onWriteVisit} /> : null}
                {status !== 'planned' && row.visits.length === 0 ? (
                  <Button size="sm" variant="quiet" onClick={() => onWriteVisit({ date, title: placeName, time: row.time, placeId: row.place?.id, memo: '' })}>
                    방문 기록으로 남기기
                  </Button>
                ) : null}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * 하루 보기 = "그날의 이야기": 감상 → 그날의 사진 → 시간순 기록.
 * 계획과 비교는 한 번 누르면 예전 두 칸 비교로 바뀌어요.
 */
export function DayStory(props: Props) {
  return (
    <PresenceScope tripId={props.trip.id}>
      <DayStoryBody {...props} />
    </PresenceScope>
  );
}

/** 같이 쓰는 여행이면 감상·방문 기록에 다른 멤버의 편집 중 표시가 붙어요 (위 PresenceScope 안) */
function DayStoryBody({ trip, date, today, photos, compare, notStarted, notesRef, onOpenPhotos, onWriteVisit, onMarkVisited, onDeleteVisit, onImport, onWriteNote, onShowAlbum }: Props) {
  const timeline = useMemo(() => buildDayTimeline(trip, date, photos), [trip, date, photos]);
  const dayPhotos = useMemo(
    () =>
      photos
        .filter((photo) => photo.date === date)
        .map((photo) => ({ photo, time: photoTime(photo, trip.timezone) ?? '99:99' }))
        .sort((a, b) => a.time.localeCompare(b.time) || a.photo.createdAt.localeCompare(b.photo.createdAt))
        .map((entry) => entry.photo),
    [photos, date, trip.timezone],
  );
  const future = diffDays(today, date) > 0;
  // 시작 전인 여행은 계획 줄을 보여 주지 않아요(계획은 내 여행·일정에서). 이미 남긴 기록만 보여 줘요.
  const rows = notStarted ? timeline.rows.filter((row) => row.visits.length > 0 || row.photos.length > 0) : timeline.rows;
  // 하루 전체가 비었는지는 저장한 감상까지 보고 정해요 (감상만 남긴 날은 "비어 있어요"가 아니에요)
  const nothingElse = rows.length === 0 && dayPhotos.length === 0;
  const noteSaved = hasDayNote(trip, date);
  const empty = nothingElse && !noteSaved;
  const listId = useId();

  const notes = <NotesCard key={`${trip.id}|${date}`} trip={trip} date={date} textareaRef={notesRef} notStarted={notStarted} />;

  return (
    <div className={styles.story}>
      <h2 className={styles.storyTitle}>그날의 이야기</h2>
      {compare ? (
        <>
          {notes}
          <section className={styles.storySection} aria-label="계획과 비교">
            <DayTimeline
              trip={trip}
              date={date}
              today={today}
              photos={photos}
              overlay
              onOpenPhotos={onOpenPhotos}
              onWriteVisit={onWriteVisit}
              onMarkVisited={onMarkVisited}
              onDeleteVisit={onDeleteVisit}
              onImport={onImport}
              onWriteNote={onWriteNote}
            />
          </section>
        </>
      ) : notStarted ? (
        <>
          {notes}
          {dayPhotos.length > 0 ? <DayPhotos trip={trip} photos={dayPhotos} onOpen={onOpenPhotos} onImport={onImport} onShowAlbum={onShowAlbum} /> : null}
          {rows.length > 0 ? (
            <StoryTimeline rows={rows} date={date} future={future} onOpenPhotos={onOpenPhotos} onWriteVisit={onWriteVisit} onMarkVisited={onMarkVisited} onDeleteVisit={onDeleteVisit} />
          ) : null}
        </>
      ) : (
        <>
          {notes}
          {empty ? (
            <EmptyState
              icon={PenLine}
              className={styles.storyEmptyState}
              title={future ? '아직 오지 않은 날이에요' : '이날은 아직 비어 있어요'}
              body={future ? '여행이 시작되면 다녀온 곳과 사진이 여기에 쌓여요. 감상은 미리 적어 둘 수 있어요.' : '사진이나 한 줄 감상부터 남겨도 좋아요.'}
              actions={
                <>
                  <Button size="sm" icon={Plus} onClick={() => onWriteVisit({ date, title: '', memo: '' })}>
                    방문 기록
                  </Button>
                  <Button size="sm" icon={ImagePlus} onClick={onImport}>
                    사진 가져오기
                  </Button>
                </>
              }
            />
          ) : nothingElse ? (
            // 감상만 있는 날: 사진·다녀온 곳이 없다는 말은 그 자리에서만 해요
            <section className={styles.storySection} aria-labelledby={listId}>
              <div className={styles.storyHead}>
                <h3 className={styles.storyHeading} id={listId}>
                  <Icon icon={Clock3} size={15} />
                  다녀온 곳과 사진
                </h3>
              </div>
              <p className={styles.storyEmpty}>{future ? '여행이 시작되면 다녀온 곳과 사진이 여기에 쌓여요.' : '이날 다녀온 곳이나 사진은 아직 없어요. 감상은 위에 저장돼 있어요.'}</p>
              {future ? null : (
                <div className={styles.storyRowTools}>
                  <Button size="sm" icon={Plus} onClick={() => onWriteVisit({ date, title: '', memo: '' })}>
                    방문 기록
                  </Button>
                  <Button size="sm" icon={ImagePlus} onClick={onImport}>
                    사진 가져오기
                  </Button>
                </div>
              )}
            </section>
          ) : (
            <>
              <DayPhotos trip={trip} photos={dayPhotos} onOpen={onOpenPhotos} onImport={onImport} onShowAlbum={onShowAlbum} />
              <section className={styles.storySection} aria-labelledby={listId}>
                <div className={styles.storyHead}>
                  <h3 className={styles.storyHeading} id={listId}>
                    <Icon icon={Clock3} size={15} />
                    시간순 기록
                  </h3>
                </div>
                {rows.length > 0 ? (
                  <StoryTimeline rows={rows} date={date} future={future} onOpenPhotos={onOpenPhotos} onWriteVisit={onWriteVisit} onMarkVisited={onMarkVisited} onDeleteVisit={onDeleteVisit} />
                ) : (
                  <p className={styles.storyEmpty}>다녀온 곳을 남기면 여기에 시간순으로 쌓여요.</p>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
