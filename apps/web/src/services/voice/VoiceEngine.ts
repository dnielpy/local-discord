import type { Settings } from '../../types';
import { WORKLET_SOURCE } from './worklet';

const KIND_AUDIO = 1;
const KIND_VIDEO = 2;
const RELAY_VIDEO_WIDTH = 640;
const RELAY_VIDEO_INTERVAL = 80;
const RELAY_VIDEO_TTL = 4000;

type Analyser = { analyser: AnalyserNode; data: Uint8Array<ArrayBuffer>; source: AudioNode };

interface Peer {
  pc: RTCPeerConnection;
  initiator: boolean;
  audio: HTMLAudioElement | null;
  analyser: Analyser | null;
  pending: RTCIceCandidateInit[];
  state: RTCPeerConnectionState;
  createdAt: number;
  videoTx: RTCRtpTransceiver | null;
  videoStream: MediaStream | null;
  videoLive: boolean;
}

interface RelayPlayer {
  node: AudioWorkletNode | null;
  gain: GainNode | null;
  analyser: Analyser | null;
  last: number;
  pending: Int16Array[];
}

interface VideoCapture {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  timer: ReturnType<typeof setInterval>;
  inFlight: boolean;
}

export type RemoteVideo = { kind: 'stream'; stream: MediaStream } | { kind: 'img'; url: string } | null;

export interface Signal {
  room: string;
  from: number;
  data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
}

export interface VoiceTransport {
  send: (payload: Record<string, unknown>) => void;
  sendBinary: (data: ArrayBuffer) => void;
  bufferedAmount: () => number;
}

export interface VoiceHost {
  members: () => number[];
  settings: () => Settings;
  onSpeaking: (speaking: Set<number | 'me'>) => void;
  onError: (message: string) => void;
}

type Listener = () => void;
type FrameListener = (url: string) => void;

export class VoiceEngine {
  room: string | null = null;
  status: 'idle' | 'connecting' | 'connected' = 'idle';
  muted = false;
  deafened = false;
  videoOn = false;
  facing: 'user' | 'environment' = 'user';
  camStream: MediaStream | null = null;

  private transport: VoiceTransport | null = null;
  private host: VoiceHost | null = null;
  private version = 0;
  private listeners = new Set<Listener>();
  private frameListeners = new Map<number, Set<FrameListener>>();
  private localStream: MediaStream | null = null;
  private peers = new Map<number, Peer>();
  /** STUN/TURN servers sent by the API in `hello`; empty means direct LAN connections only. */
  private iceServers: RTCIceServer[] = [];
  private players = new Map<number, RelayPlayer>();
  private relayVideo = new Map<number, { url: string; last: number }>();
  private videoCapture: VideoCapture | null = null;
  private capture: { source: MediaStreamAudioSourceNode; node: AudioWorkletNode; sinkGain: GainNode } | null = null;
  private workletReady: Promise<void> | null = null;
  private signalChain: Promise<void> = Promise.resolve();
  private joinedAt = 0;
  private lastQuality: string | null = null;
  private mutedBeforeDeafen = false;
  private speaking = new Set<number | 'me'>();
  private audioCtx: AudioContext | null = null;
  private localAnalyser: Analyser | null = null;
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  private videoBusy = false;

  connect(transport: VoiceTransport, host: VoiceHost) {
    this.transport = transport;
    this.host = host;
  }

  subscribe = (listener: Listener) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = () => this.version;

  onRelayFrame(userId: number, listener: FrameListener) {
    const set = this.frameListeners.get(userId) ?? new Set<FrameListener>();
    set.add(listener);
    this.frameListeners.set(userId, set);
    return () => {
      set.delete(listener);
    };
  }

  get active() {
    return !!this.room;
  }

  private emit() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  private send(payload: Record<string, unknown>) {
    this.transport?.send(payload);
  }

  private get settings(): Settings {
    return this.host!.settings();
  }

  private members(): number[] {
    return this.host?.members() ?? [];
  }

