-- ═══════════════════════════════════════════════════════════════════════════
-- 0005 같이 편집 — SQL 확인 (psql 로 실행, 한 트랜잭션 안에서 하고 끝에 되돌려요)
--
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/0005_collab_test.sql
--
-- 0001~0005 가 적용된 로컬 DB(`supabase start` 의 postgres, 연결 주소는 `supabase status`)에서 돌려요.
-- 운영 DB 에서는 돌리지 않아요(auth.users 에 시험 계정을 넣었다가 되돌려요).
-- pgTAP 이 아니라 평범한 SQL 이라 `supabase test db`(pg_prove) 대상이 아니에요.
-- 실패하면 'FAIL: …' 오류로 멈추고, 끝까지 가면 마지막에 'ALL PASSED' 알림이 나와요.
-- 사용자 바꾸기: tdtest.login(uid) = request.jwt.claims + role authenticated, `reset role` = 다시 관리자.
-- ═══════════════════════════════════════════════════════════════════════════

\set ON_ERROR_STOP 1
begin;

-- ───────────── 시험 도우미 (트랜잭션 끝에 함께 사라져요) ─────────────
create schema tdtest;
grant usage on schema tdtest to authenticated, anon;
create table tdtest.vars (k text primary key, v text);
grant all on tdtest.vars to authenticated, anon;
create table tdtest.passed (n serial primary key, msg text);
grant all on tdtest.passed to authenticated, anon;
grant usage on sequence tdtest.passed_n_seq to authenticated, anon;

create function tdtest.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is not true then
    raise exception 'FAIL: %', p_msg;
  end if;
  insert into tdtest.passed (msg) values (p_msg);
end $$;

