import { useMemo } from 'react';
import { renderMarkdown } from '../lib/markdown';
import { useApp } from '../store/appStore';

export function useMarkdown(text: string): string {
  const users = useApp((s) => s.users);
  return useMemo(() => {
    const byName = new Map(Object.values(users).map((u) => [u.username.toLowerCase(), u]));
    return renderMarkdown(text, (name) => byName.get(name.toLowerCase()));
  }, [text, users]);
}

export function Markdown({ text, className, block }: { text: string; className?: string; block?: boolean }) {
  const html = useMarkdown(text);
  const Tag = block ? 'div' : 'span';
  return <Tag className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
