import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Trash2 } from 'lucide-react';
import { useNow, useStore, useTripAccess } from '@/data/hooks';
import { tripToday } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, Dialog, useToast } from '@/ui';
import { LeaveTripButton } from '@/features/collab/LeaveTripDialog';
import { SharedDeleteNote } from '@/features/collab/SharedDeleteDialog';

/**
 * 여행 계획 화면의 "삭제": 확인 창 → 삭제 → 되돌리기 알림. 여행 수정 화면의 "여행 삭제"와 같은 동작이에요.
 * 같이 쓰는 여행의 편집자에게는 "나가기"를 보여요(삭제는 소유자만, docs/design/collab.md 2-6).
 */
export function DeleteTripButton({ trip, className }: { trip: Trip; className?: string }) {
  const editor = useTripAccess(trip.id).role === 'editor';
  return editor ? <LeaveTripButton trip={trip} className={className} /> : <DeleteTripOwnerButton trip={trip} className={className} />;
}

function DeleteTripOwnerButton({ trip, className }: { trip: Trip; className?: string }) {
  const store = useStore();
  const toast = useToast();
  const navigate = useNavigate();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const counts = [trip.places.length ? `장소 ${trip.places.length}곳` : '', trip.schedule.length ? `일정 ${trip.schedule.length}개` : '', trip.visits.length ? `방문 기록 ${trip.visits.length}개` : ''].filter(Boolean).join(', ');

  const remove = () => {
    setOpen(false);
    const undo = store.removeTrip(trip.id);
    toast.undo(`“${trip.name}” 여행을 삭제했어요.`, undo);
    navigate(tripToday(trip, now) > trip.endDate ? '/diary' : '/trips');
  };

  return (
    <>
      <Button size="sm" variant="quiet" icon={Trash2} onClick={() => setOpen(true)} aria-label={`${trip.name} 여행 삭제`} className={className}>
        삭제
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="이 여행을 삭제할까요?"
        actions={
          <>
            <Button onClick={() => setOpen(false)}>취소</Button>
            <Button variant="danger" icon={Trash2} onClick={remove}>
              여행 삭제
            </Button>
          </>
        }
      >
        <p>
          “{trip.name}” 여행{counts ? `과 담긴 ${counts}` : ''}이 지워져요. 삭제 직후 알림에서 <strong>되돌리기</strong>를 누르면 되살릴 수 있어요.
        </p>
        <SharedDeleteNote tripId={trip.id} />
      </Dialog>
    </>
  );
}
