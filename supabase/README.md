# TripDiary × Supabase

**운영 프로젝트**: `tripdiary` (서울 ap-northeast-2, Free), 2026-11-26 만들고 0001~0004 적용. 주소와 공개 키(publishable)는 소스에 넣지 않고 배포 빌드 때 환경변수로만 넣어요(staticScan이 소스의 실제 프로젝트 주소를 막아요).

환경변수 `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`가 **없으면** 앱은 이 기기에만 저장하는 로컬 전용으로
완전히 동작하고, Supabase SDK도 불러오지 않아요. 아래는 클라우드(로그인·동기화·공유 링크)를 켤 때의 설정이에요.

## 1. 마이그레이션 적용

`supabase/migrations/`의 파일을 번호 순서대로 적용해요.

| 파일 | 내용 |
| --- | --- |
| `0001_init.sql` | `profiles`, `trips`(여행 묶음 JSONB + `rev` + `deleted_at` 묘비), `photos`(메타), `shared_itineraries`, `blocks`, `reports`, `saved_shared`, `shared_copies` + 모든 테이블 RLS + `push_trip()` |
| `0002_shared_rpc.sql` | `list_public_shared()`, `get_shared_by_token()`, `publish_shared()`, `copy_shared()` |
| `0003_storage_account.sql` | 비공개 Storage 버킷 `photos` + 경로 정책(`<auth.uid()>/…`), `remaining_photo_objects()`, `delete_my_account()` |
| `0004_lock_trigger_fn.sql` | 가입 트리거 함수 `handle_new_user()`의 API 실행 권한 회수 |
| `0004_lock_trigger_fn.sql` | 가입 트리거 함수 `handle_new_user()`의 API 실행 권한 회수(보안 점검 지적) |

**Supabase CLI**

```bash
supabase link --project-ref <project-ref>
supabase db push            # migrations/ 를 순서대로 적용
```

**대시보드만 쓸 때:** SQL Editor에 `0001` → `0002` → `0003` 순서로 붙여 넣고 실행해요.

로컬에서 시험할 때는 `supabase start` 후 `.env.local`에
`VITE_SUPABASE_URL=http://127.0.0.1:54321`과 출력된 anon 키를 넣어요.

## 2. 인증 설정 (Authentication → URL Configuration)

- **Site URL**: 배포 주소 (예: `https://ttotteona.vercel.app`)
- **Redirect URLs**: 앱이 쓰는 각 출처의 `/auth`를 등록해요. 앱은 BrowserRouter라 해시(`#/auth`)가 아니에요.
  - `https://<배포 주소>/auth`
  - `https://<배포 주소>/auth?mode=update` (비밀번호 재설정 복귀 — 와일드카드 `https://<배포 주소>/auth**`로 한 번에 등록해도 돼요)
  - 개발: `http://localhost:5173/auth**`, 미리보기: `http://localhost:4173/auth**`
  - Vercel 미리보기 배포를 쓰면 `https://*-<팀>.vercel.app/auth**`
- **Email provider**: 이메일 + 비밀번호 사용. "Confirm email"을 켜 두면 가입 후 인증 메일 링크로 `/auth`에 돌아와요.
- 클라이언트는 **PKCE** 흐름을 써요. 인증·재설정 메일은 요청한 같은 브라우저에서 열어야 해요.

## 3. 환경변수

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon(public) 키>
```

- 클라이언트에는 **anon 키만** 넣어요. `VITE_`로 시작하는 값은 빌드 결과물에 그대로 들어가요.
- `service_role` 키를 넣으면 앱이 알아채고 클라우드 기능을 끈 채 로컬 전용으로 동작해요(콘솔 오류). 비밀 키는 서버 함수에만 둬요.
- CSP의 `connect-src`에 `https://<project-ref>.supabase.co`(와 `wss://` — Realtime은 쓰지 않으니 없어도 돼요)를 넣어요.

## 4. 보안 모델 요약

