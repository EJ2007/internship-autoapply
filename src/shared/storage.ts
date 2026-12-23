import { migrateProfile } from "./languages";
import type { Logic } from "./logic";
import { DEFAULT_SETTINGS, type LearnedAnswer, type Profile, type Settings } from "./types";

// Everything lives in chrome.storage.local: it never leaves this browser.
const KEYS = {
  profile: "profile",
  learned: "learnedAnswers",
  settings: "settings",
} as const;

export async function getProfile(): Promise<Profile | null> {
  const r = await chrome.storage.local.get(KEYS.profile);
  const p = r[KEYS.profile] as Profile | undefined;
  return p ? migrateProfile(p) : null;
}

export async function saveProfile(profile: Profile): Promise<void> {
  await chrome.storage.local.set({ [KEYS.profile]: profile });
}

/** Before 0.3.0 an answer had one list of keywords that all had to appear. */
type StoredAnswer = Omit<LearnedAnswer, keyof Logic> & Partial<Logic> & { keywords?: string[] };

function upgradeAnswer({ keywords, ...a }: StoredAnswer): LearnedAnswer {
  const words = keywords?.length ? keywords : [a.question];
  return { ...a, include: a.include ?? words.map((w) => [w]), exclude: a.exclude ?? [] };
}

export async function getLearnedAnswers(): Promise<LearnedAnswer[]> {
  const r = await chrome.storage.local.get(KEYS.learned);
  return ((r[KEYS.learned] as StoredAnswer[] | undefined) ?? []).map(upgradeAnswer);
}

export async function saveLearnedAnswers(list: LearnedAnswer[]): Promise<void> {
  await chrome.storage.local.set({ [KEYS.learned]: list });
}

export async function getSettings(): Promise<Settings> {
  const r = await chrome.storage.local.get(KEYS.settings);
  return { ...DEFAULT_SETTINGS, ...((r[KEYS.settings] as Partial<Settings> | undefined) ?? {}) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const current = await getSettings();
  await chrome.storage.local.set({ [KEYS.settings]: { ...current, ...patch } });
}
