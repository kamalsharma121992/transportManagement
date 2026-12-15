/**
 * Motor insurance policy PDF/image parser.
 * Tuned for Universal Sompo-style schedules; generic fallback for other insurers.
 */

import { parseCheckpostDate } from '@/lib/parse-checkpost-receipt';

export type ParsedInsurancePolicy = {
  vehicle_number: string;
  policy_number: string;
  insurer: string;
  product_name: string;
  issued_on: string;
  expires_on: string;
  /** Period start (when cover begins) */
  period_from: string;
  amount: number;
  chassis_number: string;
  make_model: string;
  financer: string;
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

function parseAmount(raw: string): number {
  const cleaned = raw.replace(/[^\d.]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

/** Accepts 13/12/2026 or 12-12-2026 or 13-DEC-2026 */
function parseInsuranceDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const dmy = trimmed.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }
  return parseCheckpostDate(trimmed);
}

function scoreConfidence(opts: {
  vehicle: string;
  policy: string;
  from: string;
  to: string;
  amount: number;
}): ParsedInsurancePolicy['confidence'] {
  let score = 0;
  if (opts.vehicle) score += 2;
  if (opts.policy) score += 2;
  if (opts.from) score += 1;
  if (opts.to) score += 2;
  if (opts.amount > 0) score += 1;
  return score >= 6 ? 'high' : score >= 4 ? 'medium' : 'low';
}

export function detectInsurancePolicy(text: string): boolean {
  return (
    /Certificate\s+of\s+Insurance/i.test(text)
    || /PERIOD\s+OF\s+INSURANCE/i.test(text)
    || /MOTOR\s*[-–]?\s*GOODS\s+CARRYING/i.test(text)
    || /Policy\s+No\.?\s*[:：]?\s*[A-Z0-9/]+/i.test(text)
    || /TOTAL\s+POLICY\s+PREMIUM/i.test(text)
    || /UNIVERSAL\s+SOMPO/i.test(text)
    || /GENERAL\s+INSURANCE/i.test(text)
  );
}

export function parseInsuranceText(text: string): ParsedInsurancePolicy {
  const normalized = text.replace(/\u00a0/g, ' ');

  const policy_number = extractField(normalized, [
    /\b([A-Z]{2,5}\/\d{3,5}\/\d{5,})\b/,
    /POLICY\s+NUMBER\s*[:：]?\s*([A-Z0-9][A-Z0-9/.\-]{4,})/i,
    /Policy\s+No\.?\s*[:：]?\s*([A-Z0-9][A-Z0-9/.\-]{4,})/i,
  ]);

  const insurer = extractField(normalized, [
    /(UNIVERSAL\s+SOMPO\s+GENERAL\s+INSURANCE(?:\s+COMPANY(?:\s+LIMITED)?)?)/i,
    /([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,4}\s+GENERAL\s+INSURANCE(?:\s+COMPANY(?:\s+LIMITED)?)?)/i,
  ]) || ( /GENERAL\s+INSURANCE/i.test(normalized) ? 'General Insurance' : '' );

  const product_name = extractField(normalized, [
    /PRODUCT\s+NAME\s*[:：]?\s*([^;]+?)(?=\s*;|\s*POLICY\s+NUMBER)/i,
    /(MOTOR\s*[-–]?\s*GOODS\s+CARRYING\s+LIABILITY\s+POLICY)/i,
    /(MOTOR\s+[A-Z][A-Z\s/-]{5,60}POLICY)/i,
  ]);

  const issuedRaw = extractField(normalized, [
    /POLICY\s*\/\s*INVOICE\s+ISSUED\s+DATE\s*[:：]?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
    /Date\s+(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
  ]);
  const issued_on = parseInsuranceDate(issuedRaw) || '';

  const periodFromRaw = extractField(normalized, [
    /PERIOD\s+OF\s+INSURANCE\s+FROM(?:\s+\d{1,2}:\d{2}:\d{2}\s+OF)?\s+(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i,
    /FROM(?:\s+\d{1,2}:\d{2}:\d{2}\s+OF)?\s+(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})\s+TO/i,
  ]);
  const periodToRaw = extractField(normalized, [
    /TO\s+MIDNIGHT\s+OF\s+(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i,
    /TO(?:\s+\d{1,2}:\d{2}:\d{2}\s+OF)?\s+(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i,
  ]);
  const period_from = parseInsuranceDate(periodFromRaw) || '';
  const expires_on = parseInsuranceDate(periodToRaw) || '';

  const vehicle_number = compactVehicle(extractField(normalized, [
    /REGISTRATION\s+NUMBER[^\n]{0,40}?([A-Z]{2}\s*\d{1,2}\s*[A-Z]{1,3}\s*\d{1,4})/i,
    /\b([A-Z]{2}\d{1,2}[A-Z]{1,3}\d{3,4})\b/,
  ]));

  // Chassis often appears after engine in tabular layout; prefer MAT… VIN-like tokens
  const chassis_number = extractField(normalized, [
    /\b(MAT[A-Z0-9]{10,})\b/i,
    /CHASSIS\s+NUMBER[^\n]{0,80}?([A-Z0-9]{10,})/i,
  ]).toUpperCase();

  const make_model = extractField(normalized, [
    /(TATA\s+PRIMA[A-Z0-9.\s]{0,40}?)(?=\s+BSVI|\s+TRAILER|\s+SECTION|\s+BODY)/i,
    /MAKE\s*\/\s*MODEL[^\n]{0,20}?([A-Z0-9][A-Z0-9.\s/-]{3,40})/i,
  ]);

  const financer = extractField(normalized, [
    /HYPOTHECATION\s*\/\s*FINANCER\s+NAME\s*[:：]?\s*([A-Z0-9][A-Z0-9\s.&-]{2,60}?)(?=\s+PERIOD\s+OF|\s+POLICY\s+ISSUANCE|$)/i,
  ]);

  const amount = parseAmount(extractField(normalized, [
    /TOTAL\s+POLICY\s+PREMIUM\s*[:：]?\s*([\d,]+)/i,
    /NET\s+LIABILITY\s+PREMIUM[^\n]{0,40}?([\d,]+)/i,
  ]));

  const warnings: string[] = [];
  if (!vehicle_number) warnings.push('Registration number not found');
  if (!expires_on) warnings.push('Insurance end date not found');
  if (!policy_number) warnings.push('Policy number not found');

  const notes = [
    insurer,
    product_name,
    period_from && expires_on ? `${period_from} → ${expires_on}` : '',
    financer ? `Hypothecation: ${financer}` : '',
    make_model,
  ].filter(Boolean).join(' · ');

  return {
    vehicle_number,
    policy_number,
    insurer,
    product_name,
    issued_on: issued_on || period_from,
    expires_on,
    period_from,
    amount,
    chassis_number,
    make_model,
    financer,
    notes,
    confidence: scoreConfidence({
      vehicle: vehicle_number,
      policy: policy_number,
      from: period_from,
      to: expires_on,
      amount,
    }),
    warnings,
  };
}

async function extractTextFromPdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
  const chunks: string[] = [];
  // Schedule is usually on page 2; read first few pages
  const max = Math.min(pdf.numPages, 4);
  for (let pageNum = 1; pageNum <= max; pageNum++) {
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

export async function parseInsurancePolicyFile(file: File): Promise<ParsedInsurancePolicy> {
  if (file.size > 12 * 1024 * 1024) throw new Error('File must be under 12 MB');
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!isPdf && !isImage) throw new Error('Upload a PDF or image (PNG/JPG/WebP)');

  let text = '';
  if (isPdf) text = await extractTextFromPdf(file);
  else text = await extractTextFromImage(file);

  if (normalizeWhitespace(text).length < 40) {
    throw new Error('Could not read text from this file. Try a clearer scan or fill manually.');
  }
  return parseInsuranceText(text);
}
