import { CloudOff, Lock, MapPinOff, Share2 } from 'lucide-react';
import { isCloudConfigured } from '@/data/supabase/config';
import styles from './photoflow.module.css';

/**
 * 사진을 살펴보는 동안 보여 주는 안심 안내. 실제 동작 그대로만 적어요(개인정보 처리방침 "사진 정보(EXIF)"와 같게).
 * - 사진 파일·촬영 정보는 로그인했을 때만 본인 계정에 올려요. 클라우드가 없는 빌드는 올리지 않아요.
 * - 사진 촬영 위치는 공유 일정에 들어가지 않아요(공유는 내가 고른 일정만, 사진 없이).
 * - 확인하고 저장한 방문 기록·감상은 내 여행이 되고, 로그인하면 내 기기끼리 동기화돼요.
 */
export function PhotoPrivacyNote() {
  const cloud = isCloudConfigured();
  return (
    <section className={styles.privacy} aria-labelledby="photo-privacy-title">
      <h3 id="photo-privacy-title" className={styles.privacyTitle}>
        <Lock size={16} strokeWidth={1.8} aria-hidden="true" /> {cloud ? '사진은 나만 볼 수 있어요' : '사진 정보는 안전하게 이 기기에만 있어요'}
      </h3>
      <ul className={styles.privacyList}>
        <li>
          <CloudOff size={16} strokeWidth={1.6} aria-hidden="true" />
          <span>
            {cloud ? (
              <>
                <strong>내 계정에만 저장해요.</strong> 분석은 이 기기 안에서 하고, 로그인했으면 줄인 사진과 촬영 정보(시각·위치·기종)를 나만 볼 수 있게 계정에 저장해요.
              </>
            ) : (
              <>
                <strong>서버에 올리지 않아요.</strong> 사진과 촬영 정보(시각·위치·기종)는 이 기기 안에서만 읽고 써요.
              </>
            )}
          </span>
        </li>
        <li>
          <MapPinOff size={16} strokeWidth={1.6} aria-hidden="true" />
          <span>
            <strong>촬영 위치는 공유되지 않아요.</strong> 사진의 GPS 위치는 다른 사람에게 보이지 않아요.
          </span>
        </li>
        <li>
          <Share2 size={16} strokeWidth={1.6} aria-hidden="true" />
          <span>
            <strong>공유는 내가 정할 때만.</strong> 직접 확인하고 저장한 일정만 원할 때 다른 사람과 나눌 수 있어요. 사진은 함께 가지 않아요.
          </span>
        </li>
      </ul>
      <p className={styles.privacyFoot}>저장한 방문 기록과 감상은 로그인하면 내 다른 기기에서도 볼 수 있게 동기화돼요.</p>
    </section>
  );
}
