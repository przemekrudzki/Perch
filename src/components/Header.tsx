import {
  Menu,
  Moon,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Sun,
  X,
} from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { formatDistanceToNowStrict } from 'date-fns';
import { useUIStore } from '../store';
import { useBreakpoint } from '../hooks/useBreakpoint';
import { Avatar, Kbd } from './primitives';
import { UpdateAvailableChip } from './UpdateAvailableChip';
import { useVersionCheck } from '../hooks/useVersionCheck';
import type { SidebarView } from '../lib/filtering';
import type { PollingBudget } from '../lib/polling';
import type { Theme } from '../lib/storage';
import type { DashboardUser } from '../types/dashboard';

interface HeaderProps {
  title?: string;
  total: number;
  shownTotal: number;
  fetchedAt: number | null;
  refreshing: boolean;
  rateLimit?: PollingBudget;
  pollIntervalMs: number;
  rateLimited: boolean;
  hasError: boolean;
  onRefresh: () => void;
  viewerLogin: string | null;
  viewerAvatarUrl?: string;
  authorFilter: DashboardUser | null;
  onClearAuthorFilter: () => void;
  hideDrafts: boolean;
  hiddenDraftCount: number;
  onToggleHideDrafts: () => void;
}

const VIEW_TITLE: Record<SidebarView, string> = {
  inbox: 'Inbox',
  mine: 'My PRs',
  review: 'Reviewing',
};

