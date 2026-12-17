/**
 * Checkpost tax e-receipt parser.
 * Gujarat is the first state template; other states use a generic fallback.
 */

export type CheckpostState =
  | 'Gujarat'
  | 'Rajasthan'
  | 'Haryana'
  | 'Punjab'
  | 'Maharashtra'
  | 'Other';

export type ParsedCheckpostReceipt = {
  state: CheckpostState;
  vehicle_number: string;
  issued_on: string;
  expires_on: string;
  amount: number;
  receipt_no: string;
  checkpost_name: string;
  tax_mode: string;
  permit_type: string;
  tax_period: string;
  notes: string;
  confidence: 'high' | 'medium' | 'low';
  warnings: string[];
};

const MONTHS: Record<string, string> = {
  JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12',
};

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function compactVehicle(raw: string): string {
  return raw.replace(/[\s\-]/g, '').toUpperCase();
}

export function parseCheckpostDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return trimmed;

  const mon = trimmed.match(/^(\d{1,2})[\/\-\s.]([A-Za-z]{3})[\/\-\s.](\d{2,4})/);
  if (mon) {
    const day = mon[1].padStart(2, '0');
    const month = MONTHS[mon[2].toUpperCase()];
    if (!month) return null;
    const year = mon[3].length === 2 ? `20${mon[3]}` : mon[3];
    return `${year}-${month}-${day}`;
  }

  const dmy = trimmed.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }

  return null;
}

function extractField(text: string, patterns: RegExp[]): string {
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) return normalizeWhitespace(m[1]);
  }
  return '';
}

