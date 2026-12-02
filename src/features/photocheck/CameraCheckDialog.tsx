/**
 * 카메라 확인하기: 여행 전에 카메라가 사진에 촬영 시각·위치(GPS)를 남기는지 사진 1장으로 확인해요.
 *
 * 설명(=동의) → 사진 고르기(기존 `photoPlatform.pick`) → 이 기기 안에서 읽기(`photoPlatform.analyse`) → 결과.
 * 아무것도 저장하지 않아요: store·권한 상태를 쓰지 않고, 사진을 올리지 않고, 지금 위치를 묻지 않아요.
 * 미리보기를 화면에 쓰지 않아 남는 주소(object URL)가 없어요.
 */
import { useEffect, useRef, useState } from 'react';
import { CircleCheck, CircleX, FolderOpen, ImagePlus } from 'lucide-react';
import type { PhotoFacts } from '@/domain/photoMatch';
import { formatMonthDay, formatTimeKo } from '@/domain/date';
import { photoPlatform } from '@/platform/photos';
import { Button, Dialog, Icon, Note, cx } from '@/ui';
import { HowToLocation } from './HowToLocation';
import { hasLocation, hasTakenTime } from './locationSummary';
import { FILES_PICK_TRIAL, pickFromFiles } from './pickFromFiles';
import styles from './cameraCheck.module.css';

export const CAMERA_CHECK_TITLE = '카메라가 시간과 위치를 남기는지 확인해요';

export type CameraCheckBranch = 'both' | 'time-only' | 'none' | 'location-only';

export const CAMERA_CHECK_LEAD: Record<CameraCheckBranch, string> = {
  both: '시간과 위치가 모두 기록돼요. 이대로 떠나면 돼요.',
  'time-only': '시간은 기록되지만 이 사진에는 위치가 없어요.',
  none: '이 사진에는 촬영 정보가 없어요. 화면 캡처나 받은 사진 말고, 카메라로 방금 찍은 원본을 골라 주세요.',
  'location-only': '위치는 기록되지만 촬영 시각이 없어요. 편집하거나 내보내는 중에 빠졌을 수 있어요.',
};

const TIME_ONLY_HINT = "사진 고르는 창이 위치를 빼고 넘겼을 수 있어요. 아래 '위치가 빠지지 않게 고르려면'을 보고 다시 골라 보세요. 그래도 같으면 카메라의 위치 기록을 켜 주세요.";
const MULTIPLE_NOTICE = '여러 장을 고르셔서 첫 번째 사진만 확인했어요.';
const NOT_SAVED = '확인한 사진은 저장하지 않았어요.';

/** 시험(FILES_PICK_TRIAL): 어디서 골랐는지. 사진 선택 창과 파일 앱의 결과를 견줘 보려고 보여요 */
export type PickSource = 'photos' | 'files';
export const PICK_SOURCE_LINE: Record<PickSource, string> = { photos: '고른 곳: 사진 선택 창', files: '고른 곳: 파일 앱' };

export function cameraCheckBranch(facts: PhotoFacts): CameraCheckBranch {
  const time = hasTakenTime(facts);
  const location = hasLocation(facts);
  if (time && location) return 'both';
  if (time) return 'time-only';
  if (location) return 'location-only';
  return 'none';
}

const WALL_CLOCK = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/;

/**
 * EXIF 벽시계 값(`YYYY-MM-DDTHH:mm:ss`)을 "11월 28일 오후 3:12"로. 시간대를 바꾸거나 지금 시각과 견주지 않고 글자만 읽어요.
 * 모양이 다르면 null (그래도 "기록돼요"는 보여요).
 */
export function formatTakenAt(takenAt: string | undefined): string | null {
  const match = takenAt ? WALL_CLOCK.exec(takenAt) : null;
  const date = match?.[1];
  const time = match?.[2];
  if (!date || !time) return null;
  const [, month = 0, day = 0] = date.split('-').map(Number);
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hours > 23 || minutes > 59) return null;
  return `${formatMonthDay(date)} ${formatTimeKo(time)}`;
}

type Step =
  | { kind: 'explain' }
  | { kind: 'checking'; multiple: boolean }
  | { kind: 'result'; facts: PhotoFacts; multiple: boolean }
  | { kind: 'failed'; message: string; multiple: boolean };

function ResultLine({ ok, label, detail }: { ok: boolean; label: string; detail?: string | null }) {
  return (
    <li className={cx(styles.line, ok ? styles.yes : styles.no)}>
      <Icon icon={ok ? CircleCheck : CircleX} size={16} />
      <span>
        {label}: {ok ? `기록돼요${detail ? ` (${detail})` : ''}` : '이 사진에는 없어요'}
      </span>
    </li>
  );
}

export interface CameraCheckDialogProps {
  open: boolean;
  onClose: () => void;
}

