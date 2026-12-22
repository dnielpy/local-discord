import { Fragment, useMemo, useState, type MouseEvent } from 'react';
import { ALL_EMOJI, EMOJI, type EmojiSection } from '../../assets/emoji';
import { closeLayer, openPopout } from '../../controllers/ui';
import { load, save } from '../../lib/storage';
import type { AnchorRect, Placement } from '../../store/appStore';

function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(() => load('recentEmoji', []));
  const sections = useMemo<EmojiSection[]>(() => {
    const q = query.trim().toLowerCase();
    if (q) return [['Resultados', ALL_EMOJI.filter(([, keywords]) => keywords.includes(q))]];
    return [...(recent.length ? [['Usados con frecuencia', recent.map((e) => [e, ''])] as EmojiSection] : []), ...EMOJI];
  }, [query, recent]);
  const pick = (emoji: string) => (e: MouseEvent) => {
    const next = [emoji, ...recent.filter((x) => x !== emoji)].slice(0, 18);
    save('recentEmoji', next);
    setRecent(next);
    if (!e.shiftKey) closeLayer();
    onPick(emoji);
  };
  return (
    <div className="emoji-picker">
      <div className="head">
        <input id="emoji-search" placeholder="Busca el emoji perfecto" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="grid thin-scroll" id="emoji-grid">
        {sections.map(([title, items]) => (
          <Fragment key={title}>
            <h5>{title}</h5>
            <div className="cells">
              {items.map(([emoji, keywords]) => (
                <button key={emoji} title={keywords} onClick={pick(emoji)}>
                  {emoji}
                </button>
              ))}
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

export function openEmojiPicker(anchor: Element | AnchorRect, onPick: (emoji: string) => void, placement: Placement = 'top-end') {
  openPopout(<EmojiPicker onPick={onPick} />, anchor, placement);
}
