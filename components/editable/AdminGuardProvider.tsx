// ─────────────────────────────────────────────
// 인라인 편집 — 관리자 권한 체크 전역 컨텍스트
//
// 왜 필요한가 :
//   - 기존 useAdminGuard 훅은 EditOverlay 하나당 한 번씩 호출됐음
//   - 각 훅 인스턴스가 supabase.auth.getUser() + onAuthStateChange() 를
//     독립적으로 구독 → Supabase GoTrueClient 내부의 NavigatorLock 경쟁
//   - EditOverlay 가 많이 뜨는 페이지(ProductDeepDive 등) 에서
//     "Lock was released because another request stole it" 에러 터짐
//
// 해결 :
//   - 앱 전체에서 딱 1번만 auth 체크하는 Provider 를 루트에 두고
//   - 모든 훅은 이 Context 값을 "읽기만" 하도록 변경
//   - 네트워크 호출과 Lock 경쟁이 N번 → 1번으로 축소
//
// 주의 :
//   - 비로그인 방문자에게도 렌더는 되지만 Supabase 호출은 1회뿐이라 오버헤드 거의 0
//   - 실제 쓰기 권한은 서버 RLS + PATCH API 에서 보장됨 (이 가드는 UI 힌트용)
// ─────────────────────────────────────────────

'use client'

import React, { createContext, useContext, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { User } from '@supabase/supabase-js'

export interface AdminGuardState {
  /** 로딩 중 — 초기 렌더 때 깜빡임 방지용 */
  loading: boolean
  /** 로그인 사용자 (없으면 null) */
  user: User | null
  /** 인라인 편집 권한이 있는지 — 편집 role(super_admin/admin/marketing) 인 경우만 true */
  isAdmin: boolean
}

// 기본값 — Provider 없이 쓰여도 터지지 않게 안전값
const DEFAULT_STATE: AdminGuardState = {
  loading: true,
  user: null,
  isAdmin: false,
}

const AdminGuardContext = createContext<AdminGuardState>(DEFAULT_STATE)

// -------------------------------------------------------------
// Provider — 앱 루트에 딱 1번만 주입
//   · getUser() 최초 1회
//   · onAuthStateChange() 구독 1개만 유지
// -------------------------------------------------------------
// 인라인 편집이 가능한 role — content_blocks RLS(content_blocks_admin_write)와 일치시킬 것
const EDITOR_ROLES = ['super_admin', 'admin', 'marketing']

export function AdminGuardProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AdminGuardState>(DEFAULT_STATE)

  useEffect(() => {
    const supabase = createClient()
    let mounted = true

    // 로그인만으론 부족 — 실제 편집 role(super_admin/admin/marketing) 인지까지 확인.
    // role 조회는 authenticated 에 grant 된 get_my_admin_profile() 로 함
    // (서버 어드민 게이트 lib/admin/auth-helpers.ts 와 동일 패턴). 실패 시 편집 불가(안전 기본값).
    async function resolveIsEditor(user: User | null): Promise<boolean> {
      if (!user) return false
      try {
        const { data, error } = await supabase.rpc('get_my_admin_profile')
        if (error) return false
        // Table 반환이라 array — 첫 행의 role 만 확인
        const row = Array.isArray(data) ? data[0] : data
        const role = row?.role
        return typeof role === 'string' && EDITOR_ROLES.includes(role)
      } catch {
        return false
      }
    }

    // user 를 받아 role 조회 후 상태 반영. supabase 호출을 포함하므로
    // ⚠️ onAuthStateChange 콜백 '안'에서 직접 await 하면 안 된다(아래 주석 참조).
    async function apply(user: User | null) {
      const isAdmin = await resolveIsEditor(user)
      if (!mounted) return
      setState({ loading: false, user, isAdmin })
    }

    // 초기 사용자 조회 — 전체 앱에서 단 1회
    supabase.auth.getUser().then(({ data: { user } }) => {
      void apply(user)
    })

    // 로그인/로그아웃 이벤트 구독 — 세션 만료 시 자동 반영
    //
    // ⚠️ 데드락 주의 : onAuthStateChange 콜백은 GoTrueClient 의 auth 락을 쥔 채
    //    실행된다. 이 콜백을 async 로 만들고 안에서 supabase.rpc()(내부적으로 세션
    //    락 필요)를 await 하면 락이 서로를 기다리며 영영 안 풀려 isAdmin 이 true 로
    //    갱신되지 않는다(=편집 UI 가 안 뜸). 실제로 초기 INITIAL_SESSION 이벤트에서
    //    이 데드락이 발생했었다.
    //    → 콜백은 '동기'로 즉시 반환하고, 실제 RPC 호출은 setTimeout 으로 다음 tick
    //      (락 밖)으로 미뤄서 수행한다.
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const user = session?.user ?? null
      setTimeout(() => { void apply(user) }, 0)
    })

    return () => {
      mounted = false
      sub.subscription.unsubscribe()
    }
  }, [])

  return (
    <AdminGuardContext.Provider value={state}>
      {children}
    </AdminGuardContext.Provider>
  )
}

// -------------------------------------------------------------
// Hook — Context 값을 읽기만 함
//   · 기존 useAdminGuard 훅 시그니처 유지용 (별도 파일에서 re-export)
// -------------------------------------------------------------
export function useAdminGuardContext(): AdminGuardState {
  return useContext(AdminGuardContext)
}
