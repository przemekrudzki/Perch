import { useEffect, useMemo, useState } from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { useQuery } from '@tanstack/react-query';
import { fromDom } from 'hast-util-from-dom';
import { defaultSchema, sanitize } from 'hast-util-sanitize';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { fetchRepositoryImage, repositoryImageApiUrl, resolveImageUrl } from '../lib/conversationImages';
import { useUIStore } from '../store';
import type { TimelineEvent } from '../types/dashboard';

const commentSchema = {
  ...defaultSchema,
  ancestors: { ...defaultSchema.ancestors, source: ['picture'] },
  protocols: { ...defaultSchema.protocols, srcSet: ['http', 'https'] },
  strip: [...(defaultSchema.strip ?? []), 'style'],
};

interface Props {
  event: Pick<TimelineEvent, 'body' | 'bodyHTML'>;
  prUrl: string;
  timeline?: boolean;
}

export function CommentBody({ event: { body, bodyHTML }, prUrl, timeline }: Props) {
  const html = useMemo(() => {
    if (bodyHTML === undefined) return undefined;
    // Template content stays inert until the sanitized tree is rendered.
    const template = document.createElement('template');
    template.innerHTML = bodyHTML.trim();
    return sanitize(fromDom(template.content), commentSchema);
  }, [bodyHTML]);
  const components = useMemo(() => ({
    a: ({ children, href, title }) => {
      if (!href) return <>{children}</>;
      try {
        const url = new URL(href, prUrl);
        return <a href={url.href} title={title} target="_blank" rel="noopener noreferrer">{children}</a>;
      } catch {
        return <>{children}</>;
      }
    },
    img: ({ src, alt, title, width, height }) => {
      const url = resolveImageUrl(src, prUrl);
      if (!url) return alt || null;
      // A signed URL can change on every conversation refresh. Keep the
      // current image mounted when GitHub re-signs the same attachment.
      const key = url.hostname === 'private-user-images.githubusercontent.com'
        ? url.origin + url.pathname
        : url.href;
      return <CommentImage key={key} url={url} alt={alt} title={title} width={width} height={height} />;
    },
    table: ({ children }) => <div className="comment-table"><table>{children}</table></div>,
  } satisfies Components), [prUrl]);

  if (html?.type === 'root' && html.children.length === 0) return null;
  if (!html && !body?.trim()) return null;
  return (
    <div className={timeline ? 'comment-body timeline-comment' : 'comment-body'}>
      {html
        ? toJsxRuntime(html, { Fragment, jsx, jsxs, components })
        : <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} skipHtml>{body}</ReactMarkdown>}
    </div>
  );
}

function CommentImage({
  url,
  alt,
  title,
  width,
  height,
}: Pick<React.ImgHTMLAttributes<HTMLImageElement>, 'alt' | 'title' | 'width' | 'height'> & { url: URL }) {
  const [loadedSrc, setLoadedSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  const token = useUIStore((s) => s.token);
  const apiUrl = failed ? repositoryImageApiUrl(url) : null;
  const { data: blob } = useQuery({
    queryKey: ['pr-comment-image', token, apiUrl],
    enabled: Boolean(token && apiUrl),
    queryFn: ({ signal }) => fetchRepositoryImage(apiUrl!, token!, signal),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const [objectUrl, setObjectUrl] = useState<string>();
  useEffect(() => {
    if (!blob) {
      setObjectUrl(undefined);
      return;
    }
    const localUrl = URL.createObjectURL(blob);
    setObjectUrl(localUrl);
    return () => URL.revokeObjectURL(localUrl);
  }, [blob]);

  const signed = url.hostname === 'private-user-images.githubusercontent.com';
  return (
    <img
      src={objectUrl ?? loadedSrc ?? url.href}
      alt={alt ?? ''}
      title={title}
      width={width}
      height={height}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={({ currentTarget }) => {
        if (signed) setLoadedSrc(currentTarget.src);
      }}
      onError={() => {
        if (signed) setLoadedSrc(undefined);
        else setFailed(true);
      }}
    />
  );
}
