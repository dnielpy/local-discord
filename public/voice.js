const RELAY_RATE = 16000;
const RELAY_FRAME = 320;
const KIND_AUDIO = 1;
const KIND_VIDEO = 2;
const RELAY_VIDEO_WIDTH = 640;
const RELAY_VIDEO_INTERVAL = 80;

const WORKLET_SOURCE = `
class CharlaCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${RELAY_RATE};
    this.acc = 0;
    this.out = new Int16Array(${RELAY_FRAME});
    this.n = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.acc += 1;
      if (this.acc >= this.ratio) {
        this.acc -= this.ratio;
        const v = Math.max(-1, Math.min(1, ch[i]));
        this.out[this.n++] = v * 32767;
        if (this.n === this.out.length) {
          this.port.postMessage(this.out.slice(0));
          this.n = 0;
        }
      }
    }
    return true;
  }
}
class CharlaPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.chunk = null;
    this.index = 0;
    this.buffered = 0;
    this.playing = false;
    this.step = ${RELAY_RATE} / sampleRate;
    this.t = 0;
    this.a = 0;
    this.b = 0;
    this.port.onmessage = (e) => {
      this.queue.push(e.data);
      this.buffered += e.data.length;
      if (this.buffered > ${RELAY_RATE} * 0.4) {
        while (this.queue.length > 1 && this.buffered > ${RELAY_RATE} * 0.12) this.buffered -= this.queue.shift().length;
      }
    };
  }
  next() {
    if (!this.chunk || this.index >= this.chunk.length) {
      this.chunk = this.queue.shift() || null;
      this.index = 0;
      if (!this.chunk) return null;
    }
    this.buffered--;
    return this.chunk[this.index++];
  }
  process(inputs, outputs) {
    const out = outputs[0][0];
    if (!this.playing) {
      if (this.buffered < ${RELAY_RATE} * 0.06) {
        out.fill(0);
        return true;
      }
      this.playing = true;
    }
    for (let i = 0; i < out.length; i++) {
      this.t += this.step;
      while (this.t >= 1) {
        this.t -= 1;
        this.a = this.b;
        const s = this.next();
        if (s === null) {
          this.playing = false;
          this.b = 0;
          break;
        }
        this.b = s;
      }
      out[i] = this.a + (this.b - this.a) * this.t;
    }
    return true;
  }
}
registerProcessor('charla-capture', CharlaCapture);
registerProcessor('charla-player', CharlaPlayer);
`;

export class Voice {
  constructor({ send, sendBinary, getBuffered, getMembers, onChange, onSpeaking, onError, getSettings, onVideoFrame }) {
    this.send = send;
    this.sendBinary = sendBinary;
    this.getBuffered = getBuffered || (() => 0);
    this.getMembers = getMembers;
    this.onVideoFrame = onVideoFrame || (() => {});
    this.camStream = null;
    this.videoOn = false;
    this.facing = 'user';
    this.videoBusy = false;
    this.relayVideo = new Map();
    this.videoCapture = null;
    this.players = new Map();
    this.capture = null;
    this.workletReady = null;
    this.signalChain = Promise.resolve();
    this.joinedAt = 0;
    this.lastQuality = null;
    this.onChange = onChange;
    this.onSpeaking = onSpeaking;
    this.onError = onError;
    this.getSettings = getSettings;
    this.room = null;
    this.status = 'idle';
    this.localStream = null;
    this.peers = new Map();
    this.muted = false;
    this.deafened = false;
    this.mutedBeforeDeafen = false;
    this.speaking = new Set();
    this.audioCtx = null;
    this.localAnalyser = null;
    this.meterTimer = null;
    this.sink = document.getElementById('audio-sink');
  }

  get active() {
    return !!this.room;
  }

