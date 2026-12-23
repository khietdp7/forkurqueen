import { useEffect, useState } from 'react';
import { useApp } from '@/app/store';
import { speakable } from '@/core/coaching/coach';

export function useSpeech() {
  const supported = 'speechSynthesis' in window;
  const { speechRate, speechVolume } = useApp((s) => s.settings);
  const [state, setState] = useState<'idle' | 'speaking' | 'paused'>('idle');
  useEffect(() => () => window.speechSynthesis?.cancel(), []);
  return {
    supported,
    state,
    speak(text: string) {
      const u = new SpeechSynthesisUtterance(speakable(text));
      u.rate = speechRate;
      u.volume = speechVolume;
      u.lang = 'en';
      u.onend = u.onerror = () => setState('idle');
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
      setState('speaking');
    },
    toggle() {
      if (state === 'speaking') {
        window.speechSynthesis.pause();
        setState('paused');
      } else {
        window.speechSynthesis.resume();
        setState('speaking');
      }
    },
    stop() {
      window.speechSynthesis.cancel();
      setState('idle');
    },
  };
}