-- p_sql 을 실행해서 SQLSTATE p_code 오류가 나야 통과
create function tdtest.throws(p_sql text, p_code text, p_msg text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_code then
      insert into tdtest.passed (msg) values (p_msg);
      return;
    end if;
    raise exception 'FAIL: % (expected %, got % %)', p_msg, p_code, sqlstate, sqlerrm;
  end;
  raise exception 'FAIL: % (expected %, no error)', p_msg, p_code;
end $$;

create function tdtest.login(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated', 'aud', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function tdtest.put(p_k text, p_v text) returns void language sql as $$
  insert into tdtest.vars values (p_k, p_v) on conflict (k) do update set v = excluded.v;
$$;
create function tdtest.get(p_k text) returns text language sql stable as $$
  select v from tdtest.vars where k = p_k;
$$;
create function tdtest.trip(p_id text, p_name text) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_id, 'name', p_name, 'destinations', jsonb_build_array());
$$;

-- ───────────── 시험 계정 ─────────────
-- A 소유자, B 링크로 들어오는 편집자, C 남, D 이메일 초대(인증됨), E 이메일 미인증, F0~F8 인원 채우기
insert into auth.users (id, aud, role, email, email_confirmed_at) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'a@example.com', now()),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'b@example.com', now()),
  ('aaaaaaaa-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'c@example.com', now()),
  ('aaaaaaaa-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'd@example.com', now()),
  ('aaaaaaaa-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'e@example.com', null);
insert into auth.users (id, aud, role, email, email_confirmed_at)
select ('ffffffff-0000-4000-8000-00000000000' || n)::uuid, 'authenticated', 'authenticated', 'f' || n || '@example.com', now()
  from generate_series(0, 8) n;
update public.profiles set display_name = '에이' where id = 'aaaaaaaa-0000-4000-8000-000000000001';
update public.profiles set display_name = '비' where id = 'aaaaaaaa-0000-4000-8000-000000000002';

-- ═════════════ 1. 소유자가 여행을 만들고 편집 링크를 만들어요 ═════════════
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
do $$
declare r jsonb; r2 jsonb;
begin
  r := public.push_trip_v2(null, 't1', tdtest.trip('t1', '오사카'), null, now(), false);
  perform tdtest.ok(r = '{"ok": true, "rev": 1}'::jsonb, 'v2: 새 여행 rev 1');
  perform tdtest.ok((select updated_by from public.trips where id = 't1') = auth.uid(), 'v2: updated_by = 쓴 사람');

  -- 공유하지 않은 여행은 옛 push_trip 이 그대로 동작해요
  r := public.push_trip('t0', tdtest.trip('t0', '혼자'), null, now(), false);
  perform tdtest.ok((r ->> 'ok')::boolean and (r ->> 'rev')::int = 1, 'v1: 멤버 없는 여행은 그대로 써요');
  r := public.push_trip('t0', tdtest.trip('t0', '혼자2'), 1, now(), false);
  perform tdtest.ok((r ->> 'rev')::int = 2, 'v1: rev 규칙 그대로');

  r := public.create_trip_link_invite('t1');
  perform tdtest.ok((r ->> 'token') ~ '^[0-9a-f]{64}$', '링크: 64자 hex 토큰을 한 번 돌려줘요');
  perform tdtest.ok(r ->> 'role' = 'editor' and (r ->> 'max_uses')::int = 10, '링크: 편집자·10번');
  perform tdtest.ok((r ->> 'expires_at')::timestamptz between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour', '링크: 7일');
  perform tdtest.put('token1', r ->> 'token');
  perform tdtest.ok(exists (select 1 from public.trip_members where trip_id = 't1' and role = 'owner'
                            and user_id = auth.uid()), '링크: 소유자 멤버 행이 생겨요');
  -- 공유 시작(소유자 행만)으로는 v1 이 막히지 않아요
  r2 := public.push_trip('t1', tdtest.trip('t1', '오사카'), 1, now(), false);
  perform tdtest.ok((r2 ->> 'rev')::int = 2, 'v1: 소유자 행만 있으면 아직 써요');

  r := public.create_trip_link_invite('t1');
  perform tdtest.put('token', r ->> 'token');
  perform tdtest.put('link_invite', r ->> 'invite_id');
  perform tdtest.ok(r ->> 'token' <> tdtest.get('token1'), '링크 다시 만들기: 새 토큰');
  perform tdtest.ok((select count(*) from public.list_trip_invites('t1') where kind = 'link') = 1, '링크: 여행당 살아 있는 링크 하나');

  perform tdtest.throws($q$select public.create_trip_link_invite('없는여행')$q$, 'TD002', '링크: 없는 여행은 TD002');
end $$;

-- 토큰은 해시로만 저장돼요
reset role;
do $$ begin
  perform tdtest.ok(not exists (select 1 from public.trip_invites
                                 where encode(token_hash, 'escape') like '%' || tdtest.get('token') || '%'), '링크: 원래 토큰은 저장하지 않아요');
  perform tdtest.ok((select token_hash from public.trip_invites where id = tdtest.get('link_invite')::uuid)
                    = sha256(convert_to(tdtest.get('token'), 'UTF8')), '링크: sha256 해시로 찾아요');
end $$;

-- ═════════════ 2. 남(C)은 초대·멤버 정보를 못 봐요 ═════════════
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000003');
do $$ begin
  perform tdtest.throws($q$select public.create_trip_link_invite('t1')$q$, 'TD002', '남: 남의 여행 링크를 못 만들어요');
  perform tdtest.ok((select count(*) from public.list_trip_invites('t1')) = 0, '남: 남의 초대 목록은 비어요');
  perform tdtest.throws($q$select * from public.trip_invites$q$, '42501', '남: trip_invites 직접 읽기 불가');
  perform tdtest.throws($q$select * from public.trip_invite_attempts$q$, '42501', '남: 시도 기록 직접 읽기 불가');
  perform tdtest.throws($q$insert into public.trip_members values ('aaaaaaaa-0000-4000-8000-000000000001', 't1', auth.uid(), 'editor', now())$q$,
                        '42501', '남: 멤버 행 직접 넣기 불가');
  perform tdtest.ok((select count(*) from public.trips) = 0, '남: 남의 여행 행이 안 보여요');
  perform tdtest.ok(not public.revoke_trip_invite(tdtest.get('link_invite')::uuid), '남: 남의 초대를 못 꺼요');
  perform tdtest.throws($q$select public.collab_add_member('aaaaaaaa-0000-4000-8000-000000000001', 't1', auth.uid(), 'editor')$q$,
                        '42501', '남: 내부 도우미 실행 불가');
end $$;

-- ═════════════ 3. B 가 링크로 들어와요 ═════════════
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000002');
do $$
declare r jsonb;
begin
  r := public.get_trip_invite(tdtest.get('token1'));
  perform tdtest.ok(r = '{"ok": false, "reason": "expired"}'::jsonb, '미리보기: 꺼진 이전 링크는 expired');

  r := public.get_trip_invite(tdtest.get('token'));
  perform tdtest.ok((r ->> 'ok')::boolean and r ->> 'trip_title' = '오사카' and r ->> 'owner_name' = '에이', '미리보기: 여행 이름·소유자 닉네임');
  perform tdtest.ok(not (r ? 'token') and not (r ? 'email') and not (r ? 'owner_id') and not (r ? 'trip_id'), '미리보기: 토큰·이메일·id 없음');
  perform tdtest.ok(not (r ->> 'already_member')::boolean and not (r ->> 'full')::boolean, '미리보기: 아직 멤버 아님');

  r := public.accept_trip_invite(tdtest.get('token'));
  perform tdtest.ok((r ->> 'ok')::boolean and r ->> 'role' = 'editor' and not (r ->> 'already_member')::boolean
                    and r ->> 'owner_id' = 'aaaaaaaa-0000-4000-8000-000000000001' and r ->> 'trip_id' = 't1', '수락: 편집자로 들어와요');
  r := public.accept_trip_invite(tdtest.get('token'));
  perform tdtest.ok((r ->> 'ok')::boolean and (r ->> 'already_member')::boolean, '수락: 두 번째는 already_member');
end $$;
reset role;
select tdtest.ok((select uses from public.trip_invites where id = tdtest.get('link_invite')::uuid) = 1, '수락: 이미 멤버면 횟수를 안 올려요');

-- ═════════════ 4. 옛 push_trip 은 멤버 있는 여행을 거절해요 ═════════════
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
select tdtest.throws($q$select public.push_trip('t1', tdtest.trip('t1', '덮어쓰기'), 2, now(), false)$q$, 'TD001', 'v1: 멤버 있는 여행은 TD001');
select tdtest.throws($q$select public.push_trip('t1', null, 2, now(), true)$q$, 'TD001', 'v1: 멤버 있는 여행 삭제도 TD001');

-- ═════════════ 5. 편집자 B 의 읽기·쓰기 ═════════════
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000002');
do $$
declare r jsonb; n int;
begin
  perform tdtest.ok((select count(*) from public.list_trips_v2(null)
                      where id = 't1' and role = 'editor' and owner_id = 'aaaaaaaa-0000-4000-8000-000000000001') = 1,
                    'list_v2: 같이 쓰는 여행이 역할과 함께 와요');
  perform tdtest.ok((select count(*) from public.list_trips_v2(null) where id = 't0') = 0, 'list_v2: 공유 안 한 남의 여행은 안 와요');
  perform tdtest.ok((select count(*) from public.list_trips_v2(now() + interval '1 hour')) = 0, 'list_v2: p_since 이후만');
  perform tdtest.ok((select count(*) from public.trips where id = 't1') = 1, 'RLS: 멤버는 trips 행을 읽어요');
  -- 옛 앱의 읽기(owner_id = 내 uid)는 결과가 그대로예요
  perform tdtest.ok((select count(*) from public.trips where owner_id = auth.uid()) = 0, 'RLS: 옛 앱 읽기 결과 그대로');

  r := public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 't1', tdtest.trip('t1', '오사카 B'), 2, now(), false);
  perform tdtest.ok(r = '{"ok": true, "rev": 3}'::jsonb, 'v2: 편집자가 써요');
  r := public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 't1', tdtest.trip('t1', '늦은 값'), 2, now(), false);
  perform tdtest.ok(not (r ->> 'ok')::boolean and (r -> 'current' ->> 'rev')::int = 3
                    and r -> 'current' ->> 'updated_by' = 'aaaaaaaa-0000-4000-8000-000000000002'
                    and r -> 'current' -> 'payload' ->> 'name' = '오사카 B', 'v2: 옛 rev 면 현재 행(updated_by 포함)');

  perform tdtest.throws($q$select public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 't1', null, 3, now(), true)$q$,
                        'TD003', 'v2: 편집자는 삭제 못 해요');
  perform tdtest.throws($q$select public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 't1', tdtest.trip('다른id', 'x'), 3, now(), false)$q$,
                        '22023', 'v2: payload id 가 다르면 22023');
  perform tdtest.throws($q$select public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 't0', tdtest.trip('t0', 'x'), 2, now(), false)$q$,
                        'TD002', 'v2: 멤버가 아닌 여행은 TD002');
  perform tdtest.throws($q$select public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 'new', tdtest.trip('new', 'x'), null, now(), false)$q$,
                        'TD002', 'v2: 남의 이름으로 새 여행을 못 만들어요');

  -- 직접 update 는 정책이 없어 0줄
  update public.trips set payload = tdtest.trip('t1', '직접') where id = 't1';
  get diagnostics n = row_count;
  perform tdtest.ok(n = 0, 'RLS: 멤버의 직접 update 는 0줄');

  -- 멤버 목록: 닉네임·역할만
  perform tdtest.ok((select count(*) from public.list_trip_members('aaaaaaaa-0000-4000-8000-000000000001', 't1')) = 2, '멤버 목록: 2명');
  perform tdtest.ok((select role = 'owner' and display_name = '에이' and not is_me
                       from public.list_trip_members('aaaaaaaa-0000-4000-8000-000000000001', 't1') limit 1), '멤버 목록: 소유자가 맨 앞, 닉네임');
  perform tdtest.ok((select count(*) from public.list_trip_members('aaaaaaaa-0000-4000-8000-000000000001', 't1')
                      where is_me and role = 'editor' and display_name = '비') = 1, '멤버 목록: 나');
  perform tdtest.ok((select count(*) from public.trip_members) = 1, 'RLS: 멤버는 자기 멤버 행만 직접 읽어요');
  perform tdtest.ok((select count(*) from public.profiles) = 1, 'RLS: 다른 멤버 프로필은 직접 못 읽어요');
