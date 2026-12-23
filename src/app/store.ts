import { create } from 'zustand';
import type { ExplanationLevel, PlayerProfile } from '@/types';
import { db } from '@/services/storage/db';
import { newId } from '@/utils/rng';

export interface Settings {
  theme: 'dark' | 'light' | 'contrast';
  board: 'midnight' | 'walnut' | 'slate' | 'mono';
  pieces: 'cburnett' | 'merida' | 'chessnut';
  coordinates: boolean;
  /** Maximum board width in rem. */
  boardSize: number;
  motion: 'system' | 'off';
  sound: boolean;
  performance: 'saver' | 'balanced' | 'high';
  autoAnalyze: boolean;
  speechRate: number;
  speechVolume: number;
  railCollapsed: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  board: 'midnight',
  pieces: 'cburnett',
  coordinates: true,
  boardSize: 40,
  motion: 'system',
  sound: true,
  performance: 'balanced',
  autoAnalyze: true,
  speechRate: 1,
  speechVolume: 1,
  railCollapsed: false,
};

export const PERFORMANCE = {
  saver: { name: 'Battery saver', scale: 0.5, hash: 16, note: 'Half the search, less memory' },
  balanced: { name: 'Balanced', scale: 1, hash: 32, note: 'Good for most laptops' },
  high: { name: 'High performance', scale: 2.5, hash: 128, note: 'Longer, deeper searches' },
};

interface AppState {
  ready: boolean;
  failed: string | null;
  settings: Settings;
  profileId: string | null;
  toast: { id: number; text: string } | null;
  init(): Promise<void>;
  set(patch: Partial<Settings>): void;
  useProfile(id: string | null): Promise<void>;
  notify(text: string): void;
}

export function apply(s: Settings) {
  const d = document.documentElement;
  d.dataset.theme = s.theme;
  d.dataset.board = s.board;
  d.dataset.motion = s.motion;
  d.style.setProperty('--board-max', `${s.boardSize}rem`);
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  failed: null,
  settings: DEFAULT_SETTINGS,
  profileId: null,
  toast: null,
  async init() {
    try {
      const saved = (await db.kv.get('settings'))?.value as Partial<Settings> | undefined;
      const settings = { ...DEFAULT_SETTINGS, ...saved };
      const wanted = (await db.kv.get('activeProfile'))?.value as string | undefined;
      const profile =
        (wanted && (await db.profiles.get(wanted))) || (await db.profiles.orderBy('createdAt').first());
      apply(settings);
      set({ ready: true, settings, profileId: profile?.id ?? null });
    } catch (e) {
      set({ failed: e instanceof Error ? e.message : 'Storage is unavailable.' });
    }
  },
  set(patch) {
    const settings = { ...get().settings, ...patch };
    apply(settings);
    set({ settings });
    void db.kv.put({ key: 'settings', value: settings });
  },
  async useProfile(id) {
    // Save first: anything after the switch would race with what the user clicks next.
    await db.kv.put({ key: 'activeProfile', value: id });
    set({ profileId: id });
  },
  notify(text) {
    const id = Date.now() + Math.random();
    set({ toast: { id, text } });
    setTimeout(() => get().toast?.id === id && set({ toast: null }), 4200);
  },
}));

const LEVEL: Record<PlayerProfile['experience'], ExplanationLevel> = {
  new: 'beginner',
  casual: 'beginner',
  club: 'intermediate',
  strong: 'advanced',
  expert: 'advanced',
};

export async function createProfile(p: Partial<PlayerProfile> = {}): Promise<PlayerProfile> {
  const experience = p.experience ?? 'casual';
  const profile: PlayerProfile = {
    id: newId(),
    name: 'Guest',
    createdAt: Date.now(),
    aliases: [],
    experience,
    goals: [],
    coachStyle: 'friendly',
    explanation: LEVEL[experience],
    sessionMinutes: 10,
    pace: 'balanced',
    timeControls: [],
    ...p,
  };
  await db.profiles.add(profile);
  await useApp.getState().useProfile(profile.id);
  return profile;
}
