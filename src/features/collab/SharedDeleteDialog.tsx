/**
 * 소유자가 같이 쓰는 여행을 지울 때의 안내.
 * - SharedDeleteNote: 이미 있는 삭제 확인 창(여행 계획 "삭제") 안에 넣는 한 줄
 * - SharedDeleteDialog: 확인 없이 바로 지우던 곳(여행 카드·책장 메뉴·여행 수정)에서 같이 쓰는 여행일 때만 여는 확인 창
 * 지우면 멤버 기기에는 '{이름} (내 사본)'이 남고, 되돌려도 멤버가 먼저 사본을 받았을 수 있어요(동기화가 되돌리기보다 빠를 수 있어요).
 */
import { Trash2 } from 'lucide-react';
import { useOtherMemberCount, useTripAccess } from '@/data/hooks';
import type { Trip } from '@/domain/types';
import { Button, Dialog, Note } from '@/ui';

/** 소유자의 같이 쓰는 여행 삭제 안내 문구 (others: 나 빼고 멤버 수, 모르면 0) */
export function sharedDeleteText(others: number): string {
  const who = others > 0 ? `함께 편집하는 ${others}명` : '함께 편집하는 멤버';
  return `${who}에게는 이 여행이 각자 기기의 사본으로 바뀌고, 더 이상 함께 고칠 수 없어요. 되돌리기를 눌러도 멤버 기기에는 사본이 남을 수 있어요.`;
}

/** 같이 쓰는 내 여행일 때만 보이는 안내. 같이 쓰지 않거나 편집자면 그리지 않아요 */
export function SharedDeleteNote({ tripId }: { tripId: string }) {
  const access = useTripAccess(tripId);
  const others = useOtherMemberCount(tripId);
  if (!access.shared || access.role !== 'owner') return null;
  return <Note tone="warn">{sharedDeleteText(others)}</Note>;
}

export function SharedDeleteDialog({ trip, open, onClose, onConfirm }: { trip: Pick<Trip, 'id' | 'name'>; open: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="같이 쓰는 여행을 삭제할까요?"
      actions={
        <>
          <Button onClick={onClose}>취소</Button>
          <Button variant="danger" icon={Trash2} onClick={onConfirm}>
            여행 삭제
          </Button>
        </>
      }
    >
      <p>“{trip.name}” 여행이 지워져요. 삭제 직후 알림에서 <strong>되돌리기</strong>를 누르면 이 기기에서는 되살릴 수 있어요.</p>
      <SharedDeleteNote tripId={trip.id} />
    </Dialog>
  );
}
