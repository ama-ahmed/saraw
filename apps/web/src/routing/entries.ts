import { navigate as browserNavigate } from 'wouter/use-browser-location';

// History entry keys, and what each screen leaves behind when the user goes elsewhere.
// Everything lives in memory: nothing is written to storage.

/** What `history.state` holds for an entry of this app. */
export interface EntryState {
  key: string;
  /** The path the entry was opened from, when it was pushed by a link inside the app. */
  from?: string;
}

export interface SavedEntry {
  /** The page's scroll position, or the table box's on desktop. */
  scrollY: number;
  /** Whatever the screen registered through `setViewProvider` (Markets: search and sort). */
  view: unknown;
}

const saved = new Map<string, SavedEntry>();
let counter = 0;
let currentKey = '';
let viewProvider: (() => unknown) | null = null;
let scrollProvider: (() => number) | null = null;
let navigatedInApp = false;
let started = false;

function newKey(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter}`;
}

function stateOf(value: unknown): Partial<EntryState> {
  return value && typeof value === 'object' ? (value as Partial<EntryState>) : {};
}

/** The key of the entry being shown. */
export function getCurrentKey(): string {
  return currentKey;
}

/** The screen's own view state of an entry, kept while it is left. */
export function savedEntry(key: string): SavedEntry | undefined {
  return saved.get(key);
}

/** Whether the app has moved to another entry since it loaded (so focus should follow). */
export function hasNavigatedInApp(): boolean {
  return navigatedInApp;
}

/** The screen on show tells what to keep when its entry is left. Pass null when it unmounts. */
export function setViewProvider(provider: (() => unknown) | null): void {
  viewProvider = provider;
}

/**
 * Markets on desktop scrolls inside its table box, not the page: it tells where the position
 * is read from. Pass null when it unmounts (the page's own position is used).
 */
export function setScrollProvider(provider: (() => number) | null): void {
  scrollProvider = provider;
}

function saveCurrent(): void {
  if (!currentKey) return;
  const scrollY = scrollProvider ? scrollProvider() : window.scrollY;
  saved.set(currentKey, { scrollY, view: viewProvider?.() });
}

function adoptCurrentEntry(): void {
  const state = stateOf(history.state);
  if (state.key) {
    currentKey = state.key;
    return;
  }
  currentKey = newKey();
  history.replaceState({ ...state, key: currentKey }, '');
}

function onPopState(): void {
  saveCurrent();
  adoptCurrentEntry();
  navigatedInApp = true;
}

/**
 * Call once before the first render: scroll restoration is ours, the entry on show gets a key,
 * and a `popstate` listener (added before the router's) saves the entry being left.
 */
export function initRouting(): void {
  if (started) return;
  started = true;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  adoptCurrentEntry();
  window.addEventListener('popstate', onPopState);
}

/** Forgets everything. For tests. */
export function resetRouting(): void {
  window.removeEventListener('popstate', onPopState);
  started = false;
  saved.clear();
  currentKey = '';
  viewProvider = null;
  scrollProvider = null;
  navigatedInApp = false;
}

export interface NavigateOptions {
  replace?: boolean;
  state?: unknown;
}

/**
 * The router's navigate. A new entry saves the one being left, gets its own key and starts at
 * the top; a replacement keeps the key (and the saved view) of the entry it replaces.
 */
export function navigateTo(to: string | URL, options: NavigateOptions = {}): void {
  initRouting();
  const target = typeof to === 'string' ? to : to.toString();
  if (options.replace) {
    browserNavigate(target, {
      replace: true,
      state: { ...stateOf(history.state), key: currentKey },
    });
    return;
  }
  saveCurrent();
  const key = newKey();
  const state: EntryState = { key, from: window.location.pathname };
  browserNavigate(target, { state });
  currentKey = key;
  navigatedInApp = true;
  if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
}

/** True when the entry before the current one is the list this page was opened from. */
export function openedFromMarkets(): boolean {
  return stateOf(history.state).from === '/';
}
