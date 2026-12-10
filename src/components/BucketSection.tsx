import type { Bucket, DashboardUser } from '../types/dashboard';
import { useUIStore } from '../store';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { PRRow } from './PRRow';

interface Props {
  bucket: Bucket;
  selectedPRId: string | null;
  newIds: Set<string>;
  newCommentDeltas: Map<string, number>;
  onSelect: (id: string) => void;
  onOpen: (url: string) => void;
  authorFilterLogin?: string | null;
  onAuthorFilter?: (author: DashboardUser) => void;
  emptyText?: string;
  lazyUnloaded?: boolean;
  loading?: boolean;
}

export function BucketSection({
  bucket,
  selectedPRId,
  newIds,
  newCommentDeltas,
  onSelect,
  onOpen,
  authorFilterLogin,
  onAuthorFilter,
  emptyText,
  lazyUnloaded = false,
  loading = false,
}: Props) {
  const collapsedBuckets = useUIStore((s) => s.collapsedBuckets);
  const toggleBucket = useUIStore((s) => s.toggleBucket);
  const { isCompact, isMobile, isTablet } = useBreakpoint();
  const collapsed = collapsedBuckets.has(bucket.id);
  const empty = bucket.items.length === 0;

  // Hide most buckets when empty so a quiet day doesn't show five
  // ceremonial empty sections. Waiting-on-me and unloaded lazy buckets
  // stay visible so the user can still expand them on demand.
  if (HIDE_WHEN_EMPTY.has(bucket.id) && empty && !lazyUnloaded && !loading) {
    return null;
  }

  const countLabel =
    lazyUnloaded && empty ? '—' : String(bucket.items.length);
  const metaLabel =
    lazyUnloaded && empty ? 'Last 7 days · click to load' : bucket.meta;

  return (
    <section id={`bucket-section-${bucket.id}`}>
      <button
        onClick={() => toggleBucket(bucket.id)}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: isCompact ? 9 : 10,
          minHeight: isCompact ? 40 : undefined,
          padding: isCompact
            ? isTablet
              ? '8px 16px'
              : '8px 14px'
            : '10px 14px',
          cursor: 'pointer',
          userSelect: 'none',
          borderTop: '1px solid var(--line-1)',
          background: 'var(--bg-1)',
          color: 'inherit',
          border: 'none',
          textAlign: 'left',
        }}
        aria-expanded={!collapsed}
        aria-controls={`bucket-${bucket.id}`}
      >
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: bucket.color,
            flexShrink: 0,
            boxShadow: `0 0 0 3px ${bucket.color}22`,
          }}
        />
        <span
          style={{
            fontSize: 13,
            fontWeight: 600,
            color: 'var(--fg-0)',
            letterSpacing: '-0.005em',
          }}
        >
          {bucket.title}
        </span>
        <span
          className="mono num"
          style={{
            fontSize: 11,
            color: 'var(--fg-2)',
            fontWeight: 500,
            padding: '1px 6px',
            background: 'var(--bg-3)',
            borderRadius: 3,
            minWidth: 20,
            textAlign: 'center',
          }}
        >
          {countLabel}
        </span>
        <span style={{ flex: 1 }} />
        {metaLabel && !isMobile && (
          <span style={{ fontSize: 11, color: 'var(--fg-3)' }}>{metaLabel}</span>
        )}
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          style={{
            transform: collapsed ? 'rotate(-90deg)' : 'none',
            transition: 'transform .12s',
            color: 'var(--fg-3)',
          }}
        >
          <path
            d="M2 3.5L5 6.5 8 3.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      {!collapsed && (
        <div id={`bucket-${bucket.id}`}>
          {loading && empty ? (
            <BucketEmpty text="Loading recently merged PRs…" loading isMobile={isMobile} />
          ) : empty ? (
            <BucketEmpty text={emptyText ?? 'All clear.'} isMobile={isMobile} />
          ) : (
            bucket.items.map((pr) => (
              <PRRow
                key={pr.id}
                pr={pr}
                focused={selectedPRId === pr.id}
                isNew={newIds.has(pr.id)}
                newCommentCount={newCommentDeltas.get(pr.id) ?? 0}
                onSelect={onSelect}
                onOpen={onOpen}
                authorFilterActive={
                  authorFilterLogin?.toLowerCase() ===
                  pr.author.login.toLowerCase()
                }
                onAuthorFilter={onAuthorFilter}
              />
            ))
          )}
        </div>
      )}
    </section>
  );
}

function BucketEmpty({
  text,
  loading = false,
  isMobile = false,
}: {
  text: string;
  loading?: boolean;
  isMobile?: boolean;
}) {
  return (
    <div
      role={loading ? 'status' : undefined}
      style={{
        padding: isMobile ? '14px 16px' : '14px 14px 16px 36px',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        fontSize: 12,
        color: 'var(--fg-2)',
        borderBottom: '1px solid var(--line-1)',
      }}
    >
      {!loading && (
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          style={{ color: 'var(--ok)' }}
        >
          <circle cx="6" cy="6" r="5" stroke="currentColor" strokeWidth="1.2" />
          <path
            d="M3.6 6.2L5.3 7.8 8.4 4.4"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      <span>{text}</span>
    </div>
  );
}

const HIDE_WHEN_EMPTY = new Set<string>([
  'ready',
  'blocked',
  'inreview',
  'needsreview',
  'team',
  'merged',
  'other',
]);

export const EMPTY_TEXT: Record<string, string> = {
  waiting: "You're all caught up. Nothing waiting on you.",
  ready: 'Nothing ready right now. Ship something.',
  blocked: 'No blockers. Clear runway.',
  inreview: 'Nothing in review.',
  needsreview: '',
  team: '',
  merged: 'Nothing merged in the last 7 days.',
  other: '',
};
