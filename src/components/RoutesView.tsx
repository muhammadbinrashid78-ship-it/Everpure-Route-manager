import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  GripVertical,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Customer,
  DayOfWeek,
  DeliveryRoute,
  EverpureDataset,
  UserRole,
} from '../types/domain';
import { ALL_DAYS } from '../types/domain';

interface RoutesViewProps {
  dataset: EverpureDataset;
  role: UserRole;
  canManageAssignments: boolean;
  onSaveRoute: (route: Omit<DeliveryRoute, 'id' | 'sequenceVersion'>, existingId?: string) => Promise<boolean>;
  onReorderStops: (routeId: string, orderedCustomerIds: string[]) => void;
  onMoveCustomerToRoute: (customerId: string, fromRouteId: string, toRouteId: string) => Promise<boolean>;
  onCreateDailyTrip: (routeId: string, vehicleId: string | null, driverId: string | null, helperId: string | null) => void;
  onDeleteRoute: (routeId: string, moveCustomersToRouteId: string | null) => Promise<boolean>;
  onToggleRouteActive: (routeId: string, active: boolean, moveCustomersToRouteId: string | null) => Promise<boolean>;
}

interface RouteDraft {
  id?: string;
  routeCode: string;
  name: string;
  areaSummary: string;
  deliveryDays: DayOfWeek[];
  defaultVehicleId: string;
  defaultDriverId: string;
  defaultHelperId: string;
  active: boolean;
}

