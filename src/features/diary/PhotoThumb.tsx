import { useRef } from 'react';
import type { PhotoMeta } from '@/domain/types';
import { Cover, cx } from '@/ui';
import { useVisible } from './useVisible';
import styles from './diary.module.css';

/** 화면 가까이 왔을 때만 썸네일을 불러오는 사진 버튼 */
export function PhotoThumb({ photo, label, onOpen, className }: { photo: PhotoMeta; label: string; onOpen: () => void; className?: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  const visible = useVisible(ref);
  return (
    <button ref={ref} type="button" className={cx(styles.thumb, className)} onClick={onOpen} aria-label={label}>
      {visible ? <Cover src={`photo:${photo.id}`} seed={photo.id} variant="thumb" alt="" /> : null}
    </button>
  );
}
