'use client'

// ─────────────────────────────────────────────
// MediaSlot — 이미지 슬롯 컴포넌트 (2026-04-21 DB 기반으로 전면 개편)
//
// 변경 배경 :
//   - 매니페스트(lib/media-manifest.json) + Google Drive 임포트 파이프라인 폐기
//   - 모든 이미지는 어드민의 인라인 편집 ✏️ 로 업로드·교체
//   - 업로드된 이미지는 Supabase Storage 'public-content' 에 저장되고
//     같은 block_key 로 다시 업로드하면 새 타임스탬프로 URL 이 갱신됨
//
// 동작 원리 :
//   1) blockKey 와 value(SSR 에서 DB 조회한 ImageValue) 를 부모가 내려줌
//   2) value 있으면 → 실제 이미지 렌더 (+ admin 이면 hover 시 ✏️)
//   3) value 없으면 → 블루 그라디언트 플레이스홀더
//                     (+ admin 이면 hover 시 ✏️ → 첫 업로드)
//
// 비율 정책 (2026-07-30 — 짤림 근본 수정) :
//   - 이미지 없음  → aspect prop 으로 플레이스홀더 박스 비율 확보
//   - 이미지 있음  → 컨테이너 aspect-ratio 를 **이미지 원본 비율**로 교체 (adaptRatio, 기본 on)
//     · 원본 크기는 업로드 API 가 저장한 value.width/height → SSR 첫 페인트부터 정확 (CLS 0)
//     · 크기가 없는 레거시 블록은 img onLoad 의 naturalWidth/Height 로 보정
//     · 컨테이너와 이미지 비율이 같으므로 어떤 모니터 해상도에서도 크롭·레터박스 0
//   - 부모가 높이를 고정한 슬롯은 aspect="auto" → 부모 박스를 채우고 object-contain 으로 안전 축소
//
// 사용 예 :
//   <MediaSlot
//     blockKey="home.hero.slide1.image"
//     value={pickImageOrUndef(blocks, 'home.hero.slide1.image')}
//     aspect="16/9"
//     label="히어로 슬라이드 1 — 카페 창업"
//     hint="매장 실사 / 1920x1080+"
//     pagePath="/"
//     priority
//   />
//
// 레거시 prop (vendor/usage/subject/number) :
//   - 기존 호출처 유지용 — 플레이스홀더 파일명 힌트로만 사용
//   - 리팩터가 끝나면 순차적으로 제거 예정
// ─────────────────────────────────────────────

