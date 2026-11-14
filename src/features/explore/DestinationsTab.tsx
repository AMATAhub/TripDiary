import { useState } from 'react';
import { Search } from 'lucide-react';
import { useNow } from '@/data/hooks';
import { dateInTimeZone, deviceTimeZone, parseDate } from '@/domain/date';
import { DESTINATION_GUIDES, type DestinationGuide } from '@/domain/destinations';
import { Button, Card, Chip, Cover, EmptyState, LinkButton, TextField } from '@/ui';
import styles from './explore.module.css';

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);

function normalize(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('ko-KR');
}

function matches(guide: DestinationGuide, query: string): boolean {
  if (!query) return true;
  return normalize([guide.city, guide.country, guide.summary, ...guide.tags].join(' ')).includes(query);
}

function GuideCard({ guide, month }: { guide: DestinationGuide; month: number | null }) {
  return (
    <article className={styles.dest}>
      <div className={styles.destCover}>
        <Cover src={guide.image} seed={guide.city} />
        <Chip variant="photo" className={styles.destSample}>
          샘플 정보
        </Chip>
      </div>
      <div className={styles.destBody}>
        <div>
          <h3 className={`display ${styles.destCity}`}>{guide.city}</h3>
          <p className={`display ${styles.destCountry}`}>{guide.country}</p>
        </div>
        <div>
          <p className={styles.label}>가기 좋은 달</p>
          <div className={styles.chips} role="list" aria-label={`${guide.city} 가기 좋은 달`}>
            {guide.bestMonths.map((m) => (
              <span role="listitem" key={m}>
                <Chip variant={m === month ? 'lime' : 'light'}>{m}월</Chip>
              </span>
            ))}
          </div>
        </div>
        <div className={styles.chips}>
          {guide.tags.map((tag) => (
            <Chip key={tag}>{tag}</Chip>
          ))}
          <Chip>추천 {guide.days}일</Chip>
        </div>
        <p className={styles.destSummary}>{guide.summary}</p>
        <LinkButton to={`/trips/new?city=${encodeURIComponent(guide.city)}`} variant="primary" block className={styles.destAction}>
          이곳으로 여행 계획 만들기
        </LinkButton>
      </div>
    </article>
  );
}

/** 여행지 탭: 달을 고르면 그 달에 좋은 여행지를 보여 줘요 (자체 작성 샘플 정보). */
export function DestinationsTab() {
  const now = useNow();
  const currentMonth = parseDate(dateInTimeZone(now, deviceTimeZone())).m;
  const [month, setMonth] = useState<number | null>(currentMonth);
  const [query, setQuery] = useState('');
  const normalized = normalize(query.trim());
  const list = DESTINATION_GUIDES.filter((guide) => (month === null || guide.bestMonths.includes(month)) && matches(guide, normalized));

  return (
    <div className={styles.panel}>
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
      <section aria-labelledby="dest-title">
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle} id="dest-title">
            {month === null ? '모든 여행지' : `${month}월에 좋은 여행지`}
          </h2>
          <span className={styles.sectionCount}>{list.length}곳 · 샘플 정보</span>
        </div>
        {list.length === 0 ? (
          <Card>
            <EmptyState
              icon={Search}
              title="조건에 맞는 여행지가 없어요"
              body="다른 달을 고르거나 검색어를 바꿔 보세요. 목록에 없는 도시도 여행 계획에서 직접 넣을 수 있어요."
              actions={
                <>
                  <Button
                    onClick={() => {
                      setMonth(null);
                      setQuery('');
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
          <div className={styles.grid}>
            {list.map((guide) => (
              <GuideCard key={guide.id} guide={guide} month={month} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