  private ensureCtx(): AudioContext {
    if (!this.audioCtx) this.audioCtx = new AudioContext();
    if (this.audioCtx.state === 'suspended') void this.audioCtx.resume();
    return this.audioCtx;
  }

  async getMic(): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Tu navegador no permite usar el micrófono en esta página. Ábrela con https:// y acepta el certificado.');
    }
    const settings = this.settings;
    const audio: MediaTrackConstraints = {
      echoCancellation: settings.echoCancellation,
      noiseSuppression: settings.noiseSuppression,
      autoGainControl: true,
    };
    if (settings.inputDevice) audio.deviceId = { ideal: settings.inputDevice };
    return navigator.mediaDevices.getUserMedia({ audio, video: false });
  }

  async join(room: string, options: { video?: boolean } = {}): Promise<boolean> {
    if (this.room === room) {
      if (options.video && !this.videoOn) void this.setVideo(true);
      return true;
    }
    if (this.room) this.leave();
    this.status = 'connecting';
    this.room = room;
    this.emit();
    try {
      this.localStream = await this.getMic();
    } catch (err) {
      this.room = null;
      this.status = 'idle';
      this.emit();
      const name = (err as DOMException)?.name;
      if (name === 'NotAllowedError') this.host?.onError('Permiso de micrófono denegado. Actívalo en el candado de la barra de direcciones.');
      else if (name === 'NotFoundError') this.host?.onError('No se encontró ningún micrófono.');
      else this.host?.onError((err as Error).message || 'No se pudo acceder al micrófono.');
      return false;
    }
    if (this.room !== room) {
      this.localStream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.applyMute();
    const ctx = this.ensureCtx();
    this.localAnalyser = this.makeAnalyser(ctx, this.localStream);
    this.joinedAt = Date.now();
    await this.setupCapture().catch((err) => console.warn('relay capture', err));
    if (this.room !== room) return false;
    this.startMeter();
    this.send({ type: 'voice_join', room });
    if (options.video) void this.setVideo(true);
    return true;
  }

  private async getCamera(): Promise<MediaStream> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Tu navegador no permite usar la cámara en esta página. Ábrela con https://.');
    const video: MediaTrackConstraints = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
    if (this.settings.videoDevice && this.facing === 'user') video.deviceId = { ideal: this.settings.videoDevice };
    else video.facingMode = this.facing;
    return navigator.mediaDevices.getUserMedia({ video, audio: false });
  }

  private get camTrack(): MediaStreamTrack | null {
    return this.camStream?.getVideoTracks()[0] ?? null;
  }

  async setVideo(on: boolean) {
    if (!this.room || this.videoBusy || on === this.videoOn) return;
    this.videoBusy = true;
    try {
      if (on) {
        let stream: MediaStream;
        try {
          stream = await this.getCamera();
        } catch (err) {
          const name = (err as DOMException)?.name;
          if (name === 'NotAllowedError') this.host?.onError('Permiso de cámara denegado. Actívalo en el candado de la barra de direcciones.');
          else if (name === 'NotFoundError' || name === 'OverconstrainedError') this.host?.onError('No se encontró ninguna cámara.');
          else if (name === 'NotReadableError') this.host?.onError('La cámara está en uso por otra aplicación.');
          else this.host?.onError((err as Error).message || 'No se pudo encender la cámara.');
          return;
        }
        if (!this.room) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        this.camStream = stream;
        this.videoOn = true;
        this.camTrack!.onended = () => {
          if (this.camStream === stream) void this.setVideo(false);
        };
        for (const peer of this.peers.values()) this.attachCamera(peer);
        this.startVideoRelay();
      } else {
        this.stopCamera();
        for (const peer of this.peers.values()) peer.videoTx?.sender.replaceTrack(null).catch(() => {});
      }
      this.syncState();
      this.emit();
    } finally {
      this.videoBusy = false;
    }
  }

  async flipCamera() {
    if (!this.videoOn) return;
    this.facing = this.facing === 'user' ? 'environment' : 'user';
    if (!(await this.replaceCamera())) this.facing = this.facing === 'user' ? 'environment' : 'user';
  }

  async switchCamera() {
    if (!this.videoOn) return;
    this.facing = 'user';
    await this.replaceCamera();
  }

  private async replaceCamera(): Promise<boolean> {
    try {
      const stream = await this.getCamera();
      const old = this.camStream;
      this.camStream = stream;
      this.camTrack!.onended = () => {
        if (this.camStream === stream) void this.setVideo(false);
      };
      for (const peer of this.peers.values()) this.attachCamera(peer);
      if (this.videoCapture) this.videoCapture.video.srcObject = stream;
      old?.getTracks().forEach((t) => t.stop());
      this.emit();
      return true;
    } catch {
      this.host?.onError('No se pudo cambiar de cámara.');
      return false;
    }
  }

  private stopCamera() {
    this.stopVideoRelay();
    this.camStream?.getTracks().forEach((t) => t.stop());
    this.camStream = null;
    this.videoOn = false;
  }

  private attachCamera(peer: Peer) {
    if (!peer.videoTx) return;
    const track = this.camTrack;
    if (track && peer.videoTx.direction !== 'sendrecv') peer.videoTx.direction = 'sendrecv';
    peer.videoTx.sender.replaceTrack(track).catch(() => {});
    this.tuneVideoSender(peer.videoTx.sender);
  }

  private tuneVideoSender(sender: RTCRtpSender) {
    try {
      const params = sender.getParameters() as RTCRtpSendParameters & { degradationPreference?: string };
      if (!params.encodings || !params.encodings.length) params.encodings = [{}];
      params.encodings[0].maxBitrate = 2_500_000;
      params.encodings[0].maxFramerate = 30;
      params.degradationPreference = 'maintain-resolution';
      sender.setParameters(params).catch(() => {});
    } catch {
      return;
    }
  }

  private startVideoRelay() {
    this.stopVideoRelay();
    if (!this.camStream) return;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.autoplay = true;
    video.srcObject = this.camStream;
    video.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none;z-index:-1';
    document.body.appendChild(video);
    video.play().catch(() => {});
    const capture: VideoCapture = { video, canvas: document.createElement('canvas'), timer: 0 as never, inFlight: false };
    capture.timer = setInterval(() => this.captureVideoFrame(capture), RELAY_VIDEO_INTERVAL);
    this.videoCapture = capture;
  }

  private stopVideoRelay() {
    if (!this.videoCapture) return;
    clearInterval(this.videoCapture.timer);
    this.videoCapture.video.srcObject = null;
    this.videoCapture.video.remove();
    this.videoCapture = null;
  }

  private captureVideoFrame(capture: VideoCapture) {
    if (capture.inFlight || !this.room || !this.videoOn) return;
    if (!this.members().some((id) => !this.peerHasVideoPath(id))) return;
    if ((this.transport?.bufferedAmount() ?? 0) > 192 * 1024) return;
    const { video, canvas } = capture;
    if (video.readyState < 2 || !video.videoWidth) return;
    const width = Math.min(RELAY_VIDEO_WIDTH, video.videoWidth);
    const height = Math.round((video.videoHeight / video.videoWidth) * width) || 180;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    canvas.getContext('2d')!.drawImage(video, 0, 0, width, height);
    capture.inFlight = true;
    canvas.toBlob(
      async (blob) => {
        try {
          if (!blob || this.videoCapture !== capture) return;
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const frame = new Uint8Array(bytes.length + 1);
          frame[0] = KIND_VIDEO;
          frame.set(bytes, 1);
          this.transport?.sendBinary(frame.buffer);
        } finally {
          capture.inFlight = false;
        }
      },
      'image/jpeg',
      0.72,
    );
  }

  private peerHasVideoPath(userId: number) {
    const peer = this.peers.get(userId);
    return !!peer && peer.state === 'connected' && !!peer.videoTx;
  }

  remoteVideo(userId: number): RemoteVideo {
    const peer = this.peers.get(userId);
    if (peer && peer.state === 'connected' && peer.videoStream) return { kind: 'stream', stream: peer.videoStream };
    const relay = this.relayVideo.get(userId);
    if (relay && Date.now() - relay.last < RELAY_VIDEO_TTL) return { kind: 'img', url: relay.url };
    return null;
  }

  onBinary(buffer: ArrayBuffer) {
    if (buffer.byteLength < 6) return;
    const view = new DataView(buffer);
    const from = view.getUint32(0);
    const kind = view.getUint8(4);
    if (kind === KIND_AUDIO) this.onRelayAudio(from, new Int16Array(buffer.slice(5)));
    else if (kind === KIND_VIDEO) this.onRelayVideo(from, buffer.slice(5));
  }

  private onRelayVideo(from: number, bytes: ArrayBuffer) {
    if (!this.room || !this.members().includes(from)) return;
    const peer = this.peers.get(from);
    if (peer && peer.state === 'connected' && peer.videoStream && peer.videoLive) return;
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    const previous = this.relayVideo.get(from);
    const fresh = !previous || Date.now() - previous.last > RELAY_VIDEO_TTL;
    this.relayVideo.set(from, { url, last: Date.now() });
    for (const listener of this.frameListeners.get(from) ?? []) listener(url);
    if (fresh) this.emit();
    if (previous) setTimeout(() => URL.revokeObjectURL(previous.url), 1000);
  }

  private clearRelayVideo(userId: number) {
    const entry = this.relayVideo.get(userId);
    if (!entry) return;
    URL.revokeObjectURL(entry.url);
    this.relayVideo.delete(userId);
  }

  private loadWorklet(): Promise<void> {
    const ctx = this.ensureCtx();
    if (!this.workletReady) {
      const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'text/javascript' }));
      this.workletReady = ctx.audioWorklet.addModule(url);
    }
    return this.workletReady;
  }

  private async setupCapture() {
    if (!this.localStream) return;
    const ctx = this.ensureCtx();
    await this.loadWorklet();
    if (!this.localStream) return;
    const source = ctx.createMediaStreamSource(this.localStream);
    const node = new AudioWorkletNode(ctx, 'charla-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    const sinkGain = ctx.createGain();
    sinkGain.gain.value = 0;
    source.connect(node);
    node.connect(sinkGain).connect(ctx.destination);
    node.port.onmessage = (e: MessageEvent<Int16Array>) => this.onCaptured(e.data);
    this.capture = { source, node, sinkGain };
  }

  private teardownCapture() {
    if (!this.capture) return;
    this.capture.node.port.onmessage = null;
    try {
      this.capture.source.disconnect();
      this.capture.node.disconnect();
      this.capture.sinkGain.disconnect();
    } catch {
      this.capture = null;
    }
    this.capture = null;
  }

  private peerConnected(userId: number) {
    return this.peers.get(userId)?.state === 'connected';
  }

  private relayNeeded() {
    if (!this.room || this.status !== 'connected') return false;
    const now = Date.now();
    return this.members().some((id) => {
      if (this.peerConnected(id)) return false;
      const peer = this.peers.get(id);
      const since = peer ? peer.createdAt : this.joinedAt;
      return now - since > 2500 || (peer && (peer.state === 'failed' || peer.state === 'disconnected'));
    });
  }

  private onCaptured(samples: Int16Array) {
    if (!this.room || !this.relayNeeded()) return;
    if (this.muted || this.deafened) samples.fill(0);
    if ((this.transport?.bufferedAmount() ?? 0) > 256 * 1024) return;
    const frame = new Uint8Array(samples.byteLength + 1);
    frame[0] = KIND_AUDIO;
    frame.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), 1);
    this.transport?.sendBinary(frame.buffer);
  }

  private onRelayAudio(from: number, samples: Int16Array) {
    if (!this.room || this.peerConnected(from) || !this.members().includes(from)) return;
    let player = this.players.get(from);
    if (!player) {
      if (!this.workletReady) return;
      player = this.createPlayer(from);
    }
    player.last = Date.now();
    if (!player.node) {
      player.pending.push(samples);
      return;
    }
    const floats = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) floats[i] = samples[i] / 32768;
    player.node.port.postMessage(floats, [floats.buffer]);
  }

  private createPlayer(userId: number): RelayPlayer {
    const ctx = this.ensureCtx();
    const player: RelayPlayer = { node: null, gain: null, analyser: null, last: Date.now(), pending: [] };
    this.players.set(userId, player);
    this.workletReady!.then(() => {
      if (this.players.get(userId) !== player) return;
      const node = new AudioWorkletNode(ctx, 'charla-player', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
      const gain = ctx.createGain();
      gain.gain.value = this.deafened ? 0 : this.settings.outputVolume;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      node.connect(gain);
      gain.connect(ctx.destination);
      gain.connect(analyser);
      player.node = node;
      player.gain = gain;
      player.analyser = { analyser, data: new Uint8Array(analyser.fftSize), source: gain };
      const queued = player.pending;
      player.pending = [];
      for (const samples of queued) this.onRelayAudio(userId, samples);
      this.emit();
    }).catch(() => {});
    return player;
  }

  private closePlayer(userId: number) {
    const player = this.players.get(userId);
    if (!player) return;
    try {
      player.node?.disconnect();
      player.gain?.disconnect();
    } catch {
      this.players.delete(userId);
    }
    this.players.delete(userId);
  }

  private makeAnalyser(ctx: AudioContext, stream: MediaStream): Analyser | null {
    try {
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.4;
      source.connect(analyser);
      return { analyser, data: new Uint8Array(analyser.fftSize), source };
    } catch {
      return null;
    }
  }

  private level(entry: Analyser | null) {
    if (!entry) return 0;
    entry.analyser.getByteTimeDomainData(entry.data);
    let sum = 0;
    for (let i = 0; i < entry.data.length; i++) {
      const v = (entry.data[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / entry.data.length);
  }

  private startMeter() {
    if (this.meterTimer) clearInterval(this.meterTimer);
    this.meterTimer = setInterval(() => {
      const next = new Set<number | 'me'>();
      const threshold = this.settings.sensitivity;
      if (!this.muted && !this.deafened && this.level(this.localAnalyser) > threshold) next.add('me');
      for (const [userId, peer] of this.peers) {
        if (!this.deafened && peer.state === 'connected' && this.level(peer.analyser) > threshold) next.add(userId);
      }
      for (const [userId, player] of this.players) {
        if (!this.deafened && !this.peerConnected(userId) && Date.now() - player.last < 600 && this.level(player.analyser) > threshold) next.add(userId);
      }
      for (const [userId, player] of this.players) {
        if (this.peerConnected(userId) || Date.now() - player.last > 5000) this.closePlayer(userId);
      }
      for (const [userId, entry] of this.relayVideo) {
        if (Date.now() - entry.last > RELAY_VIDEO_TTL) {
          this.clearRelayVideo(userId);
          this.emit();
        }
      }
      const quality = this.connectionQuality();
      if (quality !== this.lastQuality) {
        this.lastQuality = quality;
        this.emit();
      }
      const changed = next.size !== this.speaking.size || [...next].some((x) => !this.speaking.has(x));
      if (changed) {
        this.speaking = next;
        this.host?.onSpeaking(next);
      }
    }, 90);
  }

  setIceServers(servers: RTCIceServer[]) {
    this.iceServers = servers;
  }

  onJoined(message: { room: string; peers: number[] }) {
    if (message.room !== this.room) return;
    this.status = 'connected';
    for (const peerId of message.peers) this.createPeer(peerId, true);
    this.emit();
  }

  private createPeer(userId: number, initiator: boolean): Peer {
    this.closePeer(userId);
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const peer: Peer = {
      pc,
      initiator,
      audio: null,
      analyser: null,
      pending: [],
      state: 'connecting',
      createdAt: Date.now(),
      videoTx: null,
      videoStream: null,
      videoLive: false,
    };
    this.peers.set(userId, peer);
    for (const track of this.localStream!.getTracks()) pc.addTrack(track, this.localStream!);
    if (initiator) {
      peer.videoTx = pc.addTransceiver('video', { direction: 'sendrecv' });
      if (this.camTrack) peer.videoTx.sender.replaceTrack(this.camTrack).catch(() => {});
      this.tuneVideoSender(peer.videoTx.sender);
    }
    pc.onicecandidate = (e) => {
      if (e.candidate) this.send({ type: 'rtc', to: userId, data: { candidate: e.candidate.toJSON() } });
    };
    pc.ontrack = (e) => {
      if (e.track.kind === 'video') {
        peer.videoStream = new MediaStream([e.track]);
        peer.videoLive = !e.track.muted;
        e.track.onunmute = () => {
          peer.videoLive = true;
          this.emit();
        };
        e.track.onmute = () => {
          peer.videoLive = false;
          this.emit();
        };
        this.emit();
        return;
      }
      const stream = e.streams[0] || new MediaStream([e.track]);
      if (!peer.audio) {
        peer.audio = document.createElement('audio');
        peer.audio.autoplay = true;
        peer.audio.setAttribute('playsinline', '');
        document.getElementById('audio-sink')?.appendChild(peer.audio);
      }
      peer.audio.srcObject = stream;
      peer.audio.muted = this.deafened;
      peer.audio.volume = this.settings.outputVolume;
      const output = this.settings.outputDevice;
      const audio = peer.audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
      if (output && audio.setSinkId) audio.setSinkId(output).catch(() => {});
      peer.audio.play().catch(() => {});
      peer.analyser = this.makeAnalyser(this.ensureCtx(), stream);
    };
    pc.onconnectionstatechange = () => {
      peer.state = pc.connectionState;
      if (pc.connectionState === 'failed' && initiator) void this.restartPeer(userId);
      this.emit();
    };
    if (initiator) {
      pc.onnegotiationneeded = async () => {
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          this.send({ type: 'rtc', to: userId, data: { sdp: pc.localDescription } });
        } catch (err) {
          console.error(err);
        }
      };
    }
    return peer;
  }

  private async restartPeer(userId: number) {
    const peer = this.peers.get(userId);
    if (!peer) return;
    try {
      const offer = await peer.pc.createOffer({ iceRestart: true });
      await peer.pc.setLocalDescription(offer);
      this.send({ type: 'rtc', to: userId, data: { sdp: peer.pc.localDescription } });
    } catch {
      return;
    }
  }

  onSignal(message: Signal) {
    this.signalChain = this.signalChain.then(() => this.handleSignal(message)).catch((err) => console.warn('signal', err));
    return this.signalChain;
  }

  private async handleSignal(message: Signal) {
    if (message.room !== this.room || !this.localStream) return;
    const { from, data } = message;
    let peer = this.peers.get(from);
    if (data.sdp) {
      if (data.sdp.type === 'offer') {
        if (!peer || peer.initiator) peer = this.createPeer(from, false);
        await peer.pc.setRemoteDescription(data.sdp);
        if (!peer.videoTx) {
          const tx = peer.pc.getTransceivers().find((t) => t.receiver.track && t.receiver.track.kind === 'video');
          if (tx) {
            tx.direction = 'sendrecv';
            peer.videoTx = tx;
            if (this.camTrack) await tx.sender.replaceTrack(this.camTrack).catch(() => {});
            this.tuneVideoSender(tx.sender);
          }
        }
        const answer = await peer.pc.createAnswer();
        await peer.pc.setLocalDescription(answer);
        this.send({ type: 'rtc', to: from, data: { sdp: peer.pc.localDescription } });
      } else if (peer) {
        await peer.pc.setRemoteDescription(data.sdp);
      }
      if (peer) {
        for (const candidate of peer.pending) await peer.pc.addIceCandidate(candidate).catch(() => {});
        peer.pending = [];
      }
    } else if (data.candidate) {
      if (!peer) return;
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
      else peer.pending.push(data.candidate);
    }
  }

  onPeerLeft(message: { room: string; userId: number }) {
    if (message.room !== this.room) return;
    this.closePeer(message.userId);
    this.closePlayer(message.userId);
    this.clearRelayVideo(message.userId);
    this.emit();
  }

  private closePeer(userId: number) {
    const peer = this.peers.get(userId);
    if (!peer) return;
    peer.pc.onnegotiationneeded = null;
    peer.pc.close();
    if (peer.audio) {
      peer.audio.srcObject = null;
      peer.audio.remove();
    }
    peer.analyser?.source.disconnect();
    this.peers.delete(userId);
  }

  leave() {
    if (!this.room) return;
    this.send({ type: 'voice_leave' });
    this.cleanup();
  }

  cleanup() {
    for (const id of [...this.peers.keys()]) this.closePeer(id);
    for (const id of [...this.players.keys()]) this.closePlayer(id);
    for (const id of [...this.relayVideo.keys()]) this.clearRelayVideo(id);
    this.stopCamera();
    this.teardownCapture();
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.localAnalyser?.source.disconnect();
    this.localStream = null;
    this.localAnalyser = null;
    if (this.meterTimer) clearInterval(this.meterTimer);
    this.room = null;
    this.status = 'idle';
    this.speaking = new Set();
    this.host?.onSpeaking(this.speaking);
    this.emit();
  }

  private applyMute() {
    if (this.localStream) for (const track of this.localStream.getAudioTracks()) track.enabled = !this.muted && !this.deafened;
    for (const peer of this.peers.values()) if (peer.audio) peer.audio.muted = this.deafened;
    for (const player of this.players.values()) if (player.gain) player.gain.gain.value = this.deafened ? 0 : this.settings.outputVolume;
  }

  syncState() {
    if (this.room) this.send({ type: 'voice_state', muted: this.muted || this.deafened, deafened: this.deafened, video: this.videoOn });
  }

  toggleMute() {
    if (this.deafened) {
      this.deafened = false;
      this.muted = false;
    } else {
      this.muted = !this.muted;
    }
    this.applyMute();
    this.syncState();
    this.emit();
  }

  toggleDeafen() {
    if (this.deafened) {
      this.deafened = false;
      this.muted = this.mutedBeforeDeafen;
    } else {
      this.mutedBeforeDeafen = this.muted;
      this.deafened = true;
    }
    this.applyMute();
    this.syncState();
    this.emit();
  }

  setOutputVolume(volume: number) {
    for (const peer of this.peers.values()) if (peer.audio) peer.audio.volume = volume;
    for (const player of this.players.values()) if (player.gain && !this.deafened) player.gain.gain.value = volume;
  }

  setOutputDevice(deviceId: string) {
    for (const peer of this.peers.values()) {
      const audio = peer.audio as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
      audio?.setSinkId?.(deviceId || '').catch(() => {});
    }
  }

  async switchInput() {
    if (!this.localStream) return;
    try {
      const stream = await this.getMic();
      const track = stream.getAudioTracks()[0];
      for (const peer of this.peers.values()) {
        const sender = peer.pc.getSenders().find((s) => s.track && s.track.kind === 'audio');
        if (sender) await sender.replaceTrack(track);
      }
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localAnalyser?.source.disconnect();
      this.localStream = stream;
      this.localAnalyser = this.makeAnalyser(this.ensureCtx(), stream);
      this.teardownCapture();
      await this.setupCapture().catch(() => {});
      this.applyMute();
    } catch {
      this.host?.onError('No se pudo cambiar el micrófono.');
    }
  }

  connectionQuality(): 'connecting' | 'good' | 'bad' {
    if (this.status === 'connecting') return 'connecting';
    const now = Date.now();
    let waiting = false;
    for (const id of this.members()) {
      if (this.peerConnected(id)) continue;
      const player = this.players.get(id);
      if (player && now - player.last < 2000) continue;
      waiting = true;
    }
    if (!waiting) return 'good';
    return now - this.joinedAt > 12000 ? 'bad' : 'connecting';
  }
}

export const voice = new VoiceEngine();
