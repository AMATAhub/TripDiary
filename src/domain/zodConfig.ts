/**
 * zod 4는 첫 파싱 때 `new Function("")`으로 eval 가능 여부를 떠봐요. 운영 CSP(script-src 'self')에서는
 * 이 프로브가 매번 위반 기록과 콘솔 오류를 만들어요. jitless로 프로브를 건너뛰어요.
 * zod 스키마를 만드는 모든 모듈이 `import './zodConfig'`를 zod보다 먼저 가져와야 해요.
 */
import { z } from 'zod';

z.config({ jitless: true });
