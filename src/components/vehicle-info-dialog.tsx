'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Loader2, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { supabase, type Vehicle } from '@/lib/supabase';
import {
  buildExpiryAlerts,
  expiryBadgeClass,
  expiryStatus,
  fetchVehicleDocuments,
  type DocExpiryAlert,
} from '@/lib/vehicle-documents';
import { VehicleDocumentsPanel } from '@/components/vehicle-documents-panel';

const EXPIRY_FIELDS: { key: keyof Vehicle; label: string }[] = [
  { key: 'insurance_expiry', label: 'Insurance' },
  { key: 'permit_expiry', label: 'Permit' },
  { key: 'puc_expiry', label: 'PUC' },
  { key: 'fitness_expiry', label: 'Fitness' },
  { key: 'tax_expiry', label: 'Tax' },
];

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function VehicleInfoDialog({ open, onOpenChange }: Props) {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(false);
  const [docsVehicle, setDocsVehicle] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    const [{ data: veh, error }, docsResult] = await Promise.all([
      supabase.from('vehicles').select('*').order('vehicle_number'),
      fetchVehicleDocuments(),
    ]);
    setLoading(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setVehicles((veh || []) as Vehicle[]);
    if (docsResult.error && docsResult.error !== 'missing-table') {
      toast.error(docsResult.error);
    }
    // stash docs via alerts only — keep docs in alerts build
    setDocCache(docsResult.data);
  }

  const [docCache, setDocCache] = useState<Awaited<ReturnType<typeof fetchVehicleDocuments>>['data']>([]);

  useEffect(() => {
    if (open) void load();
  }, [open]);

  const alerts = useMemo(
    () => buildExpiryAlerts({ vehicles, documents: docCache }),
    [vehicles, docCache],
  );

  const alertsByVehicle = useMemo(() => {
    const map = new Map<string, DocExpiryAlert[]>();
    for (const a of alerts) {
      const list = map.get(a.vehicle_number) || [];
      list.push(a);
      map.set(a.vehicle_number, list);
    }
    return map;
  }, [alerts]);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[90vh] max-w-lg flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
          <DialogHeader className="shrink-0 border-b px-4 py-3 pr-12 sm:px-5">
            <DialogTitle className="flex items-center gap-2">
              <Truck className="h-5 w-5 text-blue-700" />
              Vehicle info
              {alerts.length > 0 && (
                <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                  {alerts.length} expiring
                </Badge>
              )}
            </DialogTitle>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-gray-500">
                Insurance, permit, PUC, fitness &amp; tax for each truck
              </p>
              <Link
                href="/vehicles"
                className="text-xs font-medium text-blue-700 hover:underline"
                onClick={() => onOpenChange(false)}
              >
                Open Vehicles page
              </Link>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading…
              </div>
            ) : vehicles.length === 0 ? (
              <p className="py-10 text-center text-sm text-gray-500">No vehicles yet</p>
            ) : (
              <ul className="space-y-2">
                {vehicles.map((v) => {
                  const vehicleAlerts = alertsByVehicle.get(v.vehicle_number) || [];
                  const hasIssue = vehicleAlerts.some((a) => a.status === 'expired' || a.status === 'soon');
                  return (
                    <li
                      key={v.id}
                      className={cn(
                        'rounded-lg border bg-white p-3 text-sm',
                        hasIssue ? 'border-amber-200' : 'border-gray-200',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-gray-900">{v.vehicle_number}</span>
                            <Badge variant="outline">{v.vehicle_type}</Badge>
                            {v.model && <span className="text-xs text-gray-500">{v.model}</span>}
                          </div>
                          {(v.chassis_number || v.engine_number) && (
                            <p className="mt-1 text-[11px] text-gray-500">
                              {v.chassis_number ? `Chassis ${v.chassis_number}` : ''}
                              {v.chassis_number && v.engine_number ? ' · ' : ''}
                              {v.engine_number ? `Engine ${v.engine_number}` : ''}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap gap-1">
                            {EXPIRY_FIELDS.map(({ key, label }) => {
                              const date = v[key] as string | null | undefined;
                              if (!date) {
                                return (
                                  <span
                                    key={label}
                                    className="rounded border border-dashed border-gray-200 px-1.5 py-0.5 text-[10px] text-gray-400"
                                  >
                                    {label} —
                                  </span>
                                );
                              }
                              const status = expiryStatus(date);
                              return (
                                <span
                                  key={label}
                                  className={cn('rounded border px-1.5 py-0.5 text-[10px]', expiryBadgeClass(status))}
                                >
                                  {label} {formatDate(date)}
                                </span>
                              );
                            })}
                          </div>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="shrink-0"
                          onClick={() => setDocsVehicle(v.vehicle_number)}
                        >
                          Docs
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {docsVehicle && (
        <VehicleDocumentsPanel
          vehicleNumber={docsVehicle}
          open={!!docsVehicle}
          onOpenChange={(o) => {
            if (!o) {
              setDocsVehicle(null);
              void load();
            }
          }}
          onChanged={() => void load()}
        />
      )}
    </>
  );
}

/** Compact header button that opens VehicleInfoDialog */
export function VehicleInfoButton() {
  const [open, setOpen] = useState(false);
  const [alertCount, setAlertCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [{ data: veh }, docsResult] = await Promise.all([
        supabase.from('vehicles').select('vehicle_number, insurance_expiry, permit_expiry, puc_expiry, fitness_expiry, tax_expiry'),
        fetchVehicleDocuments(),
      ]);
      if (cancelled) return;
      const alerts = buildExpiryAlerts({
        vehicles: (veh || []) as Vehicle[],
        documents: docsResult.data,
      });
      setAlertCount(alerts.length);
    })().catch(() => { /* ignore */ });
    return () => { cancelled = true; };
  }, [open]);

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)} className="relative">
        <Truck className="mr-2 h-4 w-4" />
        Vehicle info
        {alertCount > 0 && (
          <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-semibold text-white">
            {alertCount > 99 ? '99+' : alertCount}
          </span>
        )}
      </Button>
      <VehicleInfoDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
