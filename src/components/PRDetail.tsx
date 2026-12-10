import { usePRConversation } from '../hooks/usePRConversation';
import { ErrorBanner } from './ErrorBanner';
import {
  Suspense,
  lazy,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  X,
  ExternalLink,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Loader2,
  Send,
  PenLine,
  Maximize2,
  Minimize2,
  PanelLeft,
  MessageSquare,
  GitMerge,
  MoreHorizontal,
  RotateCw,
} from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import type { DashboardPR, TimelineEvent } from '../types/dashboard';
import { CommentBody } from './CommentBody';
import {
  Avatar,
  DraftChip,
  GreptileConfidenceChip,
  GreptileConfidenceMeter,
  GreptileTooltip,
  LabelPill,
  TONE_STYLE,
  Tooltip,
  greptileBarColor,
} from './primitives';
import { PipelineChecks, RerunSplitButton } from './PipelineChecks';

const DiffTab = lazy(() =>
  import('./DiffTab').then((m) => ({ default: m.DiffTab }))
);
const CommitsTab = lazy(() =>
  import('./CommitsTab').then((m) => ({ default: m.CommitsTab }))
);

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
}
import { useSubmitReview } from '../hooks/useSubmitReview';
import { useRerunPipeline } from '../hooks/useRerunPipeline';
import { useSetDraftState } from '../hooks/useSetDraftState';
import { useMergePullRequest } from '../hooks/useMergePullRequest';
import { isEditableTarget } from '../hooks/useKeyboardNav';
import { isReadyToMerge } from '../lib/bucketing';
import { extractGreptileFromTimeline, isGreptileOutdated } from '../lib/greptile';
import { jiraTicketUrl } from '../lib/jira';
import { sandboxStatus, sandboxUrl, type SandboxStatus } from '../lib/sandbox';
import { usePipeline } from '../hooks/usePipeline';
import { reviewActionEnabled, type ReviewEvent } from '../lib/reviewActions';
import { formatRerunError, type RerunMode } from '../lib/rerun';
import { DIFF_FONT_MAX, DIFF_FONT_MIN, redactToken } from '../lib/storage';
import { useUIStore } from '../store';
import { useBreakpoint } from '../hooks/useBreakpoint';

interface Props {
  pr: DashboardPR;
  onClose: () => void;
  /** 0-based index of this PR in the nav list, or -1 if not present. */
  navIndex: number;
  /** Total PRs in the nav list (deduped, collapsed buckets excluded). */
  navTotal: number;
  /** Previous PR id, or null at the start of the list. */
  prevId: string | null;
  /** Next PR id, or null at the end of the list. */
  nextId: string | null;
  /** Switch the modal to a different PR without closing. */
  onNavigate: (id: string) => void;
}

type DrawerTab = 'timeline' | 'commits' | 'diff' | 'checks';
const DRAWER_TABS: DrawerTab[] = ['timeline', 'commits', 'diff', 'checks'];

// Centered modal layout (experimenting). Sized generously for Diff
// readability — since the modal floats over the bucket list with a
// dim backdrop, we don't need to leave horizontal room behind it.
// Caps at 1100px wide / 92vh tall, scales down to 92vw / 92vh on
// smaller monitors. Maximized, it drops the px cap entirely and fills
// the viewport bar a 2vw/2vh gutter — a px ceiling would just re-impose
// the squeeze on the 4K displays this mode exists for. Long code lines
// already scroll horizontally per-file, so extra width is pure gain.
const MODAL_WIDTH = 'min(1100px, 92vw)';
const MODAL_HEIGHT = 'min(900px, 92vh)';
const MODAL_WIDTH_MAX = '96vw';
const MODAL_HEIGHT_MAX = '96vh';

