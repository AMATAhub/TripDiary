import { useEffect, useRef } from 'react';
import type { Place } from '@/domain/types';
import { Button } from '@/ui';
import { useBackClose } from '@/ui/backClose';
import { localTextOf } from './localText';
import styles from './plan.module.css';

/**
 * "현지인에게 보여 주기": 화면 전체에 큰 글씨·높은 대비로 번역문(이름·주소·메모)만 보여 줘요.
 * 번역문 영역에 lang 속성을 붙여서 글자 모양과 화면 낭독이 그 언어로 처리돼요.
 */
export function ShowLocalDialog({ place, onClose }: { place: Place; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const local = place.local;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    dialog.querySelector('button')?.focus({ preventScroll: true });
    return () => {
      if (dialog.open) dialog.close();
      if (opener && opener.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
  }, []);

  useBackClose(!!local, onClose);

  if (!local) return null;
  const name = localTextOf(local, 'name');
  const address = localTextOf(local, 'address');
  const note = localTextOf(local, 'note');
  return (
    <dialog
      ref={ref}
      className={styles.showDialog}
      aria-label={`${place.name} 현지인에게 보여 주기`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className={styles.showBar}>
        <p className={styles.showTitle}>현지인에게 보여 주기 · {place.name}</p>
        <Button variant="primary" onClick={onClose}>
          닫기
        </Button>
      </div>
      <div className={styles.showBody} lang={local.lang}>
        {name ? <p className={styles.showName}>{name}</p> : null}
        {address ? <p className={styles.showAddress}>{address}</p> : null}
        {note ? <p className={styles.showNote}>{note}</p> : null}
      </div>
    </dialog>
  );
}
