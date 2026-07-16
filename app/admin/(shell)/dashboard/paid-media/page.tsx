// ─────────────────────────────────────────────
// /admin/dashboard/paid-media — 트래픽·광고 퍼포먼스
//
// 데이터 소스 4개 조인 :
//   - site_visits (실제 방문, first-party tracking)
//   - ad_metrics (광고비, 페이드 미디어 광고비 sync 입력)
//   - consultations (리드, utm 자동 캡쳐)
//   - revenue_records (개통/매출)
//
// 정규화 :
//   - channel_mapping 으로 utm_source/utm_medium → channel_code 표준화
//   - ad_metrics.channel 도 동일 channel_code 사용 (시트 입력 시 표준 코드)
//
// 화면 위계 (위에서 아래로 중요도 순, 아래로 갈수록 진단용) :
//   1. 핵심 성과 4  — 광고비 / CRM 리드 / 개통 / ROAS
//   2. 유입 퍼널     — 노출→클릭→방문→리드→개통 + 단계별 전환율
//   3. 트래픽 구성   — 오가닉/페이드/직접/추천·자체 비중
//   4. 매체별 성과   — 뷰 탭으로 컬럼 분리 (요약 / 광고 기준 / 사이트 기준)
//   5. 접기 영역     — 검색어·소재, 일별 추이, 캠페인, 지표 정의
// ─────────────────────────────────────────────

import { redirect } from 'next/navigation'
import Link from 'next/link'
import { requireAdminProfile } from '@/lib/admin/auth-helpers'
import {
  loadPaidMediaSummary,
  fmtInt,
  fmtMoney,
  fmtPercent,
  fmtCpl,
  type DimensionPieRow,
  type PeriodPreset,
} from '@/lib/admin/paid-media'
import { PeriodControl } from './PeriodControl'
import { ViewTabs } from './ViewTabs'

export const dynamic = 'force-dynamic'

type MediaView = 'summary' | 'ad' | 'site'

