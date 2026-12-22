import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  MessageCircle,
  Phone,
  Route as RouteIcon,
  SkipForward,
  Trash2,
  Truck,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  AppTab,
  DailyRouteAssignment,
  Employee,
  EverpureDataset,
  UserRole,
} from '../types/domain';
import { buildSalesmanColorMap, getSalesmanColor } from '../lib/salesmanColors';
import { buildWhatsAppUrl, sanitizePhoneForTel } from '../lib/urlSafety';
import { ConfirmDialog } from './ConfirmDialog';
import { DeliveryStatusText } from './StatusText';

interface DashboardViewProps {
  dataset: EverpureDataset;
  role: UserRole;
  canManageAssignments: boolean;
  onNavigate: (tab: AppTab) => void;
  onReassignAssignment: (
    assignmentId: string,
    updates: { driverId: string | null; helperId: string | null; vehicleId: string | null }
  ) => void;
  onCloseRoute: (assignmentId: string) => void;
  onCloseAllRoutesForDay: () => void;
  onAuthorizeStopSkip: (stopId: string) => void;
  onGenerateTodayAssignments: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  dataset,
  role,
  canManageAssignments,
  onNavigate,
  onReassignAssignment,
  onCloseRoute,
  onCloseAllRoutesForDay,
  onAuthorizeStopSkip,
  onGenerateTodayAssignments,
}) => {
  const [reassignTarget, setReassignTarget] = useState<DailyRouteAssignment | null>(null);
  const [draftDriverId, setDraftDriverId] = useState<string>('');
  const [draftHelperId, setDraftHelperId] = useState<string>('');
  const [draftVehicleId, setDraftVehicleId] = useState<string>('');
  const [closeRouteId, setCloseRouteId] = useState<string | null>(null);
  const [confirmCloseDay, setConfirmCloseDay] = useState(false);
  const [expandedAssignmentId, setExpandedAssignmentId] = useState<string | null>(null);

  const activeCustomersCount = dataset.customers.filter((c) => c.active).length;
  const activeEmployeesCount = dataset.employees.filter((e) => e.active).length;
  const activeVehiclesCount = dataset.vehicles.filter((v) => v.status === 'active').length;

  const totalAssigned = dataset.dailyStops.length;
  const deliveredStops = dataset.dailyStops.filter((s) => s.status === 'delivered').length;
  const skippedStops = dataset.dailyStops.filter((s) => s.status === 'skipped_by_admin').length;
  const unsuccessfulStops = dataset.dailyStops.filter((s) =>
    ['unavailable', 'refused', 'rescheduled'].includes(s.status)
  ).length;
  const completedStops = deliveredStops + unsuccessfulStops + skippedStops;
  const pendingStops = totalAssigned - completedStops;

  const expectedBottles = dataset.dailyStops.reduce((sum, s) => sum + s.expectedBottles, 0);
  const completionPct = totalAssigned > 0 ? Math.round((completedStops / totalAssigned) * 100) : 0;

  const routeMap = new Map(dataset.routes.map((r) => [r.id, r]));
  const vehicleMap = new Map(dataset.vehicles.map((v) => [v.id, v]));
  const employeeMap = new Map(dataset.employees.map((e) => [e.id, e]));
  const customerMap = new Map(dataset.customers.map((c) => [c.id, c]));

  const salesmen = useMemo(
    () =>
      dataset.employees
        .filter((e) => e.active && e.role === 'driver')
        .slice()
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [dataset.employees]
  );
  const helpers = dataset.employees.filter(
    (e) => e.active && (e.role === 'helper' || e.role === 'driver')
  );
  const salesmanColorMap = useMemo(
    () => buildSalesmanColorMap(dataset.employees),
    [dataset.employees]
  );

  // Salesman-wise route completion metrics
  const salesmanProgress = useMemo(() => {
    return salesmen.map((s) => {
      const myAssignments = dataset.dailyAssignments.filter((a) => a.driverId === s.id);
      const myAssignmentIds = new Set(myAssignments.map((a) => a.id));
      const myStops = dataset.dailyStops.filter((st) => myAssignmentIds.has(st.assignmentId));
      const myCompleted = myStops.filter((st) => st.status !== 'pending').length;
      const myDelivered = myStops.filter((st) => st.status === 'delivered').length;
      const myPending = myStops.length - myCompleted;
      const pct = myStops.length > 0 ? Math.round((myCompleted / myStops.length) * 100) : 0;
      const routeCodes = Array.from(
        new Set(
          myAssignments
            .map((a) => routeMap.get(a.routeId)?.routeCode)
            .filter(Boolean) as string[]
        )
      );

      // If no daily trip loaded yet, also show permanent assigned routes count
      const assignedPermanentRoutes = dataset.routes.filter(
        (r) => r.defaultDriverId === s.id
      );

      return {
        salesman: s,
        color: getSalesmanColor(salesmanColorMap, s.id),
        totalStops: myStops.length,
        completedStops: myCompleted,
        deliveredStops: myDelivered,
        pendingStops: myPending,
        pct,
        routeCodes:
          routeCodes.length > 0
            ? routeCodes
            : assignedPermanentRoutes.map((r) => r.routeCode),
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salesmen, dataset.dailyAssignments, dataset.dailyStops, dataset.routes, salesmanColorMap]);

  const openReassign = (assignment: DailyRouteAssignment) => {
    setReassignTarget(assignment);
    setDraftDriverId(assignment.driverId || salesmen[0]?.id || '');
    setDraftHelperId(assignment.helperId || '');
    setDraftVehicleId(assignment.vehicleId || '');
  };

  const submitReassign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget) return;
    onReassignAssignment(reassignTarget.id, {
      driverId: draftDriverId || null,
      helperId: draftHelperId || null,
      vehicleId: draftVehicleId || null,
    });
    setReassignTarget(null);
  };

  const getEmployeeName = (id: string | null | undefined) => {
    if (!id) return 'Unassigned';
    const emp: Employee | undefined = employeeMap.get(id);
    return emp ? emp.fullName : 'Unassigned';
  };

  const attentionStops = useMemo(() => {
    const assignmentById = new Map(dataset.dailyAssignments.map((a) => [a.id, a]));
    return dataset.dailyStops
      .filter((s) =>
        ['unavailable', 'refused', 'rescheduled', 'skipped_by_admin'].includes(s.status)
      )
      .map((stop) => {
        const assignment = assignmentById.get(stop.assignmentId);
        const route = routeMap.get(stop.routeId);
        const customer = customerMap.get(stop.customerId);
        const salesmanId = assignment?.driverId ?? route?.defaultDriverId ?? null;
        return {
          stop,
          route,
          customer,
          salesmanName: salesmanId ? employeeMap.get(salesmanId)?.fullName || 'Unknown' : 'Unknown',
          color: getSalesmanColor(salesmanColorMap, salesmanId),
        };
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset.dailyStops, dataset.dailyAssignments, dataset.routes, dataset.customers, dataset.employees, salesmanColorMap]);

  const needsSetup =
    salesmen.length === 0 || dataset.routes.length === 0 || dataset.customers.length === 0;

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#485B52] tabular-nums">
            Today · {dataset.serviceDate}
          </p>
          <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#10231C]">
            Today&apos;s Operations
          </h1>
          <p className="mt-1 text-sm text-[#485B52]">
            Live salesman progress and delivery status. Daily statuses clear when the day closes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canManageAssignments && dataset.routes.length > 0 && dataset.dailyAssignments.length === 0 && (
            <button
              type="button"
              onClick={onGenerateTodayAssignments}
              className="min-h-[42px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-4 py-2 text-sm font-medium text-white whitespace-nowrap shrink-0"
            >
              Load Today&apos;s Routes
            </button>
          )}
          {role === 'admin' && dataset.dailyAssignments.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmCloseDay(true)}
              className="min-h-[42px] flex items-center gap-2 rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] px-4 py-2 text-sm font-medium text-[#B91C1C] whitespace-nowrap shrink-0"
            >
              <Trash2 className="h-4 w-4 shrink-0" />
              <span>Close Delivery Day</span>
            </button>
          )}
        </div>
      </div>

      {/* Friendly Quick Setup Guide when starting from scratch */}
      {needsSetup && role !== 'driver' && (
        <section className="rounded-xl border border-[#B7DEC9] bg-[#F2F7F4] p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="font-display text-base sm:text-lg font-semibold text-[#0E3B2E]">
              Quick setup — 4 simple steps
            </h2>
            <p className="mt-0.5 text-sm text-[#485B52]">
              Follow these steps in order so every customer is always linked to a route and salesman.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE4DE] bg-white p-4 text-left hover:border-[#115E43] transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium text-[#115E43]">
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  <span>Step 1</span>
                </div>
                <p className="mt-1 font-display text-sm font-semibold text-[#10231C]">
                  Add Salesmen
                </p>
                <p className="mt-0.5 text-xs text-[#667970] tabular-nums">
                  {salesmen.length > 0 ? `${salesmen.length} added` : 'Start here'}
                </p>
              </div>
              <ArrowRight className="h-4 w-4 text-[#667970] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('vehicles')}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE4DE] bg-white p-4 text-left hover:border-[#115E43] transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium text-[#115E43]">
                  <Truck className="h-3.5 w-3.5 shrink-0" />
                  <span>Step 2</span>
                </div>
                <p className="mt-1 font-display text-sm font-semibold text-[#10231C]">
                  Add Vehicles
                </p>
                <p className="mt-0.5 text-xs text-[#667970] tabular-nums">
                  {dataset.vehicles.length > 0 ? `${dataset.vehicles.length} added` : 'Optional capacity'}
                </p>
              </div>
              <ArrowRight className="h-4 w-4 text-[#667970] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('routes')}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE4DE] bg-white p-4 text-left hover:border-[#115E43] transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium text-[#115E43]">
                  <RouteIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>Step 3</span>
                </div>
                <p className="mt-1 font-display text-sm font-semibold text-[#10231C]">
                  Create Routes
                </p>
                <p className="mt-0.5 text-xs text-[#667970] tabular-nums">
                  {dataset.routes.length > 0 ? `${dataset.routes.length} created` : 'Link to salesman'}
                </p>
              </div>
              <ArrowRight className="h-4 w-4 text-[#667970] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('customers')}
              className="flex items-center justify-between gap-3 rounded-xl border border-[#DCE4DE] bg-white p-4 text-left hover:border-[#115E43] transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs font-medium text-[#115E43]">
                  <UserCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>Step 4</span>
                </div>
                <p className="mt-1 font-display text-sm font-semibold text-[#10231C]">
                  Add Customers
                </p>
                <p className="mt-0.5 text-xs text-[#667970] tabular-nums">
                  {dataset.customers.length > 0 ? `${dataset.customers.length} added` : 'Assign to route'}
                </p>
              </div>
              <ArrowRight className="h-4 w-4 text-[#667970] shrink-0" />
            </button>
          </div>
        </section>
      )}

      {/* Primary KPI Grid */}
      <section aria-label="Today's summary metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#DCE4DE] bg-white p-5">
          <p className="text-xs font-medium text-[#485B52]">Overall completion</p>
          <p className="mt-2 font-display text-3xl font-bold text-[#0E3B2E] tabular-nums">
            {completionPct}%
          </p>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#E5F1EB]">
            <div
              className="h-full bg-[#115E43] transition-all duration-300"
              style={{ width: `${completionPct}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-[#667970] tabular-nums">
            {completedStops} of {totalAssigned} stops handled
          </p>
        </div>

        <div className="rounded-xl border border-[#DCE4DE] bg-white p-5">
          <p className="text-xs font-medium text-[#485B52]">Delivered today</p>
          <p className="mt-2 font-display text-3xl font-bold text-[#10231C] tabular-nums">
            {deliveredStops}
          </p>
          <p className="mt-3 text-xs text-[#485B52] tabular-nums">
            Expected load: <span className="font-semibold text-[#10231C]">{expectedBottles} bottles</span>
          </p>
          <p className="mt-1 text-xs text-[#667970] tabular-nums">
            Skipped by Admin: {skippedStops}
          </p>
        </div>

        <div className="rounded-xl border border-[#DCE4DE] bg-white p-5">
          <p className="text-xs font-medium text-[#485B52]">Pending stops</p>
          <p className="mt-2 font-display text-3xl font-bold text-[#10231C] tabular-nums">
            {pendingStops}
          </p>
          <p className="mt-3 text-xs text-[#485B52] tabular-nums">
            Remaining today
          </p>
          <p className="mt-1 text-xs text-[#667970] tabular-nums">
            {deliveredStops} delivered · {unsuccessfulStops} unsuccessful
          </p>
        </div>

        <div className="rounded-xl border border-[#DCE4DE] bg-white p-5">
          <p className="text-xs font-medium text-[#485B52]">Company assets</p>
          <p className="mt-2 font-display text-3xl font-bold text-[#10231C] tabular-nums">
            {activeCustomersCount}
          </p>
          <p className="mt-3 text-xs text-[#485B52] tabular-nums">
            Active customers
          </p>
          <p className="mt-1 text-xs text-[#667970] tabular-nums">
            {activeEmployeesCount} staff · {activeVehiclesCount} vehicles
          </p>
        </div>
      </section>

      {/* Salesman-wise Route Completion Bars */}
      <section className="rounded-xl border border-[#DCE4DE] bg-white overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-4 border-b border-[#DCE4DE]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#10231C]">
              Salesman Route Completion
            </h2>
            <p className="text-xs text-[#667970]">
              Each salesman matches their color on the Customer Map.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('map')}
            className="text-xs font-medium text-[#115E43] hover:underline whitespace-nowrap text-left sm:text-right"
          >
            Open Customer Map
          </button>
        </div>

        {salesmanProgress.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#667970]">
            No salesmen added yet. Add salesmen under Team to see route completion bars here.
          </div>
        ) : (
          <div className="p-5 space-y-5">
            {salesmanProgress.map((item) => (
              <div key={item.salesman.id} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="h-3 w-3 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <span className="font-display text-sm font-semibold text-[#10231C] truncate">
                      {item.salesman.fullName}
                    </span>
                    {item.routeCodes.length > 0 && (
                      <span className="text-xs font-mono text-[#667970] truncate">
                        · {item.routeCodes.join(', ')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 text-xs tabular-nums">
                    <span className="text-[#485B52]">
                      {item.totalStops > 0
                        ? `${item.completedStops} / ${item.totalStops} stops (${item.pendingStops} left)`
                        : 'No trip loaded today'}
                    </span>
                    <span
                      className="font-mono font-semibold text-sm min-w-[40px] text-right"
                      style={{ color: item.totalStops > 0 ? item.color : '#667970' }}
                    >
                      {item.pct}%
                    </span>
                  </div>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-[#EDF2EE]">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${item.pct}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Needs Attention Today: all failed & skipped stops in one list */}
      {attentionStops.length > 0 && (
        <section className="rounded-xl border border-[#FDE68A] bg-white overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-4 border-b border-[#FDE68A] bg-[#FFFBEB]">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#92400E]">
                Failed &amp; Skipped Stops Today
              </h2>
              <p className="text-xs text-[#92400E]/80">
                Follow up directly with customers who were unavailable, refused, rescheduled, or skipped.
              </p>
            </div>
            <span className="text-xs font-semibold text-[#92400E] tabular-nums">
              {attentionStops.length} stop{attentionStops.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="divide-y divide-[#F0F4F1]">
            {attentionStops.map(({ stop, route, customer, salesmanName, color }) => {
              const waUrl = customer
                ? buildWhatsAppUrl(
                    customer.phone,
                    `Assalam-o-Alaikum ${customer.name}, following up on today's Everpure Drinking Water delivery.`
                  )
                : null;
              return (
                <div
                  key={stop.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      <span className="font-mono text-xs font-semibold text-[#115E43]">
                        {route?.routeCode || 'ROUTE'}
                      </span>
                      <span className="text-[#B6C4BC]" aria-hidden="true">·</span>
                      <span className="text-xs text-[#485B52]">{salesmanName}</span>
                      <span className="text-[#B6C4BC]" aria-hidden="true">·</span>
                      <DeliveryStatusText status={stop.status} compact />
                    </div>
                    <p className="font-medium text-sm text-[#10231C]">
                      {customer?.name || 'Customer'}{' '}
                      <span className="font-mono text-xs font-normal text-[#667970]">
                        ({customer?.originalCustomerId || stop.customerId})
                      </span>
                    </p>
                    <p className="text-xs text-[#667970]">
                      {customer?.area || ''}{stop.reason ? ` · Reason: ${stop.reason}` : ''}
                    </p>
                  </div>

                  {customer && (
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={sanitizePhoneForTel(customer.phone)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#10231C]"
                      >
                        <Phone className="h-3.5 w-3.5 text-[#115E43]" />
                        <span>Call</span>
                      </a>
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[#B7DEC9] bg-[#EEF8F2] hover:bg-[#DCF1E5] px-3 text-xs font-medium text-[#0E3B2E]"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-[#15803D]" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Active Daily Route Assignments */}
      <section className="rounded-xl border border-[#DCE4DE] bg-white overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-5 py-4 border-b border-[#DCE4DE]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#10231C]">
              Active Daily Routes
            </h2>
            <p className="text-xs text-[#667970]">
              Capacity warnings alert when planned bottles exceed a single trip load.
            </p>
          </div>
          <span className="text-xs font-medium text-[#485B52] tabular-nums">
            {dataset.dailyAssignments.length} active trip{dataset.dailyAssignments.length === 1 ? '' : 's'}
          </span>
        </div>

        {dataset.dailyAssignments.length === 0 ? (
          <div className="p-10 text-center">
            <CheckCircle2 className="mx-auto h-9 w-9 text-[#0D7A53]" />
            <h3 className="mt-3 font-display text-base font-semibold text-[#10231C]">
              No active daily routes
            </h3>
            <p className="mt-1 text-sm text-[#485B52] max-w-md mx-auto">
              {dataset.routes.length > 0
                ? 'Load today’s routes to begin salesman tracking, or close day after deliveries finish.'
                : 'Create your routes and add customers to start running daily deliveries.'}
            </p>
            {canManageAssignments && dataset.routes.length > 0 && (
              <button
                type="button"
                onClick={onGenerateTodayAssignments}
                className="mt-5 min-h-[44px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-5 py-2.5 text-sm font-medium text-white"
              >
                Create Today&apos;s Route Assignments
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#E7EDE8]">
            {dataset.dailyAssignments.map((assignment) => {
              const route = routeMap.get(assignment.routeId);
              const vehicle = assignment.vehicleId ? vehicleMap.get(assignment.vehicleId) : undefined;
              const stops = dataset.dailyStops
                .filter((s) => s.assignmentId === assignment.id)
                .sort((a, b) => a.stopOrder - b.stopOrder);

              const aExpected = stops.reduce((sum, s) => sum + s.expectedBottles, 0);
              const aCompleted = stops.filter((s) => s.status !== 'pending').length;
              const aPct = stops.length > 0 ? Math.round((aCompleted / stops.length) * 100) : 0;
              const exceedsCapacity = vehicle ? aExpected > vehicle.capacityBottles : false;
              const recommendedTrips = vehicle ? Math.ceil(aExpected / vehicle.capacityBottles) : 1;
              const isExpanded = expandedAssignmentId === assignment.id;
              const barColor = getSalesmanColor(salesmanColorMap, assignment.driverId);

              return (
                <div key={assignment.id} className="p-5">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: barColor }}
                          aria-hidden="true"
                        />
                        <span className="font-mono text-xs font-medium text-[#115E43]">
                          {route?.routeCode || 'ROUTE'}
                        </span>
                        <span className="text-[#B6C4BC]" aria-hidden="true">·</span>
                        <h3 className="font-display text-base font-semibold text-[#10231C]">
                          {route?.name || 'Unnamed route'}
                        </h3>
                        <span className="text-[#B6C4BC]" aria-hidden="true">·</span>
                        <span className="text-xs text-[#485B52] tabular-nums">
                          Trip {assignment.tripNumber}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#485B52]">
                        <span>Salesman: <strong className="font-medium text-[#10231C]">{getEmployeeName(assignment.driverId)}</strong></span>
                        <span aria-hidden="true">·</span>
                        <span>Helper: <strong className="font-medium text-[#10231C]">{getEmployeeName(assignment.helperId)}</strong></span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Vehicle: <strong className="font-medium text-[#10231C]">{vehicle?.name || 'None'}</strong>
                          {vehicle ? ` (${vehicle.capacityBottles} bottles/trip)` : ''}
                        </span>
                      </div>

                      {exceedsCapacity && (
                        <div className="mt-2.5 flex items-center gap-2 text-xs font-medium text-[#B45309]">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span className="tabular-nums">
                            Planned load ({aExpected} bottles) exceeds {vehicle?.name} capacity ({vehicle?.capacityBottles}). Plan {recommendedTrips} trips or assign a replenishment run.
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center gap-4 lg:shrink-0">
                      <div className="sm:text-right min-w-[140px]">
                        <p className="text-sm font-semibold text-[#10231C] tabular-nums">
                          {aCompleted} / {stops.length} stops ({aPct}%)
                        </p>
                        <p className="text-xs text-[#667970] tabular-nums">
                          {aExpected} expected bottles
                        </p>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EDF2EE]">
                          <div
                            className="h-full transition-all"
                            style={{ width: `${aPct}%`, backgroundColor: barColor }}
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setExpandedAssignmentId(isExpanded ? null : assignment.id)}
                          className="min-h-[40px] rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#10231C] whitespace-nowrap"
                        >
                          {isExpanded ? 'Hide Stops' : 'View Stops'}
                        </button>
                        {canManageAssignments && (
                          <button
                            type="button"
                            onClick={() => openReassign(assignment)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#10231C] whitespace-nowrap"
                          >
                            <ArrowRightLeft className="h-3.5 w-3.5" />
                            <span>Reassign</span>
                          </button>
                        )}
                        {canManageAssignments && (
                          <button
                            type="button"
                            onClick={() => setCloseRouteId(assignment.id)}
                            className="min-h-[40px] rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] px-3 text-xs font-medium text-[#B91C1C] whitespace-nowrap"
                          >
                            Close Route
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-4 pt-4 border-t border-[#E7EDE8] overflow-x-auto">
                      <table className="w-full text-left text-sm min-w-[540px]">
                        <thead>
                          <tr className="text-xs font-medium text-[#667970] border-b border-[#E7EDE8]">
                            <th className="py-2 pr-3 w-14">Stop</th>
                            <th className="py-2 pr-3">Customer</th>
                            <th className="py-2 pr-3 text-right">Expected</th>
                            <th className="py-2 pr-3">Status</th>
                            {role === 'admin' && <th className="py-2 text-right">Admin action</th>}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F0F4F1]">
                          {stops.map((stop) => {
                            const cust = customerMap.get(stop.customerId);
                            return (
                              <tr key={stop.id} className="hover:bg-[#F9FBFA]">
                                <td className="py-2.5 pr-3 font-mono text-xs text-[#485B52] tabular-nums">
                                  {stop.stopOrder}
                                </td>
                                <td className="py-2.5 pr-3">
                                  <p className="font-medium text-[#10231C]">
                                    {cust?.name || 'Customer'}
                                  </p>
                                  <p className="text-xs text-[#667970]">
                                    {cust?.originalCustomerId} · {cust?.area}
                                  </p>
                                  {stop.reason && (
                                    <p className="mt-0.5 text-xs text-[#B45309]">
                                      Reason: {stop.reason}
                                    </p>
                                  )}
                                </td>
                                <td className="py-2.5 pr-3 text-right tabular-nums text-[#10231C]">
                                  {stop.expectedBottles}
                                </td>
                                <td className="py-2.5 pr-3">
                                  <DeliveryStatusText status={stop.status} compact />
                                </td>
                                {role === 'admin' && (
                                  <td className="py-2.5 text-right">
                                    {stop.status === 'pending' && (
                                      <button
                                        type="button"
                                        onClick={() => onAuthorizeStopSkip(stop.id)}
                                        className="inline-flex items-center gap-1 rounded-md border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-2.5 py-1.5 text-xs font-medium text-[#10231C] whitespace-nowrap"
                                      >
                                        <SkipForward className="h-3.5 w-3.5" />
                                        <span>Skip Stop</span>
                                      </button>
                                    )}
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Reassign Modal (Salesman is required so no route is unassigned) */}
      {reassignTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={submitReassign}
            className="w-full max-w-md rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl space-y-4"
          >
            <div>
              <h3 className="font-display text-lg font-semibold text-[#10231C]">
                Reassign Daily Route
              </h3>
              <p className="mt-1 text-xs text-[#485B52]">
                {routeMap.get(reassignTarget.routeId)?.name} · Trip {reassignTarget.tripNumber}
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#10231C]">Salesman / Driver</label>
              <select
                required
                value={draftDriverId}
                onChange={(e) => setDraftDriverId(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
              >
                {salesmen.length === 0 ? (
                  <option value="">Add a salesman first</option>
                ) : (
                  salesmen.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#10231C]">Helper (optional)</label>
              <select
                value={draftHelperId}
                onChange={(e) => setDraftHelperId(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
              >
                <option value="">None</option>
                {helpers.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.fullName} ({h.role})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-[#10231C]">Vehicle (optional)</label>
              <select
                value={draftVehicleId}
                onChange={(e) => setDraftVehicleId(e.target.value)}
                className="mt-1 w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
              >
                <option value="">None</option>
                {dataset.vehicles
                  .filter((v) => v.status !== 'inactive')
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.capacityBottles} bottles/trip)
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setReassignTarget(null)}
                className="min-h-[42px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C] hover:bg-[#F2F7F4]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!draftDriverId}
                className="min-h-[42px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-4 text-sm font-medium text-white disabled:opacity-50"
              >
                Save Assignment
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Close Single Route */}
      <ConfirmDialog
        open={Boolean(closeRouteId)}
        title="Close this daily route?"
        description="This permanently removes today's individual delivery statuses and assignment for this route. No delivery history is kept. Permanent customer profiles and weekly route templates stay safe."
        confirmLabel="Close & Clear Statuses"
        destructive
        onCancel={() => setCloseRouteId(null)}
        onConfirm={() => {
          if (closeRouteId) onCloseRoute(closeRouteId);
          setCloseRouteId(null);
        }}
      />

      {/* Confirm Close Entire Delivery Day */}
      <ConfirmDialog
        open={confirmCloseDay}
        title="Close entire delivery day?"
        description="All current-day delivery statuses and daily assignments will be permanently cleared. Everpure does not retain permanent individual delivery history. Customers, routes, vehicles, and employees remain intact."
        confirmLabel="Close Day & Purge Statuses"
        destructive
        onCancel={() => setConfirmCloseDay(false)}
        onConfirm={() => {
          onCloseAllRoutesForDay();
          setConfirmCloseDay(false);
        }}
      />
    </div>
  );
};
