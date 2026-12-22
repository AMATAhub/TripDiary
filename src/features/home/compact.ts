import { useFlag, useSkin } from '@/parts';

/** 폰 홈을 짧게(플래그 home.compactPhone): 다음 여행·캘린더 카드가 모두 새 디자인일 때만 */
export function useCompactHome(): boolean {
  const on = useFlag('home.compactPhone');
  const next = useSkin('home.next');
  const calendar = useSkin('home.calendar');
  return on && next === 'tripi' && calendar === 'tripi';
}
