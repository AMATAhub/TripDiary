import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { BookOpen, Compass, Plus, Search, X } from 'lucide-react';
import { useAppState, useNow, usePhotos, useTrips } from '@/data/hooks';
import { formatDday } from '@/domain/date';
import { firstPhotoCover, planVsActual, planVsActualLabel, selectHome, tripToday } from '@/domain/trip';
import { Button, Chip, EmptyState, FloatingAction, IconButton, LinkButton, Note, PageHeader, PillTabs, Skeleton, cx } from '@/ui';
import { useFlag, useSkin } from '@/parts';
import { usePhoneWidth } from '@/features/plan/usePhoneWidth';
import { useTripActions } from './actions';
import { NextBanner } from './NextBanner';
import { TripCard } from './TripCard';
import { TripCardTripi } from './TripCardTripi';
import { FILTERS, type TripFilter, applyFilter, countByFilter, legacyTripsRedirect, parseFilter, toEntries } from './model';
import styles from './trips.module.css';

const EMPTY_BY_FILTER: Record<Exclude<TripFilter, 'all'>, { title: string; body: string }> = {
  upcoming: { title: '예정된 여행이 없어요', body: '새 여행을 만들면 여기에 D-day와 함께 모여요.' },
  ongoing: { title: '지금 떠나 있는 여행이 없어요', body: '여행 기간이 시작되면 이곳에 자동으로 나타나요.' },
  archived: { title: '보관한 여행이 없어요', body: '여행 카드의 보관 버튼을 누르면 여기서 다시 찾을 수 있어요. 다녀온 여행을 보관하면 다이어리의 ‘보관한 여행’에 있어요.' },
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

/** 맨 아래 조용한 안내: 지난 여행은 다이어리 책장에 있어요 */
function DiaryLink({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <p className={styles.diaryRow}>
      <Link to="/diary" className={styles.diaryLink}>
        <BookOpen size={15} strokeWidth={1.75} aria-hidden="true" />
        <span>지난 여행 {count}개는 다이어리에 있어요</span>
        <span aria-hidden="true">›</span>
      </Link>
    </p>
  );
}

/**
 * 내 여행: 계획 중이거나 여행 중인 여행 + 검색·필터 + 여행 카드 목록.
 * 지난 여행은 다이어리 책장(/diary)에서 봐요. 예전 주소(?filter=past, 지난 여행의 ?trip=)는 다이어리로 바꿔 보내요.
 */
export default function TripsPage() {
  const state = useAppState();
  const trips = useTrips();
  const now = useNow();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const ready = state.status === 'ready';
  // 기록이 필요 없는 예전 주소(?filter=past)는 바로 바꿔요
  const immediate = legacyTripsRedirect(params, null, now);

  // 기록이 필요한 규칙(지난 여행의 ?trip=, 지난 여행만 보관한 ?filter=archived)은 처음 불러왔을 때 한 번만 봐요.
  // (보관 분류에서 마지막 여행을 꺼내도 다이어리로 튕기지 않게)
  const checked = useRef(false);
  const pending = ready && !checked.current ? legacyTripsRedirect(params, trips, now) : null;
  useEffect(() => {
    if (!ready || checked.current) return;
    checked.current = true;
    const target = legacyTripsRedirect(params, trips, now);
    if (target) navigate(target, { replace: true });
  }, [ready, params, trips, now, navigate]);

  if (immediate) return <Navigate to={immediate} replace />;
  return <TripsList hold={!!pending} />;
}

function TripsList({ hold }: { hold: boolean }) {
  const actions = useTripActions();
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
  // 가장 가까운 예정 여행 하나만 D-day를 연두로 강조해요
  const leadIndex = visible.findIndex((entry) => entry.status === 'upcoming');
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

  // 옛/새 디자인(조각 trips.list): 새 디자인은 "곧 떠나는 여행" 배너를 목록 첫 카드와 합치고, 분류는 전환 버튼, 카드 버튼은 ⋯ 메뉴로
  const tripi = useSkin('trips.list') === 'tripi';
  // 새 디자인에도 맨 위 한 칸(플래그 trips.nextBanner): 1순위 여행 중, 2순위 곧 떠나는 여행. 이 칸의 버튼이 화면의 분홍 하나예요
  const nextBannerOn = useFlag('trips.nextBanner');
  const phone = usePhoneWidth();
  const loading = state.status === 'loading' || hold;
  const searching = query.trim() !== '';
  const filterLabel = FILTERS.find((item) => item.value === filter)?.label ?? '전체';
  // 보관 칩은 보관한 예정·여행 중 여행이 있을 때만 (지금 보관 분류를 보고 있으면 0이어도 남겨요)
  const filters = FILTERS.filter((item) => item.value !== 'archived' || counts.archived > 0 || filter === 'archived');
  // 계획 중·여행 중인 여행이 하나도 없으면(보관 포함) 목록 대신 다음 행동을 보여요
  const nothingAhead = counts.all + counts.archived === 0;

  // 목록이 보이는 상태(분류·검색을 쓸 수 있을 때)
  const listMode = !loading && state.status !== 'error' && trips.length > 0 && !nothingAhead;
  const tripiBanner = tripi && nextBannerOn && listMode && bannerTrip !== null;
  // 폰의 떠 있는 "+ 새 여행"(플래그 trips.newFab): 목록이 보일 때만. 켜지면 이 버튼이 화면의 분홍 하나라 맨 위 칸 버튼은 흰색이 돼요
  const newFab = useFlag('trips.newFab') && tripi && phone && listMode;
  const filterTabs = <PillTabs<TripFilter> label="여행 분류" value={filter} onChange={setFilter} className={cx(styles.tabs, styles.tTabs)} items={filters.map((item) => ({ value: item.value, label: `${item.label} ${counts[item.value]}` }))} />;

  const searchBox = (
    <div className={cx(styles.search, tripi && styles.tSearch)}>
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
  );

  return (
    <div className={cx(styles.page, newFab && styles.pageFab)}>
      {newFab ? <FloatingAction to="/trips/new" label="새 여행" icon={Plus} /> : null}
      {tripi ? (
        // 새 디자인: 제목·전환 버튼·검색을 한 줄 머리말로 올려서 카드가 첫 화면에 바로 보여요(좁은 화면은 줄을 나눠요)
        tripiBanner && bannerTrip ? (
          // 맨 위 한 칸이 있으면: 제목 → 여행 중/곧 떠나는 여행 → 분류·검색 줄
          <>
            <header className={styles.tHead}>
              <h1 className={styles.tTitle}>내 여행</h1>
            </header>
            <NextBanner trip={bannerTrip} photoCover={photoCovers.get(bannerTrip.id)} ongoing={home.ongoing !== null} now={now} quiet={newFab} tripi />
            <div className={styles.tHead}>
              {filterTabs}
              {searchBox}
            </div>
          </>
        ) : (
          <header className={styles.tHead}>
            <h1 className={styles.tTitle}>내 여행</h1>
            {listMode ? (
              <>
                {filterTabs}
                {searchBox}
              </>
            ) : null}
          </header>
        )
      ) : (
        <PageHeader title="내 여행" />
      )}

      {loading ? (
        <ListSkeleton />
      ) : state.status === 'error' ? (
        <Note tone="error">여행 기록을 불러오지 못했어요. 기기에 저장된 기록은 그대로예요. 새로고침해 주세요.</Note>
      ) : trips.length === 0 ? (
        <EmptyState
          icon={Compass}
          title="아직 여행이 없어요"
          body="여행지와 날짜만 정하면 여행장이 열려요. 어디로 갈지 모르겠다면 다른 사람의 일정을 구경해 보세요."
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
      ) : nothingAhead ? (
        <EmptyState
          icon={Compass}
          title="다가오는 여행이 없어요"
          body={counts.past > 0 ? '다녀온 여행은 다이어리에 모여 있어요. 다음 여행이 생기면 새 여행을 계획해 보세요.' : '여행지와 날짜만 정하면 여행장이 열려요.'}
          actions={
            <>
              <LinkButton to="/trips/new" variant="primary" icon={Plus}>
                새 여행 계획
              </LinkButton>
              {counts.past > 0 ? (
                <LinkButton to="/diary" icon={BookOpen}>
                  다이어리 보기
                </LinkButton>
              ) : null}
            </>
          }
        />
      ) : (
        <>
          {tripi ? null : <NextBanner trip={bannerTrip} photoCover={bannerTrip ? photoCovers.get(bannerTrip.id) : undefined} ongoing={home.ongoing !== null} now={now} />}

          {tripi ? null : (
            <div className={styles.toolbar}>
              {searchBox}
              <div className={styles.filters} role="group" aria-label="여행 분류">
                {filters.map((item) => (
                  <Chip key={item.value} selected={filter === item.value} onClick={() => setFilter(item.value)}>
                    {item.label} {counts[item.value]}
                  </Chip>
                ))}
              </div>
            </div>
          )}

          {/* 새 디자인은 분류 탭에 개수가 있어서 이 줄은 화면 낭독기에만 알려요(검색 결과 수 안내) */}
          <p className={tripi ? 'sr-only' : styles.count} role="status">
            {filterLabel} · {visible.length}개{searching ? ` · “${query.trim()}” 검색 결과` : ''}
          </p>

          {/* 새 디자인의 분류는 탭이라 목록을 탭 패널로 묶어요(옛 디자인 칩 묶음은 그대로) */}
          <div role={tripi ? 'tabpanel' : undefined} aria-label={tripi ? `${filterLabel} 여행` : undefined}>
          {visible.length > 0 && tripi ? (
            <ul className={styles.tGrid} aria-label={`${filterLabel} 여행`}>
              {visible.map(({ trip, status }, index) => (
                <TripCardTripi key={trip.id} trip={trip} status={status} now={now} onArchive={actions.toggleArchive} onRemove={actions.remove} photoCover={photoCovers.get(trip.id)} progress={progress.get(trip.id)} dday={status === 'upcoming' ? formatDday(tripToday(trip, now), trip.startDate) : null} row={phone && index > 0} lead={index === leadIndex} focused={focusId === trip.id} />
              ))}
            </ul>
          ) : visible.length > 0 ? (
            <div className={styles.grid}>
              {visible.map(({ trip, status }) => (
                <TripCard key={trip.id} trip={trip} status={status} onArchive={actions.toggleArchive} onRemove={actions.remove} photoCover={photoCovers.get(trip.id)} progress={progress.get(trip.id)} dday={status === 'upcoming' ? formatDday(tripToday(trip, now), trip.startDate) : null} focused={focusId === trip.id} />
              ))}
            </div>
          ) : searching ? (
            <EmptyState
              icon={Search}
              title="찾는 여행이 보이지 않아요"
              body={counts.past > 0 ? '다른 이름이나 도시로 찾아보거나, 분류를 바꿔 보세요. 다녀온 여행은 다이어리에서 찾을 수 있어요.' : '다른 이름이나 도시로 찾아보거나, 분류를 바꿔 보세요.'}
              actions={
                <>
                  <Button onClick={() => setText('')}>검색 지우기</Button>
                  {filter !== 'all' ? <Button onClick={() => setFilter('all')}>전체에서 찾기</Button> : null}
                  {filter !== 'archived' && counts.archived > 0 ? <Button onClick={() => setFilter('archived')}>보관함에서 찾기</Button> : null}
                </>
              }
            />
          ) : filter === 'all' ? (
            <EmptyState
              title="보관하지 않은 여행이 없어요"
              body="보관한 여행은 ‘보관’ 분류에서 볼 수 있어요."
              actions={
                <>
                  <Button onClick={() => setFilter('archived')}>보관 보기</Button>
                  <LinkButton to="/trips/new" variant="primary" icon={Plus}>
                    새 여행 계획
                  </LinkButton>
                </>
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
          </div>
        </>
      )}
      {!loading && state.status !== 'error' && !nothingAhead ? <DiaryLink count={counts.past} /> : null}
    </div>
  );
}
