import { useState } from 'react';
import { useStore } from '@/data/hooks';
import { localCurrency, parseAmount } from '@/domain/expenses';
import type { Trip } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { Button, Dialog, TextField } from '@/ui';
import styles from './expenses.module.css';

/** 환율 적기: 이 여행에서 쓴 통화(+현지 통화)마다 "1단위 = 몇 원". 추측 환율은 쓰지 않아요. */
export function RatesDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const store = useStore();
  const used = [...new Set([localCurrency(trip), ...(trip.expenses ?? []).map((expense) => expense.currency)])].filter((code) => code !== 'KRW').sort();
  const [saved] = useState<Record<string, string>>(() => Object.fromEntries(used.map((code) => [code, trip.expenseRates?.[code] ? String(trip.expenseRates[code]) : ''])));
  const [values, setValues] = useState(saved);
  const [wrong, setWrong] = useState<string>();

  const save = () => {
    const rates: Record<string, number> = { ...(trip.expenseRates ?? {}) };
    for (const code of used) {
      const text = (values[code] ?? '').trim();
      const value = parseAmount(text);
      if (text && value === null) {
        setWrong(code);
        return;
      }
      if (value !== null && value > 0) rates[code] = value;
      else delete rates[code];
    }
    store.updateTrip(trip.id, (current) => ({ ...current, expenseRates: Object.keys(rates).length > 0 ? rates : undefined, updatedAt: getNow().toISOString() }));
    onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      unsaved={used.some((code) => (values[code] ?? '') !== (saved[code] ?? ''))}
      title="환율"
      actions={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button variant="primary" onClick={save} disabled={used.length === 0}>
            저장
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        {used.length === 0 ? (
          <p className={styles.muted}>원화로만 적었어요. 다른 통화로 경비를 적으면 여기서 환율을 넣을 수 있어요.</p>
        ) : (
          <>
            <p className={styles.muted}>환전한 날의 환율이나 카드 명세서 환율을 적어 주세요. 원화 합계·비율·정산에 써요.</p>
            {used.map((code) => (
              <TextField key={code} label={`1 ${code} = ? 원`} value={values[code] ?? ''} error={wrong === code ? '환율을 숫자로 적어 주세요.' : undefined} onChange={(value) => { setWrong(undefined); setValues((current) => ({ ...current, [code]: value.replace(/[^\d.,]/g, '') })); }} inputMode="decimal" placeholder={code === 'JPY' ? '예: 9.2' : code === 'USD' ? '예: 1390' : '예: 24.1'} />
            ))}
          </>
        )}
      </div>
    </Dialog>
  );
}
