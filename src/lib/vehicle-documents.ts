import { getSupabase } from '@/lib/supabase';
import type { CheckpostState } from '@/lib/parse-checkpost-receipt';

export const VEHICLE_DOC_TYPES = [
  'Checkpost Tax',
  'Insurance',
  'Permit',
  'PUC',
  'RC',
  'Fitness',
  'Tax',
  'Other',
] as const;

export type VehicleDocType = (typeof VEHICLE_DOC_TYPES)[number];

export const CHECKPOST_STATES: CheckpostState[] = [
  'Gujarat',
  'Rajasthan',
  'Haryana',
  'Punjab',
  'Maharashtra',
  'Other',
];

export type VehicleDocument = {
  id: number;
  vehicle_number: string;
  doc_type: string;
  state: string | null;
  title: string | null;
  document_number: string | null;
  issued_on: string | null;
  expires_on: string | null;
  amount: number | null;
  notes: string | null;
  file_url: string | null;
  chassis_number: string | null;
  engine_number: string | null;
  created_at?: string;
  updated_at?: string;
};

export type VehicleDocumentInput = {
  vehicle_number: string;
  doc_type: string;
  state?: string | null;
  title?: string | null;
  document_number?: string | null;
  issued_on?: string | null;
  expires_on?: string | null;
  amount?: number | null;
  notes?: string | null;
  file_url?: string | null;
  chassis_number?: string | null;
  engine_number?: string | null;
};

export type ExpiryStatus = 'ok' | 'soon' | 'expired' | 'none';

export type DocExpiryAlert = {
  vehicle_number: string;
  label: string;
  expires_on: string;
  status: 'soon' | 'expired';
  days: number;
  doc_type: string;
  state?: string | null;
  source: 'document' | 'vehicle_field';
};

const SOON_DAYS = 15;

export function daysUntil(dateStr: string, today = new Date()): number {
  const end = new Date(`${dateStr}T23:59:59`);
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  return Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
}

export function expiryStatus(expiresOn: string | null | undefined, today = new Date()): ExpiryStatus {
  if (!expiresOn) return 'none';
  const days = daysUntil(expiresOn, today);
  if (days < 0) return 'expired';
  if (days <= SOON_DAYS) return 'soon';
  return 'ok';
}

export function expiryBadgeClass(status: ExpiryStatus): string {
  if (status === 'expired') return 'bg-red-100 text-red-800 border-red-200';
  if (status === 'soon') return 'bg-amber-100 text-amber-900 border-amber-200';
  if (status === 'ok') return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  return 'bg-gray-100 text-gray-600 border-gray-200';
}

/** Latest checkpost doc per state (by expires_on, then id). */
export function latestCheckpostByState(docs: VehicleDocument[]): VehicleDocument[] {
  const checkposts = docs.filter((d) => d.doc_type === 'Checkpost Tax');
  const byState = new Map<string, VehicleDocument>();
  for (const doc of checkposts) {
    const key = (doc.state || 'Other').trim() || 'Other';
    const prev = byState.get(key);
    if (!prev) {
      byState.set(key, doc);
      continue;
    }
    const prevExp = prev.expires_on || '';
    const nextExp = doc.expires_on || '';
    if (nextExp > prevExp || (nextExp === prevExp && doc.id > prev.id)) {
      byState.set(key, doc);
    }
  }
  return [...byState.values()].sort((a, b) =>
    String(a.state || '').localeCompare(String(b.state || '')),
  );
}

export async function fetchVehicleDocuments(
  vehicleNumber?: string,
): Promise<{ data: VehicleDocument[]; error: string | null }> {
  const db = getSupabase();
  let q = db
    .from('vehicle_documents')
    .select('*')
    .order('expires_on', { ascending: true, nullsFirst: false })
    .order('id', { ascending: false });
  if (vehicleNumber) q = q.eq('vehicle_number', vehicleNumber);
  const { data, error } = await q;
  if (error) {
    if (/relation .*vehicle_documents.* does not exist/i.test(error.message) || error.code === '42P01') {
      return { data: [], error: 'missing-table' };
    }
    return { data: [], error: error.message };
  }
  return { data: (data || []) as VehicleDocument[], error: null };
}

