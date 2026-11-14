import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { preloadLoadVariant } from '@/app/background';
import { App } from '@/app/App';
import { preloadRoute } from '@/app/routes';
import { createAppStore } from '@/data/createStore';
import '@/ui/global.css';

// 이번 로드의 배경 사진을 store보다 먼저 불러 와요.
preloadLoadVariant();

// 원본(해시 라우팅) 주소 `/#/plan?trip=…`로 들어오면 같은 경로로 바꿔 줘요.
if (window.location.hash.startsWith('#/')) {
  window.history.replaceState(null, '', window.location.hash.slice(1));
}

// 첫 화면 코드는 저장소를 여는 동안 같이 받고, 둘 다 준비되면 그려요 (store → 화면 코드 순서로 기다리지 않게).
// 화면 코드 없이 먼저 그리면 Suspense 대기 화면(뼈대)이 커밋되고, React가 내용 공개를 최대 300ms 늦춰서
// 첫 화면 사진(LCP)이 그만큼 늦게 보였어요.
const firstRoute = preloadRoute(window.location.pathname);

const container = document.getElementById('root');
if (!container) throw new Error('root element not found');
const root = createRoot(container);

void Promise.all([createAppStore(), firstRoute]).then(([store]) => {
  // 디버그 모드에서만 E2E·디버그 패널이 store에 닿을 수 있게 열어 둬요.
  if (new URLSearchParams(window.location.search).get('debug') === '1' || sessionStorage.getItem('ttotteona:debug') === '1') {
    (window as unknown as { __ttotteona?: unknown }).__ttotteona = { store };
  }
  root.render(
    <StrictMode>
      <App store={store} />
    </StrictMode>,
  );
});
