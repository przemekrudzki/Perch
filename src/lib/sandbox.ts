import type { DashboardPR } from '../types/dashboard';
import type { PipelineRun } from './pipeline';

/**
 * Kritik deploys every PR branch to `https://<slug>.sandbox.kritik.io`
 * (kritik `.github/workflows/ci.yml` → CodeBuild → the infrastructure repo's
 * sandbox-kritik deploy Lambda). These helpers mirror that naming.
 */
export const SANDBOX_DOMAIN = 'sandbox.kritik.io';
export const SANDBOX_REPO = 'kritikio/kritik';

/**
 * Same rule as `sanitize_branch` in the deploy Lambda. Kept identical on
 * purpose, including its quirks (underscores, 64-char cap), so the link
 * points where the Lambda actually routes.
 */
export function sandboxSlug(branch: string): string {
  return branch.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || 'main';
}

export function sandboxUrl(
  pr: Pick<DashboardPR, 'repoNameWithOwner' | 'isMerged' | 'headRefName'>
): string | null {
  if (pr.repoNameWithOwner !== SANDBOX_REPO || pr.isMerged) return null;
  return `https://${sandboxSlug(pr.headRefName)}.${SANDBOX_DOMAIN}`;
}

export const SANDBOX_JOB_NAME = 'deploy-to-sandbox';
/** CodeBuild + ECS rollout after the CI job hands off (kritik testing docs). */
export const SANDBOX_DEPLOY_MINUTES = 15;
/**
 * Infra scales every sandbox to zero nightly at 7pm Vancouver time
 * (infrastructure sandbox-kritik/eventbridge.tf; its README still says Friday).
 */
const SHUTDOWN_TZ = 'America/Vancouver';
const SHUTDOWN_HOUR = 19;

export type SandboxStatus =
  | { kind: 'not-deployed' }
  /** `minutesLeft` is null while the CI job itself is queued or running. */
  | { kind: 'deploying'; minutesLeft: number | null }
  | { kind: 'live' }
  /** The nightly shutdown ran after the last deploy. */
  | { kind: 'stopped' }
  | { kind: 'failed'; jobUrl: string };

/** Vancouver's UTC offset in minutes at `at` (e.g. -420 for PDT). */
function vancouverOffsetMinutes(at: number): number {
  const name =
    new Intl.DateTimeFormat('en-US', {
      timeZone: SHUTDOWN_TZ,
      timeZoneName: 'longOffset',
    })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const m = name.match(/GMT([+-])(\d{2}):(\d{2})/);
  if (!m) return 0;
  const minutes = Number(m[2]) * 60 + Number(m[3]);
  return m[1] === '-' ? -minutes : minutes;
}

/** Epoch ms of the most recent 19:00 Vancouver time at or before `now`. */
export function lastShutdownBefore(now: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: SHUTDOWN_TZ,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  const back = Number(parts.hour) < SHUTDOWN_HOUR ? 1 : 0;
  // 19:00 local expressed as if it were UTC, then shifted by the zone offset.
  const wallClock = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day) - back,
    SHUTDOWN_HOUR
  );
  return wallClock - vancouverOffsetMinutes(wallClock) * 60_000;
}

/**
 * Best guess at a PR's sandbox state from its latest CI runs. Perch can't
 * see AWS, so this only reads the `deploy-to-sandbox` job. `null` means the
 * CI data hasn't loaded (or failed to), so there is nothing to say yet.
 */
export function sandboxStatus(
  runs: PipelineRun[] | undefined,
  now = Date.now()
): SandboxStatus | null {
  if (!runs) return null;
  const job = runs
    .flatMap((run) => run.jobs)
    .find((candidate) => candidate.name === SANDBOX_JOB_NAME);
  if (job?.conclusion === 'failure') return { kind: 'failed', jobUrl: job.html_url };
  // GitHub only lists a `needs:` job once it is queued, so a fresh push or
  // re-run has no deploy job yet while `build` is still going.
  if (!job && runs.some((run) => run.status !== 'completed'))
    return { kind: 'deploying', minutesLeft: null };
  if (!job || job.conclusion === 'skipped' || job.conclusion === 'cancelled')
    return { kind: 'not-deployed' };
  if (job.status !== 'completed') return { kind: 'deploying', minutesLeft: null };

  const completed = job.completed_at ? Date.parse(job.completed_at) : NaN;
  if (!Number.isFinite(completed)) return { kind: 'live' };
  if (completed <= lastShutdownBefore(now)) return { kind: 'stopped' };
  const elapsedMinutes = (now - completed) / 60_000;
  if (elapsedMinutes < SANDBOX_DEPLOY_MINUTES)
    return {
      kind: 'deploying',
      minutesLeft: Math.ceil(SANDBOX_DEPLOY_MINUTES - elapsedMinutes),
    };
  return { kind: 'live' };
}
