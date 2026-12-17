import { usePathname } from 'wouter/use-browser-location';
import { type NavigateOptions, navigateTo } from './entries.ts';

/** The router's location hook: the browser's path, with entry keys on every navigation. */
export function useAppLocation(): [string, (to: string | URL, options?: NavigateOptions) => void] {
  return [usePathname(), navigateTo];
}
