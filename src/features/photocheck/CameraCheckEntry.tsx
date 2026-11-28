/**
 * 카메라 확인하기 진입점 2곳.
 * - `CameraCheckButton`: 설정 › 권한 › 사진 카드의 보조 버튼
 * - `CameraCheckEntry`: 다이어리 '떠나기 전' 한 줄 행 (여행 중·다녀온 후에는 그리지 않아요)
 * 대화상자는 열 때만 그려서, 다시 열면 늘 설명 단계부터 시작해요.
 */
import { useState } from 'react';
import { Camera } from 'lucide-react';
import { Button, Icon } from '@/ui';
import { CameraCheckDialog } from './CameraCheckDialog';
import styles from './cameraCheck.module.css';

export const CAMERA_CHECK_ACTION = '카메라 확인하기';
export const CAMERA_CHECK_ROW = '여행 사진에 시간과 위치가 남는지 떠나기 전에 확인해 보세요.';

function useCameraCheck() {
  const [open, setOpen] = useState(false);
  const dialog = open ? <CameraCheckDialog open onClose={() => setOpen(false)} /> : null;
  return { open: () => setOpen(true), dialog };
}

export function CameraCheckButton({ size = 'md' }: { size?: 'md' | 'sm' }) {
  const check = useCameraCheck();
  return (
    <>
      <Button size={size} icon={Camera} onClick={check.open}>
        {CAMERA_CHECK_ACTION}
      </Button>
      {check.dialog}
    </>
  );
}

export function CameraCheckEntry({ phase }: { phase: 'before' | 'during' | 'after' }) {
  if (phase !== 'before') return null;
  return (
    <div className={styles.row}>
      <p className={styles.rowText}>
        <Icon icon={Camera} size={16} />
        <span>{CAMERA_CHECK_ROW}</span>
      </p>
      <CameraCheckButton size="sm" />
    </div>
  );
}
