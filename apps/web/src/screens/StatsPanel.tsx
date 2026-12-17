import { useEffect, useState } from 'react';
import { formatCount } from '@/lib/format.ts';
import { useActivityCounters } from '@/market/market.tsx';

const SAMPLE_MS = 1000;

interface Stats {
  fps: number;
  messages: number;
  updates: number;
}

/** Frames per second, socket messages per second and rows updated per second, once a second. */
export function StatsPanel() {
  const counters = useActivityCounters();
  const [stats, setStats] = useState<Stats>({ fps: 0, messages: 0, updates: 0 });

  useEffect(() => {
    let frames = 0;
    let lastMessages = counters.messages();
    let lastUpdates = counters.updates();
    let raf = requestAnimationFrame(function loop() {
      frames++;
      raf = requestAnimationFrame(loop);
    });
    const timer = setInterval(() => {
      const messages = counters.messages();
      const updates = counters.updates();
      setStats({ fps: frames, messages: messages - lastMessages, updates: updates - lastUpdates });
      frames = 0;
      lastMessages = messages;
      lastUpdates = updates;
    }, SAMPLE_MS);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
    };
  }, [counters]);

  return (
    <section
      aria-label="Live statistics"
      className="fixed inset-x-0 bottom-0 z-20 bg-foreground px-4 py-3 text-[13px] leading-5 font-semibold text-background sm:inset-x-auto sm:right-4 sm:bottom-4 sm:rounded-xl sm:px-4"
    >
      <dl className="m-0 grid grid-cols-3 gap-x-6 sm:flex">
        <Stat label="frames/s" value={stats.fps} />
        <Stat label="messages/s" value={stats.messages} />
        <Stat label="rows updated/s" value={stats.updates} />
      </dl>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse gap-0.5 sm:min-w-24">
      <dt className="text-xs font-normal opacity-80">{label}</dt>
      <dd className="m-0 text-lg leading-6 font-bold tabular-nums">{formatCount(value)}</dd>
    </div>
  );
}
