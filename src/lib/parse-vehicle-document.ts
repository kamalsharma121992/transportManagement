import {
  parseCheckpostReceiptFile,
  parseCheckpostText,
  type ParsedCheckpostReceipt,
} from '@/lib/parse-checkpost-receipt';
import {
  detectInsurancePolicy,
  parseInsurancePolicyFile,
  parseInsuranceText,
  type ParsedInsurancePolicy,
} from '@/lib/parse-insurance-policy';
import {
  detectPermitReceipt,
  parsePermitReceiptFile,
  parsePermitText,
  type ParsedPermitReceipt,
} from '@/lib/parse-permit-receipt';
import {
  detectRcCertificate,
  parseRcCertificateFile,
  parseRcText,
  type ParsedRcCertificate,
} from '@/lib/parse-rc-certificate';
import {
  detectVehicleStatusScreenshot,
  parseVehicleStatusFile,
  parseVehicleStatusText,
  type ParsedVehicleStatus,
} from '@/lib/parse-vehicle-status';
import {
  detectPucCertificate,
  parsePucCertificateFile,
  parsePucText,
  type ParsedPucCertificate,
} from '@/lib/parse-puc-certificate';

export type AutoReadDocForm = {
  doc_type: string;
  state: string;
  title: string;
  document_number: string;
  issued_on: string;
  expires_on: string;
  amount: string;
  notes: string;
  vehicle_number: string;
  chassis_number?: string;
  engine_number?: string;
  model?: string;
  /** Present when kind === vehicle_status — apply all on save */
  statusDates?: {
    fitness_expiry: string;
    insurance_expiry: string;
    tax_expiry: string;
    puc_expiry: string;
  };
  warnings: string[];
  confidence: 'high' | 'medium' | 'low';
  kind: 'checkpost' | 'insurance' | 'rc' | 'permit' | 'puc' | 'vehicle_status' | 'unknown';
};

function checkpostToForm(p: ParsedCheckpostReceipt): AutoReadDocForm {
  return {
    doc_type: 'Checkpost Tax',
    state: p.state,
    title: p.checkpost_name,
    document_number: p.receipt_no,
    issued_on: p.issued_on,
    expires_on: p.expires_on,
    amount: p.amount ? String(p.amount) : '',
    notes: p.notes,
    vehicle_number: p.vehicle_number,
    warnings: p.warnings,
    confidence: p.confidence,
    kind: 'checkpost',
  };
}

function insuranceToForm(p: ParsedInsurancePolicy): AutoReadDocForm {
  return {
    doc_type: 'Insurance',
    state: '',
    title: p.insurer || p.product_name || 'Motor insurance',
    document_number: p.policy_number,
    issued_on: p.issued_on || p.period_from,
    expires_on: p.expires_on,
    amount: p.amount ? String(p.amount) : '',
    notes: p.notes,
    vehicle_number: p.vehicle_number,
    chassis_number: p.chassis_number,
    engine_number: '',
    model: p.make_model,
    warnings: p.warnings,
    confidence: p.confidence,
    kind: 'insurance',
  };
}

function rcToForm(p: ParsedRcCertificate): AutoReadDocForm {
  return {
    doc_type: 'RC',
    state: '',
    title: p.maker || p.model || 'Registration Certificate',
    document_number: p.document_id,
    issued_on: p.card_issue_date || p.registration_date,
    expires_on: '',
    amount: '',
    notes: p.notes,
    vehicle_number: p.vehicle_number,
    chassis_number: p.chassis_number,
    engine_number: p.engine_number,
    model: p.model,
    warnings: p.warnings,
    confidence: p.confidence,
    kind: 'rc',
  };
}

function permitToForm(p: ParsedPermitReceipt): AutoReadDocForm {
  return {
    doc_type: 'Permit',
    state: '',
    title: p.permit_scope || 'National Permit',
    document_number: p.permit_number,
    issued_on: p.issued_on,
    expires_on: p.expires_on,
    amount: p.amount ? String(p.amount) : '',
    notes: p.notes,
    vehicle_number: p.vehicle_number,
    chassis_number: p.chassis_number,
    engine_number: '',
    warnings: p.warnings,
    confidence: p.confidence,
    kind: 'permit',
  };
}

function vehicleStatusToForm(p: ParsedVehicleStatus): AutoReadDocForm {
  return {
    doc_type: 'Other',
    state: '',
    title: 'RTO vehicle status',
    document_number: '',
    issued_on: p.registration_date,
    expires_on: p.fitness_expiry || p.insurance_expiry || p.puc_expiry || p.tax_expiry,
    amount: '',
    notes: p.notes,
    vehicle_number: p.vehicle_number,
    statusDates: {
      fitness_expiry: p.fitness_expiry,
      insurance_expiry: p.insurance_expiry,
      tax_expiry: p.tax_expiry,
      puc_expiry: p.puc_expiry,
    },
    warnings: p.warnings,
    confidence: p.confidence,
    kind: 'vehicle_status',
  };
}

