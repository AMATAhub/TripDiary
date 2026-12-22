import { useMemo, useState } from 'react';
import { BarChart3, Coins, HandCoins, Plus, Receipt } from 'lucide-react';
import { fieldPath } from '@/data/hooks';
import { formatMonthDay, weekdayKo } from '@/domain/date';
import { TIME_SLOTS, expenseDays, expensePeople, formatMoney, formatWon, missingRates, shareOf, toKrw, travelers } from '@/domain/expenses';
import type { Expense, Trip } from '@/domain/types';
import { PresenceScope, usePresenceRow } from '@/features/collab-presence';
import { Button, Chip, EmptyState, Note, cx } from '@/ui';
import { CategoryIcon } from './categoryIcon';
import { ExpenseDialog } from './ExpenseDialog';
import { RatesDialog } from './RatesDialog';
import { RatioDialog } from './RatioDialog';
import { SettleDialog } from './SettleDialog';
import styles from './expenses.module.css';

type Open = { kind: 'edit'; expense: Expense | null } | { kind: 'ratio' } | { kind: 'settle' } | { kind: 'rates' } | null;

/** 경비 한 줄 (누르면 고치기). 같이 쓰는 여행이면 다른 멤버가 고치는 중일 때 줄에 표시해요. */
function ExpenseItem({ trip, item, people, shared, onEdit }: { trip: Trip; item: Expense; people: string[]; /** 나눌 사람이 있는 여행 */ shared: boolean; onEdit: () => void }) {
  const krw = toKrw(item.amount, item.currency, trip.expenseRates);
  const share = shareOf(item, people);
  const presence = usePresenceRow<HTMLButtonElement>(fieldPath('expenses', item.id));
  return (
    <li>
      <button ref={presence.ref} type="button" className={cx(styles.item, presence.className)} style={presence.style} {...presence.props} onClick={onEdit} aria-label={`${item.title || item.category} ${formatMoney(item.amount, item.currency)} 고치기`}>
        <span className={styles.itemTime}>{item.time ?? '—'}</span>
        <CategoryIcon category={item.category} />
        <span className={styles.itemText}>
          <span className={styles.itemTitle}>{item.title || item.category}</span>
          <span className={styles.itemMeta}>
            {item.category}
            {shared ? ` · ${item.payer} 냄 · ${share.length === people.length && people.every((name) => share.includes(name)) ? '모두' : share.join('·')} 나눔` : ''}
          </span>
        </span>
        <span className={styles.itemAmount}>
          {formatMoney(item.amount, item.currency)}
          {item.currency !== 'KRW' ? <span className={styles.itemKrw}>{krw !== null ? `≈ ${formatWon(krw)}` : '환율 필요'}</span> : null}
        </span>
        {presence.overlay}
      </button>
      {presence.description}
    </li>
  );
}

/**
 * 경비 탭: 날짜별 타임라인(하루 합계 · 오전/오후/저녁 소계) + 빠른 입력.
 * 비율은 "비율 보기"(가로 막대), 동행과 나누기는 "정산"에서 봐요.
 */
export function ExpensesTab(props: { trip: Trip }) {
  return (
    <PresenceScope tripId={props.trip.id}>
      <ExpensesTabBody {...props} />
    </PresenceScope>
  );
}