export function Header({
  title,
  total,
  shownTotal,
  fetchedAt,
  refreshing,
  rateLimit,
  pollIntervalMs,
  rateLimited,
  hasError,
  onRefresh,
  viewerLogin,
  viewerAvatarUrl,
  authorFilter,
  onClearAuthorFilter,
  hideDrafts,
  hiddenDraftCount,
  onToggleHideDrafts,
}: HeaderProps) {
  const searchQuery = useUIStore((s) => s.searchQuery);
  const setSearchQuery = useUIStore((s) => s.setSearchQuery);
  const viewFilter = useUIStore((s) => s.viewFilter);
  const setSettingsOpen = useUIStore((s) => s.setSettingsOpen);
  const setNavDrawerOpen = useUIStore((s) => s.setNavDrawerOpen);
  const repoFilter = useUIStore((s) => s.repoFilter);
  const setRepoFilter = useUIStore((s) => s.setRepoFilter);
  const staleOnly = useUIStore((s) => s.staleOnly);
  const toggleStaleOnly = useUIStore((s) => s.toggleStaleOnly);
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const scope = useUIStore((s) => s.scope);
  const setScope = useUIStore((s) => s.setScope);
  const orgs = useUIStore((s) => s.orgs);

  const [searchOpen, setSearchOpen] = useState(false);
  const { isCompact, isMobile, isTablet } = useBreakpoint();

  const versionCheck = useVersionCheck();
  const heading = title ?? VIEW_TITLE[viewFilter];

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
  }

  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      (e.target as HTMLInputElement).blur();
      if (isMobile && !searchQuery) setSearchOpen(false);
    }
  }

  if (isCompact) {
    const showMobileSearchRow = isMobile && (searchOpen || searchQuery.length > 0);
    const hasActiveChips = Boolean(
      repoFilter || authorFilter || staleOnly || (isMobile && hideDrafts)
    );

    return (
      <div style={{ flexShrink: 0 }}>
        <header
          style={{
            height: isTablet ? 52 : 50,
            padding: isTablet ? '0 14px' : '0 10px',
            borderBottom: '1px solid var(--line-1)',
            background: 'var(--bg-0)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <button
            type="button"
            onClick={() => setNavDrawerOpen(true)}
            aria-label="Open navigation"
            style={compactIconBtnStyle}
          >
            <Menu size={18} />
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
            <h1
              style={{
                margin: 0,
                fontSize: 15,
                fontWeight: 600,
                letterSpacing: '-0.015em',
                color: 'var(--fg-0)',
                whiteSpace: 'nowrap',
              }}
            >
              {heading}
            </h1>
            <span
              className="mono num"
              style={{
                fontSize: 11,
                color: 'var(--fg-2)',
                fontWeight: 500,
                padding: '2px 6px',
                background: 'var(--bg-2)',
                border: '1px solid var(--line-1)',
                borderRadius: 4,
                whiteSpace: 'nowrap',
              }}
            >
              {shownTotal === total
                ? `${total} open`
                : `${shownTotal}/${total}`}
            </span>
          </div>

          {isTablet ? (
            <>
              <label
                style={{
                  flex: 1,
                  maxWidth: 290,
                  marginLeft: 8,
                  height: 34,
                  background: 'var(--bg-2)',
                  border: '1px solid var(--line-1)',
                  borderRadius: 8,
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0 10px',
                  gap: 7,
                  minWidth: 140,
                }}
              >
                <Search size={13} style={{ color: 'var(--fg-3)', flexShrink: 0 }} />
                <input
                  data-search
                  value={searchQuery}
                  onChange={(e: ChangeEvent<HTMLInputElement>) =>
                    setSearchQuery(e.target.value)
                  }
                  onKeyDown={onSearchKey}
                  placeholder="Filter PRs, repos, authors…"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--fg-0)',
                    fontSize: 13,
                    outline: 'none',
                    fontFamily: 'var(--font-sans)',
                  }}
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--fg-3)',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      padding: 2,
                    }}
                  >
                    <X size={13} />
                  </button>
                )}
              </label>
              <span style={{ flex: 1 }} />
              {orgs.length > 0 && (
                <div
                  role="tablist"
                  aria-label="Scope"
                  style={{
                    display: 'inline-flex',
                    gap: 2,
                    padding: 2,
                    background: 'var(--bg-2)',
                    border: '1px solid var(--line-1)',
                    borderRadius: 7,
                    alignItems: 'center',
                  }}
                >
                  <ScopeBtn
                    active={scope === 'inbox'}
                    onClick={() => setScope('inbox')}
                    title="Your PRs + review-requested"
                    compact
                  >
                    Inbox
                  </ScopeBtn>
                  <ScopeBtn
                    active={scope === 'all'}
                    onClick={() => setScope('all')}
                    title={`All open PRs in ${orgs.join(', ')}`}
                    compact
                  >
                    Team
                  </ScopeBtn>
                </div>
              )}
              <button
                type="button"
                aria-pressed={hideDrafts}
                onClick={onToggleHideDrafts}
                style={{
                  height: 32,
                  padding: '0 10px',
                  borderRadius: 7,
                  border: hideDrafts
                    ? '1px solid var(--info-line)'
                    : '1px solid var(--line-1)',
                  background: hideDrafts ? 'var(--info-bg)' : 'var(--bg-2)',
                  color: hideDrafts ? 'var(--info)' : 'var(--fg-2)',
                  fontSize: 11.5,
                  fontWeight: 500,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {hideDrafts ? 'Drafts hidden' : 'Hide drafts'}
              </button>
            </>
          ) : (
            <span style={{ flex: 1 }} />
          )}

          {isMobile && (
            <button
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              aria-label="Toggle search"
              aria-expanded={showMobileSearchRow}
              style={{
                ...compactIconBtnStyle,
                background: showMobileSearchRow ? 'var(--bg-3)' : 'transparent',
                color: showMobileSearchRow ? 'var(--accent)' : 'var(--fg-2)',
              }}
            >
              <Search size={16} />
            </button>
          )}

          <CompactRefreshButton
            fetchedAt={fetchedAt}
            refreshing={refreshing}
            rateLimit={rateLimit}
            pollIntervalMs={pollIntervalMs}
            rateLimited={rateLimited}
            hasError={hasError}
            onRefresh={onRefresh}
          />

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Settings"
            style={compactIconBtnStyle}
          >
            <SettingsIcon size={16} />
          </button>
        </header>

        {showMobileSearchRow && (
          <div
            style={{
              padding: '8px 12px',
              borderBottom: '1px solid var(--line-1)',
              background: 'var(--bg-1)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <label
              style={{
                flex: 1,
                minWidth: 0,
                height: 36,
                background: 'var(--bg-2)',
                border: '1px solid var(--line-2)',
                borderRadius: 8,
                display: 'flex',
                alignItems: 'center',
                padding: '0 10px',
                gap: 8,
              }}
            >
              <Search size={14} style={{ color: 'var(--fg-3)', flexShrink: 0 }} />
              <input
                data-search
                autoFocus={searchOpen}
                value={searchQuery}
                onChange={(e: ChangeEvent<HTMLInputElement>) =>
                  setSearchQuery(e.target.value)
                }
                onKeyDown={onSearchKey}
                placeholder="Filter PRs, repos, authors…"
                style={{
                  flex: 1,
                  minWidth: 0,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--fg-0)',
                  fontSize: 16,
                  outline: 'none',
                  fontFamily: 'var(--font-sans)',
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery('')}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--fg-3)',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    padding: 4,
                  }}
                >
                  <X size={14} />
                </button>
              )}
            </label>
            <button
              type="button"
              aria-pressed={hideDrafts}
              onClick={onToggleHideDrafts}
              style={{
                height: 36,
                padding: '0 10px',
                borderRadius: 8,
                border: hideDrafts
                  ? '1px solid var(--info-line)'
                  : '1px solid var(--line-2)',
                background: hideDrafts ? 'var(--info-bg)' : 'var(--bg-2)',
                color: hideDrafts ? 'var(--info)' : 'var(--fg-2)',
                fontSize: 12,
                fontWeight: 500,
                whiteSpace: 'nowrap',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              {hideDrafts ? 'No drafts' : 'Drafts'}
            </button>
          </div>
        )}

        {versionCheck.hasUpdate && versionCheck.latest && (
          <UpdateAvailableChip
            latestShortSha={versionCheck.latest.shortSha}
            banner
          />
        )}

        {hasActiveChips && (
          <div
            style={{
              padding: '7px 12px',
              borderBottom: '1px solid var(--line-1)',
              background: 'var(--bg-1)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexWrap: 'wrap',
            }}
          >
            <span
              style={{
                fontSize: 10.5,
                color: 'var(--fg-3)',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                fontWeight: 600,
              }}
            >
              Active:
            </span>
            {repoFilter && (
              <ActiveFilterPill
                label={`repo:${repoFilter.split('/').pop() ?? repoFilter}`}
                mono
                onClear={() => setRepoFilter(null)}
              />
            )}
            {authorFilter && (
              <ActiveFilterPill
                label={`@${authorFilter.login}`}
                mono
                onClear={onClearAuthorFilter}
              />
            )}
            {isMobile && hideDrafts && (
              <ActiveFilterPill
                label={
                  hiddenDraftCount > 0
                    ? `Drafts hidden (${hiddenDraftCount})`
                    : 'Drafts hidden'
                }
                onClear={onToggleHideDrafts}
              />
            )}
            {staleOnly && (
              <ActiveFilterPill
                label="Stale only"
                onClear={toggleStaleOnly}
              />
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <header
      style={{
        height: 48,
        padding: '0 16px',
        borderBottom: '1px solid var(--line-1)',
        background: 'var(--bg-0)',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        flexShrink: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <h1
          style={{
            margin: 0,
            fontSize: 14,
            fontWeight: 600,
            letterSpacing: '-0.015em',
            color: 'var(--fg-0)',
          }}
        >
          {heading}
        </h1>
        <span
          className="mono num"
          style={{
            fontSize: 11,
            color: 'var(--fg-2)',
            fontWeight: 500,
            padding: '1px 6px',
            background: 'var(--bg-2)',
            border: '1px solid var(--line-1)',
            borderRadius: 3,
          }}
        >
          {shownTotal === total
            ? `${total} open`
            : `${shownTotal} of ${total} open`}
        </span>
      </div>

      {/* Search */}
      <label
        style={{
          marginLeft: 16,
          width: 320,
          height: 28,
          background: 'var(--bg-2)',
          border: '1px solid var(--line-1)',
          borderRadius: 6,
          display: 'flex',
          alignItems: 'center',
          padding: '0 10px',
          gap: 8,
        }}
      >
        <Search size={12} style={{ color: 'var(--fg-3)', flexShrink: 0 }} />
        <input
          data-search
          value={searchQuery}
          onChange={(e: ChangeEvent<HTMLInputElement>) => setSearchQuery(e.target.value)}
          onKeyDown={onSearchKey}
          placeholder="Filter PRs, repos, authors…"
          style={{
            flex: 1,
            border: 'none',
            background: 'transparent',
            color: 'var(--fg-0)',
            fontSize: 12,
            outline: 'none',
            fontFamily: 'var(--font-sans)',
          }}
        />
        <Kbd>/</Kbd>
      </label>

      {authorFilter && (
        <button
          type="button"
          onClick={onClearAuthorFilter}
          onKeyDown={(e) => e.stopPropagation()}
          title={`Clear author filter for @${authorFilter.login}`}
          aria-label={`Clear author filter for @${authorFilter.login}`}
          style={{
            height: 28,
            maxWidth: 190,
            padding: '0 7px 0 5px',
            border: '1px solid var(--info-line)',
            borderRadius: 6,
            background: 'var(--info-bg)',
            color: 'var(--info)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <Avatar user={authorFilter} size={18} />
          <span
            className="mono"
            style={{
              color: 'var(--fg-0)',
              fontSize: 11.5,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            @{authorFilter.login}
          </span>
          <X size={12} aria-hidden style={{ flexShrink: 0 }} />
        </button>
      )}

      {orgs.length > 0 && (
        <div
          role="tablist"
          aria-label="Scope"
          style={{
            display: 'flex',
            gap: 2,
            padding: 2,
            background: 'var(--bg-2)',
            border: '1px solid var(--line-1)',
            borderRadius: 6,
            height: 26,
            alignItems: 'center',
          }}
        >
          <ScopeBtn
            active={scope === 'inbox'}
            onClick={() => setScope('inbox')}
            title="Your PRs + review-requested"
          >
            Inbox
          </ScopeBtn>
          <ScopeBtn
            active={scope === 'all'}
            onClick={() => setScope('all')}
            title={`All open PRs in ${orgs.join(', ')}`}
          >
            Team
          </ScopeBtn>
        </div>
      )}

      <button
        type="button"
        aria-pressed={hideDrafts}
        onClick={(e) => {
          (e.currentTarget as HTMLButtonElement).blur();
          onToggleHideDrafts();
        }}
        onKeyDown={(e) => e.stopPropagation()}
        title={
          hideDrafts
            ? hiddenDraftCount > 0
              ? `${hiddenDraftCount} draft${hiddenDraftCount === 1 ? '' : 's'} hidden — click to show drafts (d)`
              : 'Hiding draft pull requests — click to show drafts (d)'
            : 'Hide draft pull requests (d)'
        }
        style={{
          height: 28,
          padding: '0 9px',
          borderRadius: 6,
          border: hideDrafts
            ? '1px solid var(--info-line)'
            : '1px solid var(--line-1)',
          background: hideDrafts ? 'var(--info-bg)' : 'var(--bg-2)',
          color: hideDrafts ? 'var(--info)' : 'var(--fg-2)',
          fontSize: 11.5,
          fontWeight: 500,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          cursor: 'pointer',
          flexShrink: 0,
          whiteSpace: 'nowrap',
        }}
      >
        <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden>
          <circle
            cx="4"
            cy="4"
            r="2.5"
            stroke="currentColor"
            strokeWidth="1.2"
            fill="none"
          />
        </svg>
        {hideDrafts ? (
          <>
            <span>Drafts hidden</span>
            {hiddenDraftCount > 0 && (
              <>
                <span aria-hidden style={{ opacity: 0.6 }}>
                  ·
                </span>
                <span
                  className="mono num"
                  style={{ color: 'var(--fg-0)', fontSize: 11 }}
                >
                  {hiddenDraftCount}
                </span>
              </>
            )}
          </>
        ) : (
          <span>Hide drafts</span>
        )}
      </button>

      <span style={{ flex: 1 }} />

      {versionCheck.hasUpdate && versionCheck.latest && (
        <UpdateAvailableChip latestShortSha={versionCheck.latest.shortSha} />
      )}

      {/* Refresh & health status */}
      <RefreshStatus
        fetchedAt={fetchedAt}
        refreshing={refreshing}
        rateLimit={rateLimit}
        pollIntervalMs={pollIntervalMs}
        rateLimited={rateLimited}
        hasError={hasError}
      />

      <IconButton
        onClick={onRefresh}
        title="Refresh (r)"
        aria-label="Refresh"
        disabled={refreshing}
      >
        <RefreshCw size={14} style={{
          animation: refreshing ? 'spin 0.8s linear infinite' : 'none',
        }} />
      </IconButton>
      <IconButton
        onClick={toggleTheme}
        title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
        aria-label="Toggle theme"
      >
        {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
      </IconButton>
      <IconButton
        onClick={() => setSettingsOpen(true)}
        title="Settings (,)"
        aria-label="Settings"
      >
        <SettingsIcon size={14} />
      </IconButton>

      {viewerLogin && (
        <span
          title={`@${viewerLogin}`}
          className={`av-${avKey(viewerLogin)}`}
          style={{
            width: 24,
            height: 24,
            borderRadius: '50%',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            color: '#0b0d10',
            fontSize: 11,
            fontWeight: 600,
            marginLeft: 4,
          }}
        >
          {viewerAvatarUrl ? (
            <img src={viewerAvatarUrl} alt="" width={24} height={24} style={{ width: '100%', height: '100%' }} />
          ) : (
            viewerLogin[0]?.toUpperCase()
          )}
        </span>
      )}
    </header>
  );
}

const compactIconBtnStyle: React.CSSProperties = {
  width: 38,
  height: 38,
  borderRadius: 8,
  border: 'none',
  background: 'transparent',
  color: 'var(--fg-1)',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  position: 'relative',
};

function ActiveFilterPill({
  label,
  mono,
  onClear,
}: {
  label: string;
  mono?: boolean;
  onClear: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClear}
      className={mono ? 'mono' : undefined}
      style={{
        height: 26,
        padding: '0 8px',
        borderRadius: 5,
        border: '1px solid var(--info-line)',
        background: 'var(--info-bg)',
        color: 'var(--info)',
        fontSize: 11,
        fontWeight: 500,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        cursor: 'pointer',
      }}
    >
      <span>{label}</span>
      <X size={11} aria-hidden />
    </button>
  );
}

function CompactRefreshButton({
  fetchedAt,
  refreshing,
  rateLimit,
  pollIntervalMs,
  rateLimited,
  hasError,
  onRefresh,
}: {
  fetchedAt: number | null;
  refreshing: boolean;
  rateLimit?: PollingBudget;
  pollIntervalMs: number;
  rateLimited: boolean;
  hasError: boolean;
  onRefresh: () => void;
}) {
  const [, setNow] = useState(() => Date.now());
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const updatedLabel = fetchedAt
    ? `${formatDistanceToNowStrict(new Date(fetchedAt))} ago`
    : '—';
  const throttled = Boolean(
    rateLimit && (rateLimit.remaining < 1_000 || pollIntervalMs > 60_000)
  );
  let dotColor = 'var(--ok)';
  if (!online) dotColor = 'var(--err)';
  else if (rateLimited || refreshing || throttled || hasError) dotColor = 'var(--warn)';

  const title = !online
    ? 'Offline'
    : rateLimited
      ? 'Paused · rate limit'
      : refreshing
        ? 'Refreshing…'
        : `Refresh (updated ${updatedLabel})`;

  return (
    <button
      type="button"
      onClick={onRefresh}
      disabled={refreshing}
      title={title}
      aria-label="Refresh"
      style={{
        ...compactIconBtnStyle,
        color: 'var(--fg-2)',
        opacity: refreshing ? 0.7 : 1,
      }}
    >
      <RefreshCw
        size={16}
        style={{
          animation: refreshing ? 'spin 0.8s linear infinite' : 'none',
        }}
      />
      <span
        aria-hidden
        style={{
          position: 'absolute',
          top: 8,
          right: 8,
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: dotColor,
          border: '1.5px solid var(--bg-0)',
        }}
      />
    </button>
  );
}

function IconButton({
  children,
  onClick,
  title,
  disabled,
  ...rest
}: {
  children: React.ReactNode;
  onClick?: () => void;
  title?: string;
  disabled?: boolean;
  'aria-label'?: string;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      aria-label={rest['aria-label']}
      style={{
        width: 28,
        height: 28,
        borderRadius: 4,
        border: 'none',
        background: 'transparent',
        color: 'var(--fg-2)',
        cursor: disabled ? 'default' : 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.6 : 1,
      }}
    >
      {children}
    </button>
  );
}

function ScopeBtn({
  children,
  active,
  onClick,
  title,
  compact = false,
}: {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
  title?: string;
  compact?: boolean;
}) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      title={title}
      style={{
        height: compact ? 26 : 20,
        padding: '0 10px',
        border: 'none',
        borderRadius: compact ? 5 : 4,
        background: active ? 'var(--bg-4)' : 'transparent',
        color: active ? 'var(--fg-0)' : 'var(--fg-2)',
        fontSize: 11.5,
        fontWeight: active ? 500 : 400,
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  );
}

function RefreshStatus({
  fetchedAt,
  refreshing,
  rateLimit,
  pollIntervalMs,
  rateLimited,
  hasError,
}: {
  fetchedAt: number | null;
  refreshing: boolean;
  rateLimit?: PollingBudget;
  pollIntervalMs: number;
  rateLimited: boolean;
  hasError: boolean;
}) {
  // Keep relative "Updated Xs ago" fresh inside this tiny leaf so the
  // rest of the dashboard never re-renders on a 15s tick.
  const [, setNow] = useState(() => Date.now());
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const updatedLabel = fetchedAt
    ? `${formatDistanceToNowStrict(new Date(fetchedAt))} ago`
    : '—';

  const throttled = Boolean(
    rateLimit && (rateLimit.remaining < 1_000 || pollIntervalMs > 60_000)
  );

  let dotColor = 'var(--ok)';
  let glowColor = 'rgba(78,201,168,0.15)';
  let label = `Updated ${updatedLabel}`;

  if (!online) {
    dotColor = 'var(--err)';
    glowColor = 'rgba(236,106,94,0.18)';
    label = 'Offline';
  } else if (rateLimited) {
    dotColor = 'var(--warn)';
    glowColor = 'rgba(224,166,75,0.18)';
    label = 'Paused · rate limit';
  } else if (refreshing) {
    dotColor = 'var(--warn)';
    glowColor = 'rgba(224,166,75,0.15)';
    label = 'Refreshing…';
  } else if (throttled && rateLimit) {
    dotColor = 'var(--warn)';
    glowColor = 'rgba(224,166,75,0.15)';
    label = `Throttled · ${rateLimit.remaining.toLocaleString()} left`;
  } else if (hasError) {
    dotColor = 'var(--warn)';
    glowColor = 'rgba(224,166,75,0.15)';
  }

  const cadenceSeconds = Math.max(1, Math.round(pollIntervalMs / 1_000));
  const quotaTip = rateLimit
    ? `${rateLimit.remaining.toLocaleString()}/5,000 GitHub API points remaining · refreshing every ${cadenceSeconds}s · resets ${formatDistanceToNowStrict(new Date(rateLimit.resetAt), { addSuffix: true })}`
    : `Refreshing every ${cadenceSeconds}s`;

  return (
    <div
      title={quotaTip}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 11,
        color: 'var(--fg-2)',
        padding: '0 8px',
        whiteSpace: 'nowrap',
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: dotColor,
          boxShadow: `0 0 0 3px ${glowColor}`,
          animation: refreshing ? 'pulse 1.2s ease-in-out infinite' : 'none',
        }}
      />
      <span>{label}</span>
    </div>
  );
}

function avKey(login: string): string {
  const keys = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  let hash = 0;
  for (let i = 0; i < login.length; i++) hash = (hash * 31 + login.charCodeAt(i)) >>> 0;
  return keys[hash % keys.length]!;
}
