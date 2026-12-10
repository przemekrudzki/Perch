import { PipelineChip } from './PipelineChecks';
import { memo, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';
import type {
  DashboardPR,
  DashboardReviewer,
  DashboardUser,
} from '../types/dashboard';
import { Globe } from 'lucide-react';
import { sandboxUrl } from '../lib/sandbox';
import {
  ApprovalChip,
  ConflictChip,
  Avatar,
  AvatarStack,
  DraftChip,
  EscalateGlyph,
  GreptileConfidenceChip,
  GreptileTooltip,
  Kbd,
  LabelPill,
  StaleChip,
  Tooltip,
} from './primitives';
import { isStale } from '../lib/bucketing';
import { useBreakpoint } from '../hooks/useBreakpoint';

interface PRRowProps {
  pr: DashboardPR;
  focused: boolean;
  /** True when the PR wasn't present in the previous visit's snapshot. */
  isNew: boolean;
  /** Comments added since the previous visit (0 = none new). */
  newCommentCount: number;
  onSelect: (id: string) => void;
  /** Double-click opens the PR in a new tab. */
  onOpen: (url: string) => void;
  /** Set or clear the exact-author filter. Only provided in Team scope. */
  onAuthorFilter?: (author: DashboardUser) => void;
  authorFilterActive?: boolean;
}

function relTime(iso: string): string {
  try {
    return formatDistanceToNowStrict(new Date(iso), { addSuffix: false })
      .replace(' minutes', 'm')
      .replace(' minute', 'm')
      .replace(' hours', 'h')
      .replace(' hour', 'h')
      .replace(' days', 'd')
      .replace(' day', 'd')
      .replace(' seconds', 's')
      .replace(' second', 's')
      .replace(' months', 'mo')
      .replace(' month', 'mo')
      .replace(' years', 'y')
      .replace(' year', 'y');
  } catch {
    return '';
  }
}

export const PRRow = memo(function PRRow({
  pr,
  focused,
  isNew,
  newCommentCount,
  onSelect,
  onOpen,
  onAuthorFilter,
  authorFilterActive = false,
}: PRRowProps) {
  const { isCompact, isTablet, isTouch } = useBreakpoint();
  const bg = focused ? 'var(--bg-3)' : 'transparent';

  function handleClick(e: MouseEvent<HTMLDivElement>) {
    if (e.defaultPrevented) return;
    // Blur so focus doesn't get trapped on the row and steal keystrokes
    // (`e`, `Enter`) from the global keyboard handler.
    (e.currentTarget as HTMLElement).blur();
    onSelect(pr.id);
  }

  function handleDoubleClick() {
    onOpen(pr.url);
  }

  const sandbox = sandboxUrl(pr);
  const labels = pr.labels.slice(0, 2);
  const extraLabels = pr.labels.length - labels.length;

  const authorControl = (size: number) =>
    onAuthorFilter ? (
      <button
        type="button"
        className="author-filter-button"
        aria-label={`${authorFilterActive ? 'Clear' : 'Filter by'} author @${pr.author.login}`}
        aria-pressed={authorFilterActive}
        title={`${authorFilterActive ? 'Clear' : 'Filter by'} author @${pr.author.login}`}
        onClick={(e) => {
          e.stopPropagation();
          // A browser double-click emits two click events first. Ignore
          // the repeated click so the author filter toggles only once.
          if (e.detail <= 1) onAuthorFilter(pr.author);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <Avatar user={pr.author} size={size} />
      </button>
    ) : (
      <Avatar user={pr.author} size={size} />
    );

  const timeText = relTime(
    pr.isMerged && pr.mergedAt ? pr.mergedAt : pr.updatedAt
  );
  const timeTitle =
    pr.isMerged && pr.mergedAt ? `Merged at ${pr.mergedAt}` : pr.updatedAt;
  const timeColor = pr.isMerged
    ? 'var(--violet)'
    : pr.escalate
      ? 'var(--warn)'
      : 'var(--fg-2)';

  if (isCompact) {
    const repoShort = pr.repoNameWithOwner.split('/').pop() ?? pr.repoNameWithOwner;
    const statusChips = (
      <>
        <ApprovalChip
          state={pr.approvalState}
          done={pr.approvalCount}
          total={Math.max(pr.reviewerCount, pr.approvalCount)}
        />
        {!(pr.isMerged && pr.ciStatus === 'none') && <PipelineChip pr={pr} />}
        {!pr.isMerged && pr.mergeable === 'CONFLICTING' && (
          <ConflictChip baseRefName={pr.baseRefName} />
        )}
        {pr.greptile && <GreptileConfidenceChip score={pr.greptile.score} />}
        {sandbox && (
          <a
            href={sandbox}
            target="_blank"
            rel="noreferrer"
            title={sandbox}
            aria-label="Open sandbox"
            onClick={(e) => e.stopPropagation()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minWidth: 26,
              height: 22,
              color: 'var(--fg-3)',
            }}
          >
            <Globe size={13} aria-hidden="true" />
          </a>
        )}
      </>
    );

    return (
      <div
        role="row"
        aria-selected={focused}
        tabIndex={-1}
        data-pr-id={pr.id}
        onClick={handleClick}
        style={{
          padding: isTablet ? '11px 16px' : '12px 14px',
          background: bg,
          borderLeft: focused
            ? '2px solid var(--accent)'
            : '2px solid transparent',
          borderBottom: '1px solid var(--line-1)',
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
          gap: 7,
          outline: 'none',
        }}
      >
        {isTablet ? (
          <>
            {/* Tablet Line 1: indicator + avatar + title + escalation + time */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                minWidth: 0,
              }}
            >
              <span
                aria-hidden={!isNew}
                title={isNew ? 'New since your last visit' : undefined}
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  background: isNew ? 'var(--accent)' : 'transparent',
                  boxShadow: isNew ? '0 0 0 3px rgba(106,169,255,0.22)' : 'none',
                  flexShrink: 0,
                }}
              />
              {authorControl(22)}
              <span
                style={{
                  fontSize: 13.5,
                  color: 'var(--fg-0)',
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  flex: 1,
                  minWidth: 0,
                }}
              >
                {pr.title}
              </span>
              {pr.escalate && <EscalateGlyph />}
              <span
                className="mono num"
                title={timeTitle}
                style={{
                  fontSize: 11.5,
                  color: timeColor,
                  fontWeight: 500,
                  minWidth: 34,
                  textAlign: 'right',
                  flexShrink: 0,
                }}
              >
                {timeText}
              </span>
            </div>

            {/* Tablet Line 2: repo + #number + author + chips + status cluster */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                paddingLeft: 38,
                flexWrap: 'wrap',
              }}
            >
              <span
                className="mono"
                style={{ fontSize: 11, color: 'var(--fg-3)' }}
              >
                {pr.repoNameWithOwner} #{pr.number}
              </span>
              <span aria-hidden style={{ color: 'var(--fg-4)' }}>
                ·
              </span>
              <span
                className="mono"
                style={{ fontSize: 11, color: 'var(--fg-2)' }}
              >
                @{pr.author.login}
              </span>
              {pr.isDraft && <DraftChip />}
              {isStale(pr) && <StaleChip />}
              {labels.map((l, i) => (
                <LabelPill key={`${l.name}-${i}`} label={l} />
              ))}
              {extraLabels > 0 && (
                <span style={{ fontSize: 11, color: 'var(--fg-3)' }}>
                  +{extraLabels}
                </span>
              )}
              <span style={{ flex: 1 }} />
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                {statusChips}
                {pr.commentCount > 0 && (
                  <CommentChip
                    count={pr.commentCount}
                    delta={newCommentCount}
                  />
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Mobile Line 1: indicator + avatar + short repo #number + Draft/Stale + time */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                minWidth: 0,
              }}
            >
              {isNew && (
                <span
                  aria-label="New since your last visit"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: 'var(--accent)',
                    boxShadow: '0 0 0 3px rgba(106,169,255,0.22)',
                    flexShrink: 0,
                  }}
                />
              )}
              {authorControl(18)}
              <span
                className="mono"
                style={{
                  fontSize: 11,
                  color: 'var(--fg-2)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  minWidth: 0,
                }}
              >
                {repoShort}{' '}
                <span style={{ color: 'var(--fg-3)' }}>#{pr.number}</span>
              </span>
              {pr.isDraft && <DraftChip />}
              {isStale(pr) && <StaleChip />}
              <span style={{ flex: 1 }} />
              {pr.escalate && <EscalateGlyph />}
              <span
                className="mono num"
                title={timeTitle}
                style={{
                  fontSize: 11,
                  color: timeColor,
                  fontWeight: 500,
                  flexShrink: 0,
                }}
              >
                {timeText}
              </span>
            </div>

            {/* Mobile Line 2: 2-line clamped title */}
            <div
              className="pr-title-clamp-2"
              style={{
                fontSize: 13.5,
                fontWeight: 500,
                color: 'var(--fg-0)',
                lineHeight: 1.35,
              }}
            >
              {pr.title}
            </div>

            {/* Mobile Line 3: High-signal status strip */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                flexWrap: 'wrap',
                paddingTop: 1,
              }}
            >
              {statusChips}
              <span style={{ flex: 1 }} />
              {pr.commentCount > 0 && (
                <CommentChip
                  count={pr.commentCount}
                  delta={newCommentCount}
                />
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  const rowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    height: 'var(--row-h)',
    padding: '0 14px',
    background: bg,
    borderLeft: focused
      ? '2px solid var(--accent)'
      : '2px solid transparent',
    borderBottom: '1px solid var(--line-1)',
    cursor: 'pointer',
    position: 'relative',
    outline: 'none',
  };

  return (
    <div
      role="row"
      aria-selected={focused}
      tabIndex={-1}
      data-pr-id={pr.id}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      style={rowStyle}
      onMouseEnter={(e) => {
        if (!focused) (e.currentTarget as HTMLElement).style.background = 'var(--bg-2)';
      }}
      onMouseLeave={(e) => {
        if (!focused) (e.currentTarget as HTMLElement).style.background = 'transparent';
      }}
    >
      {/* Left: new-indicator + author + title + repo + labels */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          minWidth: 0,
          // Shrink when the row is tight; don't grow past content so the
          // indicators sit right next to the title.
          flex: '0 1 auto',
        }}
      >
        <span
          aria-hidden={!isNew}
          title={isNew ? 'New since your last visit' : undefined}
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: isNew ? 'var(--accent)' : 'transparent',
            boxShadow: isNew ? '0 0 0 3px rgba(106,169,255,0.22)' : 'none',
            flexShrink: 0,
          }}
        />
        {authorControl(20)}
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            gap: 8,
            minWidth: 0,
            flex: 1,
          }}
        >
          <span
            className="mono"
            style={{
              fontSize: 11.5,
              color: 'var(--fg-3)',
              fontWeight: 500,
              flexShrink: 0,
            }}
          >
            #{pr.number}
          </span>
          <span
            style={{
              fontSize: 13,
              color: 'var(--fg-0)',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              minWidth: 0,
              flexShrink: 1,
            }}
          >
            {pr.title}
          </span>
          <span
            className="mono"
            style={{
              fontSize: 11,
              color: 'var(--fg-3)',
              flexShrink: 0,
            }}
          >
            {pr.repoNameWithOwner}
          </span>
          {pr.isDraft && <DraftChip />}
          {isStale(pr) && <StaleChip />}
          {labels.map((l, i) => (
            <LabelPill key={`${l.name}-${i}`} label={l} />
          ))}
          {extraLabels > 0 && (
            <span style={{ fontSize: 11, color: 'var(--fg-3)' }}>
              +{extraLabels}
            </span>
          )}
        </div>
      </div>

      {/* Approval + CI + reviewers sit right next to the title area. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexShrink: 0,
        }}
      >
        <Tooltip content={<ApprovalTooltip pr={pr} />}>
          <ApprovalChip
            state={pr.approvalState}
            done={pr.approvalCount}
            total={Math.max(pr.reviewerCount, pr.approvalCount)}
          />
        </Tooltip>
        {!(pr.isMerged && pr.ciStatus === 'none') && <PipelineChip pr={pr} />}
        {pr.greptile && (
          <Tooltip content={<GreptileTooltip pr={pr} greptile={pr.greptile} />}>
            <GreptileConfidenceChip score={pr.greptile.score} />
          </Tooltip>
        )}
        {sandbox && (
          <a
            href={sandbox}
            target="_blank"
            rel="noreferrer"
            title={sandbox}
            aria-label="Open sandbox"
            onClick={(e) => e.stopPropagation()}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--accent)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--fg-3)')}
            style={{ display: 'inline-flex', color: 'var(--fg-3)' }}
          >
            <Globe size={13} aria-hidden="true" />
          </a>
        )}
        {!pr.isMerged && pr.mergeable === 'CONFLICTING' && (
          <ConflictChip baseRefName={pr.baseRefName} />
        )}
        <AvatarStack users={pr.reviewers} max={3} size={18} />
        {pr.commentCount > 0 && (
          <Tooltip
            content={
              <div>
                <div style={{ fontWeight: 600, color: 'var(--fg-0)' }}>
                  {pr.commentCount}{' '}
                  {pr.commentCount === 1 ? 'comment' : 'comments'}
                </div>
                {newCommentCount > 0 && (
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--accent)',
                      marginTop: 4,
                      fontWeight: 500,
                    }}
                  >
                    {newCommentCount} new since your last visit
                  </div>
                )}
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--fg-2)',
                    marginTop: 4,
                  }}
                >
                  Click the row to read the full thread.
                </div>
              </div>
            }
          >
            <CommentChip
              count={pr.commentCount}
              delta={newCommentCount}
            />
          </Tooltip>
        )}
      </div>

      {/* Escalation + time pinned to the far right via margin-left: auto. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          marginLeft: 'auto',
          flexShrink: 0,
        }}
      >
        {pr.escalate && <EscalateGlyph />}
        <span
          className="mono num"
          style={{
            fontSize: 11,
            color: timeColor,
            fontWeight: 500,
            minWidth: 48,
            textAlign: 'right',
          }}
          title={timeTitle}
        >
          {timeText}
        </span>
      </div>

      {focused && !isTouch && (
        <div
          style={{
            position: 'absolute',
            right: 10,
            top: '50%',
            transform: 'translateY(-50%)',
            display: 'flex',
            gap: 6,
            alignItems: 'center',
            padding: '2px 6px',
            background: 'var(--bg-1)',
            border: '1px solid var(--accent)',
            borderRadius: 4,
            color: 'var(--accent)',
            fontSize: 10.5,
            fontFamily: 'var(--font-mono)',
            pointerEvents: 'none',
          }}
        >
          <Kbd>↵</Kbd> open <span style={{ opacity: 0.5 }}>·</span>{' '}
          <Kbd>e</Kbd> expand
        </div>
      )}
    </div>
  );
});

function ApprovalTooltip({ pr }: { pr: DashboardPR }) {
  const { approvalState, approvalCount, reviewerCount, reviewers } = pr;

  let headline: ReactNode;
  if (approvalState === 'changes') {
    headline = (
      <span style={{ color: 'var(--err)' }}>Changes requested</span>
    );
  } else if (approvalState === 'approved') {
    headline = (
      <span style={{ color: 'var(--ok)' }}>
        Approved by {approvalCount} of {reviewerCount}
      </span>
    );
  } else if (reviewerCount === 0) {
    headline = <span>No reviewers assigned</span>;
  } else {
    headline = (
      <span>
        {approvalCount} of {reviewerCount} approved
      </span>
    );
  }

  return (
    <div>
      <div style={{ fontWeight: 600, color: 'var(--fg-0)' }}>{headline}</div>
      {reviewers.length > 0 && (
        <div
          style={{
            marginTop: 6,
            display: 'flex',
            flexDirection: 'column',
            gap: 3,
          }}
        >
          {reviewers.map((r) => (
            <ReviewerLine key={r.login} reviewer={r} />
          ))}
        </div>
      )}
    </div>
  );
}

function ReviewerLine({ reviewer }: { reviewer: DashboardReviewer }) {
  const meta = REVIEWER_STATE_META[reviewer.state];
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 11,
      }}
    >
      <span
        aria-hidden
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: meta.color,
          flexShrink: 0,
        }}
      />
      <span className="mono" style={{ color: 'var(--fg-1)' }}>
        @{reviewer.login}
      </span>
      <span style={{ flex: 1 }} />
      <span style={{ color: meta.color }}>{meta.label}</span>
    </div>
  );
}

function CommentChip({ count, delta }: { count: number; delta: number }) {
  const hasNew = delta > 0;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        height: 20,
        padding: '0 7px',
        borderRadius: 4,
        border: hasNew
          ? '1px solid var(--accent)'
          : '1px solid var(--line-2)',
        background: hasNew ? 'var(--info-bg)' : 'var(--bg-2)',
        color: hasNew ? 'var(--accent)' : 'var(--fg-2)',
        fontSize: 11,
        fontWeight: 500,
        fontFamily: 'var(--font-mono)',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
        <path
          d="M2 3h6v4H5l-2 2V7H2z"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
      {count}
      {hasNew && (
        <span style={{ fontWeight: 600, marginLeft: 1 }}>+{delta}</span>
      )}
    </span>
  );
}

const REVIEWER_STATE_META: Record<
  DashboardReviewer['state'],
  { color: string; label: string }
> = {
  approved: { color: 'var(--ok)', label: 'approved' },
  changes: { color: 'var(--err)', label: 'requested changes' },
  commented: { color: 'var(--info)', label: 'commented' },
  requested: { color: 'var(--fg-3)', label: 'awaiting' },
  pending: { color: 'var(--fg-3)', label: 'pending' },
};
