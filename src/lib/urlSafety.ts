/**
 * Safe URL & CSV helpers for phone dialler, free Google Maps directions links,
 * and spreadsheet export protection.
 */

export function sanitizePhoneForTel(phone: string): string {
  const cleaned = phone.replace(/[^\d+]/g, '');
  return cleaned ? `tel:${cleaned}` : '#';
}

export function isValidCoordinate(lat: number | null | undefined, lng: number | null | undefined): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function isSafeHttpUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Generates a free standard Google Maps directions URL using saved coordinates
 * (or fallback address query). Never calls paid Google Maps APIs.
 */
export function buildGoogleMapsDirectionsUrl(params: {
  latitude: number | null;
  longitude: number | null;
  googleMapsUrl?: string;
  address?: string;
  area?: string;
}): string {
  if (isValidCoordinate(params.latitude, params.longitude)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${params.latitude},${params.longitude}`;
  }
  if (isSafeHttpUrl(params.googleMapsUrl)) {
    return params.googleMapsUrl!.trim();
  }
  const query = [params.address, params.area, 'Pakistan'].filter(Boolean).join(', ');
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query || 'Islamabad, Pakistan')}`;
}

/**
 * Formats a phone number (including Pakistan 03xx local format) into a safe
 * zero-cost wa.me WhatsApp deep link with an optional pre-filled message.
 */
export function buildWhatsAppUrl(phone: string, message?: string): string | null {
  let digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.startsWith('0') && digits.length >= 10 && digits.length <= 11) {
    digits = `92${digits.slice(1)}`;
  } else if (digits.startsWith('3') && digits.length === 10) {
    digits = `92${digits}`;
  }
  if (digits.length < 10 || digits.length > 15) return null;
  const base = `https://wa.me/${digits}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

/**
 * Client-side parser to extract latitude & longitude from pasted Google Maps URLs
 * or raw "lat, lng" coordinate pairs. Never calls paid APIs.
 */
export function extractCoordinatesFromGoogleMapsUrl(
  raw: string
): { latitude: number; longitude: number } | null {
  const input = raw.trim();
  if (!input) return null;

  const normalize = (latStr: string, lngStr: string) => {
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!isValidCoordinate(lat, lng)) return null;
    return {
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6)),
    };
  };

  // 1. Direct "lat, lng" pair
  const rawPair = input.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
  if (rawPair) return normalize(rawPair[1], rawPair[2]);

  // Decode URI components safely so %2C etc. parse properly
  let decoded = input;
  try {
    decoded = decodeURIComponent(input);
  } catch {
    decoded = input;
  }

  // 2. Pin coordinates (!3dLAT!4dLNG) — more accurate than viewport @center
  const pinMatch = decoded.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  if (pinMatch) return normalize(pinMatch[1], pinMatch[2]);

  // 3. Query params: q=, query=, ll=, center=, destination=
  const paramMatch = decoded.match(
    /[?&](?:q|query|ll|center|destination)=(?:loc:)?(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i
  );
  if (paramMatch) return normalize(paramMatch[1], paramMatch[2]);

  // 4. Viewport / place path (@lat,lng)
  const atMatch = decoded.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
  if (atMatch) return normalize(atMatch[1], atMatch[2]);

  // 5. Path coordinates like /search/lat,lng or /place/lat,lng
  const pathMatch = decoded.match(
    /\/(?:place|search|dir)\/[^/]*?(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/i
  );
  if (pathMatch) return normalize(pathMatch[1], pathMatch[2]);

  return null;
}

/**
 * Neutralize formula injection characters when exporting CSV/XLSX cells.
 */
export function sanitizeSpreadsheetCell(value: unknown): string {
  const str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function getTodayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getTodayWeekdayShort(): 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun' {
  const map: Array<'Sun' | 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat'> = [
    'Sun',
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
  ];
  return map[new Date().getDay()];
}

export function generateMutationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `mut-${crypto.randomUUID()}`;
  }
  return `mut-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
