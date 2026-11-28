import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyText } from '@/features/shared/clipboard';
import { Button, useToast } from '@/ui';

/** 글을 클립보드에 복사하는 작은 버튼. 누르면 잠깐 "복사됨"으로 바뀌고 알림이 떠요. */
export function CopyButton({ text, label = '복사', what = '주소', className }: { text: string; label?: string; what?: string; className?: string }) {
  const toast = useToast();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return undefined;
    const timer = window.setTimeout(() => setDone(false), 1600);
    return () => window.clearTimeout(timer);
  }, [done]);

  const copy = async () => {
    const value = text.trim();
    if (!value) return;
    if (await copyText(value)) {
      setDone(true);
      toast.show({ message: `${what}를 복사했어요.` });
    } else toast.error(`${what}를 복사하지 못했어요. 칸을 눌러 직접 복사해 주세요.`);
  };

  return (
    <Button size="sm" icon={done ? Check : Copy} onClick={() => void copy()} disabled={!text.trim()} aria-label={done ? `${what} 복사됨` : `${what} ${label}`} className={className}>
      {done ? '복사됨' : label}
    </Button>
  );
}