import { Icon } from '@iconify/react'
import { useState, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react'
import { cn } from '@/lib/utils/cn'
import type { ImageValue } from '@/lib/content-blocks'
import { EditOverlay } from '@/components/editable/EditOverlay'
import type { SaveTarget } from '@/components/editable/EditorProvider'

type MediaUsage = 'logo' | 'product' | 'scene' | 'case' | 'docs'

const DEFAULT_RESPONSIVE_SIZES = '(max-width: 768px) 100vw, 50vw'
const RESPONSIVE_WIDTHS = [480, 768, 1080, 1440]

// ── 이미지 원본 비율 적응 한계값 (2026-07-30) ─────────────
// 관리자가 극단적으로 긴 이미지를 올려도 섹션 레이아웃이 무너지지 않게 clamp.
// 한계에 걸린 이미지는 object-contain 이라 크롭 대신 여백으로 처리됨.
const MIN_ADAPTIVE_RATIO = 1 / 3 // 1:3 보다 세로로 긴 이미지는 여기서 멈춤
const MAX_ADAPTIVE_RATIO = 4 // 4:1 보다 가로로 긴 이미지는 여기서 멈춤

interface MediaSlotProps {
  // ── 편집 연결 (신규) ───────────────────────
  /** DB block_key (도트 표기법) — 인라인 편집 ✏️ 에 필수 */
  blockKey?: string
  /** SSR 에서 조회한 DB 값 (없으면 플레이스홀더) */
  value?: ImageValue
  /** revalidate 대상 경로 — blockKey 와 세트 */
  pagePath?: string
  /**
   * content_blocks 대신 다른 테이블 (packages/products) 에 저장할 때 지정.
   * EditorModal 이 이 타겟으로 PATCH 호출.
   */
  saveTarget?: SaveTarget
  /**
   * 이미지 업로드 시 storage 경로 prefix.
   * saveTarget 쓸 때는 blockKey 가 가짜 식별자이므로 이걸로 경로 분리.
   * 예: `packages/cafe-business/hero`
   */
  uploadPathPrefix?: string

  // ── 레거시 메타 (개발용 힌트) ──────────────
  /** 벤더 코드 — 플레이스홀더 filename 표기용 */
  vendor?: string
  /** 용도 — 기본 아이콘 결정에 사용 */
  usage?: MediaUsage
  /** 주제 — 플레이스홀더 filename 표기용 */
  subject?: string
  /** 번호 — 플레이스홀더 filename 표기용 */
  number?: string | number

  // ── 레이아웃 ────────────────────────────────
  /**
   * 비율 — CSS aspect-ratio 문자열. 이미지가 없을 때(플레이스홀더) 박스 크기를 잡는 기준.
   * `'auto'` 를 주면 비율을 걸지 않고 부모 박스를 그대로 채움 (부모가 높이를 고정한 슬롯용).
   */
  aspect?: string
  /** 대체 텍스트 / 플레이스홀더 상단 라벨 */
  label: string
  /** 플레이스홀더 하단 힌트 (권장 사이즈 등) */
  hint?: string
  /** LCP 후보 (히어로용) — native img 에 loading="eager" 적용 */
  priority?: boolean
  /** 반응형 sizes 힌트 */
  sizes?: string
  /** 부모에 채울지 (default: true) */
  fill?: boolean
  /** 이미지 object-fit — 원본 비율 적응(adaptRatio) 이 켜져 있으면 무시됨 */
  fit?: 'cover' | 'contain'
  /**
   * 이미지가 있을 때 슬롯의 고정 비율 대신 **이미지 원본 비율**로 컨테이너를 맞춤 (기본 true).
   *
   * 왜 기본값이 true 인가 :
   *   고정 비율 박스 + object-cover 조합은 관리자가 올린 이미지 비율이 슬롯과 다를 때
   *   무조건 짤린다. 부모가 높이를 제약하는 슬롯은 뷰포트 폭에 따라 실제 박스 비율이
   *   달라져 "모니터 해상도마다 짤리는 정도가 다른" 증상까지 생긴다.
   *   컨테이너 비율 자체를 이미지 비율에 맞추면 어떤 해상도에서도 크롭·레터박스가 0 이 된다.
   *
   * 비율을 반드시 고정해야 하는 슬롯(카드 그리드 높이 정렬 등)만 false 로 끈다.
   */
  adaptRatio?: boolean
  /** 아이콘 오버라이드 */
  icon?: string
  /** 추가 className (컨테이너) */
  className?: string
  /** 이미지 자체에 적용할 className */
  imgClassName?: string
  /** 플레이스홀더 테마 */
  theme?: 'light' | 'dark'
  /** 이미지가 없을 때 보여줄 기존 목업/컴포넌트. 관리자면 이 영역도 이미지로 교체 가능 */
  fallback?: ReactNode
  /** fallback wrapper className */
  fallbackClassName?: string
}

/**
 * 이미지 슬롯.
 * DB 에 값이 있으면 실제 이미지, 없으면 "채울 자리" 플레이스홀더.
 * admin 이면 어떤 경우든 hover 시 ✏️ 버튼으로 업로드·교체 가능.
 */
export default function MediaSlot({
  blockKey,
  value,
  pagePath,
  saveTarget,
  uploadPathPrefix,
  vendor,
  usage = 'scene',
  subject,
  number,
  aspect = '16/9',
  label,
  hint,
  priority = false,
  sizes,
  fill = true,
  fit = 'cover',
  adaptRatio = true,
  icon,
  className,
  imgClassName,
  theme = 'light',
  fallback,
  fallbackClassName,
}: MediaSlotProps) {
  const defaultIcon = icon ?? getDefaultIcon(usage)

  // 번호 2자리 정규화 (개발용 힌트)
  const normalizedNumber =
    typeof number === 'number' ? String(number).padStart(2, '0') : (number ?? '')
  const legacyFilename =
    vendor && subject && normalizedNumber
      ? `${vendor}-${usage}-${subject}-${normalizedNumber}`
      : null

  // 실제 렌더할 이미지 URL 결정
  // value.fallback_url 이 있으면 <picture> 로 WebP+PNG 병행
  const hasImage = !!(value && value.url)

  // ── 이미지 원본 비율 적응 ──────────────────────────
  // 1순위: 업로드 API 가 DB 에 저장해 둔 width/height (SSR 첫 페인트부터 정확 → CLS 0)
  const storedRatio = ratioFrom(value?.width, value?.height)
  // 2순위: 크기가 없는 레거시 블록 → 브라우저가 로드한 실제 크기로 측정
  const [measured, setMeasured] = useState<{ url: string; ratio: number } | null>(null)
  const measuredRatio = measured && measured.url === value?.url ? measured.ratio : null
  const imageRatio = storedRatio ?? measuredRatio
  const adaptedRatio =
    adaptRatio && hasImage && imageRatio !== null ? clampRatio(imageRatio) : null

  // 레거시 블록만 onLoad 측정 — 저장된 크기가 있으면 핸들러 자체를 달지 않음
  const handleImageLoad =
    adaptRatio && hasImage && storedRatio === null
      ? (event: SyntheticEvent<HTMLImageElement>) => {
          const el = event.currentTarget
          const ratio = ratioFrom(el.naturalWidth, el.naturalHeight)
          const url = value?.url
          if (ratio !== null && url) setMeasured({ url, ratio })
        }
      : undefined

  // 컨테이너 비율을 이미지에 맞췄으면 cover/contain 결과가 동일하다.
  // contain 을 쓰는 이유 : 부모가 높이를 제약해 비율이 깨지는 순간에도 크롭 대신 여백으로 처리.
  const imgClass = cn(
    'absolute inset-0 w-full h-full',
    adaptedRatio !== null
      ? 'object-contain'
      : fit === 'cover'
        ? 'object-cover'
        : 'object-contain',
    imgClassName,
  )
  const responsiveSrcSet = value?.url ? buildSupabaseTransformSrcSet(value.url) : null
  const responsiveSrc = value?.url ? buildSupabaseTransformUrl(value.url, 960) : null
  const effectiveSizes = sizes ?? (responsiveSrcSet ? DEFAULT_RESPONSIVE_SIZES : undefined)

  const imageNode = hasImage && value ? (
    value.fallback_url ? (
      <picture>
        <source
          srcSet={responsiveSrcSet ?? value.url}
          type="image/webp"
          sizes={effectiveSizes}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={value.fallback_url}
          alt={value.alt ?? label}
          width={value.width}
          height={value.height}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding="async"
          sizes={effectiveSizes}
          onLoad={handleImageLoad}
          className={imgClass}
        />
      </picture>
    ) : (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={responsiveSrc ?? value.url}
        alt={value.alt ?? label}
        width={value.width}
        height={value.height}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : undefined}
        decoding="async"
        srcSet={responsiveSrcSet ?? undefined}
        sizes={effectiveSizes}
        onLoad={handleImageLoad}
        className={imgClass}
      />
    )
  ) : null

  const fallbackNode = fallback ? (
    <div className={cn('absolute inset-0', fallbackClassName)}>{fallback}</div>
  ) : null

  const inner = hasImage
    ? imageNode
    : fallbackNode ?? (
        <Placeholder
          label={label}
          hint={hint}
          icon={defaultIcon}
          filename={legacyFilename ?? blockKey ?? 'unnamed'}
          theme={theme}
        />
      )

  // aspect="auto" : 비율을 걸지 않고 부모 박스를 채움 (부모가 높이를 고정한 슬롯)
  const useFixedAspect = aspect !== 'auto'

  const baseClassName = cn(
    'relative overflow-hidden',
    !useFixedAspect && 'h-full w-full',
    !fill && 'inline-block',
    className,
  )

  // 비율 우선순위 : 이미지 원본 비율 > 슬롯 선언 비율 > (auto 면 비율 없음)
  const baseStyle: CSSProperties = {}
  if (adaptedRatio !== null) baseStyle.aspectRatio = String(adaptedRatio)
  else if (useFixedAspect) baseStyle.aspectRatio = aspect

  // blockKey 없으면 편집 불가 — 그냥 내용만 렌더
  if (!blockKey) {
    return (
      <div className={baseClassName} style={baseStyle}>
        {inner}
      </div>
    )
  }

  // 편집 가능 — EditOverlay 로 감싸서 ✏️ 노출
  return (
    <EditOverlay
      as="div"
      className={baseClassName}
      style={baseStyle}
      session={{
        blockKey,
        blockType:    'image',
        currentValue: value ?? { url: '', alt: label },
        semanticTag:  'img',
        pagePath:     pagePath ?? null,
        saveTarget,
        uploadPathPrefix,
        sizeHint:     hint,
      }}
    >
      {inner}
    </EditOverlay>
  )
}

