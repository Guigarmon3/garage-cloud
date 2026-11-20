-- 0006_top_pick.sql
-- Marca el coche que recomiendas por encima del resto y guarda el motivo.
-- Solo puede haber un #1 por usuario: el PATCH limpia los demás.

ALTER TABLE cars ADD COLUMN top_pick INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cars ADD COLUMN top_pick_why TEXT;
