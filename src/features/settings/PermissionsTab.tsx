import { useCallback, useEffect, useState } from 'react';
import { Bell, Check, ChevronRight, Hand, Image as ImageIcon, Inbox, Info, LayoutGrid, Lock, MapPin, PlaneTakeoff, RefreshCw, Search, Settings, ShieldCheck, Smartphone, Target } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { usePreferences, useStore } from '@/data/hooks';
import type { PermissionState } from '@/domain/types';
import { CameraCheckButton } from '@/features/photocheck/CameraCheckEntry';
import { getNativeApp } from '@/platform/native/bridge';
import { Button, Card, Icon, IconButton, LinkButton, StatusPill, type StatusTone, cx, useToast } from '@/ui';
import { type PermissionKind, queryPermission, requestPermission, watchPermission } from './permissionsWeb';
import { StateChip } from './parts';
import { useFlag, useSkin } from '@/parts';
import { PhotoMatchCard } from './PhotoMatchCard';
import styles from './settings.module.css';

interface Spec {
  kind: PermissionKind;
  title: string;
  icon: LucideIcon;
  /** (새 디자인) 이름 아래 한 줄 설명 */
  summary: string;
  /** ⓘ를 누르면 펼쳐지는 아이콘 짧은 줄 (긴 문단 대신) */
  points: readonly { icon: LucideIcon; text: string }[];
  /** 거절했을 때 토스트에 붙이는 한 줄 */
  declined: string;
  action: string;
}

const SPECS: readonly Spec[] = [
  {
    kind: 'location',
    title: '위치',
    icon: MapPin,
    summary: '여행 중 지금 있는 곳 보여 주기',
    points: [
      { icon: Target, text: '가까운 장소·길찾기 출발점' },
      { icon: Hand, text: '‘내 위치에서 출발’을 누를 때만' },
      { icon: Search, text: '꺼져 있어도 검색으로 골라요' },
    ],
    declined: '거절해도 장소를 검색하거나 지도에서 직접 골라 쓸 수 있어요.',
    action: '지금 위치 허용 요청',
  },
  {
    kind: 'photos',
    title: '사진',
    icon: ImageIcon,
    summary: '사진으로 여행 만들기',
    points: [
      { icon: ImageIcon, text: '고른 사진만 읽어요' },
      { icon: Smartphone, text: '시각·위치는 이 기기 안에서만' },
    ],
    declined: '사진 없이도 메모와 방문 기록으로 여행을 남길 수 있어요.',
    action: '사진 고르러 가기',
  },
  {
    kind: 'notifications',
    title: '알림',
    icon: Bell,
    summary: '출발 전·여행 중 알림',
    points: [
      { icon: PlaneTakeoff, text: '출발 전·오늘 첫 일정' },
      { icon: Inbox, text: '꺼도 앱 안 알림에서 봐요' },
    ],
    declined: '거절해도 앱 안 알림 화면에서 같은 내용을 확인할 수 있어요.',
    action: '알림 허용 요청',
  },
];

/** (새 디자인) 오른쪽 상태 알약: 한 단어로. 색만으로 구분하지 않게 글자도 달라요 */
const TRIPI_STATE: Record<PermissionState, { label: string; tone: StatusTone }> = {
  granted: { label: '허용', tone: 'lime' },
  denied: { label: '꺼짐', tone: 'warn' },
  unknown: { label: '묻기 전', tone: 'chip' },
  unsupported: { label: '지원 안 함', tone: 'chip' },
};

interface FixStep {
  icon: LucideIcon;
  label: string;
}

/** 이미 거절된 권한을 다시 켜는 길. 브라우저는 주소창 왼쪽 사이트 설정, 앱은 휴대폰 설정이에요. */
function fixSteps(spec: Pick<Spec, 'kind' | 'title' | 'icon'>): FixStep[] {
  const app = getNativeApp();
  if (app?.platform === 'ios') {
    return [
      { icon: Settings, label: '설정' },
      { icon: Smartphone, label: 'TripDiary' },
      { icon: spec.icon, label: spec.title },
    ];
  }
  if (app?.platform === 'android') {
    return [
      { icon: Settings, label: '설정' },
      { icon: LayoutGrid, label: '앱' },
      { icon: Smartphone, label: 'TripDiary' },
      spec.kind === 'notifications' ? { icon: Bell, label: '알림' } : { icon: ShieldCheck, label: '권한' },
    ];
  }
  return [
    { icon: Lock, label: '사이트 설정' },
    { icon: spec.icon, label: spec.title },
    { icon: Check, label: '허용' },
  ];
}

