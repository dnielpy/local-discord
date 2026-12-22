import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { toast } from '../../controllers/ui';
import { voice } from '../../services/voice/VoiceEngine';
import { useApp } from '../../store/appStore';
import { updateSettings } from './settingsStore';

function DeviceOptions({ devices }: { devices: MediaDeviceInfo[] }) {
  return (
    <>
      <option value="">Predeterminado</option>
      {devices
        .filter((d) => d.deviceId && d.deviceId !== 'default')
        .map((d, i) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label || `Dispositivo ${i + 1}`}
          </option>
        ))}
    </>
  );
}

function useDevices() {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const refresh = useCallback(async () => {
    try {
      setDevices(await navigator.mediaDevices.enumerateDevices());
    } catch {
      setDevices([]);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { devices, refresh };
}

function MicTest({ onStarted }: { onStarted: () => void }) {
  const sensitivity = useApp((s) => s.settings.sensitivity);
  const [running, setRunning] = useState(false);
  const meter = useRef<HTMLElement>(null);
  const session = useRef<{ stream: MediaStream; ctx: AudioContext; raf: number } | null>(null);
  const threshold = useRef(sensitivity);
  threshold.current = sensitivity;
  const stop = useCallback(() => {
    const current = session.current;
    if (!current) return;
    cancelAnimationFrame(current.raf);
    current.stream.getTracks().forEach((t) => t.stop());
    void current.ctx.close();
    session.current = null;
    setRunning(false);
    if (meter.current) meter.current.style.width = '0';
  }, []);
  useEffect(() => stop, [stop]);
  const start = async () => {
    try {
      const stream = await voice.getMic();
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      session.current = { stream, ctx, raf: 0 };
      setRunning(true);
      const loop = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / data.length);
        if (meter.current) {
          meter.current.style.width = `${Math.min(100, rms * 400)}%`;
          meter.current.style.background = rms > threshold.current ? 'var(--green)' : 'var(--yellow)';
        }
        if (session.current) session.current.raf = requestAnimationFrame(loop);
      };
      loop();
      onStarted();
    } catch (err) {
      toast((err as DOMException).name === 'NotAllowedError' ? 'Permiso de micrófono denegado.' : (err as Error).message, 'error');
    }
  };
  return (
    <div className="settings-section" style={{ marginTop: 20, paddingTop: 20 }}>
      <h3>Prueba de micrófono</h3>
      <p>¿Tienes problemas con el micrófono? Empieza una prueba y di algo bobo: verás la barra moverse.</p>
      <button className="btn" id="sv-test" onClick={() => (running ? stop() : start())}>
        {running ? 'Detener prueba' : 'Vamos a comprobarlo'}
      </button>
      <div className="meter">
        <i id="sv-meter" ref={meter} />
      </div>
    </div>
  );
}

function CameraTest({ cameras, deviceId, onStarted }: { cameras: MediaDeviceInfo[]; deviceId: string; onStarted: () => void }) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setStream(null);
  }, []);
  const start = useCallback(
    async (device: string) => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      try {
        const next = await navigator.mediaDevices.getUserMedia({ video: device ? { deviceId: { ideal: device } } : true, audio: false });
        streamRef.current = next;
        setStream(next);
        if (!cameras.some((d) => d.label)) onStarted();
      } catch (err) {
        toast((err as DOMException).name === 'NotAllowedError' ? 'Permiso de cámara denegado.' : 'No se pudo abrir la cámara.', 'error');
      }
    },
    [cameras, onStarted],
  );
  useEffect(() => stop, [stop]);
  useEffect(() => {
    if (video.current && stream) video.current.srcObject = stream;
  }, [stream]);
  const changeCamera = (value: string) => {
    updateSettings({ videoDevice: value });
    void voice.switchCamera();
    if (streamRef.current) void start(value);
  };
  return (
    <div className="settings-section" style={{ marginTop: 20, paddingTop: 20 }}>
      <h3>Ajustes de vídeo</h3>
      <div className="cam-preview" id="sv-cam-preview">
        {stream ? (
          <video ref={video} muted playsInline autoPlay className="mirror" />
        ) : (
          <div className="cam-empty">
            <Icon name="video" size={40} />
            <span>Prueba tu cámara antes de una videollamada.</span>
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 16 }}>
        <div className="field" style={{ flex: 1, minWidth: 220, margin: 0 }}>
          <label>Cámara</label>
          <select className="select" id="sv-cam" value={deviceId} onChange={(e) => changeCamera(e.target.value)}>
            <DeviceOptions devices={cameras} />
          </select>
        </div>
        <button className="btn" id="sv-cam-test" onClick={() => (stream ? stop() : start(deviceId))}>
          {stream ? 'Detener vídeo' : 'Probar vídeo'}
        </button>
      </div>
    </div>
  );
}

