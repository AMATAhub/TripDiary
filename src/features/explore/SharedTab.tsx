import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Bookmark, Link2, RefreshCw, Search, Share2, Undo2 } from 'lucide-react';
import { DAYS_RANGE_LABEL, EMPTY_FILTER, SHARED_SORT_LABEL, type DaysRange, type SharedFilter, type SharedSort, filterShared, sharedStyles, sortShared } from '@/domain/share';
import type { SharedItinerary } from '@/domain/types';
import { Button, Card, Chip, Cover, EmptyState, Note, SelectField, Skeleton, TextField, useToast } from '@/ui';
import { isCloudConfigured } from '@/data/supabase/config';
import { useSharedActions, useSharedCatalog } from '@/features/shared/api';
import { copyText } from '@/features/shared/clipboard';
import { SharedCard } from '@/features/shared/SharedCard';
import { PublishDialog } from './PublishDialog';
import styles from './explore.module.css';

const MONTH_OPTIONS = [{ value: '', label: '모든 방문 월' }, ...Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `${i + 1}월` }))];
const LENGTH_CHIPS: DaysRange[] = ['short', 'medium', 'long'];
const SORT_OPTIONS = (Object.keys(SHARED_SORT_LABEL) as SharedSort[]).map((value) => ({ value, label: SHARED_SORT_LABEL[value] }));

function MineRow({ shared }: { shared: SharedItinerary }) {
  const actions = useSharedActions();
  const toast = useToast();
  const reissue = async () => {
    // 클라우드에서는 실패 이유를 reissue가 알려 줘요. 로컬 전용은 예전처럼 여기서 알려요.
    if ((await actions.reissue(shared.token)) === null && !isCloudConfigured()) toast.error('링크를 다시 만들지 못했어요. 이전 링크는 그대로예요.');
  };
  const copyLink = async () => {
    const ok = await copyText(actions.linkFor(shared.token));
    if (ok) toast.show({ message: '링크를 복사했어요.' });
    else toast.error('링크를 복사하지 못했어요. 일정 보기에서 주소를 확인해 주세요.');
  };
  return (
    <li className={styles.mineRow}>
      <span className={styles.mineThumb}>
        <Cover src={shared.cover} seed={shared.title} variant="thumb" />
      </span>
      <div>
        <p className={styles.mineTitle}>
          <Link to={`/shared/${encodeURIComponent(shared.token)}`}>{shared.title}</Link>
        </p>
        <p className={styles.mineMeta}>
          <Chip variant={shared.visibility === 'public' ? 'pink' : 'light'}>{shared.visibility === 'public' ? '공개' : '링크만'}</Chip>
          <span>
            {shared.destinations[0]?.city} · {shared.days}일 · 복사 {shared.copies}
          </span>
        </p>
      </div>
      <div className={styles.mineActions}>
        <Button size="sm" icon={Link2} onClick={copyLink}>
          링크 복사
        </Button>
        <Button size="sm" icon={RefreshCw} onClick={reissue}>
          링크 다시 만들기
        </Button>
        <Button size="sm" variant="danger" icon={Undo2} onClick={() => void actions.unpublish(shared.token)}>
          공유 멈추기
        </Button>
      </div>
    </li>
  );
}