function parseAmount(raw: string): number {
  const cleaned = raw.replace(/[^\d.]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function scoreConfidence(opts: {
  vehicle: string;
  issued: string;
  expires: string;
  amount: number;
  receiptNo: string;
}): ParsedCheckpostReceipt['confidence'] {
  let score = 0;
  if (opts.vehicle) score += 2;
  if (opts.issued) score += 2;
  if (opts.expires) score += 2;
  if (opts.amount > 0) score += 1;
  if (opts.receiptNo) score += 1;
  return score >= 6 ? 'high' : score >= 4 ? 'medium' : 'low';
}

function parseExpiresFromPeriod(taxPeriod: string): string {
  const toMatch = taxPeriod.match(/TO\s+(\d{1,2}-[A-Z]{3}-\d{4})/i);
  if (toMatch) return parseCheckpostDate(toMatch[1]) || '';
  const iso = taxPeriod.match(/TO\s+(\d{4}-\d{2}-\d{2})/i);
  if (iso) return iso[1];
  return '';
}

function detectCheckpostState(text: string): CheckpostState {
  if (/GOVERNMENT\s+OF\s+GUJARAT/i.test(text) || /\bGJT\d{10,}\b/i.test(text)) return 'Gujarat';
  if (/GOVERNMENT\s+OF\s+RAJASTHAN/i.test(text) || /\bRJR\d+/i.test(text) || /CheckPost\s+V4/i.test(text)) {
    return 'Rajasthan';
  }
  if (/GOVERNMENT\s+OF\s+HARYANA/i.test(text)) return 'Haryana';
  if (/GOVERNMENT\s+OF\s+PUNJAB/i.test(text)) return 'Punjab';
  if (/GOVERNMENT\s+OF\s+MAHARASHTRA/i.test(text)) return 'Maharashtra';
  if (/RAJASTHAN/i.test(text)) return 'Rajasthan';
  if (/GUJARAT/i.test(text)) return 'Gujarat';
  if (/HARYANA/i.test(text)) return 'Haryana';
  if (/PUNJAB/i.test(text)) return 'Punjab';
  if (/MAHARASHTRA/i.test(text)) return 'Maharashtra';
  return 'Other';
}

function sharedCheckpostFields(text: string) {
  const vehicle_number = compactVehicle(extractField(text, [
    /Registration\s*No\.?\s*[:：]?\s*([A-Z]{2}\s*\d{1,2}\s*[A-Z]{0,3}\s*\d{1,4})/i,
    /Registration\s*(?:No\.?|Number)\s*[:：]?\s*([A-Z]{2}\s*\d{1,2}\s*[A-Z]{0,3}\s*\d{1,4})/i,
    /\b([A-Z]{2}\d{1,2}[A-Z]{1,3}\d{1,4})\b/,
  ]));
  const receipt_no = extractField(text, [
    /Receipt\s*No\.?\s*[:：]?\s*([A-Z0-9]+)/i,
    /Receipt\s*(?:No\.?|Number)\s*[:：]?\s*([A-Z0-9\-]+)/i,
  ]);
  // Gujarat: Initiation · Rajasthan V4.8: Initialization · confirmation / printed-on fallbacks
  const paymentRaw = extractField(text, [
    /Payment\s+Initiali[sz]ation\s+Date\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3}[-\/\s.]\d{2,4})/i,
    /Payment\s+Initiation\s+Date\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3}[-\/\s.]\d{2,4})/i,
    /Payment\s+Confirmation\s+Date\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3}[-\/\s.]\d{2,4})/i,
    /Printed\s+on\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3}[-\/\s.]\d{2,4})/i,
  ]);
  const issued_on = parseCheckpostDate(paymentRaw) || '';
  const checkpost_name = extractField(text, [
    /Check\s*Post\s*Name\s*[:：]?\s*(.+?)(?=\s+Gross\s+Vehicle|\s+Unladen|\s+Laden|\s+Bank\s+Ref|\s+Payment\s+Mode)/i,
    /Checkpost\s+Name\s*[:：]?\s*(.+?)(?=\s+Gross\s+Vehicle|\s+Unladen|\s+Laden|\s+Bank|\s+Payment\s+Mode|\s+Owner)/i,
  ]);
  const tax_mode = extractField(text, [
    /Tax\s+Mode\s*[:：]?\s*([A-Z\s]+?)(?=\s+Vehilce|\s+Vehicle|\s+Mobile|\s+Check\s*Post|\s+Checkpost)/i,
  ]);
  const permit_type = extractField(text, [
    /Permit\s+Type\s*[:：]?\s*([A-Z0-9\s]+?)(?=\s+Permit\s+Category|\s+Payment\s+Confirmation|\s+Tax\/Fee|\s+Particular|\s+Fees|\s+Service)/i,
  ]);
  const tax_period = extractField(text, [
    /MV\s*Tax\s*\(\s*([^)]+)\)/i,
    /(\d{4}-\d{2}-\d{2}\s+To\s+\d{4}-\d{2}-\d{2})/i,
  ]);
  const expires_on = parseExpiresFromPeriod(tax_period);
  const amount = parseAmount(extractField(text, [
    /Grand\s+Total\s*[:：]?\s*([\d,]+)\s*\/?-?/i,
    /Grand\s+Total\s*[:：]?\s*([\d,]+)/i,
  ]));
  const fitness_validity = parseCheckpostDate(extractField(text, [
    /Fitness\s+Validity\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3}[-\/\s.]\d{2,4})/i,
  ])) || '';
  const insurance_validity = parseCheckpostDate(extractField(text, [
    /Insurance\s+Validity\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3}[-\/\s.]\d{2,4})/i,
  ])) || '';

  return {
    vehicle_number,
    receipt_no,
    issued_on,
    checkpost_name: normalizeWhitespace(checkpost_name),
    tax_mode: normalizeWhitespace(tax_mode),
    permit_type: normalizeWhitespace(permit_type),
    tax_period: normalizeWhitespace(tax_period),
    expires_on,
    amount,
    fitness_validity,
    insurance_validity,
  };
}

function finalizeCheckpost(
  state: CheckpostState,
  fields: ReturnType<typeof sharedCheckpostFields>,
  extraWarnings: string[] = [],
): ParsedCheckpostReceipt {
  const warnings: string[] = [...extraWarnings];
  if (!fields.vehicle_number) warnings.push('Vehicle number not found');
  if (!fields.issued_on) warnings.push('Payment date not found');
  if (!fields.expires_on) warnings.push('Tax valid-until not found');
  if (!fields.checkpost_name) warnings.push('Checkpost name not found');

  const notes = [
    fields.tax_mode,
    fields.permit_type,
    fields.tax_period,
    fields.fitness_validity ? `Fitness ${fields.fitness_validity}` : '',
    fields.insurance_validity ? `Insurance ${fields.insurance_validity}` : '',
  ].filter(Boolean).join(' · ');

  return {
    state,
    vehicle_number: fields.vehicle_number,
    issued_on: fields.issued_on,
    expires_on: fields.expires_on,
    amount: fields.amount,
    receipt_no: fields.receipt_no,
    checkpost_name: fields.checkpost_name,
    tax_mode: fields.tax_mode,
    permit_type: fields.permit_type,
    tax_period: fields.tax_period,
    notes,
    confidence: scoreConfidence({
      vehicle: fields.vehicle_number,
      issued: fields.issued_on,
      expires: fields.expires_on,
      amount: fields.amount,
      receiptNo: fields.receipt_no,
    }),
    warnings,
  };
}

