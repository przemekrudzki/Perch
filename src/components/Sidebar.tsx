import { useEffect, useState } from 'react';
import { Moon, Settings as SettingsIcon, Sun, X } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import { useUIStore } from '../store';
import { useBreakpoint } from '../hooks/useBreakpoint';
import type { SidebarView } from '../lib/filtering';
import type { PollingBudget } from '../lib/polling';
import type { Theme } from '../lib/storage';
import type { DashboardPR } from '../types/dashboard';

interface SidebarProps {
  prs: DashboardPR[];
  viewerLogin: string | null;
  viewerAvatarUrl?: string;
  fetchedAt?: number | null;
  refreshing?: boolean;
  rateLimit?: PollingBudget;
  rateLimited?: boolean;
  hasError?: boolean;
  hiddenDraftCount?: number;
}

export function Sidebar({
  prs,
  viewerLogin,
  viewerAvatarUrl,
  fetchedAt = null,
  refreshing = false,
  rateLimit,
  rateLimited = false,
  hasError = false,
  hiddenDraftCount = 0,
}: SidebarProps) {
  const repoFilter = useUIStore((s) => s.repoFilter);
  const setRepoFilter = useUIStore((s) => s.setRepoFilter);
  const viewFilter = useUIStore((s) => s.viewFilter);
  const setViewFilter = useUIStore((s) => s.setViewFilter);
  const hideDrafts = useUIStore((s) => s.hideDrafts);
  const toggleHideDrafts = useUIStore((s) => s.toggleHideDrafts);
  const navDrawerOpen = useUIStore((s) => s.navDrawerOpen);
  const setNavDrawerOpen = useUIStore((s) => s.setNavDrawerOpen);
  const scope = useUIStore((s) => s.scope);
  const setScope = useUIStore((s) => s.setScope);
  const orgs = useUIStore((s) => s.orgs);
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const setSettingsOpen = useUIStore((s) => s.setSettingsOpen);

  const { isCompact, isTablet } = useBreakpoint();

  // Exclude merged PRs from counts — Inbox/My PRs/Reviewing/repo
  // tallies are about *open* work, not historical activity.
  const open = prs.filter((p) => !p.isMerged && (!hideDrafts || !p.isDraft));
  const mine = open.filter((p) => p.viewerIsAuthor);
  const reviewing = open.filter((p) => !p.viewerIsAuthor);

  const repoCounts = new Map<string, number>();
  for (const pr of open) {
    repoCounts.set(
      pr.repoNameWithOwner,
      (repoCounts.get(pr.repoNameWithOwner) ?? 0) + 1
    );
  }
  const repos = Array.from(repoCounts.entries())
    .sort((a, b) => b[1] - a[1]);

  const views: Array<{ id: SidebarView; name: string; count: number }> = [
    { id: 'inbox', name: 'Inbox', count: open.length },
    { id: 'mine', name: 'My PRs', count: mine.length },
    { id: 'review', name: 'Reviewing', count: reviewing.length },
  ];

  const viewIcon = (id: SidebarView) =>
    id === 'inbox' ? (
      <IconInbox />
    ) : id === 'mine' ? (
      <IconBranch />
    ) : (
      <IconEye />
    );

  if (isCompact) {
    if (!navDrawerOpen) return null;

    const closeDrawer = () => setNavDrawerOpen(false);
    const selectView = (id: SidebarView) => {
      setViewFilter(viewFilter === id && id !== 'inbox' ? 'inbox' : id);
      closeDrawer();
    };
    const selectRepo = (repo: string | null) => {
      setRepoFilter(repo);
      closeDrawer();
    };
    const toggleTheme = () => {
      const next: Theme = theme === 'dark' ? 'light' : 'dark';
      setTheme(next);
    };

    return (
      <div
        onClick={closeDrawer}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 45,
          background: 'rgba(0, 0, 0, 0.52)',
          display: 'flex',
        }}
      >
        <aside
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
          onClick={(e) => e.stopPropagation()}
          className="scroll-zone safe-pb-sheet"
          style={{
            width: isTablet ? 280 : 300,
            maxWidth: '84vw',
            height: '100%',
            overflowY: 'auto',
            borderRight: '1px solid var(--line-2)',
            background: 'var(--bg-1)',
            display: 'flex',
            flexDirection: 'column',
            padding: '14px 12px',
            gap: 4,
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.45)',
          }}
        >
          {/* Drawer Brand + Close */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              padding: '2px 4px 10px',
              borderBottom: '1px solid var(--line-1)',
              marginBottom: 4,
            }}
          >
            <span
              style={{
                width: 22,
                height: 22,
                borderRadius: 6,
                background: 'linear-gradient(135deg, var(--accent), var(--violet))',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent-fg)',
                fontSize: 11,
                fontWeight: 700,
                fontFamily: 'var(--font-mono)',
                flexShrink: 0,
              }}
            >
              ⌥
            </span>
            <span style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.01em' }}>
              Perch
            </span>
            <span style={{ flex: 1 }} />
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close navigation"
              style={{
                width: 36,
                height: 36,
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
              <X size={16} />
            </button>
          </div>

          {/* Account + Sync Health */}
          {viewerLogin && (
            <div
              style={{
                padding: '8px 10px',
                marginBottom: 4,
                border: '1px solid var(--line-1)',
                borderRadius: 8,
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                background: 'var(--bg-2)',
              }}
            >
              <span
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 6,
                  background: 'var(--violet)',
                  color: '#0b0d10',
                  fontSize: 11,
                  fontWeight: 700,
                  fontFamily: 'var(--font-mono)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  flexShrink: 0,
                }}
              >
                {viewerAvatarUrl ? (
                  <img
                    src={viewerAvatarUrl}
                    alt=""
                    width={24}
                    height={24}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  viewerLogin[0]?.toUpperCase()
                )}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  className="mono"
                  style={{
                    fontSize: 12,
                    color: 'var(--fg-0)',
                    fontWeight: 600,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  @{viewerLogin}
                </div>
                <DrawerSyncMeta
                  fetchedAt={fetchedAt}
                  refreshing={refreshing}
                  rateLimit={rateLimit}
                  rateLimited={rateLimited}
                  hasError={hasError}
                />
              </div>
            </div>
          )}

          {/* Scope switcher (when tracked orgs exist) */}
          {orgs.length > 0 && (
            <div style={{ padding: '6px 2px 2px' }}>
              <div
                style={{
                  fontSize: 10,
                  color: 'var(--fg-3)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  fontWeight: 600,
                  marginBottom: 6,
                  paddingLeft: 6,
                }}
              >
                Scope
              </div>
              <div
                role="tablist"
                aria-label="Scope"
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 3,
                  padding: 3,
                  background: 'var(--bg-2)',
                  border: '1px solid var(--line-1)',
                  borderRadius: 8,
                }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={scope === 'inbox'}
                  onClick={() => setScope('inbox')}
                  style={{
                    height: 34,
                    border: 'none',
                    borderRadius: 6,
                    background: scope === 'inbox' ? 'var(--bg-4)' : 'transparent',
                    color: scope === 'inbox' ? 'var(--fg-0)' : 'var(--fg-2)',
                    fontSize: 12,
                    fontWeight: scope === 'inbox' ? 600 : 400,
                    cursor: 'pointer',
                  }}
                >
                  Inbox only
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scope === 'all'}
                  onClick={() => setScope('all')}
                  style={{
                    height: 34,
                    border: 'none',
                    borderRadius: 6,
                    background: scope === 'all' ? 'var(--bg-4)' : 'transparent',
                    color: scope === 'all' ? 'var(--fg-0)' : 'var(--fg-2)',
                    fontSize: 12,
                    fontWeight: scope === 'all' ? 600 : 400,
                    cursor: 'pointer',
                  }}
                >
                  Team
                </button>
              </div>
            </div>
          )}

          <SidebarSection title="Views" />
          {views.map((v) => (
            <SidebarItem
              key={v.id}
              active={viewFilter === v.id}
              name={v.name}
              count={v.count}
              onClick={() => selectView(v.id)}
              icon={viewIcon(v.id)}
              touchHeight={40}
              compactDrawer
            />
          ))}

          {(repos.length > 0 || repoFilter) && (
            <>
              <SidebarSection title="Repositories" action={`${repos.length}`} />
              <SidebarItem
                name="All repositories"
                active={!repoFilter}
                icon={<IconRepo />}
                onClick={() => selectRepo(null)}
                touchHeight={38}
                compactDrawer
              />
              {repoFilter && !repoCounts.has(repoFilter) && (
                <SidebarItem
                  name={repoFilter}
                  title={repoFilter}
                  active
                  count={0}
                  mono
                  icon={<IconRepo />}
                  onClick={() => selectRepo(null)}
                  touchHeight={38}
                  compactDrawer
                />
              )}
              {repos.map((r) => (
                <SidebarItem
                  key={r[0]}
                  name={r[0].split('/').pop() ?? r[0]}
                  count={r[1]}
                  title={r[0]}
                  active={repoFilter === r[0]}
                  onClick={() => selectRepo(repoFilter === r[0] ? null : r[0])}
                  mono
                  icon={<IconRepo />}
                  touchHeight={38}
                  compactDrawer
                />
              ))}
            </>
          )}

          <span style={{ flex: 1, minHeight: 12 }} />

          {/* Drawer Footer Controls */}
          <div
            style={{
              borderTop: '1px solid var(--line-1)',
              paddingTop: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <button
              type="button"
              aria-pressed={hideDrafts}
              onClick={toggleHideDrafts}
              style={{
                height: 38,
                padding: '0 10px',
                borderRadius: 7,
                border: hideDrafts
                  ? '1px solid var(--info-line)'
                  : '1px solid var(--line-1)',
                background: hideDrafts ? 'var(--info-bg)' : 'var(--bg-2)',
                color: hideDrafts ? 'var(--info)' : 'var(--fg-1)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: 12.5,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              <span>
                Hide draft PRs
                {hideDrafts && hiddenDraftCount > 0 ? ` (${hiddenDraftCount})` : ''}
              </span>
              <span className="mono" style={{ fontSize: 11 }}>
                {hideDrafts ? 'ON' : 'OFF'}
              </span>
            </button>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 6,
              }}
            >
              <button
                type="button"
                onClick={toggleTheme}
                style={{
                  height: 38,
                  borderRadius: 7,
                  border: '1px solid var(--line-1)',
                  background: 'var(--bg-2)',
                  color: 'var(--fg-1)',
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
                {theme === 'dark' ? 'Light' : 'Dark'}
              </button>
              <button
                type="button"
                onClick={() => {
                  closeDrawer();
                  setSettingsOpen(true);
                }}
                style={{
                  height: 38,
                  borderRadius: 7,
                  border: '1px solid var(--line-1)',
                  background: 'var(--bg-2)',
                  color: 'var(--fg-1)',
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <SettingsIcon size={13} />
                Settings
              </button>
            </div>
          </div>
        </aside>
      </div>
    );
  }

  return (
    <aside
      style={{
        width: 228,
        overflowY: 'auto',
        borderRight: '1px solid var(--line-1)',
        background: 'var(--bg-1)',
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        padding: '12px 10px 12px 14px',
        gap: 4,
      }}
    >
      {/* Brand */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 9,
          height: 32,
          padding: '0 4px',
          marginBottom: 8,
        }}
      >
        <span
          style={{
            width: 18,
            height: 18,
            borderRadius: 5,
            background: 'linear-gradient(135deg, var(--accent), var(--violet))',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--accent-fg)',
            fontSize: 10,
            fontWeight: 700,
            fontFamily: 'var(--font-mono)',
          }}
        >
          ⌥
        </span>
        <span style={{ fontSize: 13, fontWeight: 600, letterSpacing: '-0.01em' }}>
          Perch
        </span>
      </div>

      {/* Viewer card */}
      {viewerLogin && (
        <div
          style={{
            padding: '6px 8px',
            marginBottom: 6,
            border: '1px solid var(--line-1)',
            borderRadius: 6,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: 'var(--bg-2)',
          }}
        >
          <span
            style={{
              width: 16,
              height: 16,
              borderRadius: 3,
              background: 'var(--violet)',
              color: '#0b0d10',
              fontSize: 10,
              fontWeight: 700,
              fontFamily: 'var(--font-mono)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            {viewerAvatarUrl ? (
              <img
                src={viewerAvatarUrl}
                alt=""
                width={16}
                height={16}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              viewerLogin[0]?.toUpperCase()
            )}
          </span>
          <span
            style={{
              fontSize: 12,
              color: 'var(--fg-0)',
              fontWeight: 500,
              fontFamily: 'var(--font-mono)',
            }}
          >
            {viewerLogin}
          </span>
        </div>
      )}

      <SidebarSection title="Views" />
      {views.map((v) => (
        <SidebarItem
          key={v.id}
          active={viewFilter === v.id}
          name={v.name}
          count={v.count}
          onClick={() =>
            setViewFilter(viewFilter === v.id && v.id !== 'inbox' ? 'inbox' : v.id)
          }
          icon={viewIcon(v.id)}
        />
      ))}

      {(repos.length > 0 || repoFilter) && (
        <>
          <SidebarSection title="Repositories" action={`${repos.length}`} />
          <SidebarItem
            name="All repositories"
            active={!repoFilter}
            icon={<IconRepo />}
            onClick={() => setRepoFilter(null)}
          />
          {repoFilter && !repoCounts.has(repoFilter) && (
            <SidebarItem
              name={repoFilter}
              title={repoFilter}
              active
              count={0}
              mono
              icon={<IconRepo />}
              onClick={() => setRepoFilter(null)}
            />
          )}
          {repos.map((r) => (
            <SidebarItem
              key={r[0]}
              name={r[0].split('/').pop() ?? r[0]}
              count={r[1]}
              title={r[0]}
              active={repoFilter === r[0]}
              onClick={() => setRepoFilter(repoFilter === r[0] ? null : r[0])}
              mono
              icon={<IconRepo />}
            />
          ))}
        </>
      )}

      <span style={{ flex: 1 }} />
    </aside>
  );
}

function DrawerSyncMeta({
  fetchedAt,
  refreshing,
  rateLimit,
  rateLimited,
  hasError,
}: {
  fetchedAt: number | null;
  refreshing: boolean;
  rateLimit?: PollingBudget;
  rateLimited: boolean;
  hasError: boolean;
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
  let dotColor = 'var(--ok)';
  let text = `Updated ${updatedLabel}`;

  if (!online) {
    dotColor = 'var(--err)';
    text = 'Offline';
  } else if (rateLimited) {
    dotColor = 'var(--warn)';
    text = 'Paused · rate limit';
  } else if (refreshing) {
    dotColor = 'var(--warn)';
    text = 'Refreshing…';
  } else if (hasError) {
    dotColor = 'var(--warn)';
  }

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 5,
        fontSize: 10.5,
        color: 'var(--fg-3)',
        marginTop: 2,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
    >
      <span
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: dotColor,
          flexShrink: 0,
        }}
      />
      <span>{text}</span>
      {rateLimit && (
        <span className="mono num" style={{ color: 'var(--fg-3)' }}>
          · {rateLimit.remaining.toLocaleString()} pts
        </span>
      )}
    </div>
  );
}

