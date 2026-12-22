import React from 'react';
import {
  CheckCircle2,
  Clock,
  SkipForward,
  UserX,
  XCircle,
  CalendarClock,
} from 'lucide-react';
import type { DeliveryStatus } from '../types/domain';

const STATUS_META: Record<
  DeliveryStatus,
  { label: string; colorClass: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  pending: {
    label: 'Pending',
    colorClass: 'text-[#485B52]',
    Icon: Clock,
  },
  delivered: {
    label: 'Delivered',
    colorClass: 'text-[#0D7A53]',
    Icon: CheckCircle2,
  },
  unavailable: {
    label: 'Customer Unavailable',
    colorClass: 'text-[#B45309]',
    Icon: UserX,
  },
  refused: {
    label: 'Refused',
    colorClass: 'text-[#B91C1C]',
    Icon: XCircle,
  },
  rescheduled: {
    label: 'Rescheduled',
    colorClass: 'text-[#1D4ED8]',
    Icon: CalendarClock,
  },
  skipped_by_admin: {
    label: 'Skipped by Admin',
    colorClass: 'text-[#6D28D9]',
    Icon: SkipForward,
  },
};

export const DeliveryStatusText: React.FC<{ status: DeliveryStatus; compact?: boolean }> = ({
  status,
  compact = false,
}) => {
  const meta = STATUS_META[status];
  const Icon = meta.Icon;
  return (
    <span className={`inline-flex items-center gap-1.5 font-medium ${meta.colorClass} ${compact ? 'text-xs' : 'text-sm'}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="whitespace-nowrap">{meta.label}</span>
    </span>
  );
};

export function getDeliveryStatusLabel(status: DeliveryStatus): string {
  return STATUS_META[status].label;
}