  ensureCtx() {
    if (!this.audioCtx) this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.audioCtx.state === 'suspended') this.audioCtx.resume();
    return this.audioCtx;
  }

  async getMic() {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Tu navegador no permite usar el micrófono en esta página. Ábrela con https:// y acepta el certificado.');
    }
    const settings = this.getSettings();
    const audio = { echoCancellation: settings.echoCancellation, noiseSuppression: settings.noiseSuppression, autoGainControl: true };
    if (settings.inputDevice) audio.deviceId = { ideal: settings.inputDevice };
    return navigator.mediaDevices.getUserMedia({ audio, video: false });
  }

  async join(room, opts = {}) {
    if (this.room === room) {
      if (opts.video && !this.videoOn) this.setVideo(true);
      return true;
    }
    if (this.room) this.leave();
    this.status = 'connecting';
    this.room = room;
    this.onChange();
    try {
      this.localStream = await this.getMic();
    } catch (err) {
      this.room = null;
      this.status = 'idle';
      this.onChange();
      const name = err && err.name;
      if (name === 'NotAllowedError') this.onError('Permiso de micrófono denegado. Actívalo en el candado de la barra de direcciones.');
      else if (name === 'NotFoundError') this.onError('No se encontró ningún micrófono.');
      else this.onError(err.message || 'No se pudo acceder al micrófono.');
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
    if (opts.video) this.setVideo(true);
    return true;
  }

  async getCamera() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Tu navegador no permite usar la cámara en esta página. Ábrela con https://.');
    const settings = this.getSettings();
    const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
    if (settings.videoDevice && this.facing === 'user') video.deviceId = { ideal: settings.videoDevice };
    else video.facingMode = this.facing;
    return navigator.mediaDevices.getUserMedia({ video, audio: false });
  }

  get camTrack() {
    return this.camStream?.getVideoTracks()[0] || null;
  }

  async setVideo(on) {
    if (!this.room || this.videoBusy) return;
    if (on === this.videoOn) return;
    this.videoBusy = true;
    try {
      if (on) {
        let stream;
        try {
          stream = await this.getCamera();
        } catch (err) {
          const name = err && err.name;
          if (name === 'NotAllowedError') this.onError('Permiso de cámara denegado. Actívalo en el candado de la barra de direcciones.');
          else if (name === 'NotFoundError' || name === 'OverconstrainedError') this.onError('No se encontró ninguna cámara.');
          else if (name === 'NotReadableError') this.onError('La cámara está en uso por otra aplicación.');
          else this.onError(err.message || 'No se pudo encender la cámara.');
          return;
        }
        if (!this.room) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        this.camStream = stream;
        this.videoOn = true;
        const track = this.camTrack;
        track.onended = () => {
          if (this.camStream === stream) this.setVideo(false);
        };
        for (const peer of this.peers.values()) this.attachCamera(peer);
        this.startVideoRelay();
      } else {
        this.stopCamera();
        for (const peer of this.peers.values()) peer.videoTx?.sender.replaceTrack(null).catch(() => {});
      }
      this.syncState();
      this.onChange();
    } finally {
      this.videoBusy = false;
    }
  }

  async flipCamera() {
    if (!this.videoOn) return;
    this.facing = this.facing === 'user' ? 'environment' : 'user';
    try {
      const stream = await this.getCamera();
      const old = this.camStream;
      this.camStream = stream;
      this.camTrack.onended = () => {
        if (this.camStream === stream) this.setVideo(false);
      };
      for (const peer of this.peers.values()) this.attachCamera(peer);
      if (this.videoCapture) this.videoCapture.video.srcObject = stream;
      old?.getTracks().forEach((t) => t.stop());
      this.onChange();
    } catch {
      this.facing = this.facing === 'user' ? 'environment' : 'user';
      this.onError('No se pudo cambiar de cámara.');
    }
  }

  stopCamera() {
    this.stopVideoRelay();
    if (this.camStream) this.camStream.getTracks().forEach((t) => t.stop());
    this.camStream = null;
    this.videoOn = false;
  }

  attachCamera(peer) {
    if (!peer.videoTx) return;
    const track = this.camTrack;
    if (track && peer.videoTx.direction !== 'sendrecv') peer.videoTx.direction = 'sendrecv';
    peer.videoTx.sender.replaceTrack(track).catch(() => {});
    this.tuneVideoSender(peer.videoTx.sender);
  }

  tuneVideoSender(sender) {
    try {
      const params = sender.getParameters();
      if (!params.encodings || !params.encodings.length) params.encodings = [{}];
      params.encodings[0].maxBitrate = 2500000;
      params.encodings[0].maxFramerate = 30;
      params.degradationPreference = 'maintain-resolution';
      sender.setParameters(params).catch(() => {});
    } catch {}
  }

  startVideoRelay() {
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
    const canvas = document.createElement('canvas');
    const capture = { video, canvas, timer: 0, inFlight: false };
    capture.timer = setInterval(() => this.captureVideoFrame(capture), RELAY_VIDEO_INTERVAL);
    this.videoCapture = capture;
  }

  stopVideoRelay() {
    if (!this.videoCapture) return;
    clearInterval(this.videoCapture.timer);
    this.videoCapture.video.srcObject = null;
    this.videoCapture.video.remove();
    this.videoCapture = null;
  }

  captureVideoFrame(capture) {
    if (capture.inFlight || !this.room || !this.videoOn) return;
    if (!this.getMembers().some((id) => !this.peerHasVideoPath(id))) return;
    if (this.getBuffered() > 192 * 1024) return;
    const { video, canvas } = capture;
    if (video.readyState < 2 || !video.videoWidth) return;
    const w = Math.min(RELAY_VIDEO_WIDTH, video.videoWidth);
    const h = Math.round((video.videoHeight / video.videoWidth) * w) || 180;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, w, h);
    capture.inFlight = true;
    canvas.toBlob(async (blob) => {
      try {
        if (!blob || this.videoCapture !== capture) return;
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const frame = new Uint8Array(bytes.length + 1);
        frame[0] = KIND_VIDEO;
        frame.set(bytes, 1);
        this.sendBinary(frame.buffer);
      } finally {
        capture.inFlight = false;
      }
    }, 'image/jpeg', 0.72);
  }

  peerHasVideoPath(userId) {
    const peer = this.peers.get(userId);
    return !!peer && peer.state === 'connected' && !!peer.videoTx;
  }

  remoteVideo(userId) {
    const peer = this.peers.get(userId);
    if (peer && peer.state === 'connected' && peer.videoStream) return { kind: 'stream', stream: peer.videoStream };
    const relay = this.relayVideo.get(userId);
    if (relay && Date.now() - relay.last < 4000) return { kind: 'img', url: relay.url };
    return null;
  }

  onBinary(buffer) {
    if (buffer.byteLength < 6) return;
    const view = new DataView(buffer);
    const from = view.getUint32(0);
    const kind = view.getUint8(4);
    if (kind === KIND_AUDIO) this.onRelayFrame(from, new Int16Array(buffer.slice(5)));
    else if (kind === KIND_VIDEO) this.onRelayVideo(from, buffer.slice(5));
  }

  onRelayVideo(from, bytes) {
    if (!this.room || !this.getMembers().includes(from)) return;
    const peer = this.peers.get(from);
    if (peer && peer.state === 'connected' && peer.videoStream && peer.videoLive) return;
    const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
    const prev = this.relayVideo.get(from);
    const fresh = !prev || Date.now() - prev.last > 4000;
    this.relayVideo.set(from, { url, last: Date.now() });
    this.onVideoFrame(from, url, fresh);
    if (prev) setTimeout(() => URL.revokeObjectURL(prev.url), 1000);
  }

  clearRelayVideo(userId) {
    const entry = this.relayVideo.get(userId);
    if (!entry) return;
    URL.revokeObjectURL(entry.url);
    this.relayVideo.delete(userId);
  }

  loadWorklet() {
    const ctx = this.ensureCtx();
    if (!this.workletReady) {
      const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'text/javascript' }));
      this.workletReady = ctx.audioWorklet.addModule(url);
    }
    return this.workletReady;
  }

  async setupCapture() {
    if (!this.localStream) return;
    const ctx = this.ensureCtx();
    await this.loadWorklet();
    if (!this.localStream) return;
    const source = ctx.createMediaStreamSource(this.localStream);
    const node = new AudioWorkletNode(ctx, 'charla-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    const sinkGain = ctx.createGain();
    sinkGain.gain.value = 0;
    source.connect(node);
    node.connect(sinkGain).connect(ctx.destination);
    node.port.onmessage = (e) => this.onCaptured(e.data);
    this.capture = { source, node, sinkGain };
  }

  teardownCapture() {
    if (!this.capture) return;
    this.capture.node.port.onmessage = null;
    try {
      this.capture.source.disconnect();
      this.capture.node.disconnect();
      this.capture.sinkGain.disconnect();
    } catch {}
    this.capture = null;
  }

  peerConnected(userId) {
    const peer = this.peers.get(userId);
    return !!peer && peer.state === 'connected';
  }

  relayNeeded() {
    if (!this.room || this.status !== 'connected') return false;
    const now = Date.now();
    return this.getMembers().some((id) => {
      if (this.peerConnected(id)) return false;
      const peer = this.peers.get(id);
      const since = peer ? peer.createdAt : this.joinedAt;
      return now - since > 2500 || (peer && (peer.state === 'failed' || peer.state === 'disconnected'));
    });
  }

  onCaptured(samples) {
    if (!this.room || !this.relayNeeded()) return;
    if (this.muted || this.deafened) samples.fill(0);
    if (this.getBuffered() > 256 * 1024) return;
    const frame = new Uint8Array(samples.byteLength + 1);
    frame[0] = KIND_AUDIO;
    frame.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), 1);
    this.sendBinary(frame.buffer);
  }

  onRelayFrame(from, samples) {
    if (!this.room || from === undefined || this.peerConnected(from)) return;
    if (!this.getMembers().includes(from)) return;
    let player = this.players.get(from);
    if (!player) {
      if (!this.workletReady) return;
      player = this.createPlayer(from);
      if (!player) return;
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

  createPlayer(userId) {
    const ctx = this.ensureCtx();
    const player = { node: null, gain: null, analyser: null, last: Date.now(), pending: [] };
    this.players.set(userId, player);
    this.workletReady.then(() => {
      if (this.players.get(userId) !== player) return;
      const node = new AudioWorkletNode(ctx, 'charla-player', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
      const gain = ctx.createGain();
      gain.gain.value = this.deafened ? 0 : this.getSettings().outputVolume;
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
      for (const samples of queued) this.onRelayFrame(userId, samples);
      this.onChange();
    }).catch(() => {});
    return player;
  }

  closePlayer(userId) {
    const player = this.players.get(userId);
    if (!player) return;
    try {
      player.node?.disconnect();
      player.gain?.disconnect();
    } catch {}
    this.players.delete(userId);
  }

  makeAnalyser(ctx, stream) {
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

  level(entry) {
    if (!entry) return 0;
    entry.analyser.getByteTimeDomainData(entry.data);
    let sum = 0;
    for (let i = 0; i < entry.data.length; i++) {
      const v = (entry.data[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / entry.data.length);
  }

  startMeter() {
    clearInterval(this.meterTimer);
    this.meterTimer = setInterval(() => {
      const next = new Set();
      const threshold = this.getSettings().sensitivity;
      if (!this.muted && !this.deafened && this.level(this.localAnalyser) > threshold) next.add('me');
      for (const [userId, peer] of this.peers) {
        if (!this.deafened && peer.state === 'connected' && this.level(peer.analyser) > threshold) next.add(userId);
      }
      for (const [userId, player] of this.players) {
        if (!this.deafened && !this.peerConnected(userId) && Date.now() - player.last < 600 && this.level(player.analyser) > threshold) next.add(userId);
      }
      for (const [userId, player] of this.players) if (this.peerConnected(userId) || Date.now() - player.last > 5000) this.closePlayer(userId);
      for (const [userId, entry] of this.relayVideo) {
        if (Date.now() - entry.last > 4000) {
          this.clearRelayVideo(userId);
          this.onChange();
        }
      }
      const quality = this.connectionQuality();
      if (quality !== this.lastQuality) {
        this.lastQuality = quality;
        this.onChange();
      }
      const changed = next.size !== this.speaking.size || [...next].some((x) => !this.speaking.has(x));
      if (changed) {
        this.speaking = next;
        this.onSpeaking(next);
      }
    }, 90);
  }

  onJoined(msg) {
    if (msg.room !== this.room) return;
    this.status = 'connected';
    for (const peerId of msg.peers) this.createPeer(peerId, true);
    this.onChange();
  }

  createPeer(userId, initiator) {
    this.closePeer(userId);
    const pc = new RTCPeerConnection({ iceServers: [] });
    const peer = { pc, initiator, audio: null, analyser: null, pending: [], state: 'connecting', createdAt: Date.now(), videoTx: null, videoStream: null, videoLive: false };
    this.peers.set(userId, peer);
    for (const track of this.localStream.getTracks()) pc.addTrack(track, this.localStream);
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
          this.onChange();
        };
        e.track.onmute = () => {
          peer.videoLive = false;
          this.onChange();
        };
        this.onChange();
        return;
      }
      const stream = e.streams[0] || new MediaStream([e.track]);
      if (!peer.audio) {
        peer.audio = document.createElement('audio');
        peer.audio.autoplay = true;
        peer.audio.playsInline = true;
        this.sink.appendChild(peer.audio);
      }
      peer.audio.srcObject = stream;
      peer.audio.muted = this.deafened;
      peer.audio.volume = this.getSettings().outputVolume;
      const out = this.getSettings().outputDevice;
      if (out && peer.audio.setSinkId) peer.audio.setSinkId(out).catch(() => {});
      peer.audio.play().catch(() => {});
      peer.analyser = this.makeAnalyser(this.ensureCtx(), stream);
    };
    pc.onconnectionstatechange = () => {
      peer.state = pc.connectionState;
      if (pc.connectionState === 'failed' && initiator) this.restartPeer(userId);
      this.onChange();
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

  async restartPeer(userId) {
    const peer = this.peers.get(userId);
    if (!peer) return;
    try {
      const offer = await peer.pc.createOffer({ iceRestart: true });
      await peer.pc.setLocalDescription(offer);
      this.send({ type: 'rtc', to: userId, data: { sdp: peer.pc.localDescription } });
    } catch {}
  }

  onSignal(msg) {
    this.signalChain = this.signalChain.then(() => this.handleSignal(msg)).catch((err) => console.warn('signal', err));
    return this.signalChain;
  }

  async handleSignal(msg) {
    if (msg.room !== this.room || !this.localStream) return;
    const { from, data } = msg;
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
        for (const c of peer.pending) await peer.pc.addIceCandidate(c).catch(() => {});
        peer.pending = [];
      }
    } else if (data.candidate) {
      if (!peer) return;
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
      else peer.pending.push(data.candidate);
    }
  }

  onPeerLeft(msg) {
    if (msg.room !== this.room) return;
    this.closePeer(msg.userId);
    this.closePlayer(msg.userId);
    this.clearRelayVideo(msg.userId);
    this.onChange();
  }

  closePeer(userId) {
    const peer = this.peers.get(userId);
    if (!peer) return;
    peer.pc.onnegotiationneeded = null;
    peer.pc.close();
    if (peer.audio) {
      peer.audio.srcObject = null;
      peer.audio.remove();
    }
    if (peer.analyser) peer.analyser.source.disconnect();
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
    if (this.localStream) this.localStream.getTracks().forEach((t) => t.stop());
    if (this.localAnalyser) this.localAnalyser.source.disconnect();
    this.localStream = null;
    this.localAnalyser = null;
    clearInterval(this.meterTimer);
    this.room = null;
    this.status = 'idle';
    this.speaking = new Set();
    this.onSpeaking(this.speaking);
    this.onChange();
  }

  applyMute() {
    if (this.localStream) for (const t of this.localStream.getAudioTracks()) t.enabled = !this.muted && !this.deafened;
    for (const peer of this.peers.values()) if (peer.audio) peer.audio.muted = this.deafened;
    for (const player of this.players.values()) if (player.gain) player.gain.gain.value = this.deafened ? 0 : this.getSettings().outputVolume;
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
    this.onChange();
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
    this.onChange();
  }

  setOutputVolume(v) {
    for (const peer of this.peers.values()) if (peer.audio) peer.audio.volume = v;
    for (const player of this.players.values()) if (player.gain && !this.deafened) player.gain.gain.value = v;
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
      if (this.localAnalyser) this.localAnalyser.source.disconnect();
      this.localStream = stream;
      this.localAnalyser = this.makeAnalyser(this.ensureCtx(), stream);
      this.teardownCapture();
      await this.setupCapture().catch(() => {});
      this.applyMute();
    } catch (err) {
      this.onError('No se pudo cambiar el micrófono.');
    }
  }

  connectionQuality() {
    if (this.status === 'connecting') return 'connecting';
    const now = Date.now();
    const members = this.getMembers();
    let waiting = false;
    for (const id of members) {
      if (this.peerConnected(id)) continue;
      const player = this.players.get(id);
      if (player && now - player.last < 2000) continue;
      waiting = true;
    }
    if (!waiting) return 'good';
    return now - this.joinedAt > 12000 ? 'bad' : 'connecting';
  }

}

export class Sounds {
  constructor() {
    this.ctx = null;
    this.ringTimer = null;
    this.enabled = true;
  }

  get audio() {
    if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  tone(freq, start, duration, type = 'sine', gain = 0.12) {
    const ctx = this.audio;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0, ctx.currentTime + start);
    g.gain.linearRampToValueAtTime(gain, ctx.currentTime + start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + duration);
    osc.connect(g).connect(ctx.destination);
    osc.start(ctx.currentTime + start);
    osc.stop(ctx.currentTime + start + duration + 0.02);
  }

  play(name) {
    if (!this.enabled) return;
    try {
      switch (name) {
        case 'message':
          this.tone(880, 0, 0.12);
          this.tone(1318, 0.08, 0.18);
          break;
        case 'join':
          this.tone(523, 0, 0.12, 'triangle');
          this.tone(784, 0.09, 0.2, 'triangle');
          break;
        case 'leave':
          this.tone(784, 0, 0.12, 'triangle');
          this.tone(523, 0.09, 0.2, 'triangle');
          break;
        case 'mute':
          this.tone(440, 0, 0.08, 'triangle', 0.08);
          break;
        case 'unmute':
          this.tone(660, 0, 0.08, 'triangle', 0.08);
          break;
        case 'ring':
          this.tone(698, 0, 0.18, 'sine', 0.1);
          this.tone(880, 0.2, 0.18, 'sine', 0.1);
          this.tone(698, 0.4, 0.18, 'sine', 0.1);
          break;
      }
    } catch {}
  }

  startRing() {
    this.stopRing();
    this.play('ring');
    this.ringTimer = setInterval(() => this.play('ring'), 1800);
  }

  stopRing() {
    clearInterval(this.ringTimer);
    this.ringTimer = null;
  }
}
