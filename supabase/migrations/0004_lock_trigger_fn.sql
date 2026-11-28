-- ═══════════════════════════════════════════════════════════════════════════
-- TripDiary — 0004 가입 트리거 함수는 API로 부를 수 없게 막아요
--   handle_new_user()는 auth.users 가입 트리거 전용이에요(security definer).
--   Supabase 보안 점검(anon/authenticated_security_definer_function_executable)이 짚어서 실행 권한을 거둬요.
--   트리거는 함수 실행 권한과 상관없이 계속 돌아요.
--   copy_shared·get_shared_by_token·delete_my_account는 의도대로 열어 둔 함수예요(README §4).
-- ═══════════════════════════════════════════════════════════════════════════

revoke execute on function public.handle_new_user() from public, anon, authenticated;
