import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, ExternalLink, Phone } from 'lucide-react';
import type { Customer, DayOfWeek, EverpureDataset, UserRole } from '../types/domain';
import { ALL_DAYS } from '../types/domain';
import { MAP_TILE_URL } from '../lib/supabase';
import { buildSalesmanColorMap, getSalesmanColor } from '../lib/salesmanColors';
import {
  buildGoogleMapsDirectionsUrl,
  isValidCoordinate,
  sanitizePhoneForTel,
} from '../lib/urlSafety';

interface CustomerMapViewProps {
  dataset: EverpureDataset;
  role: UserRole;
  canManageAssignments: boolean;
  onUpdateCoordinates: (customerId: string, lat: number, lng: number) => void;
  onAssignRouteSalesman: (routeId: string, salesmanId: string) => void;
}

export const CustomerMapView: React.FC<CustomerMapViewProps> = ({
  dataset,
  role,
  canManageAssignments,
  onUpdateCoordinates,
  onAssignRouteSalesman,
}) => {
  const isAdmin = role === 'admin';
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  // Strictly two filters: Salesman and Delivery Day
  const [salesmanFilter, setSalesmanFilter] = useState('all');
  const [dayFilter, setDayFilter] = useState('all');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [pickingLocationForId, setPickingLocationForId] = useState<string | null>(null);

  const salesmen = useMemo(
    () =>
      dataset.employees
        .filter((e) => e.active && e.role === 'driver')
        .slice()
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [dataset.employees]
  );

  const salesmanColorMap = useMemo(
    () => buildSalesmanColorMap(dataset.employees),
    [dataset.employees]
  );

  const employeeMap = useMemo(
    () => new Map(dataset.employees.map((e) => [e.id, e])),
    [dataset.employees]
  );

  const routeMap = useMemo(
    () => new Map(dataset.routes.map((r) => [r.id, r])),
    [dataset.routes]
  );

  const getRouteSalesmanId = (routeId: string | null): string | null => {
    if (!routeId) return null;
    const todayAssignment = dataset.dailyAssignments.find((a) => a.routeId === routeId);
    if (todayAssignment && todayAssignment.driverId) return todayAssignment.driverId;
    return routeMap.get(routeId)?.defaultDriverId ?? null;
  };

  const filtered = useMemo(() => {
    return dataset.customers.filter((c) => {
      if (salesmanFilter !== 'all') {
        const assignedSalesmanId = getRouteSalesmanId(c.assignedRouteId);
        if (assignedSalesmanId !== salesmanFilter) {
          return false;
        }
      }
      if (dayFilter !== 'all' && !c.deliveryDays.includes(dayFilter as DayOfWeek)) {
        return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset.customers, dataset.routes, dataset.dailyAssignments, salesmanFilter, dayFilter]);

  const selectedCustomer: Customer | undefined = dataset.customers.find(
    (c) => c.id === selectedCustomerId
  );
  const pickingCustomer: Customer | undefined = dataset.customers.find(
    (c) => c.id === pickingLocationForId
  );

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [33.6668, 73.0351], // Islamabad / Rawalpindi center
      zoom: 12,
      zoomControl: true,
    });

    L.tileLayer(MAP_TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    markersLayerRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Click map to save updated coordinates when Admin is in Set Location mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handleMapClick = (e: L.LeafletMouseEvent) => {
      if (!pickingLocationForId || !isAdmin) return;
      const lat = Number(e.latlng.lat.toFixed(6));
      const lng = Number(e.latlng.lng.toFixed(6));
      onUpdateCoordinates(pickingLocationForId, lat, lng);
      setSelectedCustomerId(pickingLocationForId);
      setPickingLocationForId(null);
    };

    map.on('click', handleMapClick);
    return () => {
      map.off('click', handleMapClick);
    };
  }, [pickingLocationForId, isAdmin, onUpdateCoordinates]);

  // Render pins — each salesman gets their own unique distinct color!
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const bounds: Array<[number, number]> = [];

    for (const c of filtered) {
      if (!isValidCoordinate(c.latitude, c.longitude)) continue;
      const lat = c.latitude!;
      const lng = c.longitude!;
      bounds.push([lat, lng]);

      const isSelected = c.id === selectedCustomerId;
      const assignedSalesmanId = getRouteSalesmanId(c.assignedRouteId);
      const pinColor = !c.active
        ? '#6B7280'
        : getSalesmanColor(salesmanColorMap, assignedSalesmanId);

      const marker = L.circleMarker([lat, lng], {
        radius: isSelected ? 12 : 8.5,
        fillColor: pinColor,
        color: '#FFFFFF',
        weight: isSelected ? 3 : 2,
        opacity: 1,
        fillOpacity: 0.96,
      });

      const salesmanName = assignedSalesmanId
        ? employeeMap.get(assignedSalesmanId)?.fullName || 'Salesman'
        : 'Needs salesman';
      marker.bindTooltip(`${c.originalCustomerId} · ${c.name} (${salesmanName})`, {
        direction: 'top',
        offset: [0, -8],
      });
      marker.on('click', () => {
        setSelectedCustomerId(c.id);
      });
      marker.addTo(layer);
    }

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 14 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, selectedCustomerId, salesmanColorMap]);

  const mappedCount = filtered.filter((c) => isValidCoordinate(c.latitude, c.longitude)).length;
  const unmappedCount = filtered.length - mappedCount;

  const selectedRouteSalesmanId = selectedCustomer
    ? getRouteSalesmanId(selectedCustomer.assignedRouteId)
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#10231C]">
            Customer Map
          </h1>
          <p className="mt-1 text-sm text-[#485B52] tabular-nums">
            {mappedCount} pinned · {unmappedCount} missing coordinates · Each salesman has their own pin color
          </p>
        </div>
      </div>

      {/* Strictly two filters: Salesman and Delivery Day */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-2xl">
        <div>
          <label htmlFor="map-salesman-filter" className="block text-xs font-medium text-[#485B52] mb-1">
            Salesman
          </label>
          <select
            id="map-salesman-filter"
            value={salesmanFilter}
            onChange={(e) => setSalesmanFilter(e.target.value)}
            className="w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
          >
            <option value="all">All salesmen</option>
            {salesmen.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="map-day-filter" className="block text-xs font-medium text-[#485B52] mb-1">
            Delivery day
          </label>
          <select
            id="map-day-filter"
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
            className="w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
          >
            <option value="all">All delivery days</option>
            {ALL_DAYS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Clickable Salesman Color Legend */}
      {salesmen.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSalesmanFilter('all')}
            className={`min-h-[34px] rounded-lg px-3 text-xs font-medium border transition-colors ${
              salesmanFilter === 'all'
                ? 'border-[#0E3B2E] bg-[#0E3B2E] text-white'
                : 'border-[#DCE4DE] bg-white text-[#485B52] hover:bg-[#F2F7F4]'
            }`}
          >
            All ({dataset.customers.length})
          </button>
          {salesmen.map((s) => {
            const color = getSalesmanColor(salesmanColorMap, s.id);
            const active = salesmanFilter === s.id;
            const count = dataset.customers.filter(
              (c) => getRouteSalesmanId(c.assignedRouteId) === s.id
            ).length;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSalesmanFilter(active ? 'all' : s.id)}
                className={`min-h-[34px] inline-flex items-center gap-2 rounded-lg px-3 text-xs font-medium border transition-colors ${
                  active
                    ? 'border-[#10231C] bg-white text-[#10231C] shadow-sm'
                    : 'border-[#DCE4DE] bg-white text-[#485B52] hover:bg-[#F2F7F4]'
                }`}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: color }}
                  aria-hidden="true"
                />
                <span>{s.fullName}</span>
                <span className="text-[#667970] tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
      )}

      {pickingCustomer && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#115E43] bg-[#E5F1EB] px-4 py-3 text-sm text-[#0E3B2E]">
          <span className="inline-flex items-center gap-2 font-medium">
            <Crosshair className="h-4 w-4 shrink-0" />
            Click anywhere on the map to save coordinates for {pickingCustomer.name}.
          </span>
          <button
            type="button"
            onClick={() => setPickingLocationForId(null)}
            className="text-xs font-semibold underline"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Map + Details Split */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        <div className="lg:col-span-2 rounded-xl border border-[#DCE4DE] bg-white overflow-hidden">
          <div
            ref={mapContainerRef}
            className={`w-full h-[460px] lg:h-[540px] ${pickingCustomer ? 'cursor-crosshair' : ''}`}
          />
        </div>

        <div className="rounded-xl border border-[#DCE4DE] bg-white p-5 flex flex-col">
          {selectedCustomer ? (
            <div className="space-y-4">
              <div>
                <p className="font-mono text-xs font-medium text-[#115E43]">
                  {selectedCustomer.originalCustomerId}
                </p>
                <h2 className="mt-1 font-display text-xl font-bold text-[#10231C]">
                  {selectedCustomer.name}
                </h2>
                <p className="mt-1 text-sm text-[#485B52]">{selectedCustomer.address}</p>
              </div>

              <dl className="space-y-2.5 border-y border-[#E7EDE8] py-4 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-[#667970]">Salesman</dt>
                  <dd className="font-medium text-[#10231C] inline-flex items-center gap-2 text-right">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: getSalesmanColor(salesmanColorMap, selectedRouteSalesmanId),
                      }}
                      aria-hidden="true"
                    />
                    <span>
                      {selectedRouteSalesmanId
                        ? employeeMap.get(selectedRouteSalesmanId)?.fullName || 'Unassigned'
                        : 'Unassigned'}
                    </span>
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#667970]">Route</dt>
                  <dd className="font-medium text-[#10231C] text-right">
                    {selectedCustomer.assignedRouteId
                      ? routeMap.get(selectedCustomer.assignedRouteId)?.name || 'Required'
                      : 'Required'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#667970]">Phone</dt>
                  <dd className="font-mono text-[#10231C]">{selectedCustomer.phone}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#667970]">Delivery days</dt>
                  <dd className="text-[#10231C] text-right">
                    {selectedCustomer.deliveryDays.join(', ')}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[#667970]">Coordinates</dt>
                  <dd className="font-mono text-xs text-[#10231C] tabular-nums">
                    {isValidCoordinate(selectedCustomer.latitude, selectedCustomer.longitude)
                      ? `${selectedCustomer.latitude!.toFixed(5)}, ${selectedCustomer.longitude!.toFixed(5)}`
                      : 'Not set'}
                  </dd>
                </div>
              </dl>

              <div className="space-y-2.5">
                <a
                  href={sanitizePhoneForTel(selectedCustomer.phone)}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] text-sm font-medium text-[#10231C]"
                >
                  <Phone className="h-4 w-4" />
                  <span>Call Customer</span>
                </a>
                <a
                  href={buildGoogleMapsDirectionsUrl({
                    latitude: selectedCustomer.latitude,
                    longitude: selectedCustomer.longitude,
                    googleMapsUrl: selectedCustomer.googleMapsUrl,
                    address: selectedCustomer.address,
                    area: selectedCustomer.area,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] text-sm font-medium text-white"
                >
                  <ExternalLink className="h-4 w-4" />
                  <span>Open Google Maps Directions</span>
                </a>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setPickingLocationForId(selectedCustomer.id)}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-lg border border-[#115E43] bg-white hover:bg-[#F2F7F4] text-sm font-medium text-[#115E43]"
                  >
                    <Crosshair className="h-4 w-4" />
                    <span>Update Saved Pin on Map</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-center text-center py-8">
              <h2 className="font-display text-base font-semibold text-[#10231C]">
                Select a customer pin
              </h2>
              <p className="mt-1.5 text-sm text-[#667970]">
                {dataset.customers.length === 0
                  ? 'Add or import customers with coordinates to display them on the map.'
                  : 'Click any pin on the map to view phone, salesman, route, and directions.'}
              </p>
            </div>
          )}

          {filtered.some((c) => !isValidCoordinate(c.latitude, c.longitude)) && (
            <div className="mt-auto pt-5 border-t border-[#E7EDE8]">
              <p className="text-xs font-medium text-[#B45309]">
                Customers missing coordinates
              </p>
              <ul className="mt-2 space-y-1.5 max-h-36 overflow-y-auto text-xs">
                {filtered
                  .filter((c) => !isValidCoordinate(c.latitude, c.longitude))
                  .map((c) => (
                    <li key={c.id} className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedCustomerId(c.id)}
                        className="truncate text-left text-[#10231C] hover:underline"
                      >
                        {c.originalCustomerId} · {c.name}
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => setPickingLocationForId(c.id)}
                          className="shrink-0 font-medium text-[#115E43] hover:underline"
                        >
                          Pin
                        </button>
                      )}
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Assign / Change Salesman per Route (never unassigned) */}
      <section className="rounded-xl border border-[#DCE4DE] bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-[#DCE4DE]">
          <h2 className="font-display text-lg font-semibold text-[#10231C]">
            Route Salesman Assignments
          </h2>
          <p className="mt-0.5 text-xs text-[#667970]">
            Every route must stay assigned to a salesman. Changing a salesman immediately updates pin colors on the map.
          </p>
        </div>

        {dataset.routes.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#667970]">
            No routes created yet. Create a route in Route Planner to assign a salesman here.
          </div>
        ) : (
          <div className="divide-y divide-[#E7EDE8]">
            {dataset.routes.map((route) => {
              const currentSalesmanId = getRouteSalesmanId(route.id) || '';
              const customerCount = dataset.customers.filter(
                (c) => c.assignedRouteId === route.id
              ).length;
              const color = getSalesmanColor(salesmanColorMap, currentSalesmanId);

              return (
                <div
                  key={route.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: color }}
                        aria-hidden="true"
                      />
                      <span className="font-mono text-xs font-semibold text-[#115E43]">
                        {route.routeCode}
                      </span>
                      <span className="text-[#B6C4BC]" aria-hidden="true">·</span>
                      <span className="font-medium text-sm text-[#10231C]">
                        {route.name}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#667970] tabular-nums">
                      {customerCount} customer{customerCount === 1 ? '' : 's'} · {route.deliveryDays.join(', ')}
                    </p>
                  </div>

                  <div className="sm:w-64 shrink-0">
                    <label htmlFor={`assign-salesman-${route.id}`} className="sr-only">
                      Assign salesman for {route.name}
                    </label>
                    <select
                      id={`assign-salesman-${route.id}`}
                      value={currentSalesmanId}
                      disabled={!canManageAssignments || salesmen.length === 0}
                      onChange={(e) => {
                        if (!e.target.value) return;
                        onAssignRouteSalesman(route.id, e.target.value);
                      }}
                      className="w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-[#F5F8F6] px-3 text-sm text-[#10231C] disabled:opacity-60"
                    >
                      {salesmen.length === 0 ? (
                        <option value="">Add a salesman first</option>
                      ) : (
                        <>
                          {!currentSalesmanId && (
                            <option value="">Select salesman...</option>
                          )}
                          {salesmen.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.fullName}
                            </option>
                          ))}
                        </>
                      )}
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
