import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Search } from 'lucide-react';
import { Icon, PageHeader, PillTabs, TextField } from '@/ui';
import { useSkin } from '@/parts';
import { CategoryMenu, DaysMenu } from './CategoryMenu';
import { DestinationsTab } from './DestinationsTab';
import { SharedTab } from './SharedTab';
import styles from './explore.module.css';

type Tab = 'destinations' | 'shared';

const TABS = [
  { value: 'destinations', label: '여행지' },
  { value: 'shared', label: '공유 일정' },
] as const;

/** 탐색: 여행지(시기별 추천)와 공유 일정. `?tab=shared`, `?share=<tripId>`로 바로 열 수 있어요. */
export default function ExplorePage() {
  const [params, setParams] = useSearchParams();
  const shareParam = params.get('share');
  const tab: Tab = params.get('tab') === 'shared' || shareParam !== null ? 'shared' : 'destinations';
  // ?share=로 들어오면 공유하기 대화상자를 바로 열어요. 닫으면 주소에서 지워요.
  const [manualOpen, setManualOpen] = useState(false);
  const publishOpen = manualOpen || shareParam !== null;
  // 여행지 거르기: 카테고리·추천일 수(각각 여러 개). 공유 일정 탭에서 고르면 여행지 탭으로 넘어가요.
  const [categories, setCategories] = useState<string[]>([]);
  const [days, setDays] = useState<number[]>([]);
  // 새 디자인(조각 explore.filters): 검색은 제목 줄에, 거르기 칩은 여행지 탭 왼쪽 칸에 있어요
  const filtersTripi = useSkin('explore.filters') === 'tripi';
  const [query, setQuery] = useState('');
  const toDestinations = (picked: boolean) => {
    if (tab !== 'destinations' && picked) changeTab('destinations');
  };
  const changeCategories = (next: string[]) => {
    setCategories(next);
    toDestinations(next.length > 0);
  };
  const changeDays = (next: number[]) => {
    setDays(next);
    toDestinations(next.length > 0);
  };

  const changeTab = (next: Tab) => {
    setParams(
      (prev) => {
        const copy = new URLSearchParams(prev);
        copy.delete('share');
        if (next === 'shared') copy.set('tab', 'shared');
        else copy.delete('tab');
        return copy;
      },
      { replace: true },
    );
  };
  const closePublish = () => {
    setManualOpen(false);
    if (shareParam !== null) {
      setParams(
        (prev) => {
          const copy = new URLSearchParams(prev);
          copy.delete('share');
          return copy;
        },
        { replace: true },
      );
    }
  };

  const clearFilters = () => {
    setCategories([]);
    setDays([]);
  };

  return (
    <>
      {filtersTripi ? (
        <header className={styles.headRow}>
          <h1 className={styles.headTitle}>탐색</h1>
          <PillTabs label="탐색 메뉴" items={TABS} value={tab} onChange={changeTab} className={styles.headTabs} />
          {tab === 'destinations' ? (
            <div className={styles.headSearch}>
              <Icon icon={Search} size={16} className={styles.headSearchIcon} />
              <TextField label="여행지 검색" hideLabel placeholder="도시, 나라, 분위기로 찾기" value={query} onChange={setQuery} type="search" />
            </div>
          ) : null}
        </header>
      ) : (
        <>
          <PageHeader title="탐색" />
          <div className={styles.tabs}>
            <PillTabs label="탐색 메뉴" items={TABS} value={tab} onChange={changeTab} />
            <CategoryMenu selected={categories} onChange={changeCategories} />
            <DaysMenu selected={days} onChange={changeDays} />
          </div>
        </>
      )}
      <div role="tabpanel" aria-label={tab === 'shared' ? '공유 일정' : '여행지'}>
        {tab === 'shared' ? (
          <SharedTab shareTripId={shareParam || null} publishOpen={publishOpen} onPublishOpen={() => setManualOpen(true)} onPublishClose={closePublish} />
        ) : filtersTripi ? (
          <DestinationsTab categories={categories} days={days} onClearFilters={clearFilters} side={{ query, onQuery: setQuery, onCategories: setCategories, onDays: setDays }} />
        ) : (
          <DestinationsTab categories={categories} days={days} onClearFilters={clearFilters} />
        )}
      </div>
    </>
  );
}
