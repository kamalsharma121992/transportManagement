import { supabase } from '@/lib/supabase';

export const VEHICLE_DOCUMENTS_BUCKET = 'vehicle-documents';

const MAX_BYTES = 12 * 1024 * 1024;

const ALLOWED = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

export function validateVehicleDocumentFile(file: File): void {
  const okType =
    ALLOWED.has(file.type)
    || /\.pdf$/i.test(file.name)
    || /\.(png|jpe?g|webp)$/i.test(file.name);
  if (!okType) throw new Error('File must be a PDF or image (JPEG/PNG/WebP)');
  if (file.size > MAX_BYTES) throw new Error('File must be under 12 MB');
}

function fileExtension(file: File): string {
  const fromName = file.name.split('.').pop()?.toLowerCase();
  if (fromName && ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(fromName)) {
    return fromName === 'jpeg' ? 'jpg' : fromName;
  }
  if (file.type === 'application/pdf') return 'pdf';
  if (file.type === 'image/png') return 'png';
  if (file.type === 'image/webp') return 'webp';
  return 'jpg';
}

export function vehicleDocumentStoragePath(
  vehicleNumber: string,
  file: File,
): string {
  const safe = vehicleNumber.replace(/[^\w.-]+/g, '_');
  return `${safe}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${fileExtension(file)}`;
}

export function vehicleDocumentPathFromPublicUrl(url: string): string | null {
  const marker = `/storage/v1/object/public/${VEHICLE_DOCUMENTS_BUCKET}/`;
  const idx = url.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(url.slice(idx + marker.length));
}

export async function uploadVehicleDocumentFile(
  vehicleNumber: string,
  file: File,
): Promise<string> {
  validateVehicleDocumentFile(file);
  const path = vehicleDocumentStoragePath(vehicleNumber, file);
  const { error } = await supabase.storage
    .from(VEHICLE_DOCUMENTS_BUCKET)
    .upload(path, file, { upsert: true, contentType: file.type || undefined });
  if (error) throw error;
  const { data } = supabase.storage.from(VEHICLE_DOCUMENTS_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

export async function removeVehicleDocumentFile(url: string | null | undefined): Promise<void> {
  if (!url) return;
  const path = vehicleDocumentPathFromPublicUrl(url);
  if (!path) return;
  const { error } = await supabase.storage.from(VEHICLE_DOCUMENTS_BUCKET).remove([path]);
  if (error) throw error;
}
