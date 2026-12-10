/**
 * 항공권 캡처 글자 인식(OCR) — 이 기기(브라우저·앱 WebView) 안에서만 읽어요. 사진은 어디로도 보내지 않아요.
 * 판독 엔진(tesseract.js)은 캡처를 고른 뒤에야 불러와요(첫 화면 번들에 없음).
 * worker·wasm·영어 글자 데이터는 우리 도메인의 /ocr/ 에서 받아요(외부 CDN 없음, vite.config.ts의 ocrAssets).
 * 한 번 받은 글자 데이터는 브라우저 저장소(IndexedDB)에 남아 다음부터 빨라요.
 */

export type OcrStage = 'load' | 'read';

/** user_defined_dpi: 화면 캡처에는 해상도 정보가 없어서, 정해 두지 않으면 엔진이 추정하며 콘솔에 경고를 남겨요. */
/** 숫자·영문 대문자(편명·공항 코드·시각)는 영어 모델이 한국어 모델보다 훨씬 정확해요. 줄 모양은 그대로(psm 4). */
const PAGE_MODE_SINGLE_COLUMN = '4';

export async function readImageText(image: Blob, onProgress?: (stage: OcrStage, progress: number) => void): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const base = new URL('/ocr/', window.location.origin).href;
  const worker = await createWorker('eng', 1, {
    workerPath: `${base}worker.min.js`,
    corePath: `${base}core`,
    langPath: `${base}lang`,
    gzip: true,
    // CSP: worker는 우리 도메인 파일에서 바로 띄워요(blob: 주소를 만들지 않아요)
    workerBlobURL: false,
    logger: (message: { status: string; progress: number }) => {
      if (!onProgress) return;
      onProgress(message.status === 'recognizing text' ? 'read' : 'load', message.progress);
    },
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PAGE_MODE_SINGLE_COLUMN as never, preserve_interword_spaces: '1', user_defined_dpi: '300' });
    const { data } = await worker.recognize(image);
    return data.text;
  } finally {
    await worker.terminate();
  }
}
