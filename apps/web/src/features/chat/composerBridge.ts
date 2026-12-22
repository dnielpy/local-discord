import { getState, setState } from '../../store/appStore';
import { currentKey } from '../../store/selectors';

export function composerElement(): HTMLTextAreaElement | null {
  return document.getElementById('composer-input') as HTMLTextAreaElement | null;
}

export function setDraft(key: string, value: string) {
  setState((s) => ({ drafts: { ...s.drafts, [key]: value } }));
}

export function insertIntoComposer(text: string) {
  const textarea = composerElement();
  const key = currentKey();
  if (!textarea || !key) return;
  const value = getState().drafts[key] ?? '';
  const start = textarea.selectionStart ?? value.length;
  const end = textarea.selectionEnd ?? start;
  setDraft(key, value.slice(0, start) + text + value.slice(end));
  requestAnimationFrame(() => {
    textarea.focus();
    textarea.setSelectionRange(start + text.length, start + text.length);
  });
}

export function autosize(textarea: HTMLTextAreaElement) {
  textarea.style.height = 'auto';
  textarea.style.height = `${Math.min(textarea.scrollHeight, window.innerHeight * 0.5)}px`;
}
