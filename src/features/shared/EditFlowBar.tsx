import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Check } from 'lucide-react';
import { cx } from '@/ui';
import styles from './editFlow.module.css';

/**
 * 여행 수정 2단계: 1 시간 설정(여행 수정) → 2 여행 계획 → 변경 저장.
 * 항공편·준비물(떠나기 전 준비)은 수정 단계에 없고, 다이어리에서 그 여행을 열었을 때만 보여요.
 */
export const EDIT_FLOW_PARAM = 'flow';
export const EDIT_FLOW_VALUE = 'edit';

export function editFlowHref(tripId: string, step: 1 | 2): string {
  if (step === 1) return `/trips/${tripId}/edit`;
  return `/plan?trip=${tripId}&${EDIT_FLOW_PARAM}=${EDIT_FLOW_VALUE}`;
}

const STEPS = [
  { step: 1, label: '시간 설정' },
  { step: 2, label: '여행 계획' },
] as const;

/**
 * 단계 표시줄. 지난 단계는 눌러서 돌아갈 수 있어요.
 * 1단계(여행 수정 화면)의 "다음"은 폼 제출 버튼이고, 2단계(여행 계획)는 actions로 오른쪽에 "이전"(1단계로)·"다음"(변경 저장으로 마무리)을 받아요.
 */
export function EditFlowBar({ tripId, step, actions }: { tripId: string; step: 1 | 2; /** 오른쪽 이전·다음 버튼 */ actions?: ReactNode }) {
  return (
    <nav className={styles.bar} aria-label="여행 수정 단계">
      <ol className={styles.steps}>
        {STEPS.map((item) => {
          const state = item.step < step ? 'done' : item.step === step ? 'current' : 'todo';
          const inner = (
            <>
              <span className={styles.dot} aria-hidden="true">
                {state === 'done' ? <Check size={13} strokeWidth={2.4} /> : item.step}
              </span>
              <span className={styles.label}>{item.label}</span>
            </>
          );
          return (
            <li key={item.step} className={cx(styles.step, styles[state])} aria-current={state === 'current' ? 'step' : undefined}>
              {state === 'done' ? (
                <Link to={editFlowHref(tripId, item.step)} className={styles.stepLink}>
                  {inner}
                </Link>
              ) : (
                <span className={styles.stepLink}>{inner}</span>
              )}
            </li>
          );
        })}
      </ol>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </nav>
  );
}
