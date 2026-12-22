import React, { useMemo, useRef, useState } from 'react';
import {
  Archive,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  Customer,
  DayOfWeek,
  EverpureDataset,
  UserRole,
} from '../types/domain';
import { ALL_DAYS } from '../types/domain';
import {
  downloadCustomerImportTemplate,
  exportCustomersToExcel,
  parseCustomerSpreadsheet,
  type ParsedCustomerImportRow,
} from '../lib/spreadsheet';
import {
  buildGoogleMapsDirectionsUrl,
  extractCoordinatesFromGoogleMapsUrl,
  isValidCoordinate,
  sanitizePhoneForTel,
} from '../lib/urlSafety';
import { ConfirmDialog } from './ConfirmDialog';

interface CustomersViewProps {
  dataset: EverpureDataset;
  role: UserRole;
  onSaveCustomer: (customer: Omit<Customer, 'id'>, existingId?: string) => Promise<boolean>;
  onImportCustomers: (rows: ParsedCustomerImportRow[]) => Promise<{ inserted: number; updated: number } | null>;
  onDeleteCustomer: (customerId: string) => void;
  onSetCustomerActive: (customerId: string, active: boolean) => void;
}

interface CustomerDraft {
  id?: string;
  originalCustomerId: string;
  name: string;
  phone: string;
  address: string;
  area: string;
  latitude: string;
  longitude: string;
  googleMapsUrl: string;
  assignedRouteId: string;
  deliveryDays: DayOfWeek[];
  expectedBottles: string;
  active: boolean;
}

const EMPTY_DRAFT: CustomerDraft = {
  originalCustomerId: '',
  name: '',
  phone: '',
  address: '',
  area: '',
  latitude: '',
  longitude: '',
  googleMapsUrl: '',
  assignedRouteId: '',
  deliveryDays: ['Mon', 'Wed', 'Fri'],
  expectedBottles: '5',
  active: true,
};

