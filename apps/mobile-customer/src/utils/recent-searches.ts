import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

/** Recent searches stay on the phone (contracts → SuggestionsQuery); they hold search words only. */
const KEY = 'sernus.recentSearches';
export const MAX_RECENT_SEARCHES = 5;

const Stored = z.array(z.string());

export async function loadRecentSearches(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return [];
  try {
    return Stored.catch([]).parse(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** Newest first, once each whatever the case, at most MAX_RECENT_SEARCHES. */
export async function rememberSearch(q: string): Promise<string[]> {
  const text = q.trim();
  const current = await loadRecentSearches();
  if (!text) return current;
  const next = [text, ...current.filter((s) => s.toLowerCase() !== text.toLowerCase())].slice(0, MAX_RECENT_SEARCHES);
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export async function clearRecentSearches(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}
