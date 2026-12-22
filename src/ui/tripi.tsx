/**
 * 새 UI(Tripi) 공통 부품 — 사진 표지 카드, 숫자 요약 칸, 시간표, 상태 알약, 떠 있는 버튼.
 * 시안: 새 화면 시안 12개(Tripi 시안). New-Test 브랜치에서 화면에 하나씩 붙여요.
 * 색·반경은 tokens.css 변수만 써요. 기존 부품(primitives)은 그대로 두고, 새 화면에서만 이 부품을 써요.
 */
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, type To } from 'react-router';
import { Cover } from './Cover';
import { cx, Icon } from './primitives';
import styles from './tripi.module.css';

// ───────────── 상태 알약 ─────────────

export type StatusTone = 'lime' | 'pink' | 'chip' | 'photo' | 'warn' | 'ink';

const TONE_CLASS: Record<StatusTone, string | undefined> = {
  lime: styles.pillLime,
  pink: styles.pillPink,
  chip: styles.pillChip,
  photo: styles.pillPhoto,
  warn: styles.pillWarn,
  ink: styles.pillInk,
};

/** 짧은 상태 표시(D-12, 계획 중, 다녀옴, 동기화됨 …). 누를 수 없는 표시용이에요. */
export function StatusPill({ tone = 'chip', icon, children, className }: { tone?: StatusTone; icon?: LucideIcon; children: ReactNode; className?: string }) {
  return (
    <span className={cx(styles.pill, TONE_CLASS[tone], className)}>
      {icon ? <Icon icon={icon} size={13} /> : null}
      {children}
    </span>
  );
}

// ───────────── 숫자 요약 칸 ─────────────

export interface StatItem {
  /** 크게 보여 줄 값 (예: "3박 4일", 12, "68%") */
  value: ReactNode;
  /** 값 아래 작은 이름 (예: "일정", "예산") */
  label: string;
  /** 값 옆 작은 단위 (예: "개", "만원") */
  unit?: string;
}

/**
 * 숫자 3~4개를 한 줄로 요약해요. `photo`는 사진 표지 위, `glass`는 유리 카드 위, `plain`은 카드 안에서 써요.
 * 표(dl)로 그려서 화면 낭독기가 "일정 12개"처럼 이름과 값을 같이 읽어요.
 */
