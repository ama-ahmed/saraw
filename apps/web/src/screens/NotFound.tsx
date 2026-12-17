import { GoToMarkets } from '@/routing/GoToMarkets.tsx';
import { ScreenHeading } from '@/routing/screen.tsx';
import { pageTitle } from '@/routing/titles.ts';

/** Any address the app does not know. */
export function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[1120px] flex-col items-start gap-3 px-4 py-12 sm:px-8">
      <title>{pageTitle('Page not found')}</title>
      <ScreenHeading className="text-[26px] leading-8 font-bold tracking-[-0.02em] outline-none sm:text-[32px] sm:leading-[38px]">
        Page not found
      </ScreenHeading>
      <p className="text-[15px] leading-[22px] text-muted-foreground">
        There's nothing at this address.
      </p>
      <GoToMarkets />
    </main>
  );
}
