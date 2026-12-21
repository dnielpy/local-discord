export class Voice {
  constructor({ send, onChange, onSpeaking, onError, getSettings }) {
    this.send = send;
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

  async join(room) {
    if (this.room === room) return true;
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
    this.startMeter();
    this.send({ type: 'voice_join', room });
    return true;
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
        if (!this.deafened && this.level(peer.analyser) > threshold) next.add(userId);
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
    const peer = { pc, initiator, audio: null, analyser: null, pending: [], state: 'connecting' };
    this.peers.set(userId, peer);
    for (const track of this.localStream.getTracks()) pc.addTrack(track, this.localStream);
    pc.onicecandidate = (e) => {
      if (e.candidate) this.send({ type: 'rtc', to: userId, data: { candidate: e.candidate.toJSON() } });
    };
    pc.ontrack = (e) => {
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

  async onSignal(msg) {
    if (msg.room !== this.room || !this.localStream) return;
    const { from, data } = msg;
    let peer = this.peers.get(from);
    if (data.sdp) {
      if (data.sdp.type === 'offer') {
        if (!peer || peer.initiator) peer = this.createPeer(from, false);
        await peer.pc.setRemoteDescription(data.sdp);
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
  }

  syncState() {
    if (this.room) this.send({ type: 'voice_state', muted: this.muted || this.deafened, deafened: this.deafened });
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
      this.applyMute();
    } catch (err) {
      this.onError('No se pudo cambiar el micrófono.');
    }
  }

  connectionQuality() {
    const states = [...this.peers.values()].map((p) => p.state);
    if (this.status === 'connecting') return 'connecting';
    if (states.some((s) => s === 'failed')) return 'bad';
    if (states.some((s) => s === 'connecting' || s === 'new')) return 'connecting';
    return 'good';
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
