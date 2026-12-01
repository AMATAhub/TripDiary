/**
 * 편집자의 "나가기" 확인 창 (3-4). 여행 계획 머리·여행 수정·여행 카드가 같이 써요.
 * 나가면 데이터 층이 이 기기에 '{이름} (내 사본)'을 남기고 알림을 올려요 → CollabNoticeHost가 화면을 사본으로 옮겨요.
 */
import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { detachedCopyName, useCollabActions } from '@/data/hooks';
import type { Trip } from '@/domain/types';
import { Button, Dialog, IconButton, Note } from '@/ui';

export function LeaveTripDialog({ trip, open, onClose, onLeft }: { trip: Pick<Trip, 'id' | 'name'>; open: boolean; onClose: () => void; onLeft?: (copyId: string | null) => void }) {
  const actions = useCollabActions();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const close = () => {
    if (busy) return;
    setError('');
    onClose();
  };

  const leave = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const result = await actions.leaveTrip(trip.id);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClose();
    onLeft?.(result.data.copyId);
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title="이 여행에서 나갈까요?"
      actions={
        <>
          <Button onClick={close} disabled={busy}>
            취소
          </Button>
          <Button variant="danger" icon={LogOut} onClick={() => void leave()} disabled={busy}>
            {busy ? '나가는 중…' : '나가기'}
          </Button>
        </>
      }
    >
      <p>
        나가면 더 이상 함께 고칠 수 없어요. 지금까지의 내용은 이 기기에 '{detachedCopyName(trip.name)}'으로 남아요. 사본은 클라우드에 올리지 않아요. 다시 들어오려면 소유자에게 초대를 받아야 해요.
      </p>
      {error ? <Note tone="error">{error}</Note> : null}
    </Dialog>
  );
}

/** 편집자에게 "삭제" 대신 보이는 "나가기" 버튼 + 확인 창 */
export function LeaveTripButton({ trip, label = '나가기', className, iconOnly = false }: { trip: Pick<Trip, 'id' | 'name'>; label?: string; className?: string; iconOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {iconOnly ? (
        <IconButton icon={LogOut} label={`${trip.name}에서 나가기`} size="sm" onClick={() => setOpen(true)} className={className} />
      ) : (
        <Button size="sm" variant="quiet" icon={LogOut} onClick={() => setOpen(true)} aria-label={`${trip.name}에서 나가기`} className={className}>
          {label}
        </Button>
      )}
      <LeaveTripDialog trip={trip} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
