import { useSyncExternalStore } from 'react';

const narrowQuery = window.matchMedia('(max-width: 900px)');
const mobileQuery = window.matchMedia('(max-width: 700px)');
const touchQuery = window.matchMedia('(hover: none), (pointer: coarse)');

export const isNarrow = () => narrowQuery.matches;
export const isMobile = () => mobileQuery.matches;
export const isTouch = () => touchQuery.matches;

function useQuery(query: MediaQueryList): boolean {
  return useSyncExternalStore(
    (notify) => {
      query.addEventListener('change', notify);
      return () => query.removeEventListener('change', notify);
    },
    () => query.matches,
  );
}

export const useNarrow = () => useQuery(narrowQuery);
export const useMobile = () => useQuery(mobileQuery);
export const useTouch = () => useQuery(touchQuery);

export function onMediaChange(kind: 'narrow' | 'mobile', listener: () => void): () => void {
  const query = kind === 'narrow' ? narrowQuery : mobileQuery;
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
