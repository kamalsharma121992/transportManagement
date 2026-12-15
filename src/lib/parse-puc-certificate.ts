/**
 * Pollution Under Control (PUC / Form 59) certificate parser.
 * Supports text PDFs (parivahan) and scanned / print-to-PDF images via OCR.
 */

import { parseCheckpostDate } from '@/lib/parse-checkpost-receipt';

export type ParsedPucCertificate = {
  vehicle_number: string;
  certificate_number: string;
  puc_code: string;
  issued_on: string;
  expires_on: string;
  registration_date: string;
  fuel_type: string;
  emission_norm: string;
  amount: number;
  centre_name: string;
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

/** 30/11/2026 | 11-Sep-2026 | 02/Dec/2022 */
function parsePucDate(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';

  const dmy = trimmed.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    return `${year}-${month}-${day}`;
  }

  const monName = trimmed.match(/^(\d{1,2})[\/\-\s.]([A-Za-z]{3,9})[\/\-\s.](\d{2,4})$/);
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

  return parseCheckpostDate(trimmed) || '';
}

export function detectPucCertificate(text: string): boolean {
  // Require real certificate signals — header-only browser print PDFs ("PUC Certificate about:blank") must fall through to OCR
  return (
    /Pollution\s+Under\s+Control\s+Certificate/i.test(text)
    || /Form\s*59/i.test(text)
    || /Certificate\s+SL\.?\s*No/i.test(text)
    || /puc\.parivahan\.gov\.in/i.test(text)
    || (/PUC\s*Code/i.test(text) && /Validity\s*Upto/i.test(text))
    || (/Validity\s*Upto/i.test(text) && /Emission\s+Norms/i.test(text))
    || (/Validity\s*Upto/i.test(text) && /Registration\s*No/i.test(text) && /\bFuel\b/i.test(text))
  );
}