export const CustomersView: React.FC<CustomersViewProps> = ({
  dataset,
  role,
  onSaveCustomer,
  onImportCustomers,
  onDeleteCustomer,
  onSetCustomerActive,
}) => {
  const isAdmin = role === 'admin';
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [search, setSearch] = useState('');
  const [routeFilter, setRouteFilter] = useState('all');
  const [dayFilter, setDayFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [draft, setDraft] = useState<CustomerDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [coordsNotice, setCoordsNotice] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);

  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    rows: ParsedCustomerImportRow[];
    skipped: number;
    duplicateIdsInFile: string[];
    existingMatches: number;
  } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const routeMap = useMemo(
    () => new Map(dataset.routes.map((r) => [r.id, r])),
    [dataset.routes]
  );
  const employeeMap = useMemo(
    () => new Map(dataset.employees.map((e) => [e.id, e])),
    [dataset.employees]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return dataset.customers.filter((c) => {
      if (statusFilter === 'active' && !c.active) return false;
      if (statusFilter === 'inactive' && c.active) return false;
      if (routeFilter === 'unassigned' && c.assignedRouteId !== null) return false;
      if (routeFilter !== 'all' && routeFilter !== 'unassigned' && c.assignedRouteId !== routeFilter) {
        return false;
      }
      if (dayFilter !== 'all' && !c.deliveryDays.includes(dayFilter as DayOfWeek)) return false;
      if (q) {
        const hay = `${c.originalCustomerId} ${c.name} ${c.phone} ${c.address} ${c.area}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [dataset.customers, search, routeFilter, dayFilter, statusFilter]);

  const openEdit = (c: Customer) => {
    setFormError(null);
    setCoordsNotice(null);
    setDraft({
      id: c.id,
      originalCustomerId: c.originalCustomerId,
      name: c.name,
      phone: c.phone,
      address: c.address,
      area: c.area,
      latitude: c.latitude !== null ? String(c.latitude) : '',
      longitude: c.longitude !== null ? String(c.longitude) : '',
      googleMapsUrl: c.googleMapsUrl || '',
      assignedRouteId: c.assignedRouteId || '',
      deliveryDays: c.deliveryDays,
      expectedBottles: String(c.expectedBottles),
      active: c.active,
    });
  };

  const openNew = () => {
    setFormError(null);
    setCoordsNotice(null);
    setDraft({
      ...EMPTY_DRAFT,
      assignedRouteId: dataset.routes[0]?.id || '',
    });
  };

  const handleMapsLinkChange = (value: string) => {
    if (!draft) return;
    const parsed = extractCoordinatesFromGoogleMapsUrl(value);
    if (parsed) {
      setDraft({
        ...draft,
        googleMapsUrl: value.startsWith('http') ? value : draft.googleMapsUrl,
        latitude: String(parsed.latitude),
        longitude: String(parsed.longitude),
      });
      setCoordsNotice({
        tone: 'ok',
        text: `Coordinates auto-filled: ${parsed.latitude}, ${parsed.longitude}`,
      });
      setFormError(null);
    } else {
      setDraft({ ...draft, googleMapsUrl: value });
      if (value.trim().length > 8) {
        setCoordsNotice({
          tone: 'warn',
          text: value.includes('goo.gl')
            ? 'Short Google Maps links hide coordinates. Open the link in your browser and paste the full URL, or drop a pin on the Map tab.'
            : 'No coordinates found in this link yet. Paste a full Google Maps URL containing @lat,lng or ?q=lat,lng.',
        });
      } else {
        setCoordsNotice(null);
      }
    }
  };

  const toggleDraftDay = (day: DayOfWeek) => {
    if (!draft) return;
    const exists = draft.deliveryDays.includes(day);
    setDraft({
      ...draft,
      deliveryDays: exists
        ? draft.deliveryDays.filter((d) => d !== day)
        : [...draft.deliveryDays, day],
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;

    const cleanId = draft.originalCustomerId.trim();
    if (!cleanId) {
      setFormError('Original Customer ID is required.');
      return;
    }

    const duplicate = dataset.customers.find(
      (c) => c.originalCustomerId.toUpperCase() === cleanId.toUpperCase() && c.id !== draft.id
    );
    if (duplicate) {
      setFormError(`Customer ID "${cleanId}" already exists (${duplicate.name}).`);
      return;
    }

    const lat = draft.latitude.trim() ? Number(draft.latitude) : null;
    const lng = draft.longitude.trim() ? Number(draft.longitude) : null;
    if ((lat !== null || lng !== null) && !isValidCoordinate(lat, lng)) {
      setFormError('Enter valid numeric latitude (-90 to 90) and longitude (-180 to 180).');
      return;
    }

    if (!draft.assignedRouteId) {
      setFormError('Every customer must be assigned to a route (and salesman).');
      return;
    }

    const qty = Math.max(0, Math.round(Number(draft.expectedBottles) || 0));

    const ok = await onSaveCustomer(
      {
        originalCustomerId: cleanId,
        name: draft.name.trim(),
        phone: draft.phone.trim(),
        address: draft.address.trim(),
        area: draft.area.trim() || 'Islamabad',
        latitude: lat,
        longitude: lng,
        googleMapsUrl: draft.googleMapsUrl.trim() || undefined,
        assignedRouteId: draft.assignedRouteId,
        deliveryDays: draft.deliveryDays.length > 0 ? draft.deliveryDays : ['Mon', 'Wed', 'Fri'],
        expectedBottles: qty,
        active: draft.active,
      },
      draft.id
    );

    if (ok) {
      setDraft(null);
      setFeedback(`Saved customer ${cleanId}.`);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setFeedback(null);

    if (dataset.routes.length === 0) {
      setFeedback('Create at least one route with a salesman before importing customers.');
      return;
    }

    try {
      const result = await parseCustomerSpreadsheet(file);
      const existingIds = new Set(dataset.customers.map((c) => c.originalCustomerId.toUpperCase()));
      const existingMatches = result.rows.filter((r) =>
        existingIds.has(r.originalCustomerId.toUpperCase())
      ).length;

      setImportPreview({
        fileName: file.name,
        rows: result.rows,
        skipped: result.skipped,
        duplicateIdsInFile: result.duplicateIdsInFile,
        existingMatches,
      });
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to parse spreadsheet.');
    }
  };

  const confirmImport = async () => {
    if (!importPreview) return;
    const stats = await onImportCustomers(importPreview.rows);
    setImportPreview(null);
    if (stats) {
      setFeedback(
        `Import complete: ${stats.inserted} new customer(s) added, ${stats.updated} existing customer(s) updated in Supabase.`
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#10231C]">
            Customers
          </h1>
          <p className="mt-1 text-sm text-[#485B52] tabular-nums">
            {dataset.customers.length} total · {dataset.customers.filter((c) => c.active).length} active · Original IDs preserved on import
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => exportCustomersToExcel(filtered, dataset.routes)}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3.5 text-sm font-medium text-[#10231C] whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>Export Excel</span>
          </button>

          {isAdmin && (
            <>
              <button
                type="button"
                onClick={downloadCustomerImportTemplate}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3.5 text-sm font-medium text-[#10231C] whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Template</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg border border-[#115E43] bg-white hover:bg-[#F2F7F4] px-3.5 text-sm font-medium text-[#115E43] whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" />
                <span>Import CSV / Excel</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={handleFileChange}
              />
              <button
                type="button"
                onClick={openNew}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-4 text-sm font-medium text-white whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>Add Customer</span>
              </button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#B7DEC9] bg-[#F2F7F4] px-4 py-3 text-sm text-[#0E3B2E]">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium underline whitespace-nowrap"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667970]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ID, name, phone, area..."
            className="w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white pl-9 pr-3 text-sm text-[#10231C]"
          />
        </div>
        <select
          value={routeFilter}
          onChange={(e) => setRouteFilter(e.target.value)}
          className="min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
          aria-label="Filter by route"
        >
          <option value="all">All routes</option>
          {dataset.routes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.routeCode} — {r.name}
            </option>
          ))}
        </select>
        <select
          value={dayFilter}
          onChange={(e) => setDayFilter(e.target.value)}
          className="min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
          aria-label="Filter by delivery day"
        >
          <option value="all">All delivery days</option>
          {ALL_DAYS.map((day) => (
            <option key={day} value={day}>
              {day}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
          className="min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
          aria-label="Filter by active status"
        >
          <option value="all">All statuses</option>
          <option value="active">Active only</option>
          <option value="inactive">Inactive only</option>
        </select>
      </div>

      {/* Customer Table */}
      <div className="rounded-xl border border-[#DCE4DE] bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm min-w-[820px]">
            <thead>
              <tr className="border-b border-[#DCE4DE] bg-[#F9FBFA] text-xs font-medium text-[#485B52]">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Area &amp; Route</th>
                <th className="py-3 px-4">Days</th>
                <th className="py-3 px-4 text-right">Bottles</th>
                <th className="py-3 px-4">Coordinates</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EDE8]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-[#667970]">
                    No customers match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((c) => {
                  const route = c.assignedRouteId ? routeMap.get(c.assignedRouteId) : undefined;
                  const hasCoords = isValidCoordinate(c.latitude, c.longitude);
                  const mapsUrl = buildGoogleMapsDirectionsUrl({
                    latitude: c.latitude,
                    longitude: c.longitude,
                    googleMapsUrl: c.googleMapsUrl,
                    address: c.address,
                    area: c.area,
                  });

                  return (
                    <tr key={c.id} className="hover:bg-[#F9FBFA]">
                      <td className="py-3 px-4 font-mono text-xs font-medium text-[#115E43] whitespace-nowrap">
                        {c.originalCustomerId}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#10231C]">{c.name}</p>
                        <p className="text-xs text-[#667970] truncate max-w-[260px]">{c.address}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="text-sm text-[#10231C]">{c.area}</p>
                        <p className="text-xs text-[#667970]">
                          {route
                            ? `${route.routeCode} · ${employeeMap.get(route.defaultDriverId || '')?.fullName || route.name}`
                            : 'Needs route'}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#485B52] whitespace-nowrap">
                        {c.deliveryDays.join(', ')}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-sm text-[#10231C] tabular-nums">
                        {c.expectedBottles}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-[#485B52] whitespace-nowrap tabular-nums">
                        {hasCoords ? `${c.latitude!.toFixed(4)}, ${c.longitude!.toFixed(4)}` : 'Missing'}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                        <span className={c.active ? 'text-[#0D7A53]' : 'text-[#667970]'}>
                          {c.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <a
                            href={sanitizePhoneForTel(c.phone)}
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] text-[#10231C]"
                            title={`Call ${c.phone}`}
                            aria-label={`Call ${c.name}`}
                          >
                            <Phone className="h-4 w-4" />
                          </a>
                          <a
                            href={mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] text-[#10231C]"
                            title="Open Google Maps directions"
                            aria-label={`Open ${c.name} in Google Maps`}
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(c)}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] text-[#10231C]"
                                title="Edit customer"
                                aria-label={`Edit ${c.name}`}
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onSetCustomerActive(c.id, !c.active)}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] text-[#485B52]"
                                title={c.active ? 'Archive customer (CEO / Owner only)' : 'Restore customer (CEO / Owner only)'}
                                aria-label={c.active ? `Archive ${c.name}` : `Restore ${c.name}`}
                              >
                                {c.active ? (
                                  <Archive className="h-4 w-4" />
                                ) : (
                                  <RotateCcw className="h-4 w-4 text-[#115E43]" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(c)}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#B91C1C]"
                                title="Delete customer (CEO / Owner only)"
                                aria-label={`Delete ${c.name}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Customer Modal */}
      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 overflow-y-auto">
          <form
            onSubmit={handleSave}
            className="w-full max-w-xl rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl my-auto space-y-4"
          >
            <div className="flex items-start justify-between gap-4">
              <h3 className="font-display text-lg font-semibold text-[#10231C]">
                {draft.id ? 'Edit Customer' : 'Add Customer'}
              </h3>
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#667970] hover:bg-[#F2F7F4]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-sm text-[#991B1B]">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Original Customer ID</label>
                <input
                  required
                  value={draft.originalCustomerId}
                  onChange={(e) => setDraft({ ...draft, originalCustomerId: e.target.value })}
                  placeholder="EV-1050"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono text-[#10231C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Customer Name</label>
                <input
                  required
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Ahmed Traders"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Phone Number</label>
                <input
                  required
                  value={draft.phone}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  placeholder="03005110001"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono text-[#10231C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Area / Sector</label>
                <input
                  required
                  value={draft.area}
                  onChange={(e) => setDraft({ ...draft, area: e.target.value })}
                  placeholder="G-11 Islamabad"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#485B52]">Street Address</label>
                <input
                  required
                  value={draft.address}
                  onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                  placeholder="Plaza 14, Street 42, G-11 Markaz, Islamabad"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#485B52]">
                  Paste Google Maps Link (auto-fills Latitude &amp; Longitude)
                </label>
                <input
                  type="text"
                  value={draft.googleMapsUrl}
                  onChange={(e) => handleMapsLinkChange(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    if (pasted) {
                      e.preventDefault();
                      handleMapsLinkChange(pasted);
                    }
                  }}
                  placeholder="https://www.google.com/maps/place/.../@33.6682,72.9994,17z or 33.6682, 72.9994"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-[#F5F8F6] focus:bg-white focus:border-[#115E43] px-3 text-sm text-[#10231C]"
                />
                {coordsNotice && (
                  <p
                    className={`mt-1.5 text-xs font-medium ${
                      coordsNotice.tone === 'ok' ? 'text-[#0D7A53]' : 'text-[#B45309]'
                    }`}
                  >
                    {coordsNotice.text}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Latitude</label>
                <input
                  type="number"
                  step="any"
                  value={draft.latitude}
                  onChange={(e) => setDraft({ ...draft, latitude: e.target.value })}
                  placeholder="33.6682"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono text-[#10231C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Longitude</label>
                <input
                  type="number"
                  step="any"
                  value={draft.longitude}
                  onChange={(e) => setDraft({ ...draft, longitude: e.target.value })}
                  placeholder="72.9994"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono text-[#10231C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Assigned Route (required)</label>
                <select
                  required
                  value={draft.assignedRouteId}
                  onChange={(e) => {
                    setDraft({ ...draft, assignedRouteId: e.target.value });
                    setFormError(null);
                  }}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                >
                  {dataset.routes.length === 0 ? (
                    <option value="">Create a route first</option>
                  ) : (
                    dataset.routes.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.routeCode} — {r.name} ({employeeMap.get(r.defaultDriverId || '')?.fullName || 'No salesman'})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Expected Bottles</label>
                <input
                  type="number"
                  min={0}
                  value={draft.expectedBottles}
                  onChange={(e) => setDraft({ ...draft, expectedBottles: e.target.value })}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono text-[#10231C]"
                />
              </div>
              <div className="sm:col-span-2">
                <span className="block text-xs font-medium text-[#485B52]">Delivery Days</span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {ALL_DAYS.map((day) => {
                    const active = draft.deliveryDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDraftDay(day)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-medium border transition-colors ${
                          active
                            ? 'border-[#115E43] bg-[#115E43] text-white'
                            : 'border-[#DCE4DE] bg-white text-[#485B52] hover:bg-[#F2F7F4]'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="sm:col-span-2 flex items-center gap-2">
                <input
                  id="cust-active"
                  type="checkbox"
                  checked={draft.active}
                  onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
                  className="h-4 w-4 accent-[#115E43]"
                />
                <label htmlFor="cust-active" className="text-sm text-[#10231C]">
                  Active customer
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#E7EDE8]">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="min-h-[42px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[42px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-5 text-sm font-medium text-white"
              >
                Save Customer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Import Preview Modal */}
      {importPreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl space-y-4">
            <h3 className="font-display text-lg font-semibold text-[#10231C]">
              Review Customer Import
            </h3>
            <p className="text-sm text-[#485B52]">
              File: <strong className="text-[#10231C]">{importPreview.fileName}</strong>
            </p>
            <div className="grid grid-cols-2 gap-3 text-sm border-y border-[#E7EDE8] py-4 tabular-nums">
              <div>
                <p className="text-xs text-[#667970]">New customers</p>
                <p className="font-display text-xl font-bold text-[#0D7A53]">
                  {importPreview.rows.length - importPreview.existingMatches}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#667970]">Existing matches (update)</p>
                <p className="font-display text-xl font-bold text-[#10231C]">
                  {importPreview.existingMatches}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#667970]">Skipped (missing ID)</p>
                <p className="font-medium text-[#485B52]">{importPreview.skipped}</p>
              </div>
              <div>
                <p className="text-xs text-[#667970]">Duplicate IDs merged</p>
                <p className="font-medium text-[#B45309]">
                  {importPreview.duplicateIdsInFile.length}
                </p>
              </div>
            </div>
            <p className="text-xs text-[#667970]">
              Customers are matched strictly by Original Customer ID so re-importing spreadsheets never creates duplicates.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="min-h-[42px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmImport}
                disabled={importPreview.rows.length === 0}
                className="min-h-[42px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-5 text-sm font-medium text-white disabled:opacity-50"
              >
                Confirm Import
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CEO / Owner Delete Customer Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.name || 'customer'}?`}
        description="CEO / Owner action: this permanently deletes the customer profile and removes them from their route stop sequence. If you might serve them again later, Archive them instead."
        confirmLabel="Delete Permanently"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteCustomer(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
