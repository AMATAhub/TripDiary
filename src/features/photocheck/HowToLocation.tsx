/**
 * 다음 여행부터 사진에 위치를 남기는 방법 (아이폰·안드로이드 둘 다) + 사진 고를 때 팁(기기별 고르는 법 2개 + 공통 2개).
 * 기기를 짐작하지 않아요(UA로 OS를 보지 않음). 사진의 기기 이름이 Apple이면 아이폰을 먼저 보여요.
 * OS 설정을 바로 여는 링크는 두지 않아요(경로만 글로 안내해요).
 */
import { ChevronDown } from 'lucide-react';
import { Icon, cx } from '@/ui';
import { isAppleDevice } from './locationSummary';
import styles from './howTo.module.css';

export const HOW_TO_SUMMARY = '다음 여행부터 위치를 남기려면';
export const TIPS_SUMMARY = '위치가 빠지지 않게 고르려면';

export const HOW_TO_STEPS = {
  iphone: { label: '아이폰', text: "설정 › 개인정보 보호 및 보안 › 위치 서비스 › 카메라에서 '앱을 사용하는 동안'을 골라 주세요." },
  android: { label: '안드로이드', text: "카메라 앱의 설정(톱니바퀴)에서 '위치 태그'나 '위치 정보 저장'을 켜 주세요. 제조사와 기종마다 이름과 자리가 조금 달라요." },
} as const;

/**
 * 사진 고르는 창이 위치를 빼고 넘기는 경우가 많아요(안드로이드 사진 선택 창은 기본으로 위치를 지우고,
 * 아이폰은 iOS 17부터 고르는 창의 '옵션'에서 위치를 켜야 해요). 그래서 기기별 고르는 법을 먼저 보여요.
 */
export const PICKER_TIPS = {
  iphone: "아이폰: 사진 고르는 창 위쪽 '옵션'에서 '위치'를 켜고 골라 주세요(iOS 17부터, 버전에 따라 달라요).",
  android: "안드로이드: 사진 선택 창은 위치를 지우고 넘길 수 있어요. 고르는 창에 '찾아보기'나 '파일'이 보이면 그쪽에서 카메라 폴더(DCIM › Camera)의 사진을 골라 주세요(기종마다 달라요).",
} as const;

export const LOCATION_TIPS: readonly string[] = [
  "사진은 '원본'으로 골라 주세요. 줄이거나 편집한 사본은 위치가 빠질 수 있어요.",
  '메신저로 받은 사진은 위치가 빠져 있을 수 있어요. 찍은 사람에게 원본을 받아 주세요.',
];

export interface HowToLocationProps {
  /** 사진 EXIF의 기기 이름 (예: `Apple iPhone 15`). Apple이면 아이폰 먼저, 그 밖이나 없으면 안드로이드 먼저 */
  device?: string;
  className?: string;
}

export function HowToLocation({ device, className }: HowToLocationProps) {
  const order = isAppleDevice(device) ? (['iphone', 'android'] as const) : (['android', 'iphone'] as const);
  return (
    <div className={cx(styles.root, className)}>
      <details className={styles.fold}>
        <summary>
          {HOW_TO_SUMMARY}
          <Icon icon={ChevronDown} size={16} />
        </summary>
        <dl className={styles.steps}>
          {order.map((key) => (
            <div key={key} className={styles.step}>
              <dt>{HOW_TO_STEPS[key].label}</dt>
              <dd>{HOW_TO_STEPS[key].text}</dd>
            </div>
          ))}
        </dl>
      </details>
      <details className={styles.fold}>
        <summary>
          {TIPS_SUMMARY}
          <Icon icon={ChevronDown} size={16} />
        </summary>
        <ul className={styles.tips}>
          {[...order.map((key) => PICKER_TIPS[key]), ...LOCATION_TIPS].map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