end $$;

reset role;
do $$ begin
  perform tdtest.ok((select updated_by from public.trips where id = 't1' and owner_id = 'aaaaaaaa-0000-4000-8000-000000000001')
                    = 'aaaaaaaa-0000-4000-8000-000000000002', 'v2: updated_by = 편집자');
  perform tdtest.ok(exists (select 1 from realtime.messages
                             where topic = 'trip:aaaaaaaa-0000-4000-8000-000000000001:t1' and event = 'trip_changed'
                               and private and payload ->> 'rev' = '3'
                               and payload ->> 'updated_by' = 'aaaaaaaa-0000-4000-8000-000000000002'
                               and not (payload ? 'payload')), 'Realtime: trip_changed 신호(내용 없음)');
  perform tdtest.ok(exists (select 1 from realtime.messages
                             where topic = 'trip:aaaaaaaa-0000-4000-8000-000000000001:t1' and event = 'members_changed'
                               and payload ->> 'change' = 'joined'
                               and payload ->> 'user_id' = 'aaaaaaaa-0000-4000-8000-000000000002'), 'Realtime: members_changed joined');
  perform tdtest.ok(not exists (select 1 from realtime.messages where topic like '%:t0'), 'Realtime: 공유 안 한 여행은 신호 없음');
end $$;