export function VoiceTab() {
  const settings = useApp((s) => s.settings);
  const { devices, refresh } = useDevices();
  const inputs = devices.filter((d) => d.kind === 'audioinput');
  const outputs = devices.filter((d) => d.kind === 'audiooutput');
  const cameras = devices.filter((d) => d.kind === 'videoinput');
  const toggle = (key: 'echoCancellation' | 'noiseSuppression') => {
    updateSettings({ [key]: !settings[key] });
    void voice.switchInput();
  };
  const refreshIfUnlabeled = () => {
    if (!inputs.some((d) => d.label)) void refresh();
  };
  return (
    <>
      <h2>Voz y vídeo</h2>
      {!window.isSecureContext && (
        <div className="form-error" style={{ marginBottom: 20 }}>
          Esta página no se abrió con https://, así que el navegador no deja usar el micrófono. Entra con la dirección https:// y acepta el
          certificado.
        </div>
      )}
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <div className="field" style={{ flex: 1, minWidth: 220 }}>
          <label>Dispositivo de entrada</label>
          <select
            className="select"
            id="sv-in"
            value={settings.inputDevice}
            onChange={(e) => {
              updateSettings({ inputDevice: e.target.value });
              void voice.switchInput();
            }}
          >
            <DeviceOptions devices={inputs} />
          </select>
        </div>
        <div className="field" style={{ flex: 1, minWidth: 220 }}>
          <label>Dispositivo de salida</label>
          <select
            className="select"
            id="sv-out"
            value={settings.outputDevice}
            onChange={(e) => {
              updateSettings({ outputDevice: e.target.value });
              voice.setOutputDevice(e.target.value);
            }}
          >
            <DeviceOptions devices={outputs} />
          </select>
        </div>
      </div>
      <div className="field">
        <label>
          Volumen de salida — <span id="sv-vol-label">{Math.round(settings.outputVolume * 100)}%</span>
        </label>
        <input
          type="range"
          id="sv-vol"
          min={0}
          max={1}
          step={0.01}
          value={settings.outputVolume}
          style={{ width: '100%', accentColor: 'var(--brand)' }}
          onChange={(e) => {
            const value = Number(e.target.value);
            updateSettings({ outputVolume: value });
            voice.setOutputVolume(value);
          }}
        />
      </div>
      <MicTest onStarted={refreshIfUnlabeled} />
      <div className="settings-section" style={{ marginTop: 20, paddingTop: 20 }}>
        <h3>Sensibilidad de entrada</h3>
        <p>A partir de este nivel se considera que estás hablando (el anillo verde de tu avatar).</p>
        <input
          type="range"
          id="sv-sens"
          min={0.005}
          max={0.1}
          step={0.001}
          value={settings.sensitivity}
          style={{ width: '100%', accentColor: 'var(--brand)' }}
          onChange={(e) => updateSettings({ sensitivity: Number(e.target.value) })}
        />
      </div>
      <div className="settings-section" style={{ marginTop: 20, paddingTop: 20 }}>
        <h3>Procesamiento de voz</h3>
        <div className="toggle-row">
          <div>
            <div className="t">Cancelación de eco</div>
          </div>
          <button className={`switch ${settings.echoCancellation ? 'on' : ''}`} onClick={() => toggle('echoCancellation')} />
        </div>
        <div className="toggle-row">
          <div>
            <div className="t">Supresión de ruido</div>
            <div className="d">Reduce el ruido de fondo del micrófono.</div>
          </div>
          <button className={`switch ${settings.noiseSuppression ? 'on' : ''}`} onClick={() => toggle('noiseSuppression')} />
        </div>
      </div>
      <CameraTest cameras={cameras} deviceId={settings.videoDevice} onStarted={refresh} />
    </>
  );
}
