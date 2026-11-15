import { useCallback, useEffect, useState } from "react";
import { Bell, Image as ImageIcon, MapPin } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { usePreferences, useStore } from "@/data/hooks";
import type { PermissionState } from "@/domain/types";
import { Button, Card, CardHead, LinkButton, Note, useToast } from "@/ui";
import {
  type PermissionKind,
  queryPermission,
  requestPermission,
  watchPermission,
} from "./permissionsWeb";
import { StateChip } from "./parts";
import { PhotoMatchCard } from "./PhotoMatchCard";
import styles from "./settings.module.css";

interface Spec {
  kind: PermissionKind;
  title: string;
  icon: LucideIcon;
  use: string;
  when: string;
  declined: string;
  action: string;
}

const SPECS: readonly Spec[] = [
  {
    kind: "location",
    title: "위치",
    icon: MapPin,
    use: "지금 있는 곳에서 가까운 장소를 찾고, 길찾기의 출발점을 정하는 데만 써요. 사진의 촬영 위치로는 쓰지 않아요.",
    when: "‘내 위치에서 출발’ 같은 버튼을 누르는 순간에만 물어봐요.",
    declined: "거절해도 장소를 검색하거나 지도에서 직접 골라 쓸 수 있어요.",
    action: "지금 위치 허용 요청",
  },
  {
    kind: "photos",
    title: "사진",
    icon: ImageIcon,
    use: "다이어리에 넣으려고 고른 사진만 읽어요. 촬영 시각과 위치로 알맞은 일정을 찾는 일은 이 기기 안에서만 해요.",
    when: "웹에서는 사진을 고를 때마다 파일 선택창이 열려요. 따로 허용을 묻지 않아요.",
    declined: "사진 없이도 메모와 방문 기록으로 여행을 남길 수 있어요.",
    action: "사진 고르러 가기",
  },
  {
    kind: "notifications",
    title: "알림",
    icon: Bell,
    use: "출발 전 알림과 오늘의 첫 일정을 기기 알림으로 받을 때 써요.",
    when: "설정 › 알림 설정에서 ‘여행 알림 받기’를 켜는 순간에 물어봐요.",
    declined: "거절해도 앱 안 알림 화면에서 같은 내용을 확인할 수 있어요.",
    action: "알림 허용 요청",
  },
];

function PermissionCard({
  spec,
  state,
  onResult,
}: {
  spec: Spec;
  state: PermissionState;
  onResult: (state: PermissionState) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const id = `perm-${spec.kind}`;

  const request = async () => {
    if (busy) return;
    setBusy(true);
    const result = await requestPermission(spec.kind);
    onResult(result.state);
    setBusy(false);
    if (result.state === "denied")
      toast.show({
        message: `${spec.title} 권한을 거절했어요. ${spec.declined}`,
      });
    else if (result.state === "granted")
      toast.show({ message: `${spec.title} 권한을 허용했어요.` });
    else if (result.message) toast.show({ message: result.message });
  };

  return (
    <Card labelledBy={id}>
      <CardHead
        icon={spec.icon}
        title={spec.title}
        id={id}
        right={<StateChip state={state} />}
      />
      <div className={styles.stack}>
        <div className={styles.rowText}>
          <p className={styles.label}>어디에 써요</p>
          <p className={styles.desc}>{spec.use}</p>
        </div>
        <div className={styles.rowText}>
          <p className={styles.label}>언제 물어봐요</p>
          <p className={styles.desc}>{spec.when}</p>
        </div>
        <div className={styles.rowText}>
          <p className={styles.label}>거절하면</p>
          <p className={styles.desc}>{spec.declined}</p>
        </div>
        {state === "denied" ? (
          <Note tone="warn">
            브라우저가 이미 거절했어요. 주소창 왼쪽의 사이트 설정에서 바꿀 수
            있어요.
          </Note>
        ) : null}
        {state === "unsupported" ? (
          <Note>
            이 기기의 브라우저에서는 쓸 수 없어요. 앱은 계속 쓸 수 있어요.
          </Note>
        ) : null}
        <div className={styles.actions}>
          {spec.kind === "photos" ? (
            <LinkButton to="/diary" variant="primary">
              {spec.action}
            </LinkButton>
          ) : (
            <Button
              variant="primary"
              onClick={() => void request()}
              disabled={busy || state === "unsupported" || state === "granted"}
            >
              {busy
                ? "확인 중…"
                : state === "granted"
                  ? "허용돼 있어요"
                  : spec.action}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

export function PermissionsTab() {
  const store = useStore();
  const permissions = usePreferences().permissions;

  const record = useCallback(
    (kind: PermissionKind, state: PermissionState) => {
      if (store.getState().preferences.permissions[kind] === state) return;
      store.updatePreferences((p) => ({
        ...p,
        permissions: { ...p.permissions, [kind]: state },
      }));
    },
    [store],
  );

  // 들어올 때와 브라우저 설정이 바뀔 때 현재 상태를 읽어 와요 (묻지는 않아요)
  useEffect(() => {
    let alive = true;
    const refresh = (kind: PermissionKind) =>
      void queryPermission(kind).then((state) => alive && record(kind, state));
    const kinds: PermissionKind[] = ["location", "photos", "notifications"];
    kinds.forEach(refresh);
    const stops = kinds.map((kind) =>
      watchPermission(kind, () => refresh(kind)),
    );
    return () => {
      alive = false;
      stops.forEach((stop) => stop());
    };
  }, [record]);

  return (
    <>
      <div className={styles.span2}>
        <Note>
          필요한 순간에만 물어보고, 거절해도 기록과 일정은 모두 쓸 수 있어요.
        </Note>
      </div>
      {SPECS.map((spec) => (
        <PermissionCard
          key={spec.kind}
          spec={spec}
          state={permissions[spec.kind]}
          onResult={(state) => record(spec.kind, state)}
        />
      ))}
      <PhotoMatchCard />
    </>
  );
}
