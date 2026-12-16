import React from 'react';

const BADGE_CLASS: Record<string, string> = {
  PASS: 'ks-badge--good',
  RELEASED: 'ks-badge--good',
  VERIFIED_GOOD: 'ks-badge--good',
  GOOD: 'ks-badge--good',
  PASSED: 'ks-badge--good',
  ALLOW: 'ks-badge--allow',
  REWORK: 'ks-badge--warn',
  IN_REWORK: 'ks-badge--warn',
  SORTING: 'ks-badge--warn',
  PENDING_REVIEW: 'ks-badge--warn',
  NEEDS_REVIEW: 'ks-badge--warn',
  IN_PROGRESS: 'ks-badge--warn',
  PENDING_APPROVAL: 'ks-badge--info',
  SCRAP: 'ks-badge--bad',
  SCRAPPED: 'ks-badge--bad',
  FORCED_SCRAP: 'ks-badge--bad',
  QUARANTINED: 'ks-badge--bad',
  OPEN: 'ks-badge--bad',
  DENY: 'ks-badge--deny',
  IN_PRODUCTION: 'ks-badge--quiet',
  IN_PROCESS: 'ks-badge--quiet',
  CLOSED: 'ks-badge--quiet',
  SPLIT_COMPLETE: 'ks-badge--quiet',
  CONTAINMENT_RESOLVED: 'ks-badge--quiet',
  VOIDED: 'ks-badge--quiet line-through',
  CONFIRMED: 'ks-badge--quiet',
  RESOLVED: 'ks-badge--good',
};

export const StatusBadge: React.FC<{ value: string; className?: string }> = ({
  value,
  className = '',
}) => {
  const cls = BADGE_CLASS[value] ?? 'ks-badge--quiet';
  return (
    <span className={`ks-badge uppercase ${cls} ${className}`}>
      {value.replace(/_/g, ' ')}
    </span>
  );
};
