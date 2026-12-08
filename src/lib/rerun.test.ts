import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatRerunError,
  hasFailedJobs,
  isFailedRun,
  planRerun,
  rerunJob,
  rerunPipeline,
  rerunWorkflowRun,
  type GhWorkflowRun,
} from './rerun';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function run(
  id: number,
  workflowId: number,
  status: string,
  name = `wf-${workflowId}`,
  conclusion: string | null = null
): GhWorkflowRun {
  return { id, workflow_id: workflowId, status, name, conclusion };
}

describe('isFailedRun & hasFailedJobs', () => {
  it('detects terminal failed conclusions only', () => {
    expect(isFailedRun({ status: 'completed', conclusion: 'failure' })).toBe(true);
    expect(isFailedRun({ status: 'completed', conclusion: 'timed_out' })).toBe(true);
    expect(isFailedRun({ status: 'completed', conclusion: 'startup_failure' })).toBe(true);

    expect(isFailedRun({ status: 'completed', conclusion: 'success' })).toBe(false);
    expect(isFailedRun({ status: 'completed', conclusion: 'skipped' })).toBe(false);
    expect(isFailedRun({ status: 'completed', conclusion: 'cancelled' })).toBe(false);
    expect(isFailedRun({ status: 'completed', conclusion: 'neutral' })).toBe(false);
    expect(isFailedRun({ status: 'completed', conclusion: null })).toBe(false);
    expect(isFailedRun({ status: 'in_progress', conclusion: 'failure' })).toBe(false);
  });

  it('checks whether any job in a list failed', () => {
    expect(
      hasFailedJobs([
        { status: 'completed', conclusion: 'success' },
        { status: 'completed', conclusion: 'skipped' },
      ])
    ).toBe(false);
    expect(
      hasFailedJobs([
        { status: 'completed', conclusion: 'success' },
        { status: 'completed', conclusion: 'failure' },
      ])
    ).toBe(true);
    expect(hasFailedJobs([])).toBe(false);
  });
});

describe('planRerun', () => {
  it('returns an empty plan for no runs', () => {
    expect(planRerun([])).toEqual({ targets: [], inProgress: [] });
  });

  it('targets the latest completed run of each workflow', () => {
    const plan = planRerun([
      run(10, 1, 'completed', 'ci'),
      run(11, 2, 'completed', 'deploy'),
    ]);
    expect(plan.targets.map((r) => r.id).sort()).toEqual([10, 11]);
    expect(plan.inProgress).toEqual([]);
  });

  it('keeps only the latest run per workflow', () => {
    const plan = planRerun([
      run(10, 1, 'completed'),
      run(15, 1, 'completed'), // re-run of the same workflow — newer wins
      run(12, 1, 'completed'),
    ]);
    expect(plan.targets).toHaveLength(1);
    expect(plan.targets[0]!.id).toBe(15);
  });

  it('order of the input list does not matter', () => {
    const plan = planRerun([run(15, 1, 'completed'), run(10, 1, 'completed')]);
    expect(plan.targets[0]!.id).toBe(15);
  });

  it('skips workflows whose latest run is still in progress', () => {
    const plan = planRerun([
      run(10, 1, 'completed'),
      run(20, 2, 'in_progress'),
      run(30, 3, 'queued'),
    ]);
    expect(plan.targets.map((r) => r.id)).toEqual([10]);
    expect(plan.inProgress.map((r) => r.id).sort()).toEqual([20, 30]);
  });

  it('does not target an older completed run when a newer one is running', () => {
    // Workflow 1 finished once, then someone re-ran it and it's still
    // going — there's nothing to do for that workflow.
    const plan = planRerun([
      run(10, 1, 'completed'),
      run(20, 1, 'in_progress'),
    ]);
    expect(plan.targets).toEqual([]);
    expect(plan.inProgress.map((r) => r.id)).toEqual([20]);
  });

  it('in failed mode, targets only latest completed failed runs', () => {
    const plan = planRerun(
      [
        run(10, 1, 'completed', 'ci', 'failure'),
        run(11, 2, 'completed', 'lint', 'success'),
        run(12, 3, 'completed', 'cancel', 'cancelled'),
        run(13, 4, 'completed', 'e2e', 'timed_out'),
        run(14, 5, 'in_progress', 'deploy', null),
      ],
      'failed'
    );
    expect(plan.targets.map((r) => r.id).sort()).toEqual([10, 13]);
    expect(plan.inProgress.map((r) => r.id)).toEqual([14]);
  });

  it('in failed mode, ignores older failed runs superseded by newer green or running runs', () => {
    const plan = planRerun(
      [
        run(10, 1, 'completed', 'ci', 'failure'),
        run(20, 1, 'completed', 'ci', 'success'),
        run(30, 2, 'completed', 'deploy', 'failure'),
        run(40, 2, 'in_progress', 'deploy', null),
      ],
      'failed'
    );
    expect(plan.targets).toEqual([]);
    expect(plan.inProgress.map((r) => r.id)).toEqual([40]);
  });
});

