-- ═══════════════════════════════════════════════════════════════════════════
-- TripDiary — 0005 같이 편집 (멤버·초대·실시간 신호)
--
-- 모두 추가만 해요(docs/PLATFORMS.md §3). 바뀌는 옛 함수는 push_trip 하나이고, 인자·반환 모양은
-- 그대로 두고 "멤버가 있는 여행이면 거절" 검사만 더해요. 되돌리기: supabase/rollback/0005_push_trip_v1_guard_revert.sql
--
-- 새로 생기는 것
--   * trips.updated_by           마지막으로 쓴 사용자(소유자·편집자). 탈퇴하면 null. 클라이언트가 직접 못 바꿔요(트리거)
--   * trip_members               여행 멤버. 소유자 행은 첫 초대를 만들 때 함께 넣어요(role='owner')
--   * trip_invites               편집 링크(token_hash, 7일, 10번) + 이메일 초대(email_lower, 수락 전까지 대기)
--   * trip_invite_attempts       잘못된 링크 토큰 시도 횟수(사용자당 1시간 10번)
--   * RLS trips_select_member    멤버는 그 여행 행을 읽을 수 있어요(읽기만 넓혀요. 쓰기는 RPC로만)
--   * RPC push_trip_v2, list_trips_v2, create_trip_link_invite, revoke_trip_invite, list_trip_invites,
--         get_trip_invite, accept_trip_invite, invite_trip_member_by_email, list_my_email_invites,
--         accept_email_invite, decline_email_invite, list_trip_members, remove_trip_member, leave_trip,
--         can_join_trip_topic
--   * Realtime: 비공개 채널 topic `trip:<owner_id>:<trip_id>` — realtime.messages RLS로 소유자·멤버만,
--     trips 쓰기 → 'trip_changed', 멤버 바뀜 → 'members_changed' (서버가 보내요), presence(편집 중인 칸)
--   * 트리거 trips_guard_updated_by(클라이언트 직접 쓰기로 updated_by 못 바꿈),
--     trips_revoke_invites_on_delete(여행이 묘비가 되면 대기 중인 초대를 끄고 이메일 주소를 비움)
--
-- 오류 코드 (SQLSTATE, supabase-js 의 error.code 로 와요)
--   TD001 shared_trip_requires_v2  옛 push_trip 으로 멤버가 있는 여행을 쓰려 함
--   TD002 no_trip_access           여행이 없거나 소유자·멤버가 아님(빠졌거나 여행이 지워짐)
--   TD003 role_forbidden           역할이 모자람(편집자의 삭제, 보기 전용의 쓰기, 소유자의 나가기 등)
--   TD004 limit_reached            대기 중인 이메일 초대가 여행당 20개, 계정당 100개를 넘음
--   28000 not authenticated, 22023 잘못된 인자 (0001 과 같아요)
--   초대 수락·조회의 실패(만료·인원 초과·시도 제한)는 오류가 아니라 { ok:false, reason } 으로 돌려줘요.
--   (오류를 던지면 시도 횟수 기록까지 되돌려져서 제한이 동작하지 않아요.)
-- ═══════════════════════════════════════════════════════════════════════════

-- ───────────────────────────── trips.updated_by ─────────────────────────────

alter table public.trips
  add column updated_by uuid references auth.users (id) on delete set null;
comment on column public.trips.updated_by is
  '마지막으로 이 행을 쓴 사용자(push_trip_v2 가 채워요). 옛 push_trip 은 채우지 않아요. 탈퇴하면 null. 클라이언트 직접 쓰기로는 못 바꿔요.';

create index trips_updated_by_idx on public.trips (updated_by) where updated_by is not null;

-- 소유자는 0001 정책(trips_insert_own·trips_update_own)으로 trips 를 직접 쓸 수 있어요. 그 길로
-- updated_by 를 다른 멤버로 꾸미지 못하게, 클라이언트 역할(authenticated·anon)의 쓰기에서는 값을 되돌려요.
-- push_trip_v2(security definer)는 함수 소유자로 돌아서 이 검사에 걸리지 않아요.
-- 열 권한 회수(revoke update (updated_by))는 표 전체 update 권한이 있으면 효과가 없어서 트리거로 해요.
-- null 로 비우는 것은 그대로 둬요(탈퇴 연쇄 on delete set null 과 부딪히지 않게요).
create or replace function public.trips_guard_updated_by()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') and new.updated_by is not null then
    if tg_op = 'INSERT' then
      new.updated_by := null;
    elsif new.updated_by is distinct from old.updated_by then
      new.updated_by := old.updated_by;
    end if;
  end if;
  return new;
end;
$$;
comment on function public.trips_guard_updated_by() is
  '트리거 전용: 클라이언트가 trips.updated_by 를 직접 넣거나 바꾸지 못하게 해요(push_trip_v2 만 채워요).';

create trigger trips_guard_updated_by
  before insert or update on public.trips
  for each row
  execute function public.trips_guard_updated_by();

revoke execute on function public.trips_guard_updated_by() from public, anon, authenticated;

-- ───────────────────────────── trip_members ─────────────────────────────
-- 소유자 행(role='owner', user_id = owner_id)은 첫 초대를 만들 때(또는 수락할 때) 함께 들어가요.
-- 소유자 행만 있는 여행은 "공유 안 함"과 같아요(push_trip v1 도 그대로 써요).

create table public.trip_members (
  owner_id  uuid not null,
  trip_id   text not null,
  user_id   uuid not null references auth.users (id) on delete cascade,
  role      text not null check (role in ('owner', 'editor', 'viewer')),
  joined_at timestamptz not null default now(),
  primary key (owner_id, trip_id, user_id),
  foreign key (owner_id, trip_id) references public.trips (owner_id, id) on delete cascade,
  constraint trip_members_owner_role check ((role = 'owner') = (user_id = owner_id))
);
comment on table public.trip_members is
  '같이 편집하는 여행의 멤버. 소유자 포함 최대 10명. 쓰기는 RPC(accept_*, remove_trip_member, leave_trip)로만 해요.';

create index trip_members_user_idx on public.trip_members (user_id);

alter table public.trip_members enable row level security;

-- 내 멤버 행, 그리고 내가 소유한 여행의 멤버 행만 보여요. 다른 멤버 목록은 list_trip_members() 로(닉네임만).
create policy trip_members_select_self_or_owner on public.trip_members
  for select to authenticated
  using (user_id = (select auth.uid()) or owner_id = (select auth.uid()));

