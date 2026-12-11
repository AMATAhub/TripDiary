import { Cloud, ShieldCheck, Users } from 'lucide-react';
import { Nothing, skinned } from '@/parts';
import { Icon } from '@/ui';
import styles from './auth.module.css';

const BENEFITS = [
  { icon: Cloud, title: '어느 기기에서나 같은 여행', desc: '휴대폰과 컴퓨터에서 이어서 계획해요' },
  { icon: Users, title: '친구와 같이 편집', desc: '일정을 함께 고치고 바로 보여요' },
  { icon: ShieldCheck, title: '기록을 안전하게', desc: '기기를 바꿔도 여행과 감상이 남아요' },
] as const;

/** (새 디자인) 로그인 제목 아래: 로그인하면 좋은 점 세 가지 */
function AuthHeadTripi() {
  return (
    <ul className={styles.benefits} aria-label="로그인하면 좋은 점">
      {BENEFITS.map((benefit) => (
        <li key={benefit.title} className={styles.benefit}>
          <span className={styles.benefitIcon} aria-hidden="true">
            <Icon icon={benefit.icon} size={18} />
          </span>
          <span>
            <strong className={styles.benefitTitle}>{benefit.title}</strong>
            <span className={styles.benefitDesc}>{benefit.desc}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** 로그인 위쪽: 옛 디자인은 없음 (조각 id auth.head) */
export const AuthHead = skinned('auth.head', { classic: Nothing, tripi: AuthHeadTripi });
