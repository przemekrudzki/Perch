import { describe, expect, it, vi } from 'vitest';
import { fetchRepositoryImage, repositoryImageApiUrl, resolveImageUrl } from './conversationImages';

const prUrl = 'https://github.com/example/repo/pull/1';

describe('conversation image URLs', () => {
  it('keeps signed attachment URLs intact and resolves GitHub-relative paths', () => {
    const signed = 'https://private-user-images.githubusercontent.com/123/image.png?jwt=signature';
    expect(resolveImageUrl(signed, prUrl)?.href).toBe(signed);
    expect(resolveImageUrl('/user-attachments/assets/example', prUrl)?.href)
      .toBe('https://github.com/user-attachments/assets/example');
    expect(resolveImageUrl('javascript:void(0)', prUrl)).toBeNull();
  });

  it('uses the GitHub API for repository blob and raw URLs', () => {
    const blob = new URL('https://github.com/example/repo/blob/abc123/screenshots/My%20shot.png?raw=true');
    const raw = new URL('https://raw.githubusercontent.com/example/repo/refs/heads/feature%2Fexample/image.png');
    expect(repositoryImageApiUrl(blob))
      .toBe('https://api.github.com/repos/example/repo/contents/screenshots/My%20shot.png?ref=abc123');
    expect(repositoryImageApiUrl(raw))
      .toBe('https://api.github.com/repos/example/repo/contents/image.png?ref=refs%2Fheads%2Ffeature%2Fexample');
  });

  it('skips authenticated requests for attachments and other hosts', () => {
    for (const url of [
      'https://github.com/user-attachments/assets/example',
      'https://private-user-images.githubusercontent.com/123/image.png?jwt=signature',
      'https://github.com.example.org/example/repo/blob/main/image.png',
    ]) {
      expect(repositoryImageApiUrl(new URL(url))).toBeNull();
    }
  });

  it('makes raw GitHub API responses usable as image blobs', async () => {
    const url = 'https://api.github.com/repos/example/repo/contents/screenshots/diagram.svg?ref=main';
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
    const signal = new AbortController().signal;
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(svg, {
      headers: { 'Content-Type': 'application/vnd.github.raw+json; charset=utf-8' },
    }));
    try {
      const image = await fetchRepositoryImage(url, 'test-token', signal);
      expect(image.type).toBe('image/svg+xml');
      expect(await image.text()).toBe(svg);
      expect(fetch).toHaveBeenCalledWith(url, {
        headers: { Accept: 'application/vnd.github.raw+json', Authorization: 'Bearer test-token' },
        redirect: 'error',
        signal,
      });
    } finally {
      fetch.mockRestore();
    }
  });
});