revoke all on public.trip_members from anon, authenticated;
grant select on public.trip_members to authenticated;

-- 멤버는 그 여행 행을 읽을 수 있어요(옛 정책 trips_select_own 에 OR 로 더해져요).
-- 옛 앱은 trips 를 owner_id = 내 uid 로 걸러 읽어서 결과가 바뀌지 않아요.
create policy trips_select_member on public.trips
  for select to authenticated
  using (exists (
    select 1 from public.trip_members m
     where m.owner_id = trips.owner_id
       and m.trip_id = trips.id
       and m.user_id = (select auth.uid())));

-- ───────────────────────────── trip_invites ─────────────────────────────
-- kind='link'  : 원래 토큰은 저장하지 않고 sha256 만 둬요. 원래 토큰은 만들 때 한 번만 돌려줘요.
--                기본 7일, 10번까지. 여행당 살아 있는 링크는 하나(새로 만들면 이전 것은 꺼져요).
-- kind='email' : 메일은 보내지 않아요. 그 이메일(인증된 주소)로 로그인한 사람에게만 보여요. 기한 없음.
--                받기·거절·끄기(멤버 빼기로 꺼진 것 포함) 때 email_lower 를 비워요. 주소는 대기 중에만 남아요.
-- 클라이언트는 이 테이블을 직접 못 읽어요(정책 없음). 소유자는 list_trip_invites() 로 봐요.

create table public.trip_invites (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null,
  trip_id     text not null,
  kind        text not null check (kind in ('link', 'email')),
  role        text not null default 'editor' check (role in ('editor', 'viewer')),
  token_hash  bytea unique check (token_hash is null or octet_length(token_hash) = 32),
  email_lower text check (email_lower is null or (char_length(email_lower) between 3 and 254 and email_lower = lower(email_lower))),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz default (now() + interval '7 days'),
  max_uses    integer not null default 10 check (max_uses between 1 and 10),
  uses        integer not null default 0 check (uses >= 0),
  revoked_at  timestamptz,
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  declined_at timestamptz,
  foreign key (owner_id, trip_id) references public.trips (owner_id, id) on delete cascade,
  constraint trip_invites_uses_max check (uses <= max_uses),
  constraint trip_invites_shape check (
    (kind = 'link' and token_hash is not null and email_lower is null and expires_at is not null)
    or (kind = 'email' and token_hash is null
        and (email_lower is not null or revoked_at is not null or accepted_at is not null or declined_at is not null))
  )
);
comment on table public.trip_invites is
  '같이 편집 초대. link 는 토큰 해시만, email 은 대기 중에만 소문자 주소를 둬요(끝나면 비워요). 클라이언트 직접 접근 불가(RPC 전용).';

create index trip_invites_trip_idx on public.trip_invites (owner_id, trip_id);
create unique index trip_invites_email_pending_idx on public.trip_invites (owner_id, trip_id, email_lower)
  where kind = 'email' and revoked_at is null and accepted_at is null and declined_at is null;
create index trip_invites_email_lookup_idx on public.trip_invites (email_lower)
  where kind = 'email' and revoked_at is null and accepted_at is null and declined_at is null;
-- 탈퇴(auth.users 삭제) 때 on delete set null 이 이 열을 찾아요 (advisor unindexed_foreign_keys)
create index trip_invites_accepted_by_idx on public.trip_invites (accepted_by) where accepted_by is not null;

alter table public.trip_invites enable row level security;
revoke all on public.trip_invites from anon, authenticated;

-- ───────────────────────────── 링크 토큰 시도 제한 ─────────────────────────────
-- 모르는 토큰(해시가 없는 토큰)으로 조회·수락하면 1번 세요. 1시간 창에서 10번이 넘으면
-- 창이 끝날 때까지 get_trip_invite·accept_trip_invite 가 { ok:false, reason:'rate_limited' } 를 돌려줘요.
-- 토큰은 244비트 무작위라 추측은 사실상 불가능하고, 이 제한은 자동화된 두드리기를 늦추는 용도예요.

create table public.trip_invite_attempts (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  window_start timestamptz not null default now(),
  failures     integer not null default 0 check (failures >= 0)
);
comment on table public.trip_invite_attempts is '모르는 초대 토큰 시도 횟수(사용자당 1시간 창). 클라이언트 접근 불가.';

alter table public.trip_invite_attempts enable row level security;
revoke all on public.trip_invite_attempts from anon, authenticated;

-- ───────────────────────────── 내부 도우미 (API 로 못 불러요) ─────────────────────────────

create or replace function public.collab_invite_rate_limited(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.trip_invite_attempts a
     where a.user_id = p_uid
       and a.window_start > now() - interval '1 hour'
       and a.failures >= 10);
$$;
comment on function public.collab_invite_rate_limited(uuid) is '내부용: 이 사용자가 1시간 창에서 모르는 토큰을 10번 넘게 시도했는지.';

