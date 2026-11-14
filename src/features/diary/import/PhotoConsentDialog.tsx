import { useRef } from 'react';
import { ImagePlus } from 'lucide-react';
import { Button, Dialog, Note } from '@/ui';
import styles from '../diary.module.css';

/**
 * 사진을 고르기 직전에만 묻는 안내. 무엇을 왜 읽는지 말하고, 거절해도 다이어리는 그대로 쓸 수 있어요.
 */
export function PhotoConsentDialog({ open, onAccept, onDecline }: { open: boolean; onAccept: () => void; onDecline: () => void }) {
  // 대화상자가 닫힐 때도 close 이벤트가 와요. 이미 고른 뒤라면 거절로 보지 않아요.
  const answered = useRef(false);
  const answer = (accept: boolean) => {
    if (answered.current) return;
    answered.current = true;
    if (accept) onAccept();
    else onDecline();
  };
  const wasOpen = useRef(open);
  // 새로 열릴 때만 답을 비워요 (닫히는 중의 close 이벤트는 이미 답한 것으로 봐요)
  if (open && !wasOpen.current) answered.current = false;
  wasOpen.current = open;
  return (
    <Dialog
      open={open}
      onClose={() => answer(false)}
      title="여행 사진을 골라 볼까요?"
      actions={
        <>
          <Button variant="quiet" onClick={() => answer(false)}>
            지금은 안 할래요
          </Button>
          <Button variant="primary" icon={ImagePlus} onClick={() => answer(true)}>
            사진 고르기
          </Button>
        </>
      }
    >
      <div className={styles.consent}>
        <p>고른 사진만 열어서 촬영 시각과 위치(GPS)를 읽고, 여행의 날짜와 다녀온 곳에 맞춰 정리해요.</p>
        <ul className={styles.consentList}>
          <li>분석은 이 기기 안에서만 해요. 사진은 서버로 올라가지 않아요.</li>
          <li>촬영 정보가 없으면 직접 고르게 해 드려요. 파일 수정일이나 지금 위치로 추측하지 않아요.</li>
          <li>앱에는 작게 줄인 사본만 저장하고, 기기의 원본은 건드리지 않아요.</li>
        </ul>
        <Note>사진 없이도 방문 기록과 감상은 그대로 남길 수 있어요. 사진 파일을 이 화면에 끌어다 놓아도 돼요.</Note>
      </div>
    </Dialog>
  );
}
