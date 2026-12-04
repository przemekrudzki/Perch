import { describe, expect, it } from 'vitest';
import type { PipelineJob, PipelineRun } from './pipeline';
import {
  lastShutdownBefore,
  SANDBOX_JOB_NAME,
  sandboxSlug,
  sandboxStatus,
  sandboxUrl,
} from './sandbox';

describe('sandboxSlug', () => {
  it('replaces slashes the way the sandbox deploy Lambda does', () => {
    expect(sandboxSlug('feature/KRIT-123-foo')).toBe('feature-KRIT-123-foo');
  });

  it('keeps underscores and replaces dots', () => {
    expect(sandboxSlug('task/fix.v2_x')).toBe('task-fix-v2_x');
  });

  it('truncates to 64 characters', () => {
    expect(sandboxSlug('a'.repeat(70))).toHaveLength(64);
  });

  it('falls back to main for an empty branch', () => {
    expect(sandboxSlug('')).toBe('main');
  });
});

describe('sandboxUrl', () => {
  const pr = {
    repoNameWithOwner: 'kritikio/kritik',
    isMerged: false,
    headRefName: 'feature/KRIT-1',
  };

  it('builds the sandbox host for an open Kritik PR', () => {
    expect(sandboxUrl(pr)).toBe('https://feature-KRIT-1.sandbox.kritik.io');
  });

  it('returns null for other repositories', () => {
    expect(
      sandboxUrl({ ...pr, repoNameWithOwner: 'kritikio/infrastructure' })
    ).toBeNull();
  });

  it('returns null for merged PRs', () => {
    expect(sandboxUrl({ ...pr, isMerged: true })).toBeNull();
  });
});

function run(job: Partial<PipelineJob> | null): PipelineRun[] {
  const jobs: PipelineJob[] = [
    {
      id: 1,
      name: 'build',
      status: 'completed',
      conclusion: 'success',
      started_at: null,
      completed_at: null,
      html_url: 'https://github.com/kritikio/kritik/actions/runs/9/job/1',
      steps: [],
    },
  ];
  if (job)
    jobs.push({
      id: 2,
      name: SANDBOX_JOB_NAME,
      status: 'completed',
      conclusion: 'success',
      started_at: null,
      completed_at: null,
      html_url: 'https://github.com/kritikio/kritik/actions/runs/9/job/2',
      steps: [],
      ...job,
    });
  return [
    {
      id: 9,
      name: 'CI/CD',
      workflow_id: 1,
      status: 'completed',
      conclusion: 'success',
      html_url: 'https://github.com/kritikio/kritik/actions/runs/9',
      jobs,
    },
  ];
}

const WED_NOON = Date.parse('2026-12-02T12:00:00-08:00');
const minutesBefore = (now: number, m: number) =>
  new Date(now - m * 60_000).toISOString();

describe('sandboxStatus', () => {
  it('is unknown while CI data has not loaded', () => {
    expect(sandboxStatus(undefined, WED_NOON)).toBeNull();
  });

  it('is not deployed when the run has no deploy-to-sandbox job', () => {
    expect(sandboxStatus(run(null), WED_NOON)).toEqual({ kind: 'not-deployed' });
  });

  it.each(['skipped', 'cancelled'])('is not deployed when the job was %s', (conclusion) => {
    expect(sandboxStatus(run({ conclusion }), WED_NOON)).toEqual({
      kind: 'not-deployed',
    });
  });

  it.each(['queued', 'in_progress', 'waiting'])(
    'is deploying with no estimate while the job is %s (e.g. a new push)',
    (status) => {
      expect(sandboxStatus(run({ status, conclusion: null }), WED_NOON)).toEqual({
        kind: 'deploying',
        minutesLeft: null,
      });
    }
  );

  it('is deploying with minutes left within 15 minutes of the job finishing', () => {
    expect(
      sandboxStatus(run({ completed_at: minutesBefore(WED_NOON, 5) }), WED_NOON)
    ).toEqual({ kind: 'deploying', minutesLeft: 10 });
  });

  it('is live 15+ minutes after the job finished', () => {
    expect(
      sandboxStatus(run({ completed_at: minutesBefore(WED_NOON, 20) }), WED_NOON)
    ).toEqual({ kind: 'live' });
  });

  it('is stopped when the Friday 7pm shutdown passed since the deploy', () => {
    expect(
      sandboxStatus(
        run({ completed_at: '2026-12-04T18:00:00-08:00' }),
        Date.parse('2026-12-05T10:00:00-08:00')
      )
    ).toEqual({ kind: 'stopped' });
  });

  it('is live when deployed after the Friday shutdown', () => {
    expect(
      sandboxStatus(
        run({ completed_at: '2026-12-04T19:30:00-08:00' }),
        Date.parse('2026-12-05T10:00:00-08:00')
      )
    ).toEqual({ kind: 'live' });
  });

  it('is failed with the job link when the job failed', () => {
    expect(sandboxStatus(run({ conclusion: 'failure' }), WED_NOON)).toEqual({
      kind: 'failed',
      jobUrl: 'https://github.com/kritikio/kritik/actions/runs/9/job/2',
    });
  });
});

describe('lastShutdownBefore', () => {
  it('finds the same Friday at 7pm PDT after the March DST change', () => {
    expect(lastShutdownBefore(Date.parse('2026-03-13T20:00:00-07:00'))).toBe(
      Date.parse('2026-03-13T19:00:00-07:00')
    );
  });

  it('finds the previous Friday (PDT) just before 7pm PST in November', () => {
    expect(lastShutdownBefore(Date.parse('2026-11-06T18:59:00-08:00'))).toBe(
      Date.parse('2026-10-30T19:00:00-07:00')
    );
  });
});
