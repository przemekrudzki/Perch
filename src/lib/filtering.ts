import type { DashboardPR } from '../types/dashboard';
import { isStale } from './bucketing';

export type SidebarView = 'inbox' | 'mine' | 'review';

export interface PRFilters {
  query: string;
  authorLogin: string | null;
  repoNameWithOwner?: string | null;
  hideDrafts?: boolean;
  view?: SidebarView;
  staleOnly?: boolean;
}

/** Apply the dashboard's composable, client-side view filters. */
export function filterPRs(
  prs: readonly DashboardPR[],
  {
    query,
    authorLogin,
    repoNameWithOwner,
    hideDrafts = false,
    view = 'inbox',
    staleOnly = false,
  }: PRFilters
): DashboardPR[] {
  const normalizedQuery = query.trim().toLowerCase();
  const normalizedAuthor = authorLogin?.trim().toLowerCase() || null;

  const normalizedRepo = repoNameWithOwner?.trim().toLowerCase() || null;

  if (
    !normalizedQuery &&
    !normalizedAuthor &&
    !normalizedRepo &&
    !hideDrafts &&
    view === 'inbox' &&
    !staleOnly
  ) {
    return [...prs];
  }

  return prs.filter((pr) => {
    if (view === 'mine' && (pr.isMerged || !pr.viewerIsAuthor)) {
      return false;
    }

    if (view === 'review' && (pr.isMerged || pr.viewerIsAuthor)) {
      return false;
    }

    if (staleOnly && !isStale(pr)) {
      return false;
    }

    if (hideDrafts && pr.isDraft) {
      return false;
    }

    if (normalizedRepo && pr.repoNameWithOwner.toLowerCase() !== normalizedRepo) {
      return false;
    }

    if (
      normalizedAuthor &&
      pr.author.login.toLowerCase() !== normalizedAuthor
    ) {
      return false;
    }

    if (!normalizedQuery) return true;

    return (
      String(pr.number) === normalizedQuery.replace(/^#/, '') ||
      pr.title.toLowerCase().includes(normalizedQuery) ||
      pr.repoNameWithOwner.toLowerCase().includes(normalizedQuery) ||
      pr.author.login.toLowerCase().includes(normalizedQuery) ||
      pr.labels.some((label) =>
        label.name.toLowerCase().includes(normalizedQuery)
      )
    );
  });
}
