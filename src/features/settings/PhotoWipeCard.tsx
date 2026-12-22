import { useEffect, useRef, useState } from "react";
import { ImageOff } from "lucide-react";
import { useAppState, useStore } from "@/data/hooks";
import { usePhotoSyncStatus } from "@/data/supabase/photoSyncState";
import { PROFILE_PHOTO_TRIP_ID } from "@/domain/types";
import { inNativeWebView } from "@/platform/native/bridge";
import { AppBackupNote } from "./BackupCard";
import { downloadPhotoBackupOf } from "./backupBridge";
import { Button, Dialog, Note, useToast } from "@/ui";
import { Row } from "./parts";
import styles from "./settings.module.css";

/**
 * 앱에 저장한 사진(IndexedDB에 재인코딩해 둔 사본) 전부 지우기. 되돌릴 수 없어서 확인창을 거쳐요.
 * 여행·장소·일정·감상은 그대로 두고, 지운 사진을 가리키던 대표 사진(커버)만 비워요. 기기에 있는 원본 사진은 지워지지 않아요.
 */
export function PhotoWipeRow() {
  const store = useStore();
  const toast = useToast();
  const state = useAppState();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<"" | "zip" | "wipe">("");
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const inApp = inNativeWebView();
  const { active } = usePhotoSyncStatus();
  const count = state.photos.length;
  const profileCount = state.photos.filter(
    (photo) => photo.tripId === PROFILE_PHOTO_TRIP_ID,
  ).length;

  useEffect(() => () => abortRef.current?.abort(), []);

  const close = () => {
    if (busy === "wipe") return;
    abortRef.current?.abort();
    setOpen(false);
    setError("");
  };

  const downloadZip = async () => {
    if (busy) return;
    setBusy("zip");
    setError("");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await downloadPhotoBackupOf(store, () => undefined, controller.signal);
      toast.show({
        message:
          "사진까지 담은 백업(ZIP)을 내려받았어요. 개인 기록이 들어 있으니 보관할 곳을 확인해 주세요.",
      });
    } catch {
      if (!controller.signal.aborted)
        setError("사진 백업을 만들지 못했어요. 사진은 그대로예요.");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy("");
    }
  };

  const wipe = async () => {
    if (busy) return;
    setBusy("wipe");
    setError("");
    try {
      await store.flush();
      const ids = store.getState().photos.map((photo) => photo.id);
      const gone = new Set(ids);
      const dead = (ref: string | undefined) =>
        !!ref && ref.startsWith("photo:") && gone.has(ref.slice(6));
      // 지울 사진을 가리키던 대표 사진은 먼저 비워요 (여행 자체는 그대로).
      for (const trip of store.getState().trips) {
        const touches =
          dead(trip.cover) ||
          dead(trip.lodging?.image) ||
          trip.places.some((place) => dead(place.image));
        if (!touches) continue;
        store.updateTrip(trip.id, (current) => ({
          ...current,
          cover: dead(current.cover) ? undefined : current.cover,
          lodging:
            current.lodging && dead(current.lodging.image)
              ? { ...current.lodging, image: undefined }
              : current.lodging,
          places: current.places.map((place) =>
            dead(place.image) ? { ...place, image: undefined } : place,
          ),
        }));
      }
      if (dead(store.getState().preferences.avatar))
        store.updatePreferences((p) => ({ ...p, avatar: undefined }));
      store.removePhotos(ids, 0);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await store.flush();
      const left = store.getState().photos.length;
      if (left > 0) {
        setError(
          `사진 ${left}장을 지우지 못했어요. 지우지 못한 사진은 그대로예요.`,
        );
        return;
      }
      setOpen(false);
      toast.show({
        message: `앱에 저장한 사진 ${ids.length}장을 지웠어요. 여행 기록은 그대로예요.`,
      });
    } catch {
      setError("사진을 지우지 못했어요. 사진과 여행 기록은 그대로예요.");
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <Row
        wrap
        title="앱에 저장한 사진"
        desc={`${count === 0 ? "지울 사진이 없어요. " : `지금 ${count}장. `}다이어리에 가져온 사진은 이 기기의 앱 저장소에 작게 줄여서 저장돼요. 모두 지워도 여행·일정·감상은 그대로예요. 되돌릴 수 없어요.`}
      >
        <Button
          variant="danger"
          icon={ImageOff}
          onClick={() => setOpen(true)}
          disabled={count === 0}
        >
          앱에 저장한 사진 모두 지우기
        </Button>
      </Row>
      <Dialog
        open={open}
        onClose={close}
        title="앱에 저장한 사진을 모두 지울까요?"
        actions={
          <>
            <Button onClick={close} disabled={busy === "wipe"}>
              취소
            </Button>
            <Button
              variant="danger"
              onClick={() => void wipe()}
              disabled={busy !== "" || count === 0}
            >
              {busy === "wipe" ? "지우는 중…" : `사진 ${count}장 모두 지우기`}
            </Button>
          </>
        }
      >
        <div className={styles.stack}>
          <p>
            이 기기의 앱에 저장한 사진 {count}장
            {profileCount > 0 ? ` (프로필 사진 ${profileCount}장 포함)` : ""}이
            지워지고 되돌릴 수 없어요.
          </p>
          <ul className={styles.dialogList}>
            <li>여행·장소·일정·방문 기록·감상 노트는 그대로 남아요.</li>
            <li>지운 사진을 대표 사진으로 쓰던 곳은 기본 그림으로 바뀌어요.</li>
            {active ? <li>계정에 저장한 사진도 함께 지워져서, 다른 기기의 다이어리에서도 사라져요.</li> : null}
            <li>휴대폰·컴퓨터에 있는 원본 사진은 지워지지 않아요.</li>
          </ul>
          {inApp ? (
            <AppBackupNote />
          ) : (
          <>
          <p className={styles.desc}>
            먼저 사진까지 함께 내려받아 두면 나중에 다시 가져와서 사진을 되살릴
            수 있어요.
          </p>
          <div className={styles.actions}>
            <Button
              size="sm"
              onClick={() => void downloadZip()}
              disabled={busy !== ""}
            >
              {busy === "zip" ? "백업 만드는 중…" : "사진까지 함께 내려받기"}
            </Button>
          </div>
          </>
          )}
          {error ? <Note tone="error">{error}</Note> : null}
        </div>
      </Dialog>
    </>
  );
}
