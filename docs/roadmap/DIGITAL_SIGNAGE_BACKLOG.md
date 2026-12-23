# Backlog de evolución de cartelería digital de ViewLBA

**Base:** auditoría de main 3b5715d0a241608b2e730df2a7cd8ead4ee2d417.  
**Estado:** propuesta. Ningún punto de este backlog se considera implementado por estar escrito aquí.

## 1. Principios de priorización

- Primero fiabilidad de lo que ya existe; después ampliar la superficie funcional.
- Una función no se marca DONE por existir un modelo o un botón: necesita test, criterio de aceptación y evidencia.
- No mezclar editor de layouts, reproductor, scheduler y Odoo en una sola PR gigante.
- Todas las migraciones son versionadas; nunca cambiar producción con db push.
- Las pantallas actuales deben seguir funcionando durante la transición.
- No introducir dependencia de nube para publicar contenido local.

Esfuerzo aproximado: XS (menos de 1 día), S (1–3 días), M (3–7 días), L (más de una semana). Es una orientación de planificación, no una promesa de tiempo.

## 2. P0 — Bloqueos y base del producto

| ID | Trabajo | Esfuerzo | Dependencias | Criterio de aceptación |
|---|---|---:|---|---|
| P0-01 | Corregir suite de temas que falla al usar DB temporal | S | Ninguna | __setThemeDbForTests recibe cliente temporal y se resetea en cleanup; 17 fallos actuales resueltos; CI verde. |
| P0-02 | Especificar perfil por pantalla | M | Modelo Screen actual | Cada Screen obtiene asignación de publicación, layout y playlist; no existe filtración de contenido entre TVs. |
| P0-03 | Endpoint player/config y publicación versionada | M | P0-02 | API devuelve solo contenido autorizado a esa pantalla, versión, manifest y fallback. |
| P0-04 | Primer layout engine declarativo | L | P0-02, schema de widgets | Renderiza layout por JSON validado; zonas normalizadas; ningún HTML/JS arbitrario; preview coincide con TV. |
| P0-05 | Modelo de biblioteca de medios | M | Contrato MediaAsset | Metadatos, checksum, tipo, tamaño, poster, estado, vigencia y referencias. |
| P0-06 | Playlists y elementos | M | P0-05 | Orden, duración, transición, repetición, fit, volumen y versionado; se puede previsualizar. |
| P0-07 | Scheduler por pantalla | L | P0-02, P0-04, P0-06 | Horarios, fechas, día de semana, rangos nocturnos, zona America/Havana, conflictos deterministas. |
| P0-08 | Cache manager de assets | L | P0-03, P0-05 | Descarga anticipada, SHA-256, cuota, atomic swap, último bundle válido y prueba de desconexión real. |
| P0-09 | Prueba de tres players reales | M | P0-02 a P0-08 | Tres pantallas con contenido diferente durante al menos 24 h, reinicio y pérdida de servidor sin pantalla negra. |
| P0-10 | Guía y plantilla de despliegue LXC | S | Instalador Linux | Contenedor, puertos, bind mounts, systemd, backups y firewall verificados en Proxmox de pruebas. |

**Gate P0:** CI de calidad, integración y E2E en verde; tres players reales con publicaciones diferentes; último bundle/medios offline disponible; restauración del servidor probada.

## 3. P1 — Publicidad dinámica y operación diaria

| ID | Trabajo | Esfuerzo | Dependencias | Criterio de aceptación |
|---|---|---:|---|---|
| P1-01 | Editor de layouts visual | L | P0-04 | Drag/resize, guías, capas, undo/redo, save draft, preview y publicar. |
| P1-02 | Plantillas de menú de restaurante | M | P0-05, P0-06 | Categorías, nombre, descripción, precio, imagen, disponibilidad y orden. |
| P1-03 | Campañas de promoción | M | P0-07 | Fechas, reglas, targets, prioridades y estados draft/published/expired. |
| P1-04 | Interrupciones overlay/takeover/replace | L | P1-03 | La campaña interrumpe según política y reanuda el item/offset correcto. |
| P1-05 | Mensajes aleatorios controlados | S | P0-07 | No repetir de inmediato, no mostrar vencidos, frequency cap y exclusión de mensajes de emergencia. |
| P1-06 | Rotación de menú por desayuno/almuerzo/cena | M | P0-06, P0-07 | Menú cambia sin intervención según hora local y excepciones del día. |
| P1-07 | Soporte de audio independiente | M | P0-05, player | Playlists de audio, volumen por zona/pantalla, horarios, fallback y pruebas de autoplay. |
| P1-08 | Test/health de navegador por pantalla | M | P0-02 | Capacidades multimedia, resolución, espacio cache, hora, errores recientes. |
| P1-09 | Informes de reproducción | M | Player y contrato PlaybackLog | Inicio, fin, error, interrupción y publicación con retención/exportación. |
| P1-10 | Preview en panel de cada pantalla | M | P0-03, P0-04 | Preview protegido que no interfiere con la emisión real; captura optativa. |

## 4. P1 — Odoo y flujo de cocina

