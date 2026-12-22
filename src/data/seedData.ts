import type { EverpureDataset } from '../types/domain';
import { getTodayIsoDate } from '../lib/urlSafety';

/**
 * Starts with a completely empty workspace so the company adds its own
 * salesmen/employees, vehicles, customers, and routes directly.
 */
export function createInitialSeedDataset(): EverpureDataset {
  return {
    serviceDate: getTodayIsoDate(),
    employees: [],
    vehicles: [],
    routes: [],
    routeStops: [],
    customers: [],
    dailyAssignments: [],
    dailyStops: [],
  };
}