// ─────────────────────────────────────────────
// 비율 계산 헬퍼
// ─────────────────────────────────────────────

/** width/height 로 비율(가로/세로) 산출. 값이 없거나 0 이하면 null */
function ratioFrom(width?: number | null, height?: number | null): number | null {
  if (!width || !height) return null
  if (width <= 0 || height <= 0) return null
  return width / height
}

/** 극단 비율 이미지로 섹션 레이아웃이 무너지지 않게 한계 안으로 제한 */
function clampRatio(ratio: number): number {
  return Math.min(MAX_ADAPTIVE_RATIO, Math.max(MIN_ADAPTIVE_RATIO, ratio))
}

function buildSupabaseTransformSrcSet(url: string): string | null {
  const entries = RESPONSIVE_WIDTHS
    .map((width) => {
      const transformed = buildSupabaseTransformUrl(url, width)
      return transformed ? `${transformed} ${width}w` : null
    })
    .filter(Boolean)

  return entries.length > 0 ? entries.join(', ') : null
}

function buildSupabaseTransformUrl(url: string, width: number): string | null {
  try {
    const parsed = new URL(url)
    const marker = '/storage/v1/object/public/'
    if (!parsed.pathname.includes(marker)) return null

    parsed.pathname = parsed.pathname.replace(marker, '/storage/v1/render/image/public/')
    parsed.search = new URLSearchParams({
      width: String(width),
      // resize=contain 필수 (2026-07-30) —
      // Supabase render/image 에 width 만 주면 높이를 원본 그대로 남겨서 이미지가 가로로 찌그러진다.
      //   예) 원본 1254×1254 정사각 → width=480 이면 480×1254 로 반환
      // srcSet 후보(480/768/1080/1440)마다 왜곡 정도가 달라지므로
      // 브라우저가 화면 폭·DPR 에 따라 다른 후보를 고르면 "모니터 해상도마다 다르게 짤려 보이는" 증상이 된다.
      resize: 'contain',
      quality: '78',
      format: 'webp',
    }).toString()
    return parsed.toString()
  } catch {
    return null
  }
}

