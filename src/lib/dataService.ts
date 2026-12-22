import type {
  Customer,
  DeliveryRoute,
  DeliveryStatus,
  Employee,
  EverpureDataset,
  Vehicle,
  VehicleStatus,
} from '../types/domain';
import type { ParsedCustomerImportRow } from './spreadsheet';
import { getAuthToken } from './authApi';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';
import { getTodayIsoDate } from './urlSafety';

function requireToken(): string {
  const token = getAuthToken();
  if (!token) {
    throw new Error('Authentication required. Please sign in again.');
  }
  return token;
}

function mapSupabaseError(message: string): string {
  if (/Could not find the function public\.everpure_/i.test(message)) {
    return 'Run supabase/migrations/everpure_complete_setup.sql in your Supabase SQL Editor first.';
  }
  return message || 'Database request failed.';
}

async function callDataRpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase is not connected.');
  }
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase client is unavailable.');
  }
  const { data, error } = await supabase.rpc(name, {
    p_token: requireToken(),
    ...args,
  });
  if (error) {
    throw new Error(mapSupabaseError(error.message));
  }
  return data as T;
}

export async function fetchDataset(serviceDate = getTodayIsoDate()): Promise<EverpureDataset> {
  const data = await callDataRpc<EverpureDataset>('everpure_fetch_dataset', {
    p_service_date: serviceDate,
  });
  return {
    serviceDate: data?.serviceDate || serviceDate,
    employees: data?.employees || [],
    vehicles: data?.vehicles || [],
    routes: data?.routes || [],
    routeStops: data?.routeStops || [],
    customers: data?.customers || [],
    dailyAssignments: data?.dailyAssignments || [],
    dailyStops: data?.dailyStops || [],
  };
}

// Employees
export async function saveEmployee(payload: Omit<Employee, 'id'>, existingId?: string): Promise<void> {
  await callDataRpc('everpure_save_employee', {
    p_id: existingId ?? null,
    p_data: payload,
  });
}

export async function archiveEmployee(
  employeeId: string,
  active: boolean,
  reassignRoutesToId: string | null
): Promise<void> {
  await callDataRpc('everpure_archive_employee', {
    p_employee_id: employeeId,
    p_active: active,
    p_reassign_to_id: reassignRoutesToId,
  });
}

export async function deleteEmployee(
  employeeId: string,
  reassignRoutesToId: string | null
): Promise<void> {
  await callDataRpc('everpure_delete_employee', {
    p_employee_id: employeeId,
    p_reassign_to_id: reassignRoutesToId,
  });
}

// Vehicles
export async function saveVehicle(payload: Omit<Vehicle, 'id'>, existingId?: string): Promise<void> {
  await callDataRpc('everpure_save_vehicle', {
    p_id: existingId ?? null,
    p_data: payload,
  });
}

export async function setVehicleStatus(vehicleId: string, status: VehicleStatus): Promise<void> {
  await callDataRpc('everpure_set_vehicle_status', {
    p_vehicle_id: vehicleId,
    p_status: status,
  });
}

export async function deleteVehicle(vehicleId: string): Promise<void> {
  await callDataRpc('everpure_delete_vehicle', { p_vehicle_id: vehicleId });
}

// Routes & Stop Order
export async function saveRoute(
  payload: Omit<DeliveryRoute, 'id' | 'sequenceVersion'>,
  existingId?: string
): Promise<void> {
  await callDataRpc('everpure_save_route', {
    p_id: existingId ?? null,
    p_data: payload,
  });
}

export async function reorderRouteStops(routeId: string, orderedCustomerIds: string[]): Promise<void> {
  await callDataRpc('everpure_reorder_route_stops', {
    p_route_id: routeId,
    p_customer_ids: orderedCustomerIds,
  });
}

export async function moveCustomerToRoute(
  customerId: string,
  fromRouteId: string,
  toRouteId: string
): Promise<void> {
  await callDataRpc('everpure_move_customer_to_route', {
    p_customer_id: customerId,
    p_from_route_id: fromRouteId,
    p_to_route_id: toRouteId,
  });
}

export async function toggleRouteActive(
  routeId: string,
  active: boolean,
  moveCustomersToRouteId: string | null
): Promise<void> {
  await callDataRpc('everpure_toggle_route_active', {
    p_route_id: routeId,
    p_active: active,
    p_move_customers_to_route_id: moveCustomersToRouteId,
  });
}

export async function deleteRoute(
  routeId: string,
  moveCustomersToRouteId: string | null
): Promise<void> {
  await callDataRpc('everpure_delete_route', {
    p_route_id: routeId,
    p_move_customers_to_route_id: moveCustomersToRouteId,
  });
}

// Customers
export async function saveCustomer(payload: Omit<Customer, 'id'>, existingId?: string): Promise<void> {
  await callDataRpc('everpure_save_customer', {
    p_id: existingId ?? null,
    p_data: payload,
  });
}

