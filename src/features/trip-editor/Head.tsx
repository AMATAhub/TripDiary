import { ChevronLeft } from 'lucide-react';
import { useNavigate } from 'react-router';
import { skinned } from '@/parts';
import { IconButton, PageHeader, cx } from '@/ui';
import styles from './editor.module.css';

interface HeadProps {
  where: boolean;
  when: boolean;
  name: boolean;
  /** ‹ 버튼: 쓰던 내용이 있으면 "저장하지 않고 나갈까요?" 창을 열어요(플래그 editor.leaveGuard). 없으면 내 여행으로 */
  onBack?: () => void;
}

/** (옛 디자인) 새 여행 위쪽: 제목과 안내 한 줄 */
function EditorHeadClassic() {
  return <PageHeader title="여행 만들기" sub="여행지와 날짜만 정하면 돼요. 나머지는 나중에 바꿔도 괜찮아요." />;
}

/**
 * (새 디자인) 새 여행 위쪽 한 줄: 뒤로 버튼 · "새 여행 만들기" · 얇은 단계 막대(어디로 · 언제 · 이름).
 * 채운 단계는 분홍 막대, 다음 할 단계는 aria-current로 알려요. 뒤로 가도 쓰던 내용은 이 탭에 남아요(임시저장).
 */
function EditorHeadTripi({ where, when, name, onBack }: HeadProps) {
  const navigate = useNavigate();
  const steps = [
    { label: '어디로', done: where },
    { label: '언제', done: when },
    { label: '이름', done: name },
  ];
  const current = steps.findIndex((step) => !step.done);
  return (
    <header className={styles.tHead}>
      <IconButton icon={ChevronLeft} label="내 여행으로 돌아가기" onClick={onBack ?? (() => navigate('/trips'))} className={styles.tBack} />
      <h1 className={styles.tTitle}>새 여행 만들기</h1>
      <ol className={styles.steps} aria-label="여행 만들기 단계">
        {steps.map((step, index) => (
          <li key={step.label} className={cx(styles.step, step.done && styles.stepDone, index === current && styles.stepCurrent)} aria-current={index === current ? 'step' : undefined}>
            <span className={styles.stepBar} aria-hidden="true" />
            <span>{step.label}</span>
            <span className="sr-only">{step.done ? ' (채웠어요)' : ''}</span>
          </li>
        ))}
      </ol>
    </header>
  );
}

/** 새 여행 위쪽 (조각 id editor.head) */
export const EditorHead = skinned('editor.head', { classic: EditorHeadClassic, tripi: EditorHeadTripi });
