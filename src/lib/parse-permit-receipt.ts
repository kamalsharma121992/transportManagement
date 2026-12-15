/**
 * National / state permit e-receipt parser (vahan.parivahan.gov.in style).
 */

import { parseCheckpostDate } from '@/lib/parse-checkpost-receipt';

export type ParsedPermitReceipt = {
  vehicle_number: string;
  chassis_number: string;
  owner_name: string;
  permit_number: string;
  permit_scope: string;
  issued_on: string;
  expires_on: string;
  amount: number;
  transaction_id: string;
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

function parsePermitDate(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }
  return parseCheckpostDate(trimmed) || '';
}

export function detectPermitReceipt(text: string): boolean {
  return (
    /National\s+Permit/i.test(text)
    || /NP\s*Auth\s*No/i.test(text)
    || /npermit/i.test(text)
    || /Composite\s+Fee\s+Payment/i.test(text)
    || /Authorization\s+Details/i.test(text)
    || /\bNP\/[A-Z]{2}\/\d+/i.test(text)
  );
}

export function parsePermitText(text: string): ParsedPermitReceipt {
  const normalized = text.replace(/\u00a0/g, ' ');

  const vehicle_number = compactVehicle(extractField(normalized, [
    /Regn\.?\s*No\.?\s*[:：]?\s*([A-Z]{2}\s*\d{1,2}\s*[A-Z]{0,3}\s*\d{1,4})/i,
    /Registration\s*(?:No\.?|Number)\s*[:：]?\s*([A-Z]{2}\s*\d{1,2}\s*[A-Z]{0,3}\s*\d{1,4})/i,
    /\b([A-Z]{2}\d{1,2}[A-Z]{1,3}\d{3,4})\b/,
  ]));

  const chassis_number = extractField(normalized, [
    /Chassis\s*No\.?\s*[:：]?\s*([A-Z0-9]{10,})/i,
    /\b(MB1[A-Z0-9]{10,}|MAT[A-Z0-9]{10,})\b/i,
  ]).toUpperCase();

  const owner_name = extractField(normalized, [
    /Owner\s*Name\s*[:：]?\s*([A-Z][A-Z\s.]{2,50}?)(?=\s+NP\s*Auth|\s+Address|\s+Authorization|$)/i,
  ]);

  const permit_number = extractField(normalized, [
    /NP\s*Auth\s*No\.?\s*[:：]?\s*([A-Z0-9/.\-]+)/i,
    /Permit\s*(?:No\.?|Number|Auth)\s*[:：]?\s*([A-Z0-9/.\-]+)/i,
    /\b(NP\/[A-Z]{2}\/\d+\/\d+\/\d+)\b/i,
  ]);

  const permit_scope = extractField(normalized, [
    /\d+\s+(ALL\s+OVER\s+INDIA)\s+\d{1,2}-\d{1,2}-\d{4}/i,
    /(ALL\s+OVER\s+INDIA)/i,
    /Operating\s+Throughout\s+the\s+Territory\s+of\s+India/i,
  ]) || (/National\s+Permit/i.test(normalized) ? 'ALL OVER INDIA' : '');

  // Authorization table: State From Upto Amount
  const period = normalized.match(
    /(?:ALL\s+OVER\s+INDIA|[A-Z][A-Z\s]{2,20})\s+(\d{1,2}-\d{1,2}-\d{4})\s+(\d{1,2}-\d{1,2}-\d{4})\s+([\d,]+)/i,
  );
  let issued_on = period ? parsePermitDate(period[1]) : '';
  let expires_on = period ? parsePermitDate(period[2]) : '';
  let amount = period ? parseAmount(period[3]) : 0;

  const txnDate = extractField(normalized, [
    /Transaction\s*Date\s*[:：]?\s*(\d{1,2}[-\/\s.][A-Za-z]{3}[-\/\s.]\d{2,4})/i,
    /Transaction\s*Date\s*[:：]?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
  ]);
  if (!issued_on && txnDate) issued_on = parsePermitDate(txnDate);

  if (!amount) {
    amount = parseAmount(extractField(normalized, [
      /Amount\s*[:：]?\s*([\d,]+)/i,
      /\b([\d,]{4,})\s+Transaction\s*Id/i,
    ]));
  }

  const transaction_id = extractField(normalized, [
    /Transaction\s*Id\s*[:：]?\s*([A-Z0-9]+)/i,
  ]);

  const warnings: string[] = [];
  if (!vehicle_number) warnings.push('Registration number not found');
  if (!expires_on) warnings.push('Permit valid-until not found');
  if (!permit_number) warnings.push('NP Auth / permit number not found');

  let score = 0;
  if (vehicle_number) score += 2;
  if (expires_on) score += 2;
  if (permit_number) score += 2;
  if (issued_on) score += 1;
  if (amount > 0) score += 1;
  const confidence: ParsedPermitReceipt['confidence'] =
    score >= 6 ? 'high' : score >= 4 ? 'medium' : 'low';

  const notes = [
    'National Permit',
    permit_scope,
    issued_on && expires_on ? `${issued_on} → ${expires_on}` : '',
    owner_name ? `Owner: ${owner_name}` : '',
    transaction_id ? `Txn ${transaction_id}` : '',
  ].filter(Boolean).join(' · ');

  return {
    vehicle_number,
    chassis_number,
    owner_name,
    permit_number,
    permit_scope,
    issued_on,
    expires_on,
    amount,
    transaction_id,
    notes,
    confidence,
    warnings,
  };
}

async function extractTextFromPdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
  const chunks: string[] = [];
  for (let pageNum = 1; pageNum <= Math.min(pdf.numPages, 3); pageNum++) {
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

export async function parsePermitReceiptFile(file: File): Promise<ParsedPermitReceipt> {
  if (file.size > 12 * 1024 * 1024) throw new Error('File must be under 12 MB');
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!isPdf && !isImage) throw new Error('Upload a PDF or image (PNG/JPG/WebP)');

  const text = isPdf ? await extractTextFromPdf(file) : await extractTextFromImage(file);
  if (normalizeWhitespace(text).length < 30) {
    throw new Error('Could not read permit text. Try a clearer file or fill manually.');
  }
  return parsePermitText(text);
}
