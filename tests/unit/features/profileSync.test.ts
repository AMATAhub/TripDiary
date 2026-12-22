// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { decideAvatarSync, decideNameSync, forgetProfileAccount, nameBelongsToOther, readProfileOwner, writeProfileOwner } from '@/features/profile/profileSync';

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
  const mine = (version: string | null, id: string | null) => ({ uid: 'me', version, id });

  it('서버 사진이 맞춘 판과 다르면 받아요', () => {
    expect(decideAvatarSync('v2', mine('v1', 'p1'), 'me', 'p1')).toBe('download');
    expect(decideAvatarSync('v1', null, 'me', null)).toBe('download');
    expect(decideAvatarSync('v1', null, 'me', 'p1')).toBe('download');
  });

  it('이미 맞췄으면 아무것도 안 해요', () => {
    expect(decideAvatarSync('v1', mine('v1', 'p1'), 'me', 'p1')).toBe('none');
  });

  it('맞춘 적이 있는데 서버 사진이 없어졌으면 이 기기도 기본 사진으로 되돌려요', () => {
    expect(decideAvatarSync(null, mine('v1', 'p1'), 'me', 'p1')).toBe('clear-local');
  });

  it('서버에 없고 맞춘 적도 없으면 이 기기 사진을 처음 올려요', () => {
    expect(decideAvatarSync(null, null, 'me', 'p1')).toBe('upload');
    expect(decideAvatarSync(null, null, 'me', null)).toBe('none');
  });

  it('이 기기 사진이 다른 계정과 맞춘 사진이면 지금 계정에 올리지 않아요', () => {
    expect(decideAvatarSync(null, { uid: 'other', version: 'v1', id: 'p1' }, 'me', 'p1')).toBe('none');
    // 앞 사람이 로그아웃한 뒤 새로 고른 사진은 지금 쓰는 사람 것이에요
    expect(decideAvatarSync(null, { uid: 'other', version: 'v1', id: 'p1' }, 'me', 'p2')).toBe('upload');
  });

  it('다른 계정을 거쳐 돌아오면 판이 같아 보여도 내 사진을 다시 받아요', () => {
    expect(decideAvatarSync('v1', { uid: 'other', version: 'v1', id: 'p1' }, 'me', 'p1')).toBe('download');
  });
});

describe('이 기기 프로필의 주인', () => {
  beforeEach(() => localStorage.clear());

  it('다른 계정에서 받은 이름은 올리지 않고, 이 기기에서 바꾼 이름은 올려요', () => {
    writeProfileOwner({ name: { uid: 'other', value: '민지' } });
    expect(nameBelongsToOther(readProfileOwner().name, 'me', ' 민지 ')).toBe(true);
    expect(nameBelongsToOther(readProfileOwner().name, 'me', '지민')).toBe(false);
    expect(nameBelongsToOther(readProfileOwner().name, 'other', '민지')).toBe(false);
    expect(nameBelongsToOther(null, 'me', '민지')).toBe(false);
  });

  it('사진 주인을 바꿔 적어도 이름 주인은 그대로 남아요(다음에 열 때 앞 사람 이름이 올라가지 않게)', () => {
    writeProfileOwner({ name: { uid: 'other', value: '민지' } });
    writeProfileOwner({ photo: { uid: 'me', version: 'v1', id: 'p1' } });
    expect(readProfileOwner()).toEqual({ photo: { uid: 'me', version: 'v1', id: 'p1' }, name: { uid: 'other', value: '민지' } });
  });

  it('탈퇴하면 계정 id는 남기지 않고, 남은 사진·이름은 다음 계정에 올라가지 않아요', () => {
    writeProfileOwner({ photo: { uid: 'gone', version: 'v1', id: 'p1' }, name: { uid: 'gone', value: '민지' } });
    forgetProfileAccount();
    expect(JSON.stringify(localStorage)).not.toContain('gone');
    const owner = readProfileOwner();
    expect(decideAvatarSync(null, owner.photo, 'me', 'p1')).toBe('none');
    expect(nameBelongsToOther(owner.name, 'me', '민지')).toBe(true);
  });

  it('깨진 저장 값은 없는 것으로 봐요', () => {
    localStorage.setItem('tripdiary:profile-owner', '{"photo":3,"name":{"uid":"x"}}');
    expect(readProfileOwner()).toEqual({ photo: null, name: null });
    localStorage.setItem('tripdiary:profile-owner', 'oops');
    expect(readProfileOwner()).toEqual({ photo: null, name: null });
  });
});