function SidebarSection({
  title,
  action,
}: {
  title: string;
  action?: string;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        padding: '12px 8px 4px 8px',
        fontSize: 10,
        color: 'var(--fg-3)',
        textTransform: 'uppercase',
        letterSpacing: '0.08em',
        fontWeight: 600,
      }}
    >
      {title}
      <span style={{ flex: 1 }} />
      {action && (
        <span className="mono" style={{ fontSize: 10, color: 'var(--fg-4)' }}>
          {action}
        </span>
      )}
    </div>
  );
}

function SidebarItem({
  name,
  count,
  active,
  icon,
  mono,
  title,
  onClick,
  touchHeight,
  compactDrawer,
}: {
  name: string;
  count?: number;
  active?: boolean;
  icon: React.ReactNode;
  mono?: boolean;
  title?: string;
  onClick?: () => void;
  touchHeight?: number;
  compactDrawer?: boolean;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      title={title}
      aria-label={onClick ? title ?? name : undefined}
      aria-pressed={onClick ? Boolean(active) : undefined}
      onClick={onClick}
      onKeyDown={onClick ? (event) => event.stopPropagation() : undefined}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: compactDrawer ? 10 : 9,
        height: touchHeight ?? 28,
        padding: compactDrawer ? '0 10px' : '0 8px',
        borderRadius: compactDrawer ? 7 : 'var(--r-1)',
        border: 'none',
        width: '100%',
        flexShrink: 0,
        textAlign: 'left',
        cursor: onClick ? 'pointer' : 'default',
        background: active ? 'var(--bg-3)' : 'transparent',
        color: active ? 'var(--fg-0)' : 'var(--fg-1)',
        position: 'relative',
      }}
    >
      {active && (
        <span
          style={{
            position: 'absolute',
            left: compactDrawer ? 0 : -14,
            top: compactDrawer ? 8 : 6,
            bottom: compactDrawer ? 8 : 6,
            width: compactDrawer ? 2.5 : 2,
            background: 'var(--accent)',
            borderRadius: '0 2px 2px 0',
          }}
        />
      )}
      <span
        style={{
          width: 14,
          height: 14,
          display: 'inline-flex',
          color: active ? 'var(--accent)' : 'var(--fg-2)',
        }}
      >
        {icon}
      </span>
      <span
        style={{
          fontSize: compactDrawer ? 13 : 12.5,
          fontWeight: active ? 500 : 400,
          fontFamily: mono ? 'var(--font-mono)' : 'var(--font-sans)',
          flex: 1,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {name}
      </span>
      {count != null && (
        <span
          className="mono num"
          style={{
            fontSize: 10.5,
            color: 'var(--fg-3)',
            minWidth: 18,
            textAlign: 'right',
          }}
        >
          {count}
        </span>
      )}
    </Tag>
  );
}

function IconInbox() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path
        d="M2 3h10v5l-3-1H5l-3 1V3z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
function IconBranch() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <circle cx="4" cy="3" r="1.3" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="4" cy="11" r="1.3" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="10" cy="5" r="1.3" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M4 4.5v5M4 9V7a2 2 0 012-2h2.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
function IconEye() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path
        d="M1.5 7s1.8-3.5 5.5-3.5S12.5 7 12.5 7 10.7 10.5 7 10.5 1.5 7 1.5 7z"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <circle cx="7" cy="7" r="1.5" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}
function IconRepo() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
      <path
        d="M3 2h7a1 1 0 011 1v9l-1.5-1-1.5 1-1.5-1-1.5 1V3a1 1 0 011-1zM3 2a1 1 0 00-1 1v9a1 1 0 001 1"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </svg>
  );
}
