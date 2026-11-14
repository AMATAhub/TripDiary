-- ═══════════════════════════════════════════════════════════════════════════
-- 또떠나 — 0001 초기 스키마
--
-- 원칙
--   * 내 기기가 먼저: 클라우드는 사용자가 켤 때만 쓰는 사본이에요. 기기의 기록이 원본이에요.
--   * 모든 테이블에 행 수준 보안(RLS). 본인 행만 읽고 써요.
--   * 공유 일정은 공개 범위대로: public = 누구나(비로그인 포함) 목록·조회,
--     link = 토큰을 아는 사람만 `get_shared_by_token()` 으로 조회.
--   * 차단한 작성자는 `list_public_shared()` 결과에서 빠져요.
--   * 클라이언트는 anon 키만 써요. service_role 이 필요한 동작은 security definer 함수 안에 있어요.
--
-- 적용: supabase/README.md 참고 (`supabase db push` 또는 SQL 편집기에 순서대로 붙여넣기).
-- ═══════════════════════════════════════════════════════════════════════════

-- ───────────────────────────── 공통 ─────────────────────────────

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
comment on function public.touch_updated_at() is '행이 바뀔 때 updated_at 을 서버 시각으로 갱신해요.';

-- ───────────────────────────── profiles ─────────────────────────────

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 20),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
comment on table public.profiles is '사용자 프로필(닉네임). 가입 시 자동으로 한 줄 생겨요.';

alter table public.profiles enable row level security;

create policy profiles_select_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
-- insert 는 아래 가입 트리거만, delete 는 auth.users 삭제 연쇄로만 일어나요.

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$$;
comment on function public.handle_new_user() is '가입하면 빈 프로필 한 줄을 만들어요.';

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────────── trips ─────────────────────────────
-- 여행 하나 = 한 줄. payload 는 클라이언트 Trip 객체 전체(JSONB)예요.
-- rev 는 서버가 쓸 때마다 1씩 올리는 값이고, 클라이언트는 마지막으로 본 rev 를 기억했다가
-- push_trip(expected_rev) 로 낙관적 동시성 검사를 해요. 삭제는 행을 지우지 않고
-- deleted_at 묘비(tombstone)를 남겨서 다른 기기가 "지워졌다"는 사실을 알 수 있게 해요.

create table public.trips (
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id           text not null check (char_length(id) between 1 and 80),
  payload      jsonb,
  rev          integer not null default 1 check (rev >= 1),
  -- 클라이언트 Trip.updatedAt (사용자가 마지막으로 고친 시각)
  updated_at   timestamptz not null default now(),
  -- 서버에 마지막으로 쓴 시각 (증분 조회용)
  synced_at    timestamptz not null default now(),
  deleted_at   timestamptz,
  primary key (owner_id, id),
  constraint trips_payload_shape check (
    (deleted_at is null and payload is not null and jsonb_typeof(payload) = 'object' and payload ->> 'id' = id)
    or (deleted_at is not null and payload is null)
  ),
  constraint trips_payload_size check (payload is null or pg_column_size(payload) <= 2 * 1024 * 1024)
);
comment on table public.trips is '여행 묶음(장소·일정·방문·메모 포함)을 JSONB 한 줄로 저장해요. deleted_at 이 있으면 묘비예요.';
comment on column public.trips.rev is '서버 쓰기 횟수. push_trip 의 expected_rev 와 같아야 쓸 수 있어요.';
comment on column public.trips.synced_at is '서버에 마지막으로 쓴 시각. 증분 pull 에 써요.';

create index trips_owner_synced_idx on public.trips (owner_id, synced_at desc);

alter table public.trips enable row level security;

create policy trips_select_own on public.trips
  for select to authenticated using (owner_id = (select auth.uid()));
create policy trips_insert_own on public.trips
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy trips_update_own on public.trips
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy trips_delete_own on public.trips
  for delete to authenticated using (owner_id = (select auth.uid()));

revoke all on public.trips from anon;

-- 낙관적 동시성으로 여행 한 줄을 쓰거나 묘비를 남겨요.
--   p_expected_rev = null → 새 여행(서버에 아직 없을 때만 성공)
--   결과: { ok: true, rev } 또는 { ok: false, current: {id, rev, updated_at, deleted_at, payload} }
-- security invoker 라서 RLS 가 그대로 적용돼요 (남의 행은 보이지도, 쓰이지도 않아요).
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
  if not p_deleted and (p_payload is null or p_payload ->> 'id' is distinct from p_id) then
    raise exception 'payload id mismatch' using errcode = '22023';
  end if;

  select * into v_row from public.trips where owner_id = v_uid and id = p_id for update;

  if not found then
    if p_expected_rev is not null then
      -- 클라이언트는 서버에 있다고 믿었지만 없어요(지워졌거나 초기화됨) → 현재 상태로 알려요.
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
comment on function public.push_trip(text, jsonb, integer, timestamptz, boolean) is
  '여행 한 줄을 낙관적 동시성(expected_rev)으로 쓰거나 묘비를 남겨요. 충돌이면 서버의 현재 행을 돌려줘요.';

