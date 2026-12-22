/**
 * src/ 정적 점검 (web-security-checklist): 위험한 DOM·코드 실행 API, 하드코딩된 비밀값, 허용하지 않은 외부 주소, 런타임 의존성 목록.
 * TypeScript 구문 트리로 읽어서 주석·문자열 속 단어 때문에 틀리게 걸리지 않고, 비밀값 모양은 원문(주석 포함)에서도 찾아요.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { REGION_GUIDES } from '@/domain/regionGuide';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const sourceFiles = walk(SRC).filter((file) => /\.(ts|tsx)$/.test(file));
// Windows에서도 허용 목록('src/…')과 비교되게 구분자를 /로 맞춰요
const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join('/');

interface Hit {
  file: string;
  line: number;
  what: string;
}

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function lineOf(sf: ts.SourceFile, node: ts.Node): number {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

const DANGEROUS_PROPERTIES = new Set(['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'insertAdjacentElement', 'srcdoc', 'createContextualFragment']);

function findDangerous(sf: ts.SourceFile): Hit[] {
  const hits: Hit[] = [];
  const add = (node: ts.Node, what: string) => hits.push({ file: rel(sf.fileName), line: lineOf(sf, node), what });
  const visit = (node: ts.Node) => {
    // .innerHTML / .outerHTML / .insertAdjacentHTML / el['innerHTML']
    if (ts.isPropertyAccessExpression(node) && DANGEROUS_PROPERTIES.has(node.name.text)) add(node, `.${node.name.text}`);
    if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && DANGEROUS_PROPERTIES.has(node.argumentExpression.text)) add(node, `['${node.argumentExpression.text}']`);
    // { innerHTML: ... } 객체 속성이나 구조 분해
    if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node) || ts.isBindingElement(node)) && node.name && ts.isIdentifier(node.name) && DANGEROUS_PROPERTIES.has(node.name.text)) add(node, node.name.text);
    // JSX dangerouslySetInnerHTML
    if (ts.isJsxAttribute(node) && node.name.getText(sf) === 'dangerouslySetInnerHTML') add(node, 'dangerouslySetInnerHTML');
    if (ts.isIdentifier(node) && node.text === 'dangerouslySetInnerHTML') add(node, 'dangerouslySetInnerHTML');
    // eval(...), new Function(...), Function(...), document.write(...), setTimeout("문자열")
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee) && (callee.text === 'eval' || callee.text === 'Function')) add(node, `${callee.text}()`);
      if (ts.isIdentifier(callee) && (callee.text === 'setTimeout' || callee.text === 'setInterval') && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) add(node, `${callee.text}(문자열)`);
      if (ts.isPropertyAccessExpression(callee) && ['write', 'writeln'].includes(callee.name.text) && ts.isIdentifier(callee.expression) && callee.expression.text === 'document') add(node, 'document.write');
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'createElement' && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) && ['script', 'iframe', 'object', 'embed'].includes(node.arguments[0].text)) add(node, `createElement('${node.arguments[0].text}')`);
    }
    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function') add(node, 'new Function');
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return hits;
}

describe('src/ 정적 점검', () => {
  it('소스 파일을 찾았어요 (빈 목록으로 통과하지 않게)', () => {
    expect(sourceFiles.length).toBeGreaterThan(100);
  });

  it('dangerouslySetInnerHTML · innerHTML · outerHTML · insertAdjacentHTML · eval · new Function · document.write · 동적 script/iframe이 없어요', () => {
    // 예외 한 곳: 구글 지도 공식 로더는 고정 주소(https://maps.googleapis.com)의 script를 넣어야 해요(키가 있을 때만)
    const GOOGLE_LOADER = path.join(SRC, 'platform', 'googleMaps.ts');
    const hits = sourceFiles.flatMap((file) => findDangerous(parse(file)).filter((hit) => !(file === GOOGLE_LOADER && hit.what === "createElement('script')")));
    expect(hits).toEqual([]);
    expect(readFileSync(GOOGLE_LOADER, 'utf8')).toContain("const SCRIPT_ORIGIN = 'https://maps.googleapis.com';");
  });

  it('점검기 자체가 위험한 코드를 찾아내요 (반례)', () => {
    const sample = ts.createSourceFile(
      'sample.tsx',
      [
        'const a = <div dangerouslySetInnerHTML={{ __html: x }} />;',
        'el.innerHTML = x; el["outerHTML"] = y; el.insertAdjacentHTML("beforeend", z);',
        'eval("1"); new Function("return 1"); Function("x"); document.write("x"); setTimeout("alert(1)", 1);',
        'document.createElement("script");',
        '// el.innerHTML = "주석 속 단어는 괜찮아요"',
      ].join('\n'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    const kinds = findDangerous(sample).map((hit) => hit.what);
    for (const expected of ['dangerouslySetInnerHTML', '.innerHTML', "['outerHTML']", '.insertAdjacentHTML', 'eval()', 'new Function', 'Function()', 'document.write', 'setTimeout(문자열)', "createElement('script')"]) {
      expect(kinds, expected).toContain(expected);
    }
    expect(findDangerous(sample).filter((hit) => hit.line === 5)).toEqual([]);
  });
});

// ───────────────────────── 비밀값 ─────────────────────────

const SECRET_PATTERNS: { name: string; re: RegExp }[] = [
  { name: 'JWT 모양 (eyJ….….…)', re: /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/ },
  { name: 'PEM 비밀키', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'AWS 액세스 키', re: /AKIA[0-9A-Z]{16}/ },
  { name: 'Stripe/Supabase 비밀 키 접두사', re: /\b(sk_live_|sk_test_|sb_secret_[A-Za-z0-9_-]{8,}|rk_live_)/ },
  { name: 'GitHub 토큰', re: /\b(ghp_|gho_|ghs_|github_pat_)[A-Za-z0-9_]{16,}/ },
  { name: 'Slack 토큰', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'Google API 키', re: /AIza[0-9A-Za-z_-]{30,}/ },
  { name: '긴 16진/base64 값이 비밀 이름에 대입됨', re: /(secret|password|passwd|api[_-]?key|token|private[_-]?key)\s*[:=]\s*['"`][A-Za-z0-9+/_=-]{24,}['"`]/i },
  { name: '실제 Supabase 프로젝트 주소', re: /https:\/\/[a-z0-9]{16,}\.supabase\.(co|in)/ },
];

/** service_role이라는 단어는 "그 키가 들어오면 거부한다"고 쓴 이 한 파일에서만 나와도 돼요 */
const SERVICE_ROLE_ALLOWED = new Set(['src/data/supabase/config.ts']);

