import type { PollingBudget } from '../lib/polling';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchDashboard, fetchMerged } from '../lib/github';
import { transformDashboard } from '../lib/transform';
import { createDashboardPolling, PollingPausedError } from '../lib/polling';
import { bucketize } from '../lib/bucketing';
import type { Bucket, DashboardPR } from '../types/dashboard';
import type { Scope } from '../lib/storage';

export interface DashboardData {
  viewer: { login: string; avatarUrl: string };
  prs: DashboardPR[];
  buckets: Bucket[];
  rateLimit: PollingBudget;
  fetchedAt: number;
}

interface Args {
  token: string | null;
  scope: Scope;
  orgs: string[];
  notificationsEnabled?: boolean;
}

function shouldRetryQuery(failureCount: number, err: Error): boolean {
  if (err instanceof PollingPausedError) return false;
  const msg = String(err?.message ?? err);
  if (msg.toLowerCase().includes('bad credentials')) return false;
  if (/\b401\b/.test(msg)) return false;
  return failureCount < 2;
}

export function usePRs({
  token,
  scope,
  orgs,
  notificationsEnabled = false,
}: Args) {
  const polling = useMemo(() => createDashboardPolling(), [token]);
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const effectiveScope: Scope = orgs.length === 0 ? 'inbox' : scope;
  const open = useQuery<DashboardData, Error>({
    queryKey: ['dashboard', token, effectiveScope, orgs.join(','), 'open'],
    enabled: Boolean(token),
    refetchInterval: () => polling.interval('open', visible ? 15_000 : 60_000),
    refetchIntervalInBackground: notificationsEnabled,
    refetchOnWindowFocus: true,
    staleTime: 15_000,
    queryFn: async ({ signal }) => {
      if (!token) throw new Error('Missing token');
      const res = await polling.run('open', () => fetchDashboard(token, {
        scope: effectiveScope,
        orgs,
      }, signal));
      const { viewer, prs, rateLimit } = transformDashboard(res);
      return {
        viewer,
        prs,
        buckets: bucketize(prs),
        rateLimit,
        fetchedAt: Date.now(),
      };
    },
    retry: shouldRetryQuery,
  });
  const merged = useQuery({
    queryKey: ['dashboard', token, effectiveScope, orgs.join(','), 'merged'],
    enabled: Boolean(token),
    refetchInterval: () => polling.interval('merged', 5 * 60_000),
    refetchIntervalInBackground: notificationsEnabled,
    staleTime: 5 * 60_000,
    queryFn: async ({ signal }) => {
      if (!token) throw new Error('Missing token');
      return transformDashboard(
        await polling.run('merged', () =>
          fetchMerged(token, { scope: effectiveScope, orgs }, signal)
        )
      );
    },
    retry: shouldRetryQuery,
    retryDelay: (attempt) => Math.min(2_000 * 2 ** attempt, 10_000),
  });
  const data = useMemo(() => {
    if (!open.data) return undefined;
    // A merged result wins over an older open snapshot of the same PR.
    const byId = new Map(open.data.prs.map((pr) => [pr.id, pr]));
    for (const pr of merged.data?.prs ?? []) byId.set(pr.id, pr);
    const prs = [...byId.values()];
    return { ...open.data, prs, buckets: bucketize(prs) };
  }, [open.data, merged.data]);
  const refetchOpen = open.refetch;
  const refetchMerged = merged.refetch;
  const refetch = useCallback(
    () => Promise.all([refetchOpen(), refetchMerged()]),
    [refetchOpen, refetchMerged]
  );
  return {
    ...open,
    data,
    refetch,
    mergedError: merged.error,
    mergedLoading: merged.isLoading,
    mergedFetching: merged.isFetching,
    hasMergedData: Boolean(merged.data),
    retryMerged: merged.refetch,
  };

}
