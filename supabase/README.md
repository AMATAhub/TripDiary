# TripDiary × Supabase

**운영 프로젝트**: `tripdiary` (서울 ap-northeast-2, Free), 2026-11-26 만들고 0001~0004 적용. 주소와 공개 키(publishable)는 소스에 넣지 않고 배포 빌드 때 환경변수로만 넣어요(staticScan이 소스의 실제 프로젝트 주소를 막아요).

### 연결 상태 (2026-11-26)

| 항목 | 상태 |
| --- | --- |
| 마이그레이션 0001~0004 | 적용됨 |
| 마이그레이션 0005 (같이 편집) | **아직 운영 미적용** — `feat/collab-1`에서 작성, main에 합친 뒤 적용해요. 되돌리기 조각: `supabase/rollback/0005_push_trip_v1_guard_revert.sql`(자동 적용 안 함) |
| 보안 점검(advisor) | 남은 경고는 의도한 것: `get_shared_by_token`·`copy_shared`(비로그인 링크 조회), `delete_my_account`(본인 탈퇴)는 SECURITY DEFINER로 열어 둠, `shared_copies`는 정책 없이 클라이언트 접근 차단 |
| 앱 → 서버 | 로컬 개발 서버에서 publishable 키로 SDK 호출 확인(`list_public_shared` 200, CORS 문제 없음) |
| Vercel 환경변수 | 넣음(2026-11-26) — `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`를 Production·Preview·Development에. **다시 배포해야 운영본에 반영돼요.** Supabase 연동이 넣어 둔 `NEXT_PUBLIC_*`·`SUPABASE_*`는 Vite가 읽지 않아요(접두사가 `VITE_`가 아님) |
| 인증 URL 설정 | 함(2026-11-26) — Site URL `https://tripdiary-ashy.vercel.app`. Redirect URLs: 운영 `https://tripdiary-ashy.vercel.app/**`, `http://localhost:5173/**`, `http://localhost:4173/**` + Vercel 연동이 넣은 `tripdiary-amatacop-8457`·`tripdiary-*-amatacop-8457` 4개 |
| 운영 빌드 | 연결됨(2026-11-26) — `vercel deploy --prod`로 소스를 올려 Vercel이 `npm run build`. 운영 주소에서 로그인 화면이 클라우드 모드, 서버 RPC 200, 콘솔 오류 없음. 올리는 파일은 `.vercelignore`(빌드에 필요한 것만). 미리 빌드한 배포를 Vercel에서 "다시 배포"하면 빌드를 다시 하지 않아 환경변수가 안 들어가요 |
| 구글 로그인 | 켜짐(2026-11-26) — Google Cloud 프로젝트 `tripdiary-515908`, OAuth 클라이언트 "TripDiary Web"(외부, **프로덕션** 게시). 승인된 JS 원본: 운영 주소·`http://localhost:5173`. 리디렉션 URI: `https://<project-ref>.supabase.co/auth/v1/callback`. 요청 범위는 email·profile뿐이라 구글 앱 심사가 필요 없어요(로고를 올리면 심사가 필요해져요). Client Secret은 Supabase에만 있고 구글에서도 다시 볼 수 없어요 — 잃으면 구글 콘솔에서 새 비밀을 추가해 바꿔 넣어요. 구글 화면에는 앱 주소 대신 `<project-ref>.supabase.co`가 보여요(바꾸려면 Supabase 맞춤 도메인, 유료) |
| 가입 메일 | Supabase 기본 메일은 조직 구성원 주소로만, 시간당 몇 통만 보내요. 실사용자 가입 전에 SMTP(발신 도메인) 연결 필요 |
| 화면 연결 | 로그인(이메일·구글)·여행 동기화·탈퇴·공유 일정 모두 연결됨 — 자세한 것은 아래 "4-1. 화면 연결" |

