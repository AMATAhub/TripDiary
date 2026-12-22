import { useState } from 'react';
import { Button, Dialog, TextField } from '@/ui';
import { cleanCompanion } from './model';
import styles from './editor.module.css';

/** 경비에 이름이 있는 동행을 눌렀을 때: 이름을 바꾸거나(경비도 함께) 빼요(이미 적은 경비의 몫은 그대로) */
export function CompanionDialog({ name, count, taken, onRename, onRemove, onClose }: { name: string; /** 이 사람이 들어 있는 경비 수 */ count: number; /** 다른 사람이 쓰는 이름 */ taken: readonly string[]; onRename: (to: string) => void; onRemove: () => void; onClose: () => void }) {
  const [text, setText] = useState(name);
  const [error, setError] = useState<string>();
  const rename = () => {
    const to = cleanCompanion(text);
    if (to === name) return onClose();
    if (!to) return setError('이름을 적어 주세요.');
    if (taken.includes(to)) return setError('이미 있는 이름이에요. 다른 이름을 적어 주세요.');
    onRename(to);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      unsaved={cleanCompanion(text) !== name}
      title={`${name} · 경비 ${count}건에 있어요`}
      actions={
        <>
          <Button variant="danger" onClick={onRemove}>
            동행에서 빼기
          </Button>
          <Button variant="primary" onClick={rename}>
            이름 바꾸기
          </Button>
        </>
      }
    >
      <div className={styles.group}>
        <TextField
          label="이름"
          value={text}
          onChange={(value) => {
            setText(value);
            setError(undefined);
          }}
          onEnter={rename}
          maxLength={20}
          autoComplete="off"
          error={error}
          hint="이름을 바꾸면 경비와 정산의 이름도 함께 바뀌어요."
        />
        <p>동행에서 빼도 지금까지 적은 경비는 {name} 몫을 그대로 두고 정산해요. 앞으로 적는 경비에서만 빠져요.</p>
      </div>
    </Dialog>
  );
}
