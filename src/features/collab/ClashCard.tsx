/**
 * 가져오지 못한 같이 쓰는 여행 (9-5). 설정 › 계정·보안의 "내용이 다른 항목" 카드 위.
 * 이 기기에 같은 id의 여행이 있어 동기화가 받지 않은 같이 쓰는 여행을 알리고, 풀 수 있으면 "새 번호로 옮기고 가져오기".
 */
import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useCollabActions } from '@/data/hooks';
import { inNativeWebView } from '@/platform/native/bridge';
import type { SkippedClash } from '@/data/supabase/sync';
import { Button, Card, CardHead, LinkButton, Note, useToast } from '@/ui';
import { COLLAB_COPY } from './model';
import styles from './collab.module.css';

export function ClashCard({ clashes, className }: { clashes: readonly SkippedClash[]; className?: string }) {
  const shared = clashes.filter((clash) => clash.kind === 'shared');
  if (shared.length === 0) return null;
  return (
    <Card labelledBy="collab-clash" className={className}>
      <CardHead icon={AlertTriangle} title="가져오지 못한 같이 쓰는 여행" id="collab-clash" />
      <div className={styles.stack}>
        <p className={styles.noticeText}>{COLLAB_COPY.clashBody(shared.length)}</p>
        <ul className={styles.inbox}>
          {shared.map((clash) => (
            <ClashRow key={`${clash.ownerId}:${clash.tripId}`} clash={clash} />
          ))}
        </ul>
      </div>
    </Card>
  );
}

function ClashRow({ clash }: { clash: SkippedClash }) {
  const actions = useCollabActions();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = clash.name || '같이 쓰는 여행';

  const resolve = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const result = await actions.resolveSkippedClash(clash.tripId);
    setBusy(false);
    if (!result.ok) setError(result.error);
    else toast.show({ message: result.data.localId ? `'${name}' 여행을 가져왔어요. 이 기기의 여행은 새 번호로 옮겼어요.` : `이 기기의 여행을 새 번호로 옮겼어요. '${name}' 여행은 다음 동기화 때 받아요.` });
  };

  return (
    <li className={styles.inboxRow}>
      <p className={styles.memberName}>
        {name}
        {clash.localName ? <span className={styles.fine}> · 이 기기의 '{clash.localName}' 여행과 번호가 같아요</span> : null}
      </p>
      {clash.resolvable ? (
        <>
          <div className={styles.row}>
            <Button variant="primary" size="sm" onClick={() => void resolve()} disabled={busy}>
              {busy ? '옮기는 중…' : '내 여행을 새 번호로 옮기고 가져오기'}
            </Button>
          </div>
          <p className={styles.fine}>{COLLAB_COPY.clashResolveHint}</p>
        </>
      ) : (
        <>
          <p className={styles.fine}>다른 기기에서 같은 계정으로 로그인하면 볼 수 있어요. {inNativeWebView() ? '이 기기에서 봐야 하면 문의해 주세요.' : '이 기기에서 보려면 기록 내려받기로 보관해 둔 뒤 문의해 주세요.'}</p>
          <div className={styles.row}>
            <LinkButton size="sm" to="/settings?tab=help">
              도움말
            </LinkButton>
          </div>
        </>
      )}
      {error ? <Note tone="error">{error}</Note> : null}
    </li>
  );
}
