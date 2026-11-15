import { CircleCheck, Undo2, X } from 'lucide-react';
import type { RecommendationReport } from '@/domain/schedule';
import { Button, Chip, Icon, IconButton } from '@/ui';
import styles from './plan.module.css';

/** "n개 일정을 배치했어요 · 추정 이동 m곳 · 영업시간 확인 안 됨 k곳 · 배치 못 한 곳 j곳" (PRD §15 추천 배너, AC-ID3-6) */
export function recommendationSentence(report: RecommendationReport): string {
  const base = `${report.placed}개 일정을 배치했어요 · 추정 이동 ${report.estimatedTravel}곳 · 영업시간 확인 안 됨 ${report.unconfirmedHours}곳 · 배치 못 한 곳 ${report.unplaced}곳`;
  return report.unknownTravel > 0 ? `${base} · 이동시간 확인 필요 ${report.unknownTravel}곳` : base;
}

interface Props {
  report: RecommendationReport;
  /** 적용 뒤 되돌렸는지 */
  undone: boolean;
  /** 적용한 뒤 일정을 직접 고쳤으면 false — 되돌리면 고친 것까지 사라지니 버튼을 숨겨요 */
  canUndo: boolean;
  onUndo: () => void;
  onClose: () => void;
}

/** 추천을 적용한 결과: 무엇이 들어가고·옮겨지고·그대로인지 한 줄 + 같은 자리의 "되돌리기" */
export function RecommendBanner({ report, undone, canUndo, onUndo, onClose }: Props) {
  return (
    <section className={styles.resultBanner} aria-label="추천 결과">
      <Icon icon={undone ? Undo2 : CircleCheck} size={18} className={styles.resultIcon} />
      <div className={styles.resultBody}>
        <p className={styles.resultText} role="status">
          {undone ? '추천 전 일정으로 되돌렸어요. 바뀐 것은 없어요.' : recommendationSentence(report)}
        </p>
        {undone ? null : (
          <ul className={styles.resultChips} aria-label="바뀐 점">
            <li>
              <Chip variant="lime">새로 넣음 {report.added}</Chip>
            </li>
            <li>
              <Chip>시각 바뀜 {report.moved}</Chip>
            </li>
            <li>
              <Chip>그대로 {report.kept}</Chip>
            </li>
            {report.removed > 0 ? (
              <li>
                <Chip variant="warn">빠짐 {report.removed}</Chip>
              </li>
            ) : null}
          </ul>
        )}
      </div>
      <div className={styles.resultActions}>
        {!undone && canUndo ? (
          <Button size="sm" icon={Undo2} onClick={onUndo}>
            되돌리기
          </Button>
        ) : null}
        <IconButton icon={X} size="sm" variant="bare" label="추천 결과 닫기" onClick={onClose} />
      </div>
    </section>
  );
}
