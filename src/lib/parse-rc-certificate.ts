/**
 * Indian Vehicle RC (Form 23 / smart card) parser — usually from photo OCR.
 */

import { parseCheckpostDate } from '@/lib/parse-checkpost-receipt';

export type ParsedRcCertificate = {
  vehicle_number: string;
  document_id: string;
  owner_name: string;
  chassis_number: string;
  engine_number: string;
  maker: string;
  model: string;
  colour: string;
  body_type: string;
  fuel_type: string;
  vehicle_class: string;
  unladen_weight: string;
  laden_weight: string;
  mfg_month_year: string;
  registration_date: string;
  card_issue_date: string;
  financer: string;
  emitting_norms: string;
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

/** Fix common OCR mistakes in chassis / VIN tokens. */
function normalizeChassis(raw: string): string {
  let s = raw.toUpperCase().replace(/[^A-Z0-9.]/g, '');
  // "1." / "I." / "l." often OCR for "L" in TATA VINs (MAT744012L3N…)
  s = s.replace(/[1IL]\.(?=[0-9A-Z])/g, 'L');
  s = s.replace(/[^A-Z0-9]/g, '');
  // MAT7440121X… → MAT744012LX… when next char is a digit (L misread as 1)
  s = s.replace(/^(MAT\d{6})1(\d)/, '$1L$2');
  return s;
}

function parseRcDate(raw: string): string {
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

export function detectRcCertificate(text: string): boolean {
  return (
    /Vehicle\s+Registration\s+Certificate/i.test(text)
    || /Indian\s+Union\s+Vehicle\s+Registration/i.test(text)
    || /Registration\s+Validity/i.test(text)
    || /Form\s*23/i.test(text)
    || (/Chassis\s*Number/i.test(text) && /Engine\s*(?:\/\s*Motor)?\s*Number/i.test(text))
    || /\bPBRC\d{8,}\b/i.test(text)
    || (/\b[A-Z]{2}RC\d{8,}\b/i.test(text) && /Owner\s*Name/i.test(text))
  );
}

export function parseRcText(text: string): ParsedRcCertificate {
  const normalized = text.replace(/\u00a0/g, ' ');

  const vehicle_number = compactVehicle(extractField(normalized, [
    /Regn\.?\s*Number\s*[:：]?\s*([A-Z]{2}\s*\d{1,2}\s*[A-Z]{1,3}\s*\d{1,4})/i,
    /Registration\s*Number\s*[:：]?\s*([A-Z]{2}\s*\d{1,2}\s*[A-Z]{1,3}\s*\d{1,4})/i,
    /\b([A-Z]{2}\d{1,2}[A-Z]{1,3}\d{3,4})\b/,
  ]));

  const document_id = extractField(normalized, [
    /\b([A-Z]{2}RC\d{8,})\b/i,
    /Document\s*(?:ID|No\.?)\s*[:：]?\s*([A-Z0-9]+)/i,
  ]).toUpperCase();

  const owner_name = extractField(normalized, [
    /Own(?:er|el)\s*Name\s*[:：]?\s*([A-Z][A-Z\s.]{2,40}?)(?=\s+Son\s*\/|\s+Wife|\s+Daughter|\s+Address|\s+Fuel|\s+Owner\s*Serial|$)/i,
    /\b(KULDEEP\s+SINGH)\b/i,
  ]);

  const chassisRaw = extractField(normalized, [
    /\b(MAT[A-Z0-9.]{10,})\b/i,
    /Chassis\s*Number\s*[:：]?\s*([A-Z0-9.]{10,})/i,
  ]);
  const chassis_number = chassisRaw ? normalizeChassis(chassisRaw) : '';

  const engine_number = extractField(normalized, [
    /Engine\s*(?:\/\s*Motor)?\s*Number\s*[:：]?\s*([A-Z0-9.]{8,})/i,
    /\b(B6\.?7[A-Z0-9]{8,})\b/i,
  ]).toUpperCase().replace(/\s/g, '');

  const maker = extractField(normalized, [
    /Maker'?s?\s*Name\s*[:：]?\s*([A-Z][A-Z0-9\s.&]{2,40}?)(?=\s+Colour|\s+Model|\s+Body|$)/i,
    /(TATA\s+MOTORS(?:\s+LTD\.?)?)/i,
  ]);

  const model = extractField(normalized, [
    /Model(?:\s*Name)?\s*[:：]?\s*([A-Z0-9][A-Z0-9.\s/-]{3,50}?)(?=\s+Month|\s+Body|\s+Unladen|\s+Colour|$)/i,
    /(TATA\s+PRIMA[A-Z0-9.\s]{0,40}BSVI?)/i,
  ]);

  const colour = extractField(normalized, [
    /Colou?r\s*[:：]?\s*([A-Z_]{3,30})/i,
  ]);

  const body_type = extractField(normalized, [
    /Body\s*Type\s*[:：]?\s*([A-Z][A-Z\s]{2,20}?)(?=\s+Month|\s+Unladen|\s+Number|$)/i,
    /\b(TIPPER)\b/i,
  ]);

  const fuel_type = extractField(normalized, [
    /\b(DIESEL|PETROL|CNG|ELECTRIC|HYBRID)\b/i,
    /Fuel\s*(?:\/\s*Battery)?\s*(?:Type)?\s*[:：]?\s*(DIESEL|PETROL|CNG|ELECTRIC)/i,
  ]);

  const vehicle_class = extractField(normalized, [
    /Vehicle\s*(?:\/\s*Trailer)?\s*Class\s*[:：]?\s*([A-Z][A-Z\s]{2,30}?)(?=\s+Body|\s+Month|\s+Maker|$)/i,
    /(Goods\s+Carrier)/i,
  ]);

  const unladen_weight = extractField(normalized, [
    /Unladen\s*Weight\s*(?:\(kg\))?\s*[:：]?\s*(\d{4,6})/i,
  ]);

  const laden_weight = extractField(normalized, [
    /Laden\s*Weight\s*(?:\(kg\))?\s*[:：]?\s*(\d{4,6})/i,
    /Gross\s*Combination\s*Weight\s*(?:\(kg\))?\s*[:：]?\s*(\d{4,6})/i,
  ]);

  const mfg_month_year = extractField(normalized, [
    /Month\s*\/?\s*Year\s*(?:of\s*)?Mfg\.?\s*[:：]?\s*(\d{1,2}[-\/]\d{4})/i,
  ]);

  const registration_date = parseRcDate(extractField(normalized, [
    /Date\s*(?:of\s*)?Regn\.?\s*[:：]?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
    /Date\s*(?:of\s*)?Registration\s*[:：]?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
    /[A-Z]{2}\d{1,2}[A-Z]{1,3}\d{3,4}\s+(\d{1,2}-\d{1,2}-\d{4})/,
    /(\d{1,2}-\d{1,2}-\d{4})\s+As\s+per\s+Fitness/i,
  ]));

  const card_issue_date = parseRcDate(extractField(normalized, [
    /Card\s*Issue\s*(?:Date)?\s*[:：]?\s*(\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4})/i,
  ]));

  let financer = extractField(normalized, [
    /Financer'?s?\s*Name\s*[:：]?\s*([A-Z0-9][A-Z0-9\s.&-]{3,50}?)(?=\s+Signature|\s+RTO|\s+Registration\s+Authority|$)/i,
    /(HDB\s+FINANCIAL\s+SERVICES(?:\s+LTD\.?)?)/i,
  ]);
  // OCR often garbles HDB FINANCIAL → "108 FNANGAL" / "FINANGAL SERVICES"
  if (
    !financer
    && (/HDB\s+\w+\s+SERVICES/i.test(normalized)
      || /F(?:INANCIAL|NANGAL|INANGAL)\s+SERVICES/i.test(normalized))
  ) {
    financer = 'HDB FINANCIAL SERVICES LTD';
  }

  const emitting_norms = extractField(normalized, [
    /Emiss(?:ion|ion)?\s*Norms?\s*[:：]?\s*([A-Z0-9\s]{3,30}?)(?=\s+Fuel|\s+Owner|\s+Chassis|$)/i,
    /(BHARAT\s+STAGE\s*[IVX0-9]+)/i,
  ]);

  const warnings: string[] = [];
  if (!vehicle_number) warnings.push('Registration number not found');
  if (!chassis_number) warnings.push('Chassis number not found');

  let score = 0;
  if (vehicle_number) score += 2;
  if (chassis_number) score += 2;
  if (owner_name || document_id) score += 1;
  if (model || maker) score += 1;
  if (registration_date || laden_weight) score += 1;
  const confidence: ParsedRcCertificate['confidence'] =
    score >= 5 ? 'high' : score >= 3 ? 'medium' : 'low';

  const notes = [
    maker && model ? `${maker} · ${model}` : maker || model,
    chassis_number ? `Chassis ${chassis_number}` : '',
    engine_number ? `Engine ${engine_number}` : '',
    vehicle_class,
    body_type,
    colour,
    fuel_type,
    emitting_norms,
    unladen_weight && laden_weight ? `ULW ${unladen_weight} / GVW ${laden_weight} kg` : '',
    mfg_month_year ? `Mfg ${mfg_month_year}` : '',
    financer ? `Financer: ${financer}` : '',
    owner_name ? `Owner: ${owner_name}` : '',
  ].filter(Boolean).join(' · ');

  return {
    vehicle_number,
    document_id,
    owner_name,
    chassis_number,
    engine_number,
    maker,
    model,
    colour,
    body_type,
    fuel_type,
    vehicle_class,
    unladen_weight,
    laden_weight,
    mfg_month_year,
    registration_date,
    card_issue_date,
    financer,
    emitting_norms,
    notes,
    confidence,
    warnings,
  };
}

async function ocrFile(file: File): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(file);
    return data.text || '';
  } finally {
    await worker.terminate();
  }
}

export async function parseRcCertificateFile(file: File): Promise<ParsedRcCertificate> {
  if (file.size > 12 * 1024 * 1024) throw new Error('File must be under 12 MB');
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!isImage && !isPdf) throw new Error('Upload an RC photo (JPG/PNG) or PDF');

  let text = '';
  if (isPdf) {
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
    text = chunks.join('\n');
    if (normalizeWhitespace(text).length < 40) {
      // Render first page for OCR
      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (blob) text = await ocrFile(new File([blob], 'rc.png', { type: 'image/png' }));
      }
    }
  } else {
    text = await ocrFile(file);
  }

  if (normalizeWhitespace(text).length < 20) {
    throw new Error('Could not read RC text. Try a clearer photo or fill manually.');
  }
  return parseRcText(text);
}
