'use client';

import { useEffect, useMemo, useState } from 'react';
import { supabase, Vehicle } from '@/lib/supabase';
import { formatCurrency, formatDate } from '@/lib/format';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { FolderOpen, Plus, Pencil, Trash2, Truck, Car } from 'lucide-react';
import { toast } from 'sonner';
import { confirmAction } from '@/components/confirm-dialog';
import { PaginationControls } from '@/components/pagination-controls';
import { PageHeader } from '@/components/page-header';
import { VehicleDocumentsPanel } from '@/components/vehicle-documents-panel';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useFilterQuery } from '@/hooks/use-filter-query';
import { useSearchParams } from 'next/navigation';
import { useServerPagination } from '@/hooks/use-server-pagination';
import { getSupabaseRange } from '@/lib/pagination';
import { buildTextSearchFilter, VEHICLE_SEARCH_COLUMNS } from '@/lib/search';
import { cn } from '@/lib/utils';
import {
  buildExpiryAlerts,
  expiryBadgeClass,
  expiryStatus,
  fetchVehicleDocuments,
  type DocExpiryAlert,
  type VehicleDocument,
} from '@/lib/vehicle-documents';

const emptyForm = {
  vehicle_number: '',
  vehicle_type: 'Truck',
  model: '',
  capacity_tons: 0,
  chassis_number: '',
  engine_number: '',
  insurance_expiry: '',
  permit_expiry: '',
  puc_expiry: '',
  fitness_expiry: '',
  tax_expiry: '',
};

