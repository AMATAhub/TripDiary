import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { useNow } from '@/data/hooks';
import { dateInTimeZone, deviceTimeZone, parseDate } from '@/domain/date';
import { bestPerCity, loadAllCandidates, picksForMonth, type CandidatePick, SCORE_KEYS, SCORE_LABEL, SCORE_MAX, SOURCE_KIND_LABEL, SOURCE_KINDS, type MonthlyPick, type ScoreKey } from '@/domain/monthlyPicks';
import typhoonNow from '@/domain/typhoonNow.json';
import { loadProfiles, PROFILE_SOURCE_KINDS, type CityProfile, type ProfileSourceKind } from '@/domain/cityProfiles';
import { Button, Card, Chip, Cover, Dialog, EmptyState, LinkButton, PillTabs, StatusPill, TextField } from '@/ui';
import { useSkin } from '@/parts';
import { CATEGORIES, DAY_OPTIONS } from './CategoryMenu';
import styles from './explore.module.css';

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);

function normalize(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('ko-KR');
}

interface Filters {
  categories: readonly string[];
  days: readonly number[];
}

const NO_FILTERS: Filters = { categories: [], days: [] };

/** 카테고리와 추천일 수를 둘 다 고르면 둘 다 맞아야 해요. 한 메뉴 안에서 여러 개를 고르면 그중 하나만 맞아도 돼요. */
function matches(pick: MonthlyPick, query: string, filters: Filters = NO_FILTERS): boolean {
  if (filters.categories.length > 0 && !pick.tags.some((tag) => filters.categories.includes(tag))) return false;
  if (filters.days.length > 0 && !filters.days.includes(pick.days)) return false;
  if (!query) return true;
  return normalize([pick.city, pick.nameEn, pick.country, pick.highlight, ...pick.tags].join(' ')).includes(query);
}

function costText(pick: MonthlyPick): string {
  return `${pick.cost.minManwon}~${pick.cost.maxManwon}만원`;
}

function partsText(pick: MonthlyPick): string {
  return SCORE_KEYS.map((key) => `${SCORE_LABEL[key]} ${pick.scores[key]}/${SCORE_MAX[key]}`).join(', ');
}

/** 다섯 항목을 한 줄 막대로: 칸 너비는 만점에 비례하고 채움은 받은 점수예요. 읽어 주는 글은 따로 있어요. */
function ScoreBar({ pick }: { pick: MonthlyPick }) {
  return (
    <>
      <div className={styles.stack} aria-hidden="true">
        {SCORE_KEYS.map((key) => (
          <span key={key} className={styles.stackCell} style={{ flexGrow: SCORE_MAX[key] }}>
            <span className={styles.fill} style={{ width: `${(pick.scores[key] / SCORE_MAX[key]) * 100}%` }} />
          </span>
        ))}
      </div>
      <span className="sr-only">세부 점수: {partsText(pick)}</span>
    </>
  );
}

function PickCard({ pick, rank, showMonth, onOpen }: { pick: MonthlyPick; rank: number; showMonth: boolean; onOpen: (pick: MonthlyPick) => void }) {
  return (
    // 카드 빈 곳을 눌러도 열려요 (마우스 편의). 키보드·스크린리더는 "점수 자세히" 버튼을 써요.
    <li className={styles.pickCard} onClick={(event) => !(event.target as HTMLElement).closest('a, button') && onOpen(pick)}>
      <span className={`display ${styles.rank}`} aria-hidden="true">
        {rank}
      </span>
      <div className={styles.pickMain}>
        <div className={styles.pickHead}>
          <div className={styles.pickTitle}>
            <h3 className={`display ${styles.destCity}`}>
              <span className="sr-only">{rank}위 </span>
              {pick.city}
            </h3>
            <p className={`display ${styles.destCountry}`}>
              {pick.country}
              {showMonth ? ` · 가장 좋은 달 ${pick.month}월` : ''}
            </p>
          </div>
          <p className={styles.total}>
            <span className={`display ${styles.totalNum}`}>{pick.total}</span>
            <span className={styles.totalUnit}>점</span>
          </p>
        </div>
        <ScoreBar pick={pick} />
        <p className={styles.destSummary}>{highlightText(pick)}</p>
        <div className={styles.chips}>
          {pick.tags.map((tag) => (
            <Chip key={tag}>{tag}</Chip>
          ))}
          <Chip>추천 {pick.days}일</Chip>
        </div>
        <p className={styles.cost}>예상 1인 {costText(pick)}</p>
        <div className={styles.pickActions}>
          <Button onClick={() => onOpen(pick)} aria-label={`${pick.city} 점수 자세히`}>
            점수 자세히
          </Button>
          <LinkButton to={`/trips/new?city=${encodeURIComponent(planCity(pick.city))}`} variant="primary">
            이곳으로 여행 계획 만들기
          </LinkButton>
        </div>
      </div>
    </li>
  );
}

