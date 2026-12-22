type EventHandler = (event: Record<string, unknown> & { type: string }) => void;

interface SocketHandlers {
  onEvent: EventHandler;
  onBinary: (data: ArrayBuffer) => void;
  onOpen: () => void;
  onClose: (code: number) => void;
}

const DROPPED_ON_RECONNECT = new Set(['voice_join', 'rtc']);
const MAX_BINARY_BACKLOG = 512 * 1024;

export class SocketClient {
  private ws: WebSocket | null = null;
  private queue: Record<string, unknown>[] = [];
  private heartbeat: ReturnType<typeof setInterval> | null = null;

  connect(handlers: SocketHandlers) {
    this.disconnect();
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      const queued = this.queue.filter((m) => !DROPPED_ON_RECONNECT.has(String(m.type)));
      this.queue = [];
      for (const message of queued) this.send(message);
      handlers.onOpen();
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') {
        handlers.onBinary(e.data as ArrayBuffer);
        return;
      }
      try {
        handlers.onEvent(JSON.parse(e.data));
      } catch {
        return;
      }
    };
    ws.onclose = (e) => handlers.onClose(e.code);
    this.ws = ws;
    this.heartbeat = setInterval(() => this.send({ type: 'ping' }), 30000);
  }

  disconnect() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    if (!this.ws) return;
    this.ws.onclose = null;
    this.ws.close();
    this.ws = null;
  }

  send(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
    else this.queue.push(payload);
  }

  sendBinary(data: ArrayBuffer) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.ws.bufferedAmount < MAX_BINARY_BACKLOG) this.ws.send(data);
  }

  bufferedAmount() {
    return this.ws?.bufferedAmount ?? 0;
  }
}

export const socket = new SocketClient();
