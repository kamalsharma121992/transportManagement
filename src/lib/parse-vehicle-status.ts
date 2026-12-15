/**
 * RTO / mParivahan-style "Vehicle Search" status screenshots.
 * Pulls registration + fitness / insurance / tax / PUC validity dates.
 */

import { parseCheckpostDate } from '@/lib/parse-checkpost-receipt';

export type ParsedVehicleStatus = {
  vehicle_number: string;
  owner_name: string;
  registering_authority: string;
  vehicle_class: string;
  fuel_type: string;
  emission_norm: string;
  vehicle_status: string;
  registration_date: string;
  fitness_expiry: string;
  insurance_expiry: string;
  tax_expiry: string;
  puc_expiry: string;
  notes: string;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
};

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function compactVehicle(raw: string): string {
  return raw.replace(/[\s\-]/g, '').toUpperCase();
}

function extractField(text: string, patterns: RegExp[]): string {
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) return normalizeWhitespace(m[1]);
  }
  return '';
}

/** 16-Dec-2020 / 14-Dec-2026 / 16/12/2020 */
function parseStatusDate(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const monName = trimmed.match(/^(\d{1,2})[-\/\s.]([A-Za-z]{3,9})[-\/\s.](\d{2,4})$/);
  if (monName) {
    const months: Record<string, string> = {
      jan: '01', january: '01', feb: '02', february: '02', mar: '03', march: '03',
      apr: '04', april: '04', may: '05', jun: '06', june: '06',
      jul: '07', july: '07', aug: '08', august: '08', sep: '09', september: '09',
      oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12',
    };
    const month = months[monName[2].toLowerCase()];
    if (month) {
      const day = monName[1].padStart(2, '0');
      const year = monName[3].length === 2 ? `20${monName[3]}` : monName[3];
      return `${year}-${month}-${day}`;
    }
  }

  const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }

  return parseCheckpostDate(trimmed) || '';
}

export function detectVehicleStatusScreenshot(text: string): boolean {
  return (
    /Vehicle\s+Search/i.test(text)
    || /Fitness\s+Valid\s+Upto/i.test(text)
    || (/Insurance\s+Valid\s+Upto/i.test(text) && /PUCC?\s+Valid\s+Upto/i.test(text))
    || (/Tax\s+Valid\s+Upto/i.test(text) && /Registration\s+Date/i.test(text))
    || /ACTIVE\s*[-–]?\s*COMPLIANT/i.test(text)
    || /Create\s+Virtual\s+RC/i.test(text)
  );
}

