import { useRef } from 'react';
import { ImageOff } from 'lucide-react';
import type { PhotoMeta } from '@/domain/types';
import { Cover, Icon, cx } from '@/ui';
import { useVisible } from './useVisible';
import styles from './diary.module.css';

/** 화면 가까이 왔을 때만 썸네일을 불러오는 사진 버튼. 파일 없이 정보만 있는 사진은 "파일 없음" 자리 표시를 보여 줘요. */
export function PhotoThumb({ photo, label, onOpen, className, large }: { photo: PhotoMeta; label: string; onOpen: () => void; className?: string; large?: boolean }) {
  const ref = useRef<HTMLButtonElement>(null);
  const visible = useVisible(ref);
  const missing = photo.fileMissing === true;
  return (
    <button ref={ref} type="button" className={cx(styles.thumb, missing && styles.thumbMissing, className)} onClick={onOpen} aria-label={missing ? `${label}, 사진 파일 없음` : label}>
      {missing ? (
        <>
          <Icon icon={ImageOff} size={18} />
          <span>파일 없음</span>
        </>
      ) : visible ? (
        <Cover src={`photo:${photo.id}`} seed={photo.id} variant={large ? 'full' : 'thumb'} alt="" />
      ) : null}
    </button>
  );
}