/** 공유 일정 탭: 둘러보기(필터·정렬), 저장한 일정, 내가 공유한 일정, 공유하기 */
export function SharedTab({ shareTripId, publishOpen, onPublishOpen, onPublishClose }: { shareTripId: string | null; publishOpen: boolean; onPublishOpen: () => void; onPublishClose: () => void }) {
  const catalog = useSharedCatalog();
  const actions = useSharedActions();
  const [filter, setFilter] = useState<SharedFilter>(EMPTY_FILTER);
  const [sort, setSort] = useState<SharedSort>('recent');
  const styleOptions = useMemo(() => [{ value: '', label: '모든 스타일' }, ...sharedStyles(catalog.discover).map((style) => ({ value: style, label: style }))], [catalog.discover]);
  const list = useMemo(() => sortShared(filterShared(catalog.discover, filter), sort), [catalog.discover, filter, sort]);
  const filtered = filter.query !== '' || filter.month !== null || filter.style !== null || filter.days !== 'any';

  if (catalog.loading) {
    return (
      <div className={styles.panel} aria-busy="true">
        <Skeleton height={120} style={{ borderRadius: 'var(--radius-card)' }} />
        <Skeleton height={260} style={{ borderRadius: 'var(--radius-card)' }} />
      </div>
    );
  }

  return (
    <div className={styles.panel}>
      {catalog.error ? (
        <Note tone="warn">
          {catalog.error}{' '}
          <Button size="sm" variant="quiet" icon={RefreshCw} onClick={catalog.retry}>
            다시 시도
          </Button>
        </Note>
      ) : null}
      <Card className={styles.toolbar} label="공유 일정 찾기">
        <div className={styles.searchRow}>
          <TextField className={styles.search} label="도시나 일정 제목 검색" hideLabel placeholder="도시나 일정 제목으로 찾기" type="search" value={filter.query} onChange={(query) => setFilter({ ...filter, query })} />
          <Button variant="primary" icon={Share2} onClick={onPublishOpen}>
            내 일정 공유하기
          </Button>
        </div>
        <div className={styles.toolbarRow}>
          <SelectField label="방문 월" value={filter.month === null ? '' : String(filter.month)} onChange={(value) => setFilter({ ...filter, month: value ? Number(value) : null })} options={MONTH_OPTIONS} />
          <SelectField label="스타일" value={filter.style ?? ''} onChange={(value) => setFilter({ ...filter, style: value || null })} options={styleOptions} />
          <SelectField label="정렬" value={sort} onChange={(value) => setSort(value as SharedSort)} options={SORT_OPTIONS} />
        </div>
        <div className={styles.monthChips} role="group" aria-label="일정 길이">
          {LENGTH_CHIPS.map((range) => (
            <Chip key={range} selected={filter.days === range} onClick={() => setFilter({ ...filter, days: filter.days === range ? 'any' : range })}>
              {DAYS_RANGE_LABEL[range]}
            </Chip>
          ))}
        </div>
      </Card>

      <section aria-labelledby="shared-browse">
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle} id="shared-browse">
            둘러보기
          </h2>
          <span className={styles.sectionCount}>{list.length}개</span>
        </div>
        {list.length === 0 ? (
          <Card>
            <EmptyState
              icon={Search}
              title={filtered ? '조건에 맞는 일정이 없어요' : catalog.blockedAuthors.length > 0 ? `차단한 작성자의 일정은 숨겼어요 (${catalog.blockedAuthors.length}명)` : '아직 공개된 여행이 없어요'}
              body={filtered ? '조건을 바꾸거나 지워 보세요.' : catalog.blockedAuthors.length > 0 ? '아래에서 차단을 풀면 다시 보여요.' : '지난 여행을 처음으로 내놓아 보세요.'}
              actions={
                filtered ? (
                  <Button onClick={() => setFilter(EMPTY_FILTER)}>조건 지우기</Button>
                ) : (
                  <Button variant="primary" icon={Share2} onClick={onPublishOpen}>
                    내 일정 공유하기
                  </Button>
                )
              }
            />
          </Card>
        ) : (
          <div className={styles.grid}>
            {list.map((shared) => (
              <SharedCard key={shared.token} shared={shared} saved={catalog.savedTokens.has(shared.token)} onToggleSaved={actions.toggleSaved} />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="shared-saved">
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle} id="shared-saved">
            저장한 일정
          </h2>
          <span className={styles.sectionCount}>{catalog.saved.length}개</span>
        </div>
        {catalog.saved.length === 0 ? (
          <Card>
            <EmptyState icon={Bookmark} title="저장한 일정이 아직 없어요" body="마음에 드는 일정의 저장 버튼을 눌러 두면 여기에 모여요." />
          </Card>
        ) : (
          <div className={styles.grid}>
            {catalog.saved.map((shared) => (
              <SharedCard key={shared.token} shared={shared} saved onToggleSaved={actions.toggleSaved} />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="shared-mine">
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle} id="shared-mine">
            내가 공유한 일정
          </h2>
          <span className={styles.sectionCount}>{catalog.mine.length}개</span>
        </div>
        {catalog.mine.length === 0 ? (
          <Card>
            <EmptyState
              icon={Share2}
              title="아직 공유한 일정이 없어요"
              body="다녀온 여행을 공유하면 다른 여행자가 내 여행으로 복사해 갈 수 있어요. 사진과 예산은 공개되지 않아요."
              actions={
                <Button variant="primary" onClick={onPublishOpen}>
                  내 일정 공유하기
                </Button>
              }
            />
          </Card>
        ) : (
          <Card>
            <ul className={styles.mine}>
              {catalog.mine.map((shared) => (
                <MineRow key={shared.token} shared={shared} />
              ))}
            </ul>
          </Card>
        )}
      </section>

      {catalog.blockedAuthors.length > 0 ? (
        <Note>
          {list.length === 0 && !filtered ? '차단 관리' : `차단한 작성자의 일정은 숨겼어요 (${catalog.blockedAuthors.length}명)`}{' '}
          {catalog.blockedAuthors.map((author) => (
            <Button key={author.id} size="sm" variant="quiet" onClick={() => actions.unblockAuthor(author.id)}>
              {author.name} 차단 해제
            </Button>
          ))}
        </Note>
      ) : null}

      <PublishDialog open={publishOpen} initialTripId={shareTripId} onClose={onPublishClose} />
    </div>
  );
}
