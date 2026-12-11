import { Check } from 'lucide-react';
import { Nothing, skinned } from '@/parts';
import { Icon, cx } from '@/ui';
import styles from './editor.module.css';

interface StepsProps {
  where: boolean;
  when: boolean;
  name: boolean;
}

/** (새 디자인) 새 여행 단계 막대: 어디로 · 언제 · 이름. 채운 단계는 연두 체크, 다음 할 단계는 분홍 테두리 */
function EditorStepsTripi({ where, when, name }: StepsProps) {
  const steps = [
    { label: '어디로', done: where },
    { label: '언제', done: when },
    { label: '이름', done: name },
  ];
  const current = steps.findIndex((step) => !step.done);
  return (
    <ol className={styles.steps} aria-label="여행 만들기 단계">
      {steps.map((step, index) => (
        <li key={step.label} className={cx(styles.step, step.done && styles.stepDone, index === current && styles.stepCurrent)} aria-current={index === current ? 'step' : undefined}>
          <span className={styles.stepNum} aria-hidden="true">
            {step.done ? <Icon icon={Check} size={14} /> : index + 1}
          </span>
          <span>{step.label}</span>
          <span className="sr-only">{step.done ? ' (채웠어요)' : ''}</span>
        </li>
      ))}
    </ol>
  );
}

/** 새 여행 위쪽: 옛 디자인은 없음 (조각 id editor.head) */
export const EditorSteps = skinned('editor.head', { classic: Nothing, tripi: EditorStepsTripi });
