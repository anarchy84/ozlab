-- =============================================================
-- Migration: 20260721112224_harden_content_blocks_write
-- 인라인 편집 보안 하드닝 — content_blocks 쓰기 권한 조임
-- =============================================================
-- 배경 :
--   content_blocks 쓰기 정책(content_blocks_auth_write)이
--   role 'authenticated' 전체에 USING true / CHECK true 로 열려 있었음.
--   → 로그인만 하면 상담사·tm실장 등 아무 계정이나 홈페이지 콘텐츠를
--     저장할 수 있었음 (팀 테스트에서 "다른 PC에서도 편집됨" 으로 보고).
--
-- 수정 :
--   쓰기(INSERT/UPDATE/DELETE)를 편집 role 로 제한.
--   super_admin / admin / marketing 만 저장 가능. 공개 읽기는 유지.
--   클라이언트 AdminGuardProvider 도 동일 role 로 편집 UI 노출을 게이트함.
-- =============================================================

DROP POLICY IF EXISTS content_blocks_auth_write ON public.content_blocks;

CREATE POLICY content_blocks_admin_write
  ON public.content_blocks
  FOR ALL
  TO authenticated
  USING (public.current_user_role() IN ('super_admin', 'admin', 'marketing'))
  WITH CHECK (public.current_user_role() IN ('super_admin', 'admin', 'marketing'));

-- END --
