-- ═══════════════════════════════════════════════════════════════════════════
-- 또떠나 — 0003 사진 Storage 와 회원탈퇴
-- ═══════════════════════════════════════════════════════════════════════════

-- ───────────────────────────── Storage: photos ─────────────────────────────
-- 비공개 버킷. 객체 경로는 반드시 `<auth.uid()>/…` 로 시작해야 해요.
-- 읽기는 createSignedUrl(짧은 만료)로만 해요 (public URL 없음).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 20 * 1024 * 1024, array['image/jpeg', 'image/webp', 'image/png'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy photos_objects_select_own on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy photos_objects_insert_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy photos_objects_update_own on storage.objects
  for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy photos_objects_delete_own on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ───────────────────────────── 회원탈퇴 ─────────────────────────────
-- 데이터 주인은 사용자예요. 탈퇴하면 본인의 모든 행과 계정이 지워져요.
--
-- 순서 (클라이언트 src/data/supabase/auth.ts → deleteAccount):
--   1) Storage API 로 photos/<uid>/ 아래 파일을 모두 지워요.
--      (Supabase 는 storage.objects 를 SQL 로 직접 지우는 것을 막아요 — 실제 파일이 남기 때문)
--   2) remaining_photo_objects() 로 남은 파일이 없는지 확인해요.
--   3) delete_my_account() 를 불러 행과 계정을 지워요.
-- 다른 사람이 복사해 간 여행은 그 사람의 기기·계정에 독립 사본으로 남아요(원본과 연결 없음).

create or replace function public.remaining_photo_objects()
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  select count(*)::integer
    from storage.objects o
   where o.bucket_id = 'photos'
     and (storage.foldername(o.name))[1] = (select auth.uid())::text;
$$;
comment on function public.remaining_photo_objects() is '내 photos 폴더에 남은 파일 수 (탈퇴 전 확인용).';

revoke execute on function public.remaining_photo_objects() from public, anon;
grant execute on function public.remaining_photo_objects() to authenticated;

create or replace function public.delete_my_account()
returns void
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

  -- 명시적으로 지워요 (auth.users 연쇄 삭제에만 기대지 않아요)
  delete from public.saved_shared   where user_id = v_uid;
  delete from public.reports        where reporter_id = v_uid;
  delete from public.blocks         where blocker_id = v_uid or blocked_id = v_uid;
  delete from public.shared_copies  where user_id = v_uid;
  delete from public.shared_itineraries where owner_id = v_uid;
  delete from public.photos         where owner_id = v_uid;
  delete from public.trips          where owner_id = v_uid;
  delete from public.profiles       where id = v_uid;
  delete from auth.users            where id = v_uid;
end;
$$;
comment on function public.delete_my_account() is
  '호출한 사용자의 모든 행과 계정을 지워요. Storage 파일은 먼저 클라이언트가 Storage API 로 지워요.';

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
