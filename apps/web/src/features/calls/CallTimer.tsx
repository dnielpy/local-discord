import { useNow } from '../../hooks/useNow';
import { useApp } from '../../store/appStore';

export function CallTimer({ room }: { room: string }) {
  const startedAt = useApp((s) => s.callStartedAt[room]);
  const now = useNow();
  let text = '';
  if (startedAt) {
    const total = Math.max(0, Math.floor((now - startedAt) / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    text = `${hours ? `${hours}:` : ''}${String(minutes).padStart(hours ? 2 : 1, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return (
    <span className="timer" data-timer={room}>
      {text}
    </span>
  );
}
