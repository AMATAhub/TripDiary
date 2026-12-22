import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  Bell,
  ChevronLeft,
  CircleHelp,
  Lock,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { Icon, PageHeader, PillTabs, cx, type TabItem } from "@/ui";
import { useFlag, useSkin } from "@/parts";
import { SettingsList } from "./SettingsList";
import { DesignTab } from "./DesignTab";
import { GeneralTab } from "./GeneralTab";
import { HelpTab } from "./HelpTab";
import { NotificationsTab } from "./NotificationsTab";
import { PermissionsTab } from "./PermissionsTab";
import { SecurityTab } from "./SecurityTab";
import styles from "./settings.module.css";

// 프로필은 독립 화면(/profile)으로 옮겼어요. 받은 알림은 /notifications, 여기에는 받는 규칙(알림 설정)만 있어요.
const TABS = [
  { value: "permissions", label: "권한", icon: Lock },
  { value: "notifications", label: "알림 설정", icon: Bell },
  { value: "general", label: "화면·데이터", icon: SlidersHorizontal },
  { value: "design", label: "디자인", icon: Palette },
  { value: "security", label: "계정·보안", icon: ShieldCheck },
  { value: "help", label: "도움말", icon: CircleHelp },
] as const satisfies readonly TabItem<string>[];

type TabId = (typeof TABS)[number]["value"];

function isTab(value: string | null): value is TabId {
  return TABS.some((tab) => tab.value === value);
}

const PANELS: Record<TabId, () => React.JSX.Element> = {
  permissions: PermissionsTab,
  notifications: NotificationsTab,
  general: GeneralTab,
  design: DesignTab,
  security: SecurityTab,
  help: HelpTab,
};

const WIDE_QUERY = "(min-width: 1100px)";

function useWide(): boolean {
  const [wide, setWide] = useState(() => globalThis.matchMedia?.(WIDE_QUERY).matches ?? false);
  useEffect(() => {
    const media = globalThis.matchMedia?.(WIDE_QUERY);
    if (!media) return undefined;
    const sync = () => setWide(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return wide;
}

/** (새 디자인, 넓은 화면) 왼쪽 세로 메뉴: 지금 어디를 보고 있는지 늘 보여요. 위·아래 화살표로 옮겨요 */
function SideTabs({ value, onChange }: { value: TabId; onChange: (next: TabId) => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((tab) => tab.value === value);
    // 세로 메뉴지만 좌우 방향키도 같이 받아요(가로 탭과 같은 손버릇)
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
    const next = event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : step ? (index + step + TABS.length) % TABS.length : -1;
    if (next < 0) return;
    event.preventDefault();
    const target = TABS[next];
    if (!target) return;
    // 선택은 주소(?tab=)를 거쳐 늦게 바뀌니, 포커스는 대상 탭에 바로 옮겨요
    listRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
    onChange(target.value);
  };
  return (
    <div className={styles.sideTabs} role="tablist" aria-label="설정 메뉴" aria-orientation="vertical" ref={listRef} onKeyDown={onKeyDown}>
      {TABS.map((tab) => {
        const active = tab.value === value;
        return (
          <button key={tab.value} type="button" role="tab" aria-selected={active} tabIndex={active ? 0 : -1} className={cx(styles.sideTab, active && styles.sideTabActive)} onClick={() => onChange(tab.value)}>
            <Icon icon={tab.icon} size={18} />
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

/** 설정: 탭은 ?tab= 과 같이 움직여요 (잘못된 값은 권한). 예전 ?tab=profile 은 라우터가 /profile 로 옮겨요(routes.tsx). */
export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab: TabId = isTab(raw) ? raw : "permissions";
  const Panel = PANELS[tab];

  const wide = useWide();
  const tripiNav = useSkin("settings.nav") === "tripi";
  const listOn = useFlag("settings.list");
  const side = tripiNav && wide;
  const overviewOn = useFlag("settings.overview");
  // 폰·태블릿 새 디자인(플래그 settings.list): 첫 화면은 묶음 목록, 줄을 누르면 그 설정만 보여요(← 설정으로 돌아가요)
  const list = tripiNav && listOn && !wide;
  const change = (next: string) => setParams({ tab: next }, { replace: true });
  const panel = (
    <div
      role="tabpanel"
      aria-label={TABS.find((item) => item.value === tab)?.label}
      className={cx(styles.panel, (tab === "general" || tab === "design") && styles.narrow)}
      key={tab}
    >
      <Panel />
      {/* 넓은 화면 첫 탭은 내용이 짧아 아래가 비어요 → 나머지 설정의 지금 값을 보여 주고 바로 가게 해요 */}
      {side && overviewOn && tab === "permissions" ? <SettingsList overview /> : null}
    </div>
  );

  if (list) {
    const label = TABS.find((item) => item.value === tab)?.label ?? "설정";
    return (
      <div className={styles.page}>
        {isTab(raw) ? (
          <>
            <header className={styles.listHead}>
              <Link to="/settings" className={styles.listBack} aria-label="설정 목록으로">
                <ChevronLeft size={22} strokeWidth={2} aria-hidden="true" />
              </Link>
              <h1 className={styles.listHeadTitle}>{label}</h1>
            </header>
            {panel}
          </>
        ) : (
          <>
            <PageHeader title="설정" />
            <SettingsList />
          </>
        )}
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <PageHeader title="설정" />
      {side ? (
        <div className={styles.sideLayout}>
          <SideTabs value={tab} onChange={change} />
          {panel}
        </div>
      ) : (
        <>
          <PillTabs label="설정 메뉴" className={styles.tabs} items={TABS.map(({ value, label }) => ({ value, label }))} value={tab} onChange={change} />
          {panel}
        </>
      )}
    </div>
  );
}
