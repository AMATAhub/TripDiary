import { Link } from 'react-router';
import type { Trip } from '@/domain/types';
import { ORIGIN_GONE_TEXT, useOriginAvailable } from './api';

/**
 * 복사해 온 여행의 출처 줄. 원본이 열리면 원본 링크, 원본 공유가 멈췄으면 "원본이 더 이상 공개되지 않아요"라고 말해요.
 * 복사본 자체는 그대로 쓸 수 있어요.
 */
export function OriginLink({ origin, className, linkClassName }: { origin: NonNullable<Trip['origin']>; className?: string; linkClassName?: string }) {
  const available = useOriginAvailable(origin.token);
  const text = `${origin.author}님의 “${origin.title}” 일정에서 가져왔어요`;
  if (available) {
    return (
      <Link to={`/shared/${encodeURIComponent(origin.token)}`} className={linkClassName} aria-label={`${origin.author}님의 “${origin.title}” 공유 일정 보기`}>
        {text}
      </Link>
    );
  }
  return (
    <span className={className}>
      {text}
      <span aria-hidden="true"> · </span>
      <span>{ORIGIN_GONE_TEXT}</span>
    </span>
  );
}
