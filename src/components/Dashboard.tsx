import { Suspense, lazy, useCallback, useEffect, useMemo } from 'react';
import { useUIStore } from '../store';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { usePRs } from '../hooks/usePRs';
import { useKeyboardNav } from '../hooks/useKeyboardNav';
import { useNewPRs } from '../hooks/useNewPRs';
import { useNewComments } from '../hooks/useNewComments';
import { useTitleAndFavicon } from '../hooks/useTitleAndFavicon';
import { useDesktopNotifications } from '../hooks/useDesktopNotifications';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { HeadlineBand } from './HeadlineBand';
import { BucketSection, EMPTY_TEXT } from './BucketSection';
import { LoadingSkeleton } from './LoadingSkeleton';
import { ErrorBanner } from './ErrorBanner';
import { bucketize, flattenForNav } from '../lib/bucketing';
import { describeGitHubError } from '../lib/polling';
import { filterPRs } from '../lib/filtering';
import type { BucketId, DashboardPR, DashboardUser } from '../types/dashboard';

const loadPRDetail = () =>
  import('./PRDetail').then((m) => ({ default: m.PRDetail }));
const PRDetail = lazy(loadPRDetail);
const Settings = lazy(() =>
  import('./Settings').then((m) => ({ default: m.Settings }))
);
const HelpOverlay = lazy(() =>
  import('./HelpOverlay').then((m) => ({ default: m.HelpOverlay }))
);