export async function updateCustomerCoords(
  customerId: string,
  lat: number,
  lng: number
): Promise<void> {
  await callDataRpc('everpure_update_customer_coords', {
    p_customer_id: customerId,
    p_lat: lat,
    p_lng: lng,
  });
}

export async function setCustomerActive(customerId: string, active: boolean): Promise<void> {
  await callDataRpc('everpure_set_customer_active', {
    p_customer_id: customerId,
    p_active: active,
  });
}

export async function deleteCustomer(customerId: string): Promise<void> {
  await callDataRpc('everpure_delete_customer', { p_customer_id: customerId });
}

export async function bulkUpsertCustomers(
  rows: ParsedCustomerImportRow[]
): Promise<{ inserted: number; updated: number }> {
  const data = await callDataRpc<{ inserted: number; updated: number }>(
    'everpure_bulk_upsert_customers',
    { p_rows: rows }
  );
  return {
    inserted: Number(data?.inserted || 0),
    updated: Number(data?.updated || 0),
  };
}

// Daily Operations & Driver Execution
export async function createDailyTrip(
  routeId: string,
  vehicleId: string | null,
  driverId: string | null,
  helperId: string | null,
  serviceDate = getTodayIsoDate()
): Promise<void> {
  await callDataRpc('everpure_create_daily_trip', {
    p_route_id: routeId,
    p_vehicle_id: vehicleId,
    p_driver_id: driverId,
    p_helper_id: helperId,
    p_service_date: serviceDate,
  });
}

export async function generateTodayAssignments(
  weekday: string,
  serviceDate = getTodayIsoDate()
): Promise<{ created: number }> {
  const data = await callDataRpc<{ created: number }>('everpure_generate_today_assignments', {
    p_service_date: serviceDate,
    p_weekday: weekday,
  });
  return { created: Number(data?.created || 0) };
}

export async function reassignAssignment(
  assignmentId: string,
  updates: { driverId: string | null; helperId: string | null; vehicleId: string | null }
): Promise<void> {
  await callDataRpc('everpure_reassign_assignment', {
    p_assignment_id: assignmentId,
    p_driver_id: updates.driverId,
    p_helper_id: updates.helperId,
    p_vehicle_id: updates.vehicleId,
  });
}

export async function assignRouteSalesman(
  routeId: string,
  salesmanId: string,
  serviceDate = getTodayIsoDate()
): Promise<void> {
  await callDataRpc('everpure_assign_route_salesman', {
    p_route_id: routeId,
    p_salesman_id: salesmanId,
    p_service_date: serviceDate,
  });
}

export async function authorizeStopSkip(stopId: string): Promise<void> {
  await callDataRpc('everpure_authorize_stop_skip', { p_stop_id: stopId });
}

export async function closeDailyRoute(assignmentId: string): Promise<void> {
  await callDataRpc('everpure_close_daily_route', { p_assignment_id: assignmentId });
}

export async function closeServiceDay(serviceDate = getTodayIsoDate()): Promise<void> {
  await callDataRpc('everpure_close_service_day', { p_service_date: serviceDate });
}

export async function startRoute(assignmentId: string): Promise<void> {
  await callDataRpc('everpure_start_route', { p_assignment_id: assignmentId });
}

export async function recordStopOutcome(params: {
  stopId: string;
  status: DeliveryStatus;
  deliveredBottles: number;
  reason?: string;
  mutationId: string;
  expectedSequenceVersion: number;
}): Promise<{
  result: 'synced' | 'duplicate_ignored' | 'conflict_sequence_changed' | 'not_found';
  message?: string;
}> {
  const data = await callDataRpc<{ result?: string; server_sequence_version?: number }>(
    'everpure_record_stop_outcome',
    {
      p_stop_id: params.stopId,
      p_status: params.status,
      p_delivered_bottles: params.deliveredBottles,
      p_reason: params.reason || null,
      p_mutation_id: params.mutationId,
      p_expected_sequence_version: params.expectedSequenceVersion,
    }
  );
  const res = (data?.result || 'synced') as
    | 'synced'
    | 'duplicate_ignored'
    | 'conflict_sequence_changed'
    | 'not_found';
  if (res === 'conflict_sequence_changed') {
    return {
      result: res,
      message: `Route sequence was updated by CEO (v${data?.server_sequence_version}). Refreshing route order.`,
    };
  }
  return { result: res };
}

export async function undoStopOutcome(stopId: string): Promise<void> {
  await callDataRpc('everpure_undo_stop_outcome', { p_stop_id: stopId });
}

// Workspace Restore (direct into Supabase)
export async function restoreWorkspaceBackupInSupabase(dataset: EverpureDataset): Promise<void> {
  await callDataRpc('everpure_restore_workspace_backup', { p_dataset: dataset });
}
