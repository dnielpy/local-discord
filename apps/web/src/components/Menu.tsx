import type { MouseEvent } from 'react';
import { closeLayer } from '../controllers/ui';
import { Icon } from './Icon';

export interface MenuItem {
  id: string;
  label: string;
  icon?: string;
  danger?: boolean;
  dot?: string;
  desc?: string;
}

export type MenuEntry = MenuItem | '-';

export function Menu({ items, onPick }: { items: MenuEntry[]; onPick: (id: string, event: { shift: boolean }) => void }) {
  const pick = (item: MenuItem) => (e: MouseEvent) => {
    closeLayer();
    onPick(item.id, { shift: e.shiftKey });
  };
  return (
    <div className="menu">
      {items.map((item, i) =>
        item === '-' ? (
          <div className="sep" key={`sep-${i}`} />
        ) : (
          <button className={`item ${item.danger ? 'danger' : ''}`} key={item.id} onClick={pick(item)}>
            <span className="left">
              {item.dot && <span className="status-dot" style={{ background: item.dot }} />}
              <span>
                {item.label}
                {item.desc && <span className="desc">{item.desc}</span>}
              </span>
            </span>
            {item.icon && <Icon name={item.icon} size={18} />}
          </button>
        ),
      )}
    </div>
  );
}
