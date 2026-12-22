import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { BarChart3, Coins, HandCoins, Plus, Receipt, Wallet } from 'lucide-react';
import { fieldPath } from '@/data/hooks';
import { formatMonthDay } from '@/domain/date';
import { expenseDays, expensePace, expensePeople, formatMoney, formatWon, missingRates, toKrw } from '@/domain/expenses';
import type { Expense, ExpenseCategory, Trip } from '@/domain/types';
import { CategoryBars } from '@/features/expenses/CategoryBars';
import { PresenceScope, usePresenceRow } from '@/features/collab-presence';
import { CategoryIcon } from '@/features/expenses/categoryIcon';
import { ExpenseDialog } from '@/features/expenses/ExpenseDialog';
import { RatesDialog } from '@/features/expenses/RatesDialog';
import { RatioDialog } from '@/features/expenses/RatioDialog';
import { SettleDialog } from '@/features/expenses/SettleDialog';
import { Button, Card, CardHead, LinkButton, Note, cx } from '@/ui';
import styles from './diary.module.css';

type Mode = 'plan' | 'live' | 'recap';
type Open = { kind: 'edit'; expense: Expense | null; category?: ExpenseCategory } | { kind: 'ratio' } | { kind: 'settle' } | { kind: 'rates' } | null;

/** 자주 쓰는 분류: 누르면 그 분류로 바로 경비 입력이 열려요 (떠나기 전에는 예약·준비 비용 위주) */
const QUICK: Record<'plan' | 'live', ExpenseCategory[]> = {
  plan: ['여행 준비', '숙박', '교통', '액티비티'],
  live: ['식사', '카페·간식', '교통', '관광', '쇼핑'],
};

/** 경비 한 줄 (누르면 고치기). 화면 글자가 이름에 그대로 들어가도록 "고치기"는 숨겨 붙여요. 같이 쓰는 여행이면 편집 중 표시를 붙여요. */
function ExpenseRow({ item, trip, lead, onEdit }: { item: Expense; trip: Trip; lead: string; onEdit: () => void }) {
  const krw = toKrw(item.amount, item.currency, trip.expenseRates);
  const presence = usePresenceRow<HTMLButtonElement>(fieldPath('expenses', item.id));
  return (
    <li>
      <button ref={presence.ref} type="button" className={cx(styles.moneyItem, presence.className)} style={presence.style} {...presence.props} onClick={onEdit}>
        <span className={styles.moneyItemTime}>{lead}</span>
        <CategoryIcon category={item.category} />
        <span className={styles.moneyItemTitle}>{item.title || item.category}</span>
        <span className={styles.moneyItemAmount}>
          {formatMoney(item.amount, item.currency)}
          {item.currency !== 'KRW' && krw !== null ? <span>≈ {formatWon(krw)}</span> : null}
        </span>
        <span className="sr-only"> 고치기</span>
        {presence.overlay}
      </button>
      {presence.description}
    </li>
  );
}

/**
 * 다이어리 오른쪽 칸의 경비 카드 ("이 날 한눈에" 자리).
 * - plan(떠나기 전): 항공권·숙소처럼 미리 낸 돈과 예산, 준비 분류로 바로 적기 + 최근 경비.
 * - live(여행 중): 오늘 쓴 돈·지금까지·하루 평균, 예산이 있으면 "남은 N일 하루 X원" + 분류로 바로 적기 + 오늘 경비 목록.
 * - recap(다녀온 후): 경비 결산 — 합계·하루 평균·1인 평균과 분류별 비율 막대(경비 사용표)를 카드 안에 바로 보여요.
 * 날짜별 전체 목록은 여행 계획의 경비 탭으로 이어져요.
 */
export function TripExpensesCard(props: { trip: Trip; today: string; mode: Mode }) {
  return (
    <PresenceScope tripId={props.trip.id}>
      <TripExpensesCardBody {...props} />
    </PresenceScope>
  );
}

