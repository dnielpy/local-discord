import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { closeLayer } from '../controllers/ui';
import { useMobile } from '../lib/media';
import { useApp, type AnchorRect, type Placement } from '../store/appStore';

function position(anchor: AnchorRect, placement: Placement, width: number, height: number) {
  let x: number;
  let y: number;
  switch (placement) {
    case 'right':
      x = anchor.right + 8;
      y = anchor.top;
      break;
    case 'left':
      x = anchor.left - width - 8;
      y = anchor.top;
      break;
    case 'top':
      x = anchor.left + anchor.width / 2 - width / 2;
      y = anchor.top - height - 8;
      break;
    case 'top-end':
      x = anchor.right - width;
      y = anchor.top - height - 8;
      break;
    case 'point':
      x = anchor.left;
      y = anchor.top;
      break;
    default:
      x = anchor.left;
      y = anchor.bottom + 8;
  }
  return {
    left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
    top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
  };
}

const closeOnBackdrop = (e: MouseEvent) => {
  if (e.target === e.currentTarget) closeLayer();
};

function Popout({ layer }: { layer: Extract<NonNullable<ReturnType<typeof useApp.getState>['layer']>, { kind: 'popout' }> }) {
  const ref = useRef<HTMLDivElement>(null);
  const mobile = useMobile();
  const [coords, setCoords] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    if (mobile || !element) return;
    const place = () => setCoords(position(layer.anchor, layer.placement, element.offsetWidth, element.offsetHeight));
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
  }, [layer, mobile]);
  if (mobile) {
    return (
      <>
        <div className="layer-backdrop sheet-backdrop" onClick={closeOnBackdrop} />
        <div className={`popout sheet ${layer.cls ?? ''}`} id="popout">
          <div className="sheet-handle" onClick={closeLayer} />
          {layer.content}
        </div>
      </>
    );
  }
  return (
    <>
      <div className="layer-backdrop clear" onClick={closeOnBackdrop} />
      <div
        className={`popout ${layer.cls ?? ''}`}
        id="popout"
        ref={ref}
        style={coords ? { left: coords.left, top: coords.top } : { visibility: 'hidden' }}
      >
        {layer.content}
      </div>
    </>
  );
}

export function LayerHost() {
  const layer = useApp((s) => s.layer);
  if (!layer) return <div id="layer" />;
  return (
    <div id="layer">
      {layer.kind === 'modal' && (
        <div className="layer-backdrop" onClick={closeOnBackdrop}>
          <div className={`modal ${layer.cls ?? ''}`} style={layer.width ? { width: layer.width } : undefined}>
            {layer.content}
          </div>
        </div>
      )}
      {layer.kind === 'popout' && <Popout layer={layer} />}
      {layer.kind === 'lightbox' && (
        <div className="lightbox" onClick={closeOnBackdrop}>
          <img src={layer.src} alt={layer.name} />
          <a href={layer.src} target="_blank" rel="noopener" download={layer.name}>
            Abrir original
          </a>
        </div>
      )}
    </div>
  );
}
