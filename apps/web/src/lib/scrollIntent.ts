export type ScrollIntent = 'stick' | 'preserve' | null;

let intent: ScrollIntent = null;

export function requestScroll(next: Exclude<ScrollIntent, null>) {
  if (intent === 'stick') return;
  intent = next;
}

export function takeScrollIntent(): ScrollIntent {
  const current = intent;
  intent = null;
  return current;
}

export function messagesElement(): HTMLElement | null {
  return document.getElementById('messages');
}

export function isAtBottom(): boolean {
  const el = messagesElement();
  if (!el) return false;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 40;
}
