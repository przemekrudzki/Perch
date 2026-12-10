import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyPipelineItem,
  fetchPipeline,
  pipelineDuration,
  summarizeJobs,
  type PipelineJob,
} from './pipeline';

const job = (
  status: string,
  conclusion: string | null = null,
): PipelineJob => ({
  id: 1,
  name: 'Tests',
  status,
  conclusion,
  html_url: '',
  steps: [],
  started_at: null,
  completed_at: null,
});
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('pipeline progress', () => {
  it('counts terminal jobs as complete without treating failure or skipped as success', () => {
    expect(
      summarizeJobs([
        job('completed', 'success'),
        job('completed', 'failure'),
        job('completed', 'skipped'),
        job('in_progress'),
        job('waiting'),
        job('queued'),
      ]),
    ).toEqual({ total: 6, completed: 3, running: 1, queued: 2 });
    expect(summarizeJobs([])).toEqual({
      total: 0,
      completed: 0,
      running: 0,
      queued: 0,
    });
  });
  it('measures elapsed time and freezes completed durations', () => {
    expect(
      pipelineDuration(
        '2026-10-28T10:00:00Z',
        null,
        Date.parse('2026-10-28T10:01:12Z'),
      ),
    ).toBe('1m 12s');
    expect(
      pipelineDuration('2026-10-28T10:00:00Z', '2026-10-28T10:00:18Z'),
    ).toBe('18s');
    expect(pipelineDuration(null, null)).toBe('');
    expect(pipelineDuration('invalid', null)).toBe('');
  });
  it('paginates jobs and loads only the latest run of each workflow', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const page = new URL(url).searchParams.get('page');
      if (url.includes('runs?head_sha=')) {
        return Response.json({
          workflow_runs: [
            { id: 1, workflow_id: 10, status: 'completed' },
            { id: 2, workflow_id: 10, status: 'in_progress' },
            { id: 3, workflow_id: 20, status: 'queued' },
          ],
        });
      }
      if (url.includes('runs/2/jobs') && page === '1') {
        return Response.json({
          jobs: Array.from({ length: 100 }, (_, id) => ({
            ...job('completed', 'success'),
            id,
          })),
        });
      }
      if (url.includes('runs/2/jobs') && page === '2') {
        return Response.json({ jobs: [job('in_progress')] });
      }
      return Response.json({ jobs: [] });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const runs = await fetchPipeline('secret-token', 'owner/repo', 'abc');
    expect(runs.map((run) => run.id)).toEqual([2, 3]);
    expect(runs[0].jobs).toHaveLength(101);
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes('runs/2/jobs?filter=latest') && u.includes('&page=1'))).toBe(true);
    expect(urls.some((u) => u.includes('runs/2/jobs?filter=latest') && u.includes('&page=2'))).toBe(true);
    expect(urls.some((u) => u.includes('runs/1/jobs'))).toBe(false);
  });
  it('does not expose response bodies on permission failures', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        new Response('secret-token', { status: 403 }),
      ) as unknown as typeof fetch;
    await expect(
      fetchPipeline('secret-token', 'owner/repo', 'abc'),
    ).rejects.toThrow('Check Actions read access');
    await expect(
      fetchPipeline('secret-token', 'owner/repo', 'abc'),
    ).rejects.not.toThrow('secret-token');
  });

  it('fetches jobs for multiple workflows in parallel while preserving run order', async () => {
    let resolveFirst!: (res: Response) => void;
    let firstSettled = false;
    const settleFirst = (res: Response) => {
      if (!firstSettled) {
        firstSettled = true;
        resolveFirst(res);
      }
    };
    const firstJobsPromise = new Promise<Response>((resolve) => {
      resolveFirst = resolve;
    });
    let markSecondDispatched!: () => void;
    const secondDispatched = new Promise<void>((resolve) => {
      markSecondDispatched = resolve;
    });

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('runs?head_sha=')) {
        return Response.json({
          workflow_runs: [
            { id: 10, workflow_id: 1, status: 'completed', name: 'CI' },
            { id: 20, workflow_id: 2, status: 'completed', name: 'Deploy' },
          ],
        });
      }
      if (url.includes('runs/10/jobs')) {
        return firstJobsPromise;
      }
      if (url.includes('runs/20/jobs')) {
        markSecondDispatched();
        return Response.json({
          jobs: [{ ...job('completed', 'success'), id: 200 }],
        });
      }
      return Response.json({ jobs: [] });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const pipelinePromise = fetchPipeline('tok', 'owner/repo', 'abc');
    try {
      // Second run's job request must be dispatched before the first resolves.
      await secondDispatched;
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      settleFirst(
        Response.json({
          jobs: [{ ...job('completed', 'success'), id: 100 }],
        }),
      );
    }

    const runs = await pipelinePromise;
    expect(runs.map((r) => r.id)).toEqual([10, 20]);
    expect(runs[0]!.jobs[0]!.id).toBe(100);
    expect(runs[1]!.jobs[0]!.id).toBe(200);
  });

  it('classifies only real failed conclusions as failure', () => {
    expect(classifyPipelineItem({ status: 'completed', conclusion: 'success' })).toBe('success');

    expect(classifyPipelineItem({ status: 'completed', conclusion: 'failure' })).toBe('failure');
    expect(classifyPipelineItem({ status: 'completed', conclusion: 'timed_out' })).toBe('failure');
    expect(classifyPipelineItem({ status: 'completed', conclusion: 'startup_failure' })).toBe('failure');

    expect(classifyPipelineItem({ status: 'completed', conclusion: 'skipped' })).toBe('neutral');
    expect(classifyPipelineItem({ status: 'completed', conclusion: 'neutral' })).toBe('neutral');
    expect(classifyPipelineItem({ status: 'completed', conclusion: 'cancelled' })).toBe('neutral');
    expect(classifyPipelineItem({ status: 'completed', conclusion: 'stale' })).toBe('neutral');
    expect(classifyPipelineItem({ status: 'completed', conclusion: 'action_required' })).toBe('neutral');
    expect(classifyPipelineItem({ status: 'completed', conclusion: null })).toBe('neutral');

    expect(classifyPipelineItem({ status: 'in_progress', conclusion: null })).toBe('running');
    expect(classifyPipelineItem({ status: 'queued', conclusion: null })).toBe('queued');
    expect(classifyPipelineItem({ status: 'waiting', conclusion: null })).toBe('queued');
  });
});