/** (새 디자인) 사진 순위 카드: 사진 위 순위·점수·도시, 아래 한 줄 이유와 예산 (조각 explore.pick) */
function PickCardTripi({ pick, rank, showMonth, photo, onOpen }: { pick: MonthlyPick; rank: number; showMonth: boolean; photo?: CityPhoto; onOpen: (pick: MonthlyPick) => void }) {
  const tags = [...pick.tags.slice(0, 2), `추천 ${pick.days}일`].join(' · ');
  return (
    // 사진·제목 칸 전체가 "점수 자세히" 버튼이에요. 카드 빈 곳을 눌러도 열려요(마우스 편의).
    <li className={styles.rk} onClick={(event) => !(event.target as HTMLElement).closest('a, button') && onOpen(pick)}>
      <div className={styles.rkPhoto} title={photo?.credit}>
        <Cover src={photo?.image} seed={pick.city} className={styles.rkImg} sizes="(max-width: 767px) calc(100vw - 28px), 33vw" />
        <span className={styles.rkScrim} aria-hidden="true" />
        <span className={styles.rkNo} aria-hidden="true">
          {rank}
        </span>
        {/* 눌러서 점수 자세히를 볼 수 있다는 표시(›) */}
        <StatusPill tone="photo" className={styles.rkScore}>
          {pick.total}점
          <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
        </StatusPill>
        <div className={styles.rkTitle}>
          <h3 className={`display ${styles.rkCity}`}>
            <span className="sr-only">{rank}위 </span>
            {pick.city}
          </h3>
          <span className={styles.rkCountry}>
            {pick.country}
            {showMonth ? ` · 가장 좋은 달 ${pick.month}월` : ''}
          </span>
        </div>
        <button type="button" className={styles.rkOpen} onClick={() => onOpen(pick)} aria-label={`${pick.city} 점수 자세히`} />
      </div>
      <div className={styles.rkBody}>
        <p className={styles.rkReason}>{highlightText(pick)}</p>
        <p className={styles.rkTags}>{tags}</p>
        <div className={styles.rkFoot}>
          <span className={styles.rkCost}>1인 {costText(pick)}</span>
          <LinkButton size="sm" to={`/trips/new?city=${encodeURIComponent(planCity(pick.city))}`} variant="primary" ariaLabel={`${pick.city} 여행 만들기`}>
            여행 만들기
          </LinkButton>
        </div>
      </div>
    </li>
  );
}

interface CityPhoto {
  image: string;
  credit: string;
}

