import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import { Button, Dialog, ToastProvider, useToast } from '@/ui';

beforeAll(() => {
  // jsdom에는 showModal·close가 없어요
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

function Screen() {
  const toast = useToast();
  const [open, setOpen] = useState(true);
  const [undone, setUndone] = useState(false);
  return (
    <>
      <p>{undone ? '되돌렸어요' : '그대로예요'}</p>
      <Dialog open={open} onClose={() => setOpen(false)} title="일정 고치기">
        <Button onClick={() => toast.undo('뒤 일정 1개의 시각도 바꿨어요.', () => setUndone(true))}>시각 바꾸기</Button>
        <Button onClick={() => setOpen(false)}>닫기</Button>
      </Dialog>
    </>
  );
}

describe('팝업이 떠 있을 때 알림은 팝업 안에 보여요 (모달 밖은 inert)', () => {
  it('되돌리기 알림이 팝업 안에서 보이고 눌려요. 팝업을 닫으면 원래 자리로 돌아가요', () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <Screen />
        </ToastProvider>
      </MemoryRouter>,
    );
    const dialog = screen.getByRole('dialog', { name: '일정 고치기' });
    fireEvent.click(within(dialog).getByRole('button', { name: '시각 바꾸기' }));
    expect(within(dialog).getByText('뒤 일정 1개의 시각도 바꿨어요.')).toBeTruthy();
    // 바깥에 같은 알림이 한 번 더 그려지지 않아요
    expect(screen.getAllByText('뒤 일정 1개의 시각도 바꿨어요.')).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: '되돌리기' }));
    expect(screen.getByText('되돌렸어요')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: '시각 바꾸기' }));
    act(() => {
      fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    // 닫은 뒤에는 문서의 알림 자리에 남아요
    expect(screen.getByText('뒤 일정 1개의 시각도 바꿨어요.')).toBeTruthy();
  });
});