-- updated_by 는 클라이언트 직접 쓰기로 꾸밀 수 없어요(소유자의 trips_update_own·trips_insert_own 길)
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
update public.trips set updated_by = 'aaaaaaaa-0000-4000-8000-000000000003' where id = 't1';
update public.trips set updated_by = 'aaaaaaaa-0000-4000-8000-000000000002' where id = 't0';
insert into public.trips (owner_id, id, payload, rev, updated_at, updated_by)
values ('aaaaaaaa-0000-4000-8000-000000000001', 'tx', tdtest.trip('tx', '직접'), 1, now(), 'aaaaaaaa-0000-4000-8000-000000000002');
reset role;
do $$ begin
  perform tdtest.ok((select updated_by from public.trips where id = 't1') = 'aaaaaaaa-0000-4000-8000-000000000002',
                    'updated_by: 소유자가 직접 update 로 바꿔도 그대로');
  perform tdtest.ok((select updated_by from public.trips where id = 't0') is null, 'updated_by: 공유 안 한 여행도 직접 못 채워요');
  perform tdtest.ok((select updated_by from public.trips where id = 'tx') is null, 'updated_by: 직접 insert 로 못 채워요');
end $$;
delete from public.trips where id = 'tx';

-- 남은 멤버 목록·쓰기 불가
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000003');
select tdtest.throws($q$select * from public.list_trip_members('aaaaaaaa-0000-4000-8000-000000000001', 't1')$q$, 'TD002', '남: 멤버 목록 TD002');
select tdtest.throws($q$select public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 't1', tdtest.trip('t1', 'x'), 3, now(), false)$q$,
                     'TD002', '남: 쓰기 TD002');

-- ═════════════ 6. Realtime 채널 권한 ═════════════
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000002');
select set_config('realtime.topic', 'trip:aaaaaaaa-0000-4000-8000-000000000001:t1', true);
do $$ declare n int; begin
  perform tdtest.ok(public.can_join_trip_topic('trip:aaaaaaaa-0000-4000-8000-000000000001:t1'), '채널: 멤버 들어가요');
  perform tdtest.ok(not public.can_join_trip_topic('trip:aaaaaaaa-0000-4000-8000-000000000001:t0'), '채널: 멤버 아닌 여행 거절');
  perform tdtest.ok(not public.can_join_trip_topic('trip:AAAAAAAA-0000-4000-8000-000000000001:t1'), '채널: 대문자 uuid 거절');
  perform tdtest.ok(not public.can_join_trip_topic('trip:not-a-uuid:t1'), '채널: 모양이 틀리면 거절(오류 아님)');
  perform tdtest.ok(not public.can_join_trip_topic('room:x'), '채널: 다른 topic 거절');
  perform tdtest.ok(not public.can_join_trip_topic(null), '채널: null 거절');
  perform tdtest.ok((select count(*) from realtime.messages where event = 'trip_changed') >= 1, '채널: 멤버는 신호를 받아요');
  insert into realtime.messages (topic, extension, event, payload, private)
  values (realtime.topic(), 'presence', 'presence', '{"field":"places.p1.name"}', true);
  get diagnostics n = row_count;
  perform tdtest.ok(n = 1, '채널: 멤버는 presence 를 보내요');
end $$;
select tdtest.throws($q$insert into realtime.messages (topic, extension, event, payload, private)
                       values (realtime.topic(), 'broadcast', 'trip_changed', '{}', true)$q$,
                     '42501', '채널: 클라이언트는 broadcast 를 못 보내요(가짜 신호 차단)');

select tdtest.login('aaaaaaaa-0000-4000-8000-000000000003');
do $$ begin
  perform tdtest.ok((select count(*) from realtime.messages) = 0, '채널: 남은 신호를 못 받아요');
end $$;
select tdtest.throws($q$insert into realtime.messages (topic, extension, event, payload, private)
                       values (realtime.topic(), 'presence', 'presence', '{}', true)$q$,
                     '42501', '채널: 남은 presence 를 못 보내요');

-- ═════════════ 7. 이메일 초대 ═════════════
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
do $$
declare r jsonb; r2 jsonb; r3 jsonb;
begin
  r := public.invite_trip_member_by_email('t1', '  D@Example.com ');
  perform tdtest.ok((r ->> 'ok')::boolean and r ? 'invite_id', '이메일: 초대를 남겨요');
  perform tdtest.put('d_invite', r ->> 'invite_id');
  r2 := public.invite_trip_member_by_email('t1', 'd@example.com');
  perform tdtest.ok(r2 ->> 'invite_id' = r ->> 'invite_id', '이메일: 같은 주소는 같은 초대');
  r3 := public.invite_trip_member_by_email('t1', 'nobody-here@example.com');
  perform tdtest.ok((select array_agg(k order by k) from jsonb_object_keys(r3) k) = (select array_agg(k order by k) from jsonb_object_keys(r) k),
                    '이메일: 계정이 없는 주소도 같은 모양(가입 여부 안 드러남)');
  perform tdtest.put('nobody_invite', r3 ->> 'invite_id');
  r3 := public.invite_trip_member_by_email('t1', 'e@example.com');
  perform tdtest.put('e_invite', r3 ->> 'invite_id');
  r3 := public.invite_trip_member_by_email('t1', 'c@example.com');
  perform tdtest.put('c_invite', r3 ->> 'invite_id');
  perform tdtest.throws($q$select public.invite_trip_member_by_email('t1', 'not-an-email')$q$, '22023', '이메일: 형식이 틀리면 22023');
  perform tdtest.ok((select count(*) from public.list_trip_invites('t1') where kind = 'email') = 4, '이메일: 소유자는 대기 목록을 봐요');
  perform tdtest.ok((select email from public.list_trip_invites('t1') where id = tdtest.get('d_invite')::uuid) = 'd@example.com',
                    '이메일: 소문자로 저장');