/** 도시 대표 샘플 사진: 샘플 장소 목록이 커서 새 디자인일 때만 따로 불러요 */
function useCityPhotos(enabled: boolean): ReadonlyMap<string, CityPhoto> {
  const [photos, setPhotos] = useState<ReadonlyMap<string, CityPhoto>>(new Map());
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    void import('@/platform/citySamples').then(
      ({ CITY_SAMPLE_CATALOG, citySamplePhoto }) => {
        if (!alive) return;
        const map = new Map<string, CityPhoto>();
        for (const city of new Set(CITY_SAMPLE_CATALOG.map((sample) => sample.city))) {
          const found = citySamplePhoto(city);
          if (found) map.set(city, { image: found.image, credit: found.credit ? `사진: ${found.credit.author} (${found.credit.license}, 위키미디어 공용)` : '' });
        }
        setPhotos(map);
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [enabled]);
  return photos;
}

/** 여행 만들기에 넘길 도시 이름: '속초·설악산' → '속초', '오키나와(나하)' → '오키나와' (도시 사전 이름과 맞춰요) */
function planCity(city: string): string {
  return city.replace(/\(.*?\)/g, '').split('·')[0]!.trim();
}

interface TyphoonStorm {
  name: string;
  status?: string;
  forecast?: string;
  affects?: string[];
  source?: string;
}

/** 지금 활동 중인 태풍이 보이는 추천 여행지에 영향을 주면 알려요. 자료는 요청할 때 새로 확인해요(실시간 아님, 기준 시각 표시). */
function TyphoonNotice({ cities }: { cities: string[] }) {
  const data = typhoonNow as { asOf?: string; storms?: TyphoonStorm[] };
  const shown = new Set(cities);
  const storms = (data.storms ?? []).filter((storm) => storm && typeof storm.name === 'string' && (storm.affects ?? []).some((city) => shown.has(city)));
  if (storms.length === 0) return null;
  return (
    <Card className={styles.typhoon} label="태풍 소식">
      <p className={styles.typhoonHead}>태풍 소식 · {data.asOf ? `${data.asOf.slice(0, 16).replace('T', ' ')} 기준` : '기준 시각 없음'}</p>
      <ul className={styles.profileList}>
        {storms.map((storm) => (
          <li key={storm.name}>
            <strong>{storm.name}</strong>
            {storm.status ? ` (${storm.status})` : ''}
            {storm.forecast ? ` — ${storm.forecast}` : ''}
            {storm.affects && storm.affects.length > 0 ? <span className={styles.profileMeta}> · 영향: {storm.affects.filter((city) => shown.has(city)).join(', ')}</span> : null}
          </li>
        ))}
      </ul>
      <p className={styles.reason}>실시간 정보가 아니에요. 떠나기 전에 기상청 태풍 정보를 꼭 확인해 주세요.</p>
    </Card>
  );
}

/** 그 달만의 볼거리를 못 찾은 달은 그렇다고 밝히고 기본 볼거리를 보여 줘요(점수도 낮아요). */
function highlightText(pick: MonthlyPick): string {
  if (pick.seasonKind !== 'basic') return pick.highlight;
  const basic = pick.highlight.replace(/^기본 볼거리\s*[:·]\s*/, '');
  return `이 달만의 볼거리는 찾지 못했어요 · 기본 볼거리: ${basic}`;
}

function reasonFor(pick: MonthlyPick, key: ScoreKey): string {
  switch (key) {
    case 'safety': {
      const { level, hazard, asOf, nearby } = pick.safety;
      const typhoon = pick.typhoon && pick.typhoon.risk !== '없음' && pick.typhoon.season ? `태풍철 ${pick.typhoon.season} · 이 달 위험 ${pick.typhoon.risk}` : '';
      return [`여행경보 ${level}`, hazard ? `계절 위험: ${hazard}` : '', typhoon, nearby ? `근처 지역 경보(점수에는 넣지 않음): ${nearby}` : '', `기준일 ${asOf}`].filter(Boolean).join(' · ');
    }
    case 'weather': {
      const { highC, lowC, rainDays, rainMm } = pick.weather;
      const rain = rainDays !== undefined ? ` · 비 오는 날 약 ${Math.round(rainDays)}일` : rainMm !== undefined ? ` · 강수량 ${Math.round(rainMm)}mm` : '';
      const note = pick.weather.note ? ` · ${pick.weather.note}` : '';
      return `낮 최고 ${highC}°C / 밤 최저 ${lowC}°C${rain}${note} (월평균, ${pick.weather.source})`;
    }
    case 'season': {
      const parts = pick.seasonParts;
      const local = pick.localEvents && pick.localEvents.length > 0 ? ` · 숨은 지역 축제: ${pick.localEvents.join(', ')}` : '';
      const breakdown = parts ? ` (기본 ${parts.base} · 연중 볼거리 +${parts.sights} · 그 달 인기 +${parts.popularity} · 대표 행사·제철 +${parts.events} · 지역 축제 +${parts.local})` : '';
      return `${highlightText(pick)}${local}${breakdown}`;
    }
    case 'crowd':
      return pick.crowdNotes && pick.crowdNotes.length > 0 ? `감점·가점: ${pick.crowdNotes.join(', ')}` : '연휴·성수기와 겹치지 않는 달이에요';
    case 'cost':
      return `1인 ${costText(pick)}${pick.cost.basis ? ` · ${pick.cost.basis}` : ''}`;
  }
}

function PickDialog({ pick, onClose }: { pick: MonthlyPick | null; onClose: () => void }) {
  return (
    <Dialog open={pick !== null} onClose={onClose} title={pick ? `${pick.rank}위 ${pick.city} · ${pick.month}월 · ${pick.total}점` : '점수 자세히'} wide actions={<Button onClick={onClose}>닫기</Button>}>
      {pick ? <PickBody key={`${pick.month}:${pick.city}`} pick={pick} /> : null}
    </Dialog>
  );
}

type DetailTab = 'score' | 'about';
const DETAIL_TABS = [
  { value: 'score', label: '점수' },
  { value: 'about', label: '여행지 자세히' },
] as const;

/** 점수와 여행지 소개를 탭으로 나눠요. 소개 자료가 없는 도시는 점수만 보여 줘요. */
function PickBody({ pick }: { pick: MonthlyPick }) {
  const [profile, setProfile] = useState<CityProfile | null>(null);
  const [tab, setTab] = useState<DetailTab>('score');
  useEffect(() => {
    let alive = true;
    void loadProfiles().then((map) => {
      if (alive) setProfile(map.get(pick.city) ?? null);
    });
    return () => {
      alive = false;
    };
  }, [pick.city]);
  if (!profile) return <PickDetail pick={pick} />;
  return (
    <div className={styles.detail}>
      <PillTabs<DetailTab> items={DETAIL_TABS} value={tab} onChange={setTab} label={`${pick.city} 자세히 보기`} />
      <div role="tabpanel" aria-label={tab === 'score' ? '점수' : '여행지 자세히'}>
        {tab === 'score' ? <PickDetail pick={pick} /> : <ProfileDetail profile={profile} pick={pick} />}
      </div>
    </div>
  );
}

const PROFILE_SOURCE_LABEL: Record<ProfileSourceKind, string> = {
  activity: '액티비티',
  sight: '볼거리',
  stay: '숙소',
  safety: '치안',
  transport: '가는 법',
  food: '음식',
  general: '일반',
};

function ProfileSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.profileSection}>
      <h3 className={styles.detailHead}>{title}</h3>
      {children}
    </section>
  );
}

