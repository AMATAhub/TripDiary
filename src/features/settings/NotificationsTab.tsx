import { useCallback, useEffect } from "react";
import { Bell, Inbox, Lock, Moon } from "lucide-react";
import { useNow, usePreferences, useStore, useTrips } from "@/data/hooks";
import {
  DAYS_BEFORE_OPTIONS,
  daysBeforeLabel,
  isQuietNow,
} from "@/domain/notifications";
import type { PermissionState } from "@/domain/types";
import { selectHome } from "@/domain/trip";
import {
  Card,
  CardHead,
  Icon,
  LinkButton,
  Note,
  cx,
  useToast,
} from "@/ui";
import {
  queryPermission,
  requestPermission,
  watchPermission,
} from "./permissionsWeb";
import { Row, StateChip, Switch } from "./parts";
import { useFlag, useSkin } from "@/parts";
import { OffPreviewTripi } from "@/features/notifications/OffPreview";
import styles from "./settings.module.css";

/** 기기(브라우저) 알림 권한을 들어올 때와 브라우저 설정이 바뀔 때 읽어 와 기록해요. 묻지는 않아요. */
function useDevicePermission(): [
  PermissionState,
  (state: PermissionState) => void,
] {
  const store = useStore();
  const state = usePreferences().permissions.notifications;
  const record = useCallback(
    (next: PermissionState) => {
      if (store.getState().preferences.permissions.notifications === next)
        return;
      store.updatePreferences((p) => ({
        ...p,
        permissions: { ...p.permissions, notifications: next },
      }));
    },
    [store],
  );
  useEffect(() => {
    let alive = true;
    const refresh = () =>
      void queryPermission("notifications").then(
        (next) => alive && record(next),
      );
    refresh();
    const stop = watchPermission("notifications", refresh);
    return () => {
      alive = false;
      stop();
    };
  }, [record]);
  return [state, record];
}

/**
 * 앱 안 알림 받기 규칙. 스위치 하나로 켜고 끄고, 켰을 때만 상세 설정이 보여요.
 * 끄면 상세 설정은 접히지만 고른 값(며칠 전·하루 요약·방해 금지)은 그대로 남아서 다시 켜면 돌아와요.
 */
function PolicyCard({
  onPermission,
  permission,
}: {
  onPermission: (state: PermissionState) => void;
  permission: PermissionState;
}) {
  const preferences = usePreferences();
  const store = useStore();
  const toast = useToast();
  const trips = useTrips();
  const now = useNow();
  const settings = preferences.notifications;

  const update = (patch: Partial<typeof settings>) =>
    store.updatePreferences((p) => ({
      ...p,
      notifications: { ...p.notifications, ...patch },
    }));

  const toggleEnabled = async (enabled: boolean) => {
    update({ enabled });
    if (
      enabled &&
      store.getState().preferences.permissions.notifications === "unknown"
    ) {
      // 켜는 순간이 기기 알림 권한을 물을 때예요. 결과는 아래 "기기 알림" 줄과 권한 탭에 보여요.
      const result = await requestPermission("notifications");
      onPermission(result.state);
      if (result.state !== "granted")
        toast.show({
          message:
            "기기 알림은 허용되지 않았어요. 앱 안 알림 화면에서는 그대로 확인할 수 있어요.",
        });
    }
  };

  const toggleDay = (day: number) => {
    const has = settings.daysBefore.includes(day);
    const next = has
      ? settings.daysBefore.filter((d) => d !== day)
      : [...settings.daysBefore, day].sort((a, b) => b - a).slice(0, 5);
    update({ daysBefore: next });
  };

  const home = selectHome(trips, now);
  const focus = home.ongoing ?? home.next;
  const zone = focus?.timezone;
  const quietNow = zone ? isQuietNow(now, zone, settings) : false;

  return (
    <Card labelledBy="set-notif">
      <CardHead icon={Bell} title="여행 알림" id="set-notif" />
      <div className={styles.stack}>
        <Row
          title="여행 알림 받기"
          desc={
            settings.enabled
              ? "출발 전과 여행 중 알릴 내용을 알림 화면에 모아 드려요."
              : "꺼 두면 새 알림을 만들지 않아요. 고른 상세 설정은 그대로 남아 있어요."
          }
        >
          <Switch
            label="여행 알림 받기"
            checked={settings.enabled}
            controls="set-notif-details"
            onChange={(value) => void toggleEnabled(value)}
          />
        </Row>
        <div
          className={styles.stack}
          id="set-notif-details"
          hidden={!settings.enabled}
        >
          {settings.enabled ? (
            <>
              <hr className={styles.divider} />
              <div className={styles.stack}>
                <p className={styles.rowTitle}>출발 며칠 전에 알릴까요</p>
                <div
                  className={styles.chips}
                  role="group"
                  aria-label="출발 며칠 전 알림"
                >
                  {DAYS_BEFORE_OPTIONS.map((day) => (
                    <button
                      key={day}
                      type="button"
                      className={styles.toggleChip}
                      aria-pressed={settings.daysBefore.includes(day)}
                      onClick={() => toggleDay(day)}
                    >
                      {daysBeforeLabel(day)}
                    </button>
                  ))}
                </div>
              </div>
              <Row
                title="당일 일정 요약"
                desc="여행 중 아침에 오늘 첫 일정을 알려 줘요."
              >
                <Switch
                  label="당일 일정 요약"
                  checked={settings.dailyBriefing}
                  onChange={(dailyBriefing) => update({ dailyBriefing })}
                />
              </Row>
              <hr className={styles.divider} />
              <div className={styles.stack}>
                <p className={cx(styles.rowTitle, styles.titleIcon)}>
                  <Icon icon={Moon} size={14} />
                  방해 금지 시간
                </p>
                <div className={styles.twoCols}>
                  <label className={styles.rowText}>
                    <span className={styles.label}>시작</span>
                    <input
                      type="time"
                      className={styles.timeInput}
                      value={settings.quietStart}
                      onChange={(event) =>
                        event.target.value &&
                        update({ quietStart: event.target.value })
                      }
                    />
                  </label>
                  <label className={styles.rowText}>
                    <span className={styles.label}>끝</span>
                    <input
                      type="time"
                      className={styles.timeInput}
                      value={settings.quietEnd}
                      onChange={(event) =>
                        event.target.value &&
                        update({ quietEnd: event.target.value })
                      }
                    />
                  </label>
                </div>
                <p className={styles.desc}>
                  여행지의 현지 시각 기준이에요.
                  {focus && zone
                    ? ` 지금 ${focus.name}의 현지 시각은 방해 금지 시간${quietNow ? "이에요" : "이 아니에요"}.`
                    : ""}
                </p>
              </div>
            </>
          ) : null}
        </div>
        <Note>
          웹에서는 앱을 열었을 때 알림 화면에서 확인해요. 앱을 닫아 둔 동안
          기기로 알림을 보내지는 않아요.
        </Note>
        <div className={styles.actions}>
          <LinkButton to="/notifications" size="sm" icon={Inbox}>
            받은 알림 보기
          </LinkButton>
        </div>
        <DevicePermissionLine state={permission} />
      </div>
    </Card>
  );
}

