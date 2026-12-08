import {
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
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const scope = useUIStore((s) => s.scope);
  const setScope = useUIStore((s) => s.setScope);
  const orgs = useUIStore((s) => s.orgs);

  const versionCheck = useVersionCheck();
  const heading = title ?? VIEW_TITLE[viewFilter];

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
  }

  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      (e.target as HTMLInputElement).blur();
    }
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
}: {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
  title?: string;
}) {
  return (
    <button
      role="tab"
      aria-selected={active}
      onClick={onClick}
      title={title}
      style={{
        height: 20,
        padding: '0 10px',
        border: 'none',
        borderRadius: 4,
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