export default async function PaidMediaDashboardPage({
  searchParams,
}: {
  searchParams?: { preset?: string; view?: string }
}) {
  const profile = await requireAdminProfile()
  const allowed = ['super_admin', 'marketing', 'tm_lead', 'admin', 'marketer']
  if (!allowed.includes(profile.role)) {
    redirect('/admin?error=forbidden')
  }

  const preset = (searchParams?.preset ?? 'week') as PeriodPreset
  const view: MediaView =
    searchParams?.view === 'ad' || searchParams?.view === 'site' ? searchParams.view : 'summary'

  const summary = await loadPaidMediaSummary(preset)
  const t = summary.totals

  const mediaPerformanceRows = summary.byChannel
    .map((r) => ({
      key: `channel:${r.channel_code}`,
      channelLabel: r.channel_label,
      isPaid: r.is_paid,
      impressions: r.impressions,
      clicks: r.clicks,
      ctr: r.ctr,
      pageviews: r.pageviews,
      visits: r.visits,
      visitors: r.visitors,
      clickToVisitRate: r.click_to_visit_rate,
      spend: r.spend,
      adLeads: r.ad_leads,
      adCpl: r.ad_cpl,
      leads: r.leads,
      visitToLeadRate: r.visit_to_lead_rate,
      cpl: r.cpl,
      conversions: r.conversions,
      cpa: r.cpa,
      revenue: r.revenue,
      roas: r.roas,
      leadCvr: r.lead_cvr,
      trafficGroup: r.traffic_group,
    }))
    .sort((a, b) => {
      if (a.isPaid !== b.isPaid) return a.isPaid ? -1 : 1
      return b.spend - a.spend || b.visits - a.visits
    })

  // 개통률은 totals 에 없으므로 여기서 계산 (퍼널 마지막 구간 전환율)
  const leadCvr = t.leads > 0 ? (t.conversions / t.leads) * 100 : null

  return (
    <div className="space-y-6 pb-4">
      {/* ── 헤더 ───────────────────────────────── */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink-100">트래픽·광고 퍼포먼스</h1>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-ink-400">
            <span className="inline-flex items-center rounded-pill border border-brand-blue/30 bg-brand-blue/10 px-2.5 py-0.5 text-xs font-bold text-brand-blue">
              {summary.range.label}
            </span>
            <span className="font-mono text-xs text-ink-500">
              {summary.range.from} ~ {summary.range.to}
            </span>
          </p>
        </div>
        <div className="flex gap-3 text-sm">
          <Link href="/admin/dashboard/sales" className="text-ink-400 hover:text-ink-100">
            매출 통합 →
          </Link>
          <Link href="/admin/settings/ad-sync" className="text-ink-400 hover:text-ink-100">
            광고비 sync →
          </Link>
        </div>
      </header>

      <PeriodControl />

      {/* ── 1. 핵심 성과 ───────────────────────── */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <HeroKpi
          label="광고비"
          value={fmtMoney(t.spend)}
          sub={`페이드 미디어 · 광고 리드 ${fmtInt(t.ad_leads)}건`}
          tone="neutral"
        />
        <HeroKpi label="CRM 리드" value={fmtInt(t.leads)} sub={`CPL ${fmtCpl(t.cpl)}`} tone="blue" />
        <HeroKpi label="개통" value={fmtInt(t.conversions)} sub={`CPA ${fmtCpl(t.cpa)}`} tone="neutral" />
        <HeroKpi
          label="ROAS"
          value={fmtPercent(t.roas, 0)}
          sub={`매출 ${fmtMoney(t.revenue)}`}
          tone={roasTone(t.roas)}
        />
      </section>

      {/* ── 2. 유입 퍼널 ───────────────────────── */}
      <Panel
        title="유입 퍼널"
        subtitle="광고 노출부터 개통까지. 단계 사이 숫자가 그 구간의 전환율입니다."
        aside="페이드 미디어 기준"
      >
        <div className="flex flex-col gap-2 lg:flex-row lg:items-stretch">
          <FunnelStep label="노출" value={fmtInt(t.impressions)} />
          <FunnelGap rate={t.ctr} rateLabel="CTR" />
          <FunnelStep label="클릭" value={fmtInt(t.clicks)} />
          <FunnelGap rate={t.click_to_visit_rate} rateLabel="도착률" />
          <FunnelStep label="실제 방문" value={fmtInt(t.visits)} tone="blue" note={`고유 ${fmtInt(t.visitors)}명`} />
          <FunnelGap rate={t.visit_to_lead_rate} rateLabel="방문→신청" />
          <FunnelStep label="CRM 리드" value={fmtInt(t.leads)} tone="blue" />
          <FunnelGap rate={leadCvr} rateLabel="개통률" />
          <FunnelStep label="개통" value={fmtInt(t.conversions)} tone="good" />
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-ink-500">
          클릭과 실제 방문 사이의 <strong className="text-ink-400">도착률</strong>이 낮으면 랜딩 로딩·리다이렉트를
          의심하세요. 광고 플랫폼이 보고한 리드({fmtInt(t.ad_leads)}건, CPL {fmtCpl(t.ad_cpl)})와 CRM 리드(
          {fmtInt(t.leads)}건)의 차이가 어트리뷰션 누락 폭입니다.
        </p>
      </Panel>

      {/* ── 3. 트래픽 구성 ─────────────────────── */}
      <Panel
        title="방문자 유입 구성"
        subtitle="사이트 자체 방문 로그(site_visits) 기준. 광고관리자 수치가 아니라 실제 웹사이트 도착 기준입니다."
        aside={`전체 ${fmtInt(summary.trafficTotals.visits)} 방문 · ${fmtInt(summary.trafficTotals.visitors)} 방문자`}
      >
        <TrafficMix totals={summary.trafficTotals} />
      </Panel>

      {/* ── 4. 매체별 성과 ─────────────────────── */}
      <Panel
        title="매체별 성과"
        subtitle="오가닉 + 페이드 미디어 통합 · 광고비/방문 내림차순. 비유료 매체는 흐리게 표시됩니다."
        action={<ViewTabs />}
      >
        {mediaPerformanceRows.length === 0 ? (
          <p className="text-sm text-ink-500">
            데이터 없음.{' '}
            <Link href="/admin/settings/ad-sync" className="text-brand-blue underline">
              광고비 sync
            </Link>{' '}
            또는 광고 트래픽 유입 후 확인.
          </p>
        ) : (
          <div className="-mx-4 overflow-x-auto md:-mx-5">
            <MediaTable rows={mediaPerformanceRows} view={view} />
          </div>
        )}
      </Panel>

      {/* ── 5. 진단·상세 (접기) ────────────────── */}
      <Collapsible title="검색어·소재 비율" hint="어떤 키워드/소재가 방문과 리드를 만들었는지" defaultOpen>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <PieChartCard
            title="방문 검색어"
            subtitle="가장 많이 유입된 키워드"
            rows={summary.dimensions.visitKeywords}
            valueLabel="방문"
          />
          <PieChartCard
            title="리드 검색어"
            subtitle="가장 리드가 많이 생성된 키워드"
            rows={summary.dimensions.leadKeywords}
            valueLabel="리드"
          />
          <PieChartCard
            title="방문 소재"
            subtitle="가장 많이 유입된 소재"
            rows={summary.dimensions.visitCreatives}
            valueLabel="방문"
          />
          <PieChartCard
            title="리드 소재"
            subtitle="가장 리드가 많이 생성된 소재"
            rows={summary.dimensions.leadCreatives}
            valueLabel="리드"
          />
        </div>
      </Collapsible>

      {summary.dailySeries.length > 0 && (
        <Collapsible title="일별 추이" hint={`${summary.dailySeries.length}일 · 광고비 / 방문 / 리드 / 개통 / 매출`}>
          <div className="-mx-4 overflow-x-auto md:-mx-5">
            <DailySeriesTable rows={summary.dailySeries} />
          </div>
        </Collapsible>
      )}

      {summary.byCampaign.length > 0 && (
        <Collapsible
          title="캠페인별 성과"
          hint={`utm_campaign 매칭 · 상위 ${summary.byCampaign.length}개 · CRM 기준`}
        >
          <p className="mb-3 text-xs text-ink-500">
            광고 플랫폼 캠페인 raw 는 ad_metrics 에 저장되지 않습니다 — 시트의 캠페인 단위 분석은 시트에서 직접
            확인하세요.
          </p>
          <div className="-mx-4 overflow-x-auto md:-mx-5">
            <table className="w-full text-sm">
              <thead className="bg-ink-900 text-xs text-ink-400">
                <tr>
                  <th className="px-3 py-2 text-left">매체</th>
                  <th className="px-3 py-2 text-left">캠페인 (utm_campaign)</th>
                  <th className="bg-brand-blue/10 px-3 py-2 text-right">CRM 리드</th>
                  <th className="px-3 py-2 text-right">개통</th>
                  <th className="px-3 py-2 text-right">매출</th>
                  <th className="px-3 py-2 text-right">개통률</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-800">
                {summary.byCampaign.map((r) => {
                  const rate = r.leads > 0 ? (r.conversions / r.leads) * 100 : null
                  return (
                    <tr key={`${r.channel_code}|${r.utm_campaign}`} className="hover:bg-ink-800/30">
                      <td className="px-3 py-2 text-ink-300">{r.channel_label}</td>
                      <td className="px-3 py-2 font-mono text-xs text-ink-200">{r.utm_campaign}</td>
                      <td className="px-3 py-2 text-right font-mono text-ink-200">{fmtInt(r.leads)}</td>
                      <td className="px-3 py-2 text-right font-mono text-ink-200">{fmtInt(r.conversions)}</td>
                      <td className="px-3 py-2 text-right font-mono text-ink-200">{fmtMoney(r.revenue)}</td>
                      <td className="px-3 py-2 text-right font-mono text-ink-400">{fmtPercent(rate, 0)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Collapsible>
      )}

      {/* 미매핑 utm 진단 — 조치가 필요한 경고라 접지 않는다 */}
      {summary.unmappedLeadKeys.length > 0 && (
        <section className="rounded-lg border border-amber-700/40 bg-amber-900/20 p-4">
          <h3 className="mb-2 text-sm font-bold text-amber-200">
            ⚠️ 매핑 안 된 UTM 조합 ({summary.unmappedLeadKeys.length}개)
          </h3>
          <p className="mb-2 text-xs text-amber-300/80">
            아래 utm_source/utm_medium 조합이 channel_mapping 에 등록되지 않아 &quot;unmapped&quot; 로 집계됨. 정확한
            분석을 위해 SQL 또는 향후 어드민 매핑 페이지에서 추가하세요.
          </p>
          <code className="block whitespace-pre-wrap rounded bg-ink-900/50 p-2 font-mono text-xs text-amber-100">
            {summary.unmappedLeadKeys.join('\n')}
          </code>
        </section>
      )}

      <Collapsible title="지표 정의" hint="광고 리드 vs CRM 리드, 컬럼 색 규칙">
        <dl className="grid gap-3 text-xs leading-relaxed text-ink-400 md:grid-cols-2">
          <Definition term="광고 리드">
            광고 플랫폼이 보고한 결과수 (광고비 sync 시트의 전환수, ad_metrics.conversions).
          </Definition>
          <Definition term="CRM 리드">우리 사이트에 utm 매칭으로 실제 도착한 리드 (consultations).</Definition>
          <Definition term="실제 방문">
            오즈랩페이 first-party 방문 세션 (site_visits). 광고 클릭수와의 갭이 도착률입니다.
          </Definition>
          <Definition term="유입 유형">
            UTM 과 referrer 기반으로 paid / organic / direct / referral / site 구분.
          </Definition>
          <Definition term="핵심 성과 4개 집계 범위">
            페이드 미디어만 합산합니다. 오가닉·직접·자체 유입은 트래픽 구성과 매체별 성과에서 확인하세요.
          </Definition>
          <Definition term="컬럼 색">
            <span className="text-violet-300">보라</span> = 광고 플랫폼 보고 기준 ·{' '}
            <span className="text-brand-blue">블루</span> = 사이트 실측 + CRM 도착 기준.
          </Definition>
        </dl>
        <p className="mt-3 text-[11px] text-ink-500">
          ※ 광고비는 광고비 sync, 리드는 자동 어트리뷰션, 매출은 매출 등록 시 자동 반영. 광고비 sync 는{' '}
          <Link href="/admin/settings/ad-sync" className="text-brand-blue underline">
            여기
          </Link>
          에서.
        </p>
      </Collapsible>
    </div>
  )
}

// ─────────────────────────────────────────────
// 레이아웃 프리미티브
// ─────────────────────────────────────────────
function Panel({
  title,
  subtitle,
  aside,
  action,
  children,
}: {
  title: string
  subtitle?: string
  aside?: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="rounded-lg border border-ink-700 bg-surface-darkSoft p-4 md:p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-ink-100">{title}</h2>
          {subtitle && <p className="mt-1 text-xs leading-relaxed text-ink-500">{subtitle}</p>}
        </div>
        {action ?? (aside && <span className="shrink-0 text-xs text-ink-500">{aside}</span>)}
      </div>
      {children}
    </section>
  )
}

// details/summary 기반 — 클라이언트 JS 없이 서버 컴포넌트에서 접기 동작
function Collapsible({
  title,
  hint,
  defaultOpen = false,
  children,
}: {
  title: string
  hint?: string
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  return (
    <details
      open={defaultOpen}
      className="group rounded-lg border border-ink-700 bg-surface-darkSoft [&[open]>summary]:border-b [&[open]>summary]:border-ink-800"
    >
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-ink-800/30 md:px-5">
        <span className="text-[10px] text-ink-500 transition-transform group-open:rotate-90">▶</span>
        <span className="text-base font-bold text-ink-100">{title}</span>
        {hint && <span className="truncate text-xs text-ink-500">{hint}</span>}
      </summary>
      <div className="p-4 md:p-5">{children}</div>
    </details>
  )
}

function Definition({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-ink-800 bg-ink-900/40 p-3">
      <dt className="mb-1 text-xs font-bold text-ink-200">{term}</dt>
      <dd>{children}</dd>
    </div>
  )
}

// ─────────────────────────────────────────────
// 1. 핵심 성과 카드
// ─────────────────────────────────────────────
type Tone = 'neutral' | 'blue' | 'good' | 'warn' | 'bad'

const TONE_VALUE: Record<Tone, string> = {
  neutral: 'text-ink-100',
  blue: 'text-brand-blue',
  good: 'text-emerald-300',
  warn: 'text-amber-300',
  bad: 'text-red-400',
}

const TONE_ACCENT: Record<Tone, string> = {
  neutral: 'bg-ink-600',
  blue: 'bg-brand-blue',
  good: 'bg-emerald-400',
  warn: 'bg-amber-400',
  bad: 'bg-red-500',
}

function HeroKpi({
  label,
  value,
  sub,
  tone = 'neutral',
}: {
  label: string
  value: string
  sub?: string
  tone?: Tone
}) {
  return (
    <div className="relative overflow-hidden rounded-lg border border-ink-700 bg-surface-darkSoft p-4">
      <span className={`absolute inset-y-0 left-0 w-0.5 ${TONE_ACCENT[tone]}`} />
      <div className="text-[11px] font-bold uppercase tracking-wider text-ink-500">{label}</div>
      <div className={`mt-2 font-mono text-2xl font-bold lg:text-3xl ${TONE_VALUE[tone]}`}>{value}</div>
      {sub && <div className="mt-1.5 font-mono text-[11px] text-ink-400">{sub}</div>}
    </div>
  )
}

function roasTone(roas: number | null): Tone {
  if (roas === null) return 'neutral'
  if (roas >= 200) return 'good'
  if (roas >= 100) return 'warn'
  return 'bad'
}

// ─────────────────────────────────────────────
// 2. 유입 퍼널
// ─────────────────────────────────────────────
function FunnelStep({
  label,
  value,
  note,
  tone = 'neutral',
}: {
  label: string
  value: string
  note?: string
  tone?: Tone
}) {
  return (
    <div className="flex-1 rounded-md border border-ink-700 bg-ink-900/40 px-3 py-2.5">
      <div className="text-[10px] uppercase tracking-wider text-ink-500">{label}</div>
      <div className={`mt-1 font-mono text-lg font-bold ${TONE_VALUE[tone]}`}>{value}</div>
      {note && <div className="mt-0.5 font-mono text-[10px] text-ink-500">{note}</div>}
    </div>
  )
}

// 단계 사이 전환율 — 가로(lg)에서는 오른쪽 화살표, 모바일 세로 스택에서는 아래 화살표
function FunnelGap({ rate, rateLabel }: { rate: number | null; rateLabel: string }) {
  return (
    <div className="flex shrink-0 items-center justify-center gap-1.5 lg:w-20 lg:flex-col lg:gap-0.5">
      <span className="text-ink-700">
        <span className="lg:hidden">↓</span>
        <span className="hidden lg:inline">→</span>
      </span>
      <div className="text-center">
        <div className="font-mono text-xs font-bold text-emerald-300">{fmtPercent(rate)}</div>
        <div className="text-[9px] uppercase tracking-wider text-ink-500">{rateLabel}</div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────
// 3. 트래픽 구성 — 스택 바 + 범례
// ─────────────────────────────────────────────
type TrafficBucket = {
  pageviews: number
  visits: number
  visitors: number
  leads: number
  conversions: number
  revenue: number
}

function TrafficMix({
  totals,
}: {
  totals: {
    visits: number
    paid: TrafficBucket
    organic: TrafficBucket
    direct: TrafficBucket
    referral: TrafficBucket
    site: TrafficBucket
    other: TrafficBucket
  }
}) {
  const segments = [
    { label: '페이드', bucket: totals.paid, color: 'bg-brand-blue' },
    { label: '오가닉', bucket: totals.organic, color: 'bg-emerald-500' },
    { label: '직접', bucket: totals.direct, color: 'bg-ink-500' },
    { label: '추천', bucket: totals.referral, color: 'bg-violet-500' },
    { label: '자체', bucket: totals.site, color: 'bg-cyan-500' },
    { label: '기타', bucket: totals.other, color: 'bg-amber-500' },
  ]
    .map((s) => ({
      label: s.label,
      color: s.color,
      visits: s.bucket.visits,
      leads: s.bucket.leads,
      pct: totals.visits > 0 ? (s.bucket.visits / totals.visits) * 100 : 0,
    }))
    .filter((s) => s.visits > 0)
    .sort((a, b) => b.visits - a.visits)

  if (segments.length === 0) {
    return (
      <div className="flex h-24 items-center justify-center rounded-md border border-dashed border-ink-700 text-xs text-ink-500">
        기간 내 방문 로그가 없습니다.
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex h-3 w-full overflow-hidden rounded-pill bg-ink-900">
        {segments.map((s) => (
          <div
            key={s.label}
            className={s.color}
            style={{ width: `${s.pct}%` }}
            title={`${s.label} ${fmtPercent(s.pct, 0)}`}
          />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-x-6 gap-y-2 md:grid-cols-2 xl:grid-cols-3">
        {segments.map((s) => (
          <div key={s.label} className="flex items-baseline gap-2 text-xs">
            <span className={`h-2.5 w-2.5 shrink-0 translate-y-0.5 rounded-full ${s.color}`} />
            <span className="flex-1 truncate text-ink-300">{s.label}</span>
            <span className="font-mono text-ink-100">{fmtInt(s.visits)}</span>
            <span className="w-10 text-right font-mono text-ink-500">{fmtPercent(s.pct, 0)}</span>
            <span className="w-16 text-right font-mono text-ink-500" title="이 유형에서 발생한 리드">
              리드 {fmtInt(s.leads)}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────
// 4. 매체별 성과 표 — 뷰별 컬럼 분리
// ─────────────────────────────────────────────
type TrafficGroup = 'paid' | 'organic' | 'direct' | 'referral' | 'site' | 'other'

type MediaRow = {
  key: string
  channelLabel: string
  isPaid: boolean
  impressions: number
  clicks: number
  ctr: number | null
  pageviews: number
  visits: number
  visitors: number
  clickToVisitRate: number | null
  spend: number
  adLeads: number
  adCpl: number | null
  leads: number
  visitToLeadRate: number | null
  cpl: number | null
  conversions: number
  cpa: number | null
  revenue: number
  roas: number | null
  leadCvr: number | null
  trafficGroup: TrafficGroup
}

function MediaTable({ rows, view }: { rows: MediaRow[]; view: MediaView }) {
  return (
    <table className="w-full text-sm">
      <thead className="bg-ink-900 text-xs text-ink-400">
        <tr>
          <th className="px-3 py-2 text-left">매체</th>
          <th className="px-3 py-2 text-left">유입 유형</th>
          {view === 'summary' && (
            <>
              <th className="px-3 py-2 text-right">광고비</th>
              <th className="bg-brand-blue/5 px-3 py-2 text-right">실제 방문</th>
              <th className="bg-brand-blue/10 px-3 py-2 text-right">CRM 리드</th>
              <th className="bg-brand-blue/10 px-3 py-2 text-right text-amber-300">CRM CPL</th>
              <th className="px-3 py-2 text-right">개통</th>
              <th className="px-3 py-2 text-right text-amber-300">CPA</th>
              <th className="px-3 py-2 text-right">매출</th>
              <th className="px-3 py-2 text-right">ROAS</th>
            </>
          )}
          {view === 'ad' && (
            <>
              <th className="px-3 py-2 text-right">노출</th>
              <th className="px-3 py-2 text-right">클릭</th>
              <th className="px-3 py-2 text-right">CTR</th>
              <th className="px-3 py-2 text-right">광고비</th>
              <th className="bg-violet-500/10 px-3 py-2 text-right" title="광고 플랫폼이 보고한 결과수 (시트 전환수)">
                광고 리드
              </th>
              <th className="bg-violet-500/10 px-3 py-2 text-right text-amber-300">광고 CPL</th>
              <th className="bg-brand-blue/5 px-3 py-2 text-right" title="광고 클릭 대비 실제 사이트 도착 비율">
                도착률
              </th>
            </>
          )}
          {view === 'site' && (
            <>
              <th className="bg-brand-blue/5 px-3 py-2 text-right">실제 방문</th>
              <th className="bg-brand-blue/5 px-3 py-2 text-right">고유 방문자</th>
              <th className="bg-brand-blue/5 px-3 py-2 text-right">페이지뷰</th>
              <th className="bg-brand-blue/10 px-3 py-2 text-right" title="우리 사이트에 utm 매칭으로 도착한 리드">
                CRM 리드
              </th>
              <th className="bg-brand-blue/10 px-3 py-2 text-right">방문→신청</th>
              <th className="px-3 py-2 text-right">개통</th>
              <th className="px-3 py-2 text-right text-ink-500">개통률</th>
            </>
          )}
        </tr>
      </thead>
      <tbody className="divide-y divide-ink-800">
        {rows.map((r) => (
          <tr key={r.key} className={`hover:bg-ink-800/30 ${!r.isPaid ? 'opacity-60' : ''}`}>
            <td className="px-3 py-2 text-ink-200">
              {r.channelLabel}
              {!r.isPaid && <span className="ml-1 text-[10px] text-ink-500">(비유료)</span>}
            </td>
            <td className="px-3 py-2">
              <TrafficBadge group={r.trafficGroup} />
            </td>

            {view === 'summary' && (
              <>
                <td className="px-3 py-2 text-right font-mono text-brand-blue">{fmtMoney(r.spend)}</td>
                <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-ink-100">
                  {fmtOptionalInt(r.visits)}
                </td>
                <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-ink-100">
                  {fmtOptionalInt(r.leads)}
                </td>
                <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-amber-300">{fmtCpl(r.cpl)}</td>
                <td className="px-3 py-2 text-right font-mono text-ink-200">{fmtOptionalInt(r.conversions)}</td>
                <td className="px-3 py-2 text-right font-mono text-amber-300">{fmtCpl(r.cpa)}</td>
                <td className="px-3 py-2 text-right font-mono text-ink-200">{fmtOptionalMoney(r.revenue)}</td>
                <td className={`px-3 py-2 text-right font-mono font-bold ${roasTextClass(r.roas)}`}>
                  {fmtPercent(r.roas, 0)}
                </td>
              </>
            )}

            {view === 'ad' && (
              <>
                <td className="px-3 py-2 text-right font-mono text-ink-400">{fmtOptionalInt(r.impressions)}</td>
                <td className="px-3 py-2 text-right font-mono text-ink-400">{fmtOptionalInt(r.clicks)}</td>
                <td className="px-3 py-2 text-right font-mono text-ink-400">{fmtPercent(r.ctr)}</td>
                <td className="px-3 py-2 text-right font-mono text-brand-blue">{fmtMoney(r.spend)}</td>
                <td className="bg-violet-500/5 px-3 py-2 text-right font-mono text-violet-200">
                  {fmtOptionalInt(r.adLeads)}
                </td>
                <td className="bg-violet-500/5 px-3 py-2 text-right font-mono text-amber-300">{fmtCpl(r.adCpl)}</td>
                <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-brand-blue">
                  {fmtPercent(r.clickToVisitRate)}
                </td>
              </>
            )}

            {view === 'site' && (
              <>
                <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-ink-100">
                  {fmtOptionalInt(r.visits)}
                </td>
                <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-ink-200">
                  {fmtOptionalInt(r.visitors)}
                </td>
                <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-ink-300">
                  {fmtOptionalInt(r.pageviews)}
                </td>
                <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-ink-100">
                  {fmtOptionalInt(r.leads)}
                </td>
                <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-brand-neon">
                  {fmtPercent(r.visitToLeadRate)}
                </td>
                <td className="px-3 py-2 text-right font-mono text-ink-200">{fmtOptionalInt(r.conversions)}</td>
                <td className="px-3 py-2 text-right font-mono text-ink-500">{fmtPercent(r.leadCvr, 0)}</td>
              </>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

// ─────────────────────────────────────────────
// 작은 컴포넌트들
// ─────────────────────────────────────────────
function TrafficBadge({ group }: { group: TrafficGroup }) {
  const styles = {
    paid: 'bg-brand-blue/15 text-brand-blue border-brand-blue/30',
    organic: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    direct: 'bg-ink-700 text-ink-200 border-ink-600',
    referral: 'bg-violet-500/10 text-violet-200 border-violet-500/30',
    site: 'bg-cyan-500/10 text-cyan-200 border-cyan-500/30',
    other: 'bg-amber-500/10 text-amber-200 border-amber-500/30',
  } satisfies Record<TrafficGroup, string>
  const labels = {
    paid: '페이드',
    organic: '오가닉',
    direct: '직접',
    referral: '추천',
    site: '자체',
    other: '기타',
  } satisfies Record<TrafficGroup, string>

  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${styles[group]}`}>
      {labels[group]}
    </span>
  )
}

const PIE_COLORS = [
  '#4b76ff',
  '#7c5cff',
  '#19c37d',
  '#f59e0b',
  '#ef5da8',
  '#22d3ee',
  '#f97316',
  '#94a3b8',
]

function PieChartCard({
  title,
  subtitle,
  rows,
  valueLabel,
}: {
  title: string
  subtitle: string
  rows: DimensionPieRow[]
  valueLabel: string
}) {
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  const gradient = buildPieGradient(rows)

  return (
    <div className="rounded-lg border border-ink-700 bg-ink-900/35 p-4">
      <div className="mb-3">
        <h3 className="text-sm font-bold text-ink-100">{title}</h3>
        <p className="mt-0.5 text-[11px] text-ink-500">{subtitle}</p>
      </div>

      {rows.length === 0 ? (
        <div className="flex h-56 items-center justify-center rounded-lg border border-dashed border-ink-700 text-center text-xs text-ink-500">
          집계 가능한 UTM 데이터가 없습니다.
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4">
          <div className="relative h-36 w-36 rounded-full shadow-inner" style={{ background: gradient }}>
            <div className="absolute rounded-full border border-ink-700 bg-surface-darkSoft" style={{ inset: '24%' }} />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="font-mono text-lg font-bold text-ink-100">{fmtInt(total)}</span>
              <span className="text-[10px] text-ink-500">{valueLabel}</span>
            </div>
          </div>

          <div className="w-full space-y-2">
            {rows.map((row, index) => (
              <div key={`${title}-${row.label}`} className="flex items-center gap-2 text-xs">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: PIE_COLORS[index % PIE_COLORS.length] }}
                />
                <span className="min-w-0 flex-1 truncate text-ink-300" title={row.label}>
                  {row.label}
                </span>
                <span className="font-mono text-ink-100">{fmtInt(row.value)}</span>
                <span className="w-12 text-right font-mono text-ink-500">{fmtPercent(row.pct, 0)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function buildPieGradient(rows: DimensionPieRow[]): string {
  if (rows.length === 0) return 'conic-gradient(#1f2937 0% 100%)'

  let cursor = 0
  const stops = rows.map((row, index) => {
    const start = cursor
    const end = Math.min(100, cursor + row.pct)
    cursor = end
    return `${PIE_COLORS[index % PIE_COLORS.length]} ${start}% ${end}%`
  })

  if (cursor < 100) {
    stops.push(`#1f2937 ${cursor}% 100%`)
  }

  return `conic-gradient(${stops.join(', ')})`
}

function roasTextClass(roas: number | null): string {
  if (roas === null) return 'text-ink-500'
  if (roas >= 200) return 'text-emerald-300'
  if (roas >= 100) return 'text-amber-300'
  return 'text-red-400'
}

function fmtOptionalInt(n: number | null): string {
  if (n === null) return '-'
  return fmtInt(n)
}

function fmtOptionalMoney(n: number | null): string {
  if (n === null) return '-'
  return fmtMoney(n)
}

// ─────────────────────────────────────────────
// 일별 추이 표 + 인라인 막대
// ─────────────────────────────────────────────
function DailySeriesTable({
  rows,
}: {
  rows: {
    date: string
    spend: number
    pageviews: number
    visits: number
    visitors: number
    ad_leads: number
    leads: number
    conversions: number
    revenue: number
  }[]
}) {
  const maxSpend = Math.max(1, ...rows.map((r) => r.spend))
  const maxAdLeads = Math.max(1, ...rows.map((r) => r.ad_leads))
  const maxLeads = Math.max(1, ...rows.map((r) => r.leads))

  return (
    <table className="w-full text-sm">
      <thead className="bg-ink-900 text-xs text-ink-400">
        <tr>
          <th className="px-3 py-2 text-left">일자</th>
          <th className="px-3 py-2 text-right">페이드 광고비</th>
          <th className="w-28 px-3 py-2 text-left">페이드 광고비 추이</th>
          <th className="bg-brand-blue/5 px-3 py-2 text-right">실제 방문</th>
          <th className="bg-brand-blue/5 px-3 py-2 text-right">고유 방문자</th>
          <th className="bg-brand-blue/5 px-3 py-2 text-right">페이지뷰</th>
          <th className="bg-violet-500/10 px-3 py-2 text-right">광고 리드</th>
          <th className="w-28 bg-violet-500/10 px-3 py-2 text-left">광고 리드 추이</th>
          <th className="bg-brand-blue/10 px-3 py-2 text-right">CRM 리드</th>
          <th className="w-28 bg-brand-blue/10 px-3 py-2 text-left">CRM 리드 추이</th>
          <th className="px-3 py-2 text-right">개통</th>
          <th className="px-3 py-2 text-right">매출</th>
          <th className="px-3 py-2 text-right">광고 CPL</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-ink-800">
        {rows.map((r) => {
          const adCpl = r.ad_leads > 0 ? r.spend / r.ad_leads : null
          const spendBar = (r.spend / maxSpend) * 100
          const adLeadBar = (r.ad_leads / maxAdLeads) * 100
          const leadBar = (r.leads / maxLeads) * 100
          return (
            <tr key={r.date} className="hover:bg-ink-800/30">
              <td className="px-3 py-2 font-mono text-xs text-ink-300">{r.date}</td>
              <td className="px-3 py-2 text-right font-mono text-brand-blue">{fmtMoney(r.spend)}</td>
              <td className="px-3 py-2">
                <Bar pct={spendBar} color="bg-brand-blue/60" />
              </td>
              <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-ink-100">{fmtInt(r.visits)}</td>
              <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-ink-200">{fmtInt(r.visitors)}</td>
              <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-ink-300">{fmtInt(r.pageviews)}</td>
              <td className="bg-violet-500/5 px-3 py-2 text-right font-mono text-violet-200">{fmtInt(r.ad_leads)}</td>
              <td className="bg-violet-500/5 px-3 py-2">
                <Bar pct={adLeadBar} color="bg-violet-400/60" />
              </td>
              <td className="bg-brand-blue/5 px-3 py-2 text-right font-mono text-ink-100">{fmtInt(r.leads)}</td>
              <td className="bg-brand-blue/5 px-3 py-2">
                <Bar pct={leadBar} color="bg-emerald-500/60" />
              </td>
              <td className="px-3 py-2 text-right font-mono text-ink-200">{fmtInt(r.conversions)}</td>
              <td className="px-3 py-2 text-right font-mono text-ink-200">{fmtMoney(r.revenue)}</td>
              <td className="px-3 py-2 text-right font-mono text-amber-300">{fmtCpl(adCpl)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Bar({ pct, color }: { pct: number; color: string }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-ink-900">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} />
    </div>
  )
}
