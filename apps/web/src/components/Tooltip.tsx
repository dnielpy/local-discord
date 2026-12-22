import { useEffect, useRef } from 'react';
import { isTouch } from '../lib/media';

export function Tooltip() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = ref.current!;
    let target: HTMLElement | null = null;
    const over = (e: MouseEvent) => {
      if (isTouch()) return;
      const next = (e.target as Element).closest<HTMLElement>('[data-tip]');
      if (next === target) return;
      target = next;
      if (!next || !next.dataset.tip) {
        tip.hidden = true;
        return;
      }
      const pos = next.dataset.tipPos || 'top';
      tip.textContent = next.dataset.tip;
      tip.className = `tooltip ${pos} ${pos === 'right' ? 'big' : ''}`;
      tip.hidden = false;
      const r = next.getBoundingClientRect();
      const w = tip.offsetWidth;
      const h = tip.offsetHeight;
      let x: number;
      let y: number;
      if (pos === 'right') {
        x = r.right + 12;
        y = r.top + r.height / 2 - h / 2;
      } else if (pos === 'bottom') {
        x = r.left + r.width / 2 - w / 2;
        y = r.bottom + 8;
      } else {
        x = r.left + r.width / 2 - w / 2;
        y = r.top - h - 8;
      }
      tip.style.left = `${Math.max(4, Math.min(x, innerWidth - w - 4))}px`;
      tip.style.top = `${Math.max(4, y)}px`;
    };
    const hide = () => {
      tip.hidden = true;
      target = null;
    };
    document.addEventListener('mouseover', over);
    document.addEventListener('mousedown', hide);
    return () => {
      document.removeEventListener('mouseover', over);
      document.removeEventListener('mousedown', hide);
    };
  }, []);
  return <div id="tooltip" className="tooltip" hidden ref={ref} />;
}
