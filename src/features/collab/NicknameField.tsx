/**
 * 멤버에게 보일 내 닉네임 (3-2 ①, 5-4, 6-2).
 * - NicknameSection: 시트 안, 닉네임이 비었을 때만. 저장 버튼이 따로 있어요.
 * - NicknameDialog: 받은 초대에서 참여하기 전에 묻는 작은 창.
 */
import { useState } from 'react';
import { NICKNAME_MAX, cleanNickname, useMyNickname, usePreferences } from '@/data/hooks';
import { Button, Dialog, Note, TextField } from '@/ui';
import { COLLAB_COPY } from './model';
import styles from './collab.module.css';

export const NICKNAME_REQUIRED = '닉네임을 적어 주세요. 멤버에게는 닉네임만 보여요.';
export const NICKNAME_SAVE_FAILED = '닉네임을 저장하지 못했어요. 잠시 뒤 다시 해 주세요.';

/** 프로필 이름(있으면)을 닉네임 칸 기본값으로 */
export function useProfileName(): string {
  const name = usePreferences().name.trim();
  return Array.from(name).slice(0, NICKNAME_MAX).join('');
}

export function NicknameSection({ onSaved }: { onSaved?: (message: string) => void }) {
  const nickname = useMyNickname();
  const profileName = useProfileName();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!nickname.needsNickname) return null;

  const save = async () => {
    if (busy) return;
    const clean = cleanNickname(value || profileName);
    if (!clean) {
      setError(NICKNAME_REQUIRED);
      return;
    }
    setBusy(true);
    setError('');
    const result = await nickname.save(clean);
    setBusy(false);
    if (!result.ok) setError(result.reason === 'invalid-nickname' ? result.error : NICKNAME_SAVE_FAILED);
    else onSaved?.(`닉네임을 '${result.data}'로 저장했어요.`);
  };

  return (
    <div className={styles.section}>
      <div className={styles.inline}>
        <TextField
          label="멤버에게 보일 내 닉네임"
          value={value}
          onChange={setValue}
          onEnter={() => void save()}
          maxLength={NICKNAME_MAX}
          placeholder={profileName || undefined}
          hint={COLLAB_COPY.nicknameHint}
          error={error || undefined}
          autoComplete="nickname"
          className={styles.grow}
        />
        <Button size="sm" onClick={() => void save()} disabled={busy} className={styles.inlineButton}>
          {busy ? '저장하는 중…' : '저장'}
        </Button>
      </div>
    </div>
  );
}

/** 닉네임을 묻는 작은 창. 저장하면 onSaved */
export function NicknameDialog({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const nickname = useMyNickname();
  const profileName = useProfileName();
  const [value, setValue] = useState(profileName);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (busy) return;
    const clean = cleanNickname(value);
    if (!clean) {
      setError(NICKNAME_REQUIRED);
      return;
    }
    setBusy(true);
    setError('');
    const result = await nickname.save(clean);
    setBusy(false);
    if (!result.ok) {
      setError(result.reason === 'invalid-nickname' ? result.error : NICKNAME_SAVE_FAILED);
      return;
    }
    onSaved();
  };

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      title="멤버에게 보일 닉네임"
      actions={
        <>
          <Button onClick={onClose} disabled={busy}>
            취소
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={busy}>
            {busy ? '저장하는 중…' : '저장하고 참여하기'}
          </Button>
        </>
      }
    >
      <TextField label="멤버에게 보일 닉네임" value={value} onChange={setValue} onEnter={() => void save()} maxLength={NICKNAME_MAX} placeholder={profileName || undefined} hint={COLLAB_COPY.nicknameHint} error={error || undefined} autoComplete="nickname" required />
      {error === NICKNAME_SAVE_FAILED ? <Note tone="error">{error}</Note> : null}
    </Dialog>
  );
}
