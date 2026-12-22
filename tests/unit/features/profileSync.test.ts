import { describe, expect, it } from 'vitest';
import { decideAvatarSync, decideNameSync } from '@/features/profile/profileSync';

describe('프로필 이름 계정 동기화 (decideNameSync)', () => {
  it('서버 닉네임을 아직 못 받았으면 아무것도 안 해요', () => {
    expect(decideNameSync(null, null, '민지')).toEqual({ kind: 'none' });
  });

  it('다른 기기에서 정한 계정 이름을 이 기기에 받아요(웹 첫 접속)', () => {
    expect(decideNameSync('민지', null, '')).toEqual({ kind: 'adopt', name: '민지' });
    expect(decideNameSync('민지', null, '여행자')).toEqual({ kind: 'adopt', name: '민지' });
  });

  it('서버 값이 바뀌지 않았으면 이 기기 이름을 덮어쓰지 않아요', () => {
    expect(decideNameSync('민지', '민지', '새 이름')).toEqual({ kind: 'none' });
  });

  it('다른 기기에서 이름을 바꾸면 따라가요', () => {
    expect(decideNameSync('지민', '민지', '민지')).toEqual({ kind: 'adopt', name: '지민' });
  });

  it('같으면 아무것도 안 해요', () => {
    expect(decideNameSync('민지', null, ' 민지 ')).toEqual({ kind: 'none' });
  });

  it('계정 이름이 비어 있고 이 기기에 이름이 있으면 올려요', () => {
    expect(decideNameSync('', null, ' 민지 ')).toEqual({ kind: 'push', name: '민지' });
  });

  it('둘 다 비었으면 아무것도 안 해요', () => {
    expect(decideNameSync('', null, '  ')).toEqual({ kind: 'none' });
  });

  it('프로필 이름 칸에 못 담는 긴 값은 받지 않아요', () => {
    expect(decideNameSync('😀'.repeat(15), null, '')).toEqual({ kind: 'none' });
  });
});

describe('프로필 사진 계정 동기화 (decideAvatarSync)', () => {
  it('서버 사진이 맞춘 판과 다르면 받아요', () => {
    expect(decideAvatarSync('v2', 'v1', true)).toBe('download');
    expect(decideAvatarSync('v1', null, false)).toBe('download');
    expect(decideAvatarSync('v1', null, true)).toBe('download');
  });

  it('이미 맞췄으면 아무것도 안 해요', () => {
    expect(decideAvatarSync('v1', 'v1', true)).toBe('none');
  });

  it('맞춘 적이 있는데 서버 사진이 없어졌으면 이 기기도 기본 사진으로 되돌려요', () => {
    expect(decideAvatarSync(null, 'v1', true)).toBe('clear-local');
  });

  it('서버에 없고 맞춘 적도 없으면 이 기기 사진을 처음 올려요', () => {
    expect(decideAvatarSync(null, null, true)).toBe('upload');
    expect(decideAvatarSync(null, null, false)).toBe('none');
  });
});
