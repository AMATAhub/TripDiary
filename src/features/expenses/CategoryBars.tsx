import { useMemo } from 'react';
import { categoryTotals, formatWon } from '@/domain/expenses';
import type { Trip } from '@/domain/types';
import { CategoryIcon } from './categoryIcon';
import styles from './expenses.module.css';

/**
 * 분류별 비율 (가로 막대). 금액 큰 순이고, 막대 길이는 가장 큰 분류를 꽉 채운 기준이에요(작은 분류도 보이게).
 * 줄마다 비율(%)과 원화 금액·건수를 같이 적어요. 환율이 없는 경비는 빼고 그 수를 알려요.
 * "비율 보기" 대화상자와 다이어리(여행 중·다녀온 후) 경비 카드가 같이 써요.
 */
export function CategoryBars({ trip, limit, compact }: { trip: Trip; limit?: number; compact?: boolean }) {
  const { rows, totalKrw, skipped } = useMemo(() => categoryTotals(trip), [trip]);
  const top = rows[0]?.krw ?? 0;
  const shown = limit ? rows.slice(0, limit) : rows;
  const rest = rows.slice(shown.length);
  return (
    <div className={compact ? `${styles.ratio} ${styles.ratioCompact}` : styles.ratio}>
      <p className={styles.ratioTotal}>
        합계 <strong>{formatWon(totalKrw)}</strong>
        {rows[0] ? (
          <span className={styles.muted}>
            {' '}
            · 가장 많이 쓴 곳은 {rows[0].category} ({Math.round(rows[0].ratio * 100)}%)
          </span>
        ) : null}
      </p>
      <ol className={styles.bars} aria-label="분류별 지출 비율">
        {shown.map((row) => (
          <li key={row.category} className={styles.barRow}>
            <span className={styles.barLabel}>
              <CategoryIcon category={row.category} size={14} />
              {row.category}
            </span>
            <span className={styles.barTrack} aria-hidden="true">
              <span className={styles.barFill} data-cat={row.category} style={{ width: `${top > 0 ? Math.max(2, (row.krw / top) * 100) : 0}%` }} />
            </span>
            <span className={styles.barValue}>
              <strong>{Math.round(row.ratio * 1000) / 10}%</strong>
              <span className={styles.muted}>
                {formatWon(row.krw)} · {row.count}건
              </span>
            </span>
          </li>
        ))}
      </ol>
      {rest.length > 0 ? <p className={styles.muted}>그 밖에 {rest.map((row) => row.category).join(', ')} {formatWon(rest.reduce((sum, row) => sum + row.krw, 0))}</p> : null}
      {skipped > 0 ? <p className={styles.muted}>환율을 적지 않은 경비 {skipped}건은 빠졌어요.</p> : null}
    </div>
  );
}
