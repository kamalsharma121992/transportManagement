-- Per-vehicle document vault (insurance, permit, PUC, checkpost tax, RC, etc.)

CREATE TABLE IF NOT EXISTS vehicle_documents (
  id SERIAL PRIMARY KEY,
  vehicle_number TEXT NOT NULL REFERENCES vehicles(vehicle_number) ON UPDATE CASCADE ON DELETE CASCADE,
  doc_type TEXT NOT NULL,
  state TEXT,
  title TEXT,
  document_number TEXT,
  issued_on DATE,
  expires_on DATE,
  amount NUMERIC(12, 2),
  notes TEXT,
  file_url TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_vehicle_documents_vehicle ON vehicle_documents(vehicle_number);
CREATE INDEX IF NOT EXISTS idx_vehicle_documents_type ON vehicle_documents(doc_type);
CREATE INDEX IF NOT EXISTS idx_vehicle_documents_expires ON vehicle_documents(expires_on);

ALTER TABLE vehicle_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all on vehicle_documents" ON vehicle_documents;
CREATE POLICY "Allow all on vehicle_documents" ON vehicle_documents FOR ALL USING (true) WITH CHECK (true);

INSERT INTO storage.buckets (id, name, public)
VALUES ('vehicle-documents', 'vehicle-documents', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Allow all on vehicle-documents" ON storage.objects;
CREATE POLICY "Allow all on vehicle-documents"
  ON storage.objects FOR ALL
  USING (bucket_id = 'vehicle-documents')
  WITH CHECK (bucket_id = 'vehicle-documents');
