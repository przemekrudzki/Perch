import { describe, expect, it } from 'vitest';
import { sandboxSlug, sandboxUrl } from './sandbox';

describe('sandboxSlug', () => {
  it('replaces slashes the way the sandbox deploy Lambda does', () => {
    expect(sandboxSlug('feature/KRIT-123-foo')).toBe('feature-KRIT-123-foo');
  });

  it('keeps underscores and replaces dots', () => {
    expect(sandboxSlug('task/fix.v2_x')).toBe('task-fix-v2_x');
  });

  it('truncates to 64 characters', () => {
    expect(sandboxSlug('a'.repeat(70))).toHaveLength(64);
  });

  it('falls back to main for an empty branch', () => {
    expect(sandboxSlug('')).toBe('main');
  });
});

describe('sandboxUrl', () => {
  const pr = {
    repoNameWithOwner: 'kritikio/kritik',
    isMerged: false,
    headRefName: 'feature/KRIT-1',
  };

  it('builds the sandbox host for an open Kritik PR', () => {
    expect(sandboxUrl(pr)).toBe('https://feature-KRIT-1.sandbox.kritik.io');
  });

  it('returns null for other repositories', () => {
    expect(
      sandboxUrl({ ...pr, repoNameWithOwner: 'kritikio/infrastructure' })
    ).toBeNull();
  });

  it('returns null for merged PRs', () => {
    expect(sandboxUrl({ ...pr, isMerged: true })).toBeNull();
  });
});
