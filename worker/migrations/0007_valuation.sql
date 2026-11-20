-- 0007_valuation.sql
-- La valoración de cada coche: lo que vale en el mercado, el suelo por el que
-- esperas cerrarlo y lo que cuesta la comprobación antes de comprar. El precio
-- objetivo y el techo siguen en nego_offer y nego_max.

ALTER TABLE cars ADD COLUMN val_value INTEGER;
ALTER TABLE cars ADD COLUMN val_floor INTEGER;
ALTER TABLE cars ADD COLUMN val_check INTEGER;
ALTER TABLE cars ADD COLUMN val_note TEXT;
