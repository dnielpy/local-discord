import type { User } from '../types';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

export function renderMarkdown(text: string, findUser: (username: string) => User | undefined): string {
  const tokens: string[] = [];
  const keep = (html: string) => `\u0000${tokens.push(html) - 1}\u0000`;
  let s = String(text);
  s = s.replace(/```(?:[a-z0-9+#-]*\n)?([\s\S]*?)```/gi, (_, code: string) =>
    keep(`<pre>${escapeHtml(code.replace(/^\n+|\n+$/g, ''))}</pre>`),
  );
  s = s.replace(/`([^`\n]+)`/g, (_, code: string) => keep(`<code>${escapeHtml(code)}</code>`));
  s = s.replace(/https?:\/\/[^\s<>"]+[^\s<>".,:;!?'")\]]/g, (url) =>
    keep(`<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer noopener">${escapeHtml(url)}</a>`),
  );
  s = s.replace(/@(everyone|here|todos|[a-z0-9_.]{2,32})/gi, (match, name: string) => {
    if (/^(everyone|here|todos)$/i.test(name)) return keep(`<span class="mention">@${escapeHtml(name)}</span>`);
    const user = findUser(name);
    return user ? keep(`<span class="mention" data-user="${user.id}">@${escapeHtml(user.displayName)}</span>`) : match;
  });
  s = escapeHtml(s)
    .replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__([\s\S]+?)__/g, '<u>$1</u>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([\s\S]+?)~~/g, '<s>$1</s>')
    .replace(/\|\|([\s\S]+?)\|\|/g, '<span class="spoiler">$1</span>')
    .replace(/^&gt; (.*)$/gm, '<blockquote>$1</blockquote>')
    .replace(/<\/blockquote>\n/g, '</blockquote>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => tokens[Number(i)]);
}
