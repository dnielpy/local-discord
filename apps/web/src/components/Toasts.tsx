import { useApp } from '../store/appStore';

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="toasts" id="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