function ProfileDetail({ profile, pick }: { profile: CityProfile; pick: MonthlyPick }) {
  const groups = PROFILE_SOURCE_KINDS.map((kind) => ({ kind, items: profile.sources.filter((source) => source.kind === kind) })).filter((group) => group.items.length > 0);
  return (
    <div className={styles.detail}>
      <p className={styles.detailLead}>{profile.summary}</p>
      {profile.activities.length > 0 ? (
        <ProfileSection title="액티비티">
          <ul className={styles.profileList}>
            {profile.activities.map((item) => (
              <li key={item.name}>
                <strong>{item.name}</strong>
                {item.desc ? ` — ${item.desc}` : ''}
                {item.priceKrw ? <span className={styles.profileMeta}> · {item.priceKrw}</span> : null}
                {item.bestMonths && item.bestMonths.length > 0 ? <span className={styles.profileMeta}> · {item.bestMonths.join('·')}월</span> : null}
              </li>
            ))}
          </ul>
        </ProfileSection>
      ) : null}
      {profile.sights.length > 0 ? (
        <ProfileSection title="볼거리">
          <ul className={styles.profileList}>
            {profile.sights.map((item) => (
              <li key={item.name}>
                <strong>{item.name}</strong>
                {item.desc ? ` — ${item.desc}` : ''}
              </li>
            ))}
          </ul>
        </ProfileSection>
      ) : null}
      {profile.scenery ? (
        <ProfileSection title="경치">
          <p className={styles.reason}>{profile.scenery}</p>
        </ProfileSection>
      ) : null}
      {profile.stay.length > 0 ? (
        <ProfileSection title="숙소 가격대 (1박 객실 기준)">
          <ul className={styles.profileList}>
            {profile.stay.map((row) => (
              <li key={`${row.tier}:${row.area}`}>
                <strong>{row.tier}</strong> {row.priceManwon.min}~{row.priceManwon.max}만원
                {row.area ? <span className={styles.profileMeta}> · {row.area}</span> : null}
                {row.note ? <span className={styles.profileMeta}> · {row.note}</span> : null}
              </li>
            ))}
          </ul>
        </ProfileSection>
      ) : null}
      {profile.food.length > 0 ? (
        <ProfileSection title="음식">
          <p className={styles.reason}>{profile.food.join(' · ')}</p>
        </ProfileSection>
      ) : null}
      {profile.safety.summary ? (
        <ProfileSection title="치안">
          <p className={styles.reason}>{profile.safety.summary}</p>
          {profile.safety.tips.length > 0 ? (
            <ul className={styles.profileList}>
              {profile.safety.tips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          ) : null}
        </ProfileSection>
      ) : null}
      {profile.transport.fromKorea ? (
        <ProfileSection title="가는 법">
          <p className={styles.reason}>{profile.transport.fromKorea}</p>
          {profile.transport.local ? <p className={styles.reason}>{profile.transport.local}</p> : null}
        </ProfileSection>
      ) : null}
      {profile.bestMonths.text ? (
        <ProfileSection title="가기 좋은 달">
          <p className={styles.reason}>{profile.bestMonths.text}</p>
        </ProfileSection>
      ) : null}
      {groups.length > 0 ? (
        <ProfileSection title="출처">
          {groups.map((group) => (
            <div key={group.kind} className={styles.sourceGroup}>
              <p className={styles.label}>{PROFILE_SOURCE_LABEL[group.kind]}</p>
              <ul className={styles.sources}>
                {group.items.map((source) => (
                  <li key={source.url}>
                    <a href={source.url} target="_blank" rel="noopener noreferrer" className={styles.sourceLink}>
                      {source.title}
                      <span className="sr-only"> (새 창)</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </ProfileSection>
      ) : null}
      <p className={styles.footnote}>
        <strong>참고 정보</strong> 가격과 운항, 치안은 바뀔 수 있어요{profile.checkedAt ? `(확인 ${profile.checkedAt})` : ''}. 떠나기 전에 다시 확인해 주세요.
      </p>
      <LinkButton to={`/trips/new?city=${encodeURIComponent(planCity(pick.city))}`} variant="primary" block>
        이곳으로 여행 계획 만들기
      </LinkButton>
    </div>
  );
}

function PickDetail({ pick }: { pick: MonthlyPick }) {
  const groups = SOURCE_KINDS.map((kind) => ({ kind, items: pick.sources.filter((source) => source.kind === kind) })).filter((group) => group.items.length > 0);
  return (
    <div className={styles.detail}>
      <p className={styles.detailLead}>
        {pick.country} · {pick.month}월 · 100점 만점에 <strong>{pick.total}점</strong> · 추천 {pick.days}일
        {'inTop10' in pick && pick.inTop10 === false ? ' · 이 달 TOP 10 밖(같은 기준으로 매긴 점수)' : ''}
      </p>
      <ul className={styles.criteria} aria-label="항목별 점수">
        {SCORE_KEYS.map((key) => (
          <li key={key} className={styles.criterion}>
            <div className={styles.criterionHead}>
              <span className={styles.criterionName}>{SCORE_LABEL[key]}</span>
              <span className={styles.criterionScore}>
                {pick.scores[key]}/{SCORE_MAX[key]}
              </span>
            </div>
            <div className={styles.bar} aria-hidden="true">
              <span className={styles.fill} style={{ width: `${(pick.scores[key] / SCORE_MAX[key]) * 100}%` }} />
            </div>
            <p className={styles.reason}>{reasonFor(pick, key)}</p>
          </li>
        ))}
      </ul>
      <div>
        <h3 className={styles.detailHead}>왜 이 달인가요</h3>
        <p className={styles.reason}>{pick.why}</p>
      </div>
      {pick.caution ? (
        <div>
          <h3 className={styles.detailHead}>알아두세요</h3>
          <p className={styles.reason}>{pick.caution}</p>
        </div>
      ) : null}
      {groups.length > 0 ? (
        <div>
          <h3 className={styles.detailHead}>출처</h3>
          {groups.map((group) => (
            <div key={group.kind} className={styles.sourceGroup}>
              <p className={styles.label}>{SOURCE_KIND_LABEL[group.kind]}</p>
              <ul className={styles.sources}>
                {group.items.map((source) => (
                  <li key={source.url}>
                    <a href={source.url} target="_blank" rel="noopener noreferrer" className={styles.sourceLink}>
                      {source.title}
                      <span className="sr-only"> (새 창)</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
      <p className={styles.footnote}>
        <strong>점수 기준</strong> 안전 {SCORE_MAX.safety} · 날씨 {SCORE_MAX.weather} · 시기 볼거리 {SCORE_MAX.season} · 혼잡·가격 {SCORE_MAX.crowd} · 평균 여행경비 {SCORE_MAX.cost}, 합계 100점이에요. 참고 정보라서 떠나기 전에 여행경보(기준일 {pick.safety.asOf})와 날씨, 요금을 다시 확인해 주세요.
        {pick.fixture ? ' 지금 보이는 값은 예시예요.' : ''}
      </p>
      <LinkButton to={`/trips/new?city=${encodeURIComponent(planCity(pick.city))}`} variant="primary" block>
        이곳으로 여행 계획 만들기
      </LinkButton>
    </div>
  );
}

/** 검색어가 생기면 그때 한 번 전체 후보를 불러와요. */
function useAllCandidates(enabled: boolean, month: number | null): CandidatePick[] {
  const [loaded, setLoaded] = useState<{ month: number | null; rows: CandidatePick[] } | null>(null);
  useEffect(() => {
    if (!enabled || (loaded && loaded.month === month)) return;
    let alive = true;
    void loadAllCandidates(month).then((rows) => {
      if (alive) setLoaded({ month, rows });
    });
    return () => {
      alive = false;
    };
  }, [enabled, month, loaded]);
  return loaded && loaded.month === month ? loaded.rows : [];
}

/** 여행지 탭: 달을 고르면 그 달의 추천 TOP 10을 100점 만점 점수순으로 보여 줘요. 카드를 열면 점수 근거를 대화상자로 보여 줘요. */
/** 새 디자인(조각 explore.filters): 검색어는 제목 줄이 갖고, 거르기 칩은 왼쪽 칸에서 바꿔요 */
export interface DestinationsSide {
  query: string;
  onQuery: (query: string) => void;
  onCategories: (next: string[]) => void;
  onDays: (next: number[]) => void;
}

/** 메뉴 순서를 지키며 하나를 켜고 꺼요 */
function toggled<T>(order: readonly T[], chosen: readonly T[], value: T): T[] {
  return order.filter((item) => (item === value ? !chosen.includes(item) : chosen.includes(item)));
}

/** (새 디자인) 왼쪽 거르기 칸: 언제(달) · 분위기 · 기간. 폰에서는 위에 가로로 미는 칩 줄이에요 */
function FilterSide({ month, onMonth, categories, days, side }: { month: number | null; onMonth: (month: number | null) => void; categories: readonly string[]; days: readonly number[]; side: DestinationsSide }) {
  // 폰에서 달 칩 줄이 가로로 넘치면 처음 열 때 고른 달이 보이게 밀어 둬요(화면 전체는 움직이지 않아요)
  const monthsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = monthsRef.current;
    const on = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && on && row.scrollWidth > row.clientWidth) row.scrollLeft = Math.max(0, on.offsetLeft - 48);
  }, []);
  return (
    <aside className={styles.side} aria-label="여행지 거르기">
      <div className={styles.sideGroup}>
        <p className={styles.sideLabel} aria-hidden="true">
          언제
        </p>
        <div className={styles.sideChips} role="group" aria-label="떠나는 달" ref={monthsRef}>
          <Chip selected={month === null} onClick={() => onMonth(null)}>
            전체
          </Chip>
          {MONTHS.map((m) => (
            <Chip key={m} selected={month === m} onClick={() => onMonth(m)}>
              {m}월
            </Chip>
          ))}
        </div>
      </div>
      <div className={styles.sideGroup}>
        <p className={styles.sideLabel} aria-hidden="true">
          분위기
        </p>
        <div className={styles.sideChips} role="group" aria-label="분위기">
          {CATEGORIES.map((category) => (
            <Chip key={category} selected={categories.includes(category)} onClick={() => side.onCategories(toggled<string>(CATEGORIES, categories, category))}>
              {category}
            </Chip>
          ))}
        </div>
      </div>
      <div className={styles.sideGroup}>
        <p className={styles.sideLabel} aria-hidden="true">
          기간
        </p>
        <div className={styles.sideChips} role="group" aria-label="추천일 수">
          {DAY_OPTIONS.map((day) => (
            <Chip key={day} selected={days.includes(day)} onClick={() => side.onDays(toggled<number>(DAY_OPTIONS, days, day))}>
              {day}일
            </Chip>
          ))}
        </div>
      </div>
    </aside>
  );
}

export function DestinationsTab({ categories = [], days = [], onClearFilters, side }: { categories?: readonly string[]; days?: readonly number[]; onClearFilters?: () => void; side?: DestinationsSide }) {
  const filters = useMemo<Filters>(() => ({ categories, days }), [categories, days]);
  const filterText = [categories.join('·'), days.map((day) => `${day}일`).join('·')].filter(Boolean).join(' · ');
  const now = useNow();
  const currentMonth = parseDate(dateInTimeZone(now, deviceTimeZone())).m;
  const [month, setMonth] = useState<number | null>(currentMonth);
  const [ownQuery, setOwnQuery] = useState('');
  const query = side ? side.query : ownQuery;
  const setQuery = side ? side.onQuery : setOwnQuery;
  const [selected, setSelected] = useState<MonthlyPick | null>(null);
  const normalized = normalize(query.trim());
  const base = useMemo(() => (month === null ? bestPerCity() : picksForMonth(month)), [month]);
  const list = base.filter((pick) => matches(pick, normalized, filters));
  const sourceCount = new Set(list.flatMap((pick) => pick.sources.map((source) => source.url))).size;
  const filtering = normalized.length > 0 || filterText.length > 0;
  const all = useAllCandidates(filtering, month);
  const outside = useMemo(() => {
    if (!filtering || all.length === 0) return [];
    const listed = new Set(list.map((pick) => pick.city));
    const pool = month === null ? bestPerCity(all) : all.filter((pick) => pick.month === month);
    return (pool as CandidatePick[]).filter((pick) => !listed.has(pick.city) && matches(pick, normalized, filters)).sort((a, b) => b.total - a.total);
  }, [all, list, month, normalized, filters, filtering]);
  const noData = month !== null && base.length === 0;
  const tripi = useSkin('explore.pick') === 'tripi';
  const photos = useCityPhotos(tripi);
  const card = (pick: MonthlyPick, rank: number, key: string) =>
    tripi ? (
      <PickCardTripi key={key} pick={pick} rank={rank} showMonth={month === null} photo={photos.get(planCity(pick.city))} onOpen={setSelected} />
    ) : (
      <PickCard key={key} pick={pick} rank={rank} showMonth={month === null} onOpen={setSelected} />
    );

  const body = (
    <div className={styles.panel}>
      {side ? null : (
        <Card className={styles.toolbar} label="여행지 찾기">
          <div className={styles.searchRow}>
            <TextField className={styles.search} label="여행지 검색" hideLabel placeholder="도시나 나라, 분위기로 찾기" value={query} onChange={setQuery} type="search" />
          </div>
          <div className={styles.monthChips} role="group" aria-label="떠나는 달">
            <Chip selected={month === null} onClick={() => setMonth(null)}>
              전체
            </Chip>
            {MONTHS.map((m) => (
              <Chip key={m} selected={month === m} onClick={() => setMonth(m)}>
                {m}월
              </Chip>
            ))}
          </div>
        </Card>
      )}
      <TyphoonNotice cities={list.map((pick) => pick.city)} />
      <section aria-labelledby="dest-title">
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle} id="dest-title">
            {month === null ? '도시별 최고 점수 순위' : side ? `${month}월에 가기 좋은 곳 TOP 10` : `${month}월 추천 TOP 10`}
            {filterText ? ` · ${filterText}` : ''}
          </h2>
          <span className={styles.sectionCount}>
            {list.length}곳 · 참고 정보 · 출처 {sourceCount}개
          </span>
        </div>
        {list.length === 0 && outside.length > 0 ? (
          <p className={styles.reason}>{month === null ? '순위 안에는' : `${month}월 TOP 10 안에는`} 조건에 맞는 곳이 없어요. 아래에서 같은 기준으로 매긴 다른 여행지를 볼 수 있어요.</p>
        ) : list.length === 0 ? (
          <Card>
            <EmptyState
              icon={Search}
              title={noData ? `${month}월 추천은 준비 중이에요` : '조건에 맞는 여행지가 없어요'}
              body={noData ? '다른 달을 골라 보세요. 목록에 없는 도시도 여행 계획에서 직접 넣을 수 있어요.' : '다른 달을 고르거나 검색어를 바꿔 보세요. 목록에 없는 도시도 여행 계획에서 직접 넣을 수 있어요.'}
              actions={
                <>
                  <Button
                    onClick={() => {
                      setMonth(null);
                      setQuery('');
                      onClearFilters?.();
                    }}
                  >
                    조건 지우기
                  </Button>
                  <LinkButton to="/trips/new" variant="primary">
                    새 여행 계획
                  </LinkButton>
                </>
              }
            />
          </Card>
        ) : (
          <ol className={styles.picks}>{list.map((pick, index) => card(pick, month === null ? index + 1 : pick.rank, `${pick.month}-${pick.city}`))}</ol>
        )}
      </section>
      {outside.length > 0 ? (
        <section aria-labelledby="dest-outside-title">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle} id="dest-outside-title">
              {month === null ? '순위 밖 여행지' : `${month}월 TOP 10 밖 여행지`}
            </h2>
            <span className={styles.sectionCount}>
              {normalized ? '검색한' : '조건에 맞는'} 도시 {outside.length}곳 · 같은 기준으로 매긴 점수예요
            </span>
          </div>
          <ol className={styles.picks}>{outside.map((pick) => card(pick, pick.rank, `out-${pick.month}-${pick.city}`))}</ol>
        </section>
      ) : null}
      <PickDialog pick={selected} onClose={() => setSelected(null)} />
    </div>
  );
  if (!side) return body;
  return (
    <div className={styles.sideLayout}>
      <FilterSide month={month} onMonth={setMonth} categories={categories} days={days} side={side} />
      {body}
    </div>
  );
}
