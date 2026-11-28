// 세계지도 나라 모양 미리 그리기(JSON 읽기 + topojson 풀기 + 투영). 화면을 그리는 스레드를 막지 않게 따로 돌려요.
import { projectWorldBytes } from './worldGeo';

interface Request {
  id: number;
  bytes: ArrayBuffer;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = (event) => {
  const { id, bytes } = event.data;
  try {
    scope.postMessage({ id, countries: projectWorldBytes(bytes) });
  } catch (error) {
    scope.postMessage({ id, error: String(error) });
  }
};
