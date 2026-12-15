-- Extra master expiry fields filled from RTO / Vehicle Search screenshots

ALTER TABLE vehicles
  ADD COLUMN IF NOT EXISTS fitness_expiry DATE,
  ADD COLUMN IF NOT EXISTS tax_expiry DATE;
