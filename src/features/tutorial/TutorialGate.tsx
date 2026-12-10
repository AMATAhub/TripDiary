/**
 * 앱 사용법 튜토리얼 (첫 방문 한 번 + 설정 › 도움말에서 다시 보기).
 * 셸(src/app/Shell.tsx)이 FirstRunGate 다음에 불러요. 언제 보여 줄지는 tutorialState.shouldShowTutorial이 정해요.
 * 네이티브 <dialog>(Dialog)를 써서 포커스 가두기·Esc 닫기를 그대로 받아요. 닫으면(건너뛰기·Esc·바깥 클릭) 본 것으로 쳐요.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { CalendarDays, Camera, Cloud, MapPinned, type LucideIcon } from 'lucide-react';
import { type AuthStatus, getAuthState, subscribeAuth } from '@/data/supabase/authState';
import { isCloudConfigured } from '@/data/supabase/config';
import { isLoginDeferred } from '@/data/supabase/loginFlow';
import { Button, Dialog, Icon, cx } from '@/ui';
import { isTutorialDone, markTutorialDone, onTutorialRequest, shouldShowTutorial } from './tutorialState';
import styles from './Tutorial.module.css';

export interface TutorialStep {
  icon: LucideIcon;
  title: string;
  body: string;
}

/** 마지막 단계 문구는 로그인 상태에 따라 달라요 */
export function syncStepBody(cloud: boolean, status: AuthStatus): string {
  if (!cloud) return '기록은 이 기기에 저장돼요. 가끔 설정 › 계정·보안에서 기록을 내려받아 두면 다른 기기로 옮길 수 있어요.';
  if (status === 'signed-in') return '로그인돼 있어서 기록이 저절로 동기화돼요. 휴대폰과 컴퓨터에서 같은 여행을 이어 써요.';
  return '로그인하지 않아도 모든 기능을 쓸 수 있어요. 다른 기기에서도 보고 싶으면 설정에서 언제든 로그인하세요.';
}

export function tutorialSteps(cloud: boolean, status: AuthStatus): TutorialStep[] {
  return [
    { icon: MapPinned, title: '여행 만들기', body: '‘내 여행 만들기’에서 도시와 날짜만 고르면 여행장이 생겨요. 나머지는 천천히 채워도 돼요. 홈과 위쪽 ＋ 버튼에서도 언제든 만들 수 있어요.' },
    { icon: CalendarDays, title: '일정 짜기', body: '가고 싶은 장소를 담으면 날짜별 일정과 이동 시간을 추천해 줘요. 지도에서 하루 동선도 한눈에 봐요.' },
    { icon: Camera, title: '사진으로 다이어리', body: '여행 사진을 고르면 찍은 시각과 위치로 그날 일정에 붙여 줘요. 사진은 이 기기 안에서만 읽어요.' },
    { icon: Cloud, title: '어디서든 이어 쓰기', body: syncStepBody(cloud, status) },
  ];
}

function useAuthStatus(): AuthStatus {
  return useSyncExternalStore(subscribeAuth, () => getAuthState().status, () => getAuthState().status);
}

export function TutorialGate() {
  const status = useAuthStatus();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const cloud = isCloudConfigured();
  // 렌더 때 읽어요. FirstRunGate가 같은 effect 차례에 "본 것"으로 남기고 /auth로 보내기 때문이에요(tutorialState 참고).
  const deferredAtRender = isLoginDeferred();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (open) return;
    if (!shouldShowTutorial({ cloud, status, deferredAtRender, done: isTutorialDone(), pathname })) return;
    setStep(0);
    setOpen(true);
  }, [cloud, status, deferredAtRender, pathname, open]);

  useEffect(
    () =>
      onTutorialRequest(() => {
        setStep(0);
        setOpen(true);
      }),
    [],
  );

  const steps = tutorialSteps(cloud, status);
  const last = steps.length - 1;
  const current = steps[Math.min(step, last)] ?? steps[0]!;

  const close = () => {
    markTutorialDone();
    setOpen(false);
  };
  const startTrip = () => {
    close();
    void navigate('/trips/new');
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      title={current.title}
      actions={
        step === 0 ? (
          // 첫 단계: 바로 내 여행을 만들 수 있게 주 버튼을 "내 여행 만들기"로 둬요(빈 /trips/new 폼, 아무것도 미리 만들지 않아요)
          <>
            <Button variant="quiet" onClick={close} className={styles.skip}>
              건너뛰기
            </Button>
            <Button onClick={() => setStep(1)}>사용법 계속 보기</Button>
            <Button variant="primary" onClick={startTrip}>
              내 여행 만들기
            </Button>
          </>
        ) : step < last ? (
          <>
            <Button variant="quiet" onClick={close} className={styles.skip}>
              건너뛰기
            </Button>
            <Button onClick={() => setStep(step - 1)}>이전</Button>
            <Button variant="primary" onClick={() => setStep(step + 1)}>
              다음
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => setStep(step - 1)} className={styles.skip}>
              이전
            </Button>
            <Button onClick={close}>둘러볼게요</Button>
            <Button variant="primary" onClick={startTrip}>
              첫 여행 만들기
            </Button>
          </>
        )
      }
    >
      <div className={styles.body}>
        <span className={styles.art} aria-hidden="true">
          <Icon icon={current.icon} size={36} />
        </span>
        <p className={styles.text}>{current.body}</p>
        <p className={styles.progress} aria-live="polite">
          <span className="sr-only">
            {steps.length}단계 중 {step + 1}단계
          </span>
          <span className={styles.dots} aria-hidden="true">
            {steps.map((item, index) => (
              <span key={item.title} className={cx(styles.dot, index === step && styles.dotOn)} />
            ))}
          </span>
          <span className={styles.count} aria-hidden="true">
            {step + 1} / {steps.length}
          </span>
        </p>
      </div>
    </Dialog>
  );
}
