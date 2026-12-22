import { useSyncExternalStore } from 'react';
import { voice } from '../services/voice/VoiceEngine';

export function useVoice() {
  useSyncExternalStore(voice.subscribe, voice.getVersion);
  return voice;
}