function parseGujarat(text: string): ParsedCheckpostReceipt {
  return finalizeCheckpost('Gujarat', sharedCheckpostFields(text));
}

function parseRajasthan(text: string): ParsedCheckpostReceipt {
  return finalizeCheckpost('Rajasthan', sharedCheckpostFields(text));
}

function parseGeneric(text: string): ParsedCheckpostReceipt {
  const state = detectCheckpostState(text);
  const fields = sharedCheckpostFields(text);
  // Fallback amount / period if shared patterns miss other-state layouts
  if (!fields.amount) {
    fields.amount = parseAmount(extractField(text, [
      /Total\s+(?:Amount|Tax|Fees?)\s*[:：]?\s*₹?\s*([\d,]+)/i,
    ]));
  }
  if (!fields.tax_period) {
    fields.tax_period = extractField(text, [
      /(\d{1,2}-[A-Z]{3}-\d{4}\s+TO\s+\d{1,2}-[A-Z]{3}-\d{4})/i,
    ]);
    if (!fields.expires_on) {
      fields.expires_on = parseExpiresFromPeriod(fields.tax_period);
    }
  }
  return finalizeCheckpost(state, fields, [
    'Receipt layout not fully recognized — review fields before saving',
  ]);
}

export function parseCheckpostText(text: string): ParsedCheckpostReceipt {
  const normalized = text.replace(/\u00a0/g, ' ');
  const state = detectCheckpostState(normalized);
  const isEreceipt = /Check\s*Post\s+Tax\s+e-?Receipt|Checkpost\s+Tax\s+e-?Receipt/i.test(normalized);

  if (state === 'Rajasthan' || (isEreceipt && /\bRJR\d+/i.test(normalized))) {
    return parseRajasthan(normalized);
  }
  if (
    state === 'Gujarat'
    || /\bGJT\d{10,}\b/i.test(normalized)
    || (isEreceipt && /GUJARAT/i.test(normalized))
  ) {
    return parseGujarat(normalized);
  }
  if (isEreceipt) {
    // Shared Parivahan e-receipt shell — use shared field extractors with detected state
    return finalizeCheckpost(state === 'Other' ? 'Other' : state, sharedCheckpostFields(normalized));
  }
  return parseGeneric(normalized);
}

async function extractTextFromPdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
  const chunks: string[] = [];
  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();
    chunks.push(
      content.items
        .map((item) => ('str' in item ? String((item as { str: string }).str) : ''))
        .filter(Boolean)
        .join(' '),
    );
  }
  return chunks.join('\n');
}

async function extractTextFromImage(file: File): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(file);
    return data.text || '';
  } finally {
    await worker.terminate();
  }
}

async function ocrPdfFirstPage(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return '';
  return extractTextFromImage(new File([blob], 'page.png', { type: 'image/png' }));
}

export async function parseCheckpostReceiptFile(file: File): Promise<ParsedCheckpostReceipt> {
  if (file.size > 12 * 1024 * 1024) throw new Error('File must be under 12 MB');

  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!isPdf && !isImage) throw new Error('Upload a PDF or image (PNG/JPG/WebP)');

  let text = '';
  if (isPdf) {
    text = await extractTextFromPdf(file);
    if (normalizeWhitespace(text).length < 40) text = await ocrPdfFirstPage(file);
  } else {
    text = await extractTextFromImage(file);
  }

  if (normalizeWhitespace(text).length < 20) {
    throw new Error('Could not read text from this file. Try a clearer scan or fill manually.');
  }
  return parseCheckpostText(text);
}
