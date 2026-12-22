import { useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight, ImagePlus, PenLine, Plus } from 'lucide-react';
import { Button, Dialog, Icon } from '@/ui';
import { useOpenPhotoFlow } from '@/features/photoflow/PhotoFlowHost';
import styles from './shelf.module.css';

/**
 * "지난 여행 기록하기" 하나로 시작해요(새 디자인): 누르면 사진으로 만들지, 직접 적을지 골라요.
 * 사진을 고르면 같은 누름으로 사진 고르기 창까지 열어요(사진을 허용한 기기에서만).
 */
export function RecordPastButton({ variant = 'primary', className, tile }: { variant?: 'primary' | 'ghost'; className?: string; /** 책장 끝의 "새 다이어리" 빈 표지 모양(클래스) */ tile?: string }) {
  const [open, setOpen] = useState(false);
  const openPhotoFlow = useOpenPhotoFlow();
  return (
    <>
      {tile ? (
        <button type="button" className={tile} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Icon icon={Plus} size={24} />
          새 다이어리
        </button>
      ) : (
        <Button variant={variant} size="sm" icon={Plus} className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          지난 여행 기록하기
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="지난 여행을 어떻게 남길까요?"
        actions={
          <Button variant="quiet" onClick={() => setOpen(false)}>
            취소
          </Button>
        }
      >
        <ul className={styles.recordWays}>
          <li>
            <button
              type="button"
              className={styles.recordWay}
              onClick={() => {
                setOpen(false);
                openPhotoFlow(undefined, undefined, true);
              }}
            >
              <Icon icon={ImagePlus} size={20} />
              <span className={styles.recordText}>
                <strong>사진으로 여행 만들기</strong>
                <span>사진을 고르면 기간과 여행지, 다닌 흐름을 채워 드려요</span>
              </span>
              <Icon icon={ChevronRight} size={16} />
            </button>
          </li>
          <li>
            <Link to="/trips/new?intent=memory" className={styles.recordWay}>
              <Icon icon={PenLine} size={20} />
              <span className={styles.recordText}>
                <strong>직접 적기</strong>
                <span>여행지와 날짜만 정하면 돼요. 감상·사진은 언제든 더해요</span>
              </span>
              <Icon icon={ChevronRight} size={16} />
            </Link>
          </li>
        </ul>
      </Dialog>
    </>
  );
}
