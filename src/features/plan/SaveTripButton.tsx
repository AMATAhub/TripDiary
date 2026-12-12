import { useNavigate } from 'react-router';
import { ArrowRight, Check } from 'lucide-react';
import { useAppState, useNow } from '@/data/hooks';
import { tripToday } from '@/domain/trip';
import type { Trip } from '@/domain/types';
import { Button, useToast } from '@/ui';

/**
 * 일정 계획의 "변경 저장": 계획은 고칠 때마다 이 기기에 저장되지만, 입력 중인 칸(이름·메모 등)까지 확정하고
 * 여행 목록(지난 여행이면 다이어리)으로 마무리해요. 여행 수정 → 다음 → 일정 계획 → 변경 저장 흐름의 끝이에요.
 */
export function SaveTripButton({ trip, className, label = '변경 저장', size = 'sm', variant = 'primary' }: { trip: Trip; className?: string; /** 여행 수정 2단계에서는 "다음" */ label?: string; size?: 'sm' | 'md'; /** 화면에 다른 분홍 버튼이 있으면 ghost */ variant?: 'primary' | 'ghost' }) {
  const navigate = useNavigate();
  const toast = useToast();
  const now = useNow();
  const { save, failedWrites } = useAppState();

  const finish = () => {
    // 입력 중인 칸은 포커스가 빠질 때 저장돼요
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.setTimeout(() => {
      if (save === 'error' || failedWrites > 0) {
        toast.error('아직 저장을 확인하지 못했어요. 잠시 뒤 다시 눌러 주세요. 화면의 내용은 그대로예요.');
        return;
      }
      toast.show({ message: `“${trip.name}” 변경 사항을 저장했어요.` });
      navigate(tripToday(trip, now) > trip.endDate ? `/diary?trip=${trip.id}` : '/trips');
    }, 0);
  };

  return (
    <Button size={size} variant={variant} icon={label === '변경 저장' ? Check : ArrowRight} onClick={finish} className={className} title="고친 내용은 바로 이 기기에 저장돼요. 눌러서 마무리하고 내 여행으로 돌아가요.">
      {label}
    </Button>
  );
}