/** 같이 쓰는 여행이면 경비 줄·대화상자 칸에 다른 멤버의 편집 중 표시가 붙어요 (위 PresenceScope 안) */
function ExpensesTabBody({ trip }: { trip: Trip }) {
  const [open, setOpen] = useState<Open>(null);
  const days = useMemo(() => expenseDays(trip), [trip]);
  const people = travelers(trip);
  // 동행을 모두 뺐어도 경비에 이름이 남아 있으면 정산할 수 있어요
  const shared = expensePeople(trip).length > 1;
  const missing = missingRates(trip);
  const expenses = trip.expenses ?? [];
  const totalKrw = days.reduce((sum, day) => sum + day.krw, 0);
  const budget = trip.budget;

  return (
    <section className={styles.tab} aria-label="경비">
      <div className={styles.summary}>
        <div>
          <p className={styles.summaryLabel}>쓴 돈 (원화 환산)</p>
          <p className={`display ${styles.summaryTotal}`}>{formatWon(totalKrw)}</p>
          {budget ? (
            <div className={styles.budget}>
              <div className={styles.budgetBar} aria-hidden="true">
                <span className={cx(totalKrw > budget && styles.over)} style={{ width: `${Math.min(100, (totalKrw / budget) * 100)}%` }} />
              </div>
              <p className={styles.summarySub}>
                예산 {formatWon(budget)} 중 {Math.round((totalKrw / budget) * 100)}% {totalKrw > budget ? `· ${formatWon(totalKrw - budget)} 넘었어요` : `· ${formatWon(budget - totalKrw)} 남았어요`}
              </p>
            </div>
          ) : (
            <p className={styles.summarySub}>
              {expenses.length}건 · {people.length}명 여행{people.length > 1 ? ` · 1인 평균 ${formatWon(totalKrw / people.length)}` : ''}
            </p>
          )}
        </div>
        <div className={styles.summaryActions}>
          <Button variant="primary" icon={Plus} onClick={() => setOpen({ kind: 'edit', expense: null })}>
            경비 추가
          </Button>
          <Button size="sm" icon={BarChart3} onClick={() => setOpen({ kind: 'ratio' })} disabled={expenses.length === 0}>
            비율 보기
          </Button>
          {shared ? (
            <Button size="sm" icon={HandCoins} onClick={() => setOpen({ kind: 'settle' })} disabled={expenses.length === 0}>
              정산
            </Button>
          ) : null}
          <Button size="sm" variant="quiet" icon={Coins} onClick={() => setOpen({ kind: 'rates' })}>
            환율
          </Button>
        </div>
      </div>

      {missing.length > 0 ? (
        <Note tone="warn">
          {missing.join(', ')} 환율을 적으면 원화 합계와 비율에 들어가요.{' '}
          <button type="button" className={styles.inlineLink} onClick={() => setOpen({ kind: 'rates' })}>
            환율 적기
          </button>
        </Note>
      ) : null}

      {days.length === 0 ? (
        <EmptyState icon={Receipt} title="아직 적은 경비가 없어요" body="교통·숙박·식사처럼 분류를 고르고 금액만 적으면 돼요. 동행과 나눈 돈은 정산에서 한 번에 계산해요." actions={<Button variant="primary" icon={Plus} onClick={() => setOpen({ kind: 'edit', expense: null })}>첫 경비 적기</Button>} />
      ) : (
        <ol className={styles.days}>
          {days.map((day) => (
            <li key={day.date} className={styles.day}>
              <div className={styles.dayHead}>
                <h3 className={styles.dayTitle}>
                  {formatMonthDay(day.date)} ({weekdayKo(day.date)})
                </h3>
                <span className={styles.dayTotal}>{formatWon(day.krw)}</span>
              </div>
              <div className={styles.slots} aria-label="시간대별 소계">
                {TIME_SLOTS.filter((slot) => day.slots[slot.id]).map((slot) => (
                  <Chip key={slot.id}>
                    {slot.label} {formatWon(day.slots[slot.id] ?? 0)}
                  </Chip>
                ))}
              </div>
              <ul className={styles.items}>
                {day.items.map((item) => (
                  <ExpenseItem key={item.id} trip={trip} item={item} people={people} shared={shared} onEdit={() => setOpen({ kind: 'edit', expense: item })} />
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}

      {open?.kind === 'edit' ? <ExpenseDialog trip={trip} expense={open.expense} onClose={() => setOpen(null)} /> : null}
      <RatioDialog open={open?.kind === 'ratio'} trip={trip} onClose={() => setOpen(null)} />
      <SettleDialog open={open?.kind === 'settle'} trip={trip} onClose={() => setOpen(null)} />
      {open?.kind === 'rates' ? <RatesDialog trip={trip} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}
