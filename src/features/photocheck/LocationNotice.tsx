/**
 * 고른 사진 중 위치 정보가 없는 사진이 많을 때 보이는 안내 (막지 않아요).
 *
 * - 보이는 기준은 `shouldShowLocationNotice`(모수 1장 이상 + 위치 없는 사진 50% 이상)를 그대로 써요.
 * - 원인별 줄은 0장이면 숨기고, 장수가 많은 원인을 먼저 보여요.
 * - '닫기'는 이 화면에서만 숨겨요. 아무것도 저장하지 않아요(다음에 사진을 고르면 다시 보여요).
 *   닫은 자리에는 화면 낭독기용 한 줄을 남기고 포커스를 옮겨요 (대화상자 안에서 포커스가 body로 빠지지 않게).
 * - 다음·저장 버튼이나 저장할 사진 수는 건드리지 않아요. 대화상자가 아니라 본문 안의 구역이에요.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { MapPinOff } from 'lucide-react';
import { Button, Icon, cx } from '@/ui';
import { HowToLocation } from './HowToLocation';
import { type LocationSummary, shouldShowLocationNotice } from './locationSummary';
import styles from './notice.module.css';

export const NOTICE_CONTINUE = '흐름은 있는 정보로 계속 만들어요. 장소는 직접 고를 수 있어요.';
/** 기존 사진 가져오기에서는 '흐름'이 없어서 이 문장을 써요 */
export const NOTICE_CONTINUE_IMPORT = '사진은 그대로 가져올 수 있어요.';
export const NOTICE_NEW_TRIP = '여행지는 직접 골라 주세요.';
export const NOTICE_CAMERA_CHECK = '떠나기 전에 설정 › 권한 › 사진에서 카메라를 확인해 볼 수 있어요.';
/** 닫은 뒤 포커스가 가는 자리의 글 (화면에는 안 보여요) */
export const NOTICE_DISMISSED = '위치 안내를 닫았어요.';

export function noticeHeadline(summary: Pick<LocationSummary, 'total' | 'missing' | 'located'>): string {
  return summary.located === 0 ? `고른 사진 ${summary.total}장 모두 위치 정보가 없어요.` : `사진 ${summary.total}장 중 ${summary.missing}장에 위치 정보가 없어요.`;
}

/** 원인별 줄: 0장인 원인은 빼고, 장수가 많은 원인 먼저 (같으면 촬영 정보 없음 먼저) */
export function noticeCauses(summary: Pick<LocationSummary, 'none' | 'timeOnly'>): string[] {
  const causes = [
    { count: summary.none, text: `촬영 정보가 아예 없는 사진 ${summary.none}장: 메신저로 받았거나 화면 캡처·내려받은 사진일 수 있어요.` },
    { count: summary.timeOnly, text: `시각만 있고 위치가 없는 사진 ${summary.timeOnly}장: 휴대폰의 사진 고르는 창이 위치를 빼고 넘겼을 수 있어요. 카메라의 위치 기록이 꺼져 있었을 수도 있어요.` },
  ];
  return causes
    .filter((cause) => cause.count > 0)
    .sort((a, b) => b.count - a.count)
    .map((cause) => cause.text);
}

export interface LocationNoticeProps {
  summary: LocationSummary;
  /** 사진으로 새 여행을 만드는 중이면 true. 위치 있는 사진이 하나도 없으면 여행지를 직접 고르라고 덧붙여요 */
  newTrip?: boolean;
  /** 잠깐 감춰요 (예: 확인 단계). 닫기 상태는 그대로 남아요 */
  hidden?: boolean;
  /** 'import'면 기존 사진 가져오기 문구를 써요 */
  context?: 'flow' | 'import';
  className?: string;
}

export function LocationNotice({ summary, newTrip = false, hidden = false, context = 'flow', className }: LocationNoticeProps) {
  const headId = useId();
  const [dismissed, setDismissed] = useState(false);
  const afterRef = useRef<HTMLSpanElement>(null);
  /** '닫기'를 눌러서 닫혔을 때만 포커스를 옮겨요 */
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!dismissed || !moveFocus.current) return;
    moveFocus.current = false;
    afterRef.current?.focus();
  }, [dismissed]);

  if (hidden) return null;
  if (dismissed) {
    return (
      <span ref={afterRef} tabIndex={-1} className="sr-only">
        {NOTICE_DISMISSED}
      </span>
    );
  }
  if (!shouldShowLocationNotice(summary)) return null;
  const causes = noticeCauses(summary);
  return (
    <section className={cx(styles.notice, className)} aria-labelledby={headId}>
      <p className={styles.head} id={headId}>
        <Icon icon={MapPinOff} size={16} />
        {noticeHeadline(summary)}
      </p>
      {causes.length > 0 ? (
        <ul className={styles.causes}>
          {causes.map((cause) => (
            <li key={cause}>{cause}</li>
          ))}
        </ul>
      ) : null}
      <p className={styles.text}>
        {context === 'import' ? NOTICE_CONTINUE_IMPORT : NOTICE_CONTINUE}
        {newTrip && summary.located === 0 ? ` ${NOTICE_NEW_TRIP}` : ''}
      </p>
      <HowToLocation device={summary.device} className={styles.howTo} />
      <div className={styles.foot}>
        <p className={styles.small}>{NOTICE_CAMERA_CHECK}</p>
        <Button
          size="sm"
          variant="quiet"
          aria-label="위치 안내 닫기"
          onClick={() => {
            moveFocus.current = true;
            setDismissed(true);
          }}
        >
          닫기
        </Button>
      </div>
    </section>
  );
}
