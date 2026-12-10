import { describe, expect, it } from 'vitest';
import { transformDashboard, buildTimeline, resolveCIStatus } from './transform';
import type {
  GqlConversation,
  GqlDashboardResponse,
  GqlPullRequest,
  GqlPRSummary,
  GqlStatusCheckRollup,
} from '../types/github';

function makeGqlPR(overrides: Partial<GqlPullRequest> = {}): GqlPullRequest {
  const now = new Date().toISOString();
  const base: GqlPullRequest = {
    id: 'PR_1',
    number: 1,
    title: 'Example',
    url: 'https://github.com/example/repo/pull/1',
    isDraft: false,
    state: 'OPEN',
    mergeable: 'MERGEABLE',
    updatedAt: now,
    createdAt: now,
    mergedAt: null,
    additions: 0,
    deletions: 0,
    changedFiles: 0,
    totalCommentsCount: 0,
    body: '',
    headRefName: 'feature/example',
    headRefOid: 'abc123def456',
    baseRefName: 'main',
    repository: {
      nameWithOwner: 'example/repo',
      isArchived: false,
      mergeCommitAllowed: true,
      squashMergeAllowed: true,
      rebaseMergeAllowed: true,
    },
    author: { login: 'alice' },
    assignees: { nodes: [] },
    reviewRequests: { nodes: [] },
    reviews: { nodes: [] },
    comments: { nodes: [] },
    commits: {
      totalCount: 1,
      nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }],
    },
    headRef: { target: { committedDate: now } },
    labels: { nodes: [] },
  };
  return { ...base, ...overrides };
}

function makeResponse(prs: GqlPullRequest[]): GqlDashboardResponse {
  return {
    viewer: {
      login: 'me',
      avatarUrl: '',
      pullRequests: { nodes: prs },
    },
    reviewRequested: { nodes: [] },
    mergedAuthored: { nodes: [] },
    mergedReviewed: { nodes: [] },
    rateLimit: { cost: 1, remaining: 5000, resetAt: new Date().toISOString() },
  };
}