/**
 * 기기(OS·브라우저) 알림 권한은 권한 탭 한 곳에서 다뤄요(소유자 결정 2026-12-10). 여기서는 상태 한 줄과 권한 탭 링크만 보여 줘요.
 * 앱 안 스위치와 따로 보여 줘야 스위치를 켰다고 허용된 것처럼 보이지 않아요.
 */
function DevicePermissionLine({ state }: { state: PermissionState }) {
  return (
    <div className={styles.stack} data-testid="set-notif-permission">
      <hr className={styles.divider} />
      <Row title="기기 알림" desc="휴대폰·브라우저가 정하는 권한이에요. 허용하거나 바꾸려면 권한에서 해요.">
        <StateChip state={state} />
      </Row>
      <div className={styles.actions}>
        <LinkButton to="/settings?tab=permissions" size="sm" icon={Lock}>
          권한에서 바꾸기
        </LinkButton>
      </div>
    </div>
  );
}

/** (새 디자인, 플래그 settings.notifPreview) 알림이 꺼져 있을 때: 알림 화면과 같은 예시 카드 + 받은 알림·기기 알림 줄 */
function OffCard({ permission }: { permission: PermissionState }) {
  return (
    <>
      <OffPreviewTripi inSettings />
      <Card labelledBy="set-notif-more">
        <h2 className="sr-only" id="set-notif-more">
          받은 알림과 기기 알림
        </h2>
        <div className={styles.stack}>
          <Note>웹에서는 앱을 열었을 때 알림 화면에서 확인해요. 앱을 닫아 둔 동안 기기로 알림을 보내지는 않아요.</Note>
          <div className={styles.actions}>
            <LinkButton to="/notifications" size="sm" icon={Inbox}>
              받은 알림 보기
            </LinkButton>
          </div>
          <DevicePermissionLine state={permission} />
        </div>
      </Card>
    </>
  );
}

export function NotificationsTab() {
  const [permission, record] = useDevicePermission();
  const enabled = usePreferences().notifications.enabled;
  const previewOn = useFlag("settings.notifPreview");
  const offSkin = useSkin("notifications.off");
  const preview = previewOn && offSkin === "tripi";
  if (preview && !enabled) return <OffCard permission={permission} />;
  return (
    <>
      <PolicyCard onPermission={record} permission={permission} />
    </>
  );
}
