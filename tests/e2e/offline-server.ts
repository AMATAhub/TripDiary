/**
 * "인터넷 없이 열기" E2E용 작은 정적 서버. 배포를 바꾸고(swap), 답을 멈추고(hang), 아예 내릴 수(stop) 있어요.
 * 다시쓰기와 응답 헤더(CSP 포함)는 vercel.json을 그대로 읽어요 — 배포에서만 다른 일이 생기지 않게요.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { type Server, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import path from 'node:path';

const config = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
  rewrites: { source: string; destination: string; has?: unknown }[];
  headers: { source: string; headers: { key: string; value: string }[] }[];
};
const spa = new RegExp(`^${config.rewrites.find((rule) => rule.destination === '/index.html')?.source ?? ''}$`);
const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', json: 'application/json', webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', woff2: 'font/woff2', ico: 'image/x-icon' };

/** 배포 하나를 만들어요. 환경 값이 다르면 다른 배포(파일 이름이 달라요)가 돼요. */
export async function buildSite(outDir: string, env: Record<string, string> = {}): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn('npx', ['vite', 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], { env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
    let log = '';
    child.stderr.on('data', (chunk: Buffer) => (log += chunk.toString()));
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`vite build: ${log}`))));
  });
  return path.resolve(outDir);
}

export class SiteServer {
  readonly requests: string[] = [];
  /** 'hang': 연결은 받지만 답하지 않아요 · 'error': 503 */
  mode: 'ok' | 'hang' | 'error' = 'ok';
  port = 0;
  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();

  constructor(private dir: string) {}

  get origin(): string {
    return `http://localhost:${this.port}`;
  }

  swap(dir: string): void {
    this.dir = dir;
  }

  entry(): string {
    return /<script type="module"[^>]*src="([^"]+)"/.exec(readFileSync(path.join(this.dir, 'index.html'), 'utf8'))?.[1] ?? '';
  }

  async start(): Promise<void> {
    const server = createServer((req, res) => {
      const { pathname, search } = new URL(req.url ?? '/', this.origin);
      this.requests.push(`${req.method} ${pathname}${search}`);
      if (this.mode === 'hang') return;
      if (this.mode === 'error') {
        res.writeHead(503, { 'Content-Type': 'text/plain' }).end('unavailable');
        return;
      }
      void this.send(pathname, res);
    });
    server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.on('close', () => this.sockets.delete(socket));
    });
    await new Promise<void>((resolve) => server.listen(this.port, 'localhost', resolve));
    this.port = (server.address() as AddressInfo).port;
    this.server = server;
  }

  private async send(pathname: string, res: ServerResponse): Promise<void> {
    for (const rule of config.headers) {
      if (new RegExp(`^${rule.source}$`).test(pathname)) for (const { key, value } of rule.headers) res.setHeader(key, value);
    }
    const file = pathname !== '/' && !pathname.startsWith('/api/') ? path.join(this.dir, path.normalize(decodeURIComponent(pathname))) : '';
    for (const candidate of [file, spa.test(pathname) ? path.join(this.dir, 'index.html') : '']) {
      if (!candidate.startsWith(this.dir)) continue;
      try {
        const body = await readFile(candidate);
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(candidate).slice(1)] ?? 'application/octet-stream' }).end(body);
        return;
      } catch {
        /* 다음 후보 */
      }
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
  }

  /** 서버를 아예 내려요 (연결 거절) */
  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    for (const socket of this.sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}
