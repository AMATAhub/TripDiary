/**
 * "함께 가는 사람" 칸의 함께 편집 초대 제안 (4장).
 * - 글자가 이메일이고 초대할 수 있으면(로그인·동기화·클라우드 빌드·새 여행이나 내 여행·샘플 아님) 제안을 보여요.
 * - 여행 수정: 바로 초대. 새 여행: 저장한 뒤 초대할 이메일로 모아 두고(chip), 저장 뒤 inviteAfterCreate가 차례로 초대해요.
 * 여행 수정 화면은 isInviteEmail로 Enter·blur 때 동행 칩을 만들지 않게 막아요.
 */
import { useState } from 'react';
import { Mail, X } from 'lucide-react';
import { type CollabActions, useCollabActions, usePreferences, useTripAccess } from '@/data/hooks';
import { normalizeInviteEmail } from '@/domain/collab';
import type { Trip } from '@/domain/types';
import { Button, Chip, Note } from '@/ui';
import { useAuthState } from './env';
import styles from './collab.module.css';

/** 글자가 초대할 수 있는 이메일인지 */
export function isInviteEmail(text: string): boolean {
  return normalizeInviteEmail(text) !== null;
}

/** 이메일을 적었는데 초대할 수 없을 때 칸 hint (로그인 전·편집자). 바꿀 필요가 없으면 null */
export function useCompanionHint(trip: Pick<Trip, 'id' | 'isSample'> | null, text: string): string | null {
  const ability = useInviteAbility(trip);
  if (!isInviteEmail(text) || ability === 'ok' || ability === 'hidden') return null;
  if (ability === 'signed-out') return "이름만 적어 주세요. 함께 편집 초대는 로그인한 뒤 여행 계획의 '함께 편집'에서 할 수 있어요.";
  return '이름만 적어 주세요. 초대는 소유자만 할 수 있어요.';
}

type Ability = 'ok' | 'signed-out' | 'editor' | 'hidden';

function useInviteAbility(trip: Pick<Trip, 'id' | 'isSample'> | null): Ability {
  const auth = useAuthState();
  const preferences = usePreferences();
  const access = useTripAccess(trip?.id ?? null);
  if (auth.status === 'disabled' || trip?.isSample) return 'hidden';
  if (auth.status !== 'signed-in') return 'signed-out';
  if (preferences.cloudSyncOff) return 'hidden';
  if (trip && access.role !== 'owner') return 'editor';
  return 'ok';
}

export function InviteSuggestion({ trip, text, onClear, pending, onPendingChange }: { trip: Pick<Trip, 'id' | 'isSample'> | null; text: string; onClear: () => void; pending: readonly string[]; onPendingChange: (emails: string[]) => void }) {
  const ability = useInviteAbility(trip);
  const actions = useCollabActions();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const email = normalizeInviteEmail(text);
  const show = ability === 'ok' && email !== null && dismissed !== text;

  const invite = async () => {
    if (!email || busy) return;
    setError('');
    setDone('');
    if (!trip) {
      if (!pending.includes(email)) onPendingChange([...pending, email]);
      onClear();
      return;
    }
    setBusy(true);
    const result = await actions.inviteByEmail(trip.id, email);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClear();
    setDone(`${email}로 함께 편집 초대를 해 뒀어요. 이름도 적어 두려면 이름만 다시 적어 주세요.`);
  };

  return (
    <>
      <div aria-live="polite">
        {show ? (
          <Note className={styles.suggestion}>
            <p className={styles.suggestionText}>
              <strong>이 이메일을 함께 편집에 초대할까요?</strong> 메일은 보내지 않아요. 그 이메일로 로그인하면 초대가 보여요.
            </p>
            <div className={styles.row}>
              <Button variant="primary" size="sm" onClick={() => void invite()} disabled={busy}>
                {busy ? '초대하는 중…' : '초대하기'}
              </Button>
              <Button variant="quiet" size="sm" onClick={() => setDismissed(text)} disabled={busy}>
                아니요
              </Button>
            </div>
          </Note>
        ) : null}
        {done ? <p className={styles.fine}>{done}</p> : null}
      </div>
      {error ? <Note tone="error">{error}</Note> : null}
      {pending.length > 0 ? (
        <ul className={styles.pendingChips} aria-label="저장하면 초대할 이메일">
          {pending.map((item) => (
            <li key={item}>
              <Chip icon={Mail} ariaLabel={`${item} 초대 빼기`} onClick={() => onPendingChange(pending.filter((value) => value !== item))}>
                {item} · 저장하면 초대
                <X size={12} aria-hidden="true" />
              </Chip>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/**
 * 새 여행을 만든 뒤 모아 둔 이메일을 차례로 초대하고 토스트 하나로 알려요.
 * 화면을 떠난 뒤에 끝나도 돼요(토스트는 셸에 있어요).
 */
export async function inviteAfterCreate(actions: CollabActions, tripId: string, emails: readonly string[], show: (message: string) => void): Promise<void> {
  if (emails.length === 0) return;
  let failed = 0;
  for (const email of emails) {
    const result = await actions.inviteByEmail(tripId, email);
    if (!result.ok) failed += 1;
  }
  show(failed === 0 ? `여행을 만들고 ${emails.length}명을 함께 편집에 초대해 뒀어요.` : `여행은 만들었어요. 초대 ${failed}개는 하지 못했어요. 여행 계획의 '함께 편집'에서 다시 해 주세요.`);
}