export function parsePucText(text: string): ParsedPucCertificate {
  const normalized = text.replace(/\u00a0/g, ' ');

  const vehicle_number = compactVehicle(extractField(normalized, [
    /Registration\s*No\.?\s*[:：=+|1·.\-]?\s*([A-Z]{2}\s*\d{1,2}\s*[A-Z]{0,3}\s*\d{1,4})/i,
    /Regn\.?\s*No\.?\s*[:：=+|1·.\-]?\s*([A-Z]{2}\s*\d{1,2}\s*[A-Z]{0,3}\s*\d{1,4})/i,
    /\b([A-Z]{2}\d{1,2}[A-Z]{1,3}\d{3,4})\b/,
  ]));

  const certificate_number = extractField(normalized, [
    /Certificate\s+SL\.?\s*No\.?\s*[:：=+|1·.\-]?\s*([A-Z0-9]{6,})/i,
    /Certificate\s*(?:No\.?|Number)\s*[:：=+|1·.\-]?\s*([A-Z0-9]{6,})/i,
  ]);

  const puc_code = extractField(normalized, [
    /PUC\s*Code\s*[:：=+|1·.\-]?\s*([A-Z0-9]{3,})/i,
  ]);

  const issued_on = parsePucDate(extractField(normalized, [
    /(?:Pollution\s+Under\s+Control\s+Certificate\s+)?Date\s*[:：=+|1·.\-]?\s*(\d{1,2}[\/\-][A-Za-z]{3,9}[\/\-]\d{2,4})/i,
    /(?:^|\s)Date\s*[:：]\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i,
    /Date\s*[:：=+|1·.\-]?\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i,
  ]));

  const expires_on = parsePucDate(extractField(normalized, [
    /Validity\s*Upto\s*[:：=+|1·.\-]?\s*(\d{1,2}[\/\-][A-Za-z]{3,9}[\/\-]\d{2,4})/i,
    /Validity\s*Upto\s*[:：=+|1·.\-]?\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i,
    /Valid(?:ity)?\s*(?:upto|until|till)\s*[:：=+|1·.\-]?\s*(\d{1,2}[\/\-][A-Za-z]{3,9}[\/\-]\d{2,4})/i,
    /Valid(?:ity)?\s*(?:upto|until|till)\s*[:：=+|1·.\-]?\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i,
  ]));

  const registration_date = parsePucDate(extractField(normalized, [
    /Date\s+of\s+Registration\s*[:：=+|1·.\-]?\s*(\d{1,2}[\/\-][A-Za-z]{3,9}[\/\-]\d{2,4})/i,
    /Date\s+of\s+Registration\s*[:：=+|1·.\-]?\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i,
  ]));

  const fuel_type = extractField(normalized, [
    /\bFuel\s*[:：=+|1·.\-]?\s*(DIESEL|PETROL|CNG|ELECTRIC|HYBRID)/i,
  ]).toUpperCase();

  const emission_norm = extractField(normalized, [
    /Emission\s*Norms?\s*[:：=+|1·.\-]?\s*(BHARAT\s+STAGE\s*[IVX0-9]+|BS\s*[IVX0-9]+)/i,
    /(BHARAT\s+STAGE\s*[IVX0-9]+)/i,
    /\b(BS\s*[46VI]+)\b/i,
  ]);

  const amount = parseAmount(extractField(normalized, [
    /Fees?\s*[:：=+|1·.\-]?\s*Rs\.?\s*([\d,]+(?:\.\d+)?)/i,
    /Fees?\s*[:：=+|1·.\-]?\s*([\d,]+(?:\.\d+)?)/i,
  ]));

  const centre_name = extractField(normalized, [
    /For[-–.\s]*([A-Z][A-Za-z0-9\s&.,]{3,60}(?:CENTRE|CENTER|ENTERPRISES|PUC))/i,
    /PUC\s+(?:Operator|operator)\s+(?:\d+\s*mm\s*x\s*\d+\s*mm\s+)?([A-Z][A-Z\s&.,]{3,50})/i,
    /\b([A-Z][A-Z\s]{2,40}ENTERPRISES)\b/,
    /\b([A-Z][A-Za-z\s]{2,40}(?:EMISSION\s+)?TESTING\s+CENTRE)\b/i,
  ]);

  const warnings: string[] = [];
  if (!vehicle_number) warnings.push('Vehicle number not found');
  if (!expires_on) warnings.push('PUC validity date not found');

  let score = 0;
  if (vehicle_number) score += 2;
  if (expires_on) score += 2;
  if (certificate_number) score += 1;
  if (issued_on) score += 1;
  if (puc_code) score += 1;
  const confidence: ParsedPucCertificate['confidence'] =
    score >= 5 ? 'high' : score >= 3 ? 'medium' : 'low';

  const notes = [
    'PUC certificate',
    centre_name,
    fuel_type,
    emission_norm,
    puc_code ? `PUC code ${puc_code}` : '',
  ].filter(Boolean).join(' · ');

  return {
    vehicle_number,
    certificate_number,
    puc_code,
    issued_on,
    expires_on,
    registration_date,
    fuel_type,
    emission_norm,
    amount,
    centre_name,
    notes,
    confidence,
    warnings,
  };
}

async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
  const chunks: string[] = [];
  for (let pageNum = 1; pageNum <= Math.min(pdf.numPages, 2); pageNum++) {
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

async function extractImageText(file: File): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(file);
    return data.text || '';
  } finally {
    await worker.terminate();
  }
}

/** Browser-only: render first PDF page and OCR (for scanned / print-to-PDF certificates). */
async function ocrPdfFirstPage(file: File): Promise<string> {
  if (typeof document === 'undefined') return '';
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2.5 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return '';
  return extractImageText(new File([blob], 'puc-page.png', { type: 'image/png' }));
}

export async function parsePucCertificateFile(file: File): Promise<ParsedPucCertificate> {
  if (file.size > 12 * 1024 * 1024) throw new Error('File must be under 12 MB');

  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!isPdf && !isImage) throw new Error('Upload a PUC PDF or image');

  let text = '';
  if (isPdf) {
    text = await extractPdfText(file);
    const thin = normalizeWhitespace(text).length < 80;
    const weak = !detectPucCertificate(text) || !parsePucText(text).expires_on;
    if (thin || weak) {
      const ocr = await ocrPdfFirstPage(file);
      if (normalizeWhitespace(ocr).length > normalizeWhitespace(text).length) {
        text = ocr;
      }
    }
  } else {
    text = await extractImageText(file);
  }

  if (normalizeWhitespace(text).length < 30) {
    throw new Error('Could not read PUC certificate. Try a clearer photo or fill manually.');
  }
  return parsePucText(text);
}
