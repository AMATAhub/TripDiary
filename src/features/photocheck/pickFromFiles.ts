/**
 * 시험: 파일 앱에서 사진 고르기 (위치 유지 시험).
 *
 * 안드로이드 Chrome은 `accept="image/*"`이면 시스템 사진 선택 창을 열고, 그 창은 GPS를 빼고 넘겨요(시각·기기는 남아요).
 * `accept="*\/*"`이면 일반 파일 선택 창(파일 앱)을 열어 원본 바이트를 그대로 받을 수 있다고 해요. 실기기에서 확인하려는 시험이에요.
 *
 * 기존 고르기(`photoPlatform.pick`)와 사진 어댑터는 그대로 둬요. 고른 파일은 늘 `photoPlatform.analyse`를 거쳐요
 * (사진이 아닌 파일은 바이트로 걸러 안내해요). 시험을 걷어 낼 때는 `FILES_PICK_TRIAL`을 false로 바꾸거나 이 파일과 버튼 줄을 지우면 돼요.
 */

/** 파일 앱에서 고르기 버튼을 보일지 (기기 판별 없이 모든 기기에서) */
/**
 * 실기기 결과(2026-11-29, Galaxy S24·Android 17): 안드로이드는 사진 위치 권한(ACCESS_MEDIA_LOCATION)이 없는 앱에
 * 넘기는 사진의 GPS를 어떤 고르기 경로든 지워요. Chrome은 이 권한이 없어서 파일 앱에서 골라도 위치가 오지 않아요.
 * 그래서 시험 버튼은 꺼 두고, 코드는 다시 시험할 때를 위해 남겨요.
 */
export const FILES_PICK_TRIAL = false;

/** 파일 앱을 열기 위한 accept 값. 사진만 거르지 않아요 (거르면 안드로이드가 사진 선택 창을 열어요) */
export const FILES_PICK_ACCEPT = '*/*';

/** 숨긴 파일 입력으로 골라요. 취소하면 빈 배열 (`photoPlatform.pick`의 웹 구현과 같은 취소·포커스 처리) */
export function pickFromFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = FILES_PICK_ACCEPT;
    input.hidden = true;
    input.setAttribute('aria-label', '파일 앱에서 사진 파일 선택');
    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onFocus);
      input.remove();
      resolve(files);
    };
    // 'cancel' 이벤트가 없는 브라우저: 창에 포커스가 돌아오고 잠시 뒤에도 변화가 없으면 취소로 봐요
    const onFocus = () => setTimeout(() => finish(Array.from(input.files ?? [])), 1500);
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => finish([]));
    window.addEventListener('focus', onFocus, { once: true });
    document.body.append(input);
    input.click();
  });
}
