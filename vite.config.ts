import { defineConfig } from 'vitest/config';
import { type Connect, type Plugin, build as viteBuild, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { siteOrigin } from './api/_lib/siteOrigin';
import { flightResponseHeaders, handleFlightRequest } from './src/platform/flightData';

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

const BOOT_ENTRY = fileURLToPath(new URL('./src/app/boot.ts', import.meta.url));
const WORKER_ENTRY = fileURLToPath(new URL('./src/platform/offline/worker.ts', import.meta.url));
const KILL_WORKER_ENTRY = fileURLToPath(new URL('./src/platform/offline/killWorker.ts', import.meta.url));
const FEATURES_DIR = fileURLToPath(new URL('./src/features/', import.meta.url));

interface ChunkLike {
  type: 'chunk';
  fileName: string;
  isEntry: boolean;
  facadeModuleId: string | null;
  imports: string[];
  viteMetadata?: { importedCss: Set<string> };
}

/** 다른 파일에 기대지 않는 스크립트 하나(IIFE)로 묶어요. boot.ts는 앱 코드와 나눠 쓰는 조각이 있으면 그 파일을 받을 때까지 기다리게 되고, 서비스 워커는 파일 하나여야 해요. */
async function bundleAlone(entry: string): Promise<string> {
  const result = await viteBuild({
    configFile: false,
    logLevel: 'silent',
    build: { write: false, target: 'es2022', minify: true, lib: { entry, formats: ['iife'], name: 'ttotteonaBoot' } },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((item) => ('output' in item ? item.output : []));
  const chunk = outputs.find((item) => item.type === 'chunk');
  if (!chunk || chunk.type !== 'chunk') throw new Error(`bundle missing: ${entry}`);
  return chunk.code;
}

/**
 * 첫 화면 미리 받기 (src/app/boot.ts). 빌드에서만 해요(개발 서버는 그대로).
 * - boot.ts를 따로, 혼자 도는 스크립트로 빌드해서(index.html의 module script는 Vite가 앱 코드 하나로 합쳐요)
 *   `<head>` 맨 앞에 async로 붙여요. 받자마자 실행돼요(앱 코드를 기다리지 않아요).
 * - 화면(기능 폴더)마다 첫 화면에 필요한 JS·CSS 중 앱 코드에 없는 것을 `<meta name="route-assets">`에 적어요.
 *   boot.ts가 지금 주소의 것만 골라 받아요. HTML은 오래 캐시하지 않아서 표가 파일 이름과 어긋나지 않아요.
 */
function bootPreload(): Plugin {
  let bootFile = '';
  return {
    name: 'ttotteona-boot-preload',
    apply: 'build',
    async buildStart() {
      const code = await bundleAlone(BOOT_ENTRY);
      bootFile = `assets/boot-${createHash('sha256').update(code).digest('hex').slice(0, 10)}.js`;
      this.emitFile({ type: 'asset', fileName: bootFile, source: code });
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html;
        const chunks = Object.values(ctx.bundle).filter((item): item is typeof item & ChunkLike => item.type === 'chunk');
        const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
        const closure = (start: string): Set<string> => {
          const seen = new Set<string>();
          const visit = (file: string) => {
            if (seen.has(file)) return;
            seen.add(file);
            byFile.get(file)?.imports.forEach(visit);
          };
          visit(start);
          return seen;
        };
        const cssOf = (files: Set<string>) => new Set([...files].flatMap((file) => [...(byFile.get(file)?.viteMetadata?.importedCss ?? [])]));
        const entry = chunks.find((chunk) => chunk.isEntry && chunk.facadeModuleId?.endsWith('index.html'));
        if (!entry || !bootFile) throw new Error('boot-preload: entry chunk or boot script not found');
        const initial = closure(entry.fileName);
        const initialCss = cssOf(initial);

        const table: Record<string, { js: string[]; css: string[] }> = {};
        for (const chunk of chunks) {
          const id = chunk.facadeModuleId ?? '';
          const match = id.startsWith(FEATURES_DIR) ? /^([\w-]+)\/index\.tsx$/.exec(id.slice(FEATURES_DIR.length)) : null;
          if (!match?.[1] || chunk.isEntry) continue;
          const files = closure(chunk.fileName);
          table[match[1]] = {
            js: [...files].filter((file) => !initial.has(file)).map((file) => `/${file}`),
            css: [...cssOf(files)].filter((file) => !initialCss.has(file)).map((file) => `/${file}`),
          };
        }
        const meta = `<meta name="route-assets" content="${JSON.stringify(table).replace(/"/g, '&quot;')}" />`;
        const script = `<script async src="/${bootFile}"></script>`;
        return html.replace(/(<meta name="viewport"[^>]*>)/, `$1\n    ${meta}\n    ${script}`);
      },
    },
  };
}

/**
 * 개발·미리보기 서버에서도 `/api/flight`(항공편 조회)가 동작하게 해요. 배포에서는 api/flight.ts 서버 함수가 맡아요.
 * 키는 서버 쪽에서만 읽어요: `.env.local`의 `FLIGHT_API_KEY`(예전 이름 `VITE_FLIGHT_API_KEY`도 읽어요). 브라우저 코드는 키를 몰라요.
 */
/**
 * 항공권 캡처 글자 인식(src/platform/ocr.ts)에 쓰는 파일을 우리 도메인 /ocr/ 에서 내줘요 (외부 CDN 없음).
 * 개발 서버는 node_modules에서 바로 읽고, 빌드는 dist/ocr/ 로 복사해요. LSTM 판독만 쓰니 lstm 코어 세 가지(기기 지원에 따라 하나만 받아요)만 넣어요.
 */
const OCR_FILES: Record<string, string> = {
  'ocr/worker.min.js': 'node_modules/tesseract.js/dist/worker.min.js',
  'ocr/core/tesseract-core-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js',
  'ocr/core/tesseract-core-simd-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js': 'node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'ocr/lang/eng.traineddata.gz': 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
};

function ocrAssets(): Plugin {
  const read = (name: string) => readFileSync(fileURLToPath(new URL(`./${OCR_FILES[name]}`, import.meta.url)));
  const serve: Connect.NextHandleFunction = (req, res, next) => {
    const name = (req.url ?? '').split('?')[0]?.replace(/^\//, '') ?? '';
    if (!OCR_FILES[name]) return next();
    res.setHeader('Content-Type', name.endsWith('.gz') ? 'application/gzip' : 'text/javascript');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(read(name));
  };
  return {
    name: 'ocr-assets',
    configureServer(server) {
      server.middlewares.use(serve);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serve);
    },
    generateBundle() {
      for (const fileName of Object.keys(OCR_FILES)) this.emitFile({ type: 'asset', fileName, source: read(fileName) });
    },
  };
}

/**
 * "인터넷 없이 열기" 서비스 워커 /sw.js (src/platform/offline/worker.ts, docs/design/offline.md). 빌드에서만 만들어요.
 * 맨 앞에 이 배포의 id와 담을 파일(/assets의 코드·CSS 전부, 글자 인식 파일은 빼요)을 적어요. 배포마다 내용이 달라서 브라우저가 새 배포를 알아봐요.
 * 모두 끄기: 환경 변수 VITE_OFFLINE_WORKER=off로 배포하면 스스로 물러나는 워커가 나가요.
 */
function offlineWorker(): Plugin {
  let off = false;
  return {
    name: 'offline-worker',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      off = config.env.VITE_OFFLINE_WORKER === 'off';
    },
    async generateBundle(_options, bundle) {
      const code = await bundleAlone(off ? KILL_WORKER_ENTRY : WORKER_ENTRY);
      if (off) {
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: code });
        return;
      }
      const html = bundle['index.html'];
      const entry = Object.values(bundle).find((item) => item.type === 'chunk' && item.isEntry && item.facadeModuleId?.endsWith('index.html'));
      if (!entry || html?.type !== 'asset' || !String(html.source).includes(entry.fileName)) throw new Error('offline-worker: index.html or entry not found');
      const files = Object.keys(bundle)
        .filter((file) => /^assets\/.+\.(js|css)$/.test(file))
        .map((file) => `/${file}`)
        .sort();
      // 저장한 HTML은 응답 머리말(CSP)까지 담겨요 → 머리말만 바꾼 배포도 새 묶음이에요
      const headers = readFileSync(new URL('./vercel.json', import.meta.url), 'utf8');
      const id = createHash('sha256').update(JSON.stringify([html.source, files, code, headers])).digest('hex').slice(0, 12);
      const build = { id, entry: `/${entry.fileName}`, files };
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const OFFLINE_BUILD=${JSON.stringify(build)};\n${code}` });
    },
  };
}

/** index.html의 %SITE_ORIGIN%을 배포 주소로 채워요 (api/_lib/siteOrigin.ts). */
function siteOriginHtml(): Plugin {
  return {
    name: 'site-origin-html',
    transformIndexHtml: { order: 'pre', handler: (html) => html.replaceAll('%SITE_ORIGIN%', siteOrigin(process.env)) },
  };
}

function flightApi(): Plugin {
  let key: string | undefined;
  let routesKey: string | undefined;
  const handle: Connect.NextHandleFunction = (req, res, next) => {
    if (req.method !== 'GET') return next();
    const url = new URL(req.url ?? '/', 'http://localhost');
    void handleFlightRequest(url.searchParams, key, (input, init) => fetch(input, init), new Date(), routesKey).then((result) => {
      res.statusCode = result.status;
      for (const [name, value] of Object.entries(flightResponseHeaders(result.status))) res.setHeader(name, value);
      res.end(JSON.stringify(result.body));
    }, next);
  };
  return {
    name: 'ttotteona-flight-api',
    configResolved(config) {
      const env = loadEnv(config.mode, config.root, '');
      key = (process.env.FLIGHT_API_KEY ?? env.FLIGHT_API_KEY ?? env.VITE_FLIGHT_API_KEY ?? '').trim() || undefined;
      routesKey = (process.env.AIRLABS_API_KEY ?? env.AIRLABS_API_KEY ?? '').trim() || undefined;
    },
    configureServer(server) {
      server.middlewares.use('/api/flight', handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/flight', handle);
    },
  };
}
export default defineConfig({
  plugins: [react(), siteOriginHtml(), bootPreload(), flightApi(), ocrAssets(), offlineWorker()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { host: true, port: 5173, allowedHosts: true, headers: securityHeaders },
  preview: { host: true, port: 4173, allowedHosts: true, headers: securityHeaders },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'app', tags: ['$initial'], priority: 30 },
            { name: 'app', test: /src[\\/]domain[\\/](trip|destinations)\.ts$/, priority: 25 },
            { name: 'icons', test: /node_modules[\\/]lucide-react[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
    setupFiles: ['tests/unit/setup.ts'],
    coverage: { provider: 'v8', include: ['src/domain/**'], thresholds: { lines: 80 } },
  },
});
