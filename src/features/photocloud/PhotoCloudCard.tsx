import { Cloud } from 'lucide-react';
import { useStore } from '@/data/hooks';
import { usePhotoSyncStatus } from '@/data/supabase/photoSyncState';
import { Button } from '@/ui';
import styles from './photocloud.module.css';

/**
 * 새로 넣는 사진은 로그인했으면 저절로 계정에 저장돼요. 그 전에 "이 기기에만"으로 안내하고 넣은 사진만 한 번 물어요(다이어리 위쪽).
 * 나중에 설정 › 계정·보안에서 바꿀 수 있어요.
 */
export function PhotoCloudCard() {
  const store = useStore();
  const { waiting, uploading } = usePhotoSyncStatus();
  if (uploading > 0) {
    return (
      <p className={styles.line} role="status">
        사진을 계정에 저장하고 있어요. 이 화면을 열어 두면 더 빨리 끝나요.
      </p>
    );
  }
  if (waiting === 0) return null;
  const choose = (photoCloud: 'on' | 'new') => store.updatePreferences((p) => ({ ...p, photoCloud }));
  return (
    <section className={styles.card} aria-labelledby="photo-cloud-title">
      <Cloud size={22} strokeWidth={1.7} aria-hidden="true" className={styles.icon} />
      <div className={styles.text}>
        <h2 id="photo-cloud-title" className={styles.title}>
          전에 넣은 사진 {waiting}장이 이 기기에만 있어요
        </h2>
        <p>계정에 저장하면 PC와 휴대폰에서 똑같이 보여요. 작게 줄인 사진과 촬영 시각·위치·기종, 사진 메모를 올리고, 나만 볼 수 있어요.</p>
      </div>
      <div className={styles.actions}>
        <Button onClick={() => choose('on')}>모두 계정에 저장</Button>
        <Button variant="quiet" onClick={() => choose('new')}>
          그대로 두기
        </Button>
      </div>
    </section>
  );
}
