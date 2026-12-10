import { describe, expect, it } from 'vitest';
import {
  extractGreptileFromTimeline,
  extractGreptileReview,
  isGreptileLogin,
  isGreptileOutdated,
  parseGreptileReview,
} from './greptile';
import type { TimelineEvent } from '../types/dashboard';
import type { GqlSummaryComment } from '../types/github';

const KRITIK_PR_2376_BODY = `<!-- greptile_summary -->

<h2>Confidence Score: 4/5<a href="https://app.greptile.com/api/retrigger?id=137000824"><picture><source media="(prefers-color-scheme: dark)" srcset="https://example.com/dark.svg"><img alt="Retrigger" src="https://example.com/light.svg" align="right"></picture></a></h2>

**[Medium impact]** The changes affect event records and time\\-away totals in Light Proctoring activities\\.

Fix the overlapping-return check before merging; it can save multiple returns against the same leave.

<h3>Summary</h3>

Adds checks for allowed-page reports and returns, caps reported durations, and adds integration tests.

<!-- greptile_confidence_score:4 -->

<sub>Reviews (1) · Last reviewed commit: ["\\[KRIT-3842\\] Light Proctoring: reject fak..."](https://github.com/kritikio/kritik/commit/d56ab84a1b15228ebbc7bd37c2eec23b22e5f456) · [Reviewed by Greptile](https://www.greptile.com)</sub>`;

const KRITIK_PR_2377_BODY = `<!-- greptile_summary -->

<h2>Confidence Score: 4/5</h2>

**[High impact]** Shared date formatting and dialog labels now follow language settings across app screens\\.

The two repository convention violations must be fixed before merging.

<h3>Summary</h3>

This PR updates French wording and makes displayed times follow the user’s language.

<!-- greptile_confidence_score:4 -->

<sub>Reviews (1) · Last reviewed commit: ["\\[KRIT-3844\\] Light Proctoring French fixe..."](https://github.com/kritikio/kritik/commit/1849ef8d08bdfae10af9178a3ed48ae4232d1575)</sub>`;

describe('isGreptileLogin', () => {
  it('recognizes GraphQL, REST, staging, and legacy Greptile logins case-insensitively', () => {
    expect(isGreptileLogin('greptile-apps')).toBe(true);
    expect(isGreptileLogin('greptile-apps[bot]')).toBe(true);
    expect(isGreptileLogin('Greptile-Apps')).toBe(true);
    expect(isGreptileLogin('greptile-apps-staging')).toBe(true);
    expect(isGreptileLogin('greptile-apps-staging[bot]')).toBe(true);
    expect(isGreptileLogin('greptile')).toBe(true);
    expect(isGreptileLogin('greptile[bot]')).toBe(true);
  });

  it('rejects null, empty, and human or other bot logins', () => {
    expect(isGreptileLogin(null)).toBe(false);
    expect(isGreptileLogin(undefined)).toBe(false);
    expect(isGreptileLogin('')).toBe(false);
    expect(isGreptileLogin('przemekrudzki')).toBe(false);
    expect(isGreptileLogin('cursor')).toBe(false);
    expect(isGreptileLogin('greptile-fan')).toBe(false);
  });
});

describe('parseGreptileReview', () => {
  it('parses real Kritik Greptile comments including impact, rationale summary, and commit SHA', () => {
    expect(parseGreptileReview(KRITIK_PR_2376_BODY)).toEqual({
      score: 4,
      impact: 'Medium impact',
      summary:
        'Fix the overlapping-return check before merging; it can save multiple returns against the same leave.',
      reviewedCommitSha: 'd56ab84a1b15228ebbc7bd37c2eec23b22e5f456',
    });

    expect(parseGreptileReview(KRITIK_PR_2377_BODY)).toEqual({
      score: 4,
      impact: 'High impact',
      summary:
        'The two repository convention violations must be fixed before merging.',
      reviewedCommitSha: '1849ef8d08bdfae10af9178a3ed48ae4232d1575',
    });
  });

  it('falls back to the impact paragraph with prefix stripped and unescaped punctuation when no separate rationale exists', () => {
    const body = `<h2>Confidence Score: 5/5</h2>

**[Low impact]** Straightforward config\\-only tweak\\.

<h3>Summary</h3>`;
    expect(parseGreptileReview(body)).toEqual({
      score: 5,
      impact: 'Low impact',
      summary: 'Straightforward config-only tweak.',
    });
  });

  it('supports h3, markdown bold, and plain Confidence Score fallbacks including 0/5', () => {
    expect(parseGreptileReview('<h3>Confidence Score: 5/5</h3>')).toEqual({
      score: 5,
    });
    expect(parseGreptileReview('**Confidence Score:** 2/5')).toEqual({
      score: 2,
    });
    expect(parseGreptileReview('Confidence Score: 0/5')).toEqual({
      score: 0,
    });
  });

  it('prefers the machine-readable HTML comment score tag when present', () => {
    const body = `<h2>Confidence Score: 3/5</h2>\n<!-- greptile_confidence_score:5 -->`;
    expect(parseGreptileReview(body)?.score).toBe(5);
  });

  it('returns null for missing or out-of-range scores', () => {
    expect(parseGreptileReview(null)).toBeNull();
    expect(parseGreptileReview(undefined)).toBeNull();
    expect(parseGreptileReview('')).toBeNull();
    expect(parseGreptileReview('Just a regular comment')).toBeNull();
    expect(parseGreptileReview('Confidence Score: 6/5')).toBeNull();
    expect(parseGreptileReview('Confidence Score: 15/5')).toBeNull();
    expect(parseGreptileReview('<!-- greptile_confidence_score:6 -->')).toBeNull();
  });

  it('truncates long summaries at 180 characters with an ellipsis', () => {
    const longSentence = 'A'.repeat(210);
    const body = `<h2>Confidence Score: 3/5</h2>\n\n${longSentence}\n\n<h3>Summary</h3>`;
    const parsed = parseGreptileReview(body);
    expect(parsed?.summary?.length).toBe(180);
    expect(parsed?.summary?.endsWith('…')).toBe(true);
  });
});

