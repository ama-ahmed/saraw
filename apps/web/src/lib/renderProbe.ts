/**
 * Lets a test count renders of named components. In the app no probe is set, so each call is
 * one null check.
 */
type Probe = (component: string, key: string) => void;

let probe: Probe | null = null;

export function setRenderProbe(next: Probe | null): void {
  probe = next;
}

export function probeRender(component: string, key = ''): void {
  probe?.(component, key);
}
