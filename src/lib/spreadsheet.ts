import * as XLSX from 'xlsx';
import type { Customer, DayOfWeek, DeliveryRoute } from '../types/domain';
import { ALL_DAYS } from '../types/domain';
import { isValidCoordinate, sanitizeSpreadsheetCell } from './urlSafety';

export interface ParsedCustomerImportRow {
  originalCustomerId: string;
  name: string;
  phone: string;
  address: string;
  area: string;
  latitude: number | null;
  longitude: number | null;
  googleMapsUrl?: string;
  deliveryDays: DayOfWeek[];
  expectedBottles: number;
  active: boolean;
  routeCode?: string;
}

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseDays(raw: unknown): DayOfWeek[] {
  const str = String(raw ?? '').trim();
  if (!str) return ['Mon', 'Wed', 'Fri'];
  const tokens = str
    .split(/[,;/\s]+/)
    .map((t) => t.trim().toLowerCase().slice(0, 3))
    .filter(Boolean);
  const matched = ALL_DAYS.filter((day) => tokens.includes(day.toLowerCase()));
  return matched.length > 0 ? matched : ['Mon', 'Wed', 'Fri'];
}

function parseBoolean(raw: unknown): boolean {
  const str = String(raw ?? 'true').trim().toLowerCase();
  if (['false', '0', 'no', 'inactive', 'off'].includes(str)) return false;
  return true;
}

function parseCoord(raw: unknown, min: number, max: number): number | null {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return Number(num.toFixed(6));
}

export async function parseCustomerSpreadsheet(file: File): Promise<{
  rows: ParsedCustomerImportRow[];
  skipped: number;
  duplicateIdsInFile: string[];
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('The uploaded file contains no worksheets.');
  }

  const sheet = workbook.Sheets[sheetName];
  const rawObjects = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });

  const seenIds = new Set<string>();
  const duplicateIdsInFile: string[] = [];
  const rows: ParsedCustomerImportRow[] = [];
  let skipped = 0;

  for (const raw of rawObjects) {
    const map: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(raw)) {
      map[normalizeHeader(key)] = val;
    }

    const originalCustomerId = String(
      map.originalcustomerid ||
        map.customerid ||
        map.custid ||
        map.id ||
        map.code ||
        ''
    ).trim();

    if (!originalCustomerId) {
      skipped += 1;
      continue;
    }

    if (seenIds.has(originalCustomerId.toUpperCase())) {
      duplicateIdsInFile.push(originalCustomerId);
      // Replace earlier entry in file with latest row to avoid duplicate records
      const idx = rows.findIndex(
        (r) => r.originalCustomerId.toUpperCase() === originalCustomerId.toUpperCase()
      );
      if (idx !== -1) rows.splice(idx, 1);
    }
    seenIds.add(originalCustomerId.toUpperCase());

    const lat = parseCoord(map.latitude || map.lat, -90, 90);
    const lng = parseCoord(map.longitude || map.lng || map.lon, -180, 180);
    const expectedRaw = Number(map.expectedbottles || map.bottles || map.qty || 1);
    const expectedBottles = Number.isFinite(expectedRaw) && expectedRaw >= 0 ? Math.round(expectedRaw) : 1;

    rows.push({
      originalCustomerId,
      name: String(map.customername || map.name || 'Unnamed Customer').trim(),
      phone: String(map.phone || map.phonenumber || map.mobile || map.contact || '').trim(),
      address: String(map.address || map.location || '').trim(),
      area: String(map.area || map.sector || map.city || 'Islamabad').trim(),
      latitude: isValidCoordinate(lat, lng) ? lat : null,
      longitude: isValidCoordinate(lat, lng) ? lng : null,
      googleMapsUrl: String(map.googlemapsurl || map.mapsurl || map.maplink || '').trim() || undefined,
      deliveryDays: parseDays(map.deliverydays || map.days),
      expectedBottles,
      active: parseBoolean(map.active ?? map.status ?? 'active'),
      routeCode: String(map.routecode || map.route || '').trim() || undefined,
    });
  }

  return { rows, skipped, duplicateIdsInFile };
}

export function exportCustomersToExcel(customers: Customer[], routes: DeliveryRoute[]): void {
  const routeMap = new Map(routes.map((r) => [r.id, r]));
  const rows = customers.map((c) => {
    const route = c.assignedRouteId ? routeMap.get(c.assignedRouteId) : undefined;
    return {
      'Original Customer ID': sanitizeSpreadsheetCell(c.originalCustomerId),
      'Customer Name': sanitizeSpreadsheetCell(c.name),
      Phone: sanitizeSpreadsheetCell(c.phone),
      Address: sanitizeSpreadsheetCell(c.address),
      'Area / Sector': sanitizeSpreadsheetCell(c.area),
      Latitude: c.latitude ?? '',
      Longitude: c.longitude ?? '',
      'Google Maps Link': sanitizeSpreadsheetCell(c.googleMapsUrl ?? ''),
      'Assigned Route': sanitizeSpreadsheetCell(route ? `${route.routeCode} - ${route.name}` : ''),
      'Delivery Days': sanitizeSpreadsheetCell(c.deliveryDays.join(', ')),
      'Expected Bottles': c.expectedBottles,
      Status: c.active ? 'Active' : 'Inactive',
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Everpure Customers');
  XLSX.writeFile(wb, `everpure-customers-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function downloadCustomerImportTemplate(): void {
  const sample = [
    {
      original_customer_id: 'EV-2001',
      name: 'Margalla Traders',
      phone: '03005119999',
      address: 'Plaza 5, G-10 Markaz, Islamabad',
      area: 'G-10 Islamabad',
      latitude: 33.6791,
      longitude: 73.0148,
      delivery_days: 'Mon, Wed, Fri',
      expected_bottles: 10,
      active: 'true',
      route_code: 'ISB-G11',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template');
  XLSX.writeFile(wb, 'everpure-customer-import-template.xlsx');
}