/** 같이 쓰는 여행이면 경비 줄·대화상자 칸에 다른 멤버의 편집 중 표시가 붙어요 (위 PresenceScope 안) */
function TripExpensesCardBody({ trip, today, mode }: { trip: Trip; today: string; mode: Mode }) {
  const [open, setOpen] = useState<Open>(null);
  const pace = useMemo(() => expensePace(trip, today), [trip, today]);
  const todayItems = useMemo(() => expenseDays(trip).find((day) => day.date === today)?.items ?? [], [trip, today]);
  const recentItems = useMemo(() => [...(trip.expenses ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 4), [trip.expenses]);
  // 정산과 같은 사람 수: 동행에서 뺐어도 경비에 몫이 있으면 세어요
  const people = expensePeople(trip);
  const missing = missingRates(trip);
  const count = trip.expenses?.length ?? 0;
  const budget = trip.budget;
  const used = budget ? Math.round((pace.totalKrw / budget) * 100) : 0;
  const over = budget !== undefined && pace.totalKrw > budget;
  const edit = (expense: Expense | null, category?: ExpenseCategory) => setOpen({ kind: 'edit', expense, category });

  const stats: [string, string][] =
    mode === 'plan'
      ? [
          ['지금까지 쓴 돈', formatWon(pace.totalKrw)],
          [budget ? (over ? '예산 넘음' : '예산 남음') : '예산', budget ? formatWon(Math.abs(budget - pace.totalKrw)) : '미정'],
          ['경비', `${count}건`],
        ]
      : mode === 'live'
        ? [
            ['오늘 쓴 돈', formatWon(pace.todayKrw)],
            ['지금까지', formatWon(pace.totalKrw)],
            budget && pace.perDayLeftKrw !== undefined ? [`남은 ${pace.daysLeft}일 하루`, formatWon(pace.perDayLeftKrw)] : ['하루 평균', formatWon(pace.dailyAvgKrw)],
          ]
        : [
            ['모두 쓴 돈', formatWon(pace.totalKrw)],
            ['현지 하루 평균', formatWon(pace.dailyAvgKrw)],
            people.length > 1 ? [`1인 평균 (${people.length}명)`, formatWon(pace.totalKrw / people.length)] : ['경비', `${count}건`],
          ];

  return (
    <Card variant="strong" className={styles.money} labelledBy="diary-money">
      <CardHead
        id="diary-money"
        icon={Wallet}
        title={mode === 'recap' ? '경비 결산' : '여행 경비'}
        level={2}
        right={
          <Button size="sm" variant={mode === 'recap' ? 'ghost' : 'primary'} icon={Plus} onClick={() => edit(null)}>
            경비 추가
          </Button>
        }
      />

      <dl className={styles.moneyStats}>
        {stats.map(([label, value], index) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={index === 0 ? styles.moneyStatMain : undefined}>{value}</dd>
          </div>
        ))}
      </dl>

      {budget ? (
        <div className={styles.moneyBudget}>
          <div className={styles.moneyBar} aria-hidden="true">
            <span className={cx(over && styles.moneyOver)} style={{ width: `${Math.min(100, used)}%` }} />
          </div>
          <p>
            예산 {formatWon(budget)} 중 {used}% 썼어요 · {over ? `${formatWon(pace.totalKrw - budget)} 넘었어요` : `${formatWon(budget - pace.totalKrw)} 남았어요`}
          </p>
        </div>
      ) : mode !== 'recap' ? (
        <p className={styles.moneyHint}>
          예산을 정하면 {mode === 'live' ? '남은 날' : '여행 중'} 하루에 쓸 수 있는 돈을 알려 드려요.{' '}
          <Link to={`/trips/${trip.id}/edit`} className={styles.moneyLink}>
            예산 정하기
          </Link>
        </p>
      ) : null}
      {missing.length > 0 ? (
        <Note tone="warn">
          {missing.join(', ')} 환율을 적으면 원화 합계에 들어가요.{' '}
          <button type="button" className={styles.moneyLink} onClick={() => setOpen({ kind: 'rates' })}>
            환율 적기
          </button>
        </Note>
      ) : null}

      {mode !== 'recap' ? (
        <>
          <div className={styles.moneyQuick} role="group" aria-label="분류로 바로 적기">
            {QUICK[mode].map((category) => (
              <button key={category} type="button" className={styles.moneyQuickButton} onClick={() => edit(null, category)}>
                <CategoryIcon category={category} size={16} />
                {category}
              </button>
            ))}
          </div>
          <div className={styles.moneyToday}>
            <h3>{mode === 'live' ? `오늘 경비${todayItems.length > 0 ? ` ${todayItems.length}건` : ''}` : '최근 적은 경비'}</h3>
            {(mode === 'live' ? todayItems : recentItems).length === 0 ? (
              <p className={styles.moneyHint}>{mode === 'live' ? '아직 오늘 적은 경비가 없어요. 위의 분류를 누르면 금액만 적으면 돼요.' : '항공권·숙소처럼 미리 낸 돈을 적어 두면 여행 경비에 함께 들어가요.'}</p>
            ) : (
              <ul className={styles.moneyList}>
                {mode === 'live'
                  ? todayItems.map((item) => <ExpenseRow key={item.id} item={item} trip={trip} lead={item.time ?? '—'} onEdit={() => edit(item)} />)
                  : recentItems.map((item) => <ExpenseRow key={item.id} item={item} trip={trip} lead={formatMonthDay(item.date).replace(/월 /, '.').replace('일', '')} onEdit={() => edit(item)} />)}
              </ul>
            )}
          </div>
        </>
      ) : count === 0 ? (
        <p className={styles.moneyHint}>
          <Receipt size={14} strokeWidth={1.8} aria-hidden="true" /> 적어 둔 경비가 없어요. 영수증을 보며 지금 적어도 결산과 비율이 바로 나와요.
        </p>
      ) : (
        <div className={styles.moneyChart}>
          <h3>어디에 많이 썼을까요?</h3>
          <CategoryBars trip={trip} limit={6} compact />
        </div>
      )}

      <div className={styles.moneyActions}>
        {mode !== 'recap' ? (
          <Button size="sm" icon={BarChart3} onClick={() => setOpen({ kind: 'ratio' })} disabled={count === 0}>
            비율 보기
          </Button>
        ) : null}
        {expensePeople(trip).length > 1 ? (
          <Button size="sm" variant={mode === 'recap' ? 'primary' : 'ghost'} icon={HandCoins} onClick={() => setOpen({ kind: 'settle' })} disabled={count === 0}>
            정산
          </Button>
        ) : null}
        <Button size="sm" variant="quiet" icon={Coins} onClick={() => setOpen({ kind: 'rates' })}>
          환율
        </Button>
        <LinkButton to={`/plan?trip=${trip.id}&tab=expenses`} size="sm" variant="quiet">
          날짜별 전체 경비 ›
        </LinkButton>
      </div>

      {open?.kind === 'edit' ? <ExpenseDialog trip={trip} expense={open.expense} initialCategory={open.category} onClose={() => setOpen(null)} /> : null}
      <RatioDialog open={open?.kind === 'ratio'} trip={trip} onClose={() => setOpen(null)} />
      <SettleDialog open={open?.kind === 'settle'} trip={trip} onClose={() => setOpen(null)} />
      {open?.kind === 'rates' ? <RatesDialog trip={trip} onClose={() => setOpen(null)} /> : null}
    </Card>
  );
}