// ─────────────────────────────────────────────
// 플레이스홀더 내부 구현
// ─────────────────────────────────────────────

interface PlaceholderProps {
  label: string
  hint?: string
  icon: string
  filename: string
  theme: 'light' | 'dark'
}

function Placeholder({ label, hint, icon, filename, theme }: PlaceholderProps) {
  const isDark = theme === 'dark'

  return (
    <div
      className={cn(
        'absolute inset-0 flex flex-col items-center justify-center',
        'text-center px-4 py-6 overflow-hidden',
        isDark
          ? 'bg-gradient-to-br from-[#1B4FD1] via-[#2663EA] to-[#3182F6]'
          : 'bg-gradient-to-br from-primary-50 via-primary-100 to-white',
      )}
      aria-label={`이미지 예정: ${label}`}
    >
      {/* 배경 장식 */}
      <div
        className={cn(
          'absolute inset-0 pointer-events-none',
          isDark ? 'opacity-[0.12]' : 'opacity-[0.25]',
        )}
        style={{
          backgroundImage: isDark
            ? 'radial-gradient(circle at 20% 30%, white 1px, transparent 1px), radial-gradient(circle at 70% 80%, white 1px, transparent 1px)'
            : 'radial-gradient(circle at 20% 30%, #3182F6 1px, transparent 1px), radial-gradient(circle at 70% 80%, #3182F6 1px, transparent 1px)',
          backgroundSize: '40px 40px, 60px 60px',
        }}
      />

      {/* 아이콘 */}
      <div
        className={cn(
          'relative w-12 h-12 md:w-16 md:h-16 rounded-2xl flex items-center justify-center mb-3',
          isDark ? 'bg-white/15 backdrop-blur-sm' : 'bg-primary/10',
        )}
      >
        <Icon
          icon={icon}
          className={cn(
            'w-6 h-6 md:w-8 md:h-8',
            isDark ? 'text-white' : 'text-primary',
          )}
        />
      </div>

      {/* 라벨 */}
      <div
        className={cn(
          'relative font-semibold text-sm md:text-base leading-tight line-clamp-2',
          isDark ? 'text-white' : 'text-primary-700',
        )}
      >
        {label}
      </div>

      {/* 힌트 */}
      {hint && (
        <div
          className={cn(
            'relative text-xs md:text-sm mt-1.5 leading-tight line-clamp-2',
            isDark ? 'text-white/70' : 'text-gray-500',
          )}
        >
          {hint}
        </div>
      )}

      {/* 파일명 힌트 — 개발 환경에서만 노출 */}
      {process.env.NODE_ENV !== 'production' && (
        <div
          className={cn(
            'relative mt-3 px-2 py-0.5 rounded text-[10px] md:text-xs font-mono',
            isDark
              ? 'bg-white/10 text-white/60'
              : 'bg-white/60 text-primary-600/70',
          )}
        >
          {filename}
        </div>
      )}
    </div>
  )
}

// 용도별 기본 아이콘 (Solar icon set)
function getDefaultIcon(usage: MediaUsage): string {
  switch (usage) {
    case 'logo':
      return 'solar:star-bold-duotone'
    case 'product':
      return 'solar:box-bold-duotone'
    case 'scene':
      return 'solar:gallery-wide-bold-duotone'
    case 'case':
      return 'solar:shop-bold-duotone'
    case 'docs':
      return 'solar:document-bold-duotone'
    default:
      return 'solar:gallery-wide-bold-duotone'
  }
}
