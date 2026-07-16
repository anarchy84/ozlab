'use client'

// ─────────────────────────────────────────────
// ViewTabs — 매체별 성과 표의 컬럼 뷰 전환
//
//   20컬럼을 한 표에 다 넣으면 가로 스크롤 + 판독 불가 상태가 된다.
//   기준이 다른 컬럼(광고 플랫폼 보고 vs 사이트 실측)을 뷰로 쪼개고,
//   기본값은 의사결정에 쓰는 '요약' 만 보여준다.
//
//   PeriodControl 과 동일하게 URL 쿼리 기반 — 서버 컴포넌트 유지.
//   preset 은 반드시 보존한다 (기간 필터가 탭 누를 때 초기화되면 안 됨).
// ─────────────────────────────────────────────

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'

const VIEWS = [
  { code: 'summary', label: '요약',            hint: '의사결정용 핵심 지표' },
  { code: 'ad',      label: '광고 플랫폼 기준', hint: '노출·클릭·광고비·광고 리드' },
  { code: 'site',    label: '사이트 실측 기준', hint: '방문·페이지뷰·CRM 리드' },
] as const

export function ViewTabs() {
  const sp = useSearchParams()
  const view = sp?.get('view') ?? 'summary'
  const preset = sp?.get('preset')

  return (
    <div className="flex items-center gap-1 rounded-md border border-ink-700 bg-ink-900/60 p-1">
      {VIEWS.map((v) => {
        const isActive = view === v.code
        const params = new URLSearchParams()
        if (preset) params.set('preset', preset)
        if (v.code !== 'summary') params.set('view', v.code)
        const qs = params.toString()

        return (
          <Link
            key={v.code}
            href={`/admin/dashboard/paid-media${qs ? `?${qs}` : ''}`}
            scroll={false}
            title={v.hint}
            className={`rounded px-3 py-1 text-xs transition-colors ${
              isActive
                ? 'bg-brand-blue font-bold text-white'
                : 'text-ink-400 hover:bg-ink-800 hover:text-ink-200'
            }`}
          >
            {v.label}
          </Link>
        )
      })}
    </div>
  )
}
