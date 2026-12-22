import { photoStorageLine } from '@/features/photocloud/copy';
import { useRef } from 'react';
import { ImagePlus } from 'lucide-react';
import { systemPhotoAskNote } from '@/platform/photos';
import { Button, Dialog, Note } from '@/ui';
import styles from '../diary.module.css';

/**
 * 사진을 고르기 직전에만 묻는 안내. 무엇을 왜 읽는지 말하고, 거절해도 다이어리는 그대로 쓸 수 있어요.
 * dropped: 아직 허용하지 않은 채 사진 파일을 끌어다 놓았을 때 그 장수 — 같은 안내를 보이고, 받아들이면 놓은 사진만 정리해요.
 */
export function PhotoConsentDialog({ open, onAccept, onDecline, dropped, canDrop = true }: { open: boolean; onAccept: () => void; onDecline: () => void; dropped?: number; /** 사진 파일을 끌어다 놓을 수 있는 화면인지 */ canDrop?: boolean }) {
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
  // iOS 앱은 이 안내 뒤에 시스템 사진 보관함 권한 창이 떠요. 왜 묻는지 먼저 알려요(놓은 사진은 권한 창이 없어요).
  const systemAsk = dropped ? null : systemPhotoAskNote();
  return (
    <Dialog
      open={open}
      onClose={() => answer(false)}
      title={dropped ? `놓은 사진 ${dropped}장을 정리할까요?` : '여행 사진을 골라 볼까요?'}
      actions={
        <>
          <Button variant="quiet" onClick={() => answer(false)}>
            지금은 안 할래요
          </Button>
          <Button variant="primary" icon={ImagePlus} onClick={() => answer(true)}>
            {dropped ? '이 사진 정리하기' : '사진 고르기'}
          </Button>
        </>
      }
    >
      <div className={styles.consent}>
        <p>{dropped ? '놓은 사진' : '고른 사진'}만 열어서 촬영 시각·위치(GPS)·기기 이름(카메라·휴대폰 기종)을 읽고, 여행의 날짜와 다녀온 곳에 맞춰 정리해요.</p>
        <ul className={styles.consentList}>
          <li>{photoStorageLine()}</li>
          <li>GPS 시각과 기기 이름은 사진의 정확한 촬영 시각을 맞추는 데만 써요.</li>
          <li>촬영 정보가 없으면 직접 고르게 해 드려요. 파일 수정일이나 지금 위치로 추측하지 않아요.</li>
          <li>앱에는 작게 줄인 사본만 저장하고, 기기의 원본은 건드리지 않아요.</li>
          {systemAsk ? <li>{systemAsk}</li> : null}
        </ul>
        <Note>사진 없이도 방문 기록과 감상은 그대로 남길 수 있어요.{canDrop ? ' 사진 파일을 이 화면에 끌어다 놓아도 돼요.' : ''}</Note>
      </div>
    </Dialog>
  );
}
