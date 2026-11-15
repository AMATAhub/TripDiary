/**
 * 설정 > 계정·보안의 "기록 백업" 카드.
 * - 기록 내려받기(JSON): 기록만. 사진 파일은 들어가지 않는다고 카드와 토스트에서 말해요(P27-나).
 * - 사진까지 함께 내려받기(ZIP): 시작 전에 예상 크기를 보여 주고, 담는 동안 "사진 n / m장 담는 중".
 * - 기록 가져오기: JSON·ZIP 모두. 미리보기 → 가져오기, ZIP이면 "사진 n / m장 되살리는 중".
 */
import { type DragEvent, useEffect, useRef, useState } from "react";
import {
  Download,
  FileArchive,
  ShieldCheck,
  Square,
  Upload,
} from "lucide-react";
import { usePhotos, usePreferences, useStore, useTrips } from "@/data/hooks";
import { Button, Card, CardHead, Icon, LinkButton, Note, useToast } from "@/ui";
import {
  type ApplyResult,
  type ArchiveProgress,
  BACKUP_MESSAGES,
  MAX_BACKUP_BYTES,
  MAX_BACKUP_ZIP_BYTES,
  type ParsedBackupOk,
  type ZipEstimate,
  ZipError,
  applyBackup,
  downloadBackupOf,
  downloadPhotoBackupOf,
  estimatePhotoBackup,
  formatBytes,
  parseBackupFile,
} from "./backupBridge";
import styles from "./settings.module.css";
import own from "./BackupCard.module.css";

type ImportState =
  | { step: "idle" }
  | { step: "reading" }
  | { step: "preview"; parsed: ParsedBackupOk }
  | {
      step: "applying";
      parsed: ParsedBackupOk;
      progress: ArchiveProgress | null;
    }
  | { step: "done"; result: ApplyResult };

type ZipState =
  | { step: "idle" }
  | { step: "building"; progress: ArchiveProgress };

function ProgressLine({
  progress,
  verb,
}: {
  progress: ArchiveProgress;
  verb: string;
}) {
  const percent =
    progress.total > 0
      ? Math.round((progress.done / progress.total) * 100)
      : 100;
  return (
    <div className={own.progress}>
      <progress
        className={own.bar}
        max={Math.max(1, progress.total)}
        value={progress.done}
        aria-label={`사진 ${verb} 진행률 ${percent}%`}
      />
      <p className={styles.desc} aria-live="polite">
        사진 {progress.done} / {progress.total}장 {verb} 중
      </p>
    </div>
  );
}

function estimateLine(estimate: ZipEstimate | null, failed: boolean): string {
  if (failed)
    return "예상 크기를 계산하지 못했어요. 그래도 내려받을 수 있어요.";
  if (!estimate) return "예상 크기를 계산하는 중이에요…";
  const size = `예상 크기 약 ${formatBytes(estimate.bytes)}`;
  if (estimate.overLimit) return `${size} · 2GB를 넘어서 만들 수 없어요.`;
  if (estimate.photos === 0) return `담을 사진이 없어요 · ${size}`;
  const missing = estimate.photos - estimate.withFile;
  return `사진 ${estimate.withFile}장 · ${size}${missing > 0 ? ` · ${missing}장은 이 기기에 파일이 없어 정보만 담아요` : ""}`;
}