end $$;

select tdtest.login('aaaaaaaa-0000-4000-8000-000000000003');
select tdtest.throws($q$select public.invite_trip_member_by_email('t1', 'x@example.com')$q$, 'TD002', '이메일: 남은 초대 못 해요');
do $$ declare r jsonb; begin
  r := public.accept_email_invite(tdtest.get('d_invite')::uuid);
  perform tdtest.ok(r = '{"ok": false, "reason": "invalid"}'::jsonb, '이메일: 다른 주소의 초대는 invalid');
  perform tdtest.ok((select count(*) from public.list_my_email_invites()) = 1, '이메일: C 는 자기 초대만 봐요');
  perform tdtest.ok(public.decline_email_invite(tdtest.get('c_invite')::uuid), '이메일: 거절');
  perform tdtest.ok((select count(*) from public.list_my_email_invites()) = 0, '이메일: 거절하면 목록에서 빠져요');
  perform tdtest.ok(not public.decline_email_invite(tdtest.get('d_invite')::uuid), '이메일: 남의 초대는 거절 못 해요');
end $$;

select tdtest.login('aaaaaaaa-0000-4000-8000-000000000005');
do $$ begin
  perform tdtest.ok((select count(*) from public.list_my_email_invites()) = 0, '이메일: 인증 안 된 주소는 안 보여요');
  perform tdtest.ok(public.accept_email_invite(tdtest.get('e_invite')::uuid) = '{"ok": false, "reason": "invalid"}'::jsonb,
                    '이메일: 인증 안 된 주소는 수락 못 해요');
end $$;

select tdtest.login('aaaaaaaa-0000-4000-8000-000000000004');
do $$ declare r jsonb; begin
  perform tdtest.ok((select count(*) from public.list_my_email_invites()
                      where trip_title = '오사카 B' and owner_name = '에이' and role = 'editor') = 1, '이메일: D 에게 초대가 보여요');
  r := public.accept_email_invite(tdtest.get('d_invite')::uuid);
  perform tdtest.ok((r ->> 'ok')::boolean and r ->> 'role' = 'editor' and not (r ->> 'already_member')::boolean, '이메일: 수락');
  perform tdtest.ok((select count(*) from public.list_my_email_invites()) = 0, '이메일: 수락하면 목록에서 빠져요');
  r := public.accept_email_invite(tdtest.get('d_invite')::uuid);
  perform tdtest.ok((r ->> 'ok')::boolean and (r ->> 'already_member')::boolean, '이메일: 다시 수락해도 ok(already_member)');
end $$;

select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
do $$ begin
  perform tdtest.ok(public.revoke_trip_invite(tdtest.get('nobody_invite')::uuid), '이메일: 소유자가 초대를 꺼요');
  perform tdtest.ok(not public.revoke_trip_invite(tdtest.get('nobody_invite')::uuid), '이메일: 이미 꺼진 초대는 false');
  perform tdtest.ok(not public.revoke_trip_invite(tdtest.get('d_invite')::uuid), '이메일: 받은 초대는 못 꺼요');
end $$;

-- 끝난 초대(받음·거절·끔)는 주소를 비워요. 대기 중인 초대만 주소가 남아요.
reset role;
do $$ begin
  perform tdtest.ok((select email_lower is null and accepted_at is not null from public.trip_invites where id = tdtest.get('d_invite')::uuid),
                    '이메일 보관: 받으면 주소를 비워요');
  perform tdtest.ok((select email_lower is null and declined_at is not null from public.trip_invites where id = tdtest.get('c_invite')::uuid),
                    '이메일 보관: 거절하면 주소를 비워요');
  perform tdtest.ok((select email_lower is null and revoked_at is not null from public.trip_invites where id = tdtest.get('nobody_invite')::uuid),
                    '이메일 보관: 끄면 주소를 비워요');
  perform tdtest.ok((select email_lower = 'e@example.com' from public.trip_invites where id = tdtest.get('e_invite')::uuid),
                    '이메일 보관: 대기 중인 초대는 주소가 남아요');
end $$;

-- ═════════════ 7b. 뺀 멤버는 예전 초대로 다시 못 들어와요 ═════════════
-- t2: A 소유. D 는 이메일 초대로, F8 은 링크로 들어와요(F8 에게는 대기 중인 이메일 초대도 있어요).
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
do $$ declare r jsonb; begin
  perform public.push_trip_v2(null, 't2', tdtest.trip('t2', '교토'), null, now(), false);
  perform tdtest.put('d2_invite', public.invite_trip_member_by_email('t2', 'd@example.com') ->> 'invite_id');
  perform tdtest.put('f8_invite', public.invite_trip_member_by_email('t2', 'f8@example.com') ->> 'invite_id');
  r := public.create_trip_link_invite('t2');
  perform tdtest.put('token2', r ->> 'token');
  perform tdtest.put('link2_invite', r ->> 'invite_id');
