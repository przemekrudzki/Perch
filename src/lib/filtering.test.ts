import { describe, expect, it } from 'vitest';
import { filterPRs } from './filtering';
import type { DashboardPR } from '../types/dashboard';

function makePR(
  id: string,
  author: string,
  overrides: Partial<DashboardPR> = {}
): DashboardPR {
  return {
    id,
    number: 1,
    title: 'Improve the dashboard',
    url: `https://github.com/acme/perch/pull/${id}`,
    jiraTicketKey: null,
    greptile: null,
    isDraft: false,
    mergeable: 'MERGEABLE',
    updatedAt: '2026-07-22T12:00:00Z',
    createdAt: '2026-07-22T10:00:00Z',
    repoNameWithOwner: 'acme/perch',
    mergeMethod: 'SQUASH',
    author: { login: author, av: 'a' },
    viewerIsAuthor: false,
    viewerIsRequestedReviewer: false,
    approvalCount: 0,
    reviewerCount: 0,
    approvalState: 'pending',
    viewerReviewState: 'none',
    ciStatus: 'none',
    labels: [],
    reviewers: [],
    waitingTimeMs: 0,
    escalate: false,
    isMerged: false,
    additions: 0,
    deletions: 0,
    changedFiles: 0,
    commitCount: 1,
    headRefName: 'feature',
    headSha: 'abc123',
    baseRefName: 'main',
    commentCount: 0,
    lastCommitAt: null,
    lastCommentAt: null,
    timeline: [],
    ...overrides,
  };
}

