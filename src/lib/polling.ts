import { redactToken } from './storage';

/** GitHub's measured cost and remaining hourly GraphQL budget. */
export interface PollingBudget {
  cost: number;
  remaining: number;
  resetAt: string;
}

export class PollingPausedError extends Error {
  constructor(public readonly retryAt: number) {
    super('GitHub rate limit reached. Refresh will resume automatically.');
  }
}

export function budgetInterval(budget: PollingBudget | undefined, base: number, now: number): number {
  if (!budget) return Math.max(base, 60_000);
  const untilReset = Date.parse(budget.resetAt) - now;
  if (!Number.isFinite(untilReset) || untilReset <= 0) return base;
  // Reserve half the remaining budget for merged PRs, details, and other clients.
  if (budget.remaining < Math.max(1, budget.cost)) return Math.max(base, untilReset + 1_000);
  return Math.max(base, Math.ceil(Math.max(1, budget.cost) * untilReset / (budget.remaining * 0.5)));
}

export function rateLimitRetryAt(error: unknown, now: number, failures: number): number | undefined {
  const err = error as {
    message?: string;
    response?: { status?: number; headers?: Headers; errors?: { type?: string; message?: string }[] };
  } | null;
  const headers = err?.response?.headers;
  const remaining = headers?.get('x-ratelimit-remaining');
  const limited = remaining === '0' || err?.response?.status === 429 ||
    err?.response?.errors?.some((item) => item.type === 'RATE_LIMITED') ||
    /rate.?limit|secondary rate|abuse detection/i.test(err?.message ?? '');
  if (!limited) return undefined;
  const reset = remaining === '0' ? (Number(headers?.get('x-ratelimit-reset')) || 0) * 1_000 : 0;
  const retry = (Number(headers?.get('retry-after')) || 0) * 1_000;
  return Math.max(now + Math.min(60_000 * 2 ** failures, 3_600_000), reset + 1_000, now + retry);
}

/** Shared by the open and merged queries, including manual/focus refreshes. */
export function createDashboardPolling() {
  let budget: PollingBudget | undefined;
  const costs = { open: 0, merged: 0 };
  let retryAt = 0;
  let failures = 0;
  return {
    interval(kind: 'open' | 'merged', base: number, now = Date.now()) {
      return Math.max(
        retryAt - now,
        budgetInterval(budget && { ...budget, cost: costs[kind] || budget.cost }, base, now),
      );
    },
    async run<T extends { rateLimit: PollingBudget }>(kind: 'open' | 'merged', fetch: () => Promise<T>): Promise<T> {
      if (Date.now() < retryAt) throw new PollingPausedError(retryAt);
      try {
        const result = await fetch();
        const next = result.rateLimit;
        // Concurrent responses can arrive out of order within the same window.
        budget = budget?.resetAt === next.resetAt
          ? { ...next, remaining: Math.min(budget.remaining, next.remaining) }
          : next;
        costs[kind] = next.cost;
        if (next.remaining === 0) retryAt = Date.parse(next.resetAt) + 1_000;
        failures = 0;
        return result;
      } catch (error) {
        const nextRetry = rateLimitRetryAt(error, Date.now(), failures);
        if (nextRetry !== undefined) {
          retryAt = Math.max(retryAt, nextRetry);
          failures++;
          throw new PollingPausedError(retryAt);
        }
        throw error;
      }
    },
  };
}

export interface FriendlyError {
  body: string;
  detail?: string;
}

function sanitizeErrorMessage(raw: string, token: string | null): string {
  const redacted = token ? raw.split(token).join(redactToken(token)) : raw;
  const compact = redacted.replace(/\s+/g, ' ').trim();
  return compact.length > 180 ? `${compact.slice(0, 177)}…` : compact;
}

/**
 * Translate raw browser / GraphQL fetch errors into an actionable explanation
 * for dashboard banners while preserving a redacted technical detail line.
 */
export function describeGitHubError(
  error: Error,
  opts: {
    token: string | null;
    online?: boolean;
    hasCachedData?: boolean;
    now?: number;
  }
): FriendlyError {
  const now = opts.now ?? Date.now();
  const online =
    opts.online ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);
  const sanitized = sanitizeErrorMessage(
    error.message || 'Unknown error',
    opts.token
  );
  const cachedNote = opts.hasCachedData
    ? ' Previously loaded PRs remain visible while Perch retries automatically.'
    : '';

  if (error instanceof PollingPausedError) {
    const waitMs = Math.max(0, error.retryAt - now);
    const waitMinutes = Math.ceil(waitMs / 60_000);
    const when =
      waitMinutes <= 1 ? 'in under a minute' : `in about ${waitMinutes} min`;
    return {
      body: `GitHub's API rate limit was reached. Auto-refresh is paused and will resume automatically ${when}.`,
    };
  }

  if (/rate.?limit|secondary rate|abuse detection|\b429\b/i.test(sanitized)) {
    return {
      body: "GitHub's API rate limit was reached. Perch will back off automatically; switching from Team scope to My Inbox can also lower request volume.",
      detail: sanitized,
    };
  }

  if (online === false) {
    return {
      body: 'You appear to be offline. Perch will refresh automatically once your internet connection returns.',
    };
  }

  if (/failed to fetch|load failed|networkerror|network request failed/i.test(sanitized)) {
    return {
      body: `Couldn't reach api.github.com. This usually happens due to a brief Wi-Fi/VPN drop or laptop wake-up, a GitHub gateway timeout (502/504), or a browser extension blocking api.github.com.${cachedNote}`,
      detail: sanitized,
    };
  }

  if (/\b50[0234]\b|bad gateway|gateway timeout|service unavailable|timed?\s*out|something went wrong/i.test(sanitized)) {
    return {
      body: `GitHub returned a temporary server error. This is on GitHub's side — Perch will retry automatically, or check githubstatus.com if it keeps happening.${cachedNote}`,
      detail: sanitized,
    };
  }

  if (/\b401\b|bad credentials/i.test(sanitized)) {
    return {
      body: "GitHub rejected your Personal Access Token. Check that it hasn't expired or been revoked, then update it in Settings.",
    };
  }

  if (/\b403\b|forbidden|saml|sso|resource not accessible/i.test(sanitized)) {
    if (/saml|sso/i.test(sanitized)) {
      return {
        body: 'Your organization requires SAML SSO authorization for this Personal Access Token. Authorize the token for your org on GitHub.',
        detail: sanitized,
      };
    }
    return {
      body: 'Your token lacks permission for one or more repositories. Classic tokens need the "repo" scope; fine-grained tokens need "Pull requests: Read".',
      detail: sanitized,
    };
  }

  return { body: sanitized };
}