export function parseVehicleStatusText(text: string): ParsedVehicleStatus {
  const normalized = text.replace(/\u00a0/g, ' ');

  const vehicle_number = compactVehicle(extractField(normalized, [
    /\b([A-Z]{2}\d{1,2}[A-Z]{1,3}\d{3,4})\b/,
    /Vehicle\s*(?:No\.?|Number)\s*[:：]?\s*([A-Z]{2}\s*\d{1,2}\s*[A-Z]{1,3}\s*\d{1,4})/i,
  ]));

  const owner_name = extractField(normalized, [
    /Owner\s*Name\s*[:：]?\s*([A-Za-z*][A-Za-z*\s.]{2,40}?)(?=\s+Registering|\s+Vehicle\s+Class|\s+Fuel|$)/i,
  ]);

  const registering_authority = extractField(normalized, [
    /Registering\s*Authority\s*[:：]?\s*([A-Za-z0-9,\s]{3,60}?)(?=\s+Vehicle\s+Class|\s+Fuel|\s+Emission|$)/i,
  ]);

  const vehicle_class = extractField(normalized, [
    /Vehicle\s*Class\s*[:：]?\s*([A-Za-z0-9()/\s-]{3,40}?)(?=\s+Fuel|\s+Emission|\s+Vehicle\s+Age|$)/i,
  ]);

  const fuel_type = extractField(normalized, [
    /\b(DIESEL|PETROL|CNG|ELECTRIC|HYBRID)\b/i,
    /Fuel\s*Type\s*[:：]?\s*([A-Z]{3,15})/i,
  ]);

  const emission_norm = extractField(normalized, [
    /(BHARAT\s+STAGE\s*[IVX0-9]+)/i,
    /Emission\s*Norms?\s*[:：]?\s*([A-Za-z0-9\s]{3,30}?)(?=\s+Vehicle\s+Age|\s+Hypothecated|$)/i,
  ]);

  const vehicle_status = extractField(normalized, [
    /Vehicle\s*Status\s*[:：]?\s*(ACTIVE|INACTIVE|SCRAPPED)/i,
    /(ACTIVE\s*[-–]?\s*COMPLIANT)/i,
  ]);

  const registration_date = parseStatusDate(extractField(normalized, [
    /Registration\s*Date\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3,9}[-\/\s.]\d{2,4})/i,
    /Registration\s*Date\s*[:：]?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
  ]));

  const fitness_expiry = parseStatusDate(extractField(normalized, [
    /Fitness\s*Valid\s*Upto\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3,9}[-\/\s.]\d{2,4})/i,
    /Fitness\s*Valid\s*Upto\s*[:：]?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
  ]));

  const insurance_expiry = parseStatusDate(extractField(normalized, [
    /Insurance\s*Valid\s*Upto\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3,9}[-\/\s.]\d{2,4})/i,
    /Insurance\s*Valid\s*Upto\s*[:：]?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
  ]));

  const tax_expiry = parseStatusDate(extractField(normalized, [
    /Tax\s*Valid\s*Upto\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3,9}[-\/\s.]\d{2,4})/i,
    /Tax\s*Valid\s*Upto\s*[:：]?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
  ]));

  const puc_expiry = parseStatusDate(extractField(normalized, [
    /PUCC?\s*Valid\s*Upto\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3,9}[-\/\s.]\d{2,4})/i,
    /PUCC?\s*Valid\s*Upto\s*[:：]?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
    /Pollution\s*Valid\s*Upto\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3,9}[-\/\s.]\d{2,4})/i,
  ]));

  const warnings: string[] = [];
  if (!vehicle_number) warnings.push('Vehicle number not found');
  if (!fitness_expiry && !insurance_expiry && !puc_expiry && !tax_expiry) {
    warnings.push('No validity dates found');
  }
  warnings.push('Chassis / engine are not on this screen — use RC photo for those');

  let score = 0;
  if (vehicle_number) score += 2;
  if (fitness_expiry) score += 1;
  if (insurance_expiry) score += 1;
  if (tax_expiry) score += 1;
  if (puc_expiry) score += 1;
  if (registration_date) score += 1;
  const confidence: ParsedVehicleStatus['confidence'] =
    score >= 5 ? 'high' : score >= 3 ? 'medium' : 'low';

  const notes = [
    'RTO vehicle status snapshot',
    vehicle_status,
    vehicle_class,
    fuel_type,
    emission_norm,
    registering_authority,
    owner_name ? `Owner: ${owner_name}` : '',
    fitness_expiry ? `Fitness till ${fitness_expiry}` : '',
    insurance_expiry ? `Insurance till ${insurance_expiry}` : '',
    tax_expiry ? `Tax till ${tax_expiry}` : '',
    puc_expiry ? `PUC till ${puc_expiry}` : '',
  ].filter(Boolean).join(' · ');

  return {
    vehicle_number,
    owner_name,
    registering_authority,
    vehicle_class,
    fuel_type,
    emission_norm,
    vehicle_status,
    registration_date,
    fitness_expiry,
    insurance_expiry,
    tax_expiry,
    puc_expiry,
    notes,
    confidence,
    warnings,
  };
}

export async function parseVehicleStatusFile(file: File): Promise<ParsedVehicleStatus> {
  if (file.size > 12 * 1024 * 1024) throw new Error('File must be under 12 MB');
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!isImage) {
    // Allow PDF screenshots too via OCR of rendered page — reuse image OCR path after pdf text fail
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (!isPdf) throw new Error('Upload a screenshot image (JPG/PNG)');
  }

  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(file);
    const text = data.text || '';
    if (normalizeWhitespace(text).length < 30) {
      throw new Error('Could not read screenshot text. Try a clearer image.');
    }
    return parseVehicleStatusText(text);
  } finally {
    await worker.terminate();
  }
}