describe('filterPRs', () => {
  const alice = makePR('alice-open', 'Alice');
  const aliceMerged = makePR('alice-merged', 'alice', {
    isMerged: true,
    mergedAt: '2026-07-22T11:00:00Z',
  });
  const bob = makePR('bob-open', 'bob', {
    title: 'Fix the settings panel',
    labels: [{ name: 'frontend', tone: 'info', color: '6aa9ff' }],
  });
  const prs = [alice, aliceMerged, bob];

  it.each(['817', '#817', ' 817 ', ' #817 '])(
    'matches the exact PR number with query %s',
    (query) => {
      const target = makePR('target', 'alice', { number: 817 });
      const other = makePR('other', 'alice', { number: 1817 });

      expect(
        filterPRs([target, other], { query, authorLogin: null })
      ).toEqual([target]);
    }
  );

  it('combines PR-number matching with the author filter', () => {
    const target = makePR('target', 'alice', { number: 817 });
    const otherAuthor = makePR('other', 'bob', { number: 817 });

    expect(
      filterPRs([target, otherAuthor], { query: '817', authorLogin: 'alice' })
    ).toEqual([target]);
  });

  it('matches an author exactly and case-insensitively', () => {
    expect(
      filterPRs(prs, { query: '', authorLogin: 'ALICE' }).map((pr) => pr.id)
    ).toEqual(['alice-open', 'alice-merged']);
  });

  it('does not treat the author filter as a substring search', () => {
    expect(
      filterPRs([alice, makePR('al', 'al')], {
        query: '',
        authorLogin: 'al',
      }).map((pr) => pr.id)
    ).toEqual(['al']);
  });

  it('combines free-text and author filters', () => {
    expect(
      filterPRs(prs, { query: 'dashboard', authorLogin: 'alice' }).map(
        (pr) => pr.id
      )
    ).toEqual(['alice-open', 'alice-merged']);

    expect(
      filterPRs(prs, { query: 'frontend', authorLogin: 'alice' })
    ).toEqual([]);
  });

  it('matches the full repository exactly, case-insensitively, including merged PRs', () => {
    const otherOwner = makePR('other-owner', 'alice', { repoNameWithOwner: 'other/perch' });
    const similarName = makePR('similar-name', 'alice', { repoNameWithOwner: 'acme/perch-tools' });
    expect(filterPRs([...prs, otherOwner, similarName], {
      query: '',
      authorLogin: null,
      repoNameWithOwner: 'ACME/Perch',
    })).toEqual(prs);
  });

  it('intersects repository, author, and search filters', () => {
    const otherRepo = makePR('other-repo', 'bob', {
      title: bob.title,
      repoNameWithOwner: 'acme/other',
    });
    expect(filterPRs([...prs, otherRepo], {
      query: 'settings',
      authorLogin: 'bob',
      repoNameWithOwner: 'acme/perch',
    })).toEqual([bob]);
    expect(filterPRs(prs, {
      query: '',
      authorLogin: null,
      repoNameWithOwner: 'missing/repo',
    })).toEqual([]);
  });

  it('clears repository filtering without clearing the other filters', () => {
    expect(filterPRs(prs, {
      query: 'settings',
      authorLogin: 'bob',
      repoNameWithOwner: null,
    })).toEqual([bob]);
  });

  it('preserves all PRs when both filters are empty', () => {
    expect(filterPRs(prs, { query: '  ', authorLogin: null })).toEqual(prs);
  });

  it('excludes both viewer-authored and teammate draft PRs when hideDrafts is true', () => {
    const myDraft = makePR('my-draft', 'me', {
      isDraft: true,
      viewerIsAuthor: true,
    });
    const teammateDraft = makePR('teammate-draft', 'bob', {
      isDraft: true,
      viewerIsAuthor: false,
    });
    const mixed = [...prs, myDraft, teammateDraft];

    expect(
      filterPRs(mixed, { query: '', authorLogin: null, hideDrafts: true }).map(
        (pr) => pr.id
      )
    ).toEqual(['alice-open', 'alice-merged', 'bob-open']);
  });

  it('preserves draft PRs when hideDrafts is false or omitted', () => {
    const draft = makePR('draft', 'bob', { isDraft: true });
    expect(filterPRs([alice, draft], { query: '', authorLogin: null })).toEqual([
      alice,
      draft,
    ]);
    expect(
      filterPRs([alice, draft], {
        query: '',
        authorLogin: null,
        hideDrafts: false,
      })
    ).toEqual([alice, draft]);
  });

  it('composes hideDrafts with query, authorLogin, and repoNameWithOwner', () => {
    const bobDraft = makePR('bob-draft', 'bob', {
      title: 'Fix the settings panel draft',
      isDraft: true,
      repoNameWithOwner: 'acme/perch',
    });
    const bobOtherRepo = makePR('bob-other', 'bob', {
      title: 'Fix the settings panel',
      isDraft: false,
      repoNameWithOwner: 'acme/other',
    });

    expect(
      filterPRs([...prs, bobDraft, bobOtherRepo], {
        query: 'settings',
        authorLogin: 'bob',
        repoNameWithOwner: 'acme/perch',
        hideDrafts: true,
      })
    ).toEqual([bob]);
  });

  it('preserves merged PRs when hideDrafts is true', () => {
    expect(
      filterPRs([aliceMerged], {
        query: '',
        authorLogin: null,
        hideDrafts: true,
      })
    ).toEqual([aliceMerged]);
  });

  it('filters by sidebar view (inbox, mine, review)', () => {
    const mine = makePR('mine', 'me', { viewerIsAuthor: true });
    const review = makePR('review', 'bob', { viewerIsAuthor: false });
    const mergedMine = makePR('merged-mine', 'me', {
      viewerIsAuthor: true,
      isMerged: true,
      mergedAt: '2026-07-22T11:00:00Z',
    });
    const list = [mine, review, mergedMine];

    expect(
      filterPRs(list, { query: '', authorLogin: null, view: 'inbox' }).map(
        (p) => p.id
      )
    ).toEqual(['mine', 'review', 'merged-mine']);
    expect(
      filterPRs(list, { query: '', authorLogin: null, view: 'mine' }).map(
        (p) => p.id
      )
    ).toEqual(['mine']);
    expect(
      filterPRs(list, { query: '', authorLogin: null, view: 'review' }).map(
        (p) => p.id
      )
    ).toEqual(['review']);
  });

  it('filters to stale PRs only and composes with view', () => {
    const oldTs = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();
    const freshTs = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const staleMine = makePR('stale-mine', 'me', {
      viewerIsAuthor: true,
      lastCommitAt: oldTs,
      lastCommentAt: oldTs,
      createdAt: oldTs,
    });
    const staleReview = makePR('stale-review', 'bob', {
      viewerIsAuthor: false,
      lastCommitAt: oldTs,
      lastCommentAt: oldTs,
      createdAt: oldTs,
    });
    const fresh = makePR('fresh', 'me', {
      viewerIsAuthor: true,
      lastCommitAt: freshTs,
      lastCommentAt: freshTs,
      createdAt: oldTs,
    });

    expect(
      filterPRs([staleMine, staleReview, fresh], {
        query: '',
        authorLogin: null,
        staleOnly: true,
      }).map((p) => p.id)
    ).toEqual(['stale-mine', 'stale-review']);

    expect(
      filterPRs([staleMine, staleReview, fresh], {
        query: '',
        authorLogin: null,
        view: 'mine',
        staleOnly: true,
      }).map((p) => p.id)
    ).toEqual(['stale-mine']);
  });
});
