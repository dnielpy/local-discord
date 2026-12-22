export const timeFmt = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' });
export const dayFmt = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'long', year: 'numeric' });
const shortDateFmt = new Intl.DateTimeFormat('es', { day: '2-digit', month: '2-digit', year: 'numeric' });

export const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function stamp(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const t = timeFmt.format(d);
  if (sameDay(d, now)) return `hoy a las ${t}`;
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (sameDay(d, yesterday)) return `ayer a las ${t}`;
  return `${shortDateFmt.format(d)} ${t}`;
}

export function fullStamp(ts: number): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} ${timeFmt.format(d)}`;
}

export function sinceText(ts: number | null | undefined): string {
  if (!ts) return '';
  const minutes = Math.round((Date.now() - ts) / 60000);
  if (minutes < 1) return 'hace un momento';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'hace 1 día' : `hace ${days} días`;
}

export function fmtGB(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (!bytes) return '0 GB';
  if (gb < 0.01) return `${gb.toFixed(4)} GB`;
  return `${gb.toFixed(2)} GB`;
}

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function shortDate(ts: number): string {
  return new Date(ts).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function longDate(ts: number): string {
  return new Date(ts).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function initials(name: string): string {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || '?').slice(0, 2).toUpperCase();
}

export function plainPreview(text: string | null | undefined): string {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, '[código]')
    .replace(/[*_~|`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function callDuration(startedAt: number | undefined): string {
  if (!startedAt) return '';
  const total = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s).padStart(2, '0')}`;
}
