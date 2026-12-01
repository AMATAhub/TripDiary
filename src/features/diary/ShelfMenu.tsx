import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Archive, ArchiveRestore, LogOut, MoreHorizontal, Pencil, Share2, Trash2 } from 'lucide-react';
import { useTripAccess } from '@/data/hooks';
import type { Trip } from '@/domain/types';
import { Icon, IconButton } from '@/ui';
import { LeaveTripDialog } from '@/features/collab/LeaveTripDialog';
import { SharedDeleteDialog } from '@/features/collab/SharedDeleteDialog';
import { canShare, editHref, shareHref } from '@/features/trips/actions';
import styles from './shelf.module.css';

const ITEM = '[role="menuitem"]';

/**
 * 책장 표지의 "더 보기" 메뉴: 수정 · 공유 · 보관(보관 해제) · 삭제. 표지 링크 안이 아니라 옆(형제)에 둬요(링크 안에 버튼 금지).
 * 같이 쓰는 여행의 편집자에게는 공유·삭제 대신 "나가기"(docs/design/collab.md 2-6, COD-7). 소유자가 같이 쓰는 여행을 지우면 먼저 물어요.
 * 키보드: 버튼에서 Enter·Space·↓로 열고, ↑↓·Home·End로 옮기고, Esc로 닫아요(포커스는 버튼으로). Tab이나 바깥을 누르면 닫혀요.
 */
export function ShelfMenu({ trip, onArchive, onRemove }: { trip: Trip; onArchive: (trip: Trip) => void; onRemove: (trip: Trip) => void }) {
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const access = useTripAccess(trip.id);
  const editor = access.role === 'editor';
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const trigger = () => wrapRef.current?.querySelector<HTMLButtonElement>('button[aria-haspopup]') ?? null;
  const items = () => [...(wrapRef.current?.querySelectorAll<HTMLElement>(ITEM) ?? [])];

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger()?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    wrapRef.current?.querySelector<HTMLElement>(ITEM)?.focus();
    const onPointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [open]);

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      event.preventDefault();
      list[(to + list.length) % list.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(list.length - 1);
    else if (event.key === 'Escape') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Tab') setOpen(false);
    else if (event.key === ' ' && document.activeElement instanceof HTMLAnchorElement) {
      // 메뉴 항목 링크도 Space로 열려요
      event.preventDefault();
      document.activeElement.click();
    }
  };

  // 보관·삭제하면 이 표지가 칸에서 빠져요 → 포커스를 본문으로 옮겨 길을 잃지 않게 해요(되돌리기는 토스트에)
  const act = (run: (trip: Trip) => void) => {
    setOpen(false);
    run(trip);
    document.getElementById('main')?.focus({ preventScroll: true });
  };

  return (
    <div className={styles.menuWrap} ref={wrapRef}>
      <IconButton
        icon={MoreHorizontal}
        label={`${trip.name} 더 보기`}
        variant="photo"
        className={styles.menuButton}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((value) => !value)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      />
      {open ? (
        <div className={styles.menu} role="menu" id={menuId} aria-label={`${trip.name} 관리`} onKeyDown={onMenuKey}>
          <Link to={editHref(trip)} role="menuitem" tabIndex={-1} className={styles.menuItem}>
            <Icon icon={Pencil} size={16} />
            수정
          </Link>
          {canShare(trip) && !editor ? (
            <Link to={shareHref(trip)} role="menuitem" tabIndex={-1} className={styles.menuItem}>
              <Icon icon={Share2} size={16} />
              공유
            </Link>
          ) : null}
          <button type="button" role="menuitem" tabIndex={-1} className={styles.menuItem} onClick={() => act(onArchive)}>
            <Icon icon={trip.archived ? ArchiveRestore : Archive} size={16} />
            {trip.archived ? '보관 해제' : '보관'}
          </button>
          {editor ? (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={styles.menuItem}
              onClick={() => {
                setOpen(false);
                setLeaving(true);
              }}
            >
              <Icon icon={LogOut} size={16} />
              나가기
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={styles.menuItem}
              onClick={() => {
                if (!access.shared) return act(onRemove);
                setOpen(false);
                setConfirmRemove(true);
              }}
            >
              <Icon icon={Trash2} size={16} />
              삭제
            </button>
          )}
        </div>
      ) : null}
      {editor ? <LeaveTripDialog trip={trip} open={leaving} onClose={() => setLeaving(false)} /> : null}
      {!editor && access.shared ? (
        <SharedDeleteDialog
          trip={trip}
          open={confirmRemove}
          onClose={() => setConfirmRemove(false)}
          onConfirm={() => {
            setConfirmRemove(false);
            act(onRemove);
          }}
        />
      ) : null}
    </div>
  );
}
