import React, { useEffect, useRef } from 'react';
import { animate, motion, useReducedMotion } from 'motion/react';

export const KS_EASE = [0.22, 1, 0.36, 1] as const;
export const KS_SMOOTH = { type: 'spring', bounce: 0, duration: 0.42 } as const;

export const KS_ACCENTS = [
  { key: 'azure', name: 'Azure', hex: '#1d62de' },
  { key: 'violet', name: 'Violet', hex: '#6b3fd6' },
  { key: 'rose', name: 'Rose', hex: '#c8457f' },
  { key: 'teal', name: 'Teal', hex: '#1e9e8a' },
] as const;

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export const Land: React.FC<{
  i?: number;
  className?: string;
  children: React.ReactNode;
}> = ({ i = 0, className = '', children }) => (
  <motion.section
    className={className}
    initial={{ opacity: 0, y: 18, scale: 0.988 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={{ duration: 0.55, delay: i * 0.055, ease: KS_EASE }}
  >
    {children}
  </motion.section>
);

export const CountUp: React.FC<{
  value: number;
  delay?: number;
  duration?: number;
}> = ({ value, delay = 0, duration = 0.75 }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(0);
  const reduce = useReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) {
      shown.current = value;
      el.textContent = Math.round(value).toLocaleString();
      return;
    }
    const c = animate(shown.current, value, {
      duration,
      delay,
      ease: KS_EASE,
      onUpdate: (v) => {
        shown.current = v;
        el.textContent = Math.round(v).toLocaleString();
      },
    });
    return () => c.stop();
  }, [value, delay, duration, reduce]);

  return <span ref={ref}>{Math.round(value).toLocaleString()}</span>;
};

export const PageHead: React.FC<{
  title: string;
  sub: string;
  badge?: React.ReactNode;
  tools?: React.ReactNode;
}> = ({ title, sub, badge, tools }) => (
  <Land i={0} className="flex flex-col gap-3 px-1 pb-5 pt-1 sm:flex-row sm:items-end sm:justify-between">
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[1.6rem] font-semibold leading-tight tracking-[-0.025em] sm:text-[1.85rem] text-[var(--ks-ink)]">
          {title}
        </h1>
        {badge}
      </div>
      <p className="mt-1 max-w-[68ch] text-sm text-[var(--ks-muted)]">{sub}</p>
    </div>
    {tools && <div className="flex flex-none flex-wrap items-center gap-2">{tools}</div>}
  </Land>
);

export const CardHead: React.FC<{
  title: React.ReactNode;
  tools?: React.ReactNode;
}> = ({ title, tools }) => (
  <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
    <h2 className="flex min-w-0 items-center gap-2 text-[1.05rem] font-semibold tracking-[-0.015em] text-[var(--ks-ink)]">
      {title}
    </h2>
    {tools && <div className="flex flex-none items-center gap-1.5">{tools}</div>}
  </div>
);

export const KestrelMark: React.FC<{ size?: number }> = ({ size = 36 }) => (
  <span
    className="grid flex-none place-items-center text-white"
    style={{
      width: size,
      height: size,
      borderRadius: size * 0.3,
      background: 'var(--ks-brand)',
      boxShadow: '0 6px 16px -6px color-mix(in oklab, var(--ks-brand) 70%, transparent)',
    }}
    aria-hidden
  >
    <svg
      viewBox="0 0 32 32"
      width={size * 0.6}
      height={size * 0.6}
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d="M6 24 16 6l10 18-10-5.5L6 24Z" />
      <path d="M16 6v12.5" />
    </svg>
  </span>
);

export const Meter: React.FC<{
  value: number;
  max: number;
  color: string;
  label: string;
}> = ({ value, max, color, label }) => (
  <span
    role="meter"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={Math.max(1, max)}
    aria-valuenow={value}
    className="relative block h-2 overflow-hidden rounded-full"
    style={{ background: `color-mix(in oklab, ${color} 18%, var(--ks-well2))` }}
  >
    <motion.span
      className="absolute inset-0 block origin-left rounded-full"
      style={{ background: color }}
      initial={{ scaleX: 0 }}
      animate={{ scaleX: max > 0 ? Math.min(1, value / max) : 0 }}
      transition={{ duration: 0.8, ease: KS_EASE }}
    />
  </span>
);

export const Ring: React.FC<{
  value: number;
  max: number;
  size?: number;
  thickness?: number;
  color: string;
  label: string;
  sub?: string;
}> = ({ value, max, size = 64, thickness = 6, color, label, sub }) => {
  const r = (size - thickness) / 2;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <span className="relative inline-grid flex-none place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={thickness}
          style={{ stroke: `color-mix(in oklab, ${color} 18%, var(--ks-card))` }}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={thickness}
          strokeLinecap="round"
          style={{ stroke: color }}
          initial={{ pathLength: 0 }}
          animate={{ pathLength: pct }}
          transition={{ duration: 0.9, ease: KS_EASE }}
        />
      </svg>
      <span className="absolute inset-0 grid place-content-center text-center leading-tight">
        <span className="ks-num text-sm font-semibold text-[var(--ks-ink)]">{label}</span>
        {sub && <span className="text-[9px] font-medium text-[var(--ks-muted)]">{sub}</span>}
      </span>
    </span>
  );
};
