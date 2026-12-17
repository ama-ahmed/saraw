import { type ComponentProps, useEffect, useRef } from 'react';
import { hasNavigatedInApp } from './entries.ts';

/**
 * A screen's main heading. After a navigation inside the app it takes focus once when the
 * screen appears; on the first load the app does not move focus.
 */
export function ScreenHeading(props: ComponentProps<'h1'>) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (hasNavigatedInApp()) ref.current?.focus({ preventScroll: true });
  }, []);
  return <h1 ref={ref} tabIndex={-1} {...props} />;
}