키는 새 형식 **publishable 키(`sb_publishable_…`)**를 `VITE_SUPABASE_ANON_KEY`에 넣어요(옛 JWT anon 키도 동작하지만 따로 교체할 수 없어요). `sb_secret_…`·service_role은 넣으면 앱이 거부해요.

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
| `0005_collab.sql` | 같이 편집: `trips.updated_by`, `trip_members`, `trip_invites`, `trip_invite_attempts`, 멤버 읽기 정책, RPC(`push_trip_v2` 등 — 아래 "8. 같이 편집"), `push_trip` v1에 멤버 여행 거절, Realtime 비공개 채널 정책·신호 트리거 |

**Supabase CLI**

```bash
supabase link --project-ref <project-ref>
supabase db push            # migrations/ 를 순서대로 적용
```

**대시보드만 쓸 때:** SQL Editor에 `0001` → `0002` → `0003` → `0004` → `0005` 순서로 붙여 넣고 실행해요.

`supabase/rollback/`의 파일은 CLI가 돌리지 않아요. 소유자가 결정했을 때만 SQL Editor에서 손으로 실행해요.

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
- CSP의 `connect-src`에 `https://<project-ref>.supabase.co`와 `wss://<project-ref>.supabase.co`(같이 편집 실시간 신호 — `vercel.json`에는 이미 `wss://*.supabase.co`가 있어요)를 넣어요.

## 4. 보안 모델 요약

| 대상 | 읽기 | 쓰기 |
| --- | --- | --- |
| `profiles`, `trips`, `photos`, `blocks`, `saved_shared` | 본인 행만 | 본인 행만 (anon 권한 회수) |
| `shared_itineraries` | `public`은 누구나(비로그인 포함), 본인 것은 전부. `link`는 `get_shared_by_token()`으로만 | 본인 것만. `token`·`owner_id`·`copies`는 열 권한이 없어 클라이언트가 못 바꿔요 |
| `reports` | 본인이 낸 신고만 | 추가만 (수정·삭제 불가, 같은 일정 1회) |
| `shared_copies` | 클라이언트 접근 불가 | `copy_shared()`만 |
| `trips` (같이 편집, 0005) | 위 본인 행 + **내가 멤버인 여행 행**(`trips_select_member`, 읽기만 넓힘) | 본인 행 직접 쓰기는 그대로. 멤버의 쓰기는 `push_trip_v2()`로만 |
| `trip_members` | 내 멤버 행 + 내가 소유한 여행의 멤버 행. 다른 멤버는 `list_trip_members()`(닉네임만) | RPC만 (`accept_*`, `remove_trip_member`, `leave_trip`) |
| `trip_invites`, `trip_invite_attempts` | 클라이언트 접근 불가. 소유자는 `list_trip_invites()` | RPC만 |
| Realtime `trip:<owner_id>:<trip_id>` | 소유자·멤버(비공개 채널, `realtime.messages` 정책) | presence만 클라이언트가 보내요. broadcast는 서버 트리거만 |
| Storage `photos` | 경로 첫 폴더가 본인 uid인 파일만 (비공개, 서명 URL) | 같은 조건 |

- `list_public_shared()`는 호출한 사용자가 차단한 작성자를 빼고 돌려줘요. 필터: 달(1–12), 스타일, 최대 일수, 검색어. 정렬: `recent | short | popular`.
- `copy_shared()`는 로그인 사용자당 한 번만 `copies`를 올려요(작성자 본인·비로그인 복사는 세지 않아요).
- `push_trip()`은 `expected_rev`가 서버 `rev`와 같을 때만 써요(낙관적 동시성). 다르면 서버의 현재 행을 돌려주고, 클라이언트(`src/data/supabase/sync.ts`)가 받아서 항목 단위로 합쳐요.

## 4-1. 화면 연결

