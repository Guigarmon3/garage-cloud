-- 0004_negotiation.sql
-- Guarda la negociación de cada coche en columnas propias en vez de dentro de
-- las notas: precio que pide, lo que ofertarías, tu precio máximo, la frase
-- que le dirías y el por qué.

ALTER TABLE cars ADD COLUMN nego_ask INTEGER;
ALTER TABLE cars ADD COLUMN nego_offer INTEGER;
ALTER TABLE cars ADD COLUMN nego_max INTEGER;
ALTER TABLE cars ADD COLUMN nego_pitch TEXT;
ALTER TABLE cars ADD COLUMN nego_why TEXT;
