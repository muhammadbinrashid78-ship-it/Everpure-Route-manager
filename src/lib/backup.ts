import type { EverpureDataset } from '../types/domain';
import { getTodayIsoDate } from './urlSafety';

interface WorkspaceBackupPayload {
  app: 'everpure-route-manager';
  schemaVersion: number;
  exportedAt: string;
  dataset: EverpureDataset;
}

export interface ParsedWorkspaceBackup {
  dataset: EverpureDataset;
  exportedAt?: string;
  counts: {
    employees: number;
    vehicles: number;
    routes: number;
    routeStops: number;
    customers: number;
    dailyAssignments: number;
  };
}

export function exportWorkspaceBackup(dataset: EverpureDataset): void {
  const payload: WorkspaceBackupPayload = {
    app: 'everpure-route-manager',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    dataset,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `everpure-backup-${getTodayIsoDate()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function parseWorkspaceBackup(file: File): Promise<ParsedWorkspaceBackup> {
  const text = await file.text();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }

  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file format is invalid.');
  }

  const obj = raw as Record<string, unknown>;
  const candidate =
    obj.dataset && typeof obj.dataset === 'object'
      ? (obj.dataset as Record<string, unknown>)
      : obj;

  const requiredArrays = [
    'employees',
    'vehicles',
    'routes',
    'routeStops',
    'customers',
    'dailyAssignments',
    'dailyStops',
  ] as const;

  for (const key of requiredArrays) {
    if (!Array.isArray(candidate[key])) {
      throw new Error(`Backup file is missing required "${key}" list.`);
    }
  }

  const dataset: EverpureDataset = {
    serviceDate:
      typeof candidate.serviceDate === 'string' && candidate.serviceDate.trim()
        ? candidate.serviceDate
        : getTodayIsoDate(),
    employees: candidate.employees as EverpureDataset['employees'],
    vehicles: candidate.vehicles as EverpureDataset['vehicles'],
    routes: candidate.routes as EverpureDataset['routes'],
    routeStops: candidate.routeStops as EverpureDataset['routeStops'],
    customers: candidate.customers as EverpureDataset['customers'],
    dailyAssignments: candidate.dailyAssignments as EverpureDataset['dailyAssignments'],
    dailyStops: candidate.dailyStops as EverpureDataset['dailyStops'],
  };

  return {
    dataset,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : undefined,
    counts: {
      employees: dataset.employees.length,
      vehicles: dataset.vehicles.length,
      routes: dataset.routes.length,
      routeStops: dataset.routeStops.length,
      customers: dataset.customers.length,
      dailyAssignments: dataset.dailyAssignments.length,
    },
  };
}
