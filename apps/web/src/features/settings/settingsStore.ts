import { save } from '../../lib/storage';
import { sounds } from '../../services/voice/sounds';
import { getState, setState } from '../../store/appStore';
import type { Settings } from '../../types';

export function updateSettings(patch: Partial<Settings>) {
  const settings = { ...getState().settings, ...patch };
  save('settings', settings);
  sounds.enabled = settings.sounds;
  setState({ settings });
  return settings;
}
