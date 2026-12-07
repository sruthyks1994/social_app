import { create } from 'zustand';

/** Transient onboarding draft — never persisted. */
type Draft = {
  name: string;
  birthYear: string;
  bio: string;
  set: (p: Partial<Omit<Draft, 'set'>>) => void;
};

export const useOnboarding = create<Draft>((set) => ({
  name: '',
  birthYear: '',
  bio: '',
  set: (p) => set(p),
}));
