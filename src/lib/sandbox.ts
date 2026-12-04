import type { DashboardPR } from '../types/dashboard';

/**
 * Kritik deploys every PR branch to `https://<slug>.sandbox.kritik.io`
 * (kritik `.github/workflows/ci.yml` → CodeBuild → the infrastructure repo's
 * sandbox-kritik deploy Lambda). These helpers mirror that naming.
 */
export const SANDBOX_DOMAIN = 'sandbox.kritik.io';
export const SANDBOX_REPO = 'kritikio/kritik';

/**
 * Same rule as `sanitize_branch` in the deploy Lambda. Kept identical on
 * purpose, including its quirks (underscores, 64-char cap), so the link
 * points where the Lambda actually routes.
 */
export function sandboxSlug(branch: string): string {
  return branch.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || 'main';
}

export function sandboxUrl(
  pr: Pick<DashboardPR, 'repoNameWithOwner' | 'isMerged' | 'headRefName'>
): string | null {
  if (pr.repoNameWithOwner !== SANDBOX_REPO || pr.isMerged) return null;
  return `https://${sandboxSlug(pr.headRefName)}.${SANDBOX_DOMAIN}`;
}
