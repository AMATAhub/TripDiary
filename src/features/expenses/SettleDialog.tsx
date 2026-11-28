import { useMemo } from 'react';
import { ArrowRight, Copy } from 'lucide-react';
import { formatMoney, settlements } from '@/domain/expenses';
import type { Trip } from '@/domain/types';
import { copyText } from '@/features/shared/clipboard';
import { Button, Dialog, useToast } from '@/ui';
import styles from './expenses.module.css';

/** 정산: 사람마다 낸 돈·부담할 돈과, 최소 송금 목록. 단톡방에 붙여 넣을 글로 복사할 수 있어요. */
export function SettleDialog({ open, trip, onClose }: { open: boolean; trip: Trip; onClose: () => void }) {
  const toast = useToast();
  const result = useMemo(() => settlements(trip), [trip]);

  const text = [
    `[${trip.name}] 정산`,
    ...result.flatMap((group) => [
      result.length > 1 ? `· ${group.currency === 'KRW' ? '원화 환산' : group.currency}` : '',
      ...(group.transfers.length === 0 ? ['  정산할 돈이 없어요'] : group.transfers.map((t) => `  ${t.from} → ${t.to} ${formatMoney(t.amount, group.currency)}`)),
    ]),
  ]
    .filter(Boolean)
    .join('\n');

  const copy = async () => {
    if (await copyText(text)) toast.show({ message: '정산 내용을 복사했어요. 단톡방에 붙여 넣어 보세요.' });
    else toast.error('복사하지 못했어요.');
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="정산"
      wide
      actions={
        <>
          <Button icon={Copy} onClick={() => void copy()}>
            정산 글 복사
          </Button>
          <Button onClick={onClose}>닫기</Button>
        </>
      }
    >
      <div className={styles.settle}>
        {result.map((group) => (
          <section key={group.currency} className={styles.settleGroup} aria-label={`${group.currency} 정산`}>
            {result.length > 1 ? <h3 className={styles.groupTitle}>{group.currency === 'KRW' ? '원화 환산' : `${group.currency} (환율 없음)`}</h3> : null}
            {group.transfers.length === 0 ? (
              <p className={styles.muted}>주고받을 돈이 없어요.</p>
            ) : (
              <ul className={styles.transfers}>
                {group.transfers.map((transfer) => (
                  <li key={`${transfer.from}-${transfer.to}`} className={styles.transfer}>
                    <strong>{transfer.from}</strong>
                    <ArrowRight size={16} aria-label="에게" />
                    <strong>{transfer.to}</strong>
                    <span className={styles.transferAmount}>{formatMoney(transfer.amount, group.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
            <table className={styles.balanceTable}>
              <thead>
                <tr>
                  <th scope="col">이름</th>
                  <th scope="col">낸 돈</th>
                  <th scope="col">부담할 돈</th>
                  <th scope="col">차이</th>
                </tr>
              </thead>
              <tbody>
                {group.balances.map((row) => (
                  <tr key={row.name}>
                    <th scope="row">{row.name}</th>
                    <td>{formatMoney(Math.round(row.paid), group.currency)}</td>
                    <td>{formatMoney(Math.round(row.owed), group.currency)}</td>
                    <td className={row.net >= 0 ? styles.plus : styles.minus}>
                      {row.net >= 0 ? '+' : '−'}
                      {formatMoney(Math.abs(Math.round(row.net)), group.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
        <p className={styles.muted}>한 건은 고른 사람끼리 똑같이 나눠요. 송금 횟수가 가장 적게 나오도록 짝지었어요.</p>
      </div>
    </Dialog>
  );
}
