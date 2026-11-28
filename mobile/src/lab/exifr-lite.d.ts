// exifr 기본 진입점(full.umd.js)에는 동적 import()가 있어 Hermes가 컴파일하지 못해요.
// 그래서 JPEG·HEIC를 읽는 lite 묶음을 바로 불러오고, 타입은 exifr 것을 그대로 써요.
declare module 'exifr/dist/lite.umd.js' {
  export { parse } from 'exifr';
}
