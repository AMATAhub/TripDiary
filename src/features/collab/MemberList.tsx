/**
 * 멤버 목록 (3-2 ④). 소유자가 맨 앞, 나머지는 서버 순서 그대로. 소유자 보기에서만 편집자 줄에 "빼기".
 */
import { UserMinus } from 'lucide-react';
import type { CollabMember, PresenceView } from '@/data/hooks';
import { Chip, IconButton } from '@/ui';
import { monthDayOf } from './env';
import { presenceText } from './model';
import styles from './collab.module.css';

export function orderMembers(members: readonly CollabMember[]): CollabMember[] {
  const owners = members.filter((member) => member.role === 'owner');
  return [...owners, ...members.filter((member) => member.role !== 'owner')];
}

export function MemberList({ members, others, onRemove, labelledBy }: { members: readonly CollabMember[]; others: readonly PresenceView[]; onRemove?: (member: CollabMember) => void; labelledBy: string }) {
  const presence = new Map(others.map((peer) => [peer.userId.toLowerCase(), peer] as const));
  return (
    <ul className={styles.members} aria-labelledby={labelledBy}>
      {orderMembers(members).map((member) => {
        const peer = member.isMe ? undefined : presence.get(member.userId.toLowerCase());
        const joined = monthDayOf(member.joinedAt);
        const state = peer ? presenceText(peer.field) : joined ? `${joined} 참여` : '';
        return (
          <li key={member.userId} className={styles.member}>
            <span className={styles.dot12} style={{ background: `var(${member.color})` }} aria-hidden="true" />
            <div className={styles.memberText}>
              <p className={styles.memberName}>
                <span>{member.nickname}</span>
                {member.isMe ? <Chip variant="lime">나</Chip> : null}
                <Chip>{member.role === 'owner' ? '소유자' : '편집자'}</Chip>
              </p>
              {state ? <p className={styles.fine}>{state}</p> : null}
            </div>
            {onRemove && member.role !== 'owner' && !member.isMe ? <IconButton icon={UserMinus} label={`${member.nickname} 빼기`} size="sm" className={styles.removeButton} onClick={() => onRemove(member)} /> : null}
          </li>
        );
      })}
    </ul>
  );
}
