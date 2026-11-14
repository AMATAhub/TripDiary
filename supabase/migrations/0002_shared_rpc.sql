-- ═══════════════════════════════════════════════════════════════════════════
-- 또떠나 — 0002 공유 일정 RPC
--   list_public_shared  : 공개 일정 목록 (차단한 작성자 제외, 월·스타일·일수·검색 필터, 정렬)
--   get_shared_by_token : 토큰으로 한 건 (public·link 모두. link 는 이 함수로만 열려요)
--   publish_shared      : 공유 일정 올리기 (토큰·작성자는 서버가 정해요)
--   copy_shared         : 내 여행으로 복사했다고 기록하고 copies 를 올려요 (사용자당 1회)
-- ═══════════════════════════════════════════════════════════════════════════

create or replace function public.list_public_shared(
  p_month     integer default null,  -- 1~12, 다녀온 달
  p_style     text    default null,  -- 동행·테마 한 단어 (부분 일치)
  p_max_days  integer default null,  -- N일 이하
  p_query     text    default null,  -- 제목·도시 검색 (대소문자 무시)
  p_sort      text    default 'recent', -- recent | short | popular
  p_limit     integer default 30,
  p_offset    integer default 0
)
returns setof jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select public.shared_to_json(s)
    from public.shared_itineraries s
   where s.visibility = 'public'
     and (p_month is null or substring(s.month from 6 for 2)::integer = p_month)
     and (p_style is null or p_style = '' or s.style ilike '%' || p_style || '%'
          or s.payload -> 'themes' ? p_style)
     and (p_max_days is null or s.days <= p_max_days)
     and (p_query is null or p_query = ''
          or s.title ilike '%' || p_query || '%'
          or s.payload ->> 'destinations' ilike '%' || p_query || '%')
     -- 내가 차단한 작성자는 빼요 (비로그인이면 auth.uid() 가 null 이라 아무도 빠지지 않아요)
     and not exists (
       select 1 from public.blocks b
        where b.blocker_id = (select auth.uid()) and b.blocked_id = s.owner_id)
   order by
     case when p_sort = 'short' then s.days end asc nulls last,
     case when p_sort = 'popular' then s.copies end desc nulls last,
     s.month desc,
     s.created_at desc
   limit least(greatest(coalesce(p_limit, 30), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;
comment on function public.list_public_shared(integer, text, integer, text, text, integer, integer) is
  '공개 공유 일정 목록. 호출한 사용자가 차단한 작성자는 빠져요. security invoker 라 RLS(public 만)가 그대로 적용돼요.';

grant execute on function public.list_public_shared(integer, text, integer, text, text, integer, integer) to anon, authenticated;

-- link 일정은 RLS 로는 안 보이므로 security definer 로 "토큰을 아는 경우"에만 한 건 돌려줘요.
-- 토큰은 128비트 무작위라 추측으로 열 수 없어요. 목록 함수가 아니므로 열거도 안 돼요.
create or replace function public.get_shared_by_token(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.shared_to_json(s)
    from public.shared_itineraries s
   where s.token = p_token
     and char_length(p_token) between 4 and 120
     and s.visibility in ('public', 'link');
$$;
comment on function public.get_shared_by_token(text) is '토큰으로 공유 일정 한 건(public·link). link 공개 범위는 이 함수로만 열려요.';

revoke execute on function public.get_shared_by_token(text) from public;
grant execute on function public.get_shared_by_token(text) to anon, authenticated;

-- 올리기: 클라이언트가 보낸 payload 에서 서버가 정할 값은 덮어써요.
create or replace function public.publish_shared(
  p_payload      jsonb,
  p_visibility   text default 'link',
  p_origin_token text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.shared_itineraries%rowtype;
  v_clean jsonb;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if p_visibility not in ('public', 'link') then
    raise exception 'invalid visibility' using errcode = '22023';
  end if;
  if jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid payload' using errcode = '22023';
  end if;
  -- 서버가 정하는 값은 payload 에 남기지 않아요
  v_clean := p_payload - array['token', 'author', 'visibility', 'copies', 'createdAt', 'isSample'];

  insert into public.shared_itineraries (author_name, title, month, days, style, payload, visibility, origin_token)
  values (
    left(coalesce(p_payload -> 'author' ->> 'name', ''), 40),
    p_payload ->> 'title',
    p_payload ->> 'month',
    (p_payload ->> 'days')::smallint,
    left(coalesce(p_payload ->> 'companionStyle', ''), 20),
    v_clean,
    p_visibility,
    -- 존재하는 원본만 출처로 받아요 (없거나 볼 수 없는 토큰이면 비워요)
    (select s.token from public.shared_itineraries s where s.token = p_origin_token and s.visibility in ('public', 'link'))
  )
  returning * into v_row;

  return public.shared_to_json(v_row);
end;
$$;
comment on function public.publish_shared(jsonb, text, text) is '공유 일정을 올려요. 토큰·작성자 id·copies·생성 시각은 서버가 정해요.';

revoke execute on function public.publish_shared(jsonb, text, text) from public, anon;
grant execute on function public.publish_shared(jsonb, text, text) to authenticated;

-- 복사: 사용자당 한 번만 copies 를 올리고 일정 JSON 을 돌려줘요 (복사 자체는 클라이언트가 해요).
-- copies 열은 클라이언트에 update 권한이 없으므로 security definer 로 올려요.
create or replace function public.copy_shared(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.shared_itineraries%rowtype;
  v_inserted integer;
begin
  select * into v_row from public.shared_itineraries
   where token = p_token and visibility in ('public', 'link');
  if not found then
    return null;
  end if;

  -- 비로그인 복사는 세지 않아요 (익명으로 숫자를 부풀릴 수 없게)
  if v_uid is not null and v_uid <> v_row.owner_id then
    insert into public.shared_copies (user_id, token) values (v_uid, p_token)
    on conflict do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted > 0 then
      update public.shared_itineraries set copies = copies + 1 where token = p_token
      returning * into v_row;
    end if;
  end if;

  return public.shared_to_json(v_row);
end;
$$;
comment on function public.copy_shared(text) is '공유 일정을 내 여행으로 복사했다고 기록해요. copies 는 사용자당 한 번만 올라가요.';

revoke execute on function public.copy_shared(text) from public;
grant execute on function public.copy_shared(text) to anon, authenticated;
