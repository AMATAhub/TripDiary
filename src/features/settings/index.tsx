import { useSearchParams } from 'react-router';
import { Bell, CircleHelp, Lock, ShieldCheck, UserRound } from 'lucide-react';
import { PageHeader, PillTabs, type TabItem } from '@/ui';
import { HelpTab } from './HelpTab';
import { NotificationsTab } from './NotificationsTab';
import { PermissionsTab } from './PermissionsTab';
import { ProfileTab } from './ProfileTab';
import { SecurityTab } from './SecurityTab';
import styles from './settings.module.css';

const TABS = [
  { value: 'profile', label: '프로필', icon: UserRound },
  { value: 'permissions', label: '권한', icon: Lock },
  { value: 'notifications', label: '알림함', icon: Bell },
  { value: 'security', label: '계정·보안', icon: ShieldCheck },
  { value: 'help', label: '도움말', icon: CircleHelp },
] as const satisfies readonly TabItem<string>[];

type TabId = (typeof TABS)[number]['value'];

function isTab(value: string | null): value is TabId {
  return TABS.some((tab) => tab.value === value);
}

const PANELS: Record<TabId, () => React.JSX.Element> = {
  profile: ProfileTab,
  permissions: PermissionsTab,
  notifications: NotificationsTab,
  security: SecurityTab,
  help: HelpTab,
};

/** 설정: 탭은 ?tab= 과 같이 움직여요 (잘못된 값은 프로필). */
export default function SettingsPage() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: TabId = isTab(raw) ? raw : 'profile';
  const Panel = PANELS[tab];

  return (
    <div className={styles.page}>
      <PageHeader title="설정" />
      <PillTabs
        label="설정 메뉴"
        className={styles.tabs}
        items={TABS.map(({ value, label }) => ({ value, label }))}
        value={tab}
        onChange={(next) => setParams({ tab: next }, { replace: true })}
      />
      <div role="tabpanel" aria-label={TABS.find((item) => item.value === tab)?.label} className={styles.panel} key={tab}>
        <Panel />
      </div>
    </div>
  );
}
