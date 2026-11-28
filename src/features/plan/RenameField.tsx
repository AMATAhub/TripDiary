import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { IconButton, TextField } from '@/ui';
import styles from './plan.module.css';

/**
 * 일정 이름 바꾸기 칸: 그 자리에서 바로 고쳐요. Enter = 저장, Esc = 취소(한글 조합 중 Enter는 TextField가 걸러요).
 * 빈 이름은 저장하지 않아요.
 */
export function RenameField({ value, label, onSave, onCancel }: { value: string; label: string; onSave: (name: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(value);
  const save = () => {
    const name = draft.trim();
    if (!name) return;
    if (name !== value) onSave(name);
    else onCancel();
  };
  return (
    <span className={styles.renameField}>
      <TextField
        label={label}
        hideLabel
        value={draft}
        onChange={setDraft}
        onEnter={save}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
        maxLength={80}
        autoFocus
        className={styles.renameInput}
      />
      <IconButton icon={Check} size="sm" label="이름 저장" onClick={save} disabled={!draft.trim()} />
      <IconButton icon={X} size="sm" variant="bare" label="이름 바꾸기 취소" onClick={onCancel} />
    </span>
  );
}