function FixSteps({ steps }: { steps: FixStep[] }) {
  return (
    <ol className={styles.fixSteps} aria-label="허용하는 방법">
      {steps.map((step, index) => (
        <li key={step.label} className={styles.fixStep}>
          {index > 0 ? (
            <span className={styles.fixArrow} aria-hidden="true">
              <Icon icon={ChevronRight} size={14} />
            </span>
          ) : null}
          <span className={styles.fixChip}>
            <Icon icon={step.icon} size={14} />
            {step.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * 권한 한 줄 (docs/design/settings-permissions.md 4장). 머리 줄 = 아이콘 · 이름 · 상태 칩 · ⓘ (최소 64px, 부제 없음).
 * 줄 아래에는 상태에 따라 ① ⓘ 짧은 줄 ② 거절 시 단계 칩 ③ 버튼 순서로만 붙어요.
 * 허용됨·지원 안 함은 칩이 말해 주니 머리 줄만 남아요.
 * 새 디자인(settings.nav tripi)은 한 줄 목록이고, 줄을 눌러 펼쳐야 위 내용이 보여요(aria-expanded).
 */
function PermissionRow({ spec, state, onResult, onRecheck }: { spec: Spec; state: PermissionState; onResult: (state: PermissionState) => void; onRecheck: () => Promise<PermissionState> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const id = `perm-${spec.kind}`;
  const moreId = `${id}-more`;
  const moreLabel = `${spec.title} 자세히`;

  const request = async () => {
    if (busy) return;
    setBusy(true);
    const result = await requestPermission(spec.kind);
    onResult(result.state);
    setBusy(false);
    if (result.state === 'denied') toast.show({ message: `${spec.title} 권한을 거절했어요. ${spec.declined}` });
    else if (result.state === 'granted') toast.show({ message: `${spec.title} 권한을 허용했어요.` });
    else if (result.message) toast.show({ message: result.message });
  };

  // 거절된 뒤에는 브라우저·휴대폰이 다시 묻지 않아요. 설정에서 바꾸고 돌아와 상태만 다시 읽어요.
  const recheck = async () => {
    if (busy) return;
    setBusy(true);
    const next = await onRecheck();
    setBusy(false);
    if (next === 'granted') toast.show({ message: `${spec.title} 권한을 허용했어요.` });
    else if (next === 'denied') toast.show({ message: '아직 꺼져 있어요.' });
  };
  const photos = spec.kind === 'photos';
  const denied = state === 'denied' && !photos;
  const ask = state === 'unknown' && !photos;
  const hasBody = open || denied || ask || photos;
  // 새 디자인: 권한 요청은 흰 버튼(분홍은 백업처럼 꼭 할 일에만). 기능 settings.quietButtons
  const quietOn = useFlag('settings.quietButtons');
  const tripi = useSkin('settings.nav') === 'tripi';
  const actionVariant = quietOn && tripi ? 'ghost' : 'primary';
  // 새 디자인에서 할 일이 있으면(아직 묻기 전·사진) 버튼을 줄 오른쪽에 바로 둬요. 기능 settings.rowAction (PR #43)
  const rowActionOn = useFlag('settings.rowAction');
  const rowAction = tripi && rowActionOn && (photos || ask);

  const points = (hidden: boolean, listId?: string) => (
    <ul className={styles.points} id={listId} aria-label={moreLabel} hidden={hidden}>
      {spec.points.map((point) => (
        <li key={point.text}>
          <Icon icon={point.icon} size={15} />
          {point.text}
        </li>
      ))}
    </ul>
  );
  const fix = denied ? <FixSteps steps={fixSteps(spec)} /> : null;
  const actions = photos ? (
    <div className={styles.actions}>
      <LinkButton to="/diary" variant={actionVariant}>
        {spec.action}
      </LinkButton>
      <CameraCheckButton />
    </div>
  ) : denied ? (
    <div className={styles.actions}>
      <Button icon={RefreshCw} onClick={() => void recheck()} disabled={busy}>
        {busy ? '확인 중…' : '다시 확인'}
      </Button>
    </div>
  ) : ask ? (
    <div className={styles.actions}>
      <Button variant={actionVariant} onClick={() => void request()} disabled={busy}>
        {busy ? '확인 중…' : spec.action}
      </Button>
    </div>
  ) : null;

  if (tripi) {
    // 새 디자인(조각 settings.nav): 한 줄 = 아이콘 · 이름과 한 줄 설명 · 상태 알약 · ›. 줄 어디를 눌러도 펼쳐져
    // ⓘ 짧은 줄 → 거절 시 단계 칩 → 버튼(허용 요청·사진 고르러 가기·카메라 확인하기)이 보여요.
    const pill = TRIPI_STATE[state];
    return (
      <section className={cx(styles.permRow, styles.permRowTripi)} aria-labelledby={id}>
        <div className={styles.permLine}>
          <span className={styles.permLineIcon} aria-hidden="true">
            <Icon icon={spec.icon} size={18} />
          </span>
          <div className={styles.permLineText}>
            <h3 className={styles.permLineName} id={id}>
              {spec.title}
            </h3>
            <p className={styles.permLineSub}>{spec.summary}</p>
          </div>
          {rowAction && photos ? (
            <LinkButton to="/diary" size="sm" variant={actionVariant} className={styles.permRowAction} ariaLabel={spec.action}>
              고르러 가기
            </LinkButton>
          ) : rowAction ? (
            <Button size="sm" variant={actionVariant} className={styles.permRowAction} aria-label={spec.action} onClick={() => void request()} disabled={busy}>
              {busy ? '확인 중…' : '허용 요청'}
            </Button>
          ) : (
            <StatusPill tone={pill.tone} className={styles.permPill}>
              {pill.label}
            </StatusPill>
          )}
          <button type="button" className={styles.permToggle} aria-label={moreLabel} aria-expanded={open} aria-controls={moreId} onClick={() => setOpen((v) => !v)}>
            <Icon icon={ChevronRight} size={16} />
          </button>
        </div>
        {/* 접혀 있어도 그려 두고 hidden으로 숨겨요(aria-controls가 있는 id를 가리키게) */}
        <div className={cx(styles.permBody, styles.permBodyTripi)} id={moreId} hidden={!open}>
          {points(false)}
          {fix}
          {rowAction ? (
            photos ? (
              <div className={styles.actions}>
                <CameraCheckButton />
              </div>
            ) : null
          ) : (
            actions
          )}
        </div>
      </section>
    );
  }

  return (
    <section className={styles.permRow} aria-labelledby={id}>
      <div className={styles.permHead}>
        <span className={styles.permIcon} aria-hidden="true">
          <Icon icon={spec.icon} size={20} />
        </span>
        <div className={styles.permNameRow}>
          <h2 className={styles.permName} id={id}>
            {spec.title}
          </h2>
          <StateChip state={state} />
        </div>
        <IconButton icon={Info} label={moreLabel} variant="bare" className={styles.infoButton} aria-expanded={open} aria-controls={moreId} onClick={() => setOpen((v) => !v)} />
      </div>
      <div className={styles.permBody} hidden={!hasBody}>
        {/* 접혀 있어도 그려 두고 hidden으로 숨겨요(aria-controls가 있는 id를 가리키게) */}
        {points(!open, moreId)}
        {fix}
        {actions}
      </div>
    </section>
  );
}

export function PermissionsTab() {
  const store = useStore();
  const tripi = useSkin('settings.nav') === 'tripi';
  const permissions = usePreferences().permissions;
  // 줄에 버튼을 두면 순서는 위치 · 알림 · 사진 (물어보는 권한 먼저, 사진은 고르는 행동이라 마지막)
  const rowActionOn = useFlag('settings.rowAction');
  const specs = tripi && rowActionOn ? [...SPECS].sort((a, b) => Number(a.kind === 'photos') - Number(b.kind === 'photos')) : SPECS;

  const record = useCallback(
    (kind: PermissionKind, state: PermissionState) => {
      if (store.getState().preferences.permissions[kind] === state) return;
      store.updatePreferences((p) => ({ ...p, permissions: { ...p.permissions, [kind]: state } }));
    },
    [store],
  );

  // 들어올 때와 브라우저 설정이 바뀔 때 현재 상태를 읽어 와요 (묻지는 않아요)
  useEffect(() => {
    let alive = true;
    const refresh = (kind: PermissionKind) => void queryPermission(kind).then((state) => alive && record(kind, state));
    const kinds: PermissionKind[] = ['location', 'photos', 'notifications'];
    kinds.forEach(refresh);
    const stops = kinds.map((kind) => watchPermission(kind, () => refresh(kind)));
    return () => {
      alive = false;
      stops.forEach((stop) => stop());
    };
  }, [record]);

  const list = (
    // 세 권한은 카드 하나 안의 큰 줄 목록이에요. 맨 위 안내 문장은 두지 않아요(설명은 줄마다 ⓘ)
    <Card as="div" flush className={cx(styles.permList, tripi && styles.permListTripi)}>
      {specs.map((spec) => (
        <PermissionRow
          key={spec.kind}
          spec={spec}
          state={permissions[spec.kind]}
          onResult={(state) => record(spec.kind, state)}
          onRecheck={async () => {
            const state = await queryPermission(spec.kind);
            record(spec.kind, state);
            return state;
          }}
        />
      ))}
    </Card>
  );

  return (
    <>
      {tripi ? (
        // 새 디자인(조각 settings.nav): "권한" 소제목 아래 한 카드
        <div className={styles.permSection}>
          <h2 className={styles.permSectionLabel}>권한</h2>
          {list}
        </div>
      ) : (
        list
      )}
      <PhotoMatchCard />
    </>
  );
}