export function StatStrip({ items, variant = 'glass', label, className }: { items: readonly StatItem[]; variant?: 'glass' | 'photo' | 'plain'; label?: string; className?: string }) {
  if (items.length === 0) return null;
  return (
    <dl
      className={cx(styles.stats, variant === 'photo' && styles.statsPhoto, variant === 'plain' && styles.statsPlain, className)}
      aria-label={label}
      style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
    >
      {items.map((item) => (
        <div key={item.label} className={styles.stat}>
          <dt className={styles.statLabel}>{item.label}</dt>
          <dd className={styles.statValue}>
            {item.value}
            {item.unit ? <span className={styles.statUnit}>{item.unit}</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// ───────────── 사진 표지 카드 ─────────────

interface PhotoCoverProps {
  /** Cover와 같은 형식 (asset:/img/…, photo:<id>, art:<seed>, 없음) */
  src?: string;
  /** 사진이 없을 때 그림 씨앗 (여행 이름) */
  seed: string;
  /** 손글씨 큰 제목 */
  title: string;
  /** 제목 아래 한 줄 (날짜·도시) */
  sub?: ReactNode;
  /** 왼쪽 위 알약 (D-12 등) */
  badge?: ReactNode;
  /** 오른쪽 위 버튼 자리 (⋯ 메뉴 등) */
  actions?: ReactNode;
  /** 아래쪽 숫자 요약 */
  stats?: readonly StatItem[];
  /** 카드 전체를 누르면 갈 곳 (제목에 링크를 걸고, 카드 전체를 누를 수 있게 늘려요) */
  to?: To;
  /** 표지 높이 (기본 220px, 모바일 큰 카드) */
  size?: 'lg' | 'md' | 'sm';
  /** 첫 화면의 가장 큰 사진이면 true */
  priority?: boolean;
  headingLevel?: 2 | 3;
  /** 제목 id (카드의 aria-labelledby에 써요) */
  headingId?: string;
  /** 제목 링크의 툴팁 */
  linkTitle?: string;
  /** priority 사진이 그려질 너비 (lcpHint와 같은 값) */
  sizes?: string;
  className?: string;
  children?: ReactNode;
}

/**
 * 여행 하나를 사진 한 장으로 보여 주는 큰 카드. 사진 위에 어두운 그라데이션을 깔고 흰 글자를 올려요.
 * 사진이 없으면 Cover가 풍경 그림으로 대신해요(빈 회색 판 금지).
 */
export function PhotoCover({ src, seed, title, sub, badge, actions, stats, to, size = 'lg', priority, headingLevel = 2, headingId, linkTitle, sizes, className, children }: PhotoCoverProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3';
  return (
    // 카드 안의 표지라서 따로 떨어진 글(article)이 아니에요(목록의 여행 카드 article과 섞이지 않게)
    <div className={cx(styles.cover, size === 'md' && styles.coverMd, size === 'sm' && styles.coverSm, className)}>
      <Cover src={src} seed={seed} className={styles.coverMedia} priority={priority} sizes={sizes ?? (priority ? '(max-width: 767px) 100vw, 720px' : undefined)} />
      <span className={styles.coverScrim} aria-hidden="true" />
      {badge || actions ? (
        <div className={styles.coverTop}>
          <span>{badge}</span>
          {actions ? <span className={styles.coverActions}>{actions}</span> : null}
        </div>
      ) : null}
      <div className={styles.coverBottom}>
        {/* 제목·부제는 어두운 판 위에 둬요: 밝은 사진(하늘·눈)에서도 글자가 4.5:1 이상 보여요 */}
        <div className={styles.coverPlate}>
          <Heading className={styles.coverTitle} id={headingId}>
            {to ? (
              <Link to={to} className={styles.coverLink} title={linkTitle}>
                {title}
              </Link>
            ) : (
              title
            )}
          </Heading>
          {sub ? <p className={styles.coverSub}>{sub}</p> : null}
        </div>
        {stats && stats.length > 0 ? <StatStrip items={stats} variant="photo" className={styles.coverStats} /> : null}
        {children}
      </div>
    </div>
  );
}

// ───────────── 시간표 ─────────────

export interface TimelineItem {
  id: string;
  /** "09:30" 같은 시각. 없으면 "시간 미정"으로 보여요 */
  time?: string;
  title: string;
  /** 제목 아래 한 줄 (장소·메모) */
  sub?: ReactNode;
  /** 작은 사진 (Cover 형식). seed는 title을 써요 */
  image?: string;
  /** 오른쪽 끝 표시 (알약 등) */
  aside?: ReactNode;
  /** 이 일정에서 다음 일정까지 이동 (예: "도보 12분") */
  moveToNext?: ReactNode;
  /** 지금 진행 중이거나 강조할 일정 */
  current?: boolean;
  /** 누르면 갈 곳 또는 할 일 (둘 다 없으면 누를 수 없는 줄) */
  to?: To;
  onSelect?: () => void;
}

/** 하루 일정을 "큰 시각 · 점과 선 · 내용" 세 칸으로 보여 줘요. 일정 사이에 이동 수단·시간을 끼워요. */
export function Timeline({ items, label, emptyText = '아직 일정이 없어요', dense = false, className }: { items: readonly TimelineItem[]; label: string; emptyText?: string; /** 제목과 설명을 한 줄에: 짧은 화면의 미리 보기용(줄 높이 44px) */ dense?: boolean; className?: string }) {
  if (items.length === 0) return <p className={cx(styles.timelineEmpty, className)}>{emptyText}</p>;
  return (
    <ol className={cx(styles.timeline, dense && styles.tlDense, className)} aria-label={label}>
      {items.map((item, index) => {
        const last = index === items.length - 1;
        const body = (
          <>
            {item.image !== undefined ? <Cover src={item.image} seed={item.title} variant="thumb" className={styles.tlThumb} /> : null}
            <span className={styles.tlText}>
              <span className={styles.tlTitle}>{item.title}</span>
              {item.sub ? <span className={styles.tlSub}>{item.sub}</span> : null}
            </span>
            {item.aside ? <span className={styles.tlAside}>{item.aside}</span> : null}
          </>
        );
        return (
          <li key={item.id} className={cx(styles.tlRow, item.current && styles.tlCurrent)} aria-current={item.current ? 'step' : undefined}>
            <span className={cx(styles.tlTime, !item.time && styles.tlTimeNone)}>{item.time ?? '미정'}</span>
            <span className={cx(styles.tlRail, last && styles.tlRailLast)} aria-hidden="true">
              <span className={styles.tlDot} />
            </span>
            <div className={styles.tlMain}>
              {item.to ? (
                <Link to={item.to} className={cx(styles.tlCard, styles.tlCardPress)}>
                  {body}
                </Link>
              ) : item.onSelect ? (
                <button type="button" className={cx(styles.tlCard, styles.tlCardPress)} onClick={item.onSelect}>
                  {body}
                </button>
              ) : (
                <div className={styles.tlCard}>{body}</div>
              )}
              {item.moveToNext && !last ? <p className={styles.tlMove}>{item.moveToNext}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ───────────── 떠 있는 버튼 ─────────────

type FloatingActionProps = { label: string; icon?: LucideIcon; className?: string } & ({ to: To; onClick?: never } | { onClick: () => void; to?: never });

/**
 * 화면의 주요 행동 하나(분홍). 화면 오른쪽 아래에 떠 있고, 모바일에서는 하단 메뉴 위에 놓여요.
 * 분홍 버튼은 화면당 하나만 써요.
 */
export function FloatingAction(props: FloatingActionProps) {
  const { label, icon, className } = props;
  const content = (
    <>
      {icon ? <Icon icon={icon} size={20} /> : null}
      <span>{label}</span>
    </>
  );
  if (props.to !== undefined) {
    return (
      <Link to={props.to} className={cx(styles.fab, className)}>
        {content}
      </Link>
    );
  }
  return (
    <button type="button" className={cx(styles.fab, className)} onClick={props.onClick}>
      {content}
    </button>
  );
}