revoke execute on function public.push_trip(text, jsonb, integer, timestamptz, boolean) from public, anon;
grant execute on function public.push_trip(text, jsonb, integer, timestamptz, boolean) to authenticated;

-- ───────────────────────────── photos (메타데이터) ─────────────────────────────
-- 사진 파일은 Storage 버킷 photos 의 `<auth.uid()>/<trip_id>/<photo_id>.jpg` 에 두고,
-- 여기에는 PhotoMeta(JSONB)와 파일 경로만 둬요. GPS 가 있는 원본 메타는 본인만 읽어요.

create table public.photos (
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id           text not null check (char_length(id) between 1 and 80),
  trip_id      text not null check (char_length(trip_id) between 1 and 80),
  storage_path text,
  meta         jsonb not null check (jsonb_typeof(meta) = 'object' and pg_column_size(meta) <= 16 * 1024),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (owner_id, id),
  -- 경로의 첫 폴더는 반드시 본인 uid 예요 (Storage 정책과 같은 규칙)
  constraint photos_path_owner check (storage_path is null or split_part(storage_path, '/', 1) = owner_id::text)
);
comment on table public.photos is '사진 메타데이터(PhotoMeta). 파일은 Storage photos/<uid>/… 에 있어요.';

create index photos_owner_trip_idx on public.photos (owner_id, trip_id);

alter table public.photos enable row level security;

create policy photos_select_own on public.photos
  for select to authenticated using (owner_id = (select auth.uid()));
create policy photos_insert_own on public.photos
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy photos_update_own on public.photos
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy photos_delete_own on public.photos
  for delete to authenticated using (owner_id = (select auth.uid()));

revoke all on public.photos from anon;

create trigger photos_touch before update on public.photos
  for each row execute function public.touch_updated_at();

-- ───────────────────────────── shared_itineraries ─────────────────────────────
-- 공유 일정. payload 는 클라이언트 SharedItinerary 에서 서버가 정하는 값(token, author,
-- visibility, copies, createdAt)을 뺀 나머지예요. 조회 함수가 이 값들을 다시 합쳐 돌려줘요.
-- 토큰은 서버가 만들어요(128비트 무작위).