describe('transformDashboard', () => {
  it('transforms an open-only response without conversation bodies', () => {
    const summary: GqlPRSummary = {
      ...makeGqlPR({ body: 'See KRIT-123', totalCommentsCount: 42 }),
      comments: { nodes: [
        { createdAt: '2026-09-10T12:00:00Z', author: { login: 'teammate' } },
        { createdAt: '2026-09-10T13:00:00Z', author: { login: 'me' } },
      ] },
      reviews: { nodes: [{
        id: 'review', author: { login: 'reviewer' }, state: 'APPROVED',
        submittedAt: '2026-09-10T10:00:00Z',
        comments: { nodes: [{ createdAt: '2026-09-10T11:00:00Z' }] },
      }] },
    };
    const response = makeResponse([]);
    delete response.mergedAuthored;
    delete response.mergedReviewed;
    response.viewer.pullRequests.nodes = [summary];
    const pr = transformDashboard(response).prs[0]!;
    expect(pr.approvalCount).toBe(1);
    expect(pr.commentCount).toBe(42);
    expect(pr.lastCommentAt).toBe('2026-09-10T13:00:00Z');
    expect(pr.lastForeignCommentAt).toBe('2026-09-10T12:00:00Z');
    expect(pr.jiraTicketKey).toBe('KRIT-123');
    expect(pr.timeline).toEqual([]);
  });

  it('infers the Jira ticket from branch, title, then description', () => {
    const fromBranch = makeGqlPR({
      id: 'BRANCH',
      headRefName: 'feature/krit-1431-discard-draft',
      title: 'KRIT-1460 Add attachment drawer',
      body: 'Resolves KRIT-1314.',
    });
    const fromTitle = makeGqlPR({
      id: 'TITLE',
      headRefName: 'feature/attachment-drawer',
      title: 'KRIT-1460 Add attachment drawer',
      body: 'Resolves KRIT-1314.',
    });
    const fromBody = makeGqlPR({
      id: 'BODY',
      headRefName: 'feature/attachment-drawer',
      title: 'Add attachment drawer',
      body: 'Resolves KRIT-1314.',
    });
    const withoutTicket = makeGqlPR({ id: 'NONE' });

    const out = transformDashboard(
      makeResponse([fromBranch, fromTitle, fromBody, withoutTicket])
    );

    expect(out.prs.map((pr) => [pr.id, pr.jiraTicketKey])).toEqual([
      ['BRANCH', 'KRIT-1431'],
      ['TITLE', 'KRIT-1460'],
      ['BODY', 'KRIT-1314'],
      ['NONE', null],
    ]);
  });

  it('drops PRs from archived repositories', () => {
    const active = makeGqlPR({ id: 'LIVE' });
    const archived = makeGqlPR({
      id: 'DEAD',
      repository: {
        nameWithOwner: 'example/old',
        isArchived: true,
        mergeCommitAllowed: true,
        squashMergeAllowed: true,
        rebaseMergeAllowed: true,
      },
    });
    const out = transformDashboard(makeResponse([active, archived]));
    expect(out.prs.map((p) => p.id)).toEqual(['LIVE']);
  });

  it('uses the first merge method enabled by the repository', () => {
    const squashOnly = makeGqlPR({
      repository: {
        nameWithOwner: 'example/repo',
        isArchived: false,
        mergeCommitAllowed: false,
        squashMergeAllowed: true,
        rebaseMergeAllowed: false,
      },
    });

    expect(transformDashboard(makeResponse([squashOnly])).prs[0]!.mergeMethod).toBe(
      'SQUASH',
    );
  });

  it('builds a timeline: opened + reviews + comments, sorted by time', () => {
    const t0 = '2026-04-20T10:00:00Z';
    const t1 = '2026-04-20T11:00:00Z';
    const t2 = '2026-04-20T12:00:00Z';
    const t3 = '2026-04-20T13:00:00Z';
    const pr: GqlConversation = {
      ...makeGqlPR({
        createdAt: t0,
        updatedAt: t3,
        body: '![Opening screenshot](https://example.com/description.png)',
        reviews: {
          nodes: [
            {
              id: 'R1',
              author: { login: 'bob' },
              state: 'CHANGES_REQUESTED',
              submittedAt: t1,
              body: 'Please fix the migration',
              bodyHTML: '<p>Please fix the migration</p>',
              comments: { nodes: [] },
            },
            {
              id: 'R2',
              author: { login: 'carol' },
              state: 'COMMENTED',
              submittedAt: t2,
              body: '',
              comments: { nodes: [] },
            },
          ],
        },
        comments: {
          nodes: [
            {
              id: 'C1',
              author: { login: 'dave' },
              body: 'Thanks for the fix!',
              bodyHTML: '<p>Thanks for the fix!</p>',
              createdAt: t3,
            },
          ],
        },
      }),
      bodyHTML: '<img alt="Opening screenshot" src="https://example.com/description.png">',
    };
    const tl = buildTimeline(pr);
    expect(tl.map((e) => e.kind)).toEqual([
      'opened',
      'review-changes',
      'comment',
    ]);
    expect(tl[1]!.body).toBe('Please fix the migration');
    expect(tl.map((event) => event.bodyHTML)).toEqual([
      pr.bodyHTML,
      '<p>Please fix the migration</p>',
      '<p>Thanks for the fix!</p>',
    ]);
  });

  it('excludes the PR author from reviewer/approval tallies', () => {
    // Author somehow surfaces in the reviews connection (e.g. they
    // submitted review-thread comments on their own PR).
    const pr = makeGqlPR({
      author: { login: 'alice' },
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'alice' },
            state: 'COMMENTED',
            submittedAt: '2026-04-25T10:00:00Z',
            body: 'self-note',
            comments: { nodes: [] },
          },
          {
            id: 'R2',
            author: { login: 'bob' },
            state: 'APPROVED',
            submittedAt: '2026-04-25T11:00:00Z',
            body: '',
            comments: { nodes: [] },
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.approvalCount).toBe(1);
    expect(out.reviewerCount).toBe(1); // not 2 — author shouldn't count
    expect(out.reviewers.map((r) => r.login)).toEqual(['bob']);
  });

  it('excludes known account-style bots like @cursor from reviewer tallies', () => {
    const pr = makeGqlPR({
      author: { login: 'alice' },
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'cursor' }, // no [bot] suffix
            state: 'COMMENTED',
            submittedAt: '2026-04-25T10:00:00Z',
            body: 'Cursor Bugbot review.',
            comments: { nodes: [] },
          },
          {
            id: 'R2',
            author: { login: 'bob' },
            state: 'APPROVED',
            submittedAt: '2026-04-25T11:00:00Z',
            body: '',
            comments: { nodes: [] },
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.reviewers.map((r) => r.login)).toEqual(['bob']);
    expect(out.reviewerCount).toBe(1);
  });

  it('excludes @coderabbitai from reviewer tallies', () => {
    const pr = makeGqlPR({
      author: { login: 'alice' },
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'coderabbitai' }, // no [bot] suffix
            state: 'COMMENTED',
            submittedAt: '2026-04-25T10:00:00Z',
            body: 'Actionable comments posted: 3',
            comments: { nodes: [] },
          },
          {
            id: 'R2',
            author: { login: 'bob' },
            state: 'APPROVED',
            submittedAt: '2026-04-25T11:00:00Z',
            body: '',
            comments: { nodes: [] },
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.reviewers.map((r) => r.login)).toEqual(['bob']);
    expect(out.reviewerCount).toBe(1);
  });

  it('excludes [bot] reviewers from approval tallies but keeps them in the timeline', () => {
    const pr = makeGqlPR({
      author: { login: 'alice' },
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'cursor[bot]' },
            state: 'COMMENTED',
            submittedAt: '2026-04-25T10:00:00Z',
            body: 'Cursor Bugbot has reviewed your changes.',
            comments: { nodes: [] },
          },
          {
            id: 'R2',
            author: { login: 'bob' },
            state: 'APPROVED',
            submittedAt: '2026-04-25T11:00:00Z',
            body: '',
            comments: { nodes: [] },
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.approvalCount).toBe(1);
    expect(out.reviewerCount).toBe(1); // bot doesn't count
    expect(out.reviewers.map((r) => r.login)).toEqual(['bob']);
    // Timeline should still surface what the bot said
    const reviewKinds = buildTimeline(pr).map((e) => e.kind);
    expect(reviewKinds).toContain('review-comment');
  });

  it('keeps a standing CHANGES_REQUESTED verdict when the reviewer comments afterwards', () => {
    // Real-world repro (kritik#407): a reviewer requests changes, then
    // leaves one more inline comment seconds later. GitHub records the
    // follow-up as a separate COMMENTED review, but the PR is still
    // blocked — a comment never clears a standing verdict.
    const pr = makeGqlPR({
      author: { login: 'alice' },
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'bob' },
            state: 'CHANGES_REQUESTED',
            submittedAt: '2026-07-13T21:18:14Z',
            body: '',
            comments: { nodes: [] },
          },
          {
            id: 'R2',
            author: { login: 'bob' },
            state: 'COMMENTED',
            submittedAt: '2026-07-13T21:18:42Z',
            body: '',
            comments: {
              nodes: [
                {
                  id: 'RC1',
                  body: 'one more thing',
                  path: 'src/x.ts',
                  line: 3,
                  originalLine: 3,
                  createdAt: '2026-07-13T21:18:42Z',
                },
              ],
            },
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.approvalState).toBe('changes');
    expect(out.reviewers.find((r) => r.login === 'bob')!.state).toBe('changes');
  });

  it('keeps a standing APPROVED verdict when the reviewer comments afterwards', () => {
    const pr = makeGqlPR({
      author: { login: 'alice' },
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'bob' },
            state: 'APPROVED',
            submittedAt: '2026-07-13T10:00:00Z',
            body: '',
            comments: { nodes: [] },
          },
          {
            id: 'R2',
            author: { login: 'bob' },
            state: 'COMMENTED',
            submittedAt: '2026-07-13T11:00:00Z',
            body: 'follow-up thought',
            comments: { nodes: [] },
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.approvalState).toBe('approved');
    expect(out.approvalCount).toBe(1);
    expect(out.reviewers.find((r) => r.login === 'bob')!.state).toBe('approved');
  });

  it('lets a newer opinionated review replace an older verdict', () => {
    // changes → (comment) → approve must land on approved.
    const pr = makeGqlPR({
      author: { login: 'alice' },
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'bob' },
            state: 'CHANGES_REQUESTED',
            submittedAt: '2026-07-13T10:00:00Z',
            body: '',
            comments: { nodes: [] },
          },
          {
            id: 'R2',
            author: { login: 'bob' },
            state: 'COMMENTED',
            submittedAt: '2026-07-13T11:00:00Z',
            body: 'replying to your fix',
            comments: { nodes: [] },
          },
          {
            id: 'R3',
            author: { login: 'bob' },
            state: 'APPROVED',
            submittedAt: '2026-07-13T12:00:00Z',
            body: '',
            comments: { nodes: [] },
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.approvalState).toBe('approved');
    expect(out.reviewers.find((r) => r.login === 'bob')!.state).toBe('approved');
  });

  it("keeps the viewer's own verdict when they comment afterwards", () => {
    const pr = makeGqlPR({
      author: { login: 'alice' },
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'me' },
            state: 'CHANGES_REQUESTED',
            submittedAt: '2026-07-13T10:00:00Z',
            body: '',
            comments: { nodes: [] },
          },
          {
            id: 'R2',
            author: { login: 'me' },
            state: 'COMMENTED',
            submittedAt: '2026-07-13T11:00:00Z',
            body: 'ping',
            comments: { nodes: [] },
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.viewerReviewState).toBe('changes');
  });

  it('recovers a verdict that fell out of the reviews window via latestOpinionatedReviews', () => {
    // On chatty PRs the CHANGES_REQUESTED review can age out of
    // reviews(last: 20) while follow-up chatter stays in. The
    // latestOpinionatedReviews connection still carries the verdict.
    const pr = makeGqlPR({
      author: { login: 'alice' },
      reviews: {
        nodes: [
          {
            id: 'R2',
            author: { login: 'bob' },
            state: 'COMMENTED',
            submittedAt: '2026-07-13T22:00:00Z',
            body: 'still discussing',
            comments: { nodes: [] },
          },
        ],
      },
      latestOpinionatedReviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'bob' },
            state: 'CHANGES_REQUESTED',
            submittedAt: '2026-07-13T21:18:14Z',
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.approvalState).toBe('changes');
    expect(out.reviewers.find((r) => r.login === 'bob')!.state).toBe('changes');
  });

  it('attaches the PR description to the opened timeline event', () => {
    const pr = makeGqlPR({
      body: 'Resolves KRIT-487. Migrates the LTI launcher to v1.3.',
    });
    const tl = buildTimeline(pr);
    expect(tl[0]!.kind).toBe('opened');
    expect(tl[0]!.body).toContain('KRIT-487');
  });

  it('omits the opened body when the description is empty', () => {
    const pr = makeGqlPR({ body: '   \n\n  ' });
    const tl = buildTimeline(pr);
    expect(tl[0]!.kind).toBe('opened');
    expect(tl[0]!.body).toBeUndefined();
  });

  it('flags merged PRs and preserves mergedAt', () => {
    const mergedPR = makeGqlPR({
      id: 'MERGED',
      state: 'MERGED',
      mergedAt: '2026-04-22T10:00:00Z',
    });
    const res = {
      viewer: {
        login: 'me',
        avatarUrl: '',
        pullRequests: { nodes: [] },
      },
      reviewRequested: { nodes: [] },
      mergedAuthored: { nodes: [] },
      mergedReviewed: { nodes: [mergedPR] },
      rateLimit: { cost: 1, remaining: 5000, resetAt: new Date().toISOString() },
    };
    const out = transformDashboard(res);
    expect(out.prs).toHaveLength(1);
    expect(out.prs[0]!.isMerged).toBe(true);
    expect(out.prs[0]!.mergedAt).toBe('2026-04-22T10:00:00Z');
  });

  it('dedupes a PR that appears in both mergedAuthored and mergedReviewed', () => {
    const pr = makeGqlPR({
      id: 'DOUBLE',
      state: 'MERGED',
      mergedAt: '2026-04-22T10:00:00Z',
    });
    const res = {
      viewer: {
        login: 'me',
        avatarUrl: '',
        pullRequests: { nodes: [] },
      },
      reviewRequested: { nodes: [] },
      mergedAuthored: { nodes: [pr] },
      mergedReviewed: { nodes: [pr] },
      rateLimit: { cost: 1, remaining: 5000, resetAt: new Date().toISOString() },
    };
    const out = transformDashboard(res);
    expect(out.prs).toHaveLength(1);
  });

  it('surfaces inline review comments even when the review body is empty', () => {
    const pr = makeGqlPR({
      createdAt: '2026-04-20T10:00:00Z',
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'bob' },
            state: 'COMMENTED',
            submittedAt: '2026-04-20T11:00:00Z',
            body: '',
            comments: {
              nodes: [
                {
                  id: 'RC1',
                  body: 'nit: naming',
                  bodyHTML: '<p><img alt="Example" src="https://example.com/review.png"></p>',
                  path: 'src/foo.ts',
                  line: 42,
                  originalLine: 42,
                  createdAt: '2026-04-20T11:00:05Z',
                },
                {
                  id: 'RC2',
                  body: 'also: null check',
                  path: 'src/bar.ts',
                  line: 17,
                  originalLine: null,
                  createdAt: '2026-04-20T11:00:10Z',
                },
              ],
            },
          },
        ],
      },
    });
    const tl = buildTimeline(pr);
    const kinds = tl.map((e) => e.kind);
    // Two inline-comment events after "opened"; no review-level event
    // because the top-level body was empty.
    expect(kinds).toEqual(['opened', 'inline-comment', 'inline-comment']);
    expect(tl[1]!.path).toBe('src/foo.ts');
    expect(tl[1]!.line).toBe(42);
    expect(tl[1]!.bodyHTML).toContain('https://example.com/review.png');
  });

  it('marks inline comment side based on which line field is set', () => {
    const pr = makeGqlPR({
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'bob' },
            state: 'COMMENTED',
            submittedAt: '2026-04-25T11:00:00Z',
            body: '',
            comments: {
              nodes: [
                // New-side: `line` is set.
                {
                  id: 'C_NEW',
                  body: 'on the addition',
                  path: 'src/x.ts',
                  line: 30,
                  originalLine: null,
                  createdAt: '2026-04-25T11:00:01Z',
                },
                // Old-side: only `originalLine` is set (rare; comment
                // on a deleted line).
                {
                  id: 'C_OLD',
                  body: 'on the deletion',
                  path: 'src/x.ts',
                  line: null as unknown as number,
                  originalLine: 30,
                  createdAt: '2026-04-25T11:00:02Z',
                },
              ],
            },
          },
        ],
      },
    });
    const tl = buildTimeline(pr).filter(
      (e) => e.kind === 'inline-comment'
    );
    expect(tl).toHaveLength(2);
    expect(tl[0]!.line).toBe(30);
    expect(tl[0]!.side).toBe('new');
    expect(tl[1]!.line).toBe(30);
    expect(tl[1]!.side).toBe('old');
  });

  it('dedupes a PR that appears in multiple result sets', () => {
    const pr = makeGqlPR({ id: 'SAME' });
    const res: GqlDashboardResponse = {
      viewer: {
        login: 'me',
        avatarUrl: '',
        pullRequests: { nodes: [pr] },
      },
      reviewRequested: { nodes: [pr] },
      teamPrs: { nodes: [pr] },
      mergedAuthored: { nodes: [pr] },
      mergedReviewed: { nodes: [pr] },
      mergedTeam: { nodes: [pr] },
      rateLimit: { cost: 1, remaining: 5000, resetAt: new Date().toISOString() },
    };
    const out = transformDashboard(res);
    expect(out.prs).toHaveLength(1);
  });

  it('derives lastCommitAt from headRef.target.committedDate', () => {
    const committed = '2026-04-25T12:34:56Z';
    const pr = makeGqlPR({
      headRef: { target: { committedDate: committed } },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.lastCommitAt).toBe(committed);
  });

  it('returns null lastCommitAt when headRef is missing', () => {
    const pr = makeGqlPR({ headRef: null });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.lastCommitAt).toBeNull();
  });

  it('derives lastCommentAt as the max across issue, review, and inline timestamps', () => {
    const t1 = '2026-04-20T10:00:00Z'; // issue comment
    const t2 = '2026-04-21T10:00:00Z'; // review submission
    const t3 = '2026-04-22T10:00:00Z'; // inline review comment (most recent)
    const pr = makeGqlPR({
      comments: {
        nodes: [
          { id: 'C1', author: { login: 'a' }, body: 'hi', createdAt: t1 },
        ],
      },
      reviews: {
        nodes: [
          {
            id: 'R1',
            author: { login: 'b' },
            state: 'COMMENTED',
            submittedAt: t2,
            body: 'looking',
            comments: {
              nodes: [
                {
                  id: 'IC1',
                  body: 'nit',
                  path: 'src/x.ts',
                  line: 1,
                  originalLine: 1,
                  createdAt: t3,
                },
              ],
            },
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.lastCommentAt).toBe(t3);
  });

  it('returns null lastCommentAt for a PR with no comments or reviews', () => {
    const pr = makeGqlPR({
      comments: { nodes: [] },
      reviews: { nodes: [] },
    });
    const out = transformDashboard(makeResponse([pr])).prs[0]!;
    expect(out.lastCommentAt).toBeNull();
  });

  it('surfaces team-merged PRs the viewer never touched', () => {
    // PR merged by a teammate in a tracked org. Doesn't appear in
    // mergedAuthored or mergedReviewed because the viewer wasn't
    // involved — only in mergedTeam.
    const teammateMerge = makeGqlPR({
      id: 'TEAM_MERGED',
      state: 'MERGED',
      mergedAt: '2026-04-22T10:00:00Z',
      author: { login: 'someone-else' },
    });
    const res: GqlDashboardResponse = {
      viewer: {
        login: 'me',
        avatarUrl: '',
        pullRequests: { nodes: [] },
      },
      reviewRequested: { nodes: [] },
      mergedAuthored: { nodes: [] },
      mergedReviewed: { nodes: [] },
      mergedTeam: { nodes: [teammateMerge] },
      rateLimit: { cost: 1, remaining: 5000, resetAt: new Date().toISOString() },
    };
    const out = transformDashboard(res);
    expect(out.prs).toHaveLength(1);
    expect(out.prs[0]!.id).toBe('TEAM_MERGED');
    expect(out.prs[0]!.isMerged).toBe(true);
  });

  it('transforms slim merged PR nodes without expensive open-PR fields', () => {
    const slimMerged: GqlPRSummary = {
      id: 'SLIM_MERGED',
      number: 42,
      title: 'Slim merged PR',
      url: 'https://github.com/acme/repo/pull/42',
      isDraft: false,
      state: 'MERGED',
      updatedAt: '2026-04-22T10:00:00Z',
      createdAt: '2026-04-21T10:00:00Z',
      mergedAt: '2026-04-22T10:00:00Z',
      additions: 10,
      deletions: 2,
      changedFiles: 3,
      totalCommentsCount: 4,
      body: '',
      headRefName: 'feat/slim',
      headRefOid: 'deadbeef',
      baseRefName: 'main',
      repository: {
        nameWithOwner: 'acme/repo',
        isArchived: false,
      },
      author: { login: 'alice', avatarUrl: 'https://example.com/a.png' },
      latestOpinionatedReviews: {
        nodes: [
          {
            id: 'rev1',
            author: { login: 'bob', avatarUrl: 'https://example.com/b.png' },
            state: 'APPROVED',
            submittedAt: '2026-04-22T09:50:00Z',
          },
        ],
      },
      commits: { totalCount: 2 },
      labels: { nodes: [] },
    };

    const res: GqlDashboardResponse = {
      viewer: {
        login: 'me',
        avatarUrl: '',
        pullRequests: { nodes: [] },
      },
      reviewRequested: { nodes: [] },
      mergedAuthored: { nodes: [slimMerged] },
      mergedReviewed: { nodes: [] },
      rateLimit: { cost: 1, remaining: 5000, resetAt: new Date().toISOString() },
    };

    const out = transformDashboard(res);
    expect(out.prs).toHaveLength(1);
    const pr = out.prs[0]!;
    expect(pr.isMerged).toBe(true);
    expect(pr.mergedAt).toBe('2026-04-22T10:00:00Z');
    expect(pr.mergeable).toBe('UNKNOWN');
    expect(pr.ciStatus).toBe('none');
    expect(pr.approvalCount).toBe(1);
    expect(pr.commentCount).toBe(4);
    expect(pr.commitCount).toBe(2);
    expect(pr.reviewers[0]?.avatarUrl).toBe('https://example.com/b.png');
    expect(pr.greptile).toBeNull();
  });

  it('extracts Greptile confidence score from earlyComments and excludes greptile-apps from reviewers', () => {
    const summary: GqlPRSummary = {
      ...makeGqlPR({ id: 'GREPTILE_EARLY' }),
      reviews: {
        nodes: [
          {
            id: 'R_GREPTILE',
            author: { login: 'greptile-apps' },
            state: 'COMMENTED',
            submittedAt: '2026-12-10T05:06:21Z',
            comments: { nodes: [] },
          },
          {
            id: 'R_HUMAN',
            author: { login: 'bob' },
            state: 'APPROVED',
            submittedAt: '2026-12-10T05:15:00Z',
            comments: { nodes: [] },
          },
        ],
      },
      earlyComments: {
        nodes: [
          {
            createdAt: '2026-12-10T05:06:16Z',
            updatedAt: '2026-12-10T05:06:16Z',
            author: { login: 'greptile-apps' },
            body: '<!-- greptile_summary -->\n\n<h2>Confidence Score: 4/5</h2>\n\n**[Medium impact]** Needs minor cleanup.\n\n<!-- greptile_confidence_score:4 -->',
          },
        ],
      },
      comments: {
        nodes: [
          {
            createdAt: '2026-12-10T06:00:00Z',
            author: { login: 'bob' },
            body: 'Looks good to me!',
          },
        ],
      },
    };
    const response = makeResponse([]);
    response.viewer.pullRequests.nodes = [summary];
    const pr = transformDashboard(response).prs[0]!;
    expect(pr.greptile).toEqual({
      score: 4,
      impact: 'Medium impact',
      summary: 'Needs minor cleanup.',
    });
    expect(pr.reviewerCount).toBe(1);
    expect(pr.reviewers.map((r) => r.login)).toEqual(['bob']);
  });

  it('extracts Greptile confidence score from comments and returns null when absent', () => {
    const withComment: GqlPRSummary = {
      ...makeGqlPR({ id: 'GREPTILE_LATE' }),
      comments: {
        nodes: [
          {
            createdAt: '2026-12-10T06:00:00Z',
            author: { login: 'greptile-apps-staging' },
            body: '<h2>Confidence Score: 5/5</h2><!-- greptile_confidence_score:5 -->',
          },
        ],
      },
    };
    const withoutGreptile: GqlPRSummary = makeGqlPR({ id: 'NO_GREPTILE' });
    const response = makeResponse([]);
    response.viewer.pullRequests.nodes = [withComment, withoutGreptile];
    const out = transformDashboard(response);
    expect(out.prs[0]!.greptile).toEqual({ score: 5 });
    expect(out.prs[1]!.greptile).toBeNull();
  });

  it('derives non-failing ciStatus through transformDashboard when rollup is FAILURE with only skipped/cancelled checks', () => {
    const prWithSkipped = makeGqlPR({
      id: 'SKIPPED_CI',
      commits: {
        totalCount: 1,
        nodes: [
          {
            commit: {
              statusCheckRollup: {
                state: 'FAILURE',
                contexts: {
                  checkRunCountsByState: [
                    { state: 'SUCCESS', count: 2 },
                    { state: 'SKIPPED', count: 3 },
                  ],
                  statusContextCountsByState: [],
                },
              },
            },
          },
        ],
      },
    });
    const out = transformDashboard(makeResponse([prWithSkipped]));
    expect(out.prs[0]!.ciStatus).toBe('success');
  });
});

describe('resolveCIStatus', () => {
  const rollup = (
    state: GqlStatusCheckRollup['state'],
    checkRunCountsByState: { state: NonNullable<NonNullable<GqlStatusCheckRollup['contexts']>['checkRunCountsByState']>[number]['state']; count: number }[] = [],
    statusContextCountsByState: { state: GqlStatusCheckRollup['state']; count: number }[] = [],
  ): GqlStatusCheckRollup => ({
    state,
    contexts: { checkRunCountsByState, statusContextCountsByState },
  });

  it('returns success when rollup.state is FAILURE but checks are only SUCCESS and SKIPPED', () => {
    expect(
      resolveCIStatus(
        rollup('FAILURE', [
          { state: 'SUCCESS', count: 3 },
          { state: 'SKIPPED', count: 2 },
        ]),
      ),
    ).toBe('success');
  });

  it('returns success when all check runs are SKIPPED or NEUTRAL', () => {
    expect(
      resolveCIStatus(rollup('FAILURE', [{ state: 'SKIPPED', count: 4 }])),
    ).toBe('success');
    expect(
      resolveCIStatus(
        rollup('FAILURE', [
          { state: 'SKIPPED', count: 2 },
          { state: 'NEUTRAL', count: 1 },
        ]),
      ),
    ).toBe('success');
  });

  it('returns success when CANCELLED coexists with SUCCESS and no failures', () => {
    expect(
      resolveCIStatus(
        rollup('FAILURE', [
          { state: 'SUCCESS', count: 2 },
          { state: 'CANCELLED', count: 1 },
        ]),
      ),
    ).toBe('success');
  });

  it('returns none (never failure) when only CANCELLED, SKIPPED, ACTION_REQUIRED, or STALE exist', () => {
    expect(
      resolveCIStatus(
        rollup('FAILURE', [
          { state: 'CANCELLED', count: 1 },
          { state: 'SKIPPED', count: 2 },
        ]),
      ),
    ).toBe('none');
    expect(
      resolveCIStatus(rollup('FAILURE', [{ state: 'ACTION_REQUIRED', count: 1 }])),
    ).toBe('none');
    expect(
      resolveCIStatus(rollup('FAILURE', [{ state: 'STALE', count: 1 }])),
    ).toBe('none');
  });

  it('returns failure for real failed check runs and status contexts', () => {
    expect(
      resolveCIStatus(
        rollup('FAILURE', [
          { state: 'FAILURE', count: 1 },
          { state: 'SKIPPED', count: 3 },
        ]),
      ),
    ).toBe('failure');
    expect(
      resolveCIStatus(rollup('FAILURE', [{ state: 'TIMED_OUT', count: 1 }])),
    ).toBe('failure');
    expect(
      resolveCIStatus(rollup('FAILURE', [{ state: 'STARTUP_FAILURE', count: 1 }])),
    ).toBe('failure');
    expect(
      resolveCIStatus(rollup('FAILURE', [], [{ state: 'FAILURE', count: 1 }])),
    ).toBe('failure');
    expect(
      resolveCIStatus(rollup('ERROR', [], [{ state: 'ERROR', count: 1 }])),
    ).toBe('failure');
  });

  it('prioritizes real failure over pending states', () => {
    expect(
      resolveCIStatus(
        rollup('FAILURE', [
          { state: 'FAILURE', count: 1 },
          { state: 'IN_PROGRESS', count: 2 },
        ]),
      ),
    ).toBe('failure');
  });

  it('returns pending when checks or status contexts are still running or queued', () => {
    for (const pendingState of [
      'IN_PROGRESS',
      'QUEUED',
      'WAITING',
      'REQUESTED',
      'PENDING',
    ] as const) {
      expect(
        resolveCIStatus(rollup('PENDING', [{ state: pendingState, count: 1 }])),
      ).toBe('pending');
    }
    expect(
      resolveCIStatus(rollup('PENDING', [], [{ state: 'PENDING', count: 1 }])),
    ).toBe('pending');
    expect(
      resolveCIStatus(rollup('EXPECTED', [], [{ state: 'EXPECTED', count: 1 }])),
    ).toBe('pending');
  });

  it('ignores zero-count entries and falls back to rollup.state when contexts are missing or empty', () => {
    expect(
      resolveCIStatus(
        rollup('FAILURE', [
          { state: 'FAILURE', count: 0 },
          { state: 'SKIPPED', count: 2 },
        ]),
      ),
    ).toBe('success');
    expect(resolveCIStatus({ state: 'FAILURE' })).toBe('failure');
    expect(resolveCIStatus(rollup('SUCCESS'))).toBe('success');
    expect(resolveCIStatus(null)).toBe('none');
  });
});
