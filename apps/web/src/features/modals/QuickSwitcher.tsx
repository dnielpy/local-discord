import { CHANNEL_ICON } from '../../lib/channelKinds';
import { useMemo, useState, type ReactNode } from 'react';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { closeLayer, navigate, openModal } from '../../controllers/ui';
import { useApp } from '../../store/appStore';
import type { View } from '../../types';

interface SwitchItem {
  key: string;
  view: View;
  content: ReactNode;
}

const nameStyle = { color: 'var(--header-primary)', fontWeight: 500 };

function QuickSwitcher() {
  const users = useApp((s) => s.users);
  const channels = useApp((s) => s.channels);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const items = useMemo<SwitchItem[]>(() => {
    const q = query.trim().toLowerCase().replace(/^[#@]/, '');
    const people = Object.values(users)
      .filter((u) => !q || u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q))
      .map((u) => ({
        key: `u${u.id}`,
        view: { kind: 'dm', userId: u.id } as View,
        content: (
          <>
            <Avatar user={u} size={20} status ring="var(--bg-primary)" />
            <span style={nameStyle}>{u.displayName}</span>
            <span style={{ color: 'var(--text-muted)', fontSize: 14 }}>{u.username}</span>
          </>
        ),
      }));
    const rooms = channels
      .filter((c) => !q || c.name.toLowerCase().includes(q))
      .map((c) => ({
        key: `c${c.id}`,
        view: (c.kind === 'text' ? { kind: 'channel', id: c.id } : { kind: 'voice', id: c.id }) as View,
        content: (
          <>
            <Icon name={CHANNEL_ICON[c.kind]} size={20} />
            <span style={nameStyle}>{c.name}</span>
            <span style={{ color: 'var(--text-muted)', fontSize: 12, marginLeft: 'auto', textTransform: 'uppercase', fontWeight: 600 }}>
              Charla LAN
            </span>
          </>
        ),
      }));
    return [...people, ...rooms].slice(0, 12);
  }, [query, users, channels]);
  const current = Math.min(selected, Math.max(0, items.length - 1));
  const go = (item?: SwitchItem) => {
    if (!item) return;
    closeLayer();
    navigate(item.view);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const count = Math.max(1, items.length);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelected((current + 1) % count);
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelected((current - 1 + items.length) % count);
    }
    if (e.key === 'Enter') go(items[current]);
  };
  return (
    <div className="modal-body" style={{ padding: 20 }}>
      <input
        className="input"
        id="qs-input"
        placeholder="¿Adónde quieres ir?"
        style={{ height: 56, fontSize: 20, padding: '0 16px' }}
        autoFocus
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setSelected(0);
        }}
        onKeyDown={onKey}
      />
      <div id="qs-list" style={{ marginTop: 12, maxHeight: 340, overflowY: 'auto' }} className="thin-scroll">
        {items.length ? (
          items.map((item, i) => (
            <div
              key={item.key}
              onClick={() => go(item)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                height: 40,
                padding: '0 10px',
                borderRadius: 4,
                cursor: 'pointer',
                color: 'var(--interactive-normal)',
                ...(i === current ? { background: 'var(--bg-mod-selected)' } : {}),
              }}
            >
              {item.content}
            </div>
          ))
        ) : (
          <div style={{ padding: 16, color: 'var(--text-muted)', textAlign: 'center' }}>No hay resultados</div>
        )}
      </div>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '12px 0 0' }}>
        <b style={{ color: 'var(--green)' }}>CONSEJO:</b> pulsa Ctrl+K en cualquier momento para abrir este buscador.
      </p>
    </div>
  );
}

export const openQuickSwitcher = () => openModal(<QuickSwitcher />, { width: 570 });