| 기능 | 화면 | 서버 |
| --- | --- | --- |
| 로그인·비밀번호 재설정 | `/auth`, 설정 | Supabase Auth (`src/data/supabase/auth.ts`) |
| 여행 동기화 | 설정의 클라우드 동기화 | `trips` + `push_trip()` (`sync.ts`) |
| 회원탈퇴 | 설정 | Storage `photos` + `delete_my_account()` |
| 공유 일정 | 탐색 "공유 일정" 탭, 공유하기 대화상자, `/shared/:token`, 복사한 여행의 출처 줄 | `list_public_shared()`(둘러보기), `get_shared_by_token()`(링크·저장한 일정·원본 확인), `shared_itineraries` 본인 행 select(내가 공유한 일정)·update(같은 여행 다시 공유 → 링크 유지)·delete(공유 멈추기), `publish_shared()`(처음 공유·링크 다시 만들기), `copy_shared()`(복사 수), `reports` insert(신고), `blocks` insert·delete(차단) — 훅 `src/features/shared/api.ts`, 규칙 `src/features/shared/cloud.ts` |

공유 일정 규칙 (클라우드 빌드에서만, 로컬 전용 빌드는 예전처럼 기기에서만 동작해요)

- 둘러보기·링크는 로그인하지 않아도 열려요. 공유하기·공유 멈추기·링크 다시 만들기·신고는 로그인해야 해요(서버 차단은 로그인했을 때만, 기기 차단은 언제나).
- 서버 공유의 작성자 id는 `owner_id`(계정 uid)예요. 로그인 전·클라우드 전에 기기에서만 만든 공유는 작성자 `local`로 남고 이 기기에서만 열려요. 그 여행을 로그인한 뒤 다시 공유하면 서버로 올리고 기기 전용 공유본을 바꿔요.
- 목록은 서버 결과 + 샘플 + 기기 전용 공유를 토큰으로 합쳐요. 서버에 닿지 못하면 "서버에 연결하지 못했어요…" 안내와 다시 시도 버튼을 보여 주고 기기에 있는 일정으로 보여 줘요. 링크 조회가 실패하면 "없어요" 대신 다시 시도를 보여 줘요.
- 토큰은 서버가 정하고 클라이언트가 못 바꿔서, 링크 다시 만들기는 새로 올리고 이전 행을 지워요(복사 수는 0부터). 서버에서 지운 공유는 되돌리기가 없어요.
- 아직 기기에만 있는 것: 저장한 일정(`saved_shared` 미사용), 다른 기기에서 한 차단 목록 읽기. 서버 필터·정렬 인자는 쓰지 않고 최근 100개를 받아 화면에서 걸러요.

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


## 8. 같이 편집 (0005, 아직 운영 미적용)

소유자가 여행에 편집자를 초대해 함께 고쳐요. 동기화는 지금처럼 여행 통째 `rev`(낙관적 동시성)이고, 바뀌면 Realtime 신호로 바로 다시 받아요. 사진은 공유하지 않아요. 모든 변경은 추가만이에요(PLATFORMS §3).

### 8-1. 테이블

| 테이블 | 내용 |
| --- | --- |
| `trips.updated_by` | 마지막으로 쓴 사용자. `push_trip_v2`가 채우고 옛 `push_trip`은 채우지 않아요. 탈퇴하면 null. 트리거 `trips_guard_updated_by`가 클라이언트 역할(`authenticated`·`anon`)의 직접 insert·update로는 값을 넣거나 바꾸지 못하게 해요(비우기만 그대로) |
| `trip_members(owner_id, trip_id, user_id, role, joined_at)` | 기본 키 `(owner_id, trip_id, user_id)`. `role`은 `owner`·`editor`·`viewer`(지금 화면은 `owner`·`editor`만). **소유자 행**(`role='owner'`, `user_id = owner_id`)은 첫 초대를 만들 때(링크·이메일) 함께 들어가요. 소유자 행만 있으면 "공유 안 함"과 같아요. 소유자 포함 **최대 10명** |
| `trip_invites` | `kind='link'`: `token_hash`(sha256)만 저장, 기본 7일·10번, 여행당 살아 있는 링크 하나. `kind='email'`: `email_lower`만 저장, 메일 발송 없음, 수락·거절·끄기 전까지 대기(기한 없음), 대기 초대는 여행당 20개·계정당 100개까지. **끝난 초대(받음·거절·끔·멤버 빼기·여행 묘비)는 `email_lower`를 비워요** |
| `trip_invite_attempts` | 모르는 링크 토큰 시도 횟수. 사용자당 1시간 창에서 10번이 넘으면 창이 끝날 때까지 `rate_limited` |

