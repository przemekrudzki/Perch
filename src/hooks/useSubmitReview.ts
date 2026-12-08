import {
  useMutation,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { submitReview, type ReviewEvent } from '../lib/github';
import { useUIStore } from '../store';
import { invalidateOpenDashboard, patchOpenDashboardPR } from './usePRs';

export interface SubmitReviewVars {
  /** GraphQL node id of the PR — DashboardPR.id. */
  pullRequestId: string;
  /** The review verdict to submit. */
  event: ReviewEvent;
  /** Review message. Empty allowed for APPROVE; required for the others (gated upstream). */
  body: string;
}

const VIEWER_STATE_FOR_EVENT: Record<
  ReviewEvent,
  'approved' | 'changes' | 'commented'
> = {
  APPROVE: 'approved',
  REQUEST_CHANGES: 'changes',
  COMMENT: 'commented',
};

/**
 * Submit a PR review, patch the open cache immediately, and refresh the
 * open dashboard + conversation in the background so GitHub remains source of truth.
 */
export function useSubmitReview(): UseMutationResult<
  void,
  Error,
  SubmitReviewVars
> {
  const token = useUIStore((s) => s.token);
  const queryClient = useQueryClient();

  return useMutation<void, Error, SubmitReviewVars>({
    mutationFn: async ({ pullRequestId, event, body }) => {
      if (!token) throw new Error('Missing token');
      return submitReview(token, pullRequestId, event, body);
    },
    onSuccess: (_data, { pullRequestId, event }) => {
      patchOpenDashboardPR(
        queryClient,
        (pr) => pr.id === pullRequestId,
        (pr) => ({
          ...pr,
          viewerIsRequestedReviewer: false,
          viewerReviewState: VIEWER_STATE_FOR_EVENT[event],
          approvalState:
            event === 'REQUEST_CHANGES' ? 'changes' : pr.approvalState,
        })
      );
      void invalidateOpenDashboard(queryClient);
      void queryClient.invalidateQueries({
        queryKey: ['pr-conversation', token, pullRequestId],
      });
    },
  });
}
