import {
  useMutation,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import {
  rerunJob,
  rerunPipeline,
  rerunWorkflowRun,
  type RerunMode,
  type RerunResult,
} from '../lib/rerun';
import { useUIStore } from '../store';

export interface RerunPipelineVars {
  /** owner/name of the repo the PR lives in. */
  repoNameWithOwner: string;
  /** SHA of the PR's head commit — DashboardPR.headSha. */
  headSha: string;
  /** Whether to re-run all workflows or only failed jobs in failed workflows. */
  mode?: RerunMode;
}

export interface RerunWorkflowRunVars {
  repoNameWithOwner: string;
  runId: number;
  runName?: string | null;
  mode: RerunMode;
}

export interface RerunJobVars {
  repoNameWithOwner: string;
  jobId: number;
  jobName?: string;
}

function useInvalidateOnRerunSuccess() {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['pipeline'] }),
    ]);
  };
}

/**
 * Re-run Actions workflows for a PR's head commit (all jobs or failed jobs).
 * On success the dashboard and pipeline queries are invalidated so the CI chip
 * flips to "Running" on the next fetch instead of lying stale for a minute.
 */
export function useRerunPipeline(): UseMutationResult<
  RerunResult,
  Error,
  RerunPipelineVars
> {
  const token = useUIStore((s) => s.token);
  const onSuccess = useInvalidateOnRerunSuccess();

  return useMutation<RerunResult, Error, RerunPipelineVars>({
    mutationFn: async ({ repoNameWithOwner, headSha, mode = 'all' }) => {
      if (!token) throw new Error('Missing token');
      return rerunPipeline(token, repoNameWithOwner, headSha, mode);
    },
    onSuccess,
  });
}

/**
 * Re-run a single workflow run (all jobs or failed jobs + dependents).
 */
export function useRerunWorkflowRun(): UseMutationResult<
  void,
  Error,
  RerunWorkflowRunVars
> {
  const token = useUIStore((s) => s.token);
  const onSuccess = useInvalidateOnRerunSuccess();

  return useMutation<void, Error, RerunWorkflowRunVars>({
    mutationFn: async ({ repoNameWithOwner, runId, runName, mode }) => {
      if (!token) throw new Error('Missing token');
      return rerunWorkflowRun(token, repoNameWithOwner, runId, mode, runName);
    },
    onSuccess,
  });
}

/**
 * Re-run a single job (and its dependent downstream jobs) in a workflow run.
 */
export function useRerunJob(): UseMutationResult<void, Error, RerunJobVars> {
  const token = useUIStore((s) => s.token);
  const onSuccess = useInvalidateOnRerunSuccess();

  return useMutation<void, Error, RerunJobVars>({
    mutationFn: async ({ repoNameWithOwner, jobId, jobName }) => {
      if (!token) throw new Error('Missing token');
      return rerunJob(token, repoNameWithOwner, jobId, jobName);
    },
    onSuccess,
  });
}
