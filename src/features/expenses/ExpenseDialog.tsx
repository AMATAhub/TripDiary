import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { fieldPath, useNow, useStore } from '@/data/hooks';
import { eachDate, formatMonthDay, zonedNow } from '@/domain/date';
import { CURRENCIES, ME, defaultCurrency, formatMoney, parseAmount, travelers } from '@/domain/expenses';
import { EXPENSE_CATEGORIES, expenseSchema, newId, type Expense, type ExpenseCategory, type Trip } from '@/domain/types';
import { PresenceCell, usePresenceHold } from '@/features/collab-presence';
import { useOfflineSavedMessage } from '@/features/offline/useOfflineUi';
import { getNow } from '@/platform/clock';
import { Button, Chip, Dialog, SelectField, TextField, useToast } from '@/ui';
import { CategoryIcon } from './categoryIcon';
import styles from './expenses.module.css';

/** 경비 넣기·고치기: 금액 → 분류 → (무엇·언제·누가·누구와). 여행 중이면 오늘·지금 시각으로 시작해요. */
export function ExpenseDialog({ trip, expense, onClose, initialCategory }: { trip: Trip; expense: Expense | null; onClose: () => void; initialCategory?: ExpenseCategory }) {
  const store = useStore();
  const toast = useToast();
  const now = useNow();
  const offlineSaved = useOfflineSavedMessage();
  const everyone = travelers(trip);
  // 동행에서 뺀 사람도 이 경비에 이름이 있으면 보여요
  const people = [...new Set([...everyone, ...(expense ? [expense.payer, ...expense.split] : [])])];
  const dates = eachDate(trip.startDate, trip.endDate);
  const local = zonedNow(now, trip.timezone);
  const during = local.date >= trip.startDate && local.date <= trip.endDate;
  const [amount, setAmount] = useState(expense ? String(expense.amount) : '');
  const [currency, setCurrency] = useState(expense?.currency ?? defaultCurrency(trip));
  const [category, setCategory] = useState<ExpenseCategory>(expense?.category ?? initialCategory ?? '식사');
  const [title, setTitle] = useState(expense?.title ?? '');
  const [date, setDate] = useState(expense?.date ?? (during ? local.date : trip.startDate));
  const [time, setTime] = useState(expense?.time ?? (during && !expense ? local.time.slice(0, 5) : ''));
  const [payer, setPayer] = useState(expense?.payer ?? ME);
  const [split, setSplit] = useState<string[]>(expense?.split.length ? expense.split : everyone);
  const [memo, setMemo] = useState(expense?.memo ?? '');
  const [error, setError] = useState<string | null>(null);
  // 쓰던 내용이 있으면 바깥을 눌러도 바로 닫지 않고 "저장되지 않아요" 확인을 띄워요
  const snapshot = JSON.stringify([amount, currency, category, title, date, time, payer, split, memo]);
  const [first] = useState(snapshot);
  const unsaved = snapshot !== first;
  // 같이 쓰는 여행: 이 경비를 고치는 동안 다른 멤버에게 "편집 중"으로 보여요. 새 경비는 아직 없는 항목이라 보내지 않아요.
  const presencePath = (field?: string) => (expense ? fieldPath('expenses', expense.id, field) : null);
  usePresenceHold(presencePath());

  // 쉼표를 소수점으로 읽었거나 점 뒤가 세 자리면(1.250) 저장하기 전에 보여 줘요
  const read = /,|\.\d{3}$/.test(amount) ? parseAmount(amount, currency) : null;
  const amountHint = read !== null && !Number.isInteger(read) ? `${formatMoney(read, currency)}로 저장해요` : undefined;

  const toggleSplit = (name: string) => setSplit((current) => (current.includes(name) ? current.filter((item) => item !== name) : [...current, name]));

  const save = () => {
    // 금액을 건드리지 않았으면 저장된 값 그대로
    const value = expense && amount === String(expense.amount) ? expense.amount : parseAmount(amount, currency);
    if (value === null || value <= 0) {
      setError('금액을 숫자로 적어 주세요.');
      return;
    }
    if (split.length === 0) {
      setError('나눌 사람을 한 명 이상 골라 주세요.');
      return;
    }
    const stamp = getNow().toISOString();
    const parsed = expenseSchema.safeParse({
      id: expense?.id ?? newId('ex'),
      title,
      amount: value,
      currency,
      category,
      date,
      time: time || undefined,
      payer,
      // 모두가 나누면 빈 목록으로 저장해요(나중에 동행이 늘면 함께 나눠요)
      split: split.length === everyone.length && everyone.every((name) => split.includes(name)) ? [] : split,
      memo: memo.trim() || undefined,
      createdAt: expense?.createdAt ?? stamp,
      updatedAt: stamp,
    });
    if (!parsed.success) {
      setError('입력한 값을 다시 확인해 주세요.');
      return;
    }
    store.updateTrip(trip.id, (current) => {
      const list = current.expenses ?? [];
      const next = expense ? list.map((item) => (item.id === expense.id ? parsed.data : item)) : [...list, parsed.data];
      return { ...current, expenses: next, updatedAt: stamp };
    });
    if (offlineSaved) toast.show({ message: offlineSaved, key: 'offline-saved' });
    onClose();
  };

  const remove = () => {
    if (!expense) return;
    const stamp = getNow().toISOString();
    store.updateTrip(trip.id, (current) => ({ ...current, expenses: (current.expenses ?? []).filter((item) => item.id !== expense.id), updatedAt: stamp }));
    toast.undo('경비를 지웠어요.', () => store.updateTrip(trip.id, (current) => ({ ...current, expenses: [...(current.expenses ?? []), expense], updatedAt: getNow().toISOString() })));
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={expense ? '경비 고치기' : '경비 추가'}
      unsaved={unsaved}
      actions={
        <>
          {expense ? (
            <Button variant="danger" icon={Trash2} onClick={remove}>
              지우기
            </Button>
          ) : null}
          <Button onClick={onClose}>취소</Button>
          <Button variant="primary" onClick={save}>
            저장
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <div className={styles.amountRow}>
          <PresenceCell path={presencePath('amount')}>
            <TextField label="금액" value={amount} onChange={(value) => setAmount(value.replace(/[^\d.,]/g, ''))} inputMode="decimal" placeholder="0" hint={amountHint} autoFocus onEnter={save} className={styles.amountField} />
          </PresenceCell>
          <SelectField label="통화" value={currency} onChange={setCurrency} options={[...new Set([currency, ...CURRENCIES])].map((code) => ({ value: code, label: code }))} className={styles.currencyField} />
        </div>

        <fieldset className={styles.fieldset}>
          <legend className={styles.legend}>분류</legend>
          <div className={styles.catGrid}>
            {EXPENSE_CATEGORIES.map((item) => (
              <button key={item} type="button" className={styles.catButton} aria-pressed={category === item} onClick={() => setCategory(item)}>
                <CategoryIcon category={item} size={18} />
                <span>{item}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <PresenceCell path={presencePath('title')}>
          <TextField label="무엇에 썼나요 (선택)" value={title} onChange={setTitle} maxLength={60} placeholder={`예: ${category === '교통' ? '공항 택시' : category === '식사' ? '점심 해산물' : category === '숙박' ? '리조트 2박' : '메모'}`} onEnter={save} />
        </PresenceCell>

        <div className={styles.twoCols}>
          <SelectField label="날짜" value={date} onChange={setDate} options={[...new Set([date, ...dates])].sort().map((value) => ({ value, label: `${formatMonthDay(value)}${dates.includes(value) ? '' : ' (여행 밖)'}` }))} />
          <TextField label="시각 (선택)" type="time" value={time} onChange={setTime} />
        </div>

        {people.length > 1 ? (
          <>
            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>누가 냈나요</legend>
              <div className={styles.chips}>
                {people.map((name) => (
                  <Chip key={name} selected={payer === name} pressed={payer === name} onClick={() => setPayer(name)}>
                    {name}
                  </Chip>
                ))}
              </div>
            </fieldset>
            <fieldset className={styles.fieldset}>
              <legend className={styles.legend}>누구와 나누나요 <span className={styles.muted}>(똑같이 나눠요)</span></legend>
              <div className={styles.chips}>
                {people.map((name) => (
                  <Chip key={name} selected={split.includes(name)} pressed={split.includes(name)} onClick={() => toggleSplit(name)}>
                    {name}
                  </Chip>
                ))}
              </div>
            </fieldset>
          </>
        ) : (
          <p className={styles.muted}>여행 설정에서 동행을 넣으면 누가 냈는지 적고 정산할 수 있어요.</p>
        )}

        <PresenceCell path={presencePath('memo')}>
          <TextField label="메모 (선택)" value={memo} onChange={setMemo} maxLength={300} />
        </PresenceCell>
        {error ? (
          <p className={styles.error} role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}