export default function VehiclesPage() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [banking, setBanking] = useState<any[]>([]);
  const [allDocs, setAllDocs] = useState<VehicleDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [docsVehicle, setDocsVehicle] = useState<string | null>(null);
  const searchParams = useSearchParams();
  const [searchInput, setSearchInput] = useState(() => searchParams.get('q') || '');
  const searchQuery = useDebouncedValue(searchInput);

  useFilterQuery([{ key: 'q', value: searchQuery }]);

  const {
    page,
    pageSize,
    setPage,
    setPageSize,
    totalItems: totalVehicles,
    setTotalItems: setTotalVehicles,
    totalPages,
  } = useServerPagination([searchQuery]);

  async function fetchVehicles() {
    setLoading(true);
    const { from, to } = getSupabaseRange(page, pageSize);

    let vehQuery = supabase.from('vehicles').select('*', { count: 'exact' }).order('vehicle_number');
    const searchFilter = buildTextSearchFilter([...VEHICLE_SEARCH_COLUMNS], searchQuery);
    if (searchFilter) vehQuery = vehQuery.or(searchFilter);

    const [{ data: veh, count, error }, { data: bank }, docsResult] = await Promise.all([
      vehQuery.range(from, to),
      supabase.from('banking_information').select('*'),
      fetchVehicleDocuments(),
    ]);
    if (error) { toast.error('Failed to load vehicles: ' + error.message); setLoading(false); return; }
    setVehicles(veh || []);
    setTotalVehicles(count ?? 0);
    setBanking(bank || []);
    if (docsResult.error && docsResult.error !== 'missing-table') {
      toast.error('Failed to load documents: ' + docsResult.error);
    }
    setAllDocs(docsResult.data);
    setLoading(false);
  }

  useEffect(() => {
    fetchVehicles();
  }, [page, pageSize, searchQuery]);

  const alerts = useMemo(
    () => buildExpiryAlerts({ vehicles, documents: allDocs }),
    [vehicles, allDocs],
  );

  const docsByVehicle = useMemo(() => {
    const map = new Map<string, VehicleDocument[]>();
    for (const d of allDocs) {
      const list = map.get(d.vehicle_number) || [];
      list.push(d);
      map.set(d.vehicle_number, list);
    }
    return map;
  }, [allDocs]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      ...form,
      capacity_tons: form.capacity_tons || null,
      chassis_number: form.chassis_number || null,
      engine_number: form.engine_number || null,
      insurance_expiry: form.insurance_expiry || null,
      permit_expiry: form.permit_expiry || null,
      puc_expiry: form.puc_expiry || null,
      fitness_expiry: form.fitness_expiry || null,
      tax_expiry: form.tax_expiry || null,
    };
    if (editingId) {
      const { error } = await supabase.from('vehicles').update(payload).eq('id', editingId);
      if (error) { toast.error(error.message); return; }
      toast.success('Vehicle updated');
    } else {
      const { error } = await supabase.from('vehicles').insert(payload);
      if (error) { toast.error(error.message); return; }
      toast.success('Vehicle added');
    }
    setDialogOpen(false);
    setEditingId(null);
    setForm(emptyForm);
    fetchVehicles();
  }

  function startEdit(v: Vehicle) {
    setEditingId(v.id);
    setForm({
      vehicle_number: v.vehicle_number,
      vehicle_type: v.vehicle_type,
      model: v.model || '',
      capacity_tons: Number(v.capacity_tons) || 0,
      chassis_number: v.chassis_number || '',
      engine_number: v.engine_number || '',
      insurance_expiry: v.insurance_expiry || '',
      permit_expiry: v.permit_expiry || '',
      puc_expiry: v.puc_expiry || '',
      fitness_expiry: v.fitness_expiry || '',
      tax_expiry: v.tax_expiry || '',
    });
    setDialogOpen(true);
  }

  async function handleDelete(id: number) {
    if (!(await confirmAction({
      title: 'Delete this vehicle?',
      description: 'This will fail if trips or expenses still reference it.',
      confirmLabel: 'Delete',
      variant: 'destructive',
    }))) return;
    const { error } = await supabase.from('vehicles').delete().eq('id', id);
    if (error) { toast.error(error.message); return; }
    toast.success('Vehicle deleted');
    fetchVehicles();
  }

  function vehicleFieldExpiry(v: Vehicle) {
    return [
      { label: 'Insurance', date: v.insurance_expiry },
      { label: 'Permit', date: v.permit_expiry },
      { label: 'PUC', date: v.puc_expiry },
      { label: 'Fitness', date: v.fitness_expiry },
      { label: 'Tax', date: v.tax_expiry },
    ].filter((x) => x.date);
  }

  function alertTone(a: DocExpiryAlert) {
    return a.status === 'expired'
      ? 'border-red-200 bg-red-50 text-red-900'
      : 'border-amber-200 bg-amber-50 text-amber-950';
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vehicles"
        search={{
          value: searchInput,
          onChange: setSearchInput,
          placeholder: 'Search vehicle number, model, chassis...',
        }}
        hasActiveFilters={!!searchQuery}
        onClearFilters={() => setSearchInput('')}
        filterLabels={searchQuery ? [`Search: ${searchQuery}`] : []}
        primaryAction={
          <Button onClick={() => setDialogOpen(true)}><Plus className="h-4 w-4 mr-2" /> Add Vehicle</Button>
        }
      />

      {alerts.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">
            Expiry reminders ({alerts.length})
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {alerts.slice(0, 8).map((a) => (
              <button
                key={`${a.vehicle_number}-${a.label}-${a.expires_on}-${a.source}`}
                type="button"
                onClick={() => setDocsVehicle(a.vehicle_number)}
                className={cn('rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:opacity-90', alertTone(a))}
              >
                <span className="font-medium">{a.vehicle_number}</span>
                {' · '}
                {a.label}
                <span className="mt-0.5 block text-xs opacity-80">
                  {a.status === 'expired'
                    ? `Expired ${formatDate(a.expires_on)} (${Math.abs(a.days)}d ago)`
                    : `Expires ${formatDate(a.expires_on)} (in ${a.days}d)`}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) { setEditingId(null); setForm(emptyForm); } }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? 'Edit Vehicle' : 'New Vehicle'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Vehicle Number</Label>
                <Input value={form.vehicle_number} onChange={(e) => setForm({ ...form, vehicle_number: e.target.value })} placeholder="RJ07GD6596" required disabled={!!editingId} />
              </div>
              <div>
                <Label>Type</Label>
                <select className="w-full border rounded-md px-3 py-2 text-sm" value={form.vehicle_type} onChange={(e) => setForm({ ...form, vehicle_type: e.target.value })}>
                  <option value="Truck">Truck</option>
                  <option value="Personal Car">Personal Car</option>
                </select>
              </div>
              <div>
                <Label>Model</Label>
                <Input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
              </div>
              <div>
                <Label>Capacity (Tons)</Label>
                <Input type="number" step="0.01" value={form.capacity_tons || ''} onChange={(e) => setForm({ ...form, capacity_tons: Number(e.target.value) })} />
              </div>
              <div>
                <Label>Insurance Expiry</Label>
                <Input type="date" value={form.insurance_expiry} onChange={(e) => setForm({ ...form, insurance_expiry: e.target.value })} />
              </div>
              <div>
                <Label>Permit Expiry</Label>
                <Input type="date" value={form.permit_expiry} onChange={(e) => setForm({ ...form, permit_expiry: e.target.value })} />
              </div>
              <div>
                <Label>PUC Expiry</Label>
                <Input type="date" value={form.puc_expiry} onChange={(e) => setForm({ ...form, puc_expiry: e.target.value })} />
              </div>
              <div>
                <Label>Fitness Expiry</Label>
                <Input type="date" value={form.fitness_expiry} onChange={(e) => setForm({ ...form, fitness_expiry: e.target.value })} />
              </div>
              <div>
                <Label>Tax Expiry</Label>
                <Input type="date" value={form.tax_expiry} onChange={(e) => setForm({ ...form, tax_expiry: e.target.value })} />
              </div>
                <div>
                  <Label>Chassis Number</Label>
                  <Input value={form.chassis_number} onChange={(e) => setForm({ ...form, chassis_number: e.target.value })} />
                </div>
                <div>
                  <Label>Engine Number</Label>
                  <Input value={form.engine_number} onChange={(e) => setForm({ ...form, engine_number: e.target.value })} />
                </div>
              </div>
            <Button type="submit" className="w-full">{editingId ? 'Update' : 'Add'} Vehicle</Button>
          </form>
        </DialogContent>
      </Dialog>

      {docsVehicle && (
        <VehicleDocumentsPanel
          vehicleNumber={docsVehicle}
          open={!!docsVehicle}
          onOpenChange={(o) => { if (!o) setDocsVehicle(null); }}
          onChanged={() => void fetchVehicles()}
        />
      )}

      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {loading ? (
            <div className="col-span-full text-center py-8">Loading...</div>
          ) : vehicles.length === 0 ? (
            <div className="col-span-full text-center py-8 text-gray-500">No vehicles found</div>
          ) : (
            vehicles.map((v) => {
              const loans = banking.filter((b: any) => b.vehicle_number === v.vehicle_number);
              const vehicleDocs = docsByVehicle.get(v.vehicle_number) || [];
              const fieldExpiries = vehicleFieldExpiry(v);
              return (
                <Card key={v.id}>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {v.vehicle_type === 'Truck' ? <Truck className="h-5 w-5 text-blue-600" /> : <Car className="h-5 w-5 text-green-600" />}
                        <CardTitle className="text-lg">{v.vehicle_number}</CardTitle>
                      </div>
                      <div className="flex gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Documents"
                          onClick={() => setDocsVehicle(v.vehicle_number)}
                        >
                          <FolderOpen className="h-4 w-4 text-blue-700" />
                        </Button>
                        <Button variant="ghost" size="icon" onClick={() => startEdit(v)}><Pencil className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" onClick={() => handleDelete(v.id)}><Trash2 className="h-4 w-4 text-red-500" /></Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Type</span>
                      <Badge variant="outline">{v.vehicle_type}</Badge>
                    </div>
                    {v.model && (
                      <div className="flex justify-between">
                        <span className="text-gray-500">Model</span>
                        <span>{v.model}</span>
                      </div>
                    )}
                    {v.capacity_tons && (
                      <div className="flex justify-between">
                        <span className="text-gray-500">Capacity</span>
                        <span>{Number(v.capacity_tons)} Tons</span>
                      </div>
                    )}

                    {(fieldExpiries.length > 0 || vehicleDocs.length > 0) && (
                      <div className="border-t pt-2">
                        <div className="mb-1 flex items-center justify-between">
                          <p className="text-xs font-medium text-gray-500">Docs &amp; expiry</p>
                          <button
                            type="button"
                            className="text-xs font-medium text-blue-700 hover:underline"
                            onClick={() => setDocsVehicle(v.vehicle_number)}
                          >
                            {vehicleDocs.length} file{vehicleDocs.length === 1 ? '' : 's'}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {fieldExpiries.map((item) => {
                            const status = expiryStatus(item.date);
                            return (
                              <span
                                key={item.label}
                                className={cn('rounded border px-1.5 py-0.5 text-[10px]', expiryBadgeClass(status))}
                              >
                                {item.label} {item.date ? formatDate(item.date) : ''}
                              </span>
                            );
                          })}
                          {vehicleDocs
                            .filter((d) => d.doc_type === 'Checkpost Tax')
                            .slice(0, 4)
                            .map((d) => {
                              const status = expiryStatus(d.expires_on);
                              return (
                                <span
                                  key={d.id}
                                  className={cn('rounded border px-1.5 py-0.5 text-[10px]', expiryBadgeClass(status))}
                                >
                                  {d.state || 'Checkpost'}
                                  {d.expires_on ? ` ${formatDate(d.expires_on)}` : ''}
                                </span>
                              );
                            })}
                        </div>
                      </div>
                    )}

                    {loans.length > 0 && (
                      <div className="pt-2 border-t">
                        <p className="text-xs font-medium text-gray-500 mb-1">Loan Info</p>
                        {loans.map((loan: any, i: number) => (
                          <div key={i} className="text-xs space-y-1">
                            <div className="flex justify-between">
                              <span>Bank: {loan.bank_name}</span>
                              {loan.monthly_emi && <span>EMI: {formatCurrency(Number(loan.monthly_emi))}</span>}
                            </div>
                            {loan.loan_amount && <div>Loan: {formatCurrency(Number(loan.loan_amount))}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
        {!loading && vehicles.length > 0 && (
          <Card>
            <PaginationControls
              page={page}
              pageSize={pageSize}
              totalItems={totalVehicles}
              totalPages={totalPages}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </Card>
        )}
      </div>
    </div>
  );
}
