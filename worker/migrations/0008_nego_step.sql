-- 0008_nego_step.sql
-- La segunda oferta: lo que subes si el vendedor rechaza la apertura, para
-- poder seguir negociando sin dispararte hasta el techo.

ALTER TABLE cars ADD COLUMN nego_step INTEGER;
