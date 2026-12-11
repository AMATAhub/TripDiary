import { Palette, ToggleRight } from 'lucide-react';
import { FEATURE_FLAGS, SKIN_LABEL, type Skin, UI_PARTS, resetParts, resolveFlag, resolveSkin, setAllSkins, setFlag, setSkin, usePartsChoice } from '@/parts';
import { Button, Card, CardHead, Note } from '@/ui';
import { Row, Segmented, Switch } from './parts';
import styles from './settings.module.css';

const SKIN_OPTIONS: readonly { value: Skin; label: string }[] = [
  { value: 'tripi', label: SKIN_LABEL.tripi },
  { value: 'classic', label: SKIN_LABEL.classic },
];

/**
 * 설정 › 디자인: 화면 조각마다 옛 디자인/새 디자인을 골라 끼우고, 새 UI에서 더한 작은 기능을 켜고 꺼요.
 * 목록은 src/parts/registry.ts 한 곳에서 와요. 고른 값은 이 기기에만 저장돼요.
 */
export function DesignTab() {
  const choice = usePartsChoice();
  return (
    <>
      <Card labelledBy="set-parts">
        <CardHead icon={Palette} title="화면 조각 디자인" id="set-parts" />
        <Note>조각마다 새 디자인과 옛 디자인 중 하나를 골라 끼워요. 고르면 바로 바뀌고 이 기기에만 저장돼요. 주소 끝에 ?ui=classic을 붙이면 그 탭에서만 전부 옛 디자인으로 볼 수 있어요.</Note>
        <div className={styles.stack}>
          {UI_PARTS.map((part) => (
            <Row key={part.id} wrap title={`${part.screen} · ${part.name}`} desc={`새: ${part.tripi} / 옛: ${part.classic}`}>
              <Segmented label={`${part.screen} ${part.name} 디자인`} items={SKIN_OPTIONS} value={resolveSkin(part.id, choice)} onChange={(next) => setSkin(part.id, next)} />
            </Row>
          ))}
        </div>
        <div className={styles.designActions}>
          <Button size="sm" onClick={() => setAllSkins('tripi')}>
            모두 새 디자인
          </Button>
          <Button size="sm" onClick={() => setAllSkins('classic')}>
            모두 옛 디자인
          </Button>
          <Button size="sm" variant="quiet" onClick={resetParts}>
            처음대로
          </Button>
        </div>
      </Card>
      <Card labelledBy="set-flags">
        <CardHead icon={ToggleRight} title="새 기능 켜고 끄기" id="set-flags" />
        <div className={styles.stack}>
          {FEATURE_FLAGS.map((flag) => (
            <Row key={flag.id} title={`${flag.screen} · ${flag.name}`} desc={flag.description}>
              <Switch label={`${flag.screen} ${flag.name}`} checked={resolveFlag(flag.id, choice)} onChange={(next) => setFlag(flag.id, next)} />
            </Row>
          ))}
        </div>
      </Card>
    </>
  );
}
