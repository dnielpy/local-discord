import { useEffect, type RefObject } from 'react';

const MIN_VISIBLE_WHEN_CROPPED = 0.7;

export function useVideoFit(ref: RefObject<HTMLVideoElement | HTMLImageElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const width = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
      const height = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
      if (!width || !height || !el.clientWidth || !el.clientHeight) return;
      const ratio = width / height / (el.clientWidth / el.clientHeight);
      el.classList.toggle('whole', Math.min(ratio, 1 / ratio) < MIN_VISIBLE_WHEN_CROPPED);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    const events = ['loadedmetadata', 'resize', 'load'];
    events.forEach((name) => el.addEventListener(name, update));
    return () => {
      observer.disconnect();
      events.forEach((name) => el.removeEventListener(name, update));
    };
  }, [ref]);
}