여행이 지워지면(행 삭제 — 탈퇴 포함) 멤버·초대가 연쇄로 지워져요. 묘비(`deleted_at`)만 남긴 여행은 멤버 행이 남아서 멤버도 묘비를 받아요. 묘비가 되면 트리거 `trips_revoke_invites_on_delete`가 대기 중인 초대(링크·이메일)를 끄고 주소를 비워요.

### 8-2. RPC (모두 로그인 필요, `anon` 실행 권한 없음)

| 함수 | 결과 | 규칙 |
| --- | --- | --- |
| `push_trip_v2(p_owner_id uuid, p_id text, p_payload jsonb, p_expected_rev int, p_updated_at timestamptz default null, p_deleted bool default false)` | `{ok:true, rev}` \| `{ok:false, current: {owner_id, id, rev, updated_at, synced_at, deleted_at, payload, updated_by} \| null}` | `p_owner_id` null이면 나. 소유자·편집자만 써요, 삭제(묘비)는 소유자만. 새 여행(`p_expected_rev` null)은 내 이름으로만. 편집자는 묘비를 되살리지 못해요(항상 `ok:false` + 묘비). rev 규칙은 `push_trip`과 같아요 |
| `list_trips_v2(p_since timestamptz default null)` | 행 목록 `owner_id, id, rev, updated_at, synced_at, deleted_at, payload, updated_by, role` | 내 여행 + 내가 멤버인 여행. `synced_at > p_since`만. 정렬 `owner_id, id`라 `.range()`로 나눠 받아요 |
| `create_trip_link_invite(p_trip_id text)` | `{invite_id, token, role, expires_at, max_uses}` | 내 여행만. **원래 토큰은 이때 한 번만** 와요(서버는 해시만). 이전 링크는 꺼져요. 다른 기기에서 링크를 다시 복사하려면 새로 만들어야 해요(이전 링크가 꺼짐) — 클라이언트는 만든 토큰을 기기에 기억해 다시 보여 줘요 |
| `revoke_trip_invite(p_invite_id uuid)` | boolean | 내 여행의 살아 있는 초대(링크·이메일)만 꺼요 |
| `list_trip_invites(p_trip_id text)` | 행 `id, kind, role, email, created_at, expires_at, max_uses, uses, usable` | 소유자만(남이면 빈 목록). 토큰은 없어요 |
| `get_trip_invite(p_token text)` | `{ok:true, trip_title, owner_name, role, expires_at, already_member, full}` \| `{ok:false, reason}` | 미리보기. 여행 이름·소유자 닉네임만(이메일·id 없음) |
| `accept_trip_invite(p_token text)` | `{ok:true, owner_id, trip_id, role, already_member}` \| `{ok:false, reason}` | 이미 멤버·소유자면 횟수를 안 올리고 ok |
| `invite_trip_member_by_email(p_trip_id text, p_email text)` | `{ok:true, invite_id}` | 소유자만. 주소는 소문자·앞뒤 공백 제거. 계정이 있든 없든 같은 모양(가입 여부 안 드러남). 같은 주소는 같은 초대 |
| `list_my_email_invites()` | 행 `invite_id, owner_id, trip_id, trip_title, owner_name, role, created_at` | 내 계정의 **인증된** 이메일(`auth.users.email`, `email_confirmed_at` 있음)로 온 대기 중인 초대. Apple '이메일 가리기' 중계 주소·인증 안 된 주소는 안 맞아요 → 편집 링크로 안내 |
| `accept_email_invite(p_invite_id uuid)` | `accept_trip_invite`와 같은 모양 | 내 인증된 주소로 온 초대만. 이미 받은 초대는 **지금도 멤버일 때만** `already_member`, 빠지거나 나간 뒤에는 `expired`(뺀 멤버가 같은 초대로 돌아오지 못하게) |
| `decline_email_invite(p_invite_id uuid)` | boolean | 목록에서 빼요 |
| `list_trip_members(p_owner_id uuid, p_trip_id text)` | 행 `user_id, display_name, role, joined_at, is_me` | 소유자·멤버만. 소유자가 맨 앞, 나머지는 들어온 순서. 닉네임만(이메일 없음). `user_id`는 `updated_by`·presence를 닉네임으로 바꾸는 데 써요 |
| `remove_trip_member(p_trip_id text, p_user_id uuid)` | boolean | 소유자만, 자기 자신은 못 빼요(TD003). 뺀 사람의 인증된 주소로 온 이 여행의 대기 이메일 초대도 꺼요. 편집 링크는 끄지 않아요 — 화면이 빼기 확인 창에서 "편집 링크도 끄기"를 고르면 `revoke_trip_invite`로 꺼요 |
| `leave_trip(p_owner_id uuid, p_trip_id text)` | boolean | 멤버 본인. 소유자는 못 나가요(TD003) |
| `can_join_trip_topic(p_topic text)` | boolean | Realtime 정책이 쓰는 검사. 클라이언트가 불러도 돼요 |

