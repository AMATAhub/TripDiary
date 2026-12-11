/**
 * 새 UI(Tripi) 공통 부품: 사진 표지 카드, 숫자 요약 칸, 시간표, 상태 알약, 떠 있는 버튼.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Plus } from 'lucide-react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FloatingAction, PhotoCover, StatStrip, StatusPill, Timeline } from '@/ui';

vi.mock('@/data/hooks', () => ({
  useImageUrl: (src?: string) => ({ url: src?.startsWith('asset:') ? src.slice(6) : null, loading: false, failed: false }),
}));

afterEach(cleanup);

function inRouter(node: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={node} />
        <Route path="/plan" element={<p>일정 화면</p>} />
        <Route path="/trips/new" element={<p>새 여행 화면</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('StatusPill', () => {
  it('글자를 보여 주고 색 종류마다 다른 모양을 써요', () => {
    render(
      <>
        <StatusPill tone="lime">계획 중</StatusPill>
        <StatusPill tone="pink">다녀옴</StatusPill>
      </>,
    );
    const lime = screen.getByText('계획 중');
    const pink = screen.getByText('다녀옴');
    expect(lime.className).not.toBe(pink.className);
  });
});

describe('StatStrip', () => {
  it('이름과 값을 짝지어 표(dl)로 보여 줘요. 칸 수만큼 열을 나눠요', () => {
    const { container } = render(
      <StatStrip
        label="여행 요약"
        items={[
          { label: '일정', value: 12, unit: '개' },
          { label: '예산', value: '84', unit: '만원' },
          { label: '준비', value: '68%' },
        ]}
      />,
    );
    const list = container.querySelector('dl');
    expect(list?.getAttribute('aria-label')).toBe('여행 요약');
    expect(list?.style.gridTemplateColumns).toMatch(/^repeat\(3, /);
    const terms = [...container.querySelectorAll('dt')].map((node) => node.textContent);
    const values = [...container.querySelectorAll('dd')].map((node) => node.textContent);
    expect(terms).toEqual(['일정', '예산', '준비']);
    expect(values).toEqual(['12개', '84만원', '68%']);
  });

  it('항목이 없으면 아무것도 그리지 않아요', () => {
    const { container } = render(<StatStrip items={[]} />);
    expect(container.firstChild).toBeNull();
  });
});

describe('PhotoCover', () => {
  it('사진이 없으면 풍경 그림을 그리고, 제목·부제·배지·숫자를 보여 줘요', () => {
    const { container } = inRouter(
      <PhotoCover
        seed="파리 가을 산책"
        title="파리 가을 산책"
        sub="12.22 – 12.25 · 파리"
        badge={<StatusPill tone="photo">D-11</StatusPill>}
        stats={[{ label: '일정', value: 9 }]}
      />,
    );
    expect(screen.getByRole('heading', { level: 2, name: '파리 가을 산책' })).toBeTruthy();
    expect(screen.getByText('12.22 – 12.25 · 파리')).toBeTruthy();
    expect(screen.getByText('D-11')).toBeTruthy();
    expect(screen.getByText('일정')).toBeTruthy();
    expect(container.querySelector('svg')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });

  it('사진이 있으면 사진을 쓰고, to가 있으면 제목 링크로 이동해요', () => {
    const { container } = inRouter(<PhotoCover src="asset:/img/kyoto-a.webp" seed="교토" title="교토 산책 여행" to="/plan" priority headingLevel={3} />);
    const image = container.querySelector('img');
    expect(image?.getAttribute('src')).toBe('/img/kyoto-a.webp');
    expect(image?.getAttribute('fetchpriority')).toBe('high');
    fireEvent.click(screen.getByRole('link', { name: '교토 산책 여행' }));
    expect(screen.getByText('일정 화면')).toBeTruthy();
  });
});

describe('Timeline', () => {
  it('시각·제목·이동을 순서대로 보여 주고, 마지막 일정 뒤에는 이동을 붙이지 않아요', () => {
    render(
      <Timeline
        label="1일차 일정"
        items={[
          { id: 'a', time: '09:30', title: '루브르 박물관', sub: '미리 예약', moveToNext: '도보 12분' },
          { id: 'b', title: '점심', current: true, moveToNext: '지하철 20분' },
        ]}
      />,
    );
    const list = screen.getByRole('list', { name: '1일차 일정' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText('09:30')).toBeTruthy();
    expect(within(rows[0]!).getByText('도보 12분')).toBeTruthy();
    // 시각이 없으면 "미정"
    expect(within(rows[1]!).getByText('미정')).toBeTruthy();
    expect(rows[1]!.getAttribute('aria-current')).toBe('step');
    expect(screen.queryByText('지하철 20분')).toBeNull();
  });

  it('onSelect가 있으면 버튼, to가 있으면 링크, 둘 다 없으면 누를 수 없어요', () => {
    const onSelect = vi.fn();
    inRouter(
      <Timeline
        label="일정"
        items={[
          { id: 'a', time: '10:00', title: '고르기', onSelect },
          { id: 'b', time: '11:00', title: '옮기기', to: '/plan' },
          { id: 'c', time: '12:00', title: '보기만' },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '고르기' }));
    expect(onSelect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: '보기만' })).toBeNull();
    expect(screen.queryByRole('link', { name: '보기만' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: '옮기기' }));
    expect(screen.getByText('일정 화면')).toBeTruthy();
  });

  it('일정이 없으면 빈 문구를 보여 줘요', () => {
    render(<Timeline label="일정" items={[]} emptyText="이 날은 비어 있어요" />);
    expect(screen.getByText('이 날은 비어 있어요')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('FloatingAction', () => {
  it('onClick이면 버튼으로 눌려요', () => {
    const onClick = vi.fn();
    render(<FloatingAction label="일정 추가" icon={Plus} onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: '일정 추가' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('to면 링크로 이동해요', () => {
    inRouter(<FloatingAction label="새 여행" to="/trips/new" />);
    fireEvent.click(screen.getByRole('link', { name: '새 여행' }));
    expect(screen.getByText('새 여행 화면')).toBeTruthy();
  });
});