describe('rerun REST actions', () => {
  it('rerunPipeline("all") posts to /rerun for each latest completed run', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          workflow_runs: [
            run(10, 1, 'completed', 'ci', 'success'),
            run(11, 2, 'completed', 'e2e', 'failure'),
          ],
        })
      )
      .mockResolvedValue(new Response(null, { status: 201 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await rerunPipeline('tok', 'org/repo', 'abc123', 'all');
    expect(result).toEqual({ started: 2, skippedInProgress: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1]![0]).toBe(
      'https://api.github.com/repos/org/repo/actions/runs/10/rerun'
    );
    expect(fetchMock.mock.calls[2]![0]).toBe(
      'https://api.github.com/repos/org/repo/actions/runs/11/rerun'
    );
  });

  it('rerunPipeline("failed") posts to /rerun-failed-jobs only for failed runs', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          workflow_runs: [
            run(10, 1, 'completed', 'ci', 'success'),
            run(11, 2, 'completed', 'e2e', 'failure'),
          ],
        })
      )
      .mockResolvedValueOnce(new Response(null, { status: 201 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await rerunPipeline('tok', 'org/repo', 'abc123', 'failed');
    expect(result).toEqual({ started: 1, skippedInProgress: 0 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]![0]).toBe(
      'https://api.github.com/repos/org/repo/actions/runs/11/rerun-failed-jobs'
    );
  });

  it('rerunPipeline("failed") throws when no workflow runs failed', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      Response.json({
        workflow_runs: [run(10, 1, 'completed', 'ci', 'success')],
      })
    ) as unknown as typeof fetch;

    await expect(
      rerunPipeline('tok', 'org/repo', 'abc123', 'failed')
    ).rejects.toThrow('No failed workflow runs found for the latest commit.');
  });

  it('rerunPipeline("failed") reports skippedInProgress when only running workflows exist', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      Response.json({
        workflow_runs: [run(20, 1, 'in_progress', 'ci', null)],
      })
    ) as unknown as typeof fetch;

    const result = await rerunPipeline('tok', 'org/repo', 'abc123', 'failed');
    expect(result).toEqual({ started: 0, skippedInProgress: 1 });
  });

  it('rerunWorkflowRun hits /rerun or /rerun-failed-jobs depending on mode', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 201 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await rerunWorkflowRun('tok', 'org/repo', 42, 'failed', 'CI');
    await rerunWorkflowRun('tok', 'org/repo', 42, 'all', 'CI');

    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://api.github.com/repos/org/repo/actions/runs/42/rerun-failed-jobs'
    );
    expect(fetchMock.mock.calls[1]![0]).toBe(
      'https://api.github.com/repos/org/repo/actions/runs/42/rerun'
    );
  });

  it('rerunJob posts to /actions/jobs/{id}/rerun', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 201 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await rerunJob('tok', 'org/repo', 999, 'unit-tests');
    expect(fetchMock.mock.calls[0]![0]).toBe(
      'https://api.github.com/repos/org/repo/actions/jobs/999/rerun'
    );
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'POST' });
  });
});

describe('formatRerunError', () => {
  it('returns null when error is null', () => {
    expect(formatRerunError(null, 'ghp_1234567890')).toBeNull();
  });

  it('redacts the token and adds scope guidance on 403 errors', () => {
    const token = 'ghp_secret123456';
    const msg = formatRerunError(
      new Error(`GitHub re-run failed: 403 Forbidden for ${token}`),
      token
    );
    expect(msg).not.toContain(token);
    expect(msg).toContain('ghp_…3456');
    expect(msg).toContain('Actions: Read and write');
  });
});
