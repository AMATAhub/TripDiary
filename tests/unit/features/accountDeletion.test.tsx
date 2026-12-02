import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { LOGIN_RETURN_KEY } from '@/data/supabase/loginFlow';
import { featureForPath } from '@/app/routeTable';
import LegalPage from '@/features/legal';

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <LegalPage />
    </MemoryRouter>,
  );
const hrefOf = (name: string) => screen.getByRole('link', { name }).getAttribute('href');

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('계정 삭제 안내 (/account-deletion)', () => {
  it('주소가 약관·방침 화면 코드로 이어져요', () => {
    expect(featureForPath('/account-deletion')).toBe('legal');
    expect(featureForPath('/account-deletion/')).toBe('legal');
  });

  it('앱 이름, 삭제 순서, 지워지는 것과 남는 것을 보여 줘요', () => {
    open('/account-deletion/');
    expect(screen.getByRole('heading', { level: 1, name: '계정 삭제' })).toBeTruthy();
    expect(screen.getByText(/TripDiary 앱을 지웠어도/)).toBeTruthy();
    for (const name of ['1. 웹에서 직접 삭제하기', '2. 로그인할 수 없을 때', '3. 지워지는 것', '4. 남는 것', '5. 계정은 두고 일부만 지우기']) {
      expect(screen.getByRole('heading', { level: 2, name })).toBeTruthy();
    }
    expect(screen.getByText(/‘탈퇴하고 클라우드 기록 지우기’/)).toBeTruthy();
    expect(hrefOf('로그인')).toBe('/auth');
    expect(hrefOf('계정·보안 열기')).toBe('/settings?tab=security');
    // 외부 계정만 써서(2026-11-30) 비밀번호 재설정 링크가 없어요
    expect(screen.queryByRole('link', { name: '비밀번호 재설정' })).toBeNull();
    expect(screen.getByText(/처음 가입한 방법\(카카오·구글·Apple 중 하나\)으로 로그인해요/)).toBeTruthy();
  });

  it('로그인 버튼은 이 안내로 돌아올 경로를 기억해요', () => {
    open('/account-deletion');
    fireEvent.click(screen.getByRole('link', { name: '로그인' }));
    expect(JSON.parse(localStorage.getItem(LOGIN_RETURN_KEY) ?? '{}').path).toBe('/account-deletion');
  });

  it('직접 요청의 처리 기간과 백업 안내가 채워져 있어요(빈 자리 없음)', () => {
    open('/account-deletion');
    expect(screen.getByText(/요청을 받은 날부터 10일 안에 지우고/)).toBeTruthy();
    expect(screen.getByText(/서버 백업: 운영 중인 데이터베이스에서는 바로 지워요/)).toBeTruthy();
    expect(screen.queryByText('확인 필요')).toBeNull();
  });

  it('개인정보 처리방침에서 삭제 안내로 갈 수 있어요', () => {
    open('/privacy');
    expect(hrefOf('계정 삭제 안내')).toBe('/account-deletion');
  });
});