create or replace function public.collab_note_invite_failure(p_uid uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.trip_invite_attempts as a (user_id, window_start, failures)
  values (p_uid, now(), 1)
  on conflict (user_id) do update
     set failures     = case when a.window_start > now() - interval '1 hour' then a.failures + 1 else 1 end,
         window_start = case when a.window_start > now() - interval '1 hour' then a.window_start else now() end;
$$;
comment on function public.collab_note_invite_failure(uuid) is '내부용: 모르는 초대 토큰 시도를 1번 세요.';

create or replace function public.collab_ensure_owner_member(p_owner_id uuid, p_trip_id text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.trip_members (owner_id, trip_id, user_id, role)
  values (p_owner_id, p_trip_id, p_owner_id, 'owner')
  on conflict (owner_id, trip_id, user_id) do nothing;
$$;
comment on function public.collab_ensure_owner_member(uuid, text) is '내부용: 여행의 소유자 멤버 행을 (없으면) 넣어요.';

-- 멤버 한 명을 넣어요. 호출하는 쪽이 trips 행을 for update 로 잡은 뒤에 불러요(인원 수 경쟁 방지).
-- 결과: 'joined' | 'already_member' | 'member_limit'
create or replace function public.collab_add_member(p_owner_id uuid, p_trip_id text, p_user_id uuid, p_role text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_user_id = p_owner_id
     or exists (select 1 from public.trip_members m
                 where m.owner_id = p_owner_id and m.trip_id = p_trip_id and m.user_id = p_user_id) then
    return 'already_member';
  end if;
  perform public.collab_ensure_owner_member(p_owner_id, p_trip_id);
  select count(*) into v_count from public.trip_members m
   where m.owner_id = p_owner_id and m.trip_id = p_trip_id;
  if v_count >= 10 then  -- 소유자 포함 최대 10명
    return 'member_limit';
  end if;
  insert into public.trip_members (owner_id, trip_id, user_id, role)
  values (p_owner_id, p_trip_id, p_user_id, p_role);
  return 'joined';
end;
$$;
comment on function public.collab_add_member(uuid, text, uuid, text) is '내부용: 멤버를 넣어요(소유자 포함 10명까지).';

revoke execute on function public.collab_invite_rate_limited(uuid) from public, anon, authenticated;
revoke execute on function public.collab_note_invite_failure(uuid) from public, anon, authenticated;
revoke execute on function public.collab_ensure_owner_member(uuid, text) from public, anon, authenticated;
revoke execute on function public.collab_add_member(uuid, text, uuid, text) from public, anon, authenticated;

-- ───────────────────────────── push_trip (v1) — 멤버 여행 거절 ─────────────────────────────
-- 인자·반환 모양은 0001 그대로예요. 달라진 점은 하나: 내 여행에 나 말고 멤버가 있으면
-- TD001 'shared_trip_requires_v2' 오류를 던져요. 같이 편집을 모르는 옛 번들이 멤버의 편집을 덮어쓰지 못하게요.
-- 되돌리기: supabase/rollback/0005_push_trip_v1_guard_revert.sql

create or replace function public.push_trip(
  p_id text,
  p_payload jsonb,
  p_expected_rev integer,
  p_updated_at timestamptz,
  p_deleted boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.trips%rowtype;
  v_rev integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  -- 0005: 같이 편집하는 여행은 push_trip_v2 로만 써요.
  if exists (select 1 from public.trip_members m
              where m.owner_id = v_uid and m.trip_id = p_id and m.user_id <> v_uid) then
    raise exception 'shared_trip_requires_v2' using
      errcode = 'TD001',
      hint = '이 여행은 같이 편집 중이라 새 버전 앱(push_trip_v2)에서만 고칠 수 있어요.';
  end if;
  if not p_deleted and (p_payload is null or p_payload ->> 'id' is distinct from p_id) then
    raise exception 'payload id mismatch' using errcode = '22023';
  end if;

  select * into v_row from public.trips where owner_id = v_uid and id = p_id for update;

  if not found then
    if p_expected_rev is not null then
      return jsonb_build_object('ok', false, 'current', null);
    end if;
    insert into public.trips (owner_id, id, payload, rev, updated_at, deleted_at)
    values (
      v_uid, p_id,
      case when p_deleted then null else p_payload end,
      1,
      coalesce(p_updated_at, now()),
      case when p_deleted then now() else null end
    )
    returning rev into v_rev;
    return jsonb_build_object('ok', true, 'rev', v_rev);
  end if;

  if p_expected_rev is distinct from v_row.rev then
    return jsonb_build_object('ok', false, 'current', jsonb_build_object(
      'id', v_row.id, 'rev', v_row.rev, 'updated_at', v_row.updated_at,
      'deleted_at', v_row.deleted_at, 'payload', v_row.payload));
  end if;

  update public.trips
     set payload    = case when p_deleted then null else p_payload end,
         rev        = v_row.rev + 1,
         updated_at = coalesce(p_updated_at, now()),
         synced_at  = now(),
         deleted_at = case when p_deleted then now() else null end
   where owner_id = v_uid and id = p_id
  returning rev into v_rev;
  return jsonb_build_object('ok', true, 'rev', v_rev);
end;
$$;
-- create or replace 는 실행 권한(0001 의 grant/revoke)을 그대로 둬요.

-- ───────────────────────────── push_trip_v2 ─────────────────────────────
-- 소유자·편집자가 여행 한 줄을 써요. rev 규칙은 push_trip 과 같아요.
--   p_owner_id   여행 주인(null 이면 나). 내 여행이 아니면 내가 그 여행의 멤버여야 해요.
--   p_expected_rev = null → 새 여행(소유자만, 서버에 없을 때만)
--   p_deleted    묘비 남기기 — 소유자만
-- 결과: { ok:true, rev } 또는 { ok:false, current: { owner_id, id, rev, updated_at, synced_at, deleted_at, payload, updated_by } | null }
-- 편집자는 묘비가 된 여행을 되살릴 수 없어요(항상 { ok:false, current: 묘비 }).

create or replace function public.push_trip_v2(
  p_owner_id uuid,
  p_id text,
  p_payload jsonb,
  p_expected_rev integer,
  p_updated_at timestamptz default null,
  p_deleted boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_owner   uuid := coalesce(p_owner_id, auth.uid());
  v_deleted boolean := coalesce(p_deleted, false);
  v_role    text;
  v_row     public.trips%rowtype;
  v_rev     integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_id is null or char_length(p_id) not between 1 and 80 then
    raise exception 'invalid trip id' using errcode = '22023';
  end if;
  if not v_deleted and (p_payload is null or jsonb_typeof(p_payload) <> 'object' or p_payload ->> 'id' is distinct from p_id) then
    raise exception 'payload id mismatch' using errcode = '22023';
  end if;

  -- 역할 확인 → 행 잠금 → (멤버면) 잠근 뒤 다시 확인. 그 사이 빠진 멤버가 쓰지 못하게요.
  if v_owner = v_uid then
    v_role := 'owner';
  else
    select m.role into v_role from public.trip_members m
     where m.owner_id = v_owner and m.trip_id = p_id and m.user_id = v_uid;
    if v_role is null then
      raise exception 'no_trip_access' using errcode = 'TD002';
    end if;
  end if;

  if v_role = 'viewer' then
    raise exception 'role_forbidden' using errcode = 'TD003', detail = 'viewer cannot write';
  end if;
  if v_deleted and v_role <> 'owner' then
    raise exception 'role_forbidden' using errcode = 'TD003', detail = 'only the owner can delete';
  end if;

  select * into v_row from public.trips t where t.owner_id = v_owner and t.id = p_id for update;

  if v_role <> 'owner' then
    select m.role into v_role from public.trip_members m
     where m.owner_id = v_owner and m.trip_id = p_id and m.user_id = v_uid;
    if v_role is null or not found then
      raise exception 'no_trip_access' using errcode = 'TD002';
    end if;
    if v_role = 'viewer' then
      raise exception 'role_forbidden' using errcode = 'TD003', detail = 'viewer cannot write';
    end if;
  end if;

  if v_row.id is null then
    -- 멤버 행은 trips 행이 있어야 생기므로, 여기 오는 것은 소유자뿐이에요.
    if v_role <> 'owner' then
      raise exception 'no_trip_access' using errcode = 'TD002';
    end if;
    if p_expected_rev is not null then
      return jsonb_build_object('ok', false, 'current', null);
    end if;
    insert into public.trips (owner_id, id, payload, rev, updated_at, deleted_at, updated_by)
    values (
      v_uid, p_id,
      case when v_deleted then null else p_payload end,
      1,
      coalesce(p_updated_at, now()),
      case when v_deleted then now() else null end,
      v_uid
    )
    returning rev into v_rev;
    return jsonb_build_object('ok', true, 'rev', v_rev);
  end if;

  if p_expected_rev is distinct from v_row.rev
     or (v_row.deleted_at is not null and v_role <> 'owner') then
    return jsonb_build_object('ok', false, 'current', jsonb_build_object(
      'owner_id', v_row.owner_id, 'id', v_row.id, 'rev', v_row.rev,
      'updated_at', v_row.updated_at, 'synced_at', v_row.synced_at,
      'deleted_at', v_row.deleted_at, 'payload', v_row.payload, 'updated_by', v_row.updated_by));
  end if;

  update public.trips t
     set payload    = case when v_deleted then null else p_payload end,
         rev        = v_row.rev + 1,
         updated_at = coalesce(p_updated_at, now()),
         synced_at  = now(),
         deleted_at = case when v_deleted then now() else null end,
         updated_by = v_uid
   where t.owner_id = v_owner and t.id = p_id
  returning t.rev into v_rev;
  return jsonb_build_object('ok', true, 'rev', v_rev);
end;
$$;
comment on function public.push_trip_v2(uuid, text, jsonb, integer, timestamptz, boolean) is
  '소유자·편집자가 여행 한 줄을 낙관적 동시성(expected_rev)으로 써요. 삭제(묘비)는 소유자만. updated_by 를 남겨요.';

revoke execute on function public.push_trip_v2(uuid, text, jsonb, integer, timestamptz, boolean) from public, anon;
grant execute on function public.push_trip_v2(uuid, text, jsonb, integer, timestamptz, boolean) to authenticated;

-- ───────────────────────────── list_trips_v2 ─────────────────────────────
-- 내 여행 + 내가 멤버인 여행. p_since 가 있으면 synced_at > p_since 인 것만.
-- security invoker — trips RLS(trips_select_own + trips_select_member)가 그대로 적용돼요.
-- 결과 행은 setof 라서 클라이언트가 .range() 로 나눠 받을 수 있어요(정렬: owner_id, id).

create or replace function public.list_trips_v2(p_since timestamptz default null)
returns table (
  owner_id   uuid,
  id         text,
  rev        integer,
  updated_at timestamptz,
  synced_at  timestamptz,
  deleted_at timestamptz,
  payload    jsonb,
  updated_by uuid,
  role       text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select t.owner_id, t.id, t.rev, t.updated_at, t.synced_at, t.deleted_at, t.payload, t.updated_by,
         case when t.owner_id = (select auth.uid()) then 'owner' else m.role end
    from public.trips t
    left join public.trip_members m
      on m.owner_id = t.owner_id and m.trip_id = t.id and m.user_id = (select auth.uid())
   where (t.owner_id = (select auth.uid()) or m.user_id is not null)
     and (p_since is null or t.synced_at > p_since)
   order by t.owner_id, t.id;
$$;
comment on function public.list_trips_v2(timestamptz) is
  '내 여행과 내가 멤버인 여행(owner_id·내 역할 포함). p_since 이후에 서버에 쓴 것만 고를 수 있어요.';

revoke execute on function public.list_trips_v2(timestamptz) from public, anon;
grant execute on function public.list_trips_v2(timestamptz) to authenticated;

-- ───────────────────────────── 편집 링크 ─────────────────────────────

-- 새 편집 링크를 만들고 원래 토큰을 한 번만 돌려줘요. 이 여행의 이전 링크는 꺼져요(여행당 하나).
-- 결과: { invite_id, token, role, expires_at, max_uses }
create or replace function public.create_trip_link_invite(p_trip_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_token text;
  v_id    uuid;
  v_exp   timestamptz;
  v_max   integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  perform 1 from public.trips t
   where t.owner_id = v_uid and t.id = p_trip_id and t.deleted_at is null
   for update;
  if not found then
    raise exception 'no_trip_access' using errcode = 'TD002';
  end if;

  update public.trip_invites i
     set revoked_at = now()
   where i.owner_id = v_uid and i.trip_id = p_trip_id and i.kind = 'link' and i.revoked_at is null;

  -- gen_random_uuid() 는 pg_strong_random(암호학적 난수)을 써요. 두 개를 이어 244비트.
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');

  insert into public.trip_invites (owner_id, trip_id, kind, role, token_hash, expires_at, max_uses)
  values (v_uid, p_trip_id, 'link', 'editor', sha256(convert_to(v_token, 'UTF8')), now() + interval '7 days', 10)
  returning id, expires_at, max_uses into v_id, v_exp, v_max;

  perform public.collab_ensure_owner_member(v_uid, p_trip_id);

  return jsonb_build_object('invite_id', v_id, 'token', v_token, 'role', 'editor',
                            'expires_at', v_exp, 'max_uses', v_max);
end;
$$;
comment on function public.create_trip_link_invite(text) is
  '내 여행의 편집 링크 토큰을 새로 만들어요(원래 토큰은 이때 한 번만 받아요). 이전 링크는 꺼져요.';

-- 초대 끄기(링크·이메일 모두). 내 여행의 살아 있는 초대일 때만 true.
create or replace function public.revoke_trip_invite(p_invite_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  update public.trip_invites i
     set revoked_at = now(),
         email_lower = null
   where i.id = p_invite_id and i.owner_id = v_uid
     and i.revoked_at is null and i.accepted_at is null and i.declined_at is null;
  return found;
end;
$$;
comment on function public.revoke_trip_invite(uuid) is '내 여행의 초대를 꺼요. 남의 초대이거나 이미 끝난 초대면 false.';

-- 소유자만: 이 여행의 살아 있는 초대 목록. 토큰은 돌려주지 않아요(저장도 안 해요).
create or replace function public.list_trip_invites(p_trip_id text)
returns table (
  id         uuid,
  kind       text,
  role       text,
  email      text,
  created_at timestamptz,
  expires_at timestamptz,
  max_uses   integer,
  uses       integer,
  usable     boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.kind, i.role, i.email_lower, i.created_at, i.expires_at, i.max_uses, i.uses,
         (i.expires_at is null or i.expires_at > now()) and i.uses < i.max_uses
    from public.trip_invites i
   where i.owner_id = (select auth.uid())
     and i.trip_id = p_trip_id
     and i.revoked_at is null and i.accepted_at is null and i.declined_at is null
   order by i.created_at desc;
$$;
comment on function public.list_trip_invites(text) is '내 여행의 살아 있는 초대(링크·이메일). 소유자가 아니면 빈 목록.';

-- 링크 토큰으로 초대를 미리 봐요(로그인 필요). 여행 이름과 소유자 닉네임만 알려 줘요.
-- 결과: { ok:true, trip_title, owner_name, role, expires_at, already_member, full }
--     | { ok:false, reason: 'invalid' | 'expired' | 'rate_limited' }
create or replace function public.get_trip_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_inv    public.trip_invites%rowtype;
  v_trip   public.trips%rowtype;
  v_name   text;
  v_member boolean;
  v_count  integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if public.collab_invite_rate_limited(v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    perform public.collab_note_invite_failure(v_uid);
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  select * into v_inv from public.trip_invites i
   where i.token_hash = sha256(convert_to(p_token, 'UTF8')) and i.kind = 'link';
  if not found then
    perform public.collab_note_invite_failure(v_uid);
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  select * into v_trip from public.trips t where t.owner_id = v_inv.owner_id and t.id = v_inv.trip_id;
  if v_inv.revoked_at is not null or v_inv.expires_at <= now() or v_inv.uses >= v_inv.max_uses
     or v_trip.deleted_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  select coalesce(p.display_name, '') into v_name from public.profiles p where p.id = v_inv.owner_id;
  v_member := v_uid = v_inv.owner_id or exists (
    select 1 from public.trip_members m
     where m.owner_id = v_inv.owner_id and m.trip_id = v_inv.trip_id and m.user_id = v_uid);
  select count(*) into v_count from public.trip_members m
   where m.owner_id = v_inv.owner_id and m.trip_id = v_inv.trip_id;

  return jsonb_build_object(
    'ok', true,
    'trip_title', left(coalesce(v_trip.payload ->> 'name', ''), 60),
    'owner_name', coalesce(v_name, ''),
    'role', v_inv.role,
    'expires_at', v_inv.expires_at,
    'already_member', v_member,
    'full', not v_member and greatest(v_count, 1) >= 10);
end;
$$;
comment on function public.get_trip_invite(text) is
  '편집 링크 토큰으로 여행 이름·소유자 닉네임만 미리 봐요. 모르는 토큰은 시도 횟수에 세요.';

-- 링크로 참여해요. 이미 멤버(또는 소유자)면 쓰는 횟수를 올리지 않고 ok.
-- 결과: { ok:true, owner_id, trip_id, role, already_member }
--     | { ok:false, reason: 'invalid' | 'expired' | 'member_limit' | 'rate_limited' }
create or replace function public.accept_trip_invite(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_inv    public.trip_invites%rowtype;
  v_result text;
  v_role   text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if public.collab_invite_rate_limited(v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'rate_limited');
  end if;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    perform public.collab_note_invite_failure(v_uid);
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  select * into v_inv from public.trip_invites i
   where i.token_hash = sha256(convert_to(p_token, 'UTF8')) and i.kind = 'link';
  if not found then
    perform public.collab_note_invite_failure(v_uid);
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  -- 잠금 순서: trips → trip_invites (push_trip_v2·create_trip_link_invite 와 같은 순서)
  perform 1 from public.trips t
   where t.owner_id = v_inv.owner_id and t.id = v_inv.trip_id and t.deleted_at is null
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  select * into v_inv from public.trip_invites i where i.id = v_inv.id for update;
  if v_inv.revoked_at is not null or v_inv.expires_at <= now() or v_inv.uses >= v_inv.max_uses then
    -- 이미 멤버면 링크가 꺼졌어도 들어가게 해요(같은 링크를 다시 연 경우).
    if v_uid = v_inv.owner_id or exists (select 1 from public.trip_members m
       where m.owner_id = v_inv.owner_id and m.trip_id = v_inv.trip_id and m.user_id = v_uid) then
      null;
    else
      return jsonb_build_object('ok', false, 'reason', 'expired');
    end if;
  end if;

  v_result := public.collab_add_member(v_inv.owner_id, v_inv.trip_id, v_uid, v_inv.role);
  if v_result = 'member_limit' then
    return jsonb_build_object('ok', false, 'reason', 'member_limit');
  end if;
  if v_result = 'joined' then
    update public.trip_invites i set uses = i.uses + 1 where i.id = v_inv.id;
  end if;

  select case when v_uid = v_inv.owner_id then 'owner' else m.role end into v_role
    from (select 1) one
    left join public.trip_members m
      on m.owner_id = v_inv.owner_id and m.trip_id = v_inv.trip_id and m.user_id = v_uid;

  return jsonb_build_object('ok', true, 'owner_id', v_inv.owner_id, 'trip_id', v_inv.trip_id,
                            'role', v_role, 'already_member', v_result = 'already_member');
end;
$$;
comment on function public.accept_trip_invite(text) is
  '편집 링크로 여행 멤버가 돼요(소유자 포함 10명까지). 실패는 { ok:false, reason } 으로 돌려줘요.';

-- ───────────────────────────── 이메일 초대 ─────────────────────────────

-- 소유자만. 메일은 보내지 않아요. 그 주소의 계정이 있는지와 상관없이 항상 같은 모양을 돌려줘요.
-- 결과: { ok:true, invite_id }
create or replace function public.invite_trip_member_by_email(p_trip_id text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_email   text := lower(btrim(coalesce(p_email, '')));
  v_id      uuid;
  v_pending integer;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if char_length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  perform 1 from public.trips t
   where t.owner_id = v_uid and t.id = p_trip_id and t.deleted_at is null
   for update;
  if not found then
    raise exception 'no_trip_access' using errcode = 'TD002';
  end if;

  select i.id into v_id from public.trip_invites i
   where i.owner_id = v_uid and i.trip_id = p_trip_id and i.kind = 'email' and i.email_lower = v_email
     and i.revoked_at is null and i.accepted_at is null and i.declined_at is null;
  if v_id is null then
    select count(*) into v_pending from public.trip_invites i
     where i.owner_id = v_uid and i.trip_id = p_trip_id and i.kind = 'email'
       and i.revoked_at is null and i.accepted_at is null and i.declined_at is null;
    if v_pending >= 20 then
      raise exception 'limit_reached' using errcode = 'TD004', detail = 'at most 20 pending email invites per trip';
    end if;
    -- 계정당 대기 초대 총량(여행을 많이 만들어 남의 받은 초대함을 채우는 것을 막아요)
    select count(*) into v_pending from public.trip_invites i
     where i.owner_id = v_uid and i.kind = 'email'
       and i.revoked_at is null and i.accepted_at is null and i.declined_at is null;
    if v_pending >= 100 then
      raise exception 'limit_reached' using errcode = 'TD004', detail = 'at most 100 pending email invites per account';
    end if;
    insert into public.trip_invites (owner_id, trip_id, kind, role, email_lower, expires_at)
    values (v_uid, p_trip_id, 'email', 'editor', v_email, null)
    returning id into v_id;
  end if;

  perform public.collab_ensure_owner_member(v_uid, p_trip_id);
  return jsonb_build_object('ok', true, 'invite_id', v_id);
end;
$$;
comment on function public.invite_trip_member_by_email(text, text) is
  '내 여행에 이메일 초대를 남겨요(메일 발송 없음). 계정이 있는지는 드러내지 않아요.';

-- 내 계정의 인증된 이메일(auth.users.email, email_confirmed_at 있음)로 온 대기 중인 초대.
-- 인증되지 않은 주소, Apple '이메일 가리기' 중계 주소처럼 초대한 주소와 다르면 보이지 않아요.
create or replace function public.list_my_email_invites()
returns table (
  invite_id  uuid,
  owner_id   uuid,
  trip_id    text,
  trip_title text,
  owner_name text,
  role       text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.owner_id, i.trip_id,
         left(coalesce(t.payload ->> 'name', ''), 60),
         coalesce(p.display_name, ''),
         i.role, i.created_at
    from auth.users u
    join public.trip_invites i
      on i.kind = 'email' and i.email_lower = lower(u.email)
     and i.revoked_at is null and i.accepted_at is null and i.declined_at is null
    join public.trips t on t.owner_id = i.owner_id and t.id = i.trip_id and t.deleted_at is null
    left join public.profiles p on p.id = i.owner_id
   where u.id = (select auth.uid())
     and u.email is not null
     and u.email_confirmed_at is not null
     and i.owner_id <> u.id
     and not exists (select 1 from public.trip_members m
                      where m.owner_id = i.owner_id and m.trip_id = i.trip_id and m.user_id = u.id)
   order by i.created_at desc
   limit 50;
$$;
comment on function public.list_my_email_invites() is '내 인증된 이메일로 온 대기 중인 같이 편집 초대(여행 이름·소유자 닉네임만).';

-- 이메일 초대를 받아요. 결과는 accept_trip_invite 와 같은 모양.
create or replace function public.accept_email_invite(p_invite_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_email  text;
  v_inv    public.trip_invites%rowtype;
  v_result text;
  v_role   text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select lower(u.email) into v_email from auth.users u
   where u.id = v_uid and u.email is not null and u.email_confirmed_at is not null;

  -- 대기 중인 초대는 주소로, 이미 받은 초대(주소를 비웠어요)는 받은 사람으로 찾아요.
  select * into v_inv from public.trip_invites i
   where i.id = p_invite_id and i.kind = 'email'
     and (i.email_lower = v_email or (i.accepted_at is not null and i.accepted_by = v_uid));
  if v_email is null or not found then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;

  perform 1 from public.trips t
   where t.owner_id = v_inv.owner_id and t.id = v_inv.trip_id and t.deleted_at is null
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  select * into v_inv from public.trip_invites i where i.id = v_inv.id for update;
  if v_inv.revoked_at is not null or v_inv.declined_at is not null
     or (v_inv.accepted_at is not null and v_inv.accepted_by is distinct from v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  -- 이미 받은 초대는 지금도 멤버일 때만 ok(already_member). 빠지거나 나간 뒤에는 같은 초대로 다시 못 들어와요.
  if v_inv.accepted_at is not null and not exists (
       select 1 from public.trip_members m
        where m.owner_id = v_inv.owner_id and m.trip_id = v_inv.trip_id and m.user_id = v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;

  v_result := public.collab_add_member(v_inv.owner_id, v_inv.trip_id, v_uid, v_inv.role);
  if v_result = 'member_limit' then
    return jsonb_build_object('ok', false, 'reason', 'member_limit');
  end if;
  if v_inv.accepted_at is null then
    update public.trip_invites i
       set accepted_at = now(), accepted_by = v_uid, uses = 1, email_lower = null
     where i.id = v_inv.id;
  end if;

  select case when v_uid = v_inv.owner_id then 'owner' else m.role end into v_role
    from (select 1) one
    left join public.trip_members m
      on m.owner_id = v_inv.owner_id and m.trip_id = v_inv.trip_id and m.user_id = v_uid;

  return jsonb_build_object('ok', true, 'owner_id', v_inv.owner_id, 'trip_id', v_inv.trip_id,
                            'role', v_role, 'already_member', v_result = 'already_member');
end;
$$;
comment on function public.accept_email_invite(uuid) is '내 인증된 이메일로 온 초대를 받아 멤버가 돼요(소유자 포함 10명까지).';

-- 이메일 초대를 거절해요(목록에서 사라져요). 내 주소로 온 대기 중인 초대일 때만 true.
create or replace function public.decline_email_invite(p_invite_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  select lower(u.email) into v_email from auth.users u
   where u.id = v_uid and u.email is not null and u.email_confirmed_at is not null;
  if v_email is null then
    return false;
  end if;
  update public.trip_invites i
     set declined_at = now(),
         email_lower = null
   where i.id = p_invite_id and i.kind = 'email' and i.email_lower = v_email
     and i.revoked_at is null and i.accepted_at is null and i.declined_at is null;
  return found;
end;
$$;
comment on function public.decline_email_invite(uuid) is '내 주소로 온 이메일 초대를 거절해요.';

-- ───────────────────────────── 멤버 목록·빼기·나가기 ─────────────────────────────

-- 소유자·멤버만. 닉네임(profiles.display_name)과 역할만 돌려줘요(이메일 없음).
-- user_id 는 trips.updated_by·presence 의 user_id 를 닉네임으로 바꾸는 데 써요.
-- 소유자·멤버가 아니면 TD002.
create or replace function public.list_trip_members(p_owner_id uuid, p_trip_id text)
returns table (
  user_id      uuid,
  display_name text,
  role         text,
  joined_at    timestamptz,
  is_me        boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.trips t where t.owner_id = p_owner_id and t.id = p_trip_id)
     or not (v_uid = p_owner_id or exists (select 1 from public.trip_members m
              where m.owner_id = p_owner_id and m.trip_id = p_trip_id and m.user_id = v_uid)) then
    raise exception 'no_trip_access' using errcode = 'TD002';
  end if;

  -- 소유자가 맨 앞, 나머지는 들어온 순서
  return query
    select x.uid, x.name, x.r, x.joined, x.me
      from (
        select p_owner_id as uid, coalesce(p.display_name, '') as name, 'owner'::text as r,
               om.joined_at as joined, p_owner_id = v_uid as me, 0 as k
          from (select 1) one
          left join public.profiles p on p.id = p_owner_id
          left join public.trip_members om
            on om.owner_id = p_owner_id and om.trip_id = p_trip_id and om.user_id = p_owner_id
        union all
        select m.user_id, coalesce(p.display_name, ''), m.role, m.joined_at, m.user_id = v_uid, 1
          from public.trip_members m
          left join public.profiles p on p.id = m.user_id
         where m.owner_id = p_owner_id and m.trip_id = p_trip_id and m.role <> 'owner'
      ) x
     order by x.k, x.joined, x.uid;
end;
$$;
comment on function public.list_trip_members(uuid, text) is '여행 멤버의 닉네임·역할. 소유자·멤버만 불러요.';

-- 소유자가 멤버를 빼요. 소유자 자신은 뺄 수 없어요(TD003). 뺐으면 true.
-- 뺀 사람의 인증된 주소로 온 이 여행의 대기 중인 이메일 초대도 함께 꺼요(다시 들어오지 못하게).
-- 이미 받은 초대는 accept_email_invite 가 "지금 멤버일 때만" 받아 줘요. 편집 링크는 화면에서 따로 물어 꺼요.
create or replace function public.remove_trip_member(p_trip_id text, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_email text;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_user_id = v_uid then
    raise exception 'role_forbidden' using errcode = 'TD003', detail = 'owner cannot remove themselves';
  end if;
  delete from public.trip_members m
   where m.owner_id = v_uid and m.trip_id = p_trip_id and m.user_id = p_user_id and m.role <> 'owner';
  if not found then
    return false;
  end if;

  select lower(u.email) into v_email from auth.users u where u.id = p_user_id and u.email is not null;
  if v_email is not null then
    update public.trip_invites i
       set revoked_at = now(),
           email_lower = null
     where i.owner_id = v_uid and i.trip_id = p_trip_id and i.kind = 'email' and i.email_lower = v_email
       and i.revoked_at is null and i.accepted_at is null and i.declined_at is null;
  end if;
  return true;
end;
$$;
comment on function public.remove_trip_member(text, uuid) is '내 여행에서 멤버를 빼요. 그 사람에게 온 대기 중인 이메일 초대도 꺼요.';

-- 멤버가 스스로 나가요. 소유자는 나갈 수 없어요(TD003). 나갔으면 true.
create or replace function public.leave_trip(p_owner_id uuid, p_trip_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_owner_id = v_uid then
    raise exception 'role_forbidden' using errcode = 'TD003', detail = 'owner cannot leave their own trip';
  end if;
  delete from public.trip_members m
   where m.owner_id = p_owner_id and m.trip_id = p_trip_id and m.user_id = v_uid and m.role <> 'owner';
  return found;
end;
$$;
comment on function public.leave_trip(uuid, text) is '내가 멤버인 여행에서 나가요.';

-- 실행 권한: 로그인 사용자만
revoke execute on function public.create_trip_link_invite(text) from public, anon;
revoke execute on function public.revoke_trip_invite(uuid) from public, anon;
revoke execute on function public.list_trip_invites(text) from public, anon;
revoke execute on function public.get_trip_invite(text) from public, anon;
revoke execute on function public.accept_trip_invite(text) from public, anon;
revoke execute on function public.invite_trip_member_by_email(text, text) from public, anon;
revoke execute on function public.list_my_email_invites() from public, anon;
revoke execute on function public.accept_email_invite(uuid) from public, anon;
revoke execute on function public.decline_email_invite(uuid) from public, anon;
revoke execute on function public.list_trip_members(uuid, text) from public, anon;
revoke execute on function public.remove_trip_member(text, uuid) from public, anon;
revoke execute on function public.leave_trip(uuid, text) from public, anon;

grant execute on function public.create_trip_link_invite(text) to authenticated;
grant execute on function public.revoke_trip_invite(uuid) to authenticated;
grant execute on function public.list_trip_invites(text) to authenticated;
grant execute on function public.get_trip_invite(text) to authenticated;
grant execute on function public.accept_trip_invite(text) to authenticated;
grant execute on function public.invite_trip_member_by_email(text, text) to authenticated;
grant execute on function public.list_my_email_invites() to authenticated;
grant execute on function public.accept_email_invite(uuid) to authenticated;
grant execute on function public.decline_email_invite(uuid) to authenticated;
grant execute on function public.list_trip_members(uuid, text) to authenticated;
grant execute on function public.remove_trip_member(text, uuid) to authenticated;
grant execute on function public.leave_trip(uuid, text) to authenticated;

-- ───────────────────────────── Realtime (비공개 채널) ─────────────────────────────
-- topic: 'trip:' || owner_id || ':' || trip_id   (owner_id 는 소문자 uuid, trip_id 는 trips.id 그대로)
-- 클라이언트: supabase.channel(topic, { config: { private: true, presence: { key: <내 user_id> } } })
--   * 받기(broadcast·presence) — 소유자·멤버만(아래 select 정책)
--   * presence track — 소유자·멤버만(아래 insert 정책). 클라이언트 broadcast 보내기는 막아요
--     (trip_changed·members_changed 는 서버만 보내요. 가짜 신호를 못 보내게요).
-- 멤버를 빼도 이미 연결된 채널은 토큰을 새로 받을 때까지(최대 액세스 토큰 수명) 남을 수 있어요.
-- 그래서 신호에는 내용(payload)을 넣지 않고, 실제 데이터는 list_trips_v2 로 다시 받아요(RLS 검사).

create or replace function public.can_join_trip_topic(p_topic text)
returns boolean
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_owner uuid;
  v_trip  text;
begin
  if v_uid is null or p_topic is null
     or p_topic !~ '^trip:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:.+$' then
    return false;
  end if;
  v_owner := split_part(p_topic, ':', 2)::uuid;
  v_trip := substr(p_topic, 43);  -- 'trip:'(5) + uuid(36) + ':'(1) 다음부터
  if char_length(v_trip) > 80 then
    return false;
  end if;
  return exists (
    select 1 from public.trips t
     where t.owner_id = v_owner and t.id = v_trip and t.deleted_at is null
       and (t.owner_id = v_uid or exists (
         select 1 from public.trip_members m
          where m.owner_id = t.owner_id and m.trip_id = t.id and m.user_id = v_uid)));
end;
$$;
comment on function public.can_join_trip_topic(text) is
  'Realtime 비공개 채널 trip:<owner_id>:<trip_id> 에 들어갈 수 있는지(소유자·멤버, 지워지지 않은 여행).';

revoke execute on function public.can_join_trip_topic(text) from public, anon;
grant execute on function public.can_join_trip_topic(text) to authenticated;

create policy trip_topic_receive on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and (select public.can_join_trip_topic((select realtime.topic())))
  );

create policy trip_topic_presence on realtime.messages
  for insert to authenticated
  with check (
    realtime.messages.extension = 'presence'
    and (select public.can_join_trip_topic((select realtime.topic())))
  );

-- 서버가 보내는 신호. 같이 편집하는 여행(소유자 말고 멤버가 있는 여행)에서 rev 가 바뀌면 보내요.
-- event 'trip_changed', payload { owner_id, trip_id, rev, updated_by, deleted }
create or replace function public.broadcast_trip_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.trip_members m
              where m.owner_id = new.owner_id and m.trip_id = new.id and m.user_id <> new.owner_id) then
    perform realtime.send(
      jsonb_build_object('owner_id', new.owner_id, 'trip_id', new.id, 'rev', new.rev,
                         'updated_by', new.updated_by, 'deleted', new.deleted_at is not null),
      'trip_changed',
      'trip:' || new.owner_id::text || ':' || new.id,
      true);
  end if;
  return null;
exception when others then
  -- 신호가 실패해도 저장은 그대로 해요(클라이언트는 다시 연결·포커스 때 list_trips_v2 로 받아요).
  raise warning 'trip_changed broadcast failed: %', sqlerrm;
  return null;
end;
$$;
comment on function public.broadcast_trip_change() is '트리거 전용: 같이 편집하는 여행이 바뀌면 Realtime trip_changed 신호를 보내요.';

create trigger trips_broadcast_change
  after update on public.trips
  for each row
  when (old.rev is distinct from new.rev)
  execute function public.broadcast_trip_change();

-- 여행이 묘비가 되면(소유자의 삭제, push_trip v1·v2 모두) 살아 있는 초대를 꺼요. 이메일 초대는 주소도 비워요.
-- 묘비 행은 남아서 on delete cascade 가 돌지 않으므로 여기서 정리해요. 멤버 행은 남겨요(멤버가 묘비를 받아 사본을 남겨요).
create or replace function public.revoke_invites_on_trip_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.trip_invites i
     set revoked_at = now(),
         email_lower = null
   where i.owner_id = new.owner_id and i.trip_id = new.id
     and i.revoked_at is null and i.accepted_at is null and i.declined_at is null;
  return null;
end;
$$;
comment on function public.revoke_invites_on_trip_delete() is '트리거 전용: 여행이 묘비가 되면 그 여행의 대기 중인 초대(링크·이메일)를 꺼요.';

create trigger trips_revoke_invites_on_delete
  after update of deleted_at on public.trips
  for each row
  when (old.deleted_at is null and new.deleted_at is not null)
  execute function public.revoke_invites_on_trip_delete();

revoke execute on function public.revoke_invites_on_trip_delete() from public, anon, authenticated;

-- event 'members_changed', payload { owner_id, trip_id, user_id, change: 'joined' | 'left' }
-- ('left' 는 스스로 나감·소유자가 뺌·탈퇴·여행 삭제를 모두 포함해요)
create or replace function public.broadcast_trip_members_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_trip  text;
  v_user  uuid;
begin
  if tg_op = 'DELETE' then
    v_owner := old.owner_id; v_trip := old.trip_id; v_user := old.user_id;
  else
    v_owner := new.owner_id; v_trip := new.trip_id; v_user := new.user_id;
  end if;
  if v_user <> v_owner then
    perform realtime.send(
      jsonb_build_object('owner_id', v_owner, 'trip_id', v_trip, 'user_id', v_user,
                         'change', case when tg_op = 'DELETE' then 'left' else 'joined' end),
      'members_changed',
      'trip:' || v_owner::text || ':' || v_trip,
      true);
  end if;
  return null;
exception when others then
  raise warning 'members_changed broadcast failed: %', sqlerrm;
  return null;
end;
$$;
comment on function public.broadcast_trip_members_change() is '트리거 전용: 여행 멤버가 들어오거나 나가면 Realtime members_changed 신호를 보내요.';

create trigger trip_members_broadcast_change
  after insert or delete on public.trip_members
  for each row
  execute function public.broadcast_trip_members_change();

revoke execute on function public.broadcast_trip_change() from public, anon, authenticated;
revoke execute on function public.broadcast_trip_members_change() from public, anon, authenticated;

-- ───────────────────────────── 회원탈퇴 (delete_my_account 는 그대로) ─────────────────────────────
-- 0003 의 delete_my_account() 는 바꾸지 않아요. 새 테이블은 연쇄로 정리돼요.
--   * 내가 소유한 여행: trips 삭제 → trip_members·trip_invites 연쇄 삭제(멤버에게는 'left' 신호,
--     list_trips_v2 전체 조회에서 그 여행이 사라져요 → 클라이언트가 기기 사본으로 남겨요)
--   * 내가 멤버인 여행: auth.users 삭제 → trip_members(user_id) 연쇄 삭제, trips.updated_by·trip_invites.accepted_by 는 null
--   * trip_invite_attempts: auth.users 삭제 → 연쇄 삭제
