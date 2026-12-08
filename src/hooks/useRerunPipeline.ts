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
import { invalidateOpenDashboard, patchOpenDashboardPR } from './usePRs';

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
  headSha?: string;
  runId: number;
  runName?: string | null;
  mode: RerunMode;
}

export interface RerunJobVars {
  repoNameWithOwner: string;
  headSha?: string;
  jobId: number;
  jobName?: string;
}

function useHandleRerunSuccess() {
  const token = useUIStore((s) => s.token);
  const queryClient = useQueryClient();
  return (repoNameWithOwner: string, headSha?: string, patchPending = true) => {
    if (patchPending && headSha) {
      patchOpenDashboardPR(
        queryClient,
        (pr) =>
          pr.repoNameWithOwner === repoNameWithOwner && pr.headSha === headSha,
        (pr) => ({ ...pr, ciStatus: 'pending' })
      );
    }
    void invalidateOpenDashboard(queryClient);
    void queryClient.invalidateQueries({
      queryKey: headSha
        ? ['pipeline', token, repoNameWithOwner, headSha]
        : ['pipeline', token, repoNameWithOwner],
    });
  };
}

/**
 * Re-run Actions workflows for a PR's head commit (all jobs or failed jobs).
 * Patches the open cache immediately and invalidates only the open dashboard +
 * target PR's pipeline query.
 */
export function useRerunPipeline(): UseMutationResult<
  RerunResult,
  Error,
  RerunPipelineVars
> {
  const token = useUIStore((s) => s.token);
  const handleSuccess = useHandleRerunSuccess();

  return useMutation<RerunResult, Error, RerunPipelineVars>({
    mutationFn: async ({ repoNameWithOwner, headSha, mode = 'all' }) => {
      if (!token) throw new Error('Missing token');
      return rerunPipeline(token, repoNameWithOwner, headSha, mode);
    },
    onSuccess: (result, { repoNameWithOwner, headSha }) => {
      handleSuccess(repoNameWithOwner, headSha, result.started > 0);
    },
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
  const handleSuccess = useHandleRerunSuccess();

  return useMutation<void, Error, RerunWorkflowRunVars>({
    mutationFn: async ({ repoNameWithOwner, runId, runName, mode }) => {
      if (!token) throw new Error('Missing token');
      return rerunWorkflowRun(token, repoNameWithOwner, runId, mode, runName);
    },
    onSuccess: (_data, { repoNameWithOwner, headSha }) => {
      handleSuccess(repoNameWithOwner, headSha, true);
    },
  });
}

/**
 * Re-run a single job (and its dependent downstream jobs) in a workflow run.
 */
export function useRerunJob(): UseMutationResult<void, Error, RerunJobVars> {
  const token = useUIStore((s) => s.token);
  const handleSuccess = useHandleRerunSuccess();

  return useMutation<void, Error, RerunJobVars>({
    mutationFn: async ({ repoNameWithOwner, jobId, jobName }) => {
      if (!token) throw new Error('Missing token');
      return rerunJob(token, repoNameWithOwner, jobId, jobName);
    },
    onSuccess: (_data, { repoNameWithOwner, headSha }) => {
      handleSuccess(repoNameWithOwner, headSha, true);
    },
  });
}