| ID | Trabajo | Esfuerzo | Dependencias | Criterio de aceptación |
|---|---|---:|---|---|
| ODOO-01 | Inventario de edición, módulos y modelos reales | S | Acceso de lectura a Odoo de prueba | Informe de endpoint, módulos, modelos, campos, ACL y estados observables. |
| ODOO-02 | OdooSignageAdapter solo lectura | M | ODOO-01 | Conexión server-to-server, credencial segura, timeout, backoff, dedupe y DTO. |
| ODOO-03 | Kitchen widget por estación | M | ODOO-02, P0-04 | Muestra solo estación configurada, ticket, mesa, platos, cantidades y estado permitido. |
| ODOO-04 | Cache de pedidos con estado stale | M | ODOO-02 | Fallo Odoo no rompe menús; pedidos antiguos se marcan stale/expiran según TTL. |
| ODOO-05 | Addon Community propio si faltan etapas | L | ODOO-01 | Flujo de cocina con estados y ACL probado sobre copia anonimizada, sin alterar ventas/pagos. |
| ODOO-06 | Notificación por evento/bus con polling fallback | L | ODOO-02 | Eventos idempotentes, sin pérdida ni duplicado y con reconciliación. |

**Gate Odoo:** contrato de modelos y campos verificado en la base exacta; no hay datos personales ni financieros en la TV; si Odoo cae, ViewLBA continúa.

## 5. P2 — Diferenciadores útiles

| ID | Trabajo | Esfuerzo | Criterio de aceptación |
|---|---|---:|---|
| P2-01 | Grupos de pantallas | M | Una playlist/layout se asigna a varias pantallas y puede tener excepciones por TV. |
| P2-02 | Sincronización temporal de varias pantallas | L | El mismo item cambia en un instante coordinado; medición de desvío y tolerancia. |
| P2-03 | QR por campaña/plato | S | QR local/externo validado, zona segura y versión de contenido. |
| P2-04 | Menús por disponibilidad | M | Plato oculto cuando el administrador lo marca agotado; sin confiar en un dato stale. |
| P2-05 | Avisos de operación y emergencia | M | Mensaje prioritario, expiración, auditoría, destinatarios y confirmación en panel. |
| P2-06 | Inventario visual de assets | M | Huérfanos, tamaño, uso, último uso y borrado seguro tras verificar referencias. |
| P2-07 | Modo de alto contraste y accesibilidad | S | Texto legible desde distancia y control de animaciones/movimiento. |
| P2-08 | Import/export de publicación por USB | M | Manifiesto firmado/verificado, checksums, preview y rollback sin Internet. |
| P2-09 | Integración de clima/feed local opcional | M | Caché y stale badge; ninguna dependencia externa bloquea la pantalla. |
| P2-10 | Métricas de campaña | M | Reproducciones observadas por pantalla y periodo; no inferir audiencia real. |

## 6. P3 — Solo cuando el negocio lo justifique

- Video-wall de varios paneles con sincronización de frames.
- Interactividad táctil, pedidos por QR o menú navegable.
- Control de encendido/apagado de TV por HDMI-CEC o hardware compatible.
- Analítica de atención/audiencia: no priorizar ni activar vigilancia por cámara sin una razón de negocio, política de privacidad y revisión legal.
- Automatización mediante IA para proponer promociones a partir de ventas: empezar como recomendación no automática y con revisión humana.
- Feeds sociales y streaming externos: opcionales, con cache, derechos y fallback.

## 7. Secuencia de entregas

### Entrega A — Auditoría/estabilidad
- Corregir los 17 tests fallidos actuales en almacenamiento de temas.
- Confirmar CI verde y documentar las limitaciones físicas que aún no se han probado.
- Revisar la rama feature/production-master-audit por separado; no mezclarla automáticamente.

### Entrega B — Tres pantallas realmente distintas
- Asignación individual.
- Publicación versionada.
- Layout básico por widgets.
- Configuración independiente de tres TVs.

### Entrega C — CMS de contenido
- Biblioteca de medios.
- Playlists y menú.
- Editor y preview.
- Cache de archivos.

### Entrega D — Programación y campañas
- Calendario.
- Prioridad.
- Overlays/takeover.
- Reanudación, límites y aleatoriedad controlada.

### Entrega E — Odoo y operación
- Inventario de edición/módulos.
- Adaptador de solo lectura.
- Widget de cocina.
- LXC, backups, métricas y prueba de operación larga.

### Entrega F — Avanzado
- Audio independiente.
- Grupos sincronizados.
- Proof-of-play y reportes.
- Funciones adicionales según uso real.

## 8. Definition of Done común

Un ítem no está terminado hasta que:
- schema/migración y validadores están versionados;
- UI admin y player tienen estados de loading/empty/error/offline;
- los permisos y datos enviados se revisaron;
- unit tests cubren lógica y límites;
- integración prueba rutas y persistencia;
- E2E prueba el flujo usuario/pantalla;
- CI termina verde en la rama;
- documentación operativa explica recuperación;
- se valida en el dispositivo real cuando depende del navegador/hardware;
- rollback y compatibilidad con publicaciones viejas están definidos.

No fusionar ni desplegar por el mero hecho de que todos los tests locales pasen. Los checks requeridos del repositorio y una prueba de sitio son gates separados.
