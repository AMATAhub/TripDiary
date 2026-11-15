import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Compass, Plus, Search, X } from 'lucide-react';
import { useAppState, useNow, usePhotos, useStore, useTrips } from '@/data/hooks';
import { formatDday } from '@/domain/date';
import { firstPhotoCover, planVsActual, planVsActualLabel, selectHome, tripToday } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, Chip, EmptyState, IconButton, LinkButton, Note, PageHeader, Skeleton, useToast } from '@/ui';
import { NextBanner } from './NextBanner';
import { TripCard } from './TripCard';
import { FILTERS, type TripFilter, applyFilter, countByFilter, parseFilter, toEntries } from './model';
import styles from './trips.module.css';

const EMPTY_BY_FILTER: Record<Exclude<TripFilter, 'all'>, { title: string; body: string }> = {
  upcoming: { title: '예정된 여행이 없어요', body: '새 여행을 만들면 여기에 D-day와 함께 모여요.' },
  ongoing: { title: '지금 떠나 있는 여행이 없어요', body: '여행 기간이 시작되면 이곳에 자동으로 나타나요.' },
  past: { title: '다녀온 여행이 아직 없어요', body: '다녀온 곳과 날짜만 정하면, 사진 없이도 여행장을 시작할 수 있어요.' },
  archived: { title: '보관한 여행이 없어요', body: '여행 카드의 보관 버튼을 누르면 여기서 다시 찾을 수 있어요.' },
};

function ListSkeleton() {
  return (
    <div className={styles.grid} aria-busy="true" aria-label="내 여행을 불러오는 중">
      {Array.from({ length: 6 }, (_, index) => (
        <Skeleton key={index} height={280} style={{ borderRadius: 'var(--radius-card)' }} />
      ))}
    </div>
  );
}

