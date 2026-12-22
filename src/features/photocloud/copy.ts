import { isCloudConfigured } from '@/data/supabase/config';

/** 사진을 고르기 전 안내에 쓰는 한 줄. 실제 동작 그대로: 로그인한 뒤 넣은 사진은 저절로 계정에 저장돼요 */
export function photoStorageLine(): string {
  return isCloudConfigured()
    ? '분석은 이 기기 안에서만 해요. 로그인했으면 작게 줄인 사진과 촬영 정보(시각·위치·기종)를 내 계정에 저장해 다른 기기에서도 보여요. 다른 사람은 볼 수 없어요.'
    : '분석은 이 기기 안에서만 해요. 사진은 서버로 올라가지 않아요.';
}
