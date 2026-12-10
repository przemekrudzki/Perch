import type { Bucket, BucketId, LabelTone } from '../types/dashboard';
import { TONE_STYLE } from './primitives';
import { isReadyToMerge, isStale } from '../lib/bucketing';
import { useBreakpoint } from '../hooks/useBreakpoint';

interface Props {
  buckets: Bucket[];
  staleOnly: boolean;
  onToggleStale: () => void;
  onJumpToBucket: (bucketId: BucketId) => void;
}

export function HeadlineBand({
  buckets,
  staleOnly,
  onToggleStale,
  onJumpToBucket,
}: Props) {
  const { isCompact, isTablet } = useBreakpoint();

  const find = (id: BucketId) =>
    buckets.find((b) => b.id === id)?.items.length ?? 0;

  const waiting = find('waiting');
  const ready = find('ready');
  const blocked = find('blocked');
  const inReview = find('inreview');
  const team = find('team');

  // Count ready-to-merge across every bucket (not just `ready`, which is
  // scoped to the viewer's own authored PRs). A teammate's approved + green
  // PR sitting in Team should still bump this stat.
  const readyToMerge = buckets.reduce(
    (n, b) => n + b.items.filter(isReadyToMerge).length,
    0
  );

  // Stale used to be its own bucket; now it's a chip on each row.
  // The headline stat still rolls up the count so the user has a
  // single-glance "how many are drifting" number. Dedupe by id —
  // future-proof in case any consumer reintroduces a non-mutually-
  // exclusive bucket.
  const seenStale = new Set<string>();
  let stale = 0;
  for (const b of buckets) {
    for (const pr of b.items) {
      if (seenStale.has(pr.id)) continue;
      if (isStale(pr)) {
        seenStale.add(pr.id);
        stale += 1;
      }
    }
  }

  if (isCompact) {
    const readyClick =
      ready > 0
        ? () => onJumpToBucket('ready')
        : team > 0
          ? () => onJumpToBucket('team')
          : undefined;

    return (
      <div
        className="no-scrollbar"
        style={{
          padding: isTablet ? '10px 16px' : '9px 12px',
          borderBottom: '1px solid var(--line-1)',
          background: 'var(--bg-0)',
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          overflowX: 'auto',
          flexShrink: 0,
        }}
      >
        <StatPill
          label="Waiting"
          value={waiting}
          tone="info"
          onClick={() => onJumpToBucket('waiting')}
          title="Jump to Waiting on me"
        />
        <StatPill
          label="Ready"
          value={readyToMerge}
          tone="ok"
          onClick={readyClick}
          title={readyClick ? 'Jump to Ready to merge' : undefined}
        />
        <StatPill
          label="Blocked"
          value={blocked}
          tone="err"
          onClick={blocked > 0 ? () => onJumpToBucket('blocked') : undefined}
          title={blocked > 0 ? 'Jump to Blocked' : undefined}
        />
        <StatPill
          label="In review"
          value={inReview}
          tone="violet"
          onClick={inReview > 0 ? () => onJumpToBucket('inreview') : undefined}
          title={inReview > 0 ? 'Jump to My PRs in review' : undefined}
        />
        <StatPill
          label="Stale"
          value={stale}
          tone={staleOnly ? 'info' : 'neutral'}
          active={staleOnly}
          onClick={stale > 0 || staleOnly ? onToggleStale : undefined}
          title={
            staleOnly
              ? 'Showing only stale PRs — tap to show all'
              : stale > 0
                ? 'Filter to stale PRs (48h+ quiet)'
                : undefined
          }
        />
        {team > 0 && (
          <StatPill
            label="Team"
            value={team}
            tone="info"
            onClick={() => onJumpToBucket('team')}
            title="Jump to Team"
          />
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        padding: '16px 20px 14px 20px',
        borderBottom: '1px solid var(--line-1)',
        background: 'var(--bg-0)',
        display: 'flex',
        alignItems: 'flex-end',
        gap: 20,
        flexWrap: 'wrap',
      }}
    >
      <button
        type="button"
        onClick={() => onJumpToBucket('waiting')}
        onKeyDown={(e) => e.stopPropagation()}
        title="Jump to Waiting on me"
        style={{
          background: 'transparent',
          border: 'none',
          padding: 0,
          textAlign: 'left',
          cursor: 'pointer',
          color: 'inherit',
        }}
      >
        <div
          style={{
            fontSize: 10.5,
            color: 'var(--fg-3)',
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            fontWeight: 600,
            marginBottom: 4,
          }}
        >
          Attention
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <span
            className="num"
            style={{
              fontSize: 28,
              fontWeight: 600,
              letterSpacing: '-0.02em',
              color: 'var(--fg-0)',
            }}
          >
            {waiting}
          </span>
          <span style={{ fontSize: 13, color: 'var(--fg-1)' }}>
            {waiting === 1 ? 'PR waiting on you' : 'PRs waiting on you'}
          </span>
        </div>
      </button>

      <StatBlock
        label="Ready to merge"
        value={readyToMerge}
        tone="ok"
        onClick={
          ready > 0
            ? () => onJumpToBucket('ready')
            : team > 0
              ? () => onJumpToBucket('team')
              : undefined
        }
        title={ready > 0 || team > 0 ? 'Jump to Ready to merge' : undefined}
      />
      <StatBlock
        label="Blocked"
        value={blocked}
        tone="err"
        onClick={blocked > 0 ? () => onJumpToBucket('blocked') : undefined}
        title={blocked > 0 ? 'Jump to Blocked' : undefined}
      />
      <StatBlock
        label="In review"
        value={inReview}
        tone="violet"
        onClick={inReview > 0 ? () => onJumpToBucket('inreview') : undefined}
        title={inReview > 0 ? 'Jump to My PRs in review' : undefined}
      />
      <StatBlock
        label="Stale"
        value={stale}
        tone="neutral"
        active={staleOnly}
        onClick={stale > 0 || staleOnly ? onToggleStale : undefined}
        title={
          staleOnly
            ? 'Showing only stale PRs — click to show all'
            : stale > 0
              ? 'Filter to stale PRs (48h+ quiet)'
              : undefined
        }
      />
      {team > 0 && (
        <StatBlock
          label="Team"
          value={team}
          tone="info"
          onClick={() => onJumpToBucket('team')}
          title="Jump to Team"
        />
      )}
    </div>
  );
}

function StatPill({
  label,
  value,
  tone,
  active = false,
  onClick,
  title,
}: {
  label: string;
  value: number;
  tone: LabelTone;
  active?: boolean;
  onClick?: () => void;
  title?: string;
}) {
  const t = TONE_STYLE[tone];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      aria-pressed={active || undefined}
      title={title}
      style={{
        height: 32,
        padding: '0 10px',
        borderRadius: 8,
        border: `1px solid ${t.bd}`,
        background: t.b,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        cursor: onClick ? 'pointer' : 'default',
        flexShrink: 0,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        className="mono num"
        style={{
          fontSize: 13,
          fontWeight: 700,
          color: value === 0 && !active ? 'var(--fg-3)' : t.c,
        }}
      >
        {value}
      </span>
      <span style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--fg-1)' }}>
        {label}
      </span>
    </button>
  );
}

function StatBlock({
  label,
  value,
  tone,
  active = false,
  onClick,
  title,
}: {
  label: string;
  value: number;
  tone: LabelTone;
  active?: boolean;
  onClick?: () => void;
  title?: string;
}) {
  const t = TONE_STYLE[tone];
  const inner = (
    <>
      <div
        style={{
          fontSize: 10.5,
          color: active ? 'var(--info)' : 'var(--fg-3)',
          textTransform: 'uppercase',
          letterSpacing: '0.08em',
          fontWeight: 600,
          marginBottom: 4,
        }}
      >
        {label}
      </div>
      <div
        className="num"
        style={{
          fontSize: 18,
          fontWeight: 600,
          letterSpacing: '-0.01em',
          color: value === 0 && !active ? 'var(--fg-3)' : t.c,
        }}
      >
        {value}
      </div>
    </>
  );

  const wrapperStyle = {
    paddingLeft: 20,
    borderLeft: '1px solid var(--line-1)',
  } as const;

  if (!onClick) {
    return <div style={wrapperStyle}>{inner}</div>;
  }

  return (
    <div style={wrapperStyle}>
      <button
        type="button"
        onClick={onClick}
        onKeyDown={(e) => e.stopPropagation()}
        aria-pressed={active || undefined}
        title={title}
        style={{
          background: active ? 'var(--info-bg)' : 'transparent',
          border: active ? '1px solid var(--info-line)' : '1px solid transparent',
          borderRadius: 'var(--r-2)',
          padding: '2px 8px',
          margin: '-2px -8px',
          textAlign: 'left',
          cursor: 'pointer',
          color: 'inherit',
        }}
      >
        {inner}
      </button>
    </div>
  );
}
