import { useLayoutEffect, useState, type RefObject } from 'react';

const WIDEST = 16 / 9;
const TALLEST = 3 / 4;
const STRIP_MAX_HEIGHT = 96;

interface TileLayout {
  width: number;
  height: number;
  stripWidth: number;
  stripHeight: number;
}

function fitTile(width: number, height: number, maxWidth: number) {
  let w = Math.min(width, maxWidth);
  let h = height;
  if (w / h > WIDEST) w = h * WIDEST;
  if (w / h < TALLEST) h = w / TALLEST;
  if (maxWidth !== Infinity) h = Math.min(h, w / WIDEST);
  return { width: Math.floor(w), height: Math.floor(h) };
}

function largestTile(width: number, height: number, gap: number, count: number, maxWidth: number) {
  let best = { width: 0, height: 0 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const cellWidth = (width - gap * (columns - 1)) / columns;
    const cellHeight = (height - gap * (rows - 1)) / rows;
    if (cellWidth <= 0 || cellHeight <= 0) continue;
    const tile = fitTile(cellWidth, cellHeight, maxWidth);
    if (tile.width * tile.height > best.width * best.height) best = tile;
  }
  return best;
}

function focusLayout(width: number, height: number, gap: number, count: number): TileLayout {
  const others = count - 1;
  if (!others) return { width, height, stripWidth: 0, stripHeight: 0 };
  const stripHeight = Math.floor(Math.min(STRIP_MAX_HEIGHT, height * 0.24));
  const stripWidth = Math.floor(Math.min(stripHeight * WIDEST, (width - gap * (others - 1)) / others));
  return { width, height: height - stripHeight - gap, stripWidth, stripHeight };
}

export function useTileLayout(ref: RefObject<HTMLElement | null>, count: number, focused: boolean, maxWidth: number) {
  const [layout, setLayout] = useState<TileLayout | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const width = Math.floor(el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
      const height = Math.floor(el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom));
      const gap = parseFloat(style.columnGap) || 0;
      if (width <= 0 || height <= 0) return;
      setLayout(
        focused
          ? focusLayout(width, height, gap, count)
          : { ...largestTile(width, height, gap, count, maxWidth), stripWidth: 0, stripHeight: 0 },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, count, focused, maxWidth]);
  return layout;
}