function pucToForm(p: ParsedPucCertificate): AutoReadDocForm {
  return {
    doc_type: 'PUC',
    state: '',
    title: p.centre_name || 'PUC certificate',
    document_number: p.certificate_number || p.puc_code,
    issued_on: p.issued_on,
    expires_on: p.expires_on,
    amount: p.amount ? String(p.amount) : '',
    notes: p.notes,
    vehicle_number: p.vehicle_number,
    warnings: p.warnings,
    confidence: p.confidence,
    kind: 'puc',
  };
}

async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
  const chunks: string[] = [];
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

async function ocrOnce(file: File): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(file);
    return data.text || '';
  } finally {
    await worker.terminate();
  }
}

function looksLikeCheckpost(text: string): boolean {
  return (
    /Check\s*Post\s+Tax\s+e-?Receipt/i.test(text)
    || /Checkpost\s+Tax\s+e-?Receipt/i.test(text)
    || /GOVERNMENT\s+OF\s+(?:GUJARAT|RAJASTHAN|HARYANA|PUNJAB)/i.test(text)
    || /Check\s*Post\s*Name/i.test(text)
    || /Checkpost\s+Name/i.test(text)
    || /CheckPost\s+V\d/i.test(text)
    || /\bGJT\d{10,}\b/i.test(text)
    || /\bRJR\d{10,}\b/i.test(text)
  );
}

function formFromText(text: string): AutoReadDocForm | null {
  if (text.replace(/\s+/g, ' ').trim().length < 30) return null;
  if (detectPucCertificate(text)) {
    const puc = pucToForm(parsePucText(text));
    // Weak / header-only hits (scanned PDFs) — let OCR path retry
    if (puc.confidence !== 'low' && puc.expires_on) return puc;
  }
  if (detectVehicleStatusScreenshot(text)) return vehicleStatusToForm(parseVehicleStatusText(text));
  if (detectPermitReceipt(text)) return permitToForm(parsePermitText(text));
  if (detectRcCertificate(text)) return rcToForm(parseRcText(text));
  if (looksLikeCheckpost(text)) return checkpostToForm(parseCheckpostText(text));
  if (detectInsurancePolicy(text)) return insuranceToForm(parseInsuranceText(text));
  if (/PERIOD\s+OF\s+INSURANCE/i.test(text) || /Policy\s+No/i.test(text)) {
    return insuranceToForm(parseInsuranceText(text));
  }
  return null;
}

/**
 * Detect document kind from PDF/image and return form fields for the vehicle docs dialog.
 */
export async function autoReadVehicleDocument(file: File): Promise<AutoReadDocForm> {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);

  if (isPdf) {
    const text = await extractPdfText(file);
    const fromText = formFromText(text);
    if (fromText) return fromText;
  }

  if (isImage || isPdf) {
    let ocrText = '';
    try {
      if (isImage) ocrText = await ocrOnce(file);
    } catch {
      // fall through
    }

    const fromOcr = formFromText(ocrText);
    if (fromOcr) return fromOcr;

    if (detectRcCertificate(ocrText) || /Chassis/i.test(ocrText)) {
      return rcToForm(parseRcText(ocrText));
    }
  }

  try {
    const puc = await parsePucCertificateFile(file);
    if (puc.confidence !== 'low' || puc.certificate_number || puc.expires_on) {
      return pucToForm(puc);
    }
  } catch {
    // fall through
  }

  try {
    const status = await parseVehicleStatusFile(file);
    if (status.confidence !== 'low' || status.vehicle_number) {
      return vehicleStatusToForm(status);
    }
  } catch {
    // fall through
  }

  try {
    const permit = await parsePermitReceiptFile(file);
    if (permit.confidence !== 'low' || permit.permit_number) {
      return permitToForm(permit);
    }
  } catch {
    // fall through
  }

  try {
    const rc = await parseRcCertificateFile(file);
    if (rc.confidence !== 'low' || rc.vehicle_number || rc.chassis_number) {
      return rcToForm(rc);
    }
  } catch {
    // fall through
  }

  try {
    const insurance = await parseInsurancePolicyFile(file);
    if (insurance.policy_number || insurance.expires_on) {
      if (insurance.confidence !== 'low' || insurance.policy_number) {
        return insuranceToForm(insurance);
      }
    }
  } catch {
    // fall through
  }

  const checkpost = await parseCheckpostReceiptFile(file);
  return checkpostToForm(checkpost);
}
