import { useEffect, useState } from 'react';
import { LayoutGrid } from 'lucide-react';
import { hasCapability } from '@/platform/native/bridge';
import { Card, CardHead } from '@/ui';
import { Row, Segmented } from '@/features/settings/parts';
import styles from '@/features/settings/settings.module.css';
import { readWidgetShowPrivate, subscribeWidgetShowPrivate, writeWidgetShowPrivate } from './widgetPrefs';

const OPTIONS = [
  { value: 'on', label: '보이기' },
  { value: 'off', label: '숨기기' },
] as const;

/**
 * 설정 › 일반: 홈 화면 위젯. 위젯을 지원하는 앱 안에서만 보여요.
 * 위젯은 홈 화면에 늘 떠 있어서 다른 사람도 볼 수 있어요. 끄면 다녀온 여행의 사진·메모를 위젯에서 빼고, 앱 공유 폴더의 사진도 지워요.
 */
export function WidgetSettingsCard() {
  const [available] = useState(() => hasCapability('widget.snapshot_v1'));
  const [showPrivate, setShowPrivate] = useState(readWidgetShowPrivate);
  useEffect(() => subscribeWidgetShowPrivate(() => setShowPrivate(readWidgetShowPrivate())), []);
  if (!available) return null;
  return (
    <Card labelledBy="set-widget">
      <CardHead icon={LayoutGrid} title="홈 화면 위젯" id="set-widget" />
      <div className={styles.stack}>
        <Row
          wrap
          title="위젯에 사진·메모 보이기"
          desc="다녀온 여행의 사진과 메모를 위젯에서 다시 보여 줘요. 홈 화면은 다른 사람도 볼 수 있으니, 숨기면 여행 이름·날짜와 사진 장수만 보여요. 이 기기에만 저장돼요."
        >
          <Segmented label="위젯에 사진·메모 보이기" items={OPTIONS} value={showPrivate ? 'on' : 'off'} onChange={(next) => writeWidgetShowPrivate(next === 'on')} />
        </Row>
      </div>
    </Card>
  );
}