export const RoutesView: React.FC<RoutesViewProps> = ({
  dataset,
  role,
  canManageAssignments,
  onSaveRoute,
  onReorderStops,
  onMoveCustomerToRoute,
  onCreateDailyTrip,
  onDeleteRoute,
  onToggleRouteActive,
}) => {
  const isAdmin = role === 'admin';
  const [selectedRouteId, setSelectedRouteId] = useState<string>(dataset.routes[0]?.id || '');
  const [routeDraft, setRouteDraft] = useState<RouteDraft | null>(null);
  const [routeFormError, setRouteFormError] = useState<string | null>(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [moveTarget, setMoveTarget] = useState<{ customer: Customer; fromRouteId: string } | null>(null);
  const [moveToRouteId, setMoveToRouteId] = useState<string>('');
  const [routeAction, setRouteAction] = useState<{
    mode: 'delete' | 'archive';
    route: DeliveryRoute;
  } | null>(null);
  const [routeActionDestId, setRouteActionDestId] = useState<string>('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const selectedRoute =
    dataset.routes.find((r) => r.id === selectedRouteId) || dataset.routes[0];

  const customerMap = useMemo(
    () => new Map(dataset.customers.map((c) => [c.id, c])),
    [dataset.customers]
  );
  const vehicleMap = useMemo(
    () => new Map(dataset.vehicles.map((v) => [v.id, v])),
    [dataset.vehicles]
  );
  const employeeMap = useMemo(
    () => new Map(dataset.employees.map((e) => [e.id, e])),
    [dataset.employees]
  );
  const routeMap = useMemo(
    () => new Map(dataset.routes.map((r) => [r.id, r])),
    [dataset.routes]
  );

  const salesmen = useMemo(
    () => dataset.employees.filter((e) => e.active && e.role === 'driver'),
    [dataset.employees]
  );
  const helpers = dataset.employees.filter(
    (e) => e.active && (e.role === 'helper' || e.role === 'driver')
  );

  const orderedStops = useMemo(() => {
    if (!selectedRoute) return [];
    return dataset.routeStops
      .filter((s) => s.routeId === selectedRoute.id)
      .sort((a, b) => a.stopOrder - b.stopOrder);
  }, [dataset.routeStops, selectedRoute]);

  const otherRoutes = useMemo(() => {
    if (!selectedRoute) return [];
    return dataset.routes.filter((r) => r.id !== selectedRoute.id);
  }, [dataset.routes, selectedRoute]);

  // Search bar matching active customers NOT currently in this route
  const searchResults = useMemo(() => {
    if (!selectedRoute) return [];
    const q = customerSearch.trim().toLowerCase();
    if (!q) return [];
    const inRoute = new Set(orderedStops.map((s) => s.customerId));
    return dataset.customers
      .filter((c) => {
        if (!c.active || inRoute.has(c.id)) return false;
        const hay = `${c.originalCustomerId} ${c.name} ${c.phone} ${c.area} ${c.address}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [dataset.customers, orderedStops, selectedRoute, customerSearch]);

  const totalExpectedBottles = orderedStops.reduce((sum, s) => {
    const c = customerMap.get(s.customerId);
    return sum + (s.expectedBottlesOverride ?? c?.expectedBottles ?? 0);
  }, 0);

  const assignedVehicle = selectedRoute?.defaultVehicleId
    ? vehicleMap.get(selectedRoute.defaultVehicleId)
    : undefined;
  const exceedsCapacity = assignedVehicle
    ? totalExpectedBottles > assignedVehicle.capacityBottles
    : false;
  const tripsNeeded = assignedVehicle
    ? Math.max(1, Math.ceil(totalExpectedBottles / assignedVehicle.capacityBottles))
    : 1;

  const existingTripsToday = selectedRoute
    ? dataset.dailyAssignments.filter((da) => da.routeId === selectedRoute.id).length
    : 0;

  const moveStop = (from: number, to: number) => {
    if (!selectedRoute || !isAdmin) return;
    if (to < 0 || to >= orderedStops.length || from === to) return;
    const ids = orderedStops.map((s) => s.customerId);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    onReorderStops(selectedRoute.id, ids);
  };

  const handleDrop = (targetIdx: number) => {
    if (dragIndex === null || dragIndex === targetIdx) {
      setDragIndex(null);
      return;
    }
    moveStop(dragIndex, targetIdx);
    setDragIndex(null);
  };

  const handleAddCustomerFromSearch = (cust: Customer) => {
    if (!selectedRoute || !isAdmin) return;
    // If customer belongs to another route, move cleanly so they never end up duplicated or unassigned
    if (cust.assignedRouteId && cust.assignedRouteId !== selectedRoute.id) {
      void onMoveCustomerToRoute(cust.id, cust.assignedRouteId, selectedRoute.id);
    } else {
      const ids = [...orderedStops.map((s) => s.customerId), cust.id];
      onReorderStops(selectedRoute.id, ids);
    }
    setCustomerSearch('');
  };

  const openMoveModal = (customer: Customer) => {
    if (!selectedRoute) return;
    setMoveTarget({ customer, fromRouteId: selectedRoute.id });
    setMoveToRouteId(otherRoutes[0]?.id || '');
  };

  const confirmMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveTarget || !moveToRouteId) return;
    const ok = await onMoveCustomerToRoute(moveTarget.customer.id, moveTarget.fromRouteId, moveToRouteId);
    if (ok) {
      setMoveTarget(null);
    }
  };

  const openNewRoute = () => {
    setRouteFormError(null);
    setRouteDraft({
      routeCode: '',
      name: '',
      areaSummary: '',
      deliveryDays: ['Mon', 'Wed', 'Fri'],
      defaultVehicleId: dataset.vehicles[0]?.id || '',
      defaultDriverId: salesmen[0]?.id || '',
      defaultHelperId: '',
      active: true,
    });
  };

  const openEditRoute = (r: DeliveryRoute) => {
    setRouteFormError(null);
    setRouteDraft({
      id: r.id,
      routeCode: r.routeCode,
      name: r.name,
      areaSummary: r.areaSummary,
      deliveryDays: r.deliveryDays,
      defaultVehicleId: r.defaultVehicleId || '',
      defaultDriverId: r.defaultDriverId || salesmen[0]?.id || '',
      defaultHelperId: r.defaultHelperId || '',
      active: r.active,
    });
  };

  const submitRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!routeDraft) return;
    if (!routeDraft.defaultDriverId) {
      setRouteFormError('Every route must be assigned to a salesman.');
      return;
    }
    const ok = await onSaveRoute(
      {
        routeCode: routeDraft.routeCode.trim().toUpperCase(),
        name: routeDraft.name.trim(),
        areaSummary: routeDraft.areaSummary.trim(),
        deliveryDays: routeDraft.deliveryDays.length > 0 ? routeDraft.deliveryDays : ['Mon', 'Wed', 'Fri'],
        defaultVehicleId: routeDraft.defaultVehicleId || null,
        defaultDriverId: routeDraft.defaultDriverId,
        defaultHelperId: routeDraft.defaultHelperId || null,
        active: routeDraft.active,
      },
      routeDraft.id
    );
    if (ok) {
      setRouteDraft(null);
    }
  };

  const openRouteAction = (mode: 'delete' | 'archive', route: DeliveryRoute) => {
    const candidates = dataset.routes.filter((r) => r.id !== route.id && r.active);
    setRouteAction({ mode, route });
    setRouteActionDestId(candidates[0]?.id || dataset.routes.find((r) => r.id !== route.id)?.id || '');
  };

  const routeActionCustomersCount = routeAction
    ? dataset.customers.filter((c) => c.assignedRouteId === routeAction.route.id).length
    : 0;
  const routeActionDestOptions = routeAction
    ? dataset.routes.filter((r) => r.id !== routeAction.route.id)
    : [];

  const confirmRouteAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!routeAction) return;
    if (routeActionCustomersCount > 0 && !routeActionDestId) return;
    const destId = routeActionCustomersCount > 0 ? routeActionDestId : null;
    if (routeAction.mode === 'delete') {
      const ok = await onDeleteRoute(routeAction.route.id, destId);
      if (ok) {
        if (selectedRouteId === routeAction.route.id) {
          setSelectedRouteId(destId || routeActionDestOptions[0]?.id || '');
        }
        setRouteAction(null);
      }
    } else {
      const ok = await onToggleRouteActive(routeAction.route.id, false, destId);
      if (ok) {
        setRouteAction(null);
      }
    }
  };

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#10231C]">
            Routes &amp; Stop Sequence
          </h1>
          <p className="mt-1 text-sm text-[#485B52]">
            Every route requires a salesman. Drag and drop stops to set the exact official delivery order.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openNewRoute}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-4 text-sm font-medium text-white whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Create Route</span>
          </button>
        )}
      </div>

      {salesmen.length === 0 && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-sm text-[#92400E]">
          Add at least one salesman under <strong>Employees</strong> before creating routes. Every route and customer must stay assigned to a salesman.
        </div>
      )}

      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Route List */}
        <div className="lg:col-span-4 space-y-2.5">
          {dataset.routes.length === 0 ? (
            <div className="rounded-xl border border-[#DCE4DE] bg-white p-6 text-center text-sm text-[#667970]">
              No routes created yet.
            </div>
          ) : (
            dataset.routes.map((r) => {
              const stopsCount = dataset.routeStops.filter((s) => s.routeId === r.id).length;
              const salesmanName = r.defaultDriverId
                ? employeeMap.get(r.defaultDriverId)?.fullName || 'Unassigned'
                : 'Unassigned';
              const active = selectedRoute?.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedRouteId(r.id)}
                  className={`w-full text-left rounded-xl border p-4 transition-colors ${
                    active
                      ? 'border-[#115E43] bg-[#F2F7F4]'
                      : 'border-[#DCE4DE] bg-white hover:bg-[#F9FBFA]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-[#115E43]">
                      {r.routeCode}
                    </span>
                    <span className="text-xs text-[#667970] tabular-nums">
                      {stopsCount} stop{stopsCount === 1 ? '' : 's'}
                    </span>
                  </div>
                  <p className="mt-1 font-display text-base font-semibold text-[#10231C]">
                    {r.name}
                    {!r.active && (
                      <span className="ml-2 text-xs font-normal text-[#667970]">(Archived)</span>
                    )}
                  </p>
                  <p className="mt-1 text-xs text-[#485B52]">
                    {salesmanName} · {r.deliveryDays.join(', ')}
                  </p>
                </button>
              );
            })
          )}
        </div>

        {/* Selected Route Detail + Search Bar + Drag & Drop Sequence */}
        <div className="lg:col-span-8 rounded-xl border border-[#DCE4DE] bg-white overflow-hidden">
          {selectedRoute ? (
            <>
              <div className="p-5 border-b border-[#DCE4DE] space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#115E43]">
                        {selectedRoute.routeCode}
                      </span>
                      <span className="text-[#B6C4BC]" aria-hidden="true">·</span>
                      <span className="text-xs text-[#667970] tabular-nums">
                        Sequence v{selectedRoute.sequenceVersion}
                      </span>
                    </div>
                    <h2 className="mt-1 font-display text-xl font-bold text-[#10231C]">
                      {selectedRoute.name}
                    </h2>
                    <p className="mt-0.5 text-sm text-[#485B52]">
                      {selectedRoute.areaSummary || 'No area summary set'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      disabled={orderedStops.length === 0}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#10231C] whitespace-nowrap disabled:opacity-45"
                      title="Print route sheet for driver"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      <span>Print Sheet</span>
                    </button>
                    {isAdmin && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditRoute(selectedRoute)}
                          className="min-h-[40px] rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#10231C] whitespace-nowrap"
                        >
                          Edit Route
                        </button>
                        {selectedRoute.active ? (
                          <button
                            type="button"
                            onClick={() => openRouteAction('archive', selectedRoute)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#485B52] whitespace-nowrap"
                            title="Archive route (CEO / Owner only)"
                          >
                            <Archive className="h-3.5 w-3.5" />
                            <span>Archive</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void onToggleRouteActive(selectedRoute.id, true, null)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#B7DEC9] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#115E43] whitespace-nowrap"
                            title="Restore route (CEO / Owner only)"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Restore</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openRouteAction('delete', selectedRoute)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] px-3 text-xs font-medium text-[#B91C1C] whitespace-nowrap"
                          title="Delete route (CEO / Owner only)"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      </>
                    )}
                    {canManageAssignments && (
                      <button
                        type="button"
                        onClick={() =>
                          onCreateDailyTrip(
                            selectedRoute.id,
                            selectedRoute.defaultVehicleId,
                            selectedRoute.defaultDriverId,
                            selectedRoute.defaultHelperId
                          )
                        }
                        className="min-h-[40px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-3.5 text-xs font-medium text-white whitespace-nowrap"
                      >
                        Assign Trip {existingTripsToday + 1} Today
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs border-t border-[#E7EDE8] pt-4">
                  <div>
                    <p className="text-[#667970]">Delivery days</p>
                    <p className="mt-0.5 font-medium text-[#10231C]">
                      {selectedRoute.deliveryDays.join(', ')}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#667970]">Expected bottles</p>
                    <p className="mt-0.5 font-mono font-semibold text-[#10231C] tabular-nums">
                      {totalExpectedBottles}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#667970]">Default vehicle</p>
                    <p className="mt-0.5 font-medium text-[#10231C]">
                      {assignedVehicle
                        ? `${assignedVehicle.name} (${assignedVehicle.capacityBottles})`
                        : 'None'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#667970]">Salesman</p>
                    <p className="mt-0.5 font-medium text-[#10231C]">
                      {selectedRoute.defaultDriverId
                        ? employeeMap.get(selectedRoute.defaultDriverId)?.fullName || 'Required'
                        : 'Required'}
                    </p>
                  </div>
                </div>

                {exceedsCapacity && (
                  <div className="flex items-start gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs font-medium text-[#92400E]">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>
                      Planned bottles ({totalExpectedBottles}) exceed {assignedVehicle?.name}&apos;s single-trip capacity ({assignedVehicle?.capacityBottles}). Use {tripsNeeded} trips / replenishment runs for this route.
                    </span>
                  </div>
                )}

                {/* Search Bar to add/move customers into this route */}
                {isAdmin && (
                  <div className="pt-1 space-y-2">
                    <label htmlFor="route-customer-search" className="block text-xs font-medium text-[#485B52]">
                      Search &amp; add customer to this route
                    </label>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667970]" />
                      <input
                        id="route-customer-search"
                        type="search"
                        value={customerSearch}
                        onChange={(e) => setCustomerSearch(e.target.value)}
                        placeholder="Search by ID, name, phone, area, or address..."
                        className="w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-[#F5F8F6] pl-9 pr-3 text-sm text-[#10231C] focus:bg-white focus:border-[#115E43]"
                      />
                    </div>

                    {customerSearch.trim().length > 0 && (
                      <div className="rounded-xl border border-[#DCE4DE] bg-white overflow-hidden divide-y divide-[#E7EDE8] max-h-64 overflow-y-auto">
                        {searchResults.length === 0 ? (
                          <p className="px-4 py-3 text-xs text-[#667970]">
                            No matching customers found outside this route.
                          </p>
                        ) : (
                          searchResults.map((c) => {
                            const currentRt = c.assignedRouteId ? routeMap.get(c.assignedRouteId) : undefined;
                            return (
                              <div
                                key={c.id}
                                className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[#F5F8F6]"
                              >
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-[#10231C] truncate">
                                    {c.name}
                                  </p>
                                  <p className="text-xs text-[#667970] truncate">
                                    {c.originalCustomerId} · {c.area} · {c.phone}
                                    {currentRt ? ` · Currently on ${currentRt.routeCode}` : ''}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleAddCustomerFromSearch(c)}
                                  className="min-h-[36px] inline-flex items-center gap-1 rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-3 text-xs font-medium text-white shrink-0"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  <span>{currentRt ? 'Move Here' : 'Add'}</span>
                                </button>
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Stop Sequence List */}
              <div className="divide-y divide-[#E7EDE8]">
                {orderedStops.length === 0 ? (
                  <div className="p-8 text-center text-sm text-[#667970]">
                    No stops on this route yet. Search above or assign customers from the Customers tab.
                  </div>
                ) : (
                  orderedStops.map((stop, idx) => {
                    const cust = customerMap.get(stop.customerId);
                    if (!cust) return null;
                    return (
                      <div
                        key={stop.id}
                        draggable={isAdmin}
                        onDragStart={() => setDragIndex(idx)}
                        onDragOver={(e) => {
                          if (isAdmin) e.preventDefault();
                        }}
                        onDrop={() => handleDrop(idx)}
                        className={`flex items-center gap-3 px-5 py-3.5 transition-colors ${
                          dragIndex === idx ? 'bg-[#E5F1EB]' : 'bg-white hover:bg-[#F9FBFA]'
                        } ${isAdmin ? 'cursor-grab active:cursor-grabbing' : ''}`}
                      >
                        {isAdmin && (
                          <GripVertical
                            className="h-4 w-4 text-[#8DA096] shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#E5F1EB] font-mono text-xs font-semibold text-[#0E3B2E] tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-sm text-[#10231C] truncate">
                            {cust.name}
                          </p>
                          <p className="text-xs text-[#667970] truncate">
                            {cust.originalCustomerId} · {cust.area} · {cust.expectedBottles} bottles
                          </p>
                        </div>

                        {isAdmin && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => moveStop(idx, idx - 1)}
                              disabled={idx === 0}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] text-[#10231C] disabled:opacity-35"
                              aria-label={`Move ${cust.name} up`}
                            >
                              <ArrowUp className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveStop(idx, idx + 1)}
                              disabled={idx === orderedStops.length - 1}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] text-[#10231C] disabled:opacity-35"
                              aria-label={`Move ${cust.name} down`}
                            >
                              <ArrowDown className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openMoveModal(cust)}
                              title="Move to another route (customers cannot be unassigned)"
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] text-[#115E43]"
                              aria-label={`Move ${cust.name} to another route`}
                            >
                              <ArrowRightLeft className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <div className="p-10 text-center text-sm text-[#667970]">
              Create your first route to start organizing customer stops.
            </div>
          )}
        </div>
      </div>

      {/* Move Customer to Another Route Modal (Prevents unassigned customers) */}
      {moveTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={confirmMove}
            className="w-full max-w-md rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl space-y-4"
          >
            <div>
              <h3 className="font-display text-lg font-semibold text-[#10231C]">
                Move Customer to Another Route
              </h3>
              <p className="mt-1 text-xs text-[#485B52]">
                Customers cannot be left unassigned. Choose a new route for <strong>{moveTarget.customer.name}</strong>.
              </p>
            </div>

            {otherRoutes.length === 0 ? (
              <p className="text-sm text-[#B45309]">
                Create another route first before moving this customer.
              </p>
            ) : (
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Destination route</label>
                <select
                  required
                  value={moveToRouteId}
                  onChange={(e) => setMoveToRouteId(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                >
                  {otherRoutes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.routeCode} — {r.name} ({employeeMap.get(r.defaultDriverId || '')?.fullName || 'No salesman'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setMoveTarget(null)}
                className="min-h-[42px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C]"
              >
                Cancel
              </button>
              {otherRoutes.length > 0 && (
                <button
                  type="submit"
                  className="min-h-[42px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-5 text-sm font-medium text-white"
                >
                  Move Customer
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Create / Edit Route Modal */}
      {routeDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 overflow-y-auto">
          <form
            onSubmit={submitRoute}
            className="w-full max-w-lg rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl my-auto space-y-4"
          >
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-semibold text-[#10231C]">
                {routeDraft.id ? 'Edit Route Template' : 'Create Route Template'}
              </h3>
              <button
                type="button"
                onClick={() => setRouteDraft(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#667970] hover:bg-[#F2F7F4]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {routeFormError && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-sm text-[#991B1B]">
                {routeFormError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Route Code</label>
                <input
                  required
                  value={routeDraft.routeCode}
                  onChange={(e) => setRouteDraft({ ...routeDraft, routeCode: e.target.value })}
                  placeholder="ISB-F11"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono uppercase text-[#10231C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Route Name</label>
                <input
                  required
                  value={routeDraft.name}
                  onChange={(e) => setRouteDraft({ ...routeDraft, name: e.target.value })}
                  placeholder="F-11 & G-13 Sector"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#485B52]">Area Summary</label>
                <input
                  value={routeDraft.areaSummary}
                  onChange={(e) => setRouteDraft({ ...routeDraft, areaSummary: e.target.value })}
                  placeholder="F-11 Markaz, F-11/2, G-13/1"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
              <div className="sm:col-span-2">
                <span className="block text-xs font-medium text-[#485B52]">Delivery Days</span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {ALL_DAYS.map((day) => {
                    const active = routeDraft.deliveryDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() =>
                          setRouteDraft({
                            ...routeDraft,
                            deliveryDays: active
                              ? routeDraft.deliveryDays.filter((d) => d !== day)
                              : [...routeDraft.deliveryDays, day],
                          })
                        }
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-medium border ${
                          active
                            ? 'border-[#115E43] bg-[#115E43] text-white'
                            : 'border-[#DCE4DE] bg-white text-[#485B52]'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Salesman (required)</label>
                <select
                  required
                  value={routeDraft.defaultDriverId}
                  onChange={(e) => {
                    setRouteDraft({ ...routeDraft, defaultDriverId: e.target.value });
                    setRouteFormError(null);
                  }}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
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
                <label className="block text-xs font-medium text-[#485B52]">Default Vehicle</label>
                <select
                  value={routeDraft.defaultVehicleId}
                  onChange={(e) => setRouteDraft({ ...routeDraft, defaultVehicleId: e.target.value })}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                >
                  <option value="">None</option>
                  {dataset.vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.capacityBottles})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#485B52]">Default Helper (optional)</label>
                <select
                  value={routeDraft.defaultHelperId}
                  onChange={(e) => setRouteDraft({ ...routeDraft, defaultHelperId: e.target.value })}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                >
                  <option value="">None</option>
                  {helpers.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.fullName} ({h.role})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-[#E7EDE8]">
              <button
                type="button"
                onClick={() => setRouteDraft(null)}
                className="min-h-[42px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={salesmen.length === 0 || !routeDraft.defaultDriverId}
                className="min-h-[42px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-5 text-sm font-medium text-white disabled:opacity-50"
              >
                Save Route
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CEO / Owner Delete or Archive Route Modal */}
      {routeAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={confirmRouteAction}
            className="w-full max-w-md rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl space-y-4"
          >
            <div>
              <h3 className="font-display text-lg font-semibold text-[#10231C]">
                {routeAction.mode === 'delete' ? 'Delete' : 'Archive'} route {routeAction.route.routeCode}?
              </h3>
              <p className="mt-1 text-xs text-[#485B52]">
                CEO / Owner action.{' '}
                {routeActionCustomersCount > 0
                  ? `${routeActionCustomersCount} customer(s) are currently assigned to this route. Choose a destination route so no customer is ever left unassigned.`
                  : routeAction.mode === 'delete'
                    ? 'This route has no customers and will be permanently removed.'
                    : 'This route will be hidden from active dispatch until restored.'}
              </p>
            </div>

            {routeActionCustomersCount > 0 && (
              routeActionDestOptions.length === 0 ? (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs font-medium text-[#991B1B]">
                  Create another route first (or delete/archive those customers) before you can {routeAction.mode} the last route.
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-[#485B52]">
                    Move all {routeActionCustomersCount} customer(s) to
                  </label>
                  <select
                    required
                    value={routeActionDestId}
                    onChange={(e) => setRouteActionDestId(e.target.value)}
                    className="mt-1 w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                  >
                    {routeActionDestOptions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.routeCode} — {r.name} ({employeeMap.get(r.defaultDriverId || '')?.fullName || 'No salesman'})
                      </option>
                    ))}
                  </select>
                </div>
              )
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRouteAction(null)}
                className="min-h-[42px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={routeActionCustomersCount > 0 && routeActionDestOptions.length === 0}
                className={`min-h-[42px] rounded-lg px-5 text-sm font-medium text-white disabled:opacity-50 ${
                  routeAction.mode === 'delete'
                    ? 'bg-[#B91C1C] hover:bg-[#991B1B]'
                    : 'bg-[#115E43] hover:bg-[#0E3B2E]'
                }`}
              >
                {routeAction.mode === 'delete' ? 'Delete Route' : 'Archive Route'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Print-Only Route Manifest Sheet (Zero-cost browser print / Save as PDF) */}
      {selectedRoute && (
        <div className="hidden print-only text-black bg-white">
          <div className="border-b-2 border-black pb-3 mb-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h1 className="text-xl font-bold tracking-tight">Everpure Drinking Water — Route Sheet</h1>
                <p className="text-sm font-semibold mt-1">
                  {selectedRoute.routeCode} — {selectedRoute.name}
                </p>
                {selectedRoute.areaSummary && (
                  <p className="text-xs mt-0.5">{selectedRoute.areaSummary}</p>
                )}
              </div>
              <div className="text-right text-xs space-y-0.5">
                <p><strong>Date:</strong> {dataset.serviceDate}</p>
                <p>
                  <strong>Salesman:</strong>{' '}
                  {selectedRoute.defaultDriverId
                    ? employeeMap.get(selectedRoute.defaultDriverId)?.fullName || '—'
                    : '—'}
                </p>
                <p><strong>Vehicle:</strong> {assignedVehicle?.name || '—'}</p>
                <p><strong>Stops:</strong> {orderedStops.length} · <strong>Expected:</strong> {totalExpectedBottles} bottles</p>
              </div>
            </div>
          </div>

          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-black text-left">
                <th className="py-1.5 pr-2 w-8">#</th>
                <th className="py-1.5 pr-2 w-20">ID</th>
                <th className="py-1.5 pr-2">Customer</th>
                <th className="py-1.5 pr-2 w-28">Phone</th>
                <th className="py-1.5 pr-2">Address / Area</th>
                <th className="py-1.5 pr-2 w-24">Status</th>
                <th className="py-1.5 w-28">Notes</th>
              </tr>
            </thead>
            <tbody>
              {orderedStops.map((stop, idx) => {
                const cust = customerMap.get(stop.customerId);
                if (!cust) return null;
                return (
                  <tr key={stop.id} className="border-b border-gray-300 align-top">
                    <td className="py-2 pr-2 font-mono">{idx + 1}</td>
                    <td className="py-2 pr-2 font-mono">{cust.originalCustomerId}</td>
                    <td className="py-2 pr-2 font-medium">{cust.name}</td>
                    <td className="py-2 pr-2 font-mono">{cust.phone}</td>
                    <td className="py-2 pr-2">{cust.address} ({cust.area})</td>
                    <td className="py-2 pr-2">[ ] Done &nbsp;[ ] Skip</td>
                    <td className="py-2">&nbsp;</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
