import React from 'react';

const STYLE_MAP: Record<string, string> = {
  PASS: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  ALLOW: 'bg-emerald-600 text-white border-emerald-700',
  RELEASED: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  VERIFIED_GOOD: 'bg-teal-100 text-teal-800 border-teal-300',
  GOOD: 'bg-teal-100 text-teal-800 border-teal-300',
  REWORK: 'bg-amber-100 text-amber-900 border-amber-300',
  IN_REWORK: 'bg-amber-100 text-amber-900 border-amber-300',
  SORTING: 'bg-amber-100 text-amber-900 border-amber-300',
  PENDING_APPROVAL: 'bg-blue-100 text-blue-900 border-blue-300',
  PENDING_REVIEW: 'bg-orange-100 text-orange-900 border-orange-300',
  NEEDS_REVIEW: 'bg-orange-100 text-orange-900 border-orange-300',
  SCRAP: 'bg-red-100 text-red-800 border-red-300',
  SCRAPPED: 'bg-red-100 text-red-800 border-red-300',
  DENY: 'bg-red-600 text-white border-red-700',
  QUARANTINED: 'bg-red-100 text-red-900 border-red-400 font-semibold',
  OPEN: 'bg-red-100 text-red-800 border-red-300',
  IN_PRODUCTION: 'bg-slate-200 text-slate-800 border-slate-300',
  IN_PROCESS: 'bg-slate-200 text-slate-800 border-slate-300',
  CLOSED: 'bg-slate-200 text-slate-700 border-slate-300',
  SPLIT_COMPLETE: 'bg-slate-100 text-slate-500 border-slate-300',
  CONTAINMENT_RESOLVED: 'bg-slate-100 text-slate-600 border-slate-300',
  VOIDED: 'bg-slate-200 text-slate-500 border-slate-300 line-through',
  CONFIRMED: 'bg-slate-100 text-slate-700 border-slate-300',
};

export const StatusBadge: React.FC<{ value: string; className?: string }> = ({
  value,
  className = '',
}) => {
  const style = STYLE_MAP[value] ?? 'bg-slate-100 text-slate-700 border-slate-300';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border uppercase tracking-wide ${style} ${className}`}
    >
      {value.replace(/_/g, ' ')}
    </span>
  );
};
