-- =============================================================================
-- 청풍명월 차경루 (The Forestay) 관리자(Admin) 스키마 및 RLS 보안 정책
-- Supabase 대시보드 > SQL Editor > New query 에 붙여넣고 Run 하세요.
--
-- [최초 관리자 등록 방법]
-- 1) 아래 SQL을 먼저 실행합니다.
-- 2) Supabase 대시보드 > Authentication > Users > Add user 로 관리자 계정을 만듭니다.
--    (Auto Confirm User 체크 권장)
-- 3) 맨 아래 INSERT 문의 'admin@example.com'을 실제 관리자 이메일로 바꿔 한 번 실행합니다.
-- =============================================================================

-- 1. wishes 테이블 운영 컬럼 보강 (기존 데이터 유지, 여러 번 실행해도 안전)
alter table public.wishes
  add column if not exists owner_hash text;

alter table public.wishes
  add column if not exists is_hidden boolean not null default false;

create index if not exists idx_wishes_is_hidden_created_at
  on public.wishes (is_hidden, created_at desc);

-- 2. 관리자 계정 화이트리스트 테이블
create table if not exists public.admin_users (
  email text primary key check (email = lower(trim(email)) and char_length(email) > 3),
  role text not null default 'admin',
  note text not null default '',
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

revoke all on table public.admin_users from public, anon;
revoke insert, update, delete, truncate, references, trigger on table public.admin_users from authenticated;
grant select on table public.admin_users to authenticated;

-- 로그인한 관리자 본인 행만 조회 가능 (일반 방문자·타 계정은 목록 열람 불가)
drop policy if exists "admin_users_select_self" on public.admin_users;
create policy "admin_users_select_self"
  on public.admin_users
  for select
  to authenticated
  using (lower(email) = lower(coalesce((select auth.jwt()) ->> 'email', '')));

-- 3. 현재 세션이 등록된 관리자인지 검증하는 함수 (SECURITY INVOKER + 고정 search_path)
create or replace function public.is_sansa_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select
    (select auth.uid()) is not null
    and exists (
      select 1
      from public.admin_users a
      where lower(a.email) = lower(coalesce((select auth.jwt()) ->> 'email', ''))
    );
$$;

revoke all on function public.is_sansa_admin() from public, anon;
grant execute on function public.is_sansa_admin() to authenticated;

-- 4. wishes 테이블 권한 및 RLS 정책 (anon=공개글 조회/등록, authenticated 관리자=전체 관리)
alter table public.wishes enable row level security;

grant select, insert on table public.wishes to anon;
grant select, insert, update, delete on table public.wishes to authenticated;

drop policy if exists "wishes_select_public" on public.wishes;
drop policy if exists "wishes_select_anon" on public.wishes;
create policy "wishes_select_anon"
  on public.wishes
  for select
  to anon
  using (is_hidden = false);

drop policy if exists "wishes_select_authenticated" on public.wishes;
create policy "wishes_select_authenticated"
  on public.wishes
  for select
  to authenticated
  using (is_hidden = false or (select public.is_sansa_admin()));

drop policy if exists "wishes_insert_public" on public.wishes;
drop policy if exists "wishes_insert_anon" on public.wishes;
create policy "wishes_insert_anon"
  on public.wishes
  for insert
  to anon
  with check (
    space in ('cheongpungsa', 'sowonjeong')
    and hapjang = 1
    and is_hidden = false
    and char_length(trim(text)) > 0
  );

drop policy if exists "wishes_insert_authenticated" on public.wishes;
create policy "wishes_insert_authenticated"
  on public.wishes
  for insert
  to authenticated
  with check (
    (
      space in ('cheongpungsa', 'sowonjeong')
      and hapjang = 1
      and is_hidden = false
      and char_length(trim(text)) > 0
    )
    or (select public.is_sansa_admin())
  );

drop policy if exists "wishes_update_admin" on public.wishes;
create policy "wishes_update_admin"
  on public.wishes
  for update
  to authenticated
  using ((select public.is_sansa_admin()))
  with check ((select public.is_sansa_admin()));

drop policy if exists "wishes_delete_admin" on public.wishes;
create policy "wishes_delete_admin"
  on public.wishes
  for delete
  to authenticated
  using ((select public.is_sansa_admin()));

-- =============================================================================
-- 5. [필수] 관리자 이메일 등록 (아래 이메일을 본인 계정으로 수정 후 실행하세요)
-- =============================================================================
-- insert into public.admin_users (email, note)
-- values ('admin@example.com', '대표 관리자')
-- on conflict (email) do nothing;