export function CameraCheckDialog({ open, onClose }: CameraCheckDialogProps) {
  const [step, setStep] = useState<Step>({ kind: 'explain' });
  const [pickError, setPickError] = useState(false);
  /** 지금 결과를 고른 곳. '다시 해 보기'도 같은 곳에서 골라요 */
  const [source, setSource] = useState<PickSource>('photos');
  const busy = useRef(false);
  /** 닫힌 뒤에 끝난 읽기는 버려요 */
  const run = useRef(0);

  useEffect(() => {
    if (open) return;
    run.current += 1;
    busy.current = false;
    setStep({ kind: 'explain' });
    setPickError(false);
    setSource('photos');
  }, [open]);

  useEffect(
    () => () => {
      run.current += 1;
    },
    [],
  );

  const pickAndCheck = async (from: PickSource = 'photos') => {
    if (busy.current) return;
    busy.current = true;
    const ticket = run.current;
    setPickError(false);
    let files: File[];
    try {
      files = from === 'files' ? await pickFromFiles() : await photoPlatform.pick();
    } catch {
      if (ticket === run.current) setPickError(true);
      busy.current = false;
      return;
    }
    if (ticket !== run.current) return;
    const first = files[0];
    // 고르기를 취소하면 지금 단계 그대로예요
    if (!first) {
      busy.current = false;
      return;
    }
    const multiple = files.length > 1;
    setSource(from);
    setStep({ kind: 'checking', multiple });
    let next: Step;
    // 진단 화면이라 파일 자체의 EXIF만 봐요(앱이 알려 준 사진 보관함 위치로 채우지 않아요)
    try {
      const result = await photoPlatform.analyse(first, { fileExifOnly: true });
      next = result.ok ? { kind: 'result', facts: result.photo.facts, multiple } : { kind: 'failed', message: result.failure.message, multiple };
    } catch {
      next = { kind: 'failed', message: '사진을 읽지 못했어요. 다른 사진으로 다시 해 주세요.', multiple };
    }
    // 확인이 끝났으니 앱이 고른 사본을 지우게 해요(저장하지 않아요). 못 해도 결과는 그대로예요.
    try {
      photoPlatform.release(files);
    } catch {
      /* 앱이 다음 고르기·시작 때 지워요 */
    }
    if (ticket !== run.current) return;
    busy.current = false;
    setStep(next);
  };

  const checking = step.kind === 'checking';
  // 읽는 중에는 아무 일도 하지 않아요. disabled 대신 aria-disabled라서 파일 선택 창이 닫힌 뒤에도 포커스가 버튼에 남아요
  const pick = () => {
    if (checking) return;
    void pickAndCheck(step.kind === 'explain' ? 'photos' : source);
  };
  const pickFiles = () => {
    if (checking) return;
    void pickAndCheck('files');
  };

  const actions =
    step.kind === 'explain' ? (
      <>
        <Button variant="quiet" onClick={onClose}>
          지금은 안 할래요
        </Button>
        <Button variant="primary" icon={ImagePlus} onClick={pick}>
          방금 찍은 사진 고르기
        </Button>
      </>
    ) : (
      <>
        <Button variant="quiet" onClick={onClose}>
          닫기
        </Button>
        <Button variant="primary" icon={ImagePlus} onClick={pick} aria-disabled={checking} className={checking ? styles.waiting : undefined}>
          다른 사진으로 다시 해 보기
        </Button>
      </>
    );

  return (
    <Dialog open={open} onClose={onClose} title={CAMERA_CHECK_TITLE} actions={actions}>
      <div className={styles.body}>
        {step.kind === 'explain' ? (
          <>
            <div className={styles.steps}>
              <p>① 평소 쓰는 카메라 앱으로 아무거나 한 장 찍어 주세요.</p>
              <p>{"② '방금 찍은 사진 고르기'로 그 사진을 골라 주세요."}</p>
            </div>
            <p className={styles.hint}>고른 1장만 이 기기 안에서 열어 촬영 시각·위치(GPS)·기기 이름이 들어 있는지만 봐요. 사진은 저장하지 않고 서버로 보내지 않아요. 지금 위치는 묻지 않아요.</p>
            {FILES_PICK_TRIAL ? (
              <div className={styles.trial}>
                <Button variant="ghost" icon={FolderOpen} onClick={pickFiles}>
                  파일 앱에서 고르기 (시험)
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
        {/* 늘 그려 두는 알림 구역: 한 줄 머리말·상태만 넣어요 (자세한 줄과 방법 안내는 밖에 둬요) */}
        <div className={styles.status} aria-live="polite">
          {step.kind === 'checking' ? <p className={styles.hint}>사진을 읽고 있어요…</p> : null}
          {step.kind === 'failed' ? <Note tone="warn">{step.message}</Note> : null}
          {step.kind === 'result' ? <p className={styles.lead}>{CAMERA_CHECK_LEAD[cameraCheckBranch(step.facts)]}</p> : null}
          {pickError ? <Note tone="warn">사진 선택 창을 열지 못했어요. 잠시 뒤에 다시 눌러 주세요.</Note> : null}
        </div>
        {step.kind === 'result' ? <CheckResult facts={step.facts} /> : null}
        {FILES_PICK_TRIAL && (step.kind === 'result' || step.kind === 'failed') ? <p className={styles.hint}>{PICK_SOURCE_LINE[source]}</p> : null}
        {step.kind !== 'explain' && step.kind !== 'checking' && step.multiple ? <p className={styles.hint}>{MULTIPLE_NOTICE}</p> : null}
        {step.kind !== 'explain' && step.kind !== 'checking' ? <p className={styles.saved}>{NOT_SAVED}</p> : null}
      </div>
    </Dialog>
  );
}

function CheckResult({ facts }: { facts: PhotoFacts }) {
  const branch = cameraCheckBranch(facts);
  const time = hasTakenTime(facts);
  const location = hasLocation(facts);
  return (
    <>
      <ul className={styles.lines} aria-label="이 사진에 남은 정보">
        <ResultLine ok={time} label="촬영 시각" detail={time ? formatTakenAt(facts.takenAt) : null} />
        <ResultLine ok={location} label="위치" />
      </ul>
      {location ? null : <HowToLocation device={facts.device} />}
      {branch === 'time-only' ? <p className={styles.hint}>{TIME_ONLY_HINT}</p> : null}
    </>
  );
}