export function Dashboard() {
  const token = useUIStore((s) => s.token);
  const setToken = useUIStore((s) => s.setToken);
  const scope = useUIStore((s) => s.scope);
  const orgs = useUIStore((s) => s.orgs);
  const selectedPRId = useUIStore((s) => s.selectedPRId);
  const setSelectedPRId = useUIStore((s) => s.setSelectedPRId);
  const detailOpen = useUIStore((s) => s.detailOpen);
  const setDetailOpen = useUIStore((s) => s.setDetailOpen);
  const searchQuery = useUIStore((s) => s.searchQuery);
  const setSearchQuery = useUIStore((s) => s.setSearchQuery);
  const viewFilter = useUIStore((s) => s.viewFilter);
  const setViewFilter = useUIStore((s) => s.setViewFilter);
  const staleOnly = useUIStore((s) => s.staleOnly);
  const setStaleOnly = useUIStore((s) => s.setStaleOnly);
  const toggleStaleOnly = useUIStore((s) => s.toggleStaleOnly);
  const authorFilter = useUIStore((s) => s.authorFilter);
  const setAuthorFilter = useUIStore((s) => s.setAuthorFilter);
  const repoFilter = useUIStore((s) => s.repoFilter);
  const setRepoFilter = useUIStore((s) => s.setRepoFilter);
  const hideDrafts = useUIStore((s) => s.hideDrafts);
  const setHideDrafts = useUIStore((s) => s.setHideDrafts);
  const toggleHideDrafts = useUIStore((s) => s.toggleHideDrafts);
  const settingsOpen = useUIStore((s) => s.settingsOpen);
  const helpOpen = useUIStore((s) => s.helpOpen);
  const setNavDrawerOpen = useUIStore((s) => s.setNavDrawerOpen);
  const collapsedBuckets = useUIStore((s) => s.collapsedBuckets);
  const expandBucket = useUIStore((s) => s.expandBucket);
  const notificationsEnabled = useUIStore((s) => s.notificationsEnabled);
  const { isCompact } = useBreakpoint();

  useEffect(() => {
    if (!isCompact) setNavDrawerOpen(false);
  }, [isCompact, setNavDrawerOpen]);

  const mergedEnabled = !collapsedBuckets.has('merged') || notificationsEnabled;
  const query = usePRs({
    token,
    scope,
    orgs,
    notificationsEnabled,
    mergedEnabled,
  });

  // Preload the PR detail drawer on idle so the first row click feels instant.
  useEffect(() => {
    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (win.requestIdleCallback) {
      const id = win.requestIdleCallback(() => void loadPRDetail());
      return () => win.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(() => void loadPRDetail(), 1_500);
    return () => window.clearTimeout(id);
  }, []);

  const filteredWithoutDraftToggle = useMemo<DashboardPR[]>(() => {
    if (!query.data) return [];
    return filterPRs(query.data.prs, {
      query: searchQuery,
      repoNameWithOwner: repoFilter,
      authorLogin: authorFilter?.login ?? null,
      hideDrafts: false,
      view: viewFilter,
      staleOnly,
    });
  }, [query.data, searchQuery, authorFilter, repoFilter, viewFilter, staleOnly]);

  const filtered = useMemo<DashboardPR[]>(
    () =>
      hideDrafts
        ? filteredWithoutDraftToggle.filter((p) => !p.isDraft)
        : filteredWithoutDraftToggle,
    [filteredWithoutDraftToggle, hideDrafts]
  );

  const hiddenDraftCount = useMemo(
    () =>
      filteredWithoutDraftToggle.filter((p) => !p.isMerged && p.isDraft).length,
    [filteredWithoutDraftToggle]
  );

  const hasTransientFilter = Boolean(
    searchQuery.trim() ||
      authorFilter ||
      repoFilter ||
      viewFilter !== 'inbox' ||
      staleOnly
  );
  const hasActiveFilter = hasTransientFilter || hideDrafts;

  const buckets = useMemo(
    () => (hasActiveFilter ? bucketize(filtered) : query.data?.buckets ?? []),
    [hasActiveFilter, filtered, query.data]
  );

  const toggleAuthorFilter = useCallback(
    (author: DashboardUser) => {
      const alreadyActive =
        authorFilter?.login.toLowerCase() === author.login.toLowerCase();
      setAuthorFilter(alreadyActive ? null : author);
    },
    [authorFilter, setAuthorFilter]
  );

  // The author lens is backed by the complete Team result. Clear it if
  // tracked orgs are removed while the Team tab is active.
  useEffect(() => {
    if (authorFilter && (scope !== 'all' || orgs.length === 0)) {
      setAuthorFilter(null);
    }
  }, [authorFilter, orgs.length, scope, setAuthorFilter]);

  const selectedPR = useMemo(
    () => filtered.find((p) => p.id === selectedPRId) ?? null,
    [filtered, selectedPRId]
  );

  // The same flat list `useKeyboardNav` walks for j/k. Drives the
  // modal's prev/next chevrons + counter so they stay in lockstep
  // with keyboard nav (and vice-versa).
  const navList = useMemo(
    () => flattenForNav(buckets, collapsedBuckets),
    [buckets, collapsedBuckets]
  );
  const navIndex = selectedPRId
    ? navList.findIndex((p) => p.id === selectedPRId)
    : -1;
  const prevNavId = navIndex > 0 ? navList[navIndex - 1]!.id : null;
  const nextNavId =
    navIndex >= 0 && navIndex < navList.length - 1
      ? navList[navIndex + 1]!.id
      : null;

  // Reset selection if it falls out of the filtered set.
  useEffect(() => {
    if (!selectedPRId) return;
    if (!filtered.some((p) => p.id === selectedPRId)) {
      setSelectedPRId(filtered[0]?.id ?? null);
    }
  }, [filtered, selectedPRId, setSelectedPRId]);

  const refetch = query.refetch;
  const onRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  useKeyboardNav({ buckets, onRefresh });

  const openPR = useCallback(
    (id: string) => {
      setSelectedPRId(id);
      setDetailOpen(true);
    },
    [setSelectedPRId, setDetailOpen]
  );

  useDesktopNotifications(
    query.data?.prs ?? [],
    notificationsEnabled,
    query.data?.viewer.login ?? null,
    openPR
  );

  // Persist new/comment baselines from the complete fetched dataset. A
  // temporary view filter must not make hidden PRs look new next visit.
  const allIds = useMemo(
    () => query.data?.prs.map((p) => p.id) ?? [],
    [query.data]
  );
  const newIds = useNewPRs(allIds);
  const { deltas: newCommentDeltas, markAsRead: markCommentsRead } =
    useNewComments(query.data?.prs ?? []);

  // When the drawer opens (or the selected PR changes while it's open),
  // mark that PR's comments as read so the +N delta clears immediately.
  useEffect(() => {
    if (detailOpen && selectedPRId) {
      markCommentsRead(selectedPRId);
    }
  }, [detailOpen, selectedPRId, markCommentsRead]);

  const waitingCount = useMemo(
    () => buckets.find((b) => b.id === 'waiting')?.items.length ?? 0,
    [buckets]
  );
  const hasFresh = newIds.size > 0 || newCommentDeltas.size > 0;
  useTitleAndFavicon({ waitingCount, hasFresh });

  const totalOpen =
    query.data?.prs.filter((p) => !p.isMerged).length ?? 0;
  const shownOpen = filtered.filter((p) => !p.isMerged).length;
  const isAuthError = query.error
    ? /bad credentials|401|unauthorized/i.test(query.error.message)
    : false;
  const isRateLimited = query.error
    ? /rate limit|403/i.test(query.error.message)
    : false;

  const handleOpenPR = useCallback((url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  }, []);

  const jumpToBucket = useCallback(
    (bucketId: BucketId) => {
      expandBucket(bucketId);
      requestAnimationFrame(() => {
        document
          .getElementById(`bucket-section-${bucketId}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    },
    [expandBucket]
  );

  return (
    <div
      className="pr-app"
      style={{
        width: '100%',
        display: 'flex',
        background: 'var(--bg-0)',
      }}
    >
      <Sidebar
        prs={query.data?.prs ?? []}
        viewerLogin={query.data?.viewer.login ?? null}
        viewerAvatarUrl={query.data?.viewer.avatarUrl}
        fetchedAt={query.data?.fetchedAt ?? null}
        refreshing={query.isFetching}
        rateLimit={query.data?.rateLimit}
        rateLimited={isRateLimited}
        hasError={Boolean(query.error || query.mergedError)}
        hiddenDraftCount={hiddenDraftCount}
      />
      <main
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
        }}
      >
        <Header
          total={totalOpen}
          shownTotal={shownOpen}
          fetchedAt={query.data?.fetchedAt ?? null}
          refreshing={query.isFetching}
          rateLimit={query.data?.rateLimit}
          pollIntervalMs={query.pollIntervalMs}
          rateLimited={isRateLimited}
          hasError={Boolean(query.error || query.mergedError)}
          onRefresh={() => void query.refetch()}
          viewerLogin={query.data?.viewer.login ?? null}
          viewerAvatarUrl={query.data?.viewer.avatarUrl}
          authorFilter={authorFilter}
          onClearAuthorFilter={() => setAuthorFilter(null)}
          hideDrafts={hideDrafts}
          hiddenDraftCount={hiddenDraftCount}
          onToggleHideDrafts={toggleHideDrafts}
        />

        {query.data && (
          <HeadlineBand
            buckets={buckets}
            staleOnly={staleOnly}
            onToggleStale={toggleStaleOnly}
            onJumpToBucket={jumpToBucket}
          />
        )}
        {query.mergedError && !(query.error && (isAuthError || isRateLimited)) && (() => {
          const info = describeGitHubError(query.mergedError, {
            token,
            hasCachedData: query.hasMergedData,
          });
          return (
            <ErrorBanner
              tone="warn"
              title="Couldn't refresh recently merged PRs"
              body={info.body}
              detail={info.detail}
              actionLabel={query.mergedFetching ? 'Retrying…' : 'Retry'}
              actionDisabled={query.mergedFetching}
              onAction={() => void query.retryMerged()}
            />
          );
        })()}

        {query.error && isAuthError && (
          <ErrorBanner
            tone="err"
            title="GitHub token rejected"
            body="Your Personal Access Token is invalid or has expired. Reset it and paste a new one."
            actionLabel="Reset token"
            onAction={() => setToken(null)}
          />
        )}

        {query.error && isRateLimited && (() => {
          const info = describeGitHubError(query.error, { token });
          return (
            <ErrorBanner
              tone="warn"
              title="Hitting GitHub's rate limit"
              body={info.body}
              detail={info.detail}
            />
          );
        })()}

        {query.error && !isAuthError && !isRateLimited && (() => {
          const info = describeGitHubError(query.error, {
            token,
            hasCachedData: Boolean(query.data),
          });
          return (
            <ErrorBanner
              tone="err"
              title="Couldn't reach GitHub"
              body={info.body}
              detail={info.detail}
              actionLabel={query.isFetching ? 'Retrying…' : 'Retry'}
              actionDisabled={query.isFetching}
              onAction={() => void query.refetch()}
            />
          );
        })()}

        <div
          className="scroll-zone"
          style={{
            flex: 1,
            overflow: 'auto',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {query.isLoading && <LoadingSkeleton />}
          {!query.isLoading && query.data && (
            <>
              {query.data.prs.length === 0 ? (
                <AllCaughtUp />
              ) : filtered.length === 0 ? (
                <NoFilterMatches
                  repoFilter={repoFilter}
                  authorLogin={authorFilter?.login ?? null}
                  hasSearch={Boolean(searchQuery.trim())}
                  hasTransientFilter={hasTransientFilter}
                  hideDrafts={hideDrafts}
                  hiddenDraftCount={hiddenDraftCount}
                  onClear={() => {
                    setAuthorFilter(null);
                    setSearchQuery('');
                    setRepoFilter(null);
                    setViewFilter('inbox');
                    setStaleOnly(false);
                  }}
                  onShowDrafts={() => setHideDrafts(false)}
                />
              ) : (
                buckets.map((bucket) => (
                  <BucketSection
                    key={bucket.id}
                    bucket={bucket}
                    selectedPRId={selectedPRId}
                    newIds={newIds}
                    newCommentDeltas={newCommentDeltas}
                    onSelect={openPR}
                    onOpen={handleOpenPR}
                    authorFilterLogin={authorFilter?.login ?? null}
                    onAuthorFilter={
                      scope === 'all' && orgs.length > 0
                        ? toggleAuthorFilter
                        : undefined
                    }
                    emptyText={EMPTY_TEXT[bucket.id]}
                    lazyUnloaded={
                      bucket.id === 'merged' && !query.hasMergedData
                    }
                    loading={
                      bucket.id === 'merged' &&
                      (query.mergedLoading || query.mergedFetching)
                    }
                  />
                ))
              )}
            </>
          )}
        </div>
      </main>

      {detailOpen && selectedPR && (
        <Suspense fallback={null}>
          <PRDetail
            pr={selectedPR}
            onClose={() => setDetailOpen(false)}
            navIndex={navIndex}
            navTotal={navList.length}
            onNavigate={(id) => setSelectedPRId(id)}
            prevId={prevNavId}
            nextId={nextNavId}
          />
        </Suspense>
      )}

      {settingsOpen && (
        <Suspense fallback={null}>
          <Settings rateLimit={query.data?.rateLimit} />
        </Suspense>
      )}
      {helpOpen && (
        <Suspense fallback={null}>
          <HelpOverlay />
        </Suspense>
      )}
    </div>
  );
}

function NoFilterMatches({
  repoFilter,
  authorLogin,
  hasSearch,
  hasTransientFilter,
  hideDrafts,
  hiddenDraftCount,
  onClear,
  onShowDrafts,
}: {
  repoFilter: string | null;
  authorLogin: string | null;
  hasSearch: boolean;
  hasTransientFilter: boolean;
  hideDrafts: boolean;
  hiddenDraftCount: number;
  onClear: () => void;
  onShowDrafts: () => void;
}) {
  const baseDescription = !hasTransientFilter && hideDrafts
    ? 'All open PRs are drafts.'
    : repoFilter
    ? `No PRs in ${repoFilter} match the current filters.`
    : authorLogin
    ? hasSearch
      ? `No PRs by @${authorLogin} match this search.`
      : `No PRs by @${authorLogin} are in the current Team result.`
    : 'No PRs match this search.';

  const draftSuffix =
    hasTransientFilter && hideDrafts && hiddenDraftCount > 0
      ? ` (${hiddenDraftCount} draft${hiddenDraftCount === 1 ? '' : 's'} hidden)`
      : '';
  const description = `${baseDescription}${draftSuffix}`;

  const buttonStyle = {
    height: 28,
    padding: '0 10px',
    border: '1px solid var(--line-2)',
    borderRadius: 6,
    background: 'var(--bg-2)',
    color: 'var(--fg-1)',
    cursor: 'pointer',
    fontSize: 11.5,
  } as const;

  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 48,
        color: 'var(--fg-2)',
        gap: 12,
      }}
    >
      <span style={{ fontSize: 13 }}>{description}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {hasTransientFilter && (
          <button type="button" onClick={onClear} style={buttonStyle}>
            Clear filters
          </button>
        )}
        {hideDrafts && (!hasTransientFilter || hiddenDraftCount > 0) && (
          <button type="button" onClick={onShowDrafts} style={buttonStyle}>
            Show drafts
          </button>
        )}
      </div>
    </div>
  );
}

function AllCaughtUp() {
  return (
    <div
      style={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 48,
        color: 'var(--fg-2)',
        gap: 12,
      }}
    >
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: '50%',
          background: 'var(--ok-bg)',
          border: '1px solid var(--ok-line)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'var(--ok)',
        }}
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <path
            d="M4 9.5L7.5 13 14 5"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div style={{ fontSize: 15, color: 'var(--fg-0)', fontWeight: 600 }}>
        All caught up
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--fg-2)' }}>
        No open pull requests need your attention.
      </div>
    </div>
  );
}
