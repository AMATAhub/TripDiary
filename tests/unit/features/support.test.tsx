import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { featureForPath } from '@/app/routeTable';
import LegalPage, { SUPPORT_EMAIL } from '@/features/legal';

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <LegalPage />
    </MemoryRouter>,
  );
const mailLinks = () => screen.getAllByRole('link', { name: SUPPORT_EMAIL }).map((link) => link.getAttribute('href'));

afterEach(cleanup);

describe('고객 지원 (/support)과 문의 이메일', () => {
  it('주소가 약관·방침 화면 코드로 이어져요', () => {
    expect(featureForPath('/support')).toBe('legal');
    expect(featureForPath('/support/')).toBe('legal');
  });

  it('문의 이메일과 메일 보내기 버튼, 계정 삭제 안내 링크를 보여 줘요', () => {
    open('/support/');
    expect(screen.getByRole('heading', { level: 1, name: '고객 지원' })).toBeTruthy();
    expect(mailLinks()).toContain(`mailto:${SUPPORT_EMAIL}`);
    expect(screen.getByRole('link', { name: '이메일 보내기' }).getAttribute('href')).toBe(`mailto:${SUPPORT_EMAIL}`);
    expect(screen.getByRole('link', { name: '계정 삭제 안내' }).getAttribute('href')).toBe('/account-deletion');
  });

  it('약관·처리방침·계정 삭제 안내의 문의 자리에 같은 이메일이 들어가요', () => {
    for (const path of ['/terms', '/privacy', '/account-deletion']) {
      open(path);
      expect(mailLinks().every((href) => href === `mailto:${SUPPORT_EMAIL}`)).toBe(true);
      cleanup();
    }
    open('/terms');
    expect(screen.getByRole('link', { name: '고객 지원' }).getAttribute('href')).toBe('/support');
  });
});
