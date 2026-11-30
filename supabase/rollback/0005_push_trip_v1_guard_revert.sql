-- ═══════════════════════════════════════════════════════════════════════════
-- 되돌리기 (자동 적용 안 함) — 0005 의 push_trip v1 "멤버 여행 거절" 검사를 없애요
--
-- 이 파일은 supabase/migrations/ 밖에 있어서 `supabase db push` 가 돌리지 않아요.
-- 언제: 옛 번들(push_trip v1 만 아는 웹·앱)이 같이 편집하는 여행을 못 올려 문제가 클 때,
--       소유자가 결정하면 SQL 편집기에서 손으로 실행해요.
-- 결과: push_trip 이 0001 과 똑같아져요(인자·반환·권한 그대로). 0005 의 나머지(테이블·RPC·RLS·Realtime)는 그대로 둬요.
-- 주의: 되돌리면 옛 번들의 소유자가 멤버가 고친 내용을 rev 규칙대로(충돌이면 합쳐서) 다시 덮어쓸 수 있어요.
--       updated_by 는 채우지 않아요(옛 push_trip 과 같아요).
-- 다시 켜기: 0005_collab.sql 의 "push_trip (v1) — 멤버 여행 거절" 절만 다시 실행해요.
-- ═══════════════════════════════════════════════════════════════════════════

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