| 대상 | 읽기 | 쓰기 |
| --- | --- | --- |
| `profiles`, `trips`, `photos`, `blocks`, `saved_shared` | 본인 행만 | 본인 행만 (anon 권한 회수) |
| `shared_itineraries` | `public`은 누구나(비로그인 포함), 본인 것은 전부. `link`는 `get_shared_by_token()`으로만 | 본인 것만. `token`·`owner_id`·`copies`는 열 권한이 없어 클라이언트가 못 바꿔요 |
| `reports` | 본인이 낸 신고만 | 추가만 (수정·삭제 불가, 같은 일정 1회) |
| `shared_copies` | 클라이언트 접근 불가 | `copy_shared()`만 |
| Storage `photos` | 경로 첫 폴더가 본인 uid인 파일만 (비공개, 서명 URL) | 같은 조건 |

- `list_public_shared()`는 호출한 사용자가 차단한 작성자를 빼고 돌려줘요. 필터: 달(1–12), 스타일, 최대 일수, 검색어. 정렬: `recent | short | popular`.
- `copy_shared()`는 로그인 사용자당 한 번만 `copies`를 올려요(작성자 본인·비로그인 복사는 세지 않아요).
- `push_trip()`은 `expected_rev`가 서버 `rev`와 같을 때만 써요(낙관적 동시성). 다르면 서버의 현재 행을 돌려주고, 클라이언트(`src/data/supabase/sync.ts`)가 받아서 항목 단위로 합쳐요.

## 5. 회원탈퇴 (데이터 주인은 사용자)

`deleteAccount()`(`src/data/supabase/auth.ts`)가 순서대로 해요.

1. Storage API로 `photos/<uid>/` 아래 파일을 모두 지워요 (Supabase는 `storage.objects`를 SQL로 직접 지우는 것을 막아요).
2. `remaining_photo_objects()`로 남은 파일이 0개인지 확인해요.
3. `delete_my_account()`가 본인의 모든 행과 `auth.users` 계정을 지워요.

이 기기에 저장된 기록은 탈퇴로 지워지지 않아요(설정의 "빈 여행장으로 시작"으로 따로 지워요).

## 6. 동기화 규칙 (요약)

- 사용자가 설정에서 클라우드 동기화를 켜고 로그인했을 때만 돌아요. 기기 기록이 원본이에요.
- 여행 단위로 `rev`/`updatedAt`을 마지막 일치 상태(base)와 비교해 한쪽만 바뀌면 그쪽을, 둘 다 바뀌면 항목 단위로 합치고
  같은 항목이 양쪽에서 다르게 바뀐 경우만 사용자에게 고르게 해요.
- 서버에 행이 없으면 삭제로 보지 않아요(빈 서버로 기기 기록을 덮어쓰지 않아요). 삭제는 `deleted_at` 묘비로만 전해져요.
- 다른 계정으로 로그인하면 동기화를 멈추고 이 기기의 기록을 새 계정에도 올릴지 물어요. 아무것도 지우지 않아요.

## 7. 클라우드 빌드 시험

- 단위 테스트: `tests/unit/data/sync.test.ts`(충돌 규칙), `tests/unit/data/syncSchema.test.ts`(지금의 Trip 스키마 왕복 — Place.local·address 등, 실제 어댑터 `SupabaseRemoteTrips`).
- 브라우저 테스트: `npm run e2e:cloud` (`playwright.cloud.config.ts`). 가짜 주소 `https://example-test.supabase.co`와 가짜 공개 키로 따로 빌드하고(포트 = `E2E_PORT` + 100, 폴더 `.e2e/cloud-<포트>`),
  서버 응답은 `tests/e2e/cloud-mock.ts`가 `page.route`로 흉내 내요. 실제 프로젝트에 요청하지 않고, 계정·메일도 만들지 않아요.
  spec 파일 이름은 `*.cloud.spec.ts` — 기본 설정(`npm run e2e`, 로컬 전용 빌드)은 이 파일들을 건너뛰어요.
- 실제 프로젝트로 직접 볼 때: `VITE_SUPABASE_URL=… VITE_SUPABASE_ANON_KEY=… npx vite build --outDir <폴더>` 후 `npx vite preview --outDir <폴더>`.
  값은 명령줄로만 넘기고 `src/`·테스트에 적지 않아요(`tests/unit/security/staticScan.test.ts`가 실제 프로젝트 주소를 막아요).

