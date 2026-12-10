import type { GreptileReview, TimelineEvent } from '../types/dashboard';
import type { GqlSummaryComment } from '../types/github';

const GREPTILE_LOGINS = new Set<string>([
  'greptile-apps',
  'greptile-apps[bot]',
  'greptile-apps-staging',
  'greptile-apps-staging[bot]',
  'greptile',
  'greptile[bot]',
]);

const COMMENT_SCORE_PATTERN =
  /<!--\s*greptile_confidence_score\s*:\s*([0-5])\s*-->/i;
const HEADING_SCORE_PATTERN =
  /confidence\s+score\*{0,2}\s*:\s*\*{0,2}\s*([0-5])\s*\/\s*5/i;
const IMPACT_PATTERN = /\*\*\[([^\]\n]*?impact)\]\*\*/i;
const COMMIT_SHA_PATTERN =
  /Last reviewed commit:[\s\S]*?\/commit\/([0-9a-f]{7,40})/i;

const HTML_HEADING_END_PATTERN =
  /<h[1-6][^>]*>[\s\S]*?confidence\s+score[\s\S]*?<\/h[1-6]>/i;
const LINE_SCORE_END_PATTERN = /confidence\s+score[^\n]*/i;
const SUMMARY_END_PATTERN = /<h3\b|<!--|<details\b|<sub\b|(?:^|\n)\s*---(?:\s|$)/i;
const IMPACT_PREFIX_PATTERN = /^\[[^\]\n]*?impact\]\s*/i;

const SUMMARY_MAX_LEN = 180;

/** Return true if `login` belongs to a known Greptile GitHub App / bot user. */
export function isGreptileLogin(login: string | null | undefined): boolean {
  if (!login) return false;
  return GREPTILE_LOGINS.has(login.toLowerCase());
}

function unescapeMarkdown(text: string): string {
  return text
    .replace(/\\([\\`*_[\]()#+\-.!])/g, '$1')
    .replace(/\*\*|__/g, '');
}

function isHtmlOnlyParagraph(paragraph: string): boolean {
  const lines = paragraph
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.length > 0 && lines.every((l) => /^(?:<[^>]+>\s*)+$/.test(l));
}

function extractSummary(body: string): string | undefined {
  const headingMatch =
    body.match(HTML_HEADING_END_PATTERN) ?? body.match(LINE_SCORE_END_PATTERN);
  if (!headingMatch || headingMatch.index === undefined) return undefined;

  const afterHeading = body.slice(headingMatch.index + headingMatch[0].length);
  const endMatch = afterHeading.match(SUMMARY_END_PATTERN);
  const region =
    endMatch && endMatch.index !== undefined
      ? afterHeading.slice(0, endMatch.index)
      : afterHeading;

  const paragraphs = region
    .split(/\n\s*\n/)
    .map((p) => unescapeMarkdown(p).trim())
    .filter((p) => p.length > 0 && !isHtmlOnlyParagraph(p));

  if (paragraphs.length === 0) return undefined;

  const rationale = paragraphs.find((p) => !IMPACT_PREFIX_PATTERN.test(p));
  const chosen = rationale ?? paragraphs[0]!.replace(IMPACT_PREFIX_PATTERN, '');
  const collapsed = chosen.replace(/\s+/g, ' ').trim();
  if (!collapsed) return undefined;

  return collapsed.length > SUMMARY_MAX_LEN
    ? `${collapsed.slice(0, SUMMARY_MAX_LEN - 1).trimEnd()}…`
    : collapsed;
}

/**
 * Parse a Greptile summary comment body into a structured `GreptileReview`.
 * Returns `null` when no valid 0–5 confidence score is present.
 */
export function parseGreptileReview(
  body: string | null | undefined
): GreptileReview | null {
  if (!body) return null;

  const tagMatch = body.match(COMMENT_SCORE_PATTERN);
  const headingMatch = tagMatch ? null : body.match(HEADING_SCORE_PATTERN);
  const rawScore = tagMatch?.[1] ?? headingMatch?.[1];
  if (rawScore === undefined) return null;

  const score = Number(rawScore);
  if (!Number.isInteger(score) || score < 0 || score > 5) return null;

  const impact = body.match(IMPACT_PATTERN)?.[1]?.trim() || undefined;
  const summary = extractSummary(body);
  const reviewedCommitSha = body.match(COMMIT_SHA_PATTERN)?.[1] || undefined;

  return {
    score,
    ...(impact ? { impact } : {}),
    ...(summary ? { summary } : {}),
    ...(reviewedCommitSha ? { reviewedCommitSha } : {}),
  };
}

function commentTimestampMs(comment: GqlSummaryComment): number {
  const ms = Date.parse(comment.updatedAt ?? comment.createdAt);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Find the most recent valid Greptile confidence score across a PR's
 * issue comments, ignoring non-Greptile authors and non-score bot comments.
 */
export function extractGreptileReview(
  comments: readonly GqlSummaryComment[]
): GreptileReview | null {
  let latestReview: GreptileReview | null = null;
  let latestMs = -1;

  for (const comment of comments) {
    if (!isGreptileLogin(comment.author?.login)) continue;
    const parsed = parseGreptileReview(comment.body);
    if (!parsed) continue;

    const ts = commentTimestampMs(comment);
    if (ts >= latestMs) {
      latestMs = ts;
      latestReview = parsed;
    }
  }

  return latestReview;
}

/** Return true when Greptile's reviewed commit differs from the PR's current head SHA. */
export function isGreptileOutdated(
  greptile: GreptileReview,
  headSha: string
): boolean {
  const reviewedSha = greptile.reviewedCommitSha?.toLowerCase();
  const currentSha = headSha.toLowerCase();
  if (!reviewedSha || !currentSha) return false;
  return (
    !currentSha.startsWith(reviewedSha) && !reviewedSha.startsWith(currentSha)
  );
}

/**
 * Derive Greptile's latest confidence score from loaded conversation
 * timeline events as a fallback when PR summary fields omitted it.
 */
export function extractGreptileFromTimeline(
  events: readonly TimelineEvent[] | undefined
): GreptileReview | null {
  if (!events || events.length === 0) return null;
  const comments: GqlSummaryComment[] = [];
  for (const event of events) {
    if (event.kind !== 'comment') continue;
    comments.push({
      createdAt: event.at,
      author: event.author,
      body: event.body,
    });
  }
  return extractGreptileReview(comments);
}
