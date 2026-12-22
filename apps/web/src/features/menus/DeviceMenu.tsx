import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { closeLayer, openPopout } from '../../controllers/ui';
import { voice } from '../../services/voice/VoiceEngine';
import { useApp } from '../../store/appStore';
import type { Settings } from '../../types';
import { updateSettings } from '../settings/settingsStore';
import { openSettings } from './menus';

type DeviceSetting = 'inputDevice' | 'outputDevice' | 'videoDevice';

interface Section {
  title: string;
  kind: MediaDeviceKind;
  setting: DeviceSetting;
}

const INPUT_SECTIONS: Section[] = [
  { title: 'Micrófono', kind: 'audioinput', setting: 'inputDevice' },
  { title: 'Cámara', kind: 'videoinput', setting: 'videoDevice' },
];

const OUTPUT_SECTIONS: Section[] = [{ title: 'Salida de audio', kind: 'audiooutput', setting: 'outputDevice' }];

function applyDevice(setting: DeviceSetting, deviceId: string) {
  updateSettings({ [setting]: deviceId } as Partial<Settings>);
  if (setting === 'inputDevice') void voice.switchInput();
  else if (setting === 'outputDevice') voice.setOutputDevice(deviceId);
  else void voice.switchCamera();
}

function DeviceMenu({ sections }: { sections: Section[] }) {
  const settings = useApp((s) => s.settings);
  const [devices, setDevices] = useState<MediaDeviceInfo[] | null>(null);
  useEffect(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then(setDevices)
      .catch(() => setDevices([]));
  }, []);
  const pick = (setting: DeviceSetting, deviceId: string) => {
    closeLayer();
    applyDevice(setting, deviceId);
  };
  return (
    <div className="menu device-menu">
      {sections.map((section, index) => {
        const options = (devices ?? []).filter((d) => d.kind === section.kind && d.deviceId && d.deviceId !== 'default');
        const selected = settings[section.setting];
        const choices = [{ deviceId: '', label: 'Predeterminado' }, ...options.map((d, i) => ({ deviceId: d.deviceId, label: d.label || `${section.title} ${i + 1}` }))];
        return (
          <div key={section.setting}>
            {index > 0 && <div className="sep" />}
            <div className="menu-heading">{section.title}</div>
            {devices === null ? (
              <div className="menu-note">Buscando dispositivos…</div>
            ) : (
              choices.map((choice) => (
                <button key={choice.deviceId || 'default'} className="item" onClick={() => pick(section.setting, choice.deviceId)}>
                  <span className="left">
                    <span className="device-name">{choice.label}</span>
                  </span>
                  {selected === choice.deviceId && <Icon name="check" size={18} />}
                </button>
              ))
            )}
          </div>
        );
      })}
      <div className="sep" />
      <button
        className="item"
        onClick={() => {
          closeLayer();
          openSettings('voice');
        }}
      >
        <span className="left">Ajustes de voz y vídeo</span>
        <Icon name="gear" size={18} />
      </button>
    </div>
  );
}

export const openInputDeviceMenu = (anchor: Element) => openPopout(<DeviceMenu sections={INPUT_SECTIONS} />, anchor, 'top');
export const openOutputDeviceMenu = (anchor: Element) => openPopout(<DeviceMenu sections={OUTPUT_SECTIONS} />, anchor, 'top');
