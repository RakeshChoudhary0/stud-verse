import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';

/** Counts a number up once using ease-out cubic, respecting reduced motion. */
export function CountUpNumber({
  value,
  suffix = '',
  durationMs = 650,
  className = '',
}: {
  value: number;
  suffix?: string;
  durationMs?: number;
  className?: string;
}) {
  const [display, setDisplay] = useState<number>(value);
  const animatedRef = useRef(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || animatedRef.current) {
      setDisplay(value);
      return;
    }
    animatedRef.current = true;
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(value * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setDisplay(value);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value, durationMs]);

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {display}
      {suffix}
    </span>
  );
}

/** Calm rotating status phrase shown alongside skeleton loaders during AI calls. */
export function RotatingStatusLine({
  messages,
  intervalMs = 1900,
  className = '',
}: {
  messages: string[];
  intervalMs?: number;
  className?: string;
}) {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (messages.length <= 1) return;
    const timer = window.setInterval(() => {
      setIdx((n) => (n + 1) % messages.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [messages.length, intervalMs]);

  return (
    <span className={`inline-flex items-center gap-2 text-[12px] text-slate-600 ${className}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-[#40E0D0] animate-blink" aria-hidden="true" />
      <span>{messages[idx % messages.length]}</span>
    </span>
  );
}

/** rAF-throttled pointer spotlight coordinates for .spotlight-card (fine pointer only). */
export function useSpotlightHandlers() {
  const rafRef = useRef<number | null>(null);

  const onMouseMove = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if (
      typeof window === 'undefined' ||
      !window.matchMedia('(hover: hover) and (pointer: fine)').matches
    ) {
      return;
    }
    const el = e.currentTarget;
    const x = e.clientX;
    const y = e.clientY;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${x - rect.left}px`);
      el.style.setProperty('--my', `${y - rect.top}px`);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return { onMouseMove };
}

/** Gentle magnetic pull (max 4px) and 0.97 press on pointer devices. */
export function MagneticButton({
  children,
  className = '',
  maxPull = 4,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { maxPull?: number }) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const rafRef = useRef<number | null>(null);

  const handleMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (
      props.disabled ||
      typeof window === 'undefined' ||
      !window.matchMedia('(hover: hover) and (pointer: fine)').matches
    ) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = ((e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2)) * maxPull;
    const dy = ((e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2)) * maxPull;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      setOffset({
        x: Math.max(-maxPull, Math.min(maxPull, dx)),
        y: Math.max(-maxPull, Math.min(maxPull, dy)),
      });
    });
    props.onMouseMove?.(e);
  };

  const handleLeave = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    setOffset({ x: 0, y: 0 });
    props.onMouseLeave?.(e);
  };

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <motion.button
      {...(props as Record<string, unknown>)}
      animate={{ x: offset.x, y: offset.y }}
      whileTap={props.disabled ? undefined : { scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 420, damping: 28, mass: 0.5 }}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={className}
    >
      {children}
    </motion.button>
  );
}

/** Simple monochrome line illustration (book, bookmark, pencil) for empty states. */
export function EmptyBookIllustration({ className = 'h-16 w-16' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 80 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M12 16C12 13.8 13.8 12 16 12H36C38.2 12 40 13.8 40 16V52C37.5 49.8 34.4 49 31 49H16C13.8 49 12 47.2 12 45V16Z"
        stroke="#0F172A"
        strokeOpacity="0.65"
        strokeWidth="1.6"
        strokeLinejoin="round"
        fill="#FFFEFB"
      />
      <path
        d="M68 16C68 13.8 66.2 12 64 12H44C41.8 12 40 13.8 40 16V52C42.5 49.8 45.6 49 49 49H64C66.2 49 68 47.2 68 45V16Z"
        stroke="#0F172A"
        strokeOpacity="0.65"
        strokeWidth="1.6"
        strokeLinejoin="round"
        fill="#FFFEFB"
      />
      {/* Bookmark ribbon in #00BFFF */}
      <path
        d="M52 12H58V28L55 25.5L52 28V12Z"
        fill="#00BFFF"
        stroke="#0F172A"
        strokeOpacity="0.3"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      {/* Quiet ruled lines */}
      <path d="M19 23H33M19 30H33M19 37H28" stroke="#94A3B8" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M47 35H61M47 41H57" stroke="#94A3B8" strokeWidth="1.4" strokeLinecap="round" />
      {/* Small pencil resting at corner */}
      <path
        d="M59 53L72 40L75 43L62 56L57.5 57.5L59 53Z"
        stroke="#0F172A"
        strokeOpacity="0.65"
        strokeWidth="1.5"
        strokeLinejoin="round"
        fill="#FFFFFF"
      />
      <path d="M69 43L72 46" stroke="#40E0D0" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** Lazy-loaded 1s brand-toned confetti burst for 80%+ quiz scores. */
export async function fireCelebrationConfetti(): Promise<void> {
  if (
    typeof window === 'undefined' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return;
  }
  try {
    const mod = await import('canvas-confetti');
    const confetti = mod.default;
    const end = Date.now() + 900;
    const colors = ['#00BFFF', '#40E0D0', '#87CEFA', '#0F172A'];
    const frame = () => {
      confetti({
        particleCount: 3,
        angle: 60,
        spread: 52,
        origin: { x: 0.15, y: 0.65 },
        colors,
        ticks: 160,
      });
      confetti({
        particleCount: 3,
        angle: 120,
        spread: 52,
        origin: { x: 0.85, y: 0.65 },
        colors,
        ticks: 160,
      });
      if (Date.now() < end) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  } catch {
    // Graceful no-op if confetti fails to load
  }
}