end $$;
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000004');
select tdtest.ok((public.accept_email_invite(tdtest.get('d2_invite')::uuid) ->> 'ok')::boolean, '재참여: D 가 이메일 초대로 들어와요');
select tdtest.login('ffffffff-0000-4000-8000-000000000008');
select tdtest.ok((public.accept_trip_invite(tdtest.get('token2')) ->> 'ok')::boolean, '재참여: F8 이 링크로 들어와요');

select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
select tdtest.ok(public.remove_trip_member('t2', 'aaaaaaaa-0000-4000-8000-000000000004'), '재참여: 소유자가 D 를 빼요');
select tdtest.ok(public.remove_trip_member('t2', 'ffffffff-0000-4000-8000-000000000008'), '재참여: 소유자가 F8 을 빼요');

select tdtest.login('aaaaaaaa-0000-4000-8000-000000000004');
do $$ begin
  perform tdtest.ok(public.accept_email_invite(tdtest.get('d2_invite')::uuid) = '{"ok": false, "reason": "expired"}'::jsonb,
                    '재참여: 뺀 사람은 받은 이메일 초대를 다시 써도 expired');
  perform tdtest.ok((select count(*) from public.list_trips_v2(null) where id = 't2') = 0, '재참여: D 의 목록에 t2 가 없어요');
end $$;

select tdtest.login('ffffffff-0000-4000-8000-000000000008');
do $$ declare r jsonb; begin
  perform tdtest.ok((select count(*) from public.list_my_email_invites() where trip_id = 't2') = 0,
                    '재참여: 뺀 사람의 대기 중인 이메일 초대가 꺼져요');
  r := public.accept_email_invite(tdtest.get('f8_invite')::uuid);
  perform tdtest.ok(not (r ->> 'ok')::boolean, '재참여: 꺼진 이메일 초대는 못 받아요');
end $$;

-- 편집 링크는 화면에서 "링크도 끄기"를 고르면 revoke_trip_invite 로 꺼요. 끄기 전에는 링크로 다시 들어올 수 있어요.
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
select tdtest.ok(public.revoke_trip_invite(tdtest.get('link2_invite')::uuid), '재참여: 소유자가 링크를 꺼요');
select tdtest.login('ffffffff-0000-4000-8000-000000000008');
select tdtest.ok(public.accept_trip_invite(tdtest.get('token2')) = '{"ok": false, "reason": "expired"}'::jsonb,
                 '재참여: 꺼진 링크로는 다시 못 들어와요');
reset role;
do $$ begin
  perform tdtest.ok((select revoked_at is not null and email_lower is null from public.trip_invites where id = tdtest.get('f8_invite')::uuid),
                    '재참여: 빼기로 꺼진 초대도 주소를 비워요');
  perform tdtest.ok(not exists (select 1 from public.trip_members where trip_id = 't2' and user_id <> owner_id), '재참여: t2 에 멤버가 없어요');
end $$;

-- ═════════════ 8. 잘못된 토큰 시도 제한 ═════════════
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000003');
do $$ declare r jsonb; i int; begin
  r := public.accept_trip_invite('짧은토큰');
  perform tdtest.ok(r = '{"ok": false, "reason": "invalid"}'::jsonb, '제한: 모양이 틀린 토큰 invalid');
  for i in 1..9 loop
    r := public.get_trip_invite(repeat('0', 63) || i::text);
    perform tdtest.ok(r ->> 'reason' = 'invalid', '제한: 모르는 토큰 invalid ' || i);
  end loop;
  r := public.get_trip_invite(tdtest.get('token'));
  perform tdtest.ok(r = '{"ok": false, "reason": "rate_limited"}'::jsonb, '제한: 10번 틀리면 맞는 토큰도 rate_limited');
  r := public.accept_trip_invite(tdtest.get('token'));
  perform tdtest.ok(r = '{"ok": false, "reason": "rate_limited"}'::jsonb, '제한: 수락도 rate_limited');
end $$;
reset role;
-- 창이 지나면 다시 돼요
update public.trip_invite_attempts set window_start = now() - interval '2 hours'
 where user_id = 'aaaaaaaa-0000-4000-8000-000000000003';
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000003');
select tdtest.ok((public.get_trip_invite(tdtest.get('token')) ->> 'ok')::boolean, '제한: 1시간 창이 지나면 풀려요');

-- ═════════════ 9. 최대 10명(소유자 포함) ═════════════
-- 지금 A·B·D = 3명. F0~F6 7명이 들어오면 10명, F7 은 거절.
do $$ declare r jsonb; i int; begin
  for i in 0..6 loop
    perform tdtest.login(('ffffffff-0000-4000-8000-00000000000' || i)::uuid);
    r := public.accept_trip_invite(tdtest.get('token'));
    perform tdtest.ok((r ->> 'ok')::boolean, '인원: F' || i || ' 들어와요');
  end loop;
  perform tdtest.login('ffffffff-0000-4000-8000-000000000007');
  perform tdtest.ok((public.get_trip_invite(tdtest.get('token')) ->> 'full')::boolean, '인원: 미리보기 full');
  r := public.accept_trip_invite(tdtest.get('token'));
  perform tdtest.ok(r = '{"ok": false, "reason": "member_limit"}'::jsonb, '인원: 11번째는 member_limit');