describe('하드코딩된 비밀값 없음', () => {
  const targets = [...sourceFiles, path.join(ROOT, 'index.html'), path.join(ROOT, 'vercel.json'), path.join(ROOT, '.env.example'), path.join(ROOT, 'public/favicon.svg')];

  for (const { name, re } of SECRET_PATTERNS) {
    it(`${name}`, () => {
      const found = targets.filter((file) => re.test(readFileSync(file, 'utf8'))).map(rel);
      expect(found).toEqual([]);
    });
  }

  it('service_role은 거부 코드가 있는 한 파일 밖에 나오지 않아요', () => {
    const found = targets.filter((file) => /service_role/i.test(readFileSync(file, 'utf8'))).map(rel);
    expect(found.filter((file) => !SERVICE_ROLE_ALLOWED.has(file))).toEqual([]);
  });

  it('.env.example의 값은 모두 비어 있어요 (실제 키 없음)', () => {
    const lines = readFileSync(path.join(ROOT, '.env.example'), 'utf8').split('\n').filter((line) => /^[A-Z_]+=/.test(line));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((line) => line.split('=')[1]?.trim())).toEqual([]);
  });

  it('클라이언트로 나가는 VITE_ 변수 이름에 비밀을 암시하는 말이 없어요', () => {
    const names = new Set<string>();
    for (const file of sourceFiles) for (const match of readFileSync(file, 'utf8').matchAll(/VITE_[A-Z0-9_]+/g)) names.add(match[0]);
    for (const line of readFileSync(path.join(ROOT, '.env.example'), 'utf8').split('\n')) {
      const match = /^(VITE_[A-Z0-9_]+)=/.exec(line);
      if (match?.[1]) names.add(match[1]);
    }
    expect([...names].filter((name) => /SECRET|SERVICE|PRIVATE|PASSWORD/.test(name))).toEqual([]);
    // VITE_GOOGLE_MAPS_API_KEY는 브라우저용 공개 키예요(구글 콘솔에서 사이트 주소·API로 제한해서 써요).
    // 항공편 조회 키는 서버 전용 FLIGHT_API_KEY라 여기 없어요(앱은 VITE_FLIGHT_ENDPOINT 주소만 알아요).
    expect([...names].sort()).toEqual(['VITE_FLIGHT_ENDPOINT', 'VITE_GOOGLE_MAPS_API_KEY', 'VITE_GOOGLE_MAPS_MAP_ID', 'VITE_MAP_TILE_ATTRIBUTION', 'VITE_MAP_TILE_ATTRIBUTION_URL', 'VITE_MAP_TILE_URL', 'VITE_OFFLINE_WORKER', 'VITE_SUPABASE_ANON_KEY', 'VITE_SUPABASE_URL', 'VITE_TRANSLATE_ENDPOINT']);
  });

  it('로컬 환경 파일(.env, .env.local)이 저장소에 없어요', () => {
    const present = readdirSync(ROOT).filter((name) => /^\.env(\..+)?$/.test(name) && name !== '.env.example');
    expect(present).toEqual([]);
  });
});

