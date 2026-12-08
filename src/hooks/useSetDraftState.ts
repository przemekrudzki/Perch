import {
  useMutation,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { setDraftState } from '../lib/github';
import { useUIStore } from '../store';
import { invalidateOpenDashboard, patchOpenDashboardPR } from './usePRs';

export interface SetDraftStateVars {
  /** GraphQL node id of the PR — DashboardPR.id. */
  pullRequestId: string;
  /** Target state: true converts to draft, false marks ready for review. */
  draft: boolean;
}

/**
 * Flip a PR's draft state, patch the open cache immediately, and refresh
 * the open dashboard in the background.
 */
export function useSetDraftState(): UseMutationResult<
  void,
  Error,
  SetDraftStateVars
> {
  const token = useUIStore((s) => s.token);
  const queryClient = useQueryClient();

  return useMutation<void, Error, SetDraftStateVars>({
    mutationFn: async ({ pullRequestId, draft }) => {
      if (!token) throw new Error('Missing token');
      return setDraftState(token, pullRequestId, draft);
    },
    onSuccess: (_data, { pullRequestId, draft }) => {
      patchOpenDashboardPR(
        queryClient,
        (pr) => pr.id === pullRequestId,
        (pr) => ({ ...pr, isDraft: draft })
      );
      void invalidateOpenDashboard(queryClient);
    },
  });
}
