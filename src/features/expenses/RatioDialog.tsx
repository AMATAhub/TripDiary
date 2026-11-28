import type { Trip } from '@/domain/types';
import { Button, Dialog } from '@/ui';
import { CategoryBars } from './CategoryBars';

/** 분류별 비율 대화상자 (경비 탭의 "비율 보기"). 막대는 다이어리 경비 카드와 같은 CategoryBars예요. */
export function RatioDialog({ open, trip, onClose }: { open: boolean; trip: Trip; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="어디에 많이 썼을까요?" actions={<Button onClick={onClose}>닫기</Button>}>
      <CategoryBars trip={trip} />
    </Dialog>
  );
}
