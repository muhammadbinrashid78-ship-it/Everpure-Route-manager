import type { Employee } from '../types/domain';

/**
 * Distinct, high-contrast, colorblind-friendly colors assigned deterministically
 * to each salesman across both the Customer Map pins and Dashboard completion bars.
 */
const SALESMAN_PALETTE = [
  '#0E6B47', // Deep Everpure Green
  '#2563EB', // Royal Blue
  '#D97706', // Amber Orange
  '#7C3AED', // Vivid Violet
  '#DC2626', // Crimson Red
  '#0891B2', // Ocean Cyan
  '#BE185D', // Deep Rose
  '#4F46E5', // Indigo
  '#65A30D', // Olive Lime
  '#B45309', // Burnt Ochre
  '#0F766E', // Dark Teal
  '#9333EA', // Rich Purple
];

export function buildSalesmanColorMap(employees: Employee[]): Map<string, string> {
  const salesmen = employees
    .filter((e) => e.role === 'driver')
    .slice()
    .sort((a, b) => a.fullName.localeCompare(b.fullName) || a.id.localeCompare(b.id));

  const map = new Map<string, string>();
  salesmen.forEach((s, index) => {
    map.set(s.id, SALESMAN_PALETTE[index % SALESMAN_PALETTE.length]);
  });
  return map;
}

export function getSalesmanColor(
  colorMap: Map<string, string>,
  salesmanId: string | null | undefined
): string {
  if (!salesmanId) return '#6B7280';
  return colorMap.get(salesmanId) || '#0E6B47';
}