`reason` 값: `invalid`(모르는 토큰·내 주소가 아닌 초대), `expired`(꺼짐·기한 지남·10번 다 씀·여행 지워짐), `member_limit`(10명), `rate_limited`(get/accept 링크만).
초대 실패를 오류 대신 값으로 돌려주는 까닭: 오류를 던지면 시도 횟수 기록까지 되돌려져 제한이 안 걸려요.

### 8-3. 오류 코드 (`error.code`, PostgREST HTTP 400)

| 코드 | message | 언제 | 클라이언트가 할 일 |
| --- | --- | --- | --- |
| `TD001` | `shared_trip_requires_v2` | 옛 `push_trip`으로 멤버(소유자 말고)가 있는 여행을 씀 | 새 번들은 모든 여행을 `push_trip_v2`로 써요. 옛 번들은 동기화 오류로 보여요(새로고침 안내) |
| `TD002` | `no_trip_access` | 여행이 없거나 소유자·멤버가 아님 | 같이 쓰던 여행이면 **접근을 잃은 것**(빠짐·나감·소유자 탈퇴) → 기기 사본으로 남겨요 |
| `TD003` | `role_forbidden` | 편집자의 삭제, 보기 전용의 쓰기, 소유자의 나가기·자기 빼기 | 버튼을 숨겨요(서버는 마지막 방어) |
| `TD004` | `limit_reached` | 대기 중 이메일 초대가 여행당 20개 또는 계정당 100개 초과 | 안내 |
| `28000` / `22023` | `not authenticated` / 인자 오류(`payload id mismatch`, `invalid_email`, `invalid trip id`) | 0001과 같아요 | |

### 8-4. 클라이언트 동기화 메모

- 새 번들은 내 여행도 `push_trip_v2`·`list_trips_v2`를 써요. 옛 번들의 `from('trips').eq('owner_id', 내 uid)` 읽기 결과는 바뀌지 않아요.
- **접근을 잃은 여행 찾기**: 증분(`p_since`)으로는 "빠졌다"가 보이지 않아요. 앱을 열 때·다시 연결할 때 `list_trips_v2(null)` 전체로 받아, 같이 쓰던 여행(`owner_id ≠ 나`)이 없으면 접근을 잃은 것으로 봐요. `TD002`, `members_changed`(내 `user_id`, `left`)도 같은 신호예요.
- **막 들어온 여행**: 수락 직후에는 그 여행의 `synced_at`이 내 마지막 `p_since`보다 이를 수 있어요. 수락이 끝나면 `list_trips_v2(null)`로 받아요.
- `synced_at`은 트랜잭션 시작 시각이라 동시에 쓴 행이 조금 이른 시각으로 남을 수 있어요. `p_since`는 마지막으로 본 `synced_at`에서 몇 초 앞당겨 넣어요.
- 소유자가 지운 여행(묘비)은 멤버에게 `deleted_at`으로 와요 → 멤버 기기에는 사본을 남겨요(기획 결정).