export async function insertVehicleDocument(
  input: VehicleDocumentInput,
): Promise<{ data: VehicleDocument | null; error: string | null }> {
  const db = getSupabase();
  const { data, error } = await db
    .from('vehicle_documents')
    .insert({
      vehicle_number: input.vehicle_number,
      doc_type: input.doc_type,
      state: input.state || null,
      title: input.title || null,
      document_number: input.document_number || null,
      issued_on: input.issued_on || null,
      expires_on: input.expires_on || null,
      amount: input.amount ?? null,
      notes: input.notes || null,
      file_url: input.file_url || null,
      chassis_number: input.chassis_number || null,
      engine_number: input.engine_number || null,
      updated_at: new Date().toISOString(),
    })
    .select('*')
    .single();
  if (error) return { data: null, error: error.message };
  return { data: data as VehicleDocument, error: null };
}

export async function updateVehicleDocument(
  id: number,
  input: Partial<VehicleDocumentInput>,
): Promise<{ error: string | null }> {
  const db = getSupabase();
  const { error } = await db
    .from('vehicle_documents')
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq('id', id);
  return { error: error?.message ?? null };
}

export async function deleteVehicleDocument(id: number): Promise<{ error: string | null }> {
  const db = getSupabase();
  const { error } = await db.from('vehicle_documents').delete().eq('id', id);
  return { error: error?.message ?? null };
}

/** Sync master vehicle expiry fields when saving Insurance / Permit / PUC docs. */
export async function syncVehicleMasterExpiry(
  vehicleNumber: string,
  docType: string,
  expiresOn: string | null | undefined,
): Promise<void> {
  if (!expiresOn) return;
  const field =
    docType === 'Insurance'
      ? 'insurance_expiry'
      : docType === 'Permit'
        ? 'permit_expiry'
        : docType === 'PUC'
          ? 'puc_expiry'
          : docType === 'Fitness'
            ? 'fitness_expiry'
            : docType === 'Tax'
              ? 'tax_expiry'
              : null;
  if (!field) return;
  const db = getSupabase();
  await db.from('vehicles').update({ [field]: expiresOn }).eq('vehicle_number', vehicleNumber);
}

/** Apply all RTO status dates onto the vehicle master row. */
export async function syncVehicleStatusExpiries(
  vehicleNumber: string,
  dates: {
    insurance_expiry?: string | null;
    puc_expiry?: string | null;
    fitness_expiry?: string | null;
    tax_expiry?: string | null;
  },
): Promise<void> {
  const patch: Record<string, string> = {};
  if (dates.insurance_expiry) patch.insurance_expiry = dates.insurance_expiry;
  if (dates.puc_expiry) patch.puc_expiry = dates.puc_expiry;
  if (dates.fitness_expiry) patch.fitness_expiry = dates.fitness_expiry;
  if (dates.tax_expiry) patch.tax_expiry = dates.tax_expiry;
  if (Object.keys(patch).length === 0) return;
  const db = getSupabase();
  await db.from('vehicles').update(patch).eq('vehicle_number', vehicleNumber);
}

/**
 * Upsert one document per expiry type from an RTO status screenshot.
 * Matches existing row by vehicle + doc_type (latest) and updates expiry/file.
 */
