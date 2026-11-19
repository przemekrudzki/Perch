export function resolveImageUrl(src: string | undefined, prUrl: string): URL | null {
  if (!src?.trim()) return null;
  try {
    const url = new URL(src, prUrl);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/** Map GitHub's file image URLs to the API origin that accepts Perch's token. */
export function repositoryImageApiUrl(src: URL): string | null {
  if (src.protocol !== 'https:' || src.port || src.username || src.password) return null;
  const [owner, repo, ...parts] = src.pathname.slice(1).split('/');
  if (!owner || !repo || !/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;

  if (src.hostname === 'github.com') {
    const view = parts.shift();
    if (view !== 'blob' && view !== 'raw') return null;
  } else if (src.hostname !== 'raw.githubusercontent.com') {
    return null;
  }

  try {
    const refParts = parts[0] === 'refs' && /^(heads|tags)$/.test(parts[1] ?? '')
      ? parts.splice(0, 3)
      : parts.splice(0, 1);
    const ref = refParts.map(decodeURIComponent).join('/');
    if (!ref || parts.length === 0 || parts.some((part) => !part)) return null;

    const url = new URL(`https://api.github.com/repos/${owner}/${repo}/contents/${parts.join('/')}`);
    url.searchParams.set('ref', ref);
    return url.href;
  } catch {
    return null;
  }
}

export async function fetchRepositoryImage(url: string, token: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github.raw+json',
      Authorization: `Bearer ${token}`,
    },
    redirect: 'error',
    signal,
  });
  if (!response.ok) throw new Error('Could not load the repository image.');
  const contentType = response.headers.get('Content-Type')?.split(';')[0]?.trim();
  if (contentType?.startsWith('image/')) return response.blob();
  if (contentType !== 'application/vnd.github.raw+json' && contentType !== 'application/octet-stream') {
    throw new Error('Could not load the repository image.');
  }

  // GitHub labels raw file bytes with its API media type. The browser can
  // recognize raster formats from the bytes, while SVG needs its image type.
  const blob = await response.blob();
  const isSvg = /\.svg$/i.test(new URL(url).pathname);
  return blob.slice(0, blob.size, isSvg ? 'image/svg+xml' : '');
}
