-- ---------------------------------------------------------------------------
-- El canal "Default" hereda la configuración GLOBAL existente.
--
-- `20261224013620_multiscreen_engine` creó el canal Default con valores fijos
-- (volume=80, muted=1, tickerEnabled=1). Como el canal tiene precedencia sobre
-- los valores por defecto, eso SUSTITUÍA las preferencias que el cliente ya
-- tenía (volumen, silencio, ticker) en todas las pantallas migradas.
--
-- Esta migración corrige el caso no destructivo: solo actúa sobre el canal
-- 'channel-default' y solo si conserva los valores de fábrica, de modo que no
-- pisa una configuración que el administrador ya haya cambiado a mano.
-- ---------------------------------------------------------------------------
UPDATE "Channel"
SET "volume" = COALESCE((SELECT "audioVolume" FROM "Settings" WHERE "id" = 'main'), "volume"),
    "muted" = COALESCE((SELECT "audioMuted" FROM "Settings" WHERE "id" = 'main'), "muted"),
    "tickerEnabled" = COALESCE((SELECT "tickerEnabled" FROM "Settings" WHERE "id" = 'main'), "tickerEnabled")
WHERE "id" = 'channel-default'
  AND "volume" = 80
  AND "muted" = 1
  AND "tickerEnabled" = 1;
