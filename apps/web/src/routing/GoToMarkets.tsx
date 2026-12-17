import { Link } from 'wouter';
import { buttonVariants } from '@/components/ui/button.tsx';
import { cn } from '@/lib/utils.ts';

/** The primary link out of a dead end. */
export function GoToMarkets() {
  return (
    <Link href="/" className={cn(buttonVariants(), 'h-10 px-4 text-sm font-semibold')}>
      Go to Markets
    </Link>
  );
}
