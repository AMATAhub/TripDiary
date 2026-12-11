import { useSearchParams } from "react-router";
import {
  Bell,
  CircleHelp,
  Lock,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { PageHeader, PillTabs, cx, type TabItem } from "@/ui";
import { DesignTab } from "./DesignTab";
import { GeneralTab } from "./GeneralTab";
import { SettingsHead } from "./Head";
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

/** 설정: 탭은 ?tab= 과 같이 움직여요 (잘못된 값은 권한). 예전 ?tab=profile 은 라우터가 /profile 로 옮겨요(routes.tsx). */
export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab: TabId = isTab(raw) ? raw : "permissions";
  const Panel = PANELS[tab];

  return (
    <div className={styles.page}>
      <PageHeader title="설정" />
      <SettingsHead />
      <PillTabs
        label="설정 메뉴"
        className={styles.tabs}
        items={TABS.map(({ value, label }) => ({ value, label }))}
        value={tab}
        onChange={(next) => setParams({ tab: next }, { replace: true })}
      />
      <div
        role="tabpanel"
        aria-label={TABS.find((item) => item.value === tab)?.label}
        className={cx(styles.panel, (tab === "general" || tab === "design") && styles.narrow)}
        key={tab}
      >
        <Panel />
      </div>
    </div>
  );
}
