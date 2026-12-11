import type { DiffView } from './types/diff';
import { create } from 'zustand';
import { clampDiffFontSize, storage, type Scope, type Theme } from './lib/storage';
import type { CommitSortOrder } from './types/commits';
import type { DashboardUser } from './types/dashboard';
import type { SidebarView } from './lib/filtering';

interface UIState {
  token: string | null;
  theme: Theme;
  scope: Scope;
  orgs: string[];
  selectedPRId: string | null;
  detailOpen: boolean;
  settingsOpen: boolean;
  helpOpen: boolean;
  navDrawerOpen: boolean;
  searchQuery: string;
  viewFilter: SidebarView;
  staleOnly: boolean;
  authorFilter: DashboardUser | null;
  repoFilter: string | null;
  hideDrafts: boolean;
  collapsedBuckets: Set<string>;
  notificationsEnabled: boolean;
  /** Modal escapes its 1100x900 cap. Persisted — big-diff readers stay big. */
  diffMaximized: boolean;
  /** Diff type size in px, clamped to [DIFF_FONT_MIN, DIFF_FONT_MAX]. Persisted. */
  diffFontSize: number;
  /** File rail visible in the Diff tab. Persisted. */
  diffRailOpen: boolean;
  diffView: DiffView;
  setDiffView: (view: DiffView) => void;
  /** Remembered order for the Commits tab. */
  commitSortOrder: CommitSortOrder;
  setToken: (token: string | null) => void;
  setTheme: (theme: Theme) => void;
  setScope: (scope: Scope) => void;
  setOrgs: (orgs: string[]) => void;
  setSelectedPRId: (id: string | null) => void;
  setDetailOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setHelpOpen: (open: boolean) => void;
  setNavDrawerOpen: (open: boolean) => void;
  setSearchQuery: (q: string) => void;
  setViewFilter: (view: SidebarView) => void;
  setStaleOnly: (stale: boolean) => void;
  toggleStaleOnly: () => void;
  setAuthorFilter: (author: DashboardUser | null) => void;
  setRepoFilter: (repo: string | null) => void;
  setHideDrafts: (hide: boolean) => void;
  toggleHideDrafts: () => void;
  toggleBucket: (id: string) => void;
  expandBucket: (id: string) => void;
  setNotificationsEnabled: (enabled: boolean) => void;
  toggleDiffMaximized: () => void;
  toggleDiffRail: () => void;
  /** Step the diff font size by `delta`, clamping at both ends. */
  adjustDiffFontSize: (delta: number) => void;
  setCommitSortOrder: (order: CommitSortOrder) => void;
}

export const useUIStore = create<UIState>((set) => ({
  token: storage.getToken(),
  theme: storage.getTheme(),
  scope: storage.getScope(),
  orgs: storage.getOrgs(),
  selectedPRId: null,
  detailOpen: false,
  settingsOpen: false,
  helpOpen: false,
  navDrawerOpen: false,
  searchQuery: '',
  viewFilter: 'inbox',
  staleOnly: false,
  authorFilter: null,
  repoFilter: null,
  hideDrafts: storage.getHideDrafts(),
  notificationsEnabled: storage.getNotifications(),
  diffMaximized: storage.getDiffMaximized(),
  diffFontSize: storage.getDiffFontSize(),
  diffRailOpen: storage.getDiffRailOpen(),
  diffView: storage.getDiffView(),
  setDiffView: (diffView) => {
    storage.setDiffView(diffView);
    set({ diffView });
  },
  commitSortOrder: storage.getCommitSortOrder(),
  // Start with "Recently merged" folded since it's historical and not
  // the attention-first signal.
  collapsedBuckets: new Set<string>(['merged']),
  setToken: (token) => {
    if (token) storage.setToken(token);
    else storage.clearToken();
    set({ token });
  },
  setTheme: (theme) => {
    storage.setTheme(theme);
    applyTheme(theme);
    set({ theme });
  },
  setNotificationsEnabled: (enabled) => {
    storage.setNotifications(enabled);
    set({ notificationsEnabled: enabled });
  },
  setScope: (scope) => {
    storage.setScope(scope);
    set((state) => ({
      scope,
      repoFilter: state.scope === scope ? state.repoFilter : null,
      // Author filtering is a Team-view lens. Avoid carrying a hidden
      // teammate filter into the narrower Inbox dataset.
      authorFilter: state.scope === scope ? state.authorFilter : null,
    }));
  },
  setOrgs: (orgs) => {
    storage.setOrgs(orgs);
    set({ orgs });
  },
  toggleDiffMaximized: () =>
    set((s) => {
      const diffMaximized = !s.diffMaximized;
      storage.setDiffMaximized(diffMaximized);
      return { diffMaximized };
    }),
  toggleDiffRail: () =>
    set((s) => {
      const diffRailOpen = !s.diffRailOpen;
      storage.setDiffRailOpen(diffRailOpen);
      return { diffRailOpen };
    }),
  adjustDiffFontSize: (delta) =>
    set((s) => {
      const diffFontSize = clampDiffFontSize(s.diffFontSize + delta);
      if (diffFontSize === s.diffFontSize) return s;
      storage.setDiffFontSize(diffFontSize);
      return { diffFontSize };
    }),
  setCommitSortOrder: (commitSortOrder) => {
    storage.setCommitSortOrder(commitSortOrder);
    set({ commitSortOrder });
  },
  setSelectedPRId: (id) => set({ selectedPRId: id }),
  setDetailOpen: (open) => set({ detailOpen: open }),
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setHelpOpen: (open) => set({ helpOpen: open }),
  setNavDrawerOpen: (open) => set({ navDrawerOpen: open }),
  setSearchQuery: (q) => set({ searchQuery: q }),
  setViewFilter: (viewFilter) => set({ viewFilter }),
  setStaleOnly: (staleOnly) => set({ staleOnly }),
  toggleStaleOnly: () => set((s) => ({ staleOnly: !s.staleOnly })),
  setAuthorFilter: (authorFilter) => set({ authorFilter }),
  setRepoFilter: (repoFilter) => set({ repoFilter }),
  setHideDrafts: (hideDrafts) => {
    storage.setHideDrafts(hideDrafts);
    set({ hideDrafts });
  },
  toggleHideDrafts: () =>
    set((s) => {
      const hideDrafts = !s.hideDrafts;
      storage.setHideDrafts(hideDrafts);
      return { hideDrafts };
    }),
  toggleBucket: (id) =>
    set((s) => {
      const next = new Set(s.collapsedBuckets);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return { collapsedBuckets: next };
    }),
  expandBucket: (id) =>
    set((s) => {
      if (!s.collapsedBuckets.has(id)) return s;
      const next = new Set(s.collapsedBuckets);
      next.delete(id);
      return { collapsedBuckets: next };
    }),
}));

function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) {
    meta.content = theme === 'light' ? '#f6f5f2' : '#0b0d10';
  }
}

// Initialize the theme on import
if (typeof document !== 'undefined') {
  applyTheme(storage.getTheme());
}