/** 내 여행: 곧 떠나는 여행 + 검색·필터 + 여행 카드 목록 */
export default function TripsPage() {
  const store = useStore();
  const toast = useToast();
  const state = useAppState();
  const trips = useTrips();
  const allPhotos = usePhotos();
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const filter = parseFilter(params.get('filter'));
  const [text, setText] = useState(() => params.get('q') ?? '');
  const query = useDeferredValue(text);

  // 검색어는 주소(?q=)에도 남겨요. 입력은 즉시 반영하고 주소는 잠깐 뒤에 바꿔요.
  const urlQuery = params.get('q') ?? '';
  useEffect(() => {
    // 주소와 이미 같으면 아무것도 하지 않아요(켜자마자 도는 타이머가 방금 누른 분류 칩을 옛 주소로 되돌리지 않게)
    if (text.trim() === urlQuery) return undefined;
    const timer = setTimeout(() => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (text.trim()) next.set('q', text.trim());
          else next.delete('q');
          return next.toString() === current.toString() ? current : next;
        },
        { replace: true },
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [text, urlQuery, setParams]);

  const entries = useMemo(() => toEntries(trips, now), [trips, now]);
  const counts = useMemo(() => countByFilter(entries), [entries]);
  const visible = useMemo(() => applyFilter(entries, filter, query), [entries, filter, query]);
  const home = useMemo(() => selectHome(trips, now), [trips, now]);
  const photoCovers = useMemo(() => new Map(trips.map((trip) => [trip.id, firstPhotoCover(trip.id, allPhotos)] as const)), [trips, allPhotos]);
  const progress = useMemo(() => new Map(trips.map((trip) => [trip.id, planVsActualLabel(planVsActual(trip, allPhotos))] as const)), [trips, allPhotos]);
  const bannerTrip = home.ongoing ?? home.next;
  // 다이어리 등에서 ?trip=<id>로 오면 그 예정 여행의 떠나기 전 준비를 펼쳐 둬요
  const focusId = params.get('trip');

  const setFilter = (value: TripFilter) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === 'all') next.delete('filter');
        else next.set('filter', value);
        return next;
      },
      { replace: true },
    );

  const onArchive = useCallback(
    (trip: Trip) => {
      const archiving = !trip.archived;
      store.updateTrip(trip.id, (current) => ({ ...current, archived: archiving }));
      toast.undo(archiving ? `“${trip.name}” 여행을 보관함으로 옮겼어요.` : `“${trip.name}” 여행을 보관함에서 꺼냈어요.`, () => store.updateTrip(trip.id, (current) => ({ ...current, archived: !archiving })));
    },
    [store, toast],
  );

  const onRemove = useCallback(
    (trip: Trip) => {
      const undo = store.removeTrip(trip.id);
      toast.undo(`“${trip.name}” 여행을 삭제했어요.`, undo);
    },
    [store, toast],
  );

  const loading = state.status === 'loading';
  const searching = query.trim() !== '';
  const filterLabel = FILTERS.find((item) => item.value === filter)?.label ?? '전체';

  return (
    <div className={styles.page}>
      <PageHeader title="내 여행" />

      {loading ? (
        <ListSkeleton />
      ) : state.status === 'error' ? (
        <Note tone="error">여행 기록을 불러오지 못했어요. 기기에 저장된 기록은 그대로예요. 새로고침해 주세요.</Note>
      ) : trips.length === 0 ? (
        <EmptyState
          icon={Compass}
          title="아직 여행이 없어요"
          body="가고 싶은 곳과 날짜만 정하면 여행장이 열려요. 어디로 갈지 모르겠다면 다른 사람의 일정을 구경해 보세요."
          actions={
            <>
              <LinkButton to="/trips/new" variant="primary" icon={Plus}>
                첫 여행 만들기
              </LinkButton>
              <LinkButton to="/explore" icon={Compass}>
                탐색하기
              </LinkButton>
            </>
          }
        />
      ) : (
        <>
          <NextBanner trip={bannerTrip} photoCover={bannerTrip ? photoCovers.get(bannerTrip.id) : undefined} ongoing={home.ongoing !== null} now={now} />

          <div className={styles.toolbar}>
            <div className={styles.search}>
              <Search size={16} strokeWidth={1.5} aria-hidden="true" className={styles.searchIcon} />
              <input
                type="search"
                className={styles.searchInput}
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder="여행 이름이나 도시로 찾기"
                aria-label="내 여행 검색"
                autoComplete="off"
                enterKeyHint="search"
              />
              {text ? <IconButton icon={X} label="내 여행 검색 지우기" size="sm" variant="bare" onClick={() => setText('')} /> : null}
            </div>
            <div className={styles.filters} role="group" aria-label="여행 분류">
              {FILTERS.map((item) => (
                <Chip key={item.value} selected={filter === item.value} onClick={() => setFilter(item.value)}>
                  {item.label} {counts[item.value]}
                </Chip>
              ))}
            </div>
          </div>

          <p className={styles.count} role="status">
            {filterLabel} · {visible.length}개{searching ? ` · “${query.trim()}” 검색 결과` : ''}
          </p>

          {visible.length > 0 ? (
            <div className={styles.grid}>
              {visible.map(({ trip, status }) => (
                <TripCard key={trip.id} trip={trip} status={status} onArchive={onArchive} onRemove={onRemove} photoCover={photoCovers.get(trip.id)} progress={progress.get(trip.id)} dday={status === 'upcoming' ? formatDday(tripToday(trip, now), trip.startDate) : null} focused={focusId === trip.id} />
              ))}
            </div>
          ) : searching ? (
            <EmptyState
              icon={Search}
              title="찾는 여행이 보이지 않아요"
              body="다른 이름이나 도시로 찾아보거나, 분류를 바꿔 보세요."
              actions={
                <>
                  <Button onClick={() => setText('')}>검색 지우기</Button>
                  {filter !== 'all' ? <Button onClick={() => setFilter('all')}>전체에서 찾기</Button> : null}
                  {filter !== 'archived' ? <Button onClick={() => setFilter('archived')}>보관함에서 찾기</Button> : null}
                </>
              }
            />
          ) : filter === 'all' ? (
            <EmptyState
              title="보관하지 않은 여행이 없어요"
              body="보관한 여행은 ‘보관’ 분류에서 볼 수 있어요."
              actions={
                <Button onClick={() => setFilter('archived')}>보관 보기</Button>
              }
            />
          ) : (
            <EmptyState
              title={EMPTY_BY_FILTER[filter].title}
              body={EMPTY_BY_FILTER[filter].body}
              actions={
                <>
                  <Button onClick={() => setFilter('all')}>전체 보기</Button>
                  {filter !== 'archived' ? (
                    <LinkButton to="/trips/new" variant="primary" icon={Plus}>
                      새 여행
                    </LinkButton>
                  ) : null}
                </>
              }
            />
          )}
        </>
      )}
    </div>
  );
}
