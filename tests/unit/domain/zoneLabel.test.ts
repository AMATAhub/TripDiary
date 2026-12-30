import { describe, expect, it } from 'vitest';
import { zoneLabel } from '@/domain/zoneLabel';

describe('시간대를 사람이 읽는 말로', () => {
  const at = '2025-01-14';
  it('여행지 도시 이름 → 같은 시간대의 도시', () => {
    expect(zoneLabel('Asia/Tokyo', [{ city: '다카마쓰' }], at)).toBe('다카마쓰 시간(UTC+9)');
    expect(zoneLabel('Asia/Seoul', [], at)).toBe('서울 시간(UTC+9)');
  });
  it('시차만 아는 시간대: 시각이 같은 여행지가 있으면 그 이름, 없으면 UTC로만 보여요', () => {
    expect(zoneLabel('Etc/GMT-9', [{ city: '다카마쓰' }], at)).toBe('다카마쓰 시간(UTC+9)');
    expect(zoneLabel('Etc/GMT-9', [], at)).toBe('UTC+9');
    expect(zoneLabel('Etc/GMT-9', [{ city: '방콕' }], at)).toBe('UTC+9');
    expect(zoneLabel('Etc/GMT+5', [], at)).toBe('UTC-5');
  });
  it('30분 단위 시차와 서머타임, 모르는 시간대', () => {
    expect(zoneLabel('Asia/Kolkata', [], at)).toContain('(UTC+5:30)');
    expect(zoneLabel('Europe/Paris', [{ city: '파리' }], '2026-07-01')).toBe('파리 시간(UTC+2)');
    expect(zoneLabel('Nowhere/Zone', [], at)).toBe('Nowhere/Zone 시간');
  });
});