describe('extractGreptileReview', () => {
  it('ignores non-Greptile humans quoting Confidence Score: 5/5', () => {
    const comments: GqlSummaryComment[] = [
      {
        createdAt: '2026-12-10T05:00:00Z',
        author: { login: 'teammate' },
        body: '<h2>Confidence Score: 5/5</h2>\n<!-- greptile_confidence_score:5 -->',
      },
    ];
    expect(extractGreptileReview(comments)).toBeNull();
  });

  it('skips Greptile status comments without a score', () => {
    const comments: GqlSummaryComment[] = [
      {
        createdAt: '2026-12-10T05:00:00Z',
        author: { login: 'greptile-apps' },
        body: 'Greptile is reviewing this pull request...',
      },
    ];
    expect(extractGreptileReview(comments)).toBeNull();
  });

  it('picks the latest comment by updatedAt across multiple Greptile comments', () => {
    const comments: GqlSummaryComment[] = [
      {
        createdAt: '2026-12-10T05:00:00Z',
        updatedAt: '2026-12-10T05:30:00Z',
        author: { login: 'greptile-apps' },
        body: '<h2>Confidence Score: 5/5</h2><!-- greptile_confidence_score:5 -->',
      },
      {
        createdAt: '2026-12-10T05:10:00Z',
        updatedAt: '2026-12-10T05:10:00Z',
        author: { login: 'greptile-apps' },
        body: '<h2>Confidence Score: 3/5</h2><!-- greptile_confidence_score:3 -->',
      },
    ];
    expect(extractGreptileReview(comments)?.score).toBe(5);
  });

  it('handles duplicate comments returned across earlyComments and comments', () => {
    const summaryComment: GqlSummaryComment = {
      createdAt: '2026-12-10T05:06:16Z',
      updatedAt: '2026-12-10T05:06:16Z',
      author: { login: 'greptile-apps' },
      body: KRITIK_PR_2376_BODY,
    };
    const result = extractGreptileReview([summaryComment, summaryComment]);
    expect(result?.score).toBe(4);
    expect(result?.impact).toBe('Medium impact');
  });
});

describe('isGreptileOutdated', () => {
  it('returns false when SHAs match (full or prefix) or either is missing', () => {
    expect(
      isGreptileOutdated(
        { score: 4, reviewedCommitSha: 'd56ab84a1b15' },
        'D56AB84A1B15228EBBC7BD37C2EEC23B22E5F456'
      )
    ).toBe(false);
    expect(
      isGreptileOutdated(
        { score: 4, reviewedCommitSha: 'd56ab84a1b15228ebbc7bd37c2eec23b22e5f456' },
        'd56ab84'
      )
    ).toBe(false);
    expect(isGreptileOutdated({ score: 4 }, 'd56ab84')).toBe(false);
    expect(
      isGreptileOutdated({ score: 4, reviewedCommitSha: 'd56ab84' }, '')
    ).toBe(false);
  });

  it('returns true when reviewedCommitSha differs from headSha', () => {
    expect(
      isGreptileOutdated(
        { score: 4, reviewedCommitSha: 'd56ab84a1b15' },
        '42f125a99999'
      )
    ).toBe(true);
  });
});

describe('extractGreptileFromTimeline', () => {
  it('returns null when timeline is undefined or empty', () => {
    expect(extractGreptileFromTimeline(undefined)).toBeNull();
    expect(extractGreptileFromTimeline([])).toBeNull();
  });

  it('extracts from Greptile comment events and ignores non-comment or human events', () => {
    const events: TimelineEvent[] = [
      {
        id: 'opened',
        kind: 'opened',
        author: { login: 'greptile-apps', av: 'a' },
        at: '2026-12-10T05:00:00Z',
        body: '<h2>Confidence Score: 5/5</h2>',
      },
      {
        id: 'human',
        kind: 'comment',
        author: { login: 'alice', av: 'b' },
        at: '2026-12-10T05:05:00Z',
        body: '<h2>Confidence Score: 5/5</h2>',
      },
      {
        id: 'greptile',
        kind: 'comment',
        author: { login: 'greptile-apps', av: 'c' },
        at: '2026-12-10T05:06:16Z',
        body: KRITIK_PR_2376_BODY,
      },
    ];
    expect(extractGreptileFromTimeline(events)).toEqual({
      score: 4,
      impact: 'Medium impact',
      summary:
        'Fix the overlapping-return check before merging; it can save multiple returns against the same leave.',
      reviewedCommitSha: 'd56ab84a1b15228ebbc7bd37c2eec23b22e5f456',
    });
  });
});