export function BackupCard() {
  const store = useStore();
  const toast = useToast();
  const photos = usePhotos();
  const trips = useTrips();
  const avatar = usePreferences().avatar;
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [state, setState] = useState<ImportState>({ step: "idle" });
  const [zip, setZip] = useState<ZipState>({ step: "idle" });
  const [estimate, setEstimate] = useState<ZipEstimate | null>(null);
  const [estimateFailed, setEstimateFailed] = useState(false);
  const [error, setError] = useState("");
  const [exportError, setExportError] = useState("");
  const [dragging, setDragging] = useState(false);
  const jsonMb = Math.round(MAX_BACKUP_BYTES / (1024 * 1024));
  const zipGb = Math.round(MAX_BACKUP_ZIP_BYTES / (1024 * 1024 * 1024));

  // 예상 크기: 사진·여행이 바뀔 때마다 다시 셈해요 (사진 파일 크기만 보고 내용은 읽지 않아요).
  // 가져오기 중에는 사진이 한 장씩 늘어나서, 잠깐 멈춘 뒤에 한 번만 셈해요.
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setEstimateFailed(false);
      estimatePhotoBackup(store, controller.signal).then(
        (next) => {
          if (!controller.signal.aborted) setEstimate(next);
        },
        () => {
          if (!controller.signal.aborted) setEstimateFailed(true);
        },
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [store, photos, trips, avatar]);

  // 화면을 떠나면 만들던 ZIP은 멈춰요 (나중에 갑자기 내려받기가 뜨지 않게).
  useEffect(() => () => abortRef.current?.abort(), []);

  const download = () => {
    try {
      downloadBackupOf(store.getState());
      toast.show({
        message:
          "기록 파일(JSON)을 내려받았어요. 사진 파일은 들어 있지 않아요. 사진까지 보관하려면 ‘사진까지 함께 내려받기’를 써 주세요.",
      });
    } catch {
      toast.error("기록 파일을 만들지 못했어요. 기록은 그대로예요.");
    }
  };

  const downloadZip = async () => {
    if (zip.step === "building") return;
    setExportError("");
    const controller = new AbortController();
    abortRef.current = controller;
    setZip({
      step: "building",
      progress: { done: 0, total: estimate?.photos ?? 0 },
    });
    try {
      const summary = await downloadPhotoBackupOf(
        store,
        (progress) => setZip({ step: "building", progress }),
        controller.signal,
      );
      const missing =
        summary.photosWithoutFile > 0
          ? ` 사진 ${summary.photosWithoutFile}장은 이 기기에 파일이 없어 정보만 담았어요.`
          : "";
      toast.show({
        message: `사진 ${summary.photoFiles}장까지 담은 백업(ZIP, ${formatBytes(summary.bytes)})을 내려받았어요. 개인 기록이 들어 있으니 보관할 곳을 확인해 주세요.${missing}`,
      });
    } catch (caught) {
      if (controller.signal.aborted)
        toast.show({
          message: "사진 백업 만들기를 멈췄어요. 기록은 그대로예요.",
        });
      else
        setExportError(
          caught instanceof ZipError && caught.code === "too-large"
            ? BACKUP_MESSAGES.zipExportTooLarge
            : BACKUP_MESSAGES.zipExportFailed,
        );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setZip({ step: "idle" });
    }
  };

  const pick = async (file: File | undefined) => {
    if (!file || state.step === "reading" || state.step === "applying") return;
    setError("");
    setState({ step: "reading" });
    try {
      const parsed = await parseBackupFile(file);
      if (parsed.ok) {
        setState({ step: "preview", parsed });
      } else {
        setState({ step: "idle" });
        setError(parsed.message);
      }
    } catch {
      setState({ step: "idle" });
      setError("파일을 읽지 못했어요. 지금 기록은 그대로예요.");
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const apply = async () => {
    if (state.step !== "preview") return;
    const { parsed } = state;
    setState({ step: "applying", parsed, progress: null });
    try {
      const result = await applyBackup(store, parsed, "append", {
        onProgress: (progress) =>
          setState({ step: "applying", parsed, progress }),
      });
      if (result.ok) setState({ step: "done", result });
      else {
        setState({ step: "preview", parsed });
        setError(result.message);
      }
    } catch {
      setState({ step: "preview", parsed });
      setError("가져오지 못했어요. 지금 기록은 그대로예요.");
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void pick(event.dataTransfer.files[0]);
  };

  const busy = state.step === "reading" || state.step === "applying";
  const building = zip.step === "building";
  const preview =
    state.step === "preview" || state.step === "applying" ? state.parsed : null;
  const isZip = preview?.container === "zip";

  return (
    <Card labelledBy="set-backup" className={styles.span2}>
      <CardHead icon={ShieldCheck} title="기록 백업" id="set-backup" />
      <div className={styles.panel}>
        <div className={styles.stack}>
          <div className={styles.stack}>
            <p className={styles.rowTitle}>기록 내려받기</p>
            <p className={styles.desc}>
              여행·장소·일정·방문 기록·메모와 사진 정보를 JSON 파일 하나로
              보관해요. <strong>사진 파일은 들어가지 않아요.</strong> 사진까지
              보관하려면 아래 ‘사진까지 함께 내려받기’를 써 주세요.
            </p>
            <div className={styles.actions}>
              <Button variant="primary" icon={Download} onClick={download}>
                기록 내려받기
              </Button>
            </div>
          </div>
          <hr className={styles.divider} />
          <div className={styles.stack}>
            <p className={styles.rowTitle}>사진까지 함께 내려받기</p>
            <p className={styles.desc}>
              기록과 다이어리 사진 파일을 ZIP 파일 하나로 보관해요. 브라우저
              데이터를 지우거나 기기를 바꿔도 사진까지 되살릴 수 있어요.
              숙소·메모 같은 개인 기록이 들어 있으니 보관할 곳을 확인해 주세요.
            </p>
            <p className={own.estimate} id="set-backup-estimate">
              <Icon icon={FileArchive} size={15} />
              <span>{estimateLine(estimate, estimateFailed)}</span>
            </p>
            {building ? (
              <ProgressLine progress={zip.progress} verb="담는" />
            ) : null}
            <div className={styles.actions}>
              <Button
                icon={Download}
                onClick={() => void downloadZip()}
                disabled={building || !!estimate?.overLimit}
                aria-describedby="set-backup-estimate"
              >
                {building ? "담는 중…" : "사진까지 함께 내려받기"}
              </Button>
              {building ? (
                <Button
                  variant="quiet"
                  icon={Square}
                  onClick={() => abortRef.current?.abort()}
                >
                  멈추기
                </Button>
              ) : null}
            </div>
            {exportError ? <Note tone="error">{exportError}</Note> : null}
          </div>
        </div>
        <div className={styles.stack}>
          <p className={styles.rowTitle}>기록 가져오기</p>
          <input
            ref={inputRef}
            type="file"
            accept="application/json,.json,application/zip,.zip"
            className={styles.hiddenInput}
            tabIndex={-1}
            aria-label="기록 파일 선택"
            onChange={(event) => void pick(event.target.files?.[0])}
          />
          {state.step === "idle" || state.step === "reading" ? (
            <button
              type="button"
              className={`${styles.drop} ${dragging ? styles.dropActive : ""}`}
              onClick={() => inputRef.current?.click()}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              disabled={busy}
            >
              <Icon icon={Upload} size={22} />
              <span>
                {state.step === "reading"
                  ? "파일을 확인하는 중이에요…"
                  : "기록 파일을 끌어다 놓거나 눌러서 고르기"}
              </span>
              <span className={styles.desc}>
                JSON {jsonMb}MB 이하 · 사진 백업 ZIP {zipGb}GB 이하 · 확인한
                뒤에 가져와요
              </span>
            </button>
          ) : null}
          {preview ? (
            <div className={styles.stack}>
              <p className={styles.desc}>
                {preview.fileName} · {preview.summary}
              </p>
              <div className={styles.summary}>
                <div className={styles.summaryCell}>
                  <span className={styles.bigNumber}>
                    {preview.counts.trips}
                  </span>
                  <span className={styles.label}>여행</span>
                </div>
                <div className={styles.summaryCell}>
                  <span className={styles.bigNumber}>
                    {isZip ? preview.counts.photoFiles : preview.counts.photos}
                  </span>
                  <span className={styles.label}>
                    {isZip ? "사진 파일" : "사진 정보"}
                  </span>
                </div>
                <div className={styles.summaryCell}>
                  <span className={styles.bigNumber}>
                    {preview.skipped.length}
                  </span>
                  <span className={styles.label}>건너뜀</span>
                </div>
              </div>
              {preview.skipped.length ? (
                <Note tone="warn">
                  <ul className={styles.dialogList}>
                    {preview.skipped.slice(0, 5).map((item, index) => (
                      <li key={`${item.what}-${index}`}>
                        {item.what}: {item.reason}
                      </li>
                    ))}
                  </ul>
                </Note>
              ) : null}
              <Note>
                {isZip
                  ? "기존 여행은 덮어쓰지 않아요. 같은 여행이나 같은 사진이 이미 있으면 건너뛰어요."
                  : "기존 여행은 덮어쓰지 않아요. 같은 여행이 이미 있으면 건너뛰어요."}
              </Note>
              {state.step === "applying" && state.progress ? (
                <ProgressLine progress={state.progress} verb="되살리는" />
              ) : null}
              <div className={styles.actions}>
                <Button
                  variant="primary"
                  onClick={() => void apply()}
                  disabled={
                    state.step === "applying" || preview.counts.trips === 0
                  }
                >
                  {state.step === "applying" ? "가져오는 중…" : "가져오기"}
                </Button>
                <Button
                  onClick={() => setState({ step: "idle" })}
                  disabled={state.step === "applying"}
                >
                  취소
                </Button>
              </div>
            </div>
          ) : null}
          {state.step === "done" ? (
            <div className={styles.stack}>
              <Note>{state.result.message}</Note>
              <div className={styles.actions}>
                <LinkButton to="/trips" variant="primary">
                  내 여행에서 확인
                </LinkButton>
                <Button onClick={() => setState({ step: "idle" })}>
                  다른 파일 가져오기
                </Button>
              </div>
            </div>
          ) : null}
          {error ? <Note tone="error">{error}</Note> : null}
        </div>
      </div>
    </Card>
  );
}
