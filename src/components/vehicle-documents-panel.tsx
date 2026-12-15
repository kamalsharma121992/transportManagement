'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ExternalLink, FileText, Loader2, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { confirmAction } from '@/components/confirm-dialog';
import { formatCurrency, formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { autoReadVehicleDocument } from '@/lib/parse-vehicle-document';
import {
  CHECKPOST_STATES,
  VEHICLE_DOC_TYPES,
  deleteVehicleDocument,
  expiryBadgeClass,
  expiryStatus,
  fetchVehicleDocuments,
  insertVehicleDocument,
  latestCheckpostByState,
  syncVehicleIdentityFields,
  syncVehicleMasterExpiry,
  syncVehicleStatusExpiries,
  updateVehicleDocument,
  upsertStatusDocuments,
  type VehicleDocument,
} from '@/lib/vehicle-documents';
import {
  removeVehicleDocumentFile,
  uploadVehicleDocumentFile,
  validateVehicleDocumentFile,
} from '@/lib/vehicle-document-upload';

const MASTER_EXPIRY_DOC_TYPES = new Set(['Insurance', 'Permit', 'PUC', 'Fitness', 'Tax']);

type Props = {
  vehicleNumber: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged?: () => void;
};

const emptyForm = {
  doc_type: 'Checkpost Tax',
  state: 'Gujarat',
  title: '',
  document_number: '',
  issued_on: '',
  expires_on: '',
  amount: '',
  notes: '',
  chassis_number: '',
  engine_number: '',
  /** When set, save creates/updates Fitness + Insurance + Tax + PUC docs */
  statusDates: null as null | {
    fitness_expiry: string;
    insurance_expiry: string;
    tax_expiry: string;
    puc_expiry: string;
  },
  fitness_number: '',
};

export function VehicleDocumentsPanel({ vehicleNumber, open, onOpenChange, onChanged }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [docs, setDocs] = useState<VehicleDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [missingTable, setMissingTable] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [existingFileUrl, setExistingFileUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [parsing, setParsing] = useState(false);

  async function loadDocs() {
    setLoading(true);
    const { data, error } = await fetchVehicleDocuments(vehicleNumber);
    setLoading(false);
    if (error === 'missing-table') {
      setMissingTable(true);
      setDocs([]);
      return;
    }
    if (error) {
      toast.error(error);
      return;
    }
    setMissingTable(false);
    setDocs(data);
  }

  useEffect(() => {
    if (open) void loadDocs();
  }, [open, vehicleNumber]);

  const checkpostChips = latestCheckpostByState(docs);
  const timeline = [...docs].sort((a, b) => {
    const ae = a.expires_on || '9999';
    const be = b.expires_on || '9999';
    return ae.localeCompare(be);
  });

  function openAdd(manual = true) {
    setEditingId(null);
    setForm(emptyForm);
    setPendingFile(null);
    setExistingFileUrl(null);
    setFormOpen(true);
    if (!manual) fileRef.current?.click();
  }

  function startEdit(doc: VehicleDocument) {
    setEditingId(doc.id);
    setForm({
      doc_type: doc.doc_type,
      state: doc.state || 'Gujarat',
      title: doc.title || '',
      document_number: doc.document_number || '',
      issued_on: doc.issued_on || '',
      expires_on: doc.expires_on || '',
      amount: doc.amount != null ? String(doc.amount) : '',
      notes: doc.notes || '',
      chassis_number: doc.chassis_number || '',
      engine_number: doc.engine_number || '',
      statusDates: null,
      fitness_number: doc.doc_type === 'Fitness' ? (doc.document_number || '') : '',
    });
    setPendingFile(null);
    setExistingFileUrl(doc.file_url);
    setFormOpen(true);
  }

  async function handleAutoRead(file: File) {
    try {
      validateVehicleDocumentFile(file);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid file');
      return;
    }
    setPendingFile(file);
    setParsing(true);
    setFormOpen(true);
    try {
      const parsed = await autoReadVehicleDocument(file);
      setForm({
        doc_type: parsed.doc_type,
        state: parsed.state || 'Gujarat',
        title: parsed.title,
        document_number: parsed.document_number,
        issued_on: parsed.issued_on,
        expires_on: parsed.expires_on,
        amount: parsed.amount,
        notes: parsed.notes,
        chassis_number: parsed.chassis_number || '',
        engine_number: parsed.engine_number || '',
        statusDates: parsed.statusDates ?? null,
        fitness_number: '',
      });
      const compactCurrent = vehicleNumber.replace(/\s/g, '').toUpperCase();
      if (parsed.vehicle_number && parsed.vehicle_number !== compactCurrent) {
        toast.warning(`Document vehicle ${parsed.vehicle_number} differs from ${vehicleNumber}`);
      }
      await syncVehicleIdentityFields(vehicleNumber, {
        chassis_number: parsed.chassis_number,
        engine_number: parsed.engine_number,
        model: parsed.model,
      });
      // Push expiry onto vehicle master as soon as we read it (Edit Vehicle fields / chips)
      if (parsed.kind === 'vehicle_status' && parsed.statusDates) {
        await syncVehicleStatusExpiries(vehicleNumber, parsed.statusDates);
        onChanged?.();
      } else if (MASTER_EXPIRY_DOC_TYPES.has(parsed.doc_type) && parsed.expires_on) {
        await syncVehicleMasterExpiry(vehicleNumber, parsed.doc_type, parsed.expires_on);
        onChanged?.();
      }
      if (parsed.kind === 'vehicle_status') {
        toast.success('Read RTO status — fitness, insurance, tax & PUC dates filled');
        if (parsed.warnings.length) toast.message(parsed.warnings[0]);
      } else if (parsed.kind === 'puc') {
        toast.success(`Read PUC — valid until ${parsed.expires_on || '—'}`);
        if (parsed.warnings.length) toast.message(parsed.warnings[0]);
      } else if (parsed.warnings.length) toast.message(parsed.warnings[0]);
      else if (parsed.kind === 'rc') toast.success('Read RC');
      else if (parsed.kind === 'permit') toast.success('Read national permit');
      else if (parsed.kind === 'insurance') toast.success('Read insurance policy');
      else if (parsed.kind === 'checkpost') toast.success(`Read ${parsed.state || ''} checkpost receipt`);
      else toast.success('Document fields filled — review before saving');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not read file — fill manually');
      setForm((f) => ({ ...f, doc_type: 'Other', statusDates: null }));
    } finally {
      setParsing(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form.doc_type && !form.statusDates) {
      toast.error('Choose a document type');
      return;
    }
    setSaving(true);
    try {
      let fileUrl = existingFileUrl;
      if (pendingFile) {
        fileUrl = await uploadVehicleDocumentFile(vehicleNumber, pendingFile);
        if (existingFileUrl && existingFileUrl !== fileUrl) {
          try { await removeVehicleDocumentFile(existingFileUrl); } catch { /* ignore */ }
        }
      }

      if (form.statusDates && !editingId) {
        const { error } = await upsertStatusDocuments({
          vehicleNumber,
          fileUrl,
          issuedOn: form.issued_on || null,
          notes: form.notes.trim() || 'RTO vehicle status snapshot',
          fitness_expiry: form.statusDates.fitness_expiry || null,
          fitness_number: form.fitness_number.trim() || null,
          insurance_expiry: form.statusDates.insurance_expiry || null,
          tax_expiry: form.statusDates.tax_expiry || null,
          puc_expiry: form.statusDates.puc_expiry || null,
        });
        if (error) throw new Error(error);
        await syncVehicleStatusExpiries(vehicleNumber, form.statusDates);
        toast.success('Fitness, insurance, tax & PUC saved from status screenshot');
        setFormOpen(false);
        await loadDocs();
        onChanged?.();
        return;
      }

      const payload = {
        vehicle_number: vehicleNumber,
        doc_type: form.doc_type,
        state: form.doc_type === 'Checkpost Tax' ? form.state : null,
        title: form.title.trim() || null,
        document_number: form.document_number.trim() || null,
        issued_on: form.issued_on || null,
        expires_on: form.expires_on || null,
        amount: form.amount ? Number(form.amount) : null,
        notes: form.notes.trim() || null,
        file_url: fileUrl,
        chassis_number: form.chassis_number.trim() || null,
        engine_number: form.engine_number.trim() || null,
      };
      if (editingId) {
        const { error } = await updateVehicleDocument(editingId, payload);
        if (error) throw new Error(error);
        toast.success('Document updated');
      } else {
        const { error } = await insertVehicleDocument(payload);
        if (error) throw new Error(error);
        toast.success('Document added');
      }
      await syncVehicleMasterExpiry(vehicleNumber, form.doc_type, form.expires_on || null);
      await syncVehicleIdentityFields(vehicleNumber, {
        chassis_number: form.chassis_number,
        engine_number: form.engine_number,
      });
      setFormOpen(false);
      await loadDocs();
      onChanged?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save document');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(doc: VehicleDocument) {
    if (!(await confirmAction({
      title: 'Delete this document?',
      description: `${doc.doc_type}${doc.title ? ` · ${doc.title}` : ''}`,
      confirmLabel: 'Delete',
      variant: 'destructive',
    }))) return;
    const { error } = await deleteVehicleDocument(doc.id);
    if (error) { toast.error(error); return; }
    try { await removeVehicleDocumentFile(doc.file_url); } catch { /* ignore */ }
    toast.success('Document deleted');
    await loadDocs();
    onChanged?.();
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[90vh] max-w-lg flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogHeader className="shrink-0 border-b px-4 py-3 pr-12 sm:px-5">
            <DialogTitle>Documents · {vehicleNumber}</DialogTitle>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
            {missingTable ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Run <code className="text-xs">./migrate.sh supabase/vehicle_documents.sql</code> (or the SQL in Supabase) to enable the document vault.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" onClick={() => openAdd(true)}>
                    <Plus className="mr-1 h-4 w-4" /> Add manually
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={parsing}>
                    {parsing ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Upload className="mr-1 h-4 w-4" />}
                    Upload &amp; auto-read
                  </Button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void handleAutoRead(file);
                    }}
                  />
                </div>

                {checkpostChips.length > 0 && (
                  <div>
                    <p className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-gray-500">
                      Checkpost coverage
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {checkpostChips.map((doc) => {
                        const status = expiryStatus(doc.expires_on);
                        return (
                          <span
                            key={doc.id}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs',
                              expiryBadgeClass(status),
                            )}
                            title={doc.title || undefined}
                          >
                            {doc.state || 'Other'}
                            {doc.expires_on ? ` · till ${formatDate(doc.expires_on)}` : ''}
                            {status === 'expired' ? ' · expired' : status === 'soon' ? ' · soon' : ' · ok'}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}

                {loading ? (
                  <p className="py-6 text-center text-sm text-gray-500">Loading…</p>
                ) : timeline.length === 0 ? (
                  <p className="py-6 text-center text-sm text-gray-500">
                    No documents yet. Add insurance, permit, PUC, or checkpost tax for this truck.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {timeline.map((doc) => {
                      const status = expiryStatus(doc.expires_on);
                      return (
                        <li key={doc.id} className="rounded-lg border border-gray-200 bg-white p-3 text-sm">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-medium text-gray-900">{doc.doc_type}</span>
                                {doc.state && <Badge variant="outline">{doc.state}</Badge>}
                                {doc.expires_on && (
                                  <span className={cn('rounded border px-1.5 py-0.5 text-[10px]', expiryBadgeClass(status))}>
                                    {status === 'expired' ? 'Expired' : status === 'soon' ? 'Expiring soon' : 'Valid'}
                                  </span>
                                )}
                              </div>
                              {doc.title && <p className="mt-0.5 text-gray-700">{doc.title}</p>}
                              <p className="mt-1 text-xs text-gray-500">
                                {doc.expires_on ? `Valid until ${formatDate(doc.expires_on)}` : 'No expiry set'}
                                {doc.issued_on ? ` · issued ${formatDate(doc.issued_on)}` : ''}
                                {doc.document_number ? ` · #${doc.document_number}` : ''}
                                {doc.amount != null ? ` · ${formatCurrency(Number(doc.amount))}` : ''}
                              </p>
                              {(doc.chassis_number || doc.engine_number) && (
                                <p className="mt-1 text-xs text-gray-600">
                                  {doc.chassis_number ? `Chassis ${doc.chassis_number}` : ''}
                                  {doc.chassis_number && doc.engine_number ? ' · ' : ''}
                                  {doc.engine_number ? `Engine ${doc.engine_number}` : ''}
                                </p>
                              )}
                              {doc.notes && <p className="mt-1 text-xs text-gray-500">{doc.notes}</p>}
                            </div>
                            <div className="flex shrink-0 gap-0.5">
                              {doc.file_url && (
                                <a
                                  href={doc.file_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-600 hover:bg-gray-100"
                                  title="Open file"
                                >
                                  <ExternalLink className="h-4 w-4" />
                                </a>
                              )}
                              <Button type="button" variant="ghost" size="icon" onClick={() => startEdit(doc)}>
                                <Pencil className="h-4 w-4" />
                              </Button>
                              <Button type="button" variant="ghost" size="icon" onClick={() => void handleDelete(doc)}>
                                <Trash2 className="h-4 w-4 text-red-500" />
                              </Button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={formOpen} onOpenChange={(o) => { if (!o && !saving) setFormOpen(false); }}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? 'Edit document' : 'Add document'}</DialogTitle>
          </DialogHeader>
          {parsing ? (
            <div className="flex items-center gap-2 py-8 text-sm text-gray-600">
              <Loader2 className="h-4 w-4 animate-spin" /> Reading receipt…
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-3">
              {form.statusDates ? (
                <>
                  <p className="rounded-md border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                    RTO status screenshot — saving will update Fitness, Insurance, Tax and PUC for this vehicle.
                    Chassis/engine are not on this screen; use an RC photo for those.
                  </p>
                  <div>
                    <Label>Title</Label>
                    <Input
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label>Registration date</Label>
                    <Input type="date" value={form.issued_on} onChange={(e) => setForm({ ...form, issued_on: e.target.value })} />
                  </div>
                  <div>
                    <Label>Fitness certificate no.</Label>
                    <Input
                      value={form.fitness_number}
                      onChange={(e) => setForm({ ...form, fitness_number: e.target.value })}
                      placeholder="Optional"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Fitness valid until</Label>
                      <Input
                        type="date"
                        value={form.statusDates.fitness_expiry}
                        onChange={(e) => setForm({
                          ...form,
                          statusDates: { ...form.statusDates!, fitness_expiry: e.target.value },
                        })}
                      />
                    </div>
                    <div>
                      <Label>Insurance valid until</Label>
                      <Input
                        type="date"
                        value={form.statusDates.insurance_expiry}
                        onChange={(e) => setForm({
                          ...form,
                          statusDates: { ...form.statusDates!, insurance_expiry: e.target.value },
                        })}
                      />
                    </div>
                    <div>
                      <Label>Tax valid until</Label>
                      <Input
                        type="date"
                        value={form.statusDates.tax_expiry}
                        onChange={(e) => setForm({
                          ...form,
                          statusDates: { ...form.statusDates!, tax_expiry: e.target.value },
                        })}
                      />
                    </div>
                    <div>
                      <Label>PUC valid until</Label>
                      <Input
                        type="date"
                        value={form.statusDates.puc_expiry}
                        onChange={(e) => setForm({
                          ...form,
                          statusDates: { ...form.statusDates!, puc_expiry: e.target.value },
                        })}
                      />
                    </div>
                  </div>
                  <div>
                    <Label>Notes</Label>
                    <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <Label>Type</Label>
                    <select
                      className="w-full rounded-md border px-3 py-2 text-sm"
                      value={form.doc_type}
                      onChange={(e) => setForm({ ...form, doc_type: e.target.value })}
                    >
                      {VEHICLE_DOC_TYPES.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  {form.doc_type === 'Checkpost Tax' && (
                    <div>
                      <Label>State</Label>
                      <select
                        className="w-full rounded-md border px-3 py-2 text-sm"
                        value={form.state}
                        onChange={(e) => setForm({ ...form, state: e.target.value })}
                      >
                        {CHECKPOST_STATES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <Label>{form.doc_type === 'Checkpost Tax' ? 'Checkpost name' : 'Title'}</Label>
                    <Input
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                      placeholder={form.doc_type === 'Checkpost Tax' ? 'THARAD(KHODA)' : 'Optional'}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Issued on</Label>
                      <Input type="date" value={form.issued_on} onChange={(e) => setForm({ ...form, issued_on: e.target.value })} />
                    </div>
                    <div>
                      <Label>Valid until</Label>
                      <Input type="date" value={form.expires_on} onChange={(e) => setForm({ ...form, expires_on: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Document / receipt no</Label>
                      <Input value={form.document_number} onChange={(e) => setForm({ ...form, document_number: e.target.value })} />
                    </div>
                    <div>
                      <Label>Amount (optional)</Label>
                      <Input type="number" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label>Chassis number</Label>
                      <Input
                        value={form.chassis_number}
                        onChange={(e) => setForm({ ...form, chassis_number: e.target.value })}
                        placeholder="MAT744012L3N12991"
                      />
                    </div>
                    <div>
                      <Label>Engine number</Label>
                      <Input
                        value={form.engine_number}
                        onChange={(e) => setForm({ ...form, engine_number: e.target.value })}
                        placeholder="B6.7B6A300D02102…"
                      />
                    </div>
                  </div>
                  <div>
                    <Label>Notes</Label>
                    <Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                  </div>
                </>
              )}
              <div>
                <Label>File</Label>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                  {pendingFile ? (
                    <span className="inline-flex items-center gap-1"><FileText className="h-3.5 w-3.5" />{pendingFile.name}</span>
                  ) : existingFileUrl ? (
                    <a href={existingFileUrl} target="_blank" rel="noreferrer" className="text-blue-700 underline">Current file</a>
                  ) : (
                    <span>No file attached</span>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                    Choose file
                  </Button>
                </div>
              </div>
              <Button type="submit" className="w-full" disabled={saving}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {editingId ? 'Update' : form.statusDates ? 'Save all status dates' : 'Save'} document
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