end $$;
reset role;
select tdtest.ok((select count(*) from public.trip_members where trip_id = 't1') = 10, '인원: 소유자 포함 10명');
select tdtest.ok((select uses from public.trip_invites where id = tdtest.get('link_invite')::uuid) = 8, '인원: 거절은 횟수를 안 올려요');

-- 링크 쓰기 횟수: 10번이 다 차면 expired (2명 빼고 F7·F8 → 10번)
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
select tdtest.ok(public.remove_trip_member('t1', 'ffffffff-0000-4000-8000-000000000005'), '빼기: 소유자가 멤버를 빼요');
select tdtest.ok(public.remove_trip_member('t1', 'ffffffff-0000-4000-8000-000000000006'), '빼기: 한 명 더');
select tdtest.ok(not public.remove_trip_member('t1', 'ffffffff-0000-4000-8000-000000000006'), '빼기: 없는 멤버는 false');
select tdtest.throws($q$select public.remove_trip_member('t1', auth.uid())$q$, 'TD003', '빼기: 소유자 자신은 TD003');
select tdtest.throws($q$select public.leave_trip(auth.uid(), 't1')$q$, 'TD003', '나가기: 소유자는 TD003');
do $$ declare r jsonb; begin
  perform tdtest.login('ffffffff-0000-4000-8000-000000000007');
  perform tdtest.ok((public.accept_trip_invite(tdtest.get('token')) ->> 'ok')::boolean, '횟수: 9번째');
  perform tdtest.login('ffffffff-0000-4000-8000-000000000008');
  perform tdtest.ok((public.accept_trip_invite(tdtest.get('token')) ->> 'ok')::boolean, '횟수: 10번째');
  perform tdtest.login('ffffffff-0000-4000-8000-000000000005');
  r := public.accept_trip_invite(tdtest.get('token'));
  perform tdtest.ok(r = '{"ok": false, "reason": "expired"}'::jsonb, '횟수: 10번을 다 쓰면 expired');
  -- 빠진 사람은 바로 못 써요
  perform tdtest.throws($q$select public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 't1', tdtest.trip('t1', 'x'), 3, now(), false)$q$,
                        'TD002', '빼기: 빠진 멤버는 TD002');
  perform tdtest.ok((select count(*) from public.list_trips_v2(null)) = 0, '빼기: 빠진 멤버의 목록에서 사라져요');
end $$;

-- ═════════════ 10. 나가기 ═════════════
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000002');
select tdtest.ok(public.leave_trip('aaaaaaaa-0000-4000-8000-000000000001', 't1'), '나가기: B 가 나가요');
select tdtest.ok(not public.leave_trip('aaaaaaaa-0000-4000-8000-000000000001', 't1'), '나가기: 두 번째는 false');
select tdtest.ok((select count(*) from public.list_trips_v2(null)) = 0, '나가기: 목록에서 사라져요');
select tdtest.ok(not public.can_join_trip_topic('trip:aaaaaaaa-0000-4000-8000-000000000001:t1'), '나가기: 채널에 못 들어가요');
reset role;
select tdtest.ok(exists (select 1 from realtime.messages where event = 'members_changed' and payload ->> 'change' = 'left'
                          and payload ->> 'user_id' = 'aaaaaaaa-0000-4000-8000-000000000002'), '나가기: members_changed left');

-- ═════════════ 11. 보기 전용(viewer) — 서버는 칸만 열어 둬요 ═════════════
insert into public.trip_members (owner_id, trip_id, user_id, role)
values ('aaaaaaaa-0000-4000-8000-000000000001', 't1', 'aaaaaaaa-0000-4000-8000-000000000003', 'viewer');
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000003');
select tdtest.ok((select role from public.list_trips_v2(null) where id = 't1') = 'viewer', 'viewer: 읽어요');
select tdtest.throws($q$select public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 't1', tdtest.trip('t1', 'x'), 3, now(), false)$q$,
                     'TD003', 'viewer: 쓰기 TD003');

-- ═════════════ 12. 소유자가 여행을 지워요(묘비) ═════════════
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
select tdtest.ok((public.push_trip_v2(null, 't1', null, 3, now(), true) ->> 'rev')::int = 4, '묘비: 소유자가 지워요');
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000004');
do $$ declare r jsonb; begin
  perform tdtest.ok((select deleted_at is not null and payload is null from public.list_trips_v2(null) where id = 't1'),
                    '묘비: 멤버에게 묘비가 보여요');
  r := public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 't1', tdtest.trip('t1', '되살리기'), 4, now(), false);
  perform tdtest.ok(not (r ->> 'ok')::boolean and r -> 'current' ->> 'deleted_at' is not null, '묘비: 편집자는 되살리지 못해요');
  perform tdtest.ok(not public.can_join_trip_topic('trip:aaaaaaaa-0000-4000-8000-000000000001:t1'), '묘비: 채널 닫힘');
end $$;
select tdtest.login('ffffffff-0000-4000-8000-000000000005');
select tdtest.ok(public.get_trip_invite(tdtest.get('token')) ->> 'reason' = 'expired', '묘비: 링크 expired');
reset role;
do $$ begin
  perform tdtest.ok((select email_lower is null and revoked_at is not null from public.trip_invites where id = tdtest.get('e_invite')::uuid),
                    '묘비: 대기 중이던 이메일 초대를 끄고 주소를 비워요');
  perform tdtest.ok(not exists (select 1 from public.trip_invites
                                 where owner_id = 'aaaaaaaa-0000-4000-8000-000000000001' and trip_id = 't1'
                                   and revoked_at is null and accepted_at is null and declined_at is null),
                    '묘비: 살아 있는 초대가 없어요');