export async function upsertStatusDocuments(params: {
  vehicleNumber: string;
  fileUrl: string | null;
  issuedOn: string | null;
  notes: string;
  fitness_expiry?: string | null;
  fitness_number?: string | null;
  insurance_expiry?: string | null;
  tax_expiry?: string | null;
  puc_expiry?: string | null;
}): Promise<{ error: string | null }> {
  const rows: { doc_type: string; expires_on: string; title: string; document_number?: string | null }[] = [];
  if (params.fitness_expiry) {
    rows.push({
      doc_type: 'Fitness',
      expires_on: params.fitness_expiry,
      title: 'Fitness certificate',
      document_number: params.fitness_number || null,
    });
  }
  if (params.insurance_expiry) {
    rows.push({ doc_type: 'Insurance', expires_on: params.insurance_expiry, title: 'Insurance (from RTO status)' });
  }
  if (params.tax_expiry) {
    rows.push({ doc_type: 'Tax', expires_on: params.tax_expiry, title: 'Road tax' });
  }
  if (params.puc_expiry) {
    rows.push({ doc_type: 'PUC', expires_on: params.puc_expiry, title: 'PUCC' });
  }

  for (const row of rows) {
    const existing = await fetchVehicleDocuments(params.vehicleNumber);
    const match = existing.data.find((d) => d.doc_type === row.doc_type);
    const payload = {
      vehicle_number: params.vehicleNumber,
      doc_type: row.doc_type,
      title: row.title,
      document_number: row.document_number ?? null,
      issued_on: params.issuedOn,
      expires_on: row.expires_on,
      notes: params.notes,
      file_url: params.fileUrl,
    };
    if (match) {
      const { error } = await updateVehicleDocument(match.id, payload);
      if (error) return { error };
    } else {
      const { error } = await insertVehicleDocument(payload);
      if (error) return { error };
    }
    await syncVehicleMasterExpiry(params.vehicleNumber, row.doc_type, row.expires_on);
  }
  return { error: null };
}

/** Sync chassis / engine / model onto the vehicles master row. */
export async function syncVehicleIdentityFields(
  vehicleNumber: string,
  fields: { chassis_number?: string | null; engine_number?: string | null; model?: string | null },
): Promise<void> {
  const patch: Record<string, string> = {};
  if (fields.chassis_number?.trim()) patch.chassis_number = fields.chassis_number.trim();
  if (fields.engine_number?.trim()) patch.engine_number = fields.engine_number.trim();
  if (fields.model?.trim()) patch.model = fields.model.trim();
  if (Object.keys(patch).length === 0) return;
  const db = getSupabase();
  await db.from('vehicles').update(patch).eq('vehicle_number', vehicleNumber);
}

export function buildExpiryAlerts(params: {
  vehicles: {
    vehicle_number: string;
    insurance_expiry?: string | null;
    permit_expiry?: string | null;
    puc_expiry?: string | null;
    fitness_expiry?: string | null;
    tax_expiry?: string | null;
  }[];
  documents: VehicleDocument[];
  today?: Date;
}): DocExpiryAlert[] {
  const today = params.today ?? new Date();
  const alerts: DocExpiryAlert[] = [];

  for (const v of params.vehicles) {
    const fields: [string, string | null | undefined][] = [
      ['Insurance', v.insurance_expiry],
      ['Permit', v.permit_expiry],
      ['PUC', v.puc_expiry],
      ['Fitness', v.fitness_expiry],
      ['Tax', v.tax_expiry],
    ];
    for (const [label, date] of fields) {
      if (!date) continue;
      const status = expiryStatus(date, today);
      if (status !== 'soon' && status !== 'expired') continue;
      alerts.push({
        vehicle_number: v.vehicle_number,
        label,
        expires_on: date,
        status,
        days: daysUntil(date, today),
        doc_type: label,
        source: 'vehicle_field',
      });
    }
  }

  for (const doc of params.documents) {
    if (!doc.expires_on) continue;
    const status = expiryStatus(doc.expires_on, today);
    if (status !== 'soon' && status !== 'expired') continue;
    const label =
      doc.doc_type === 'Checkpost Tax'
        ? `${doc.state || 'Checkpost'} checkpost`
        : doc.title
          ? `${doc.doc_type} · ${doc.title}`
          : doc.doc_type;
    alerts.push({
      vehicle_number: doc.vehicle_number,
      label,
      expires_on: doc.expires_on,
      status,
      days: daysUntil(doc.expires_on, today),
      doc_type: doc.doc_type,
      state: doc.state,
      source: 'document',
    });
  }

  // Dedupe vehicle-field vs document for same type+vehicle+date
  const seen = new Set<string>();
  const unique: DocExpiryAlert[] = [];
  for (const a of alerts.sort((x, y) => x.days - y.days)) {
    const key = `${a.vehicle_number}|${a.doc_type}|${a.expires_on}|${a.state || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(a);
  }
  return unique;
}
