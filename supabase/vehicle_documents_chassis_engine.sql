-- Chassis / engine on vehicle documents + engine on vehicles master

ALTER TABLE vehicle_documents
  ADD COLUMN IF NOT EXISTS chassis_number TEXT,
  ADD COLUMN IF NOT EXISTS engine_number TEXT;

ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS engine_number TEXT;