export function PRDetail({
  pr: summary,
  onClose,
  navIndex,
  navTotal,
  prevId,
  nextId,
  onNavigate,
}: Props) {
  const token = useUIStore((s) => s.token);
  const conversation = usePRConversation(summary.id, summary.updatedAt);
  const pr = useMemo(
    () => ({
      ...summary,
      timeline: conversation.data ?? [],
      greptile:
        summary.greptile ?? extractGreptileFromTimeline(conversation.data),
    }),
    [summary, conversation.data]
  );
  const [activeTab, setActiveTab] = useState<DrawerTab>('timeline');
  // Deliberately unpersisted: chrome you popped open for one PR
  // shouldn't still be open on the next one.
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [armedVerdict, setArmedVerdict] = useState<ReviewEvent | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const { isCompact, isMobile, isTablet } = useBreakpoint();

  // j/k navigation swaps `pr` in place rather than remounting, so the
  // collapsible chrome has to be reset by hand — otherwise you land on
  // the next PR with someone else's Approve still armed.
  useEffect(() => {
    setDetailsExpanded(false);
    setReviewOpen(false);
    setActionsOpen(false);
    setArmedVerdict(null);
  }, [pr.id]);

  const maximized = useUIStore((s) => s.diffMaximized);
  const toggleMaximized = useUIStore((s) => s.toggleDiffMaximized);
  const railOpen = useUIStore((s) => s.diffRailOpen);
  const toggleRail = useUIStore((s) => s.toggleDiffRail);
  const fontSize = useUIStore((s) => s.diffFontSize);
  const adjustFontSize = useUIStore((s) => s.adjustDiffFontSize);

  const diffView = useUIStore((s) => s.diffView);
  const setDiffView = useUIStore((s) => s.setDiffView);

  const isDiff = activeTab === 'diff';
  const isCommits = activeTab === 'commits';
  const isReading = isDiff || isCommits || activeTab === 'checks';
  // Reading tabs collapse the composer behind "Review ▾"; Timeline
  // keeps it open, as it always has.
  const composerOpen = !isReading || reviewOpen;

  const mergeableTone =
    pr.mergeable === 'MERGEABLE'
      ? 'ok'
      : pr.mergeable === 'CONFLICTING'
        ? 'err'
        : 'warn';

  // Open + focus the composer with a verdict pre-selected. Deliberately
  // does *not* submit: an approval is public and notifies people, so a
  // bare keystroke arms the button rather than pressing it.
  function armReview(event: ReviewEvent): void {
    if (pr.isMerged) return;
    // Mirror reviewActionEnabled's authorship rule — no point arming a
    // verdict GitHub would reject.
    if (pr.viewerIsAuthor && event !== 'COMMENT') return;
    setReviewOpen(true);
    setArmedVerdict(event);
    requestAnimationFrame(() => composerRef.current?.focus());
  }

  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent): void => {
    // Maximize carries a modifier so it can fire even mid-sentence in
    // the composer, and so it never collides with the global handler
    // (which bails on meta/ctrl).
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
      toggleMaximized();
      e.preventDefault();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isEditableTarget(e.target)) return;

    if (isDiff) {
      switch (e.key) {
        case '[':
          toggleRail();
          e.preventDefault();
          return;
        case '+':
        case '=':
          adjustFontSize(1);
          e.preventDefault();
          return;
        case '-':
          adjustFontSize(-1);
          e.preventDefault();
          return;
        default:
          break;
      }
    }

    switch (e.key) {
      case 'a':
        armReview('APPROVE');
        e.preventDefault();
        break;
      // Shift+R, not `r` — plain `r` is the global manual refresh.
      case 'R':
        armReview('REQUEST_CHANGES');
        e.preventDefault();
        break;
      case 'c':
        armReview('COMMENT');
        e.preventDefault();
        break;
      default:
        break;
    }
  };

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent): void {
      keyHandlerRef.current(e);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const reduceMotion = prefersReducedMotion();

  return (
      <div
        // Backdrop. Click anywhere outside the panel to dismiss; Esc
        // is still wired through useKeyboardNav.
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 50,
          background: 'rgba(0, 0, 0, 0.35)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          // A 24px gutter would overflow a 96vh panel; when maximized the
          // panel's own vh sizing provides the breathing room.
          padding: isMobile ? 0 : isTablet ? 16 : maximized ? 0 : 24,
        }}
      >
        <aside
          role="dialog"
          aria-modal="true"
          aria-label={`Pull request ${pr.repoNameWithOwner} #${pr.number}`}
          // Stop clicks inside the panel from bubbling to the backdrop
          // and triggering close.
          onClick={(e) => e.stopPropagation()}
          style={{
            width: isCompact
              ? '100%'
              : maximized
                ? MODAL_WIDTH_MAX
                : MODAL_WIDTH,
            height: isCompact
              ? '100%'
              : maximized
                ? MODAL_HEIGHT_MAX
                : MODAL_HEIGHT,
            background: 'var(--bg-1)',
            border: isMobile ? 'none' : '1px solid var(--line-2)',
            borderRadius: isMobile ? 0 : isTablet ? 12 : 10,
            boxShadow: isMobile ? 'none' : '0 32px 80px rgba(0, 0, 0, 0.45)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            transition: reduceMotion
              ? undefined
              : 'width 120ms ease, height 120ms ease',
          }}
        >
        {isCompact ? (
          <div
            style={{
              height: 50,
              padding: '0 10px',
              borderBottom: '1px solid var(--line-1)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label={isMobile ? 'Back to inbox' : 'Close'}
              style={{
                height: 36,
                width: isTablet ? 36 : undefined,
                padding: isTablet ? 0 : '0 8px',
                borderRadius: 7,
                border: 'none',
                background: 'transparent',
                color: 'var(--fg-1)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                fontSize: 13,
                fontWeight: 500,
                flexShrink: 0,
              }}
            >
              {isTablet ? (
                <X size={16} />
              ) : (
                <>
                  <ChevronLeft size={16} />
                  <span>Back</span>
                </>
              )}
            </button>
            <div
              style={{
                minWidth: 0,
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                justifyContent: isTablet ? 'flex-start' : 'center',
              }}
            >
              <span
                className="mono"
                style={{
                  fontSize: 11.5,
                  color: 'var(--fg-3)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {isTablet
                  ? pr.repoNameWithOwner
                  : pr.repoNameWithOwner.split('/').pop() ?? pr.repoNameWithOwner}
              </span>
              <span
                className="mono"
                style={{
                  fontSize: 11.5,
                  color: 'var(--fg-1)',
                  fontWeight: 600,
                  flexShrink: 0,
                }}
              >
                #{pr.number}
              </span>
            </div>
            {navTotal > 1 && (
              <NavControls
                navIndex={navIndex}
                navTotal={navTotal}
                prevId={prevId}
                nextId={nextId}
                onNavigate={onNavigate}
                compact
              />
            )}
            <button
              type="button"
              onClick={() => setActionsOpen(true)}
              aria-label="More actions"
              style={{
                width: 34,
                height: 34,
                borderRadius: 7,
                border: 'none',
                background: 'transparent',
                color: 'var(--fg-1)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <MoreHorizontal size={16} />
            </button>
          </div>
        ) : (
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid var(--line-1)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--fg-3)' }}>
            {pr.repoNameWithOwner}
          </span>
          <span style={{ color: 'var(--fg-4)' }}>·</span>
          <span className="mono" style={{ fontSize: 11.5, color: 'var(--fg-2)' }}>
            #{pr.number}
          </span>
          <span style={{ flex: 1 }} />
          {navTotal > 1 && (
            <NavControls
              navIndex={navIndex}
              navTotal={navTotal}
              prevId={prevId}
              nextId={nextId}
              onNavigate={onNavigate}
            />
          )}
          {/* Diff view controls — only meaningful while reading code. */}
          {isDiff && (
            <>
              <div role="group" aria-label="Diff layout" style={{ display: 'flex', border: '1px solid var(--line-2)', borderRadius: 'var(--r-1)', overflow: 'hidden', flexShrink: 0 }}>
                {(['unified', 'split'] as const).map((view) => (
                  <button
                    key={view}
                    type="button"
                    aria-pressed={diffView === view}
                    onClick={() => setDiffView(view)}
                    style={{
                      padding: '4px 8px', border: 0, cursor: 'pointer', fontSize: 11,
                      background: diffView === view ? 'var(--bg-3)' : 'var(--bg-1)',
                      color: diffView === view ? 'var(--fg-0)' : 'var(--fg-3)',
                    }}
                  >
                    {view === 'unified' ? 'Unified' : 'Split'}
                  </button>
                ))}
              </div>
              <FontStepper size={fontSize} onAdjust={adjustFontSize} />
              <IconToggle
                on={!railOpen}
                onClick={toggleRail}
                label={railOpen ? 'Hide file rail ([)' : 'Show file rail ([)'}
              >
                <PanelLeft size={13} />
              </IconToggle>
              <span
                aria-hidden
                style={{ width: 1, height: 18, background: 'var(--line-2)' }}
              />
            </>
          )}
          <a
            href={pr.url}
            target="_blank"
            rel="noopener noreferrer"
            title="Open on GitHub"
            style={{
              height: 24,
              padding: '0 8px',
              borderRadius: 4,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              color: 'var(--fg-2)',
              fontSize: 11,
              textDecoration: 'none',
            }}
          >
            <ExternalLink size={12} />
            Open
          </a>
          <button
            onClick={toggleMaximized}
            aria-label={maximized ? 'Restore size' : 'Maximize'}
            aria-pressed={maximized}
            title={maximized ? 'Restore (⇧⌘F)' : 'Maximize (⇧⌘F)'}
            style={headerIconBtnStyle}
          >
            {maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          <button
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc)"
            style={headerIconBtnStyle}
          >
            <X size={14} />
          </button>
        </div>
        )}

        {/* Reading tabs collapse the ~200px info block to one line so the
            primary content keeps the modal's vertical space. */}
        {isReading && (
          isCompact ? (
            <CompactReadingStrip
              pr={pr}
              expanded={detailsExpanded}
              onToggle={() => setDetailsExpanded((v) => !v)}
            />
          ) : (
            <PRContextStrip
              pr={pr}
              expanded={detailsExpanded}
              onToggle={() => setDetailsExpanded((v) => !v)}
            />
          )
        )}
        {(!isCompact && (!isReading || detailsExpanded)) && (
          <PRInfoBlock pr={pr} mergeableTone={mergeableTone} />
        )}
        {isCompact && ((isTablet && !isReading) || (isReading && detailsExpanded)) && (
          <div
            className="scroll-zone"
            style={{
              maxHeight: isReading ? '45vh' : undefined,
              overflowY: isReading ? 'auto' : undefined,
              flexShrink: 0,
            }}
          >
            <PRInfoBlock pr={pr} mergeableTone={mergeableTone} isMobile={isMobile} />
          </div>
        )}

        <TabStrip
          activeTab={activeTab}
          onChange={setActiveTab}
          timelineCount={pr.timeline.length}
          commitCount={pr.commitCount}
          fileCount={pr.changedFiles}
          ciStatus={pr.ciStatus}
          isCompact={isCompact}
          isTablet={isTablet}
        />

        {conversation.isLoading && <div role="status" style={{ padding: 12, color: 'var(--fg-2)' }}>Loading conversation…</div>}
        {conversation.error && <ErrorBanner tone="err" title="Couldn't load conversation" body={(conversation.error.message.split(token || '\0').join(token ? redactToken(token) : ''))} actionLabel="Retry" onAction={() => void conversation.refetch()} />}
        {activeTab === 'timeline' && (
          <div
            id="pr-panel-timeline"
            role="tabpanel"
            aria-labelledby="pr-tab-timeline"
            style={{
              padding: isMobile ? 0 : '14px 18px',
              overflow: 'auto',
              flex: 1,
            }}
            className="scroll-zone"
          >
            {isMobile && (
              <PRInfoBlock pr={pr} mergeableTone={mergeableTone} isMobile />
            )}
            <div style={{ padding: isMobile ? '14px 14px 18px' : 0 }}>
              <SectionLabel>Timeline</SectionLabel>
              <Timeline events={pr.timeline} prUrl={pr.url} isMobile={isMobile} />

              <div style={{ height: 20 }} />

              <SectionLabel>Reviewers ({pr.reviewers.length})</SectionLabel>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {pr.reviewers.length === 0 && (
                  <div style={{ fontSize: 12, color: 'var(--fg-3)' }}>
                    No reviewers yet.
                  </div>
                )}
                {pr.reviewers.map((r, i) => {
                  const { c, b } =
                    r.state === 'changes'
                      ? { c: 'var(--err)', b: 'requested changes' }
                      : r.state === 'approved'
                        ? { c: 'var(--ok)', b: 'approved' }
                        : r.state === 'commented'
                          ? { c: 'var(--info)', b: 'commented' }
                          : r.state === 'requested'
                            ? { c: 'var(--fg-3)', b: 'review requested' }
                            : { c: 'var(--fg-3)', b: 'pending' };
                  return (
                    <div
                      key={`${r.login}-${i}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: isMobile ? '8px 10px' : '6px 10px',
                        borderRadius: isMobile ? 7 : 5,
                        border: isMobile ? '1px solid var(--line-1)' : 'none',
                        background: 'var(--bg-2)',
                      }}
                    >
                      <Avatar user={r} size={isMobile ? 20 : 18} />
                      <span
                        style={{ fontSize: 12, color: 'var(--fg-0)', fontWeight: 500 }}
                      >
                        @{r.login}
                      </span>
                      <span style={{ flex: 1 }} />
                      <span style={{ fontSize: 11, color: c }}>{b}</span>
                      <span
                        className="mono"
                        style={{
                          fontSize: 10.5,
                          color: 'var(--fg-3)',
                          minWidth: isMobile ? 48 : 60,
                          textAlign: 'right',
                        }}
                      >
                        {r.submittedAt
                          ? formatDistanceToNowStrict(new Date(r.submittedAt)) + ' ago'
                          : '—'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      {activeTab === 'checks' && (
        <div
          id="pr-panel-checks"
          role="tabpanel"
          aria-labelledby="pr-tab-checks"
          style={{ flex: 1, minHeight: 0, overflow: 'auto' }}
        >
          <PipelineChecks pr={pr} />
        </div>
      )}
      {activeTab === 'commits' && (
        <div
          id="pr-panel-commits"
          role="tabpanel"
          aria-labelledby="pr-tab-commits"
          style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
        >
          <Suspense fallback={<div style={{ padding: 20, color: 'var(--fg-2)', fontSize: 12 }}>Loading commits…</div>}>
            <CommitsTab pr={pr} active />
          </Suspense>
        </div>
      )}
      {activeTab === 'diff' && (
        <div
          id="pr-panel-diff"
          role="tabpanel"
          aria-labelledby="pr-tab-diff"
          style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
        >
          <Suspense fallback={<div style={{ padding: 20, color: 'var(--fg-2)', fontSize: 12 }}>Loading diff…</div>}>
            <DiffTab pr={pr} active />
          </Suspense>
        </div>
      )}

      {isCompact ? (
        <>
          <div
            className="safe-pb"
            style={{
              padding: '9px 12px',
              borderTop: '1px solid var(--line-2)',
              background: 'var(--bg-2)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexShrink: 0,
            }}
          >
            {!pr.isMerged ? (
              <button
                type="button"
                onClick={() => setReviewOpen(true)}
                style={{
                  flex: 1,
                  height: 40,
                  padding: '0 14px',
                  borderRadius: 8,
                  border: '1px solid var(--line-3)',
                  background: 'var(--bg-1)',
                  color: 'var(--fg-0)',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 7,
                }}
              >
                <MessageSquare size={14} aria-hidden />
                <span>
                  {pr.viewerIsAuthor ? 'Comment / Merge' : 'Review PR'}
                </span>
              </button>
            ) : (
              <span
                style={{
                  flex: 1,
                  fontSize: 12,
                  color: 'var(--fg-3)',
                  paddingLeft: 4,
                }}
              >
                Merged PR
              </span>
            )}
            <OpenOnGitHub url={pr.url} compact />
          </div>

          {reviewOpen && !pr.isMerged && (
            <div
              onClick={() => setReviewOpen(false)}
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 65,
                background: 'rgba(0, 0, 0, 0.55)',
                display: 'flex',
                alignItems: 'flex-end',
                justifyContent: 'center',
              }}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={`Submit review for #${pr.number}`}
                onClick={(e) => e.stopPropagation()}
                className="safe-pb-sheet"
                style={{
                  width: '100%',
                  maxWidth: 540,
                  background: 'var(--bg-1)',
                  borderTop: '1px solid var(--line-2)',
                  borderRadius: '16px 16px 0 0',
                  padding: '8px 14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  boxShadow: '0 -12px 40px rgba(0, 0, 0, 0.4)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  <span
                    style={{
                      width: 36,
                      height: 4,
                      borderRadius: 2,
                      background: 'var(--line-3)',
                    }}
                  />
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <strong style={{ fontSize: 14, color: 'var(--fg-0)' }}>
                    Submit review · #{pr.number}
                  </strong>
                  <button
                    type="button"
                    onClick={() => setReviewOpen(false)}
                    aria-label="Close review sheet"
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 6,
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--fg-2)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={15} />
                  </button>
                </div>
                <ReviewComposer
                  key={pr.id}
                  pr={pr}
                  armed={armedVerdict}
                  onArm={setArmedVerdict}
                  textareaRef={composerRef}
                  compact
                  isMobile={isMobile}
                  onSubmitted={() => setReviewOpen(false)}
                />
              </div>
            </div>
          )}

          {actionsOpen && (
            <OverflowActionsSheet
              pr={pr}
              onClose={() => setActionsOpen(false)}
            />
          )}
        </>
      ) : (
      <div
        style={{
          padding: isReading ? '8px 16px' : 10,
          borderTop: '1px solid var(--line-1)',
          background: 'var(--bg-2)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {composerOpen && (
          <ReviewComposer
            key={pr.id}
            pr={pr}
            armed={armedVerdict}
            onArm={setArmedVerdict}
            textareaRef={composerRef}
          />
        )}
        {isReading ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            {!pr.isMerged && (
              <button
                onClick={() => {
                  setReviewOpen((v) => !v);
                  if (!reviewOpen) {
                    requestAnimationFrame(() => composerRef.current?.focus());
                  }
                }}
                aria-expanded={reviewOpen}
                style={{
                  height: 30,
                  padding: '0 12px',
                  borderRadius: 6,
                  border: '1px solid var(--line-2)',
                  background: 'var(--bg-1)',
                  color: 'var(--fg-1)',
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: 500,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                }}
              >
                <MessageSquare size={12} aria-hidden />
                Review
                {reviewOpen ? (
                  <ChevronDown size={11} aria-hidden />
                ) : (
                  <ChevronUp size={11} aria-hidden />
                )}
              </button>
            )}
            {!pr.isMerged && <ReviewHint viewerIsAuthor={pr.viewerIsAuthor} />}
            <span style={{ flex: 1 }} />
            <OpenOnGitHub url={pr.url} />
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <OpenOnGitHub url={pr.url} />
            <RerunButton key={pr.id} pr={pr} />
            <DraftToggleButton key={`draft-${pr.id}`} pr={pr} />
            <span style={{ flex: 1 }} />
            <button
              onClick={onClose}
              style={{
                height: 30,
                padding: '0 10px',
                borderRadius: 6,
                border: '1px solid var(--line-2)',
                background: 'var(--bg-1)',
                color: 'var(--fg-1)',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              Close
            </button>
          </div>
        )}
      </div>
      )}
      </aside>
    </div>
  );
}

function OpenOnGitHub({ url, compact = false }: { url: string; compact?: boolean }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      style={{
        height: compact ? 40 : 30,
        padding: compact ? '0 14px' : '0 12px',
        borderRadius: compact ? 8 : 6,
        background: 'var(--accent)',
        color: 'var(--accent-fg)',
        fontSize: compact ? 13 : 12,
        fontWeight: 600,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7,
        textDecoration: 'none',
        flexShrink: 0,
      }}
    >
      <ExternalLink size={compact ? 13 : 12} />
      {compact ? 'GitHub' : 'Open on GitHub'}
    </a>
  );
}

/** Slim-footer keyboard hint. Approve / request-changes are dead keys on
 *  your own PR, so the hint shrinks to what actually works. */
function ReviewHint({ viewerIsAuthor }: { viewerIsAuthor: boolean }) {
  const keyStyle: React.CSSProperties = {
    color: 'var(--fg-1)',
    fontFamily: 'var(--font-mono)',
  };
  return (
    <span
      style={{
        fontSize: 11,
        color: 'var(--fg-3)',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      Press{' '}
      {!viewerIsAuthor && (
        <>
          <span style={keyStyle}>a</span> approve ·{' '}
          <span style={keyStyle}>⇧R</span> request changes ·{' '}
        </>
      )}
      <span style={keyStyle}>c</span> comment
    </span>
  );
}

const headerIconBtnStyle: React.CSSProperties = {
  height: 24,
  width: 24,
  borderRadius: 4,
  border: 'none',
  background: 'transparent',
  color: 'var(--fg-2)',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
};

/** The full ~200px PR summary. Always on Timeline; opt-in on reading tabs. */
function PRInfoBlock({
  pr,
  mergeableTone,
  isMobile = false,
}: {
  pr: DashboardPR;
  mergeableTone: keyof typeof TONE_STYLE;
  isMobile?: boolean;
}) {
  return (
    <div
      style={{
        padding: isMobile ? '14px 14px 12px' : '16px 18px 14px 18px',
        borderBottom: '1px solid var(--line-1)',
        background: 'var(--bg-1)',
      }}
    >
      <h2
        style={{
          margin: 0,
          fontSize: isMobile ? 15.5 : 16,
          fontWeight: 600,
          letterSpacing: '-0.015em',
          color: 'var(--fg-0)',
          lineHeight: 1.35,
        }}
      >
        {pr.title}
      </h2>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          marginTop: 10,
          flexWrap: 'wrap',
        }}
      >
        <Avatar user={pr.author} size={18} />
        <span style={{ fontSize: 12, color: 'var(--fg-1)' }}>
          <span style={{ fontWeight: 500 }}>@{pr.author.login}</span>
          <span style={{ color: 'var(--fg-3)' }}> opened </span>
          <span className="mono" style={{ color: 'var(--fg-1)' }}>
            {formatDistanceToNowStrict(new Date(pr.createdAt), { addSuffix: true })}
          </span>
        </span>
        {pr.isDraft && <DraftChip />}
      </div>

      <BranchLine head={pr.headRefName} base={pr.baseRefName} />

      <PRUrlLine pr={pr} />

      {pr.labels.length > 0 && (
        <div style={{ marginTop: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {pr.labels.map((l, i) => (
            <LabelPill key={`${l.name}-${i}`} label={l} />
          ))}
        </div>
      )}

      <div
        style={{
          marginTop: isMobile ? 12 : 14,
          display: 'grid',
          gridTemplateColumns: isMobile
            ? 'repeat(2, 1fr)'
            : pr.greptile
              ? 'repeat(4, 1fr)'
              : 'repeat(3, 1fr)',
          gap: 8,
        }}
      >
        <StatusCard
          label="Approval"
          tone={approvalTone(pr)}
          value={approvalValue(pr)}
          sub={
            pr.reviewers[0]
              ? `latest: @${pr.reviewers[0].login}`
              : 'no reviews yet'
          }
        />
        <StatusCard label="CI" tone={ciTone(pr)} value={ciValue(pr)} sub="" />
        <StatusCard
          label="Mergeable"
          tone={mergeableTone}
          value={mergeableValue(pr)}
          sub={
            !pr.isMerged && pr.mergeable === 'CONFLICTING'
              ? `Merge conflicts with ${pr.baseRefName}. Resolve conflicts before merging.`
              : ''
          }
        />
        {pr.greptile && (
          <Tooltip
            style={{ display: 'flex', minWidth: 0 }}
            content={<GreptileTooltip pr={pr} greptile={pr.greptile} />}
          >
            <StatusCard
              label="Greptile"
              tone={greptileTone(pr.greptile.score)}
              value={
                <span
                  aria-label={`Greptile confidence ${pr.greptile.score} out of 5`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <GreptileConfidenceMeter
                    score={pr.greptile.score}
                    color={greptileBarColor(pr.greptile.score)}
                  />
                  <span className="mono num">{pr.greptile.score}/5</span>
                </span>
              }
              sub={
                isGreptileOutdated(pr.greptile, pr.headSha)
                  ? [pr.greptile.impact, 'outdated commit']
                      .filter(Boolean)
                      .join(' · ')
                  : pr.greptile.impact ?? ''
              }
            />
          </Tooltip>
        )}
      </div>

      {/* File stats strip — matches design's slim mono row. */}
      <div
        style={{
          marginTop: 12,
          display: 'flex',
          gap: isMobile ? '6px 14px' : 16,
          flexWrap: isMobile ? 'wrap' : 'nowrap',
          alignItems: 'center',
          fontSize: 11.5,
          color: 'var(--fg-2)',
          fontFamily: 'var(--font-mono)',
        }}
      >
        <span>
          {pr.changedFiles} {pr.changedFiles === 1 ? 'file' : 'files'}
        </span>
        <span style={{ color: 'var(--ok)' }}>+{pr.additions}</span>
        <span style={{ color: 'var(--err)' }}>−{pr.deletions}</span>
        <span style={{ flex: 1 }} />
        <span>
          {pr.commitCount} {pr.commitCount === 1 ? 'commit' : 'commits'}
        </span>
        <span>
          {pr.reviewers.length}{' '}
          {pr.reviewers.length === 1 ? 'reviewer' : 'reviewers'}
        </span>
      </div>
    </div>
  );
}

// Status derivations shared by the full info block's cards and the
// context strip's dots, so the two can never disagree.
function approvalTone(pr: DashboardPR): keyof typeof TONE_STYLE {
  return pr.approvalState === 'approved'
    ? 'ok'
    : pr.approvalState === 'changes'
      ? 'err'
      : 'warn';
}

function approvalValue(pr: DashboardPR): string {
  if (pr.approvalState === 'changes') return 'Changes requested';
  const denom = Math.max(pr.reviewerCount, pr.approvalCount);
  if (pr.approvalState === 'approved') {
    return `${pr.approvalCount}/${denom} approved`;
  }
  return `${pr.approvalCount}/${denom || '—'} approvals`;
}

/** Terse enough for the one-line strip. */
function approvalShort(pr: DashboardPR): string {
  if (pr.approvalState === 'changes') return 'Changes';
  const denom = Math.max(pr.reviewerCount, pr.approvalCount);
  if (pr.approvalState === 'approved') return 'Approved';
  return `${pr.approvalCount}/${denom || '—'}`;
}

function ciTone(pr: DashboardPR): keyof typeof TONE_STYLE {
  return pr.ciStatus === 'success'
    ? 'ok'
    : pr.ciStatus === 'failure'
      ? 'err'
      : pr.ciStatus === 'pending'
        ? 'warn'
        : 'neutral';
}

function ciValue(pr: DashboardPR): string {
  if (pr.isMerged && pr.ciStatus === 'none') return 'See Checks';
  return pr.ciStatus === 'success'
    ? 'Passing'
    : pr.ciStatus === 'failure'
      ? 'Failing'
      : pr.ciStatus === 'pending'
        ? 'Running'
        : 'No checks';
}

function mergeableValue(pr: DashboardPR): string {
  if (pr.isMerged) return 'Merged';
  return pr.mergeable === 'MERGEABLE'
    ? 'Clean'
    : pr.mergeable === 'CONFLICTING'
      ? 'Conflicts'
      : 'Unknown';
}

function greptileTone(score: number): keyof typeof TONE_STYLE {
  if (score >= 5) return 'ok';
  if (score === 4) return 'neutral';
  if (score === 3) return 'warn';
  return 'err';
}

/** Compact single-line reading context strip for mobile/tablet. */
function CompactReadingStrip({
  pr,
  expanded,
  onToggle,
}: {
  pr: DashboardPR;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      title={expanded ? 'Hide full PR details' : 'Show full PR details'}
      style={{
        padding: '8px 14px',
        border: 'none',
        borderBottom: '1px solid var(--line-1)',
        background: 'var(--bg-2)',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        minWidth: 0,
        width: '100%',
        textAlign: 'left',
        cursor: 'pointer',
        color: 'inherit',
        flexShrink: 0,
      }}
    >
      <Avatar user={pr.author} size={18} />
      <span
        style={{
          fontSize: 12.5,
          fontWeight: 600,
          color: 'var(--fg-0)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          minWidth: 0,
          flex: 1,
        }}
      >
        {pr.title}
      </span>
      <span className="mono" style={{ fontSize: 11, color: 'var(--ok)', flexShrink: 0 }}>
        +{pr.additions}
      </span>
      <span className="mono" style={{ fontSize: 11, color: 'var(--err)', flexShrink: 0 }}>
        −{pr.deletions}
      </span>
      <span style={{ color: 'var(--fg-3)', display: 'inline-flex', flexShrink: 0 }}>
        {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </span>
    </button>
  );
}

/** One-line replacement for the info block while a reading tab is up. */
function PRContextStrip({
  pr,
  expanded,
  onToggle,
}: {
  pr: DashboardPR;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      style={{
        padding: '9px 16px',
        borderBottom: '1px solid var(--line-1)',
        background: 'var(--bg-1)',
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        minWidth: 0,
      }}
    >
      <Avatar user={pr.author} size={18} />
      <span
        title={pr.title}
        style={{
          fontSize: 13,
          fontWeight: 600,
          color: 'var(--fg-0)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          minWidth: 0,
          maxWidth: 340,
        }}
      >
        {pr.title}
      </span>
      <span
        className="mono"
        style={{ fontSize: 11, color: 'var(--fg-3)', flexShrink: 0 }}
      >
        {pr.headRefName} → {pr.baseRefName}
      </span>
      <span style={{ flexShrink: 0, display: 'inline-flex', gap: 12 }}>
        <span className="mono" style={{ fontSize: 11.5, color: 'var(--ok)' }}>
          +{pr.additions}
        </span>
        <span className="mono" style={{ fontSize: 11.5, color: 'var(--err)' }}>
          −{pr.deletions}
        </span>
      </span>
      <span
        aria-hidden
        style={{
          width: 1,
          height: 16,
          background: 'var(--line-2)',
          flexShrink: 0,
        }}
      />
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 14,
          flexShrink: 0,
        }}
      >
        <StatusDot tone={approvalTone(pr)} label={approvalShort(pr)} />
        <StatusDot tone={ciTone(pr)} label={ciValue(pr)} />
        <StatusDot
          tone={
            pr.mergeable === 'MERGEABLE'
              ? 'ok'
              : pr.mergeable === 'CONFLICTING'
                ? 'err'
                : 'warn'
          }
          label={mergeableValue(pr)}
        />
        {pr.greptile && (
          <Tooltip content={<GreptileTooltip pr={pr} greptile={pr.greptile} />}>
            <GreptileConfidenceChip score={pr.greptile.score} />
          </Tooltip>
        )}
      </span>
      <span style={{ flex: 1 }} />
      <button
        onClick={onToggle}
        aria-expanded={expanded}
        title={expanded ? 'Hide full PR details' : 'Show full PR details'}
        style={{
          height: 24,
          padding: '0 8px',
          borderRadius: 5,
          border: '1px solid var(--line-2)',
          background: 'var(--bg-2)',
          color: 'var(--fg-2)',
          cursor: 'pointer',
          fontSize: 11,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          flexShrink: 0,
        }}
      >
        Details
        {expanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
      </button>
    </div>
  );
}

function StatusDot({
  tone,
  label,
}: {
  tone: keyof typeof TONE_STYLE;
  label: string;
}) {
  const t = TONE_STYLE[tone];
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
      <span
        aria-hidden
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: t.c,
          boxShadow: `0 0 0 3px ${t.b}`,
          flexShrink: 0,
        }}
      />
      <span style={{ fontSize: 11.5, color: t.c, fontWeight: 500 }}>
        {label}
      </span>
    </span>
  );
}

/** `A− 13 A+` segmented control for the diff type size. */
function FontStepper({
  size,
  onAdjust,
}: {
  size: number;
  onAdjust: (delta: number) => void;
}) {
  const atMin = size <= DIFF_FONT_MIN;
  const atMax = size >= DIFF_FONT_MAX;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        height: 24,
        borderRadius: 5,
        border: '1px solid var(--line-2)',
        background: 'var(--bg-2)',
        overflow: 'hidden',
      }}
    >
      <button
        onClick={() => onAdjust(-1)}
        disabled={atMin}
        title="Smaller diff type (−)"
        aria-label="Decrease diff font size"
        style={stepBtnStyle(atMin)}
      >
        A<span style={{ fontSize: 8 }}>−</span>
      </button>
      <span
        className="mono num"
        aria-live="polite"
        style={{
          fontSize: 10.5,
          color: 'var(--fg-2)',
          padding: '0 6px',
          borderLeft: '1px solid var(--line-1)',
          borderRight: '1px solid var(--line-1)',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {size}
      </span>
      <button
        onClick={() => onAdjust(1)}
        disabled={atMax}
        title="Bigger diff type (+)"
        aria-label="Increase diff font size"
        style={stepBtnStyle(atMax)}
      >
        A<span style={{ fontSize: 11 }}>+</span>
      </button>
    </span>
  );
}

function stepBtnStyle(disabled: boolean): React.CSSProperties {
  return {
    height: 22,
    padding: '0 7px',
    border: 'none',
    background: 'transparent',
    color: 'var(--fg-1)',
    cursor: disabled ? 'default' : 'pointer',
    opacity: disabled ? 0.4 : 1,
    fontSize: 11,
    fontWeight: 600,
    display: 'inline-flex',
    alignItems: 'baseline',
    gap: 1,
    fontFamily: 'var(--font-sans)',
  };
}

function IconToggle({
  on,
  onClick,
  label,
  children,
}: {
  on: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={on}
      style={{
        height: 24,
        width: 26,
        borderRadius: 5,
        border: `1px solid ${on ? 'var(--accent)' : 'var(--line-2)'}`,
        background: on ? 'var(--accent)' : 'var(--bg-2)',
        color: on ? 'var(--accent-fg)' : 'var(--fg-2)',
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {children}
    </button>
  );
}

function BranchLine({ head, base }: { head: string; base: string }) {
  return (
    <div
      style={{
        marginTop: 8,
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 11.5,
        color: 'var(--fg-3)',
        fontFamily: 'var(--font-mono)',
        minWidth: 0,
      }}
    >
      <CopyableBranch name={head} />
      <span aria-hidden style={{ color: 'var(--fg-4)' }}>
        →
      </span>
      <span
        style={{
          color: 'var(--fg-2)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {base}
      </span>
    </div>
  );
}

function PRUrlLine({ pr }: { pr: DashboardPR }) {
  const { url, jiraTicketKey } = pr;
  const sandbox = sandboxUrl(pr);
  const [copied, setCopied] = useState<'github' | 'jira' | null>(null);
  const jiraUrl = jiraTicketKey ? jiraTicketUrl(jiraTicketKey) : null;

  async function copy(value: string, target: 'github' | 'jira') {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(target);
      window.setTimeout(
        () => setCopied((current) => (current === target ? null : current)),
        1200
      );
    } catch {
      /* ignore — clipboard may be blocked in some contexts */
    }
  }

  return (
    <div
      style={{
        marginTop: 4,
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        flexWrap: 'wrap',
        fontSize: 11.5,
        fontFamily: 'var(--font-mono)',
        minWidth: 0,
      }}
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          minWidth: 0,
        }}
      >
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          title={url}
          style={{
            color: 'var(--accent)',
            textDecoration: 'none',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            minWidth: 0,
          }}
        >
          {url.replace(/^https?:\/\//, '')}
        </a>
        <LinkCopyButton
          copied={copied === 'github'}
          label="PR URL"
          onClick={() => void copy(url, 'github')}
        />
      </span>

      {jiraTicketKey && jiraUrl && (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            flexShrink: 0,
          }}
        >
          <span aria-hidden="true" style={{ color: 'var(--fg-3)' }}>
            ·
          </span>
          <a
            href={jiraUrl}
            target="_blank"
            rel="noreferrer"
            title={jiraUrl}
            style={{
              color: 'var(--accent)',
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            Jira: {jiraTicketKey}
            <ExternalLink size={10} aria-hidden="true" />
          </a>
          <LinkCopyButton
            copied={copied === 'jira'}
            label="Jira URL"
            onClick={() => void copy(jiraUrl, 'jira')}
          />
        </span>
      )}

      {sandbox && <SandboxLink pr={pr} url={sandbox} />}
    </div>
  );
}

const SANDBOX_STATUS_STYLE: Record<
  SandboxStatus['kind'],
  { color: string; label: string; inline: string | null }
> = {
  'not-deployed': { color: 'var(--fg-3)', label: 'Not deployed', inline: null },
  deploying: { color: 'var(--warn)', label: 'Deploying', inline: 'Deploying' },
  live: { color: 'var(--ok)', label: 'Live', inline: null },
  stopped: {
    color: 'var(--fg-3)',
    label: 'Stopped (nightly 7pm PT shutdown); push or re-run CI',
    inline: 'Stopped',
  },
  failed: { color: 'var(--err)', label: 'Deploy failed', inline: 'Deploy failed' },
};

function sandboxStatusLabel(status: SandboxStatus): string {
  if (status.kind === 'deploying' && status.minutesLeft !== null)
    return `Deploying · ~${status.minutesLeft}m`;
  return SANDBOX_STATUS_STYLE[status.kind].label;
}

/** Only mounted for Kritik PRs, so other repos never fetch CI jobs for this. */
function SandboxLink({ pr, url }: { pr: DashboardPR; url: string }) {
  const [copied, setCopied] = useState(false);
  const pipeline = usePipeline(pr, true);
  const status = sandboxStatus(pipeline.data);
  const style = status ? SANDBOX_STATUS_STYLE[status.kind] : null;
  const label = status ? sandboxStatusLabel(status) : null;
  const title = label
    ? `${label} — estimated from the deploy-to-sandbox CI job`
    : undefined;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      /* ignore — clipboard may be blocked in some contexts */
    }
  }

  const dot = style && (
    <span
      aria-hidden="true"
      style={{
        width: 6,
        height: 6,
        borderRadius: '50%',
        background: style.color,
        flexShrink: 0,
      }}
    />
  );

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        flexShrink: 0,
      }}
    >
      <span aria-hidden="true" style={{ color: 'var(--fg-3)' }}>
        ·
      </span>
      {status?.kind === 'failed' ? (
        <a
          href={status.jobUrl}
          target="_blank"
          rel="noreferrer"
          title={title}
          aria-label="Open the failed deploy-to-sandbox job"
          style={{ display: 'inline-flex' }}
        >
          {dot}
        </a>
      ) : (
        dot && (
          <span title={title} style={{ display: 'inline-flex' }}>
            {dot}
          </span>
        )
      )}
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        title={title ? `${url}\n${title}` : url}
        style={{
          color: 'var(--accent)',
          textDecoration: 'none',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
        }}
      >
        Sandbox
        <ExternalLink size={10} aria-hidden="true" />
      </a>
      {status && style?.inline && (
        <span title={title} style={{ color: 'var(--fg-3)' }}>
          {status.kind === 'deploying' ? label : style.inline}
        </span>
      )}
      <LinkCopyButton copied={copied} label="Sandbox URL" onClick={() => void copy()} />
    </span>
  );
}

function LinkCopyButton({
  copied,
  label,
  onClick,
}: {
  copied: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={copied ? 'Copied' : `Copy ${label}`}
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      style={{
        width: 20,
        height: 20,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: 'none',
        borderRadius: 4,
        background: 'transparent',
        color: copied ? 'var(--ok)' : 'var(--fg-3)',
        cursor: 'pointer',
        flexShrink: 0,
      }}
    >
      {copied ? <Check size={11} /> : <Copy size={11} />}
    </button>
  );
}

function CopyableBranch({ name }: { name: string }) {
  const [copied, setCopied] = useState(false);
  const command = `git checkout ${name}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      /* ignore — clipboard may be blocked in some contexts */
    }
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        minWidth: 0,
      }}
    >
      <span
        style={{
          color: 'var(--fg-1)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
        title={name}
      >
        {name}
      </span>
      <button
        type="button"
        onClick={copy}
        title={copied ? 'Copied' : `Copy "${command}"`}
        aria-label={copied ? 'Copied' : `Copy ${command}`}
        style={{
          width: 20,
          height: 20,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: 'none',
          borderRadius: 4,
          background: 'transparent',
          color: copied ? 'var(--ok)' : 'var(--fg-3)',
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        {copied ? <Check size={11} /> : <Copy size={11} />}
      </button>
    </span>
  );
}

function NavControls({
  navIndex,
  navTotal,
  prevId,
  nextId,
  onNavigate,
  compact = false,
}: {
  navIndex: number;
  navTotal: number;
  prevId: string | null;
  nextId: string | null;
  onNavigate: (id: string) => void;
  compact?: boolean;
}) {
  // Counter is `index + 1 / total`. When the selected PR has fallen
  // out of the nav list (rare — e.g. the bucket it was in just got
  // collapsed, or filters changed), index is -1; show "—" instead of
  // a misleading 0.
  const label =
    navIndex >= 0
      ? `${navIndex + 1}/${navTotal}`
      : `—/${navTotal}`;
  const prevDisabled = !prevId;
  const nextDisabled = !nextId;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: compact ? 1 : 2,
        marginRight: compact ? 0 : 4,
        flexShrink: 0,
      }}
    >
      <button
        onClick={() => prevId && onNavigate(prevId)}
        disabled={prevDisabled}
        title="Previous PR (k or ←)"
        aria-label="Previous PR"
        style={navBtnStyle(prevDisabled, compact)}
      >
        <ChevronLeft size={compact ? 16 : 14} />
      </button>
      <span
        className="mono num"
        style={{
          fontSize: 11,
          color: 'var(--fg-3)',
          minWidth: compact ? 30 : 44,
          textAlign: 'center',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {label}
      </span>
      <button
        onClick={() => nextId && onNavigate(nextId)}
        disabled={nextDisabled}
        title="Next PR (j or →)"
        aria-label="Next PR"
        style={navBtnStyle(nextDisabled, compact)}
      >
        <ChevronRight size={compact ? 16 : 14} />
      </button>
    </span>
  );
}

function navBtnStyle(disabled: boolean, compact = false): React.CSSProperties {
  return {
    height: compact ? 34 : 24,
    width: compact ? 32 : 24,
    border: 'none',
    borderRadius: compact ? 6 : 4,
    background: 'transparent',
    color: disabled ? 'var(--fg-4)' : 'var(--fg-2)',
    cursor: disabled ? 'default' : 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
  };
}

function TabStrip({
  activeTab,
  onChange,
  timelineCount,
  commitCount,
  fileCount,
  ciStatus,
  isCompact = false,
  isTablet = false,
}: {
  activeTab: DrawerTab;
  onChange: (tab: DrawerTab) => void;
  timelineCount: number;
  commitCount: number;
  fileCount: number;
  ciStatus: DashboardPR['ciStatus'];
  isCompact?: boolean;
  isTablet?: boolean;
}) {
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>): void {
    const current = DRAWER_TABS.indexOf(activeTab);
    let next: DrawerTab | null = null;
    if (e.key === 'ArrowRight') {
      next = DRAWER_TABS[(current + 1) % DRAWER_TABS.length]!;
    } else if (e.key === 'ArrowLeft') {
      next = DRAWER_TABS[(current - 1 + DRAWER_TABS.length) % DRAWER_TABS.length]!;
    } else if (e.key === 'Home') {
      next = DRAWER_TABS[0]!;
    } else if (e.key === 'End') {
      next = DRAWER_TABS.at(-1)!;
    }
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(next);
    requestAnimationFrame(() => document.getElementById(`pr-tab-${next}`)?.focus());
  }

  return (
    <div
      role="tablist"
      aria-label="Pull request details"
      onKeyDown={onKeyDown}
      className={isCompact ? 'no-scrollbar' : undefined}
      style={{
        padding: isCompact ? (isTablet ? '0 14px' : '0 6px') : '0 14px',
        display: 'flex',
        gap: 0,
        borderBottom: '1px solid var(--line-2)',
        background: 'var(--bg-1)',
        overflowX: isCompact ? 'auto' : undefined,
        flexShrink: 0,
      }}
    >
      <TabButton
        tab="timeline"
        label="Timeline"
        count={timelineCount}
        active={activeTab === 'timeline'}
        onClick={() => onChange('timeline')}
        isCompact={isCompact}
        isTablet={isTablet}
      />
      <TabButton
        tab="commits"
        label="Commits"
        count={commitCount}
        active={activeTab === 'commits'}
        onClick={() => onChange('commits')}
        isCompact={isCompact}
        isTablet={isTablet}
      />
      <TabButton
        tab="diff"
        label="Diff"
        count={fileCount}
        active={activeTab === 'diff'}
        onClick={() => onChange('diff')}
        isCompact={isCompact}
        isTablet={isTablet}
      />
      <TabButton
        tab="checks"
        label="Checks"
        count={null}
        ciStatus={ciStatus}
        active={activeTab === 'checks'}
        onClick={() => onChange('checks')}
        isCompact={isCompact}
        isTablet={isTablet}
      />
    </div>
  );
}

const TAB_CI_DOT: Record<Exclude<DashboardPR['ciStatus'], 'none'>, string> = {
  success: 'var(--ok)',
  failure: 'var(--err)',
  pending: 'var(--warn)',
};

function TabButton({
  tab,
  label,
  count,
  ciStatus,
  active,
  onClick,
  isCompact = false,
  isTablet = false,
}: {
  tab: DrawerTab;
  label: string;
  count: number | null;
  ciStatus?: DashboardPR['ciStatus'];
  active: boolean;
  onClick: () => void;
  isCompact?: boolean;
  isTablet?: boolean;
}) {
  return (
    <button
      id={`pr-tab-${tab}`}
      role="tab"
      aria-selected={active}
      aria-controls={`pr-panel-${tab}`}
      tabIndex={active ? 0 : -1}
      onClick={onClick}
      style={{
        height: isCompact ? 40 : 36,
        padding: isCompact ? (isTablet ? '0 14px' : '0 11px') : '0 12px',
        border: 'none',
        background: 'transparent',
        color: active ? 'var(--fg-0)' : 'var(--fg-2)',
        fontSize: isCompact ? 12.5 : 12,
        fontWeight: active ? 600 : 500,
        cursor: 'pointer',
        fontFamily: 'var(--font-sans)',
        borderBottom: active
          ? '2px solid var(--accent)'
          : '2px solid transparent',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        marginBottom: -1,
        whiteSpace: 'nowrap',
        flexShrink: 0,
      }}
    >
      {label}
      {ciStatus && ciStatus !== 'none' && (
        <span
          aria-hidden="true"
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: TAB_CI_DOT[ciStatus],
            animation:
              ciStatus === 'pending' ? 'pulse 1.6s ease-in-out infinite' : 'none',
          }}
        />
      )}
      {count != null && (
        <span
          className="mono"
          style={{
            fontSize: 10,
            color: active ? 'var(--fg-1)' : 'var(--fg-3)',
            padding: '1px 5px',
            borderRadius: 3,
            background: active ? 'var(--bg-3)' : 'var(--bg-2)',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {count}
        </span>
      )}
    </button>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontSize: 10,
        color: 'var(--fg-3)',
        textTransform: 'uppercase',
        letterSpacing: '0.08em',
        fontWeight: 600,
        marginBottom: 8,
      }}
    >
      {children}
    </div>
  );
}

function StatusCard({
  label,
  tone,
  value,
  sub,
}: {
  label: string;
  tone: keyof typeof TONE_STYLE;
  value: ReactNode;
  sub: string;
}) {
  const t = TONE_STYLE[tone];
  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        padding: '8px 10px',
        border: `1px solid ${t.bd}`,
        background: t.b,
        borderRadius: 6,
      }}
    >
      <div
        style={{
          fontSize: 10,
          color: 'var(--fg-2)',
          fontWeight: 600,
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: 12,
          color: t.c,
          fontWeight: 600,
          marginTop: 2,
        }}
      >
        {value}
      </div>
      {sub && (
        <div
          style={{
            fontSize: 10.5,
            color: 'var(--fg-3)',
            marginTop: 2,
            fontFamily: 'var(--font-mono)',
          }}
        >
          {sub}
        </div>
      )}
    </div>
  );
}

function Timeline({
  events,
  prUrl,
  isMobile = false,
}: {
  events: TimelineEvent[];
  prUrl: string;
  isMobile?: boolean;
}) {
  if (events.length === 0) {
    return (
      <div style={{ fontSize: 12, color: 'var(--fg-3)' }}>
        No activity yet.
      </div>
    );
  }
  return (
    <div style={{ position: 'relative' }}>
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: isMobile ? 5.5 : 11,
          top: 8,
          bottom: 8,
          width: 1,
          background: 'var(--line-2)',
        }}
      />
      {events.map((e) => (
        <TimelineItem key={e.id} event={e} prUrl={prUrl} isMobile={isMobile} />
      ))}
    </div>
  );
}

const EVENT_META: Record<
  TimelineEvent['kind'],
  { dot: string; verb: string }
> = {
  opened: { dot: 'var(--fg-3)', verb: 'opened this PR' },
  'review-approved': { dot: 'var(--ok)', verb: 'approved' },
  'review-changes': { dot: 'var(--err)', verb: 'requested changes' },
  'review-comment': { dot: 'var(--info)', verb: 'reviewed' },
  'inline-comment': { dot: 'var(--info)', verb: 'commented on' },
  comment: { dot: 'var(--info)', verb: 'commented' },
};

function TimelineItem({
  event,
  prUrl,
  isMobile = false,
}: {
  event: TimelineEvent;
  prUrl: string;
  isMobile?: boolean;
}) {
  const meta = EVENT_META[event.kind];
  const when = (() => {
    try {
      return formatDistanceToNowStrict(new Date(event.at)) + ' ago';
    } catch {
      return '';
    }
  })();
  const locationLabel =
    event.kind === 'inline-comment' && event.path
      ? `${event.path}${event.line != null ? `:${event.line}` : ''}`
      : null;
  return (
    <div style={{ position: 'relative', paddingLeft: isMobile ? 24 : 30, marginBottom: 12 }}>
      <div
        aria-hidden
        style={{
          position: 'absolute',
          left: isMobile ? 0 : 4,
          top: 4,
          width: isMobile ? 12 : 14,
          height: isMobile ? 12 : 14,
          borderRadius: '50%',
          background: 'var(--bg-1)',
          border: `2px solid ${meta.dot}`,
        }}
      />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          flexWrap: isMobile ? 'wrap' : 'nowrap',
          fontSize: 12,
          minWidth: 0,
        }}
      >
        <Avatar user={event.author} size={16} />
        <span
          style={{
            color: 'var(--fg-0)',
            fontWeight: 500,
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          @{event.author.login}
        </span>
        <span
          style={{
            color: 'var(--fg-2)',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {meta.verb}
        </span>
        {locationLabel && !isMobile && (
          <span
            className="mono"
            style={{
              color: 'var(--fg-1)',
              fontSize: 11,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
              flexShrink: 1,
            }}
            title={locationLabel}
          >
            {locationLabel}
          </span>
        )}
        <span style={{ flex: 1 }} />
        <span
          className="mono"
          style={{
            color: 'var(--fg-3)',
            fontSize: 10.5,
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
          title={event.at}
        >
          {when}
        </span>
      </div>
      {locationLabel && isMobile && (
        <div
          className="mono"
          style={{
            marginTop: 3,
            color: 'var(--accent)',
            fontSize: 10.5,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={locationLabel}
        >
          {locationLabel}
        </div>
      )}
      <CommentBody event={event} prUrl={prUrl} timeline />
    </div>
  );
}

/**
 * Re-run the PR's Actions pipeline for its head SHA — failed jobs only
 * or the whole pipeline (e.g. to revive nightly-torn-down branch sandboxes).
 * Disabled while checks are running (GitHub 403s re-run of unfinished runs).
 */
function RerunButton({ pr }: { pr: DashboardPR }) {
  const token = useUIStore((s) => s.token);
  const mutation = useRerunPipeline();
  const [lastMode, setLastMode] = useState<RerunMode>('all');

  // Merged PRs are historical; their sandbox is gone for good and the
  // runs are likely past the 30-day re-run window anyway.
  if (pr.isMerged) return null;

  const running = pr.ciStatus === 'pending';
  const hasFailed = pr.ciStatus === 'failure';
  const disabled = running || mutation.isPending;
  const disabledReason =
    'Checks are already running — GitHub cannot re-run unfinished workflows';

  const errorMessage = formatRerunError(mutation.error, token);

  const statusText = errorMessage
    ? errorMessage
    : mutation.isSuccess
      ? mutation.data.started > 0
        ? lastMode === 'failed'
          ? `Re-running failed jobs (${mutation.data.started} ${mutation.data.started === 1 ? 'workflow' : 'workflows'})`
          : `Re-run started (${mutation.data.started} ${mutation.data.started === 1 ? 'workflow' : 'workflows'})`
        : 'Pipeline already running'
      : null;

  return (
    <>
      <RerunSplitButton
        hasFailed={hasFailed}
        disabled={disabled}
        pending={mutation.isPending}
        disabledReason={disabledReason}
        allLabel="Re-run CI"
        allTitle="Re-run all workflows for the latest commit (e.g. to redeploy the branch sandbox)"
        failedTitle="Re-run failed jobs (and their dependents) for the latest commit"
        placement="up"
        align="left"
        onRerun={(mode) => {
          setLastMode(mode);
          mutation.mutate({
            repoNameWithOwner: pr.repoNameWithOwner,
            headSha: pr.headSha,
            mode,
          });
        }}
      />
      {statusText && (
        <span
          role={errorMessage ? 'alert' : 'status'}
          style={{
            fontSize: 11,
            color: errorMessage ? 'var(--err)' : 'var(--ok)',
            lineHeight: 1.4,
            maxWidth: 360,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={statusText}
        >
          {statusText}
        </span>
      )}
    </>
  );
}

function DraftToggleButton({ pr }: { pr: DashboardPR }) {
  const token = useUIStore((s) => s.token);
  const mutation = useSetDraftState();

  // Draft state is meaningless once merged, and GitHub only lets the
  // author (or someone with write access) change it. Perch is a
  // single-user inbox, so we gate on authorship and never render a
  // button that is guaranteed to 403.
  if (pr.isMerged || !pr.viewerIsAuthor) return null;

  const toDraft = !pr.isDraft;
  const enabled = !mutation.isPending;
  const title = toDraft
    ? 'Convert back to a draft — GitHub dismisses the PR’s pending review requests'
    : 'Mark ready for review — reviewers get requested and the PR leaves draft state';

  const errorMessage = (() => {
    if (!mutation.error) return null;
    let msg = mutation.error.message;
    if (token) msg = msg.split(token).join(redactToken(token));
    if (/permission|forbidden|403|not authorized|scope|resource not accessible/i.test(msg)) {
      return `${msg} — your token may lack write access. Changing draft state needs the "repo" scope (classic) or "Pull requests: Read and write" (fine-grained).`;
    }
    return msg;
  })();

  return (
    <>
      <button
        type="button"
        onClick={() => mutation.mutate({ pullRequestId: pr.id, draft: toDraft })}
        disabled={!enabled}
        title={title}
        style={{
          height: 30,
          padding: '0 12px',
          borderRadius: 6,
          border: '1px solid var(--line-2)',
          background: 'var(--bg-1)',
          color: 'var(--fg-1)',
          fontSize: 12,
          fontWeight: 600,
          cursor: enabled ? 'pointer' : 'not-allowed',
          opacity: enabled ? 1 : 0.45,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        {mutation.isPending ? (
          <Loader2 size={12} className="spin" aria-hidden />
        ) : toDraft ? (
          <PenLine size={12} aria-hidden />
        ) : (
          <Send size={12} aria-hidden />
        )}
        {toDraft ? 'Mark as Draft' : 'Mark as Ready'}
      </button>
      {errorMessage && (
        <span
          role="alert"
          style={{
            fontSize: 11,
            color: 'var(--err)',
            lineHeight: 1.4,
            maxWidth: 360,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
          title={errorMessage}
        >
          {errorMessage}
        </span>
      )}
    </>
  );
}

const VERDICTS: { event: ReviewEvent; label: string; tone: 'ok' | 'err' | 'neutral' }[] = [
  { event: 'APPROVE', label: 'Approve', tone: 'ok' },
  { event: 'REQUEST_CHANGES', label: 'Request changes', tone: 'err' },
  { event: 'COMMENT', label: 'Comment', tone: 'neutral' },
];

function OverflowActionsSheet({
  pr,
  onClose,
}: {
  pr: DashboardPR;
  onClose: () => void;
}) {
  const token = useUIStore((s) => s.token);
  const rerunMutation = useRerunPipeline();
  const draftMutation = useSetDraftState();
  const [copiedTarget, setCopiedTarget] = useState<'branch' | 'url' | null>(null);
  const [lastMode, setLastMode] = useState<RerunMode>('all');

  const running = pr.ciStatus === 'pending';
  const hasFailed = pr.ciStatus === 'failure';
  const rerunError = formatRerunError(rerunMutation.error, token);
  const draftError = (() => {
    if (!draftMutation.error) return null;
    let msg = draftMutation.error.message;
    if (token) msg = msg.split(token).join(redactToken(token));
    return msg;
  })();

  const statusText = rerunError
    ? rerunError
    : draftError
      ? draftError
      : rerunMutation.isSuccess
        ? rerunMutation.data.started > 0
          ? lastMode === 'failed'
            ? `Re-running failed jobs (${rerunMutation.data.started} workflow${rerunMutation.data.started === 1 ? '' : 's'})`
            : `Re-run started (${rerunMutation.data.started} workflow${rerunMutation.data.started === 1 ? '' : 's'})`
          : 'Pipeline already running'
        : null;

  const isStatusError = Boolean(rerunError || draftError);

  async function copy(text: string, target: 'branch' | 'url') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(
        () => setCopiedTarget((cur) => (cur === target ? null : cur)),
        1200
      );
    } catch {
      /* ignore clipboard denial */
    }
  }

  function triggerRerun(mode: RerunMode) {
    if (running || rerunMutation.isPending) return;
    setLastMode(mode);
    rerunMutation.mutate({
      repoNameWithOwner: pr.repoNameWithOwner,
      headSha: pr.headSha,
      mode,
    });
  }

  const rowStyle: React.CSSProperties = {
    minHeight: 46,
    width: '100%',
    padding: '8px 12px',
    borderRadius: 8,
    border: 'none',
    background: 'transparent',
    color: 'var(--fg-0)',
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    cursor: 'pointer',
    textAlign: 'left',
    textDecoration: 'none',
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 65,
        background: 'rgba(0, 0, 0, 0.52)',
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pull request actions"
        onClick={(e) => e.stopPropagation()}
        className="safe-pb-sheet"
        style={{
          width: '100%',
          maxWidth: 460,
          background: 'var(--bg-1)',
          borderTop: '1px solid var(--line-2)',
          borderRadius: '16px 16px 0 0',
          padding: '8px 12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
          boxShadow: '0 -12px 40px rgba(0, 0, 0, 0.4)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'center', paddingBottom: 6 }}>
          <span
            style={{
              width: 36,
              height: 4,
              borderRadius: 2,
              background: 'var(--line-3)',
            }}
          />
        </div>

        {statusText && (
          <div
            role={isStatusError ? 'alert' : 'status'}
            style={{
              margin: '0 6px 6px',
              padding: '8px 10px',
              borderRadius: 7,
              border: `1px solid ${isStatusError ? 'var(--err-line)' : 'var(--ok-line)'}`,
              background: isStatusError ? 'var(--err-bg)' : 'var(--ok-bg)',
              color: isStatusError ? 'var(--err)' : 'var(--ok)',
              fontSize: 12,
              lineHeight: 1.4,
            }}
          >
            {statusText}
          </div>
        )}

        {!pr.isMerged && (
          <>
            <button
              type="button"
              disabled={running || rerunMutation.isPending || !hasFailed}
              onClick={() => triggerRerun('failed')}
              style={{
                ...rowStyle,
                opacity: running || rerunMutation.isPending || !hasFailed ? 0.45 : 1,
                cursor:
                  running || rerunMutation.isPending || !hasFailed
                    ? 'not-allowed'
                    : 'pointer',
              }}
            >
              <span style={{ width: 22, display: 'inline-flex', justifyContent: 'center', color: 'var(--fg-2)' }}>
                <RotateCw size={15} className={rerunMutation.isPending ? 'spin' : undefined} />
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>Re-run failed CI jobs</div>
                <div style={{ fontSize: 11, color: 'var(--fg-3)' }}>
                  {running
                    ? 'Checks are already running'
                    : hasFailed
                      ? 'Triggers failed jobs and dependents'
                      : 'No failed workflows'}
                </div>
              </div>
            </button>
            <button
              type="button"
              disabled={running || rerunMutation.isPending}
              onClick={() => triggerRerun('all')}
              style={{
                ...rowStyle,
                opacity: running || rerunMutation.isPending ? 0.45 : 1,
                cursor: running || rerunMutation.isPending ? 'not-allowed' : 'pointer',
              }}
            >
              <span style={{ width: 22, display: 'inline-flex', justifyContent: 'center', color: 'var(--fg-2)' }}>
                <RotateCw size={15} className={rerunMutation.isPending ? 'spin' : undefined} />
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 500 }}>Re-run all workflows</div>
                <div style={{ fontSize: 11, color: 'var(--fg-3)' }}>
                  {running ? 'Checks are already running' : 'Revives nightly-stopped sandboxes'}
                </div>
              </div>
            </button>
          </>
        )}

        {!pr.isMerged && pr.viewerIsAuthor && (
          <button
            type="button"
            disabled={draftMutation.isPending}
            onClick={() =>
              draftMutation.mutate(
                { pullRequestId: pr.id, draft: !pr.isDraft },
                { onSuccess: onClose }
              )
            }
            style={{
              ...rowStyle,
              opacity: draftMutation.isPending ? 0.45 : 1,
            }}
          >
            <span style={{ width: 22, display: 'inline-flex', justifyContent: 'center', color: 'var(--fg-2)' }}>
              {draftMutation.isPending ? (
                <Loader2 size={15} className="spin" />
              ) : pr.isDraft ? (
                <Send size={15} />
              ) : (
                <PenLine size={15} />
              )}
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 500 }}>
                {pr.isDraft ? 'Mark ready for review' : 'Convert to draft'}
              </div>
              <div style={{ fontSize: 11, color: 'var(--fg-3)' }}>
                Updates PR draft state on GitHub
              </div>
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={() => void copy(`git checkout ${pr.headRefName}`, 'branch')}
          style={rowStyle}
        >
          <span style={{ width: 22, display: 'inline-flex', justifyContent: 'center', color: copiedTarget === 'branch' ? 'var(--ok)' : 'var(--fg-2)' }}>
            {copiedTarget === 'branch' ? <Check size={15} /> : <Copy size={15} />}
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 500 }}>
              {copiedTarget === 'branch' ? 'Copied checkout command' : 'Copy git checkout command'}
            </div>
            <div
              className="mono"
              style={{
                fontSize: 10.5,
                color: 'var(--fg-3)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              git checkout {pr.headRefName}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => void copy(pr.url, 'url')}
          style={rowStyle}
        >
          <span style={{ width: 22, display: 'inline-flex', justifyContent: 'center', color: copiedTarget === 'url' ? 'var(--ok)' : 'var(--fg-2)' }}>
            {copiedTarget === 'url' ? <Check size={15} /> : <Copy size={15} />}
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 500 }}>
              {copiedTarget === 'url' ? 'Copied PR URL' : 'Copy PR URL'}
            </div>
            <div
              className="mono"
              style={{
                fontSize: 10.5,
                color: 'var(--fg-3)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {pr.url.replace(/^https?:\/\//, '')}
            </div>
          </div>
        </button>

        <a
          href={pr.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
          style={rowStyle}
        >
          <span style={{ width: 22, display: 'inline-flex', justifyContent: 'center', color: 'var(--fg-2)' }}>
            <ExternalLink size={15} />
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 500 }}>Open PR on GitHub</div>
            <div className="mono" style={{ fontSize: 10.5, color: 'var(--fg-3)' }}>
              {pr.repoNameWithOwner} #{pr.number}
            </div>
          </div>
        </a>
      </div>
    </div>
  );
}

function ReviewComposer({
  pr,
  armed,
  onArm,
  textareaRef,
  compact = false,
  isMobile = false,
  onSubmitted,
}: {
  pr: DashboardPR;
  /** Verdict pre-selected by `a` / `⇧R` / `c`, submitted on ⌘↵. */
  armed: ReviewEvent | null;
  onArm: (event: ReviewEvent | null) => void;
  textareaRef: React.RefObject<HTMLTextAreaElement>;
  compact?: boolean;
  isMobile?: boolean;
  onSubmitted?: () => void;
}) {
  const [body, setBody] = useState('');
  const [selectedVerdict, setSelectedVerdict] = useState<ReviewEvent>(
    pr.viewerIsAuthor ? 'COMMENT' : 'APPROVE'
  );
  const [mergeConfirmationOpen, setMergeConfirmationOpen] = useState(false);
  const token = useUIStore((s) => s.token);
  const mutation = useSubmitReview();
  const mergeMutation = useMergePullRequest();

  useEffect(() => {
    if (armed) setSelectedVerdict(armed);
  }, [armed]);

  // No review actions on merged PRs — they're historical, and GitHub
  // rejects approve/request-changes on a merged PR.
  if (pr.isMerged) return null;

  const pending = mutation.isPending;
  const actionPending = pending || mergeMutation.isPending;
  const activeEvent = mutation.variables?.event;

  function submit(event: ReviewEvent) {
    mutation.mutate(
      { pullRequestId: pr.id, event, body },
      {
        onSuccess: () => {
          setBody('');
          onArm(null);
          onSubmitted?.();
        },
      },
    );
  }

  // ⌘↵ / Ctrl↵ fires the armed verdict. Plain ↵ has to keep inserting a
  // newline — this is a comment box first.
  function onTextareaKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (!(e.metaKey || e.ctrlKey) || e.key !== 'Enter') return;
    const event = armed ?? (compact ? selectedVerdict : 'COMMENT');
    if (pending || !reviewActionEnabled(event, body, pr.viewerIsAuthor)) return;
    submit(event);
    e.preventDefault();
  }

  // Redact the PAT from any error before display, then add a friendly
  // hint for the common "token lacks write scope" failure.
  const errorMessage = (() => {
    if (!mutation.error) return null;
    let msg = mutation.error.message;
    if (token) msg = msg.split(token).join(redactToken(token));
    if (/permission|forbidden|403|not authorized|scope|resource not accessible/i.test(msg)) {
      return `${msg} — your token may lack write access. It needs the "repo" scope (classic) or "Pull requests: Read and write" (fine-grained).`;
    }
    return msg;
  })();

  const mergeErrorMessage = (() => {
    if (!mergeMutation.error) return null;
    let msg = mergeMutation.error.message;
    if (token) msg = msg.split(token).join(redactToken(token));
    if (/permission|forbidden|403|not authorized|scope|resource not accessible/i.test(msg)) {
      return `${msg} — your token may lack write access. Merging needs the "repo" scope (classic) or "Pull requests: Read and write" (fine-grained).`;
    }
    return msg;
  })();

  const mergeEnabled = isReadyToMerge(pr) && !actionPending;
  const mergeTitle = pr.isDraft
    ? 'Draft pull requests cannot be merged'
    : pr.mergeable === 'CONFLICTING'
      ? 'Resolve merge conflicts before merging'
      : pr.mergeable !== 'MERGEABLE'
        ? 'GitHub is still calculating mergeability'
        : pr.approvalState === 'changes'
          ? 'Requested changes must be resolved before merging'
          : pr.approvalCount < 1
            ? 'At least one approval is required before merging'
            : pr.ciStatus !== 'success'
              ? 'All checks must pass before merging'
              : 'Merge this pull request';

  function openMergeConfirmation() {
    if (!mergeEnabled) return;
    mergeMutation.reset();
    setMergeConfirmationOpen(true);
  }

  function confirmMerge() {
    mergeMutation.mutate(
      {
        pullRequestId: pr.id,
        expectedHeadOid: pr.headSha,
        mergeMethod: pr.mergeMethod,
      },
      {
        onSuccess: () => {
          setMergeConfirmationOpen(false);
          onSubmitted?.();
        },
      },
    );
  }

  if (compact) {
    const canSubmit =
      !actionPending &&
      reviewActionEnabled(selectedVerdict, body, pr.viewerIsAuthor);
    const submitTone =
      selectedVerdict === 'APPROVE'
        ? { bg: 'var(--ok)', fg: '#0b0d10', label: 'Submit Approval' }
        : selectedVerdict === 'REQUEST_CHANGES'
          ? { bg: 'var(--err)', fg: '#ffffff', label: 'Submit Changes' }
          : { bg: 'var(--accent)', fg: 'var(--accent-fg)', label: 'Submit Comment' };

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div
          role="radiogroup"
          aria-label="Review verdict"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 6,
          }}
        >
          {VERDICTS.map(({ event, label, tone }) => {
            const blockedAsAuthor = pr.viewerIsAuthor && event !== 'COMMENT';
            const active = selectedVerdict === event;
            const t =
              tone === 'ok'
                ? TONE_STYLE.ok
                : tone === 'err'
                  ? TONE_STYLE.err
                  : TONE_STYLE.info;
            const shortLabel = event === 'REQUEST_CHANGES' ? 'Changes' : label;
            return (
              <button
                key={event}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={blockedAsAuthor || actionPending}
                onClick={() => setSelectedVerdict(event)}
                style={{
                  height: 38,
                  borderRadius: 8,
                  border: active ? `1px solid ${t.bd}` : '1px solid var(--line-2)',
                  background: active ? t.b : 'var(--bg-2)',
                  color: active ? t.c : 'var(--fg-2)',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: blockedAsAuthor ? 'not-allowed' : 'pointer',
                  opacity: blockedAsAuthor ? 0.4 : 1,
                }}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>

        <textarea
          ref={textareaRef}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={onTextareaKeyDown}
          aria-label="Review comment"
          placeholder={
            selectedVerdict === 'APPROVE'
              ? 'Leave a review comment (optional for Approve)…'
              : 'Comment required for this verdict…'
          }
          rows={3}
          disabled={actionPending}
          style={{
            width: '100%',
            resize: 'none',
            padding: '10px 12px',
            borderRadius: 8,
            border: '1px solid var(--line-2)',
            background: 'var(--bg-2)',
            color: 'var(--fg-0)',
            fontSize: isMobile ? 16 : 13,
            fontFamily: 'var(--font-sans)',
            lineHeight: 1.45,
            boxSizing: 'border-box',
          }}
        />

        {errorMessage && (
          <div
            role="alert"
            style={{
              fontSize: 11.5,
              color: 'var(--err)',
              lineHeight: 1.4,
            }}
          >
            {errorMessage}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => submit(selectedVerdict)}
            style={{
              flex: 1,
              height: 42,
              borderRadius: 8,
              border: 'none',
              background: canSubmit ? submitTone.bg : 'var(--bg-3)',
              color: canSubmit ? submitTone.fg : 'var(--fg-3)',
              fontSize: 13,
              fontWeight: 700,
              cursor: canSubmit ? 'pointer' : 'not-allowed',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            {pending && <Loader2 size={14} className="spin" aria-hidden />}
            {submitTone.label}
          </button>
          {isReadyToMerge(pr) && (
            <button
              type="button"
              onClick={openMergeConfirmation}
              disabled={!mergeEnabled}
              title={mergeTitle}
              style={{
                height: 42,
                padding: '0 16px',
                borderRadius: 8,
                border: '1px solid var(--ok-line)',
                background: 'var(--ok-bg)',
                color: 'var(--ok)',
                fontSize: 13,
                fontWeight: 600,
                cursor: mergeEnabled ? 'pointer' : 'not-allowed',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                flexShrink: 0,
              }}
            >
              {mergeMutation.isPending ? (
                <Loader2 size={13} className="spin" aria-hidden />
              ) : (
                <GitMerge size={13} aria-hidden />
              )}
              Merge
            </button>
          )}
        </div>

        {mergeConfirmationOpen && (
          <MergeConfirmationDialog
            pr={pr}
            pending={mergeMutation.isPending}
            errorMessage={mergeErrorMessage}
            onCancel={() => {
              if (!mergeMutation.isPending) setMergeConfirmationOpen(false);
            }}
            onConfirm={confirmMerge}
          />
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <textarea
        ref={textareaRef}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={onTextareaKeyDown}
        aria-label="Review comment"
        placeholder="Leave a review comment (optional for Approve)… ⌘↵ to submit"
        rows={2}
        disabled={actionPending}
        style={{
          width: '100%',
          resize: 'vertical',
          padding: '8px 10px',
          borderRadius: 6,
          border: '1px solid var(--line-2)',
          background: 'var(--bg-1)',
          color: 'var(--fg-0)',
          fontSize: 12,
          fontFamily: 'var(--font-sans)',
          lineHeight: 1.5,
          boxSizing: 'border-box',
        }}
      />
      {errorMessage && (
        <div
          role="alert"
          style={{
            fontSize: 11.5,
            color: 'var(--err)',
            lineHeight: 1.4,
          }}
        >
          {errorMessage}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        {VERDICTS.map(({ event, label, tone }) => {
          const enabled =
            !actionPending && reviewActionEnabled(event, body, pr.viewerIsAuthor);
          const isActive = pending && activeEvent === event;
          const needsBody = event !== 'APPROVE' && body.trim().length === 0;
          const blockedAsAuthor = pr.viewerIsAuthor && event !== 'COMMENT';
          const title = blockedAsAuthor
            ? 'GitHub does not allow approving or requesting changes on your own PR'
            : needsBody
              ? 'A comment is required for this action'
              : undefined;
          return (
            <button
              key={event}
              type="button"
              onClick={() => submit(event)}
              disabled={!enabled}
              title={title}
              style={verdictBtnStyle(tone, enabled, armed === event)}
            >
              {isActive && <Loader2 size={12} className="spin" aria-hidden />}
              {label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={openMergeConfirmation}
          disabled={!mergeEnabled}
          title={mergeTitle}
          style={verdictBtnStyle('ok', mergeEnabled, false)}
        >
          {mergeMutation.isPending ? (
            <Loader2 size={12} className="spin" aria-hidden />
          ) : (
            <GitMerge size={12} aria-hidden />
          )}
          Merge
        </button>
        {armed && (
          <span style={{ fontSize: 11, color: 'var(--fg-3)' }}>
            <span className="mono" style={{ color: 'var(--fg-1)' }}>
              ⌘↵
            </span>{' '}
            to submit
          </span>
        )}
      </div>
      {mergeConfirmationOpen && (
        <MergeConfirmationDialog
          pr={pr}
          pending={mergeMutation.isPending}
          errorMessage={mergeErrorMessage}
          onCancel={() => {
            if (!mergeMutation.isPending) setMergeConfirmationOpen(false);
          }}
          onConfirm={confirmMerge}
        />
      )}
    </div>
  );
}

function MergeConfirmationDialog({
  pr,
  pending,
  errorMessage,
  onCancel,
  onConfirm,
}: {
  pr: DashboardPR;
  pending: boolean;
  errorMessage: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div
      role="presentation"
      onClick={onCancel}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' && !pending) onCancel();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 70,
        background: 'rgba(0, 0, 0, 0.55)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="merge-confirmation-title"
        aria-describedby="merge-confirmation-description"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 620,
          maxWidth: '100%',
          padding: 18,
          borderRadius: 10,
          border: '1px solid var(--line-2)',
          background: 'var(--bg-1)',
          boxShadow: '0 24px 70px rgba(0, 0, 0, 0.5)',
        }}
      >
        <h2
          id="merge-confirmation-title"
          style={{ margin: 0, color: 'var(--fg-0)', fontSize: 15, fontWeight: 650 }}
        >
          Merge pull request?
        </h2>
        <div
          id="merge-confirmation-description"
        >
          <p
            style={{
              margin: '8px 0 0',
              color: 'var(--fg-1)',
              fontSize: 12.5,
              lineHeight: 1.5,
              overflowWrap: 'anywhere',
            }}
          >
            Merge{' '}
            <span className="mono" style={{ fontWeight: 700 }}>
              {pr.headRefName}
            </span>{' '}
            into{' '}
            <span className="mono" style={{ fontWeight: 700 }}>
              {pr.baseRefName}
            </span>
            {'?'}
          </p>
          <p
            style={{
              margin: '14px 0 0',
              color: 'var(--fg-2)',
              fontSize: 12.5,
              lineHeight: 1.5,
            }}
          >
            This will merge the exact head commit currently shown in Perch using a{' '}
            {pr.mergeMethod === 'MERGE'
              ? 'merge commit'
              : pr.mergeMethod === 'SQUASH'
                ? 'squash merge'
                : 'rebase merge'}.
          </p>
        </div>
        {errorMessage && (
          <div
            role="alert"
            style={{
              marginTop: 12,
              padding: '8px 10px',
              borderRadius: 6,
              border: '1px solid var(--err-line)',
              background: 'var(--err-bg)',
              color: 'var(--err)',
              fontSize: 11.5,
              lineHeight: 1.45,
            }}
          >
            {errorMessage}
          </div>
        )}
        <div
          style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}
        >
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            disabled={pending}
            style={confirmationBtnStyle(false, !pending)}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            style={confirmationBtnStyle(true, !pending)}
          >
            {pending && <Loader2 size={12} className="spin" aria-hidden />}
            Merge PR
          </button>
        </div>
      </div>
    </div>
  );
}

function confirmationBtnStyle(primary: boolean, enabled: boolean): React.CSSProperties {
  return {
    height: 32,
    padding: '0 13px',
    borderRadius: 6,
    border: primary ? '1px solid var(--ok)' : '1px solid var(--line-2)',
    background: primary ? 'var(--ok)' : 'var(--bg-2)',
    color: primary ? 'var(--bg-0)' : 'var(--fg-1)',
    fontSize: 12,
    fontWeight: 600,
    cursor: enabled ? 'pointer' : 'not-allowed',
    opacity: enabled ? 1 : 0.55,
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
  };
}

function verdictBtnStyle(
  tone: 'ok' | 'err' | 'neutral',
  enabled: boolean,
  armed: boolean,
): React.CSSProperties {
  const color =
    tone === 'ok' ? 'var(--ok)' : tone === 'err' ? 'var(--err)' : 'var(--fg-1)';
  const border = tone === 'neutral' ? 'var(--line-2)' : color;
  const toneBg =
    tone === 'ok'
      ? 'var(--ok-bg)'
      : tone === 'err'
        ? 'var(--err-bg)'
        : 'var(--bg-3)';
  return {
    height: 30,
    padding: '0 12px',
    borderRadius: 6,
    border: `1px solid ${border}`,
    background: armed ? toneBg : 'var(--bg-1)',
    boxShadow: armed ? `0 0 0 1px ${border}` : undefined,
    color,
    fontSize: 12,
    fontWeight: 600,
    cursor: enabled ? 'pointer' : 'not-allowed',
    opacity: enabled ? 1 : 0.45,
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
  };
}
