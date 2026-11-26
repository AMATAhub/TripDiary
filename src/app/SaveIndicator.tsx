import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { CircleAlert, CloudAlert } from 'lucide-react';
import { useAppState } from '@/data/hooks';
import { useCloudStatus } from '@/data/supabase/cloudStatus';
import { Icon, cx } from '@/ui';
import styles from './Shell.module.css';

/** 이보다 빨리 끝나는 저장은 "저장 중"을 보여 주지 않아요 (깜빡임 방지). PRD §5-2 "저장 상태 표시 갱신 < 300ms" 안이에요. */
export const SAVING_VISIBLE_AFTER_MS = 300;

/**
 * 상단 바 저장 상태 (PRD AC-ID2-6, §6 "저장 상태 점").
 * - 다 저장됨: 점 + 작은 글씨 "이 기기에 저장됨" (좁은 화면에서는 점 + 툴팁·화면 낭독기). 서버 저장이 아니라 이 기기에만 저장된다는 뜻이라 "동기화"로 읽히지 않게 해요.
 * - 저장이 오래 걸리면(300ms 넘게): "저장 중…"
 * - 저장 실패: 눈에 띄는 경고 + 설정 › 계정·보안으로 가는 링크
 * - 클라우드 동기화를 켰는데 확인할 것이 있으면(올리지 못함·다른 계정·내용이 다른 항목): 같은 자리에 경고 + 설정 링크.
 *   기기 저장은 된 상태라 기기 저장 실패보다 뒤에 봐요. 클라우드가 없는 빌드에서는 나오지 않아요.
 * 포커스를 빼앗지 않아요(role="status"는 조용히 읽혀요).
 */
export function SaveIndicator() {
  const { status, save, failedWrites, storage } = useAppState();
  const cloud = useCloudStatus();
  const saving = save === 'saving';
  const [slow, setSlow] = useState(false);
  // 저장이 끝나면 다음 저장을 위해 바로 접어요 (렌더 중 상태 맞추기)
  if (!saving && slow) setSlow(false);
  useEffect(() => {
    if (!saving) return;
    const timer = setTimeout(() => setSlow(true), SAVING_VISIBLE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [saving]);

  if (status === 'loading') return <span className={styles.save} aria-hidden="true" />;

  const failed = save === 'error' || failedWrites > 0;
  const memory = storage.kind === 'memory';
  const cloudTrouble = cloud.enabled && (cloud.state === 'error' || cloud.issue === 'account-switch' || cloud.conflicts.length > 0);
  const cloudTroubleText = cloud.issue === 'account-switch' || cloud.conflicts.length > 0 ? '동기화 확인 필요' : '동기화하지 못했어요';

  return (
    <div className={styles.save} role="status">
      {failed || memory ? (
        <Link
          to="/settings?tab=security"
          className={styles.saveAlert}
          title={memory ? '이 창에서는 기록이 저장되지 않아요. 설정 › 계정·보안에서 내려받아 두세요.' : '방금 바꾼 내용을 저장하지 못했어요. 설정 › 계정·보안에서 확인해 주세요.'}
        >
          <Icon icon={CircleAlert} size={16} />
          <span className={styles.saveAlertText}>{memory ? '저장되지 않아요' : '저장하지 못했어요'}</span>
          <span className="sr-only"> · 설정 › 계정·보안에서 확인하기</span>
        </Link>
      ) : cloudTrouble ? (
        <Link to="/settings?tab=security" className={styles.saveAlert} title={`이 기기에는 저장됐어요. ${cloud.message ?? '설정 › 계정·보안에서 동기화 상태를 확인해 주세요.'}`}>
          <Icon icon={CloudAlert} size={16} />
          <span className={styles.saveAlertText}>{cloudTroubleText}</span>
          <span className="sr-only"> · 이 기기에는 저장됐어요 · 설정 › 계정·보안에서 확인하기</span>
        </Link>
      ) : saving && slow ? (
        <span className={styles.saveBusy}>
          <span className={cx(styles.saveDot, styles.saveDotBusy)} aria-hidden="true" />
          <span className={styles.saveBusyText}>저장 중…</span>
        </span>
      ) : (
        <span className={styles.saveIdle} title={cloud.enabled ? '이 기기에 저장됨 · 클라우드 동기화 켜짐' : '이 기기에 저장됨'}>
          <span className={styles.saveDot} aria-hidden="true" />
          <span className={styles.saveIdleText}>이 기기에 저장됨</span>
        </span>
      )}
    </div>
  );
}