end $$;
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
select tdtest.throws($q$select public.create_trip_link_invite('t1')$q$, 'TD002', '묘비: 지운 여행은 링크를 못 만들어요');

-- ═════════════ 12b. 계정당 대기 이메일 초대 100개 ═════════════
-- C 가 여행 6개를 만들어 5개에 20개씩(100개) 초대하면, 6번째 여행의 첫 초대는 TD004.
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000003');
do $$ declare t int; n int; begin
  for t in 1..6 loop
    perform public.push_trip_v2(null, 'c' || t, tdtest.trip('c' || t, '스팸' || t), null, now(), false);
  end loop;
  for t in 1..5 loop
    for n in 1..20 loop
      perform public.invite_trip_member_by_email('c' || t, 'spam' || t || '-' || n || '@example.com');
    end loop;
  end loop;
  perform tdtest.throws($q$select public.invite_trip_member_by_email('c6', 'spam6-1@example.com')$q$, 'TD004',
                        '초대 총량: 계정당 대기 초대 100개를 넘으면 TD004');
  perform tdtest.ok(public.revoke_trip_invite((select id from public.list_trip_invites('c1') limit 1)), '초대 총량: 하나 끄면');
  perform tdtest.ok((public.invite_trip_member_by_email('c6', 'spam6-1@example.com') ->> 'ok')::boolean, '초대 총량: 다시 초대할 수 있어요');
end $$;

-- ═════════════ 13. 로그인 없음 ═════════════
reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select tdtest.throws($q$select public.push_trip_v2(null, 'x', null, null, now(), true)$q$, '42501', 'anon: push_trip_v2 실행 권한 없음');
select tdtest.throws($q$select public.accept_trip_invite('x')$q$, '42501', 'anon: accept_trip_invite 실행 권한 없음');
select tdtest.throws($q$select public.get_trip_invite('x')$q$, '42501', 'anon: get_trip_invite 실행 권한 없음');
reset role;
set local role authenticated;
select tdtest.throws($q$select public.push_trip_v2(null, 'x', null, null, now(), true)$q$, '28000', '토큰 없음: 28000');

-- ═════════════ 14. 회원탈퇴 연쇄 ═════════════
-- t3: A 소유, F0 편집자(마지막으로 씀). F0 탈퇴 → 멤버 행 삭제, updated_by null.
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
do $$ declare r jsonb; begin
  perform public.push_trip_v2(null, 't3', tdtest.trip('t3', '부산'), null, now(), false);
  perform tdtest.put('token3', public.create_trip_link_invite('t3') ->> 'token');
  perform public.invite_trip_member_by_email('t3', 'f0@example.com');
  perform tdtest.login('ffffffff-0000-4000-8000-000000000000');
  r := public.accept_trip_invite(tdtest.get('token3'));
  perform public.push_trip_v2('aaaaaaaa-0000-4000-8000-000000000001', 't3', tdtest.trip('t3', '부산 F0'), 1, now(), false);
  perform public.delete_my_account();
end $$;
reset role;
do $$ begin
  perform tdtest.ok(not exists (select 1 from public.trip_members where user_id = 'ffffffff-0000-4000-8000-000000000000'), '탈퇴(멤버): 멤버 행이 지워져요');
  perform tdtest.ok((select updated_by from public.trips where id = 't3') is null, '탈퇴(멤버): updated_by 는 null');
  perform tdtest.ok((select payload ->> 'name' from public.trips where id = 't3') = '부산 F0', '탈퇴(멤버): 소유자의 여행은 남아요');
end $$;

select tdtest.login('aaaaaaaa-0000-4000-8000-000000000001');
select public.delete_my_account();
reset role;
do $$ begin
  perform tdtest.ok(not exists (select 1 from public.trips where owner_id = 'aaaaaaaa-0000-4000-8000-000000000001'), '탈퇴(소유자): 여행 삭제');
  perform tdtest.ok(not exists (select 1 from public.trip_members where owner_id = 'aaaaaaaa-0000-4000-8000-000000000001'), '탈퇴(소유자): 멤버 행 연쇄 삭제');
  perform tdtest.ok(not exists (select 1 from public.trip_invites where owner_id = 'aaaaaaaa-0000-4000-8000-000000000001'), '탈퇴(소유자): 초대 연쇄 삭제');
  perform tdtest.ok(not exists (select 1 from auth.users where id = 'aaaaaaaa-0000-4000-8000-000000000001'), '탈퇴(소유자): 계정 삭제');
end $$;
select tdtest.login('aaaaaaaa-0000-4000-8000-000000000004');
select tdtest.ok((select count(*) from public.list_trips_v2(null)) = 0, '탈퇴(소유자): 멤버 목록에서 여행이 사라져요');

-- ═════════════ 끝 ═════════════
reset role;
do $$ begin
  raise notice 'ALL PASSED: % checks', (select count(*) from tdtest.passed);
end $$;
rollback;
