import { Bus, Car, ExternalLink, Footprints, type LucideIcon } from 'lucide-react';
import type { TravelMode } from '@/domain/geo';
import type { travelModes } from '@/domain/schedule';
import type { ScheduleItem } from '@/domain/types';
import { mapsDirectionsUrl } from '@/platform/geocode';
import { Icon, cx } from '@/ui';
import styles from './plan.module.css';

export const TRAVEL_MODE_LABEL: Record<TravelMode, string> = { walk: '걸어서', transit: '대중교통', drive: '차로' };
const MODE_ICON: Record<TravelMode, LucideIcon> = { walk: Footprints, transit: Bus, drive: Car };

interface Props {
  item: ScheduleItem;
  options: NonNullable<ReturnType<typeof travelModes>>;
  /** null이면 추정으로 되돌려요 */
  onPick: (minutes: number | null) => void;
}

/**
 * (플래그 plan.travelModes) 일정 팝업의 이동 수단 고르기: 걸어서·대중교통·차로 걸리는 시간을 어림해 보여 주고, 누르면 이동 시간 칸에 넣어요.
 * 수단은 저장하지 않아요(데이터 모양 그대로, 시간만 "직접 입력"으로 저장). 실제 노선은 구글 지도 길찾기로 열어요.
 */
export function TravelModes({ item, options, onPick }: Props) {
  const { modes, likely, from, to } = options;
  // 직접 넣은 시간과 같은 수단, 아니면 추정이 고른 수단
  const chosen = item.travelSource === 'user' ? modes.find((entry) => entry.minutes === item.travelMinutes)?.mode : likely;
  return (
    <div className={styles.travelModes} role="group" aria-label="이동 수단별 어림 시간">
      {modes.map(({ mode, minutes }) => (
        <button key={mode} type="button" className={cx(styles.travelMode, mode === chosen && styles.travelModeOn)} aria-pressed={mode === chosen} onClick={() => onPick(mode === likely ? null : minutes)}>
          <Icon icon={MODE_ICON[mode]} size={16} />
          <span>{TRAVEL_MODE_LABEL[mode]}</span>
          <strong>{minutes}분</strong>
        </button>
      ))}
      <a className={styles.travelModeLink} href={mapsDirectionsUrl(from, to, chosen ?? likely)} target="_blank" rel="noopener noreferrer" aria-label="구글 지도에서 길찾기 (새 창)">
        길찾기
        <Icon icon={ExternalLink} size={14} />
      </a>
      <p className={styles.fineNote}>직선거리로 어림한 시간이에요. 실제 노선과 시간은 길찾기에서 확인해 주세요.</p>
    </div>
  );
}
