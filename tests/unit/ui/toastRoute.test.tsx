import { act, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter, useNavigate } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ToastProvider, useToast } from '@/ui';

let api: { toast: ReturnType<typeof useToast>; navigate: ReturnType<typeof useNavigate> } | null = null;

function Probe() {
  const toast = useToast();
  const navigate = useNavigate();
  useEffect(() => {
    api = { toast, navigate };
  }, [toast, navigate]);
  return null;
}

describe('토스트는 라우터 안에서 경로 변경을 봐요 (P35, history 패치 없음)', () => {
  it('경로가 바뀌면 일반 토스트만 걷고 오류 토스트는 남겨요. 쿼리만 바뀌면 그대로예요', () => {
    const pushState = window.history.pushState;
    render(
      <MemoryRouter initialEntries={['/plan']}>
        <ToastProvider>
          <Probe />
        </ToastProvider>
      </MemoryRouter>,
    );
    // history를 감싸지 않아요
    expect(window.history.pushState).toBe(pushState);
    act(() => {
      api?.toast.undo('일정을 지웠어요.', () => undefined);
      api?.toast.error('저장하지 못했어요.');
    });
    expect(screen.getByText('일정을 지웠어요.')).toBeTruthy();
    act(() => api?.navigate('/plan?date=2026-01-02'));
    expect(screen.queryByText('일정을 지웠어요.')).not.toBeNull();
    act(() => api?.navigate('/'));
    expect(screen.queryByText('일정을 지웠어요.')).toBeNull();
    expect(screen.getByText('저장하지 못했어요.')).toBeTruthy();
  });
});
