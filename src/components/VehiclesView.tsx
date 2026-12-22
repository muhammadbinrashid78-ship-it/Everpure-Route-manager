import React, { useState } from 'react';
import { AlertTriangle, Archive, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { EverpureDataset, UserRole, Vehicle, VehicleStatus } from '../types/domain';
import { ConfirmDialog } from './ConfirmDialog';

interface VehiclesViewProps {
  dataset: EverpureDataset;
  role: UserRole;
  onSaveVehicle: (vehicle: Omit<Vehicle, 'id'>, existingId?: string) => Promise<boolean>;
  onSetVehicleStatus: (vehicleId: string, status: VehicleStatus) => void;
  onDeleteVehicle: (vehicleId: string) => void;
}

interface VehicleDraft {
  id?: string;
  name: string;
  registrationNo: string;
  capacityBottles: string;
  defaultDriverId: string;
  defaultHelperId: string;
  status: VehicleStatus;
  notes: string;
}

export const VehiclesView: React.FC<VehiclesViewProps> = ({
  dataset,
  role,
  onSaveVehicle,
  onSetVehicleStatus,
  onDeleteVehicle,
}) => {
  const isAdmin = role === 'admin';
  const [draft, setDraft] = useState<VehicleDraft | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Vehicle | null>(null);

  const employeeMap = new Map(dataset.employees.map((e) => [e.id, e]));
  const routeMap = new Map(dataset.routes.map((r) => [r.id, r]));
  const drivers = dataset.employees.filter((e) => e.active && e.role === 'driver');
  const helpers = dataset.employees.filter((e) => e.active && (e.role === 'helper' || e.role === 'driver'));

  const totalCapacityPerTrip = dataset.vehicles
    .filter((v) => v.status === 'active')
    .reduce((sum, v) => sum + v.capacityBottles, 0);

  const openNew = () => {
    setDraft({
      name: '',
      registrationNo: '',
      capacityBottles: '100',
      defaultDriverId: '',
      defaultHelperId: '',
      status: 'active',
      notes: '',
    });
  };

  const openEdit = (v: Vehicle) => {
    setDraft({
      id: v.id,
      name: v.name,
      registrationNo: v.registrationNo || '',
      capacityBottles: String(v.capacityBottles),
      defaultDriverId: v.defaultDriverId || '',
      defaultHelperId: v.defaultHelperId || '',
      status: v.status,
      notes: v.notes || '',
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const ok = await onSaveVehicle(
      {
        name: draft.name.trim(),
        registrationNo: draft.registrationNo.trim() || undefined,
        capacityBottles: Math.max(1, Math.round(Number(draft.capacityBottles) || 1)),
        defaultDriverId: draft.defaultDriverId || null,
        defaultHelperId: draft.defaultHelperId || null,
        status: draft.status,
        notes: draft.notes.trim() || undefined,
      },
      draft.id
    );
    if (ok) {
      setDraft(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#10231C]">
            Vehicles &amp; Capacity
          </h1>
          <p className="mt-1 text-sm text-[#485B52] tabular-nums">
            {dataset.vehicles.length} fleet vehicles · {totalCapacityPerTrip} bottles single-trip combined capacity
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openNew}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-4 text-sm font-medium text-white whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Vehicle</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {dataset.vehicles.map((v) => {
          const assignedTrips = dataset.dailyAssignments.filter((da) => da.vehicleId === v.id);
          const plannedBottles = assignedTrips.reduce((sum, da) => {
            const stops = dataset.dailyStops.filter((s) => s.assignmentId === da.id);
            return sum + stops.reduce((sSum, st) => sSum + st.expectedBottles, 0);
          }, 0);
          const overCapacity = plannedBottles > v.capacityBottles;
          const tripsRecommended = Math.max(1, Math.ceil(plannedBottles / v.capacityBottles));
          const loadPct = v.capacityBottles > 0 ? Math.min(100, Math.round((plannedBottles / v.capacityBottles) * 100)) : 0;

          return (
            <div key={v.id} className="rounded-xl border border-[#DCE4DE] bg-white p-5 flex flex-col">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#10231C]">{v.name}</h2>
                  <p className="text-xs text-[#667970] font-mono mt-0.5">
                    {v.registrationNo || 'No plate recorded'} · {v.status}
                  </p>
                </div>
                {isAdmin && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(v)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] hover:bg-[#F2F7F4] text-[#10231C]"
                      title="Edit vehicle"
                      aria-label={`Edit ${v.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onSetVehicleStatus(v.id, v.status === 'inactive' ? 'active' : 'inactive')
                      }
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] hover:bg-[#F2F7F4] text-[#485B52]"
                      title={
                        v.status === 'inactive'
                          ? 'Restore vehicle (CEO / Owner only)'
                          : 'Archive vehicle (CEO / Owner only)'
                      }
                      aria-label={v.status === 'inactive' ? `Restore ${v.name}` : `Archive ${v.name}`}
                    >
                      {v.status === 'inactive' ? (
                        <RotateCcw className="h-4 w-4 text-[#115E43]" />
                      ) : (
                        <Archive className="h-4 w-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(v)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#B91C1C]"
                      title="Delete vehicle (CEO / Owner only)"
                      aria-label={`Delete ${v.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-4 pt-4 border-t border-[#E7EDE8] space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#667970]">Capacity per trip</span>
                  <span className="font-mono font-semibold text-[#10231C] tabular-nums">
                    {v.capacityBottles} bottles
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#667970]">Today&apos;s planned load</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      overCapacity ? 'text-[#B45309]' : 'text-[#0E3B2E]'
                    }`}
                  >
                    {plannedBottles} bottles
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#E5F1EB]">
                  <div
                    className={`h-full transition-all ${
                      overCapacity ? 'bg-[#D97706]' : 'bg-[#115E43]'
                    }`}
                    style={{ width: `${loadPct}%` }}
                  />
                </div>
              </div>

              {overCapacity && (
                <div className="mt-3 flex items-start gap-2 text-xs font-medium text-[#B45309]">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    Exceeds single-trip limit by {plannedBottles - v.capacityBottles} bottles. Plan {tripsRecommended} trips or replenishment run.
                  </span>
                </div>
              )}

              <dl className="mt-4 space-y-1.5 text-xs text-[#485B52]">
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667970]">Default driver</dt>
                  <dd className="font-medium text-[#10231C]">
                    {v.defaultDriverId ? employeeMap.get(v.defaultDriverId)?.fullName || 'Unassigned' : 'Unassigned'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667970]">Default helper</dt>
                  <dd className="font-medium text-[#10231C]">
                    {v.defaultHelperId ? employeeMap.get(v.defaultHelperId)?.fullName || 'None' : 'None'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#667970]">Assigned today</dt>
                  <dd className="font-medium text-[#10231C] text-right">
                    {assignedTrips.length > 0
                      ? assignedTrips
                          .map((da) => `${routeMap.get(da.routeId)?.routeCode || 'Route'} (T${da.tripNumber})`)
                          .join(', ')
                      : 'Standby'}
                  </dd>
                </div>
              </dl>

              {v.notes && <p className="mt-auto pt-4 text-xs text-[#667970]">{v.notes}</p>}
            </div>
          );
        })}
      </div>

      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-semibold text-[#10231C]">
                {draft.id ? 'Edit Vehicle' : 'Add Vehicle'}
              </h3>
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#667970] hover:bg-[#F2F7F4]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Vehicle Name</label>
                <input
                  required
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="Spare Porter"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#485B52]">Registration No.</label>
                  <input
                    value={draft.registrationNo}
                    onChange={(e) => setDraft({ ...draft, registrationNo: e.target.value })}
                    placeholder="ICT-XXX-123"
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono text-[#10231C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#485B52]">Capacity / Trip</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={draft.capacityBottles}
                    onChange={(e) => setDraft({ ...draft, capacityBottles: e.target.value })}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono text-[#10231C]"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#485B52]">Default Driver</label>
                  <select
                    value={draft.defaultDriverId}
                    onChange={(e) => setDraft({ ...draft, defaultDriverId: e.target.value })}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                  >
                    <option value="">Unassigned</option>
                    {drivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#485B52]">Default Helper</label>
                  <select
                    value={draft.defaultHelperId}
                    onChange={(e) => setDraft({ ...draft, defaultHelperId: e.target.value })}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                  >
                    <option value="">None</option>
                    {helpers.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Status</label>
                <select
                  value={draft.status}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value as VehicleStatus })}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                >
                  <option value="active">Active</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Notes</label>
                <input
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-[#E7EDE8]">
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
                Save Vehicle
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.name || 'vehicle'}?`}
        description="CEO / Owner action: this permanently deletes this vehicle and unlinks it from any routes or today's trips. Customers and routes remain safe."
        confirmLabel="Delete Permanently"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            onDeleteVehicle(deleteTarget.id);
          }
          setDeleteTarget(null);
        }}
      />
    </div>
  );
};