// ───────────────────────── 외부 주소 ─────────────────────────

describe('외부 주소', () => {
  it('src의 문자열에 나오는 http(s) 주소의 호스트는 허용 목록 안에 있어요', () => {
    // tile/www.openstreetmap.org = 지도 타일·출처 링크, kiyomizudera/inari = 샘플 장소의 공식 사이트(링크로만 쓰임, 요청 안 함), 127.0.0.1 = 로컬 supabase 허용 검사, papago·translate.google = 번역 사이트 새 탭 링크(platform/translate.ts, 사람이 누를 때만 열리고 앱은 요청하지 않음)
    const allowed = new Set(['tile.openstreetmap.org', 'www.openstreetmap.org', 'www.kiyomizudera.or.jp', 'inari.jp', '127.0.0.1', 'papago.naver.com', 'translate.google.com', 'nominatim.openstreetmap.org', 'www.google.com', 'maps.googleapis.com', 'aerodatabox.p.rapidapi.com']);
    // nominatim: 직접 입력의 지도 검색(버튼을 눌렀을 때만 요청) · www.google.com: 구글 지도 새 창 링크(요청 안 함)
    // 홈 "지역 둘러보기"의 공식 사이트 주소(새 창 링크로만 쓰임, 요청 안 함)는 그 사전 파일 안에서만 허용해요
    const guideFile = path.join(SRC, 'domain', 'regionGuide.ts');
    const guideHosts = new Set(REGION_GUIDES.flatMap((region) => region.items.flatMap((item) => (item.url ? [new URL(item.url).host] : []))));
    const hosts = new Set<string>();
    for (const file of sourceFiles) {
      for (const match of readFileSync(file, 'utf8').matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)) {
        const host = match[1] ?? '';
        if (file === guideFile && guideHosts.has(host) && match[0].startsWith('https://')) continue;
        hosts.add(host);
      }
    }
    expect([...hosts].filter((host) => !allowed.has(host))).toEqual([]);
  });

  it('외부 스크립트·서체·CDN 주소를 코드나 index.html에 직접 쓰지 않아요', () => {
    const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(html).not.toMatch(/(src|href)=["']https?:\/\//i);
    expect(html).not.toMatch(/fonts\.googleapis|fonts\.gstatic|cdn\.|unpkg\.com|jsdelivr/i);
    for (const file of sourceFiles) expect(readFileSync(file, 'utf8'), rel(file)).not.toMatch(/fonts\.googleapis|fonts\.gstatic|unpkg\.com|cdn\.jsdelivr|cdnjs\./i);
  });

  it('CSS의 url()은 같은 출처뿐이에요 (src·public/fonts)', () => {
    const cssFiles = [...walk(SRC), ...walk(path.join(ROOT, 'public/fonts'))].filter((file) => file.endsWith('.css'));
    expect(cssFiles.length).toBeGreaterThan(5);
    const bad: string[] = [];
    for (const file of cssFiles) {
      for (const match of readFileSync(file, 'utf8').matchAll(/url\(\s*['"]?([^'")]+)/g)) {
        const target = match[1] ?? '';
        if (/^(https?:)?\/\//i.test(target)) bad.push(`${rel(file)} → ${target}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('base64 이미지를 코드에 박아 두지 않아요', () => {
    const bad = sourceFiles.filter((file) => /data:image\/[a-z+]+;base64,/i.test(readFileSync(file, 'utf8'))).map(rel);
    expect(bad).toEqual([]);
  });
});

// ───────────────────────── 의존성 ─────────────────────────

describe('런타임 의존성', () => {
  it('AGENT_GUIDE가 허용한 목록 밖의 런타임 의존성이 없어요', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    const allowed = new Set(['react', 'react-dom', 'react-router', 'zod', 'idb', 'leaflet', 'exifr', '@supabase/supabase-js', 'lucide-react', 'd3-geo', 'topojson-client', 'tesseract.js']);
    expect(Object.keys(pkg.dependencies).filter((name) => !allowed.has(name))).toEqual([]);
  });

  it('범위 표기가 "*"·"latest"·git/URL이 아니에요', () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    for (const [name, range] of Object.entries(pkg.dependencies)) expect(range, name).toMatch(/^[\^~]?\d+\.\d+\.\d+$/);
  });
});
