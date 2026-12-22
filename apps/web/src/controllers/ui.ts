import type { ReactNode } from 'react';
import { hashFor } from '../lib/conversations';
import { setState, type AnchorRect, type Placement, type Toast } from '../store/appStore';
import type { View } from '../types';

let toastSeq = 0;

export function toast(text: string, kind: Toast['kind'] = '') {
  const id = ++toastSeq;
  setState((s) => ({ toasts: [...s.toasts, { id, text, kind }] }));
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 4200);
}

export function rectOf(target: Element | AnchorRect): AnchorRect {
  if (target instanceof Element) {
    const r = target.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
  }
  return target;
}

export const pointRect = (x: number, y: number): AnchorRect => ({ left: x, top: y, right: x, bottom: y, width: 0, height: 0 });

export function openModal(content: ReactNode, options: { width?: number; cls?: string } = {}) {
  setState({ layer: { kind: 'modal', content, ...options }, menuOpenFor: null });
}

export function openPopout(content: ReactNode, anchor: Element | AnchorRect, placement: Placement = 'right', cls?: string) {
  setState({ layer: { kind: 'popout', content, anchor: rectOf(anchor), placement, cls } });
}

export function openLightbox(src: string, name: string) {
  setState({ layer: { kind: 'lightbox', src, name }, menuOpenFor: null });
}

export function closeLayer() {
  setState({ layer: null, menuOpenFor: null });
}

export function setNav(open: boolean) {
  setState({ navOpen: open });
  if (open) (document.getElementById('composer-input') as HTMLTextAreaElement | null)?.blur();
}

export function navigate(view: View) {
  const target = hashFor(view);
  setState({ navOpen: false });
  if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = target;
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  toast('Copiado al portapapeles.', 'ok');
}

export function focusComposer() {
  (document.getElementById('composer-input') as HTMLTextAreaElement | null)?.focus();
}