### 8-5. Realtime 계약 (비공개 채널)

- **topic**: `trip:<owner_id>:<trip_id>` — `owner_id`는 소문자 uuid, `trip_id`는 `trips.id` 그대로(콜론이 있어도 돼요, 43번째 글자부터 끝까지가 여행 id). 예: `trip:11111111-2222-4333-8444-555555555555:trip_abc`
- **열기**: `supabase.channel(topic, { config: { private: true, presence: { key: <내 user_id> } } })` → `subscribe()`. `private: true`가 없으면 정책 검사 없는 공개 채널이 돼서 서버 신호를 받지 못해요. (다른 공개 채널을 쓰지 않으니 대시보드 Realtime 설정의 "Allow public access"를 꺼도 돼요 — 운영 적용 때 결정)
- **권한**: 소유자·멤버이고 여행이 지워지지 않았을 때만(`realtime.messages` select 정책 `trip_topic_receive`). 클라이언트는 **presence만** 보낼 수 있어요(insert 정책 `trip_topic_presence`). broadcast 보내기는 막혀 있어 가짜 신호를 못 보내요.
- **서버가 보내는 broadcast** (DB 트리거 → `realtime.send`, 멤버가 있는 여행만):

| event | payload | 언제 |
| --- | --- | --- |
| `trip_changed` | `{ owner_id, trip_id, rev, updated_by, deleted }` | 여행 행의 `rev`가 바뀔 때(소유자·편집자의 쓰기, 묘비) |
| `members_changed` | `{ owner_id, trip_id, user_id, change: 'joined' \| 'left' }` | 멤버가 들어오거나 나갈 때(빼기·나가기·탈퇴·여행 삭제 포함, 소유자 행은 빼고) |

  신호에는 여행 내용이 없어요. 받으면 `list_trips_v2(p_since)`(또는 그 여행만 골라) 다시 받아 지금처럼 합쳐요. 내가 보낸 쓰기의 신호(`updated_by = 나`이고 `rev`가 내가 받은 값)는 건너뛰어도 돼요.
- **presence (편집 중인 칸)**: `channel.track({ user_id, field, at })`
  - `user_id`: 내 uid (presence key와 같게)
  - `field`: 편집 중인 칸 경로 문자열 또는 null(보기만). 예: `trip.name`, `places.<placeId>.name`, `schedule.<itemId>.time`, `expenses.<expenseId>.amount`, `packing.<itemId>.label`. 경로 규칙은 화면·데이터 층이 정하고 서버는 내용을 보지 않아요
  - `at`: ISO 시각(오래된 표시 정리용)
  - 이름·색은 presence에 넣지 않고 `list_trip_members()`의 `display_name`과 `user_id`로 정해요(남이 이름을 꾸며 보내도 보이지 않게).
- **멤버를 뺀 뒤**: 이미 열린 채널은 액세스 토큰을 새로 받거나 다시 연결할 때까지 남을 수 있어요. 신호에 내용이 없고 데이터는 `list_trips_v2`(RLS)로만 받으므로 빠진 사람은 새 내용을 못 받아요. presence(누가 어느 칸)는 그동안 보일 수 있어요.

### 8-5-1. 운영 적용 전 확인: Realtime 메시지 파티션

- 새 프로젝트나 Realtime을 한 번도 쓰지 않은 프로젝트는 `realtime.messages`(파티션 테이블)에 파티션이 없을 수 있어요. 이때 `realtime.send`는 실패해도 WARNING만 남겨서 `trip_changed`·`members_changed` 신호가 **오류 없이 사라지고**, presence insert는 오류가 나요(2026-11-30 테스트 프로젝트 `tripdiary-test`에서 확인).
- postgres 역할로는 파티션을 만들 수 없어요. Realtime 서비스가 만들게 공개 채널에 한 번 접속하거나 broadcast를 한 번 보낸 뒤, 아래로 파티션이 있는지 확인해요.
  ```sql
  select c.relname from pg_inherits i join pg_class c on c.oid = i.inhrelid
  join pg_class p on p.oid = i.inhparent join pg_namespace n on n.oid = p.relnamespace
  where n.nspname = 'realtime' and p.relname = 'messages' order by 1;
  ```
