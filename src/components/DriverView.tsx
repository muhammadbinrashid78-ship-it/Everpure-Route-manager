import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CloudOff,
  ExternalLink,
  MessageCircle,
  Phone,
  RefreshCw,
  RotateCcw,
  UserX,
  XCircle,
} from 'lucide-react';
import type {
  DailyRouteAssignment,
  DailyStopStatus,
  DeliveryStatus,
  EverpureDataset,
  OfflineMutation,
  UserRole,
} from '../types/domain';
import {
  buildGoogleMapsDirectionsUrl,
  buildWhatsAppUrl,
  sanitizePhoneForTel,
} from '../lib/urlSafety';
import { DeliveryStatusText } from './StatusText';

interface DriverViewProps {
  dataset: EverpureDataset;
  role: UserRole;
  activeDriverId: string | null;
  isOnline: boolean;
  pendingMutations: OfflineMutation[];
  onStartRoute: (assignmentId: string) => void;
  onRecordStopOutcome: (params: {
    stop: DailyStopStatus;
    status: DeliveryStatus;
    deliveredBottles: number;
    reason?: string;
    customerName: string;
  }) => Promise<boolean>;
  onUndoStopOutcome: (stop: DailyStopStatus) => Promise<boolean>;
  onSyncNow: () => void;
  onDismissConflict: (mutationId: string) => void;
  onSwitchPreviewDriver?: (driverId: string) => void;
}

type ReasonStatus = 'unavailable' | 'refused' | 'rescheduled';

const QUICK_REASONS: Record<ReasonStatus, string[]> = {
  unavailable: ['Shop / office closed', 'No answer at door', 'Customer not reachable by phone'],
  refused: ['Sufficient bottles in stock', 'Did not place order today', 'Price / billing query'],
  rescheduled: ['Requested tomorrow', 'Requested evening delivery', 'Requested next scheduled day'],
};

