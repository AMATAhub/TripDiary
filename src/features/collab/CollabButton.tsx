/**
 * "함께 편집" 버튼 (2-1, 2-2). 누르면 함께 편집 시트를 열어요.
 * 클라우드 없는 빌드·샘플 여행에는 그리지 않아요. 로그인 전에는 보여요(시트에서 로그인 안내).
 */
import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { useTripAccess, useTripMembers, useTripPresence } from '@/data/hooks';
import type { Trip } from '@/domain/types';
import { Button, Icon, IconButton, cx } from '@/ui';
import { CollabSheet } from './CollabSheet';
import { useAuthState } from './env';
import { collabButtonLabel, collabButtonText, dotsOf, initialOf, presenceTitle } from './model';
import styles from './collab.module.css';

/** 767px 이하인지 (사람 점 2개만) */
function useNarrow(): boolean {
  const query = '(max-width: 767px)';
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const list = window.matchMedia(query);
    const onChange = () => setNarrow(list.matches);
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

/** 함께 편집을 보여 줄 여행인지 (클라우드 있는 빌드 · 샘플이 아님) */
export function useCollabVisible(trip: Pick<Trip, 'isSample'>): boolean {
  const auth = useAuthState();
  return auth.status !== 'disabled' && !trip.isSample;
}

export function CollabButton({ trip, variant = 'button', className }: { trip: Pick<Trip, 'id' | 'name' | 'isSample'>; variant?: 'button' | 'photo'; className?: string }) {
  const visible = useCollabVisible(trip);
  return visible ? <CollabButtonInner trip={trip} variant={variant} className={className} /> : null;
}

function CollabButtonInner({ trip, variant, className }: { trip: Pick<Trip, 'id' | 'name'>; variant: 'button' | 'photo'; className?: string }) {
  const [open, setOpen] = useState(false);
  const access = useTripAccess(trip.id);
  const { members } = useTripMembers(trip.id);
  const { others } = useTripPresence(trip.id);
  const narrow = useNarrow();
  const count = members.length;
  const label = collabButtonLabel(access.shared, count, others.length);
  const { shown, extra } = dotsOf(others, narrow ? 2 : 3);

  return (
    <>
      {variant === 'photo' ? (
        <IconButton icon={Users} label={label} variant="photo" size="sm" onClick={() => setOpen(true)} className={className} />
      ) : (
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} aria-label={label} title={others.length ? presenceTitle(others) : undefined} className={cx(styles.collabButton, className)}>
          {shown.length ? (
            <span className={styles.dots} aria-hidden="true">
              {shown.map((peer, index) => (
                <span key={peer.userId} className={styles.personDot} style={{ background: `var(${peer.color})` }}>
                  {extra > 0 && index === shown.length - 1 ? `+${extra}` : initialOf(peer.nickname)}
                </span>
              ))}
            </span>
          ) : (
            <Icon icon={Users} size={16} />
          )}
          <span>{collabButtonText(access.shared, count)}</span>
        </Button>
      )}
      <CollabSheet trip={trip} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