- 테스트 프로젝트(`zqlhbbtispuskinnaosv`)에는 0001~0005가 적용돼 있고, 0005 SQL 테스트 145개가 실제 Supabase에서 통과했어요(2026-11-30). 2026-12-01 보안 수정도 테스트 프로젝트에 다시 적용했고 SQL 확인 169개가 통과했어요(2026-12-02). 운영(`qseagikryciqrebujcfw`)에는 2026-12-02에 0005를 적용했고, Realtime 파티션은 공개 채널에 한 번 접속해 만들었어요.

### 8-6. 옛 `push_trip` 거절과 되돌리기

- 0005는 `push_trip`의 인자·반환·권한을 그대로 두고 맨 앞에 검사 하나만 더해요: 내 여행에 나 말고 멤버가 있으면 `TD001`. 같이 편집을 모르는 옛 번들이 멤버의 편집을 덮어쓰지 못하게요(소유자 결정 12).
- 되돌리기: `supabase/rollback/0005_push_trip_v1_guard_revert.sql`을 SQL Editor에서 실행하면 0001의 `push_trip`으로 돌아가요. 나머지 0005는 그대로예요.

### 8-7. 탈퇴

`delete_my_account()`(0003)는 바꾸지 않았어요. 연쇄로 정리돼요: 내가 소유한 여행 → 멤버·초대 삭제(멤버에게는 `members_changed left`, 전체 목록에서 사라짐 → 기기 사본), 내가 멤버인 여행 → 멤버 행 삭제·`updated_by` null, 시도 기록 삭제. 탈퇴 화면은 "같이 쓰는 여행은 멤버에게서도 사라져요(멤버 기기에는 사본이 남아요)"를 알려야 해요.

### 8-8. 운영 적용 순서 (0005 → 웹·앱)

새 번들은 `push_trip_v2`·`list_trips_v2`가 없으면 모든 동기화가 실패해요. 그래서 **SQL을 먼저, 번들은 나중에** 올려요.

1. 운영 DB에 `0005_collab.sql`을 적용해요(SQL Editor 또는 `supabase db push`). 웹 배포·앱 스토어 빌드보다 **먼저** 해요.
2. Realtime 메시지 파티션이 있는지 확인해요(8-5-1). 없으면 공개 채널에 한 번 접속하거나 broadcast를 한 번 보내 만든 뒤 다시 확인해요.
3. 웹을 main 커밋으로 배포해요(앱 WebView도 같은 주소라 함께 바뀌어요). 스토어 앱 빌드는 그 뒤에 해요.
4. **옛 번들 안내(TD001)**: 배포 전에 열려 있던 탭·PWA 캐시·옛 앱은 `push_trip` v1을 써요. 같이 쓰는 여행(멤버가 있는 내 여행)을 올리면 `TD001`로 막혀 일반 동기화 오류로 보이고 뒤로 미뤄 다시 시도해요. 안내 문구는 "새로고침(앱은 업데이트)하면 다시 동기화돼요". 문제가 크면 소유자 결정으로 되돌리기 조각(8-6)을 실행해요.
5. 배포 직후 운영에서 로그인 → 동기화(`list_trips_v2` 200) → 편집 링크 만들기를 한 번씩 확인해요.

### 8-9. SQL 확인

`supabase/tests/0005_collab_test.sql` — 한 트랜잭션에서 시험 계정을 만들고 끝에 되돌려요. 로컬 스택(`supabase start`)에서 `psql "<supabase status 의 DB URL>" -v ON_ERROR_STOP=1 -f supabase/tests/0005_collab_test.sql`. 끝까지 가면 `ALL PASSED: N checks`. pgTAP 파일이 아니라 `supabase test db` 대상이 아니에요. 운영 DB에서는 돌리지 않아요.