export const DriverView: React.FC<DriverViewProps> = ({
  dataset,
  role,
  activeDriverId,
  isOnline,
  pendingMutations,
  onStartRoute,
  onRecordStopOutcome,
  onUndoStopOutcome,
  onSyncNow,
  onDismissConflict,
  onSwitchPreviewDriver,
}) => {
  const drivers = dataset.employees.filter((e) => e.active && e.role === 'driver');
  const assignedRoutes: DailyRouteAssignment[] = useMemo(() => {
    if (activeDriverId) {
      return dataset.dailyAssignments.filter((da) => da.driverId === activeDriverId);
    }
    return dataset.dailyAssignments;
  }, [dataset.dailyAssignments, activeDriverId]);

  const [selectedAssignmentId, setSelectedAssignmentId] = useState<string>(
    assignedRoutes[0]?.id || ''
  );

  useEffect(() => {
    if (assignedRoutes.length > 0 && !assignedRoutes.some((a) => a.id === selectedAssignmentId)) {
      setSelectedAssignmentId(assignedRoutes[0].id);
    }
  }, [assignedRoutes, selectedAssignmentId]);

  const assignment = assignedRoutes.find((a) => a.id === selectedAssignmentId) || assignedRoutes[0];
  const route = assignment ? dataset.routes.find((r) => r.id === assignment.routeId) : undefined;
  const vehicle = assignment?.vehicleId
    ? dataset.vehicles.find((v) => v.id === assignment.vehicleId)
    : undefined;

  const stops = useMemo(() => {
    if (!assignment) return [];
    return dataset.dailyStops
      .filter((s) => s.assignmentId === assignment.id)
      .sort((a, b) => a.stopOrder - b.stopOrder);
  }, [dataset.dailyStops, assignment]);

  const customerMap = useMemo(
    () => new Map(dataset.customers.map((c) => [c.id, c])),
    [dataset.customers]
  );

  // Track the active single-stop index (always defaults to first pending stop on route load)
  const firstPendingIdx = stops.findIndex((s) => s.status === 'pending');
  const [currentIdx, setCurrentIdx] = useState<number>(firstPendingIdx >= 0 ? firstPendingIdx : 0);
  const [outcomeJustSavedStopId, setOutcomeJustSavedStopId] = useState<string | null>(null);
  const [lastRecordedStopId, setLastRecordedStopId] = useState<string | null>(null);

  // Reset pointer when switching assignment
  useEffect(() => {
    const idx = stops.findIndex((s) => s.status === 'pending');
    setCurrentIdx(idx >= 0 ? idx : Math.max(0, stops.length - 1));
    setOutcomeJustSavedStopId(null);
    setLastRecordedStopId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignment?.id]);

  const currentStop = stops[currentIdx];
  const currentCustomer = currentStop ? customerMap.get(currentStop.customerId) : undefined;

  const [reasonModalStatus, setReasonModalStatus] = useState<ReasonStatus | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [savingStop, setSavingStop] = useState(false);

  useEffect(() => {
    setReasonModalStatus(null);
    setReasonText('');
    setReasonError(null);
  }, [currentStop?.id]);

  const totalExpected = stops.reduce((sum, s) => sum + s.expectedBottles, 0);
  const deliveredCount = stops.filter((s) => s.status === 'delivered').length;
  const completedCount = stops.filter((s) => s.status !== 'pending').length;
  const allComplete = stops.length > 0 && completedCount === stops.length;

  const conflictMutations = pendingMutations.filter((m) => m.conflict);
  const routeStarted = assignment?.status === 'in_progress' || completedCount > 0;

  // Next Customer button stays strictly locked until current stop has a valid outcome
  const canProceedNext =
    Boolean(currentStop) &&
    (currentStop.status !== 'pending' || outcomeJustSavedStopId === currentStop.id);

  const handleMarkDelivered = async () => {
    if (!currentStop || !currentCustomer || savingStop) return;
    setSavingStop(true);
    try {
      const ok = await onRecordStopOutcome({
        stop: currentStop,
        status: 'delivered',
        deliveredBottles: 0,
        customerName: currentCustomer.name,
      });
      if (ok) {
        setOutcomeJustSavedStopId(currentStop.id);
        setLastRecordedStopId(currentStop.id);
      }
    } finally {
      setSavingStop(false);
    }
  };

  const handleOpenReasonModal = (status: ReasonStatus) => {
    setReasonModalStatus(status);
    setReasonText('');
    setReasonError(null);
  };

  const handleSubmitUnsuccessful = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reasonModalStatus || !currentStop || !currentCustomer || savingStop) return;
    const trimmed = reasonText.trim();
    if (!trimmed) {
      setReasonError('Please select or enter a reason before saving.');
      return;
    }
    setSavingStop(true);
    try {
      const ok = await onRecordStopOutcome({
        stop: currentStop,
        status: reasonModalStatus,
        deliveredBottles: 0,
        reason: trimmed,
        customerName: currentCustomer.name,
      });
      if (ok) {
        setOutcomeJustSavedStopId(currentStop.id);
        setLastRecordedStopId(currentStop.id);
        setReasonModalStatus(null);
        setReasonText('');
        setReasonError(null);
      }
    } finally {
      setSavingStop(false);
    }
  };

  const handleUndoLast = async () => {
    if (!lastRecordedStopId || savingStop) return;
    const idx = stops.findIndex((s) => s.id === lastRecordedStopId);
    if (idx < 0) return;
    const targetStop = stops[idx];
    if (targetStop.status === 'pending' || targetStop.status === 'skipped_by_admin') return;
    setSavingStop(true);
    try {
      const ok = await onUndoStopOutcome(targetStop);
      if (ok) {
        setCurrentIdx(idx);
        setOutcomeJustSavedStopId(null);
        setLastRecordedStopId(null);
      }
    } finally {
      setSavingStop(false);
    }
  };

  const handleNextCustomer = () => {
    if (!canProceedNext) return;
    const nextPendingAfter = stops.findIndex(
      (s, i) => i > currentIdx && s.status === 'pending'
    );
    if (nextPendingAfter >= 0) {
      setCurrentIdx(nextPendingAfter);
      setOutcomeJustSavedStopId(null);
      return;
    }
    const anyRemaining = stops.findIndex((s) => s.status === 'pending');
    if (anyRemaining >= 0) {
      setCurrentIdx(anyRemaining);
      setOutcomeJustSavedStopId(null);
      return;
    }
    setCurrentIdx(stops.length);
  };

  return (
    <div className="max-w-xl mx-auto space-y-5">
      {/* Admin / Manager preview driver switcher */}
      {role !== 'driver' && onSwitchPreviewDriver && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE4DE] bg-white px-4 py-3 text-xs">
          <span className="font-medium text-[#485B52]">Previewing driver route as:</span>
          <select
            value={activeDriverId || ''}
            disabled={drivers.length === 0}
            onChange={(e) => onSwitchPreviewDriver(e.target.value)}
            className="min-h-[38px] rounded-lg border border-[#DCE4DE] bg-[#F5F8F6] px-2.5 text-xs font-medium text-[#10231C] disabled:text-[#667970]"
          >
            {drivers.length === 0 ? (
              <option value="">All routes (no drivers yet)</option>
            ) : (
              drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName}
                </option>
              ))
            )}
          </select>
        </div>
      )}

      {/* Real Connectivity / Pending Sync Banner (only shown when offline or outbox non-empty) */}
      {(!isOnline || pendingMutations.length > 0) && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 font-medium">
              <CloudOff className="h-4 w-4 shrink-0" />
              <span>
                {!isOnline
                  ? 'Offline — reconnect to save delivery updates in Supabase.'
                  : `${pendingMutations.length} queued update(s) ready to sync`}
              </span>
            </div>
            {isOnline && pendingMutations.length > 0 && (
              <button
                type="button"
                onClick={onSyncNow}
                className="inline-flex items-center gap-1 rounded-md bg-[#92400E] px-2.5 py-1.5 font-medium text-white shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Sync</span>
              </button>
            )}
          </div>
          {conflictMutations.map((m) => (
            <div
              key={m.mutationId}
              className="rounded-lg bg-white/80 p-2.5 text-[#991B1B] border border-[#FECACA]"
            >
              <p className="font-medium">Conflict on {m.customerName}</p>
              <p className="mt-0.5">{m.conflictMessage}</p>
              <button
                type="button"
                onClick={() => onDismissConflict(m.mutationId)}
                className="mt-1.5 font-semibold underline"
              >
                Acknowledge &amp; keep Admin sequence
              </button>
            </div>
          ))}
        </div>
      )}

      {/* No route assigned */}
      {!assignment || !route ? (
        <div className="rounded-2xl border border-[#DCE4DE] bg-white p-8 text-center">
          <h1 className="font-display text-xl font-bold text-[#10231C]">
            No route assigned for today
          </h1>
          <p className="mt-2 text-sm text-[#485B52]">
            Ask your Everpure dispatcher or Admin to assign your route for {dataset.serviceDate}.
          </p>
        </div>
      ) : !routeStarted ? (
        /* Step 1: Driver Route Summary + START ROUTE */
        <div className="rounded-2xl border border-[#DCE4DE] bg-white p-6 sm:p-8 space-y-6">
          <div>
            <p className="text-xs font-medium text-[#115E43] font-mono">
              {route.routeCode} · Trip {assignment.tripNumber}
            </p>
            <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#10231C]">
              {route.name}
            </h1>
            <p className="mt-1 text-sm text-[#485B52]">
              {route.areaSummary || dataset.serviceDate}
            </p>
          </div>

          {assignedRoutes.length > 1 && (
            <div>
              <label className="block text-xs font-medium text-[#485B52]">Assigned trip</label>
              <select
                value={assignment.id}
                onChange={(e) => setSelectedAssignmentId(e.target.value)}
                className="mt-1 w-full min-h-[46px] rounded-lg border border-[#DCE4DE] bg-[#F5F8F6] px-3 text-sm text-[#10231C]"
              >
                {assignedRoutes.map((a) => {
                  const rt = dataset.routes.find((r) => r.id === a.routeId);
                  return (
                    <option key={a.id} value={a.id}>
                      {rt?.routeCode} — {rt?.name} (Trip {a.tripNumber})
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 border-y border-[#E7EDE8] py-5">
            <div>
              <p className="text-xs font-medium text-[#667970]">Assigned customers</p>
              <p className="mt-1 font-display text-3xl font-bold text-[#10231C] tabular-nums">
                {stops.length}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-[#667970]">Expected total bottles</p>
              <p className="mt-1 font-display text-3xl font-bold text-[#0E3B2E] tabular-nums">
                {totalExpected}
              </p>
            </div>
          </div>

          {vehicle && (
            <div className="text-sm text-[#485B52]">
              <p>
                Vehicle: <strong className="text-[#10231C]">{vehicle.name}</strong> ({vehicle.capacityBottles} bottles per trip)
              </p>
              {totalExpected > vehicle.capacityBottles && (
                <p className="mt-2 flex items-start gap-2 text-xs font-medium text-[#B45309]">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Planned load ({totalExpected} bottles) exceeds one trip. Plan a replenishment run after unloading.
                  </span>
                </p>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => onStartRoute(assignment.id)}
            disabled={stops.length === 0}
            className="w-full min-h-[58px] rounded-xl bg-[#115E43] hover:bg-[#0E3B2E] active:scale-[0.99] text-white font-display text-lg font-bold transition-all disabled:opacity-50"
          >
            Start Route
          </button>
        </div>
      ) : allComplete && currentIdx >= stops.length ? (
        /* Completed Summary (Current Day Only) */
        <div className="rounded-2xl border border-[#DCE4DE] bg-white p-8 text-center space-y-5">
          <CheckCircle2 className="mx-auto h-14 w-14 text-[#0D7A53]" />
          <div>
            <h1 className="font-display text-2xl font-bold text-[#10231C]">
              Route Complete
            </h1>
            <p className="mt-1 text-sm text-[#485B52]">
              {route.routeCode} · {route.name}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4 border-y border-[#E7EDE8] py-4 text-center tabular-nums">
            <div>
              <p className="text-xs text-[#667970]">Stops handled</p>
              <p className="font-display text-2xl font-bold text-[#10231C]">
                {completedCount} / {stops.length}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#667970]">Delivered</p>
              <p className="font-display text-2xl font-bold text-[#0D7A53]">
                {deliveredCount}
              </p>
            </div>
          </div>
          <p className="text-xs text-[#667970]">
            Daily delivery statuses will be cleared when the Admin closes today&apos;s route.
          </p>
          {lastRecordedStopId && stops.some((s) => s.id === lastRecordedStopId && s.status !== 'pending' && s.status !== 'skipped_by_admin') && (
            <button
              type="button"
              onClick={handleUndoLast}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-4 text-sm font-medium text-[#10231C]"
            >
              <RotateCcw className="h-4 w-4 text-[#115E43]" />
              <span>Undo last stop status</span>
            </button>
          )}
        </div>
      ) : currentStop && currentCustomer ? (
        /* Step 2: STRICTLY ONE CUSTOMER AT A TIME */
        <div className="rounded-2xl border border-[#DCE4DE] bg-white overflow-hidden">
          {/* Progress Header */}
          <div className="bg-[#0E3B2E] px-5 py-4 text-white">
            <div className="flex items-center justify-between gap-3">
              <p className="font-mono text-xs font-semibold tracking-wide text-white/90 tabular-nums">
                CUSTOMER {currentStop.stopOrder} OF {stops.length}
              </p>
              <p className="text-xs text-white/80 tabular-nums">
                {completedCount} done · {route.routeCode}
              </p>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/20">
              <div
                className="h-full bg-white transition-all duration-300"
                style={{ width: `${Math.round((completedCount / stops.length) * 100)}%` }}
              />
            </div>
          </div>

          <div className="p-5 sm:p-6 space-y-5">
            {/* Customer Details */}
            <div>
              <p className="font-mono text-xs text-[#667970]">
                {currentCustomer.originalCustomerId} · {currentCustomer.area}
              </p>
              <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-[#10231C]">
                {currentCustomer.name}
              </h1>
              <p className="mt-1.5 text-base text-[#485B52]">
                {currentCustomer.address}
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="font-mono font-medium text-[#10231C]">
                  {currentCustomer.phone}
                </span>
                <span className="text-[#B6C4BC]" aria-hidden="true">·</span>
                <span className="text-[#485B52] tabular-nums">
                  Expected: <strong className="text-[#0E3B2E]">{currentStop.expectedBottles} bottles</strong>
                </span>
              </div>
              {currentStop.status !== 'pending' && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E7EDE8]">
                  <div className="flex flex-wrap items-center gap-2">
                    <DeliveryStatusText status={currentStop.status} />
                    {currentStop.reason && (
                      <span className="text-xs text-[#B45309]">· {currentStop.reason}</span>
                    )}
                  </div>
                  {currentStop.id === lastRecordedStopId && currentStop.status !== 'skipped_by_admin' && (
                    <button
                      type="button"
                      onClick={handleUndoLast}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-2.5 py-1.5 text-xs font-medium text-[#10231C]"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#115E43]" />
                      <span>Undo</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* CALL + WHATSAPP + DIRECTIONS */}
            {(() => {
              const waUrl = buildWhatsAppUrl(
                currentCustomer.phone,
                `Assalam-o-Alaikum ${currentCustomer.name}, Everpure Drinking Water delivery is on the way to your address.`
              );
              return (
                <div className="grid grid-cols-3 gap-2.5">
                  <a
                    href={sanitizePhoneForTel(currentCustomer.phone)}
                    className="min-h-[54px] flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-xl border border-[#DCE4DE] bg-[#F5F8F6] hover:bg-[#E5F1EB] px-2 text-xs sm:text-sm font-semibold text-[#10231C]"
                  >
                    <Phone className="h-5 w-5 text-[#115E43] shrink-0" />
                    <span className="whitespace-nowrap">Call</span>
                  </a>
                  {waUrl ? (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[54px] flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-xl border border-[#B7DEC9] bg-[#EEF8F2] hover:bg-[#DCF1E5] px-2 text-xs sm:text-sm font-semibold text-[#0E3B2E]"
                    >
                      <MessageCircle className="h-5 w-5 text-[#15803D] shrink-0" />
                      <span className="whitespace-nowrap">WhatsApp</span>
                    </a>
                  ) : (
                    <span
                      className="min-h-[54px] flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-xl border border-[#DCE4DE] bg-[#F5F8F6] px-2 text-xs sm:text-sm font-semibold text-[#8DA096] cursor-not-allowed"
                      aria-disabled="true"
                    >
                      <MessageCircle className="h-5 w-5 shrink-0" />
                      <span className="whitespace-nowrap">WhatsApp</span>
                    </span>
                  )}
                  <a
                    href={buildGoogleMapsDirectionsUrl({
                      latitude: currentCustomer.latitude,
                      longitude: currentCustomer.longitude,
                      googleMapsUrl: currentCustomer.googleMapsUrl,
                      address: currentCustomer.address,
                      area: currentCustomer.area,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[54px] flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-xl border border-[#DCE4DE] bg-[#F5F8F6] hover:bg-[#E5F1EB] px-2 text-xs sm:text-sm font-semibold text-[#10231C]"
                  >
                    <ExternalLink className="h-5 w-5 text-[#115E43] shrink-0" />
                    <span className="whitespace-nowrap">Directions</span>
                  </a>
                </div>
              );
            })()}

            {/* PRIMARY OUTCOME BUTTON */}
            <button
              type="button"
              disabled={savingStop || !isOnline}
              onClick={() => void handleMarkDelivered()}
              className="w-full min-h-[56px] flex items-center justify-center gap-2 rounded-xl bg-[#115E43] hover:bg-[#0E3B2E] active:scale-[0.99] text-white font-display text-base font-bold transition-all disabled:opacity-50"
            >
              <CheckCircle2 className="h-5 w-5" />
              <span>{savingStop ? 'Saving...' : 'Delivered'}</span>
            </button>

            {/* UNSUCCESSFUL OUTCOME BUTTONS (REQUIRE REASON) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                disabled={savingStop || !isOnline}
                onClick={() => handleOpenReasonModal('unavailable')}
                className="min-h-[48px] flex items-center justify-center gap-1.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] hover:bg-[#FEF3C7] px-3 text-xs font-semibold text-[#92400E] disabled:opacity-50"
              >
                <UserX className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">Unavailable</span>
              </button>
              <button
                type="button"
                disabled={savingStop || !isOnline}
                onClick={() => handleOpenReasonModal('refused')}
                className="min-h-[48px] flex items-center justify-center gap-1.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2] px-3 text-xs font-semibold text-[#991B1B] disabled:opacity-50"
              >
                <XCircle className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">Refused</span>
              </button>
              <button
                type="button"
                disabled={savingStop || !isOnline}
                onClick={() => handleOpenReasonModal('rescheduled')}
                className="min-h-[48px] flex items-center justify-center gap-1.5 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] px-3 text-xs font-semibold text-[#1E40AF] disabled:opacity-50"
              >
                <CalendarClock className="h-4 w-4 shrink-0" />
                <span className="whitespace-nowrap">Rescheduled</span>
              </button>
            </div>

            {/* NEXT CUSTOMER (Strictly locked until valid outcome recorded) */}
            <div className="pt-2 border-t border-[#E7EDE8]">
              <button
                type="button"
                onClick={handleNextCustomer}
                disabled={!canProceedNext}
                className={`w-full min-h-[56px] flex items-center justify-center gap-2 rounded-xl font-display text-base font-bold transition-all ${
                  canProceedNext
                    ? 'bg-[#0E3B2E] text-white hover:bg-[#09261D] ring-2 ring-[#115E43]/30'
                    : 'bg-[#D5DFD9] text-[#667970] cursor-not-allowed'
                }`}
              >
                <span>{canProceedNext ? 'Saved — Next Customer' : 'Next Customer'}</span>
                <ArrowRight className="h-5 w-5" />
              </button>
              {!canProceedNext && (
                <p className="mt-2 text-center text-xs text-[#667970]">
                  Record delivery status to unlock Next Customer. Only CEO / Owner can authorize a skip.
                </p>
              )}
              {lastRecordedStopId &&
                currentStop.id !== lastRecordedStopId &&
                (() => {
                  const prevStop = stops.find((s) => s.id === lastRecordedStopId);
                  if (!prevStop || prevStop.status === 'pending' || prevStop.status === 'skipped_by_admin') {
                    return null;
                  }
                  const prevCust = customerMap.get(prevStop.customerId);
                  return (
                    <button
                      type="button"
                      onClick={handleUndoLast}
                      className="mt-3 w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DCE4DE] bg-[#F5F8F6] hover:bg-[#E5F1EB] px-3 text-xs font-medium text-[#10231C]"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#115E43]" />
                      <span>Undo previous stop ({prevCust?.name || `Stop ${prevStop.stopOrder}`})</span>
                    </button>
                  );
                })()}
            </div>
          </div>
        </div>
      ) : null}

      {/* Mandatory Reason Modal for Unsuccessful Deliveries */}
      {reasonModalStatus && currentCustomer && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleSubmitUnsuccessful}
            className="w-full max-w-md rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl space-y-4"
          >
            <div>
              <h3 className="font-display text-lg font-bold text-[#10231C]">
                {reasonModalStatus === 'unavailable'
                  ? 'Customer Unavailable'
                  : reasonModalStatus === 'refused'
                    ? 'Delivery Refused'
                    : 'Delivery Rescheduled'}
              </h3>
              <p className="mt-1 text-xs text-[#485B52]">
                A reason is required for {currentCustomer.name}.
              </p>
            </div>

            <div className="space-y-2">
              {QUICK_REASONS[reasonModalStatus].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setReasonText(preset);
                    setReasonError(null);
                  }}
                  className={`w-full text-left min-h-[44px] rounded-lg border px-3.5 text-sm transition-colors ${
                    reasonText === preset
                      ? 'border-[#115E43] bg-[#E5F1EB] font-medium text-[#0E3B2E]'
                      : 'border-[#DCE4DE] bg-white text-[#10231C] hover:bg-[#F5F8F6]'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#485B52]">
                Reason / short note
              </label>
              <input
                value={reasonText}
                onChange={(e) => {
                  setReasonText(e.target.value);
                  setReasonError(null);
                }}
                placeholder="Type reason..."
                className="mt-1 w-full min-h-[44px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
              />
              {reasonError && (
                <p className="mt-1 text-xs font-medium text-[#B91C1C]">{reasonError}</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setReasonModalStatus(null)}
                className="min-h-[44px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingStop || !isOnline}
                className="min-h-[44px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-5 text-sm font-semibold text-white disabled:opacity-50"
              >
                {savingStop ? 'Saving...' : 'Save Outcome'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
