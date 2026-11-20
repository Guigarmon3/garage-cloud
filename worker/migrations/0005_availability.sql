-- 0005_availability.sql
-- Guarda cuándo se comprobó por última vez si el anuncio seguía a la venta.
-- El estado (is_active) ya existía; así la ficha puede decir «Comprobado hace…».

ALTER TABLE cars ADD COLUMN last_checked_at TEXT;