create table public.shared_itineraries (
  token        text primary key default replace(gen_random_uuid()::text, '-', ''),
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  author_name  text not null default '' check (char_length(author_name) <= 40),
  title        text not null check (char_length(title) between 1 and 60),
  -- 다녀온 달 YYYY-MM (필터용으로 따로 둬요)
  month        text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  days         smallint not null check (days between 1 and 120),
  style        text not null default '' check (char_length(style) <= 20),
  payload      jsonb not null check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 512 * 1024),
  visibility   text not null default 'link' check (visibility in ('public', 'link')),
  -- 다른 공유 일정을 복사해 다듬은 것이면 원본 토큰 (출처 표시용). 원본이 지워지면 비워요.
  origin_token text references public.shared_itineraries (token) on delete set null,
  copies       integer not null default 0 check (copies >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
comment on table public.shared_itineraries is '공유 일정. public 은 탐색에 노출, link 는 get_shared_by_token() 으로만 열려요.';
comment on column public.shared_itineraries.origin_token is '복사해 온 원본 공유 일정 (출처 표시).';
comment on column public.shared_itineraries.copies is '내 여행으로 복사한 사용자 수. copy_shared() 만 올려요.';

create index shared_public_month_idx on public.shared_itineraries (visibility, month desc, created_at desc);
create index shared_public_days_idx on public.shared_itineraries (visibility, days);
create index shared_owner_idx on public.shared_itineraries (owner_id);
create index shared_origin_idx on public.shared_itineraries (origin_token);

alter table public.shared_itineraries enable row level security;

-- public 은 누구나, 내 것은 공개 범위와 상관없이 읽어요. link 는 정책으로는 안 보여요(RPC 전용).
create policy shared_select_public_or_own on public.shared_itineraries
  for select to anon, authenticated
  using (visibility = 'public' or owner_id = (select auth.uid()));
create policy shared_insert_own on public.shared_itineraries
  for insert to authenticated with check (owner_id = (select auth.uid()));
create policy shared_update_own on public.shared_itineraries
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy shared_delete_own on public.shared_itineraries
  for delete to authenticated using (owner_id = (select auth.uid()));

-- copies·owner·token 은 클라이언트가 직접 바꾸지 못하게 열 단위로 막아요.
revoke insert, update on public.shared_itineraries from anon, authenticated;
grant insert (author_name, title, month, days, style, payload, visibility, origin_token)
  on public.shared_itineraries to authenticated;
grant update (author_name, title, month, days, style, payload, visibility)
  on public.shared_itineraries to authenticated;
revoke delete on public.shared_itineraries from anon;

create trigger shared_touch before update on public.shared_itineraries
  for each row execute function public.touch_updated_at();

-- 행 → 클라이언트 SharedItinerary 모양의 JSON
create or replace function public.shared_to_json(s public.shared_itineraries)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select s.payload || jsonb_build_object(
    'token', s.token,
    'title', s.title,
    'month', s.month,
    'days', s.days,
    'author', jsonb_build_object('id', s.owner_id::text, 'name', s.author_name),
    'visibility', s.visibility,
    'copies', s.copies,
    'isSample', false,
    'createdAt', to_char(s.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  );
$$;
comment on function public.shared_to_json(public.shared_itineraries) is '공유 일정 행을 클라이언트 SharedItinerary JSON 으로 바꿔요.';

-- ───────────────────────────── blocks ─────────────────────────────

create table public.blocks (
  blocker_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  blocked_id   uuid not null references auth.users (id) on delete cascade,
  blocked_name text not null default '' check (char_length(blocked_name) <= 40),
  created_at   timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint blocks_not_self check (blocker_id <> blocked_id)
);
comment on table public.blocks is '내가 차단한 작성자. 그 작성자의 공유 일정은 내 목록에서 빠져요.';

alter table public.blocks enable row level security;

create policy blocks_select_own on public.blocks
  for select to authenticated using (blocker_id = (select auth.uid()));
create policy blocks_insert_own on public.blocks
  for insert to authenticated with check (blocker_id = (select auth.uid()));
create policy blocks_delete_own on public.blocks
  for delete to authenticated using (blocker_id = (select auth.uid()));

revoke all on public.blocks from anon;
-- list_public_shared()(security invoker)가 비로그인 상태에서도 blocks 를 참조할 수 있게 select 만 줘요.
-- anon 용 정책이 없으므로 실제로 보이는 행은 0개예요.
grant select on public.blocks to anon;

-- ───────────────────────────── reports ─────────────────────────────

create table public.reports (
  id           bigint generated always as identity primary key,
  reporter_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  shared_token text not null references public.shared_itineraries (token) on delete cascade,
  reason       text not null check (char_length(reason) between 1 and 300),
  created_at   timestamptz not null default now(),
  -- 같은 사람이 같은 일정을 여러 번 신고하지 않게
  unique (reporter_id, shared_token)
);
comment on table public.reports is '공유 일정 신고. 신고자는 자기 신고만 볼 수 있고, 검토는 대시보드(service_role)에서 해요.';

create index reports_token_idx on public.reports (shared_token);

alter table public.reports enable row level security;

create policy reports_select_own on public.reports
  for select to authenticated using (reporter_id = (select auth.uid()));
create policy reports_insert_own on public.reports
  for insert to authenticated with check (reporter_id = (select auth.uid()));
-- 수정·삭제 정책 없음 = 불가

revoke all on public.reports from anon;
revoke update, delete on public.reports from authenticated;

-- ───────────────────────────── saved_shared ─────────────────────────────

create table public.saved_shared (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  token      text not null references public.shared_itineraries (token) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, token)
);
comment on table public.saved_shared is '내가 저장해 둔 남의 공유 일정.';

alter table public.saved_shared enable row level security;

create policy saved_select_own on public.saved_shared
  for select to authenticated using (user_id = (select auth.uid()));
create policy saved_insert_own on public.saved_shared
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy saved_delete_own on public.saved_shared
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.saved_shared from anon;

-- 복사한 사용자 기록 (copies 를 사람당 한 번만 세려고 둬요. 클라이언트는 직접 못 읽어요)
create table public.shared_copies (
  user_id    uuid not null references auth.users (id) on delete cascade,
  token      text not null references public.shared_itineraries (token) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, token)
);
comment on table public.shared_copies is 'copy_shared() 가 사용자당 한 번만 세도록 남기는 기록. 정책 없음 = 클라이언트 접근 불가.';
alter table public.shared_copies enable row level security;
revoke all on public.shared_copies from anon, authenticated;
