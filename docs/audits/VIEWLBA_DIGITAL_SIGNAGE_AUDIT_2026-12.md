# Auditoría de ViewLBA: cartelería digital, menús, streaming y evolución

**Fecha:** 23 de diciembre de 2026  
**Repositorio:** https://github.com/Lean031110/View_LBA  
**Rama auditada:** main  
**Commit auditado:** 3b5715d0a241608b2e730df2a7cd8ead4ee2d417  
**Versión de package.json observada:** 3.2.3  
**Rama para esta documentación:** docs/digital-signage-audit-2026-12

## 1. Resumen ejecutivo

ViewLBA ya es una aplicación de señalización digital real y relativamente completa. No parte de cero. En el código auditado hay una pantalla TV, panel de administración, contenido de promociones y platos, horario comercial, ticker, redes sociales, temas visuales, gestión de varias pantallas, audio por pantalla, streaming RTMP/HTTP-FLV, HLS externo, emparejamiento seguro, comunicación en tiempo real, copia local del último contenido, instaladores, backups y pruebas automatizadas.

La diferencia esencial es que el producto actual es una **pantalla compuesta con módulos fijos**, no todavía un motor general de cartelería digital. Las tres TVs pueden registrarse, identificarse y supervisarse por separado, pero el contenido principal que reciben procede de un bundle global y se representa mediante la misma composición. El esquema de datos no muestra una asignación de layout/playlist a cada TV.

Para el objetivo de Lo D’ Leo —tres televisores de 45 pulgadas que puedan mostrar programaciones y composiciones completamente distintas— las brechas fundamentales son:

1. Configuración de contenido y layout asociada a cada pantalla.
2. Motor de layouts con zonas arbitrarias y widgets reutilizables.
3. Biblioteca de medios independiente de promociones y platos.
4. Playlists genéricas con orden, duración, transiciones, repetición y mezcla controlada.
5. Programador de contenidos y campañas por pantalla, grupo, fecha y horario.
6. Eventos prioritarios que puedan cubrir una zona o tomar la pantalla completa y luego reanudar exactamente lo anterior.
7. Caché persistente de los archivos de medios, no solo del JSON de contenido y del shell web.
8. Adaptador seguro para Odoo 19 y, si la edición Community no ofrece estados de cocina útiles, un módulo propio para registrar el flujo de preparación.
9. Verificación en los modelos reales de televisores/navegadores y un procedimiento de operación en Proxmox LXC.

**Recomendación:** evolucionar la arquitectura existente de forma incremental. No sustituir el stack, ni introducir Xibo dentro del producto, ni copiar funcionalidades o diseños propietarios. Adoptar patrones comunes del sector y diseñar modelos, interfaces y lógica propios.

---

## 2. Alcance, método y límites

Se revisaron el árbol del repositorio, README y documentación operativa, esquema Prisma, componentes de display, rutas API relevantes, service worker, servicios realtime y stream, gestión de medios, configuración de seguridad, tests E2E y metadatos de CI disponibles para el commit auditado.

Archivos relevantes inspeccionados:

- README.md, README-LAN.md, MISSION.md, package.json y .env.example.
- prisma/schema.prisma.
- src/components/display/TvDisplay.tsx.
- src/components/display/StreamPlayer.tsx.
- src/components/display/PromotionsCarousel.tsx.
- src/components/display/DishOfTheDay.tsx.
- src/components/display/DailySchedule.tsx.
- src/components/display/Clock.tsx.
- src/app/api/content/route.ts.
- src/app/api/admin/promotions/route.ts.
- src/app/api/admin/schedules/route.ts.
- src/app/api/admin/screens/route.ts y src/app/api/admin/screens/[id]/route.ts.
- src/app/api/upload/route.ts y src/lib/media.ts.
- public/sw-tv.js.
- mini-services/realtime-service/.
- mini-services/stream-service/.
- next.config.ts, src/lib/env.ts y src/lib/themes/store.ts.
- docs/ARCHITECTURE.md, docs/TV_SETUP.md, docs/OBS_SETUP.md, docs/OPERATIONS.md, docs/SECURITY.md.
- e2e/tv.spec.ts, e2e/screens.spec.ts y e2e/stream.spec.ts.
- PRODUCTION_AUDIT.md, PRODUCTION_PLAN.md y PRODUCTION_READINESS.md.

**Límite:** esto es una auditoría estática del commit identificado y una lectura de los resultados de GitHub Actions asociados a él. No se ejecutó el proyecto localmente, no se probó ninguna de las tres TVs físicas, no se conectó al Odoo del restaurante y no se verificaron sus módulos instalados. Una función descrita en README o en un documento se considera documentada; solo se considera probada cuando existe evidencia de test o ejecución identificable.

---

## 3. Qué existe hoy

| Área | Estado observado en main | Alcance real / límite |
|---|---|---|
| Display TV | Implementado | Composición fija; no editor libre de zonas. |
| Tres o más pantallas | Identidad y supervisión implementadas | Las pantallas se registran separadamente, pero no tienen todavía una programación editorial completa e independiente. |
| Emparejamiento | Implementado | Código temporal de seis dígitos y token de pantalla almacenado como hash en servidor. |
| Streaming local | Implementado | OBS → RTMP → servicio stream → HTTP-FLV interno → proxy de Next.js → mpegts.js. |
| Streaming externo | Implementado | HLS con hls.js o reproducción directa de vídeo según configuración. Compatibilidad depende del cliente. |
| Audio | Parcialmente implementado | Audio incluido con la emisión y selección de salida por TV cuando el navegador admite setSinkId; no existe una biblioteca completa de música/audio independiente. |
| Promociones | Implementadas | Fechas/horas de vigencia, duración del carrusel, badge, imagen, texto y precio. No es un motor de campañas interruptivas. |
| Plato del día | Implementado | Selección por día/fecha y carrusel de sugerencias. No es un catálogo completo con playlist propia. |
| Horarios | Implementados | Son bloques de horario comercial/comida que se muestran en la cabecera; no son un calendario general de playlists. |
| Ticker | Implementado | Mensajes de texto ordenados; no hay reglas de rotación aleatoria ni prioridad de mensajes. |
| Reloj | Implementado | Formato, fecha, día, segundos y zona horaria; la evaluación de promos y platos usa Settings.timezone. |
| Temas | Implementados | Temas integrados e importables con definición declarativa validada; no equivalen a layouts arbitrarios. |
| Medios | Parcialmente implementados | Upload de imágenes y vídeo con validación de firmas/tipo, límites y cuota; no hay biblioteca/playlist multimedia general. |
| Offline | Parcialmente implementado | Último bundle de contenido y shell pueden recuperarse; los archivos subidos por /api/files no están incluidos en el contrato de caché del SW. |
| Programación | Parcialmente implementada | Ventanas de vigencia para promociones y selección de platos/horarios. No hay scheduler de campañas y playlists. |
| Monitorización | Parcialmente implementada | Heartbeat, estado online, resolución, estado de stream y métricas del reproductor. No hay proof-of-play completo ni captura/monitor remoto del fotograma. |
| Odoo | No encontrado en el código auditado | No hay adaptador, configuración, endpoint, servicio ni modelos de sincronización Odoo. |
| Proxmox LXC | No documentado de forma específica | Hay despliegue Linux con systemd, layout de directorios y firewall; falta guía de contenedor Proxmox. |
| Pruebas | Amplias en áreas existentes | E2E cubre TV, pairing, realtime, stream, offline del bundle y audio fallback. No cubre TVs físicas ni las nuevas capacidades propuestas. |

### 3.1 La composición actual de TV

TvDisplay.tsx organiza la pantalla aproximadamente así:

- Cabecera: reloj, horario del día y logo.
- Área principal: dos columnas cuyo ancho depende de Settings.streamRatio.
- Columna editorial: carrusel de promociones y sugerencias/plato.
- Columna de vídeo: StreamPlayer.
- Zona inferior: redes sociales y ticker.
- Capas adicionales: watermark de licencia y selector de pantalla.

Esto permite ajustar el aspecto general y el porcentaje del stream, pero no permite arrastrar widgets libremente, crear 3/4/5 zonas, construir composiciones completamente distintas para cada televisor o programar una pantalla diferente por turno.

### 3.2 Pantallas independientes: distinción importante

El modelo Screen guarda identidad, nombre, ubicación, estado, token de emparejamiento, último contacto, metadatos y salida de audio. La ruta pública /api/content entrega un bundle que incluye settings y colecciones comunes de contenido. TvDisplay utiliza ese contenido común y su layout fijo.

Por tanto:

- **Sí existe:** identidad, presencia, resolución, pairing, comandos y configuración de audio por pantalla.
- **No se verificó:** asignación de un layout, playlist, zona o campaña diferente a cada Screen.
- **Consecuencia:** crear tres registros TV-001/TV-002/TV-003 no basta para que cada TV muestre una programación editorial propia.

Este es el primer cambio de modelo de dominio que debe diseñarse.

---

## 4. Brechas reales frente a lo que pide Lo D’ Leo

### 4.1 Layouts y zonas

**Falta un motor de composición.** El layout actual está escrito en el árbol de componentes y en CSS. No se encontraron entidades de Layout ni LayoutZone en Prisma ni un editor general de zonas.

Debe poder definirse una composición con:
- Una zona principal de vídeo, imagen, stream o menú.
- Reloj y fecha con posición y formato propios.
- Ticker inferior o lateral.
- Logo y elementos de marca.
- Bloques de precio, descripción, QR y llamadas a la acción.
- Widgets de pedidos de cocina, métricas o avisos.
- Capas de promoción superpuestas.

Cada zona necesita límites, orden Z, márgenes, reglas de escala, tipo de contenido permitido y un fallback si el widget falla. No conviene ejecutar HTML/JavaScript arbitrario subido por un operador: se debe usar un catálogo de widgets permitidos y configuración validada.

### 4.2 Playlists y biblioteca multimedia

La aplicación sube ficheros y los asocia a módulos como promociones, plato del día o fallback de stream. No se encontró un modelo general MediaAsset → Playlist → PlaylistItem.

Falta, por tanto:
- Catálogo central con miniatura, duración, tamaño, dimensiones, formato, codec, fecha de vigencia y checksum.
- Carpetas, etiquetas, búsqueda, selección múltiple y vista previa.
- Slides de menú con nombre, descripción, precio, foto y variantes.
- Playlists de imágenes, vídeos, audio y widgets.
- Duración por elemento, transición, ajuste (contain/cover), repetición y orden.
- Duplicar playlist, reutilizar en varias pantallas y calendario de activación.
- Validación previa del medio contra la capacidad del reproductor.

### 4.3 Programador y reglas

El modelo Schedule actual representa horarios del día. No programa la emisión de listas multimedia. Las promociones sí tienen fechas/horas de vigencia; esta es una capacidad útil que debe conservarse y generalizarse.

El nuevo scheduler debe contemplar:
- Día de semana, rango de fechas, fechas concretas y festivos/eventos.
- Ventanas que atraviesan medianoche.
- Zona horaria única del negocio: America/Havana.
- Vigencia y caducidad de medios.
- Pantalla o grupo de destino.
- Prioridad y política de conflictos.
- Repetición, límites de frecuencia y exclusiones.
- Vista previa de “qué se verá ahora” y “qué se verá después”.

### 4.4 Promociones prioritarias y mensajes aleatorios

Promotion tiene un campo priority, pero la ruta GET revisada obtiene los elementos por order ascendente y PromotionsCarousel rota por índice. No se encontró un resolvedor que use priority para interrumpir la programación.

La prioridad almacenada no demuestra que exista una campaña de takeover. Deben implementarse semánticas diferentes:
- Overlay: se superpone sin sustituir el contenido principal.
- Dominación: ocupa toda la pantalla durante un intervalo.
- Reemplazo: sustituye el programa activo durante un periodo y luego lo restaura.
- Aviso urgente: gana frente a promociones normales y puede requerir reconocimiento del administrador.

Para mensajes aleatorios hay que evitar repetir siempre la misma frase o mostrar algo ya vencido. La elección debe considerar ventana de validez, pantalla objetivo, frecuencia máxima, cooldown y un orden pseudoaleatorio controlado.

### 4.5 Offline: el límite actual

public/sw-tv.js cachea la shell y recursos estáticos, y usa network-first con fallback para /api/content. Excluye correctamente datos privados, uploads y streams FLV. El último bundle público puede mantenerse en localStorage con TTL documentado de 24 horas.

**Brecha:** el SW no almacena /api/files ni dispone de un manifiesto de medios a descargar. Cuando el JSON cacheado contiene la URL de una foto o vídeo subido, el archivo puede no estar disponible si cae el servidor. La caché del bundle no equivale a una caché offline completa de la cartelera.

La próxima implementación debe introducir un manifiesto versionado de recursos, descarga anticipada, checksum, cuota y conservación del último paquete válido. El streaming live seguirá necesitando una fuente y una red activa; cuando no exista, se debe mostrar el fallback configurado.

### 4.6 Audio y vídeo

StreamPlayer soporta el audio que acompaña al stream, audio por dispositivo de salida si setSinkId existe, HLS externo y vídeo directo. Esto no sustituye:
- Playlist independiente de audio.
- Música de ambiente por pantalla o zona.
- Volumen y mute por zona, límites seguros y horarios de silencio.
- Audio ducking (bajar música cuando aparece un aviso).
- Subtítulos, pistas alternativas o política de audio para cada contenido.

La subida acepta actualmente formatos como MP4, WebM y OGG, pero extensión/contenedor no certifica qué codec interno puede decodificar cada TV. No asumir que todos los navegadores de televisores soportan H.265, VP9, AV1, MP3 u OGG en las mismas condiciones.

La app debería inspeccionar codecs/metadatos y realizar pruebas de reproducción en los dispositivos reales. Media Capabilities API permite consultar soporte, fluidez estimada y eficiencia energética, pero la prueba de playback real sigue siendo necesaria.

### 4.7 Integración Odoo

No se encontraron referencias a Odoo en el código auditado. No hay sincronización de pedidos ni pantalla de cocina asociada a Odoo.

La integración debe ser un adaptador servidor-a-servidor y entregar a las TVs solo un DTO mínimo. El documento ODOO_19_SIGNAGE_INTEGRATION.md explica las cautelas de edición Community, API y modelos.

---

## 5. Seguridad: lo que ya está bien y qué falta

### Controles existentes identificados

- Validación centralizada de variables de entorno y rechazo de secretos placeholder.
- Sesiones HMAC, invalidación por authVersion, contraseñas con scrypt y rate limiting de login.
- Roles VIEWER, OPERATOR y ADMIN aplicados a rutas administrativas.
- Pairing de TVs con código de corta duración y token aleatorio; el servidor guarda hash.
- Handshake realtime autenticado y CORS limitado a orígenes permitidos.
- Clave RTMP inyectada por servidor en el proxy; no debe llegar al JavaScript de las TVs.
- HTTP-FLV y controles internos ligados a localhost según la arquitectura documentada.
- Validación de upload mediante magic bytes, coherencia de extensión/MIME, límites de tamaño y cuota.
- SVG deshabilitado por defecto, importante por el riesgo de scripts same-origin.
- Protección SSRF en la comprobación de streams externos.
- CSP, nosniff, protección frente a framing, logs redactados y escaneo de secretos en CI.
- Servicios Linux separados, usuario de servicio no privilegiado, directorios de datos externos al árbol de aplicación, systemd, reinicio y backups.

### Endurecimiento recomendado

1. Separar la administración del tráfico de pantallas: panel solo desde una VLAN/subred o equipos de gestión; TV solo necesita rutas públicas específicas, heartbeat y assets.
2. Añadir HTTPS interno cuando la gestión y los navegadores puedan confiar en el certificado local. La documentación actual reconoce despliegue HTTP LAN; no asumir que Secure cookies protegen sesiones HTTP.
3. Revisar CSP con nonce/hash para reducir dependencia de unsafe-inline cuando la arquitectura de Next.js lo permita; probar antes con Report-Only.
4. Aplicar validación MIME/codec también a medios ya almacenados, no solo al upload inicial.
5. Añadir límites por endpoint, protección de concurrencia y cuotas por archivo/usuario para nuevas APIs de playlists y sincronización.
6. Tratar los paquetes de temas, layouts y contenido como entrada no confiable: validar esquema, tamaño, rutas, nombres y tipos; nunca evaluar scripts del paquete.
7. Firmar o verificar los manifiestos de sincronización y usar SHA-256 para detectar medios incompletos o cambiados.
8. No enviar a las TVs tokens administrativos, claves Odoo, clave RTMP, datos personales, logs detallados ni credenciales.
9. Mantener backups externos adicionales a la máquina del servidor y probar restauración completa.
10. Registrar auditoría para publicación, cambio de pantalla asignada, activación de campaña, cambios Odoo y borrado de medios.

**No se recomienda** exponer Odoo, SQLite, :3004, :8000 o :8100 a las TVs ni a Internet. Las TVs deben consumir únicamente el origen local de ViewLBA y los recursos autorizados.

---

## 6. Hallazgo de CI que requiere corrección

La ejecución push asociada al commit auditado (GitHub Actions run **38109063264**) terminó así:

| Job | Resultado |
|---|---|
| E2E Playwright | success |
| Integración API | success |
| Seguridad / dependencias / secretos | success |
| Calidad (lint, tipos, unit + servicios + pipeline) | failure |

Lint, TypeScript y tipos del instalador terminaron correctamente. La etapa de tests unitarios/servicios/pipeline falló y, por ello, el build de producción quedó omitido. El log registra **17 tests fallidos** en tests/themes/store.test.ts y errores SQLite:

    Error code 14: Unable to open the database file

La prueba prepara un SQLite temporal y crea un PrismaClient local. Sin embargo, src/lib/themes/store.ts usa el singleton importado desde src/lib/db.ts, y el test no llama al punto de inyección ya existente __setThemeDbForTests(db). El cliente utilizado por el store puede quedar apuntando a una ruta de base de datos no disponible en el runner. Esta es la hipótesis causal fuertemente respaldada por el código y el error del runner; debe reproducirse y corregirse con una prueba aislada.

**Corrección propuesta:**
- En beforeAll del test, tras crear la DB temporal, llamar a __setThemeDbForTests(db).
- En afterAll, resetear __setThemeDbForTests(null), desconectar el cliente y eliminar el directorio temporal.
- Asegurar limpieza incluso si falla la inicialización.
- Ejecutar solo la suite de temas, luego bun test, lint, typecheck, build y E2E.
- Confirmar nueva corrida de CI verde antes de considerar main listo para nuevas integraciones.

No se cambió ese test en esta rama: este commit contiene documentación de auditoría, no fixes de aplicación.

Evidencia:
https://github.com/Lean031110/View_LBA/actions/runs/38109063264

---

## 7. Estado de ramas y documentación histórica

- main auditado: 3b5715d0a241608b2e730df2a7cd8ead4ee2d417.
- feature/production-master-audit: comparación con main indica 176 commits por delante y 0 por detrás en el momento de la consulta. Es una línea de trabajo distinta; no se incorporó a esta auditoría ni se mezcló con main. Antes de cualquier integración hay que revisar su diff completo, CI, instaladores y cambios de arquitectura.
- Esta auditoría se añadió en una rama dedicada para no contaminar main.

Hay documentación previa que no debe interpretarse como diagnóstico actual sin leer su fecha y commit:
- PRODUCTION_AUDIT.md se identifica como auditoría base del 9 de septiembre de 2026, commit base 48f9583. Sus vulnerabilidades y defectos eran el punto de partida de una misión posterior; muchas correcciones aparecen en el código actual.
- PRODUCTION_READINESS.md está fechado el 12 de septiembre de 2026 y describe la versión 3.0.0, mientras package.json del commit auditado indica 3.2.3. Debe tratarse como fotografía histórica, no como inventario actual.
- PRODUCTION_PLAN.md conserva fases, checks y evidencias de varias fechas. Es útil como historial de decisiones, pero requiere un resumen de estado actual en un documento vivo.

No borrar ni reescribir las auditorías históricas. Cuando se actualicen, agregar fecha, commit y estado para conservar trazabilidad.

---

## 8. Contraste y correcciones al informe de investigación suministrado

1. **info-beamer y piSignage no son el mismo producto.** Son proyectos/proveedores separados. Ambos muestran patrones interesantes, pero hay que distinguir sus licencias, clientes y planes.
2. **PiSignage tiene generaciones con distinto alcance y licencia.** Su README diferencia el servidor open source legado 3.x del self-hosted 5.x con licencia y funciones adicionales. Algunas funciones modernas no están presentes en el servidor legado; determinados players web/Android pueden ignorar reglas de calendario específicas.
3. **No afirmar que H.264/H.265/MP3/OGG funcionará en cualquier Smart TV.** Los contenedores y codecs no equivalen a capacidad real del navegador. Validar el codec, perfil, resolución, bitrate y decodificación de cada dispositivo.
4. **YouTube y embeds externos no son una estrategia offline.** Pueden depender de Internet, cookies, políticas de reproducción automática, cambios del proveedor y condiciones del servicio. Para operación local, mantener archivos propios/licenciados y streams locales.
5. **Odoo no debe integrarse suponiendo que existe restaurant.order.** El conjunto de modelos y campos debe consultarse en la base y módulos concretos. Odoo 19 publica documentación de Preparation Display, pero eso no garantiza que la funcionalidad esté instalada o incluida en Community.
6. **Odoo 19 incorpora External JSON-2.** La documentación oficial indica disponibilidad para planes Custom de Odoo Online; para Community autohospedado debe comprobarse el endpoint en el despliegue real. Las APIs RPC tradicionales XML-RPC y JSON-RPC están deprecadas en 19 y tienen retirada programada para Odoo 22 / Odoo Online 21.1. No diseñar un conector nuevo sin estrategia de migración.
7. **Una prioridad entera no equivale a un motor de interrupciones.** El campo priority de Promotion no implementa por sí solo dominación, overlay, caducidad, frecuencia, pausa ni reanudación.
8. **Un service worker que guarda JSON no garantiza que la cartelera completa funcione offline.** También deben estar disponibles las imágenes, vídeos, fuentes, thumbnails, manifiestos y recursos de tema.
9. **La pantalla de cocina de Odoo es un flujo operativo, no un simple ticker.** Debe definir qué estado es autoridad, cómo se registran cambios, cuándo se archivan pedidos y qué datos se muestran sin exponer información de clientes.

---

## 9. Arquitectura recomendada y orden de implementación

Se recomienda conservar el stack actual y sumar módulos delimitados. La prioridad inicial no es vídeo-wall ni analítica avanzada; es conseguir que cada una de las tres pantallas tenga programación propia, layouts flexibles y medios realmente disponibles offline.

Orden propuesto:

1. Corregir la suite de temas y recuperar CI verde en main.
2. Definir ScreenProfile/ScreenAssignment: una TV recibe un perfil de contenido, layout y horario.
3. Implementar motor de layouts con zonas/widgets declarativos y seguros.
4. Crear biblioteca de medios y playlists genéricas.
5. Crear scheduler de programación por pantalla y zona horaria.
6. Crear motor de campañas prioritarias con reanudación y límites de frecuencia.
7. Implementar cache manager de recursos multimedia offline.
8. Incorporar adapter Odoo solo en servidor, empezando con lectura y datos sanitizados.
9. Añadir métricas, proof-of-play, alertas y monitor de estado.
10. Desplegar en LXC de prueba y validar en cada navegador de TV durante operación prolongada.

La arquitectura y el detalle de aceptación están en los documentos enlazados desde DIGITAL_SIGNAGE_INDEX.md.

---

## 10. Fuentes externas consultadas

Consulta: 23 de diciembre de 2026. Documentación oficial o repositorios de los proyectos cuando fue posible.

- Xibo — Playlists: https://account.xibosignage.com/manual/en/layouts_editor_playlists
- Xibo — Menu Boards y contenido cacheado por players: https://account.xibosignage.com/manual/en/media_module_menuboards_category.html
- piSignage — funciones, playlists, multizona, eventos, sincronización y diferencia entre servidor open source y self-hosted: https://github.com/colloqi/piSignage
- info-beamer — offline plans, límites y USB import: https://info-beamer.com/doc/offline
- info-beamer — API REST: https://info-beamer.com/doc/api
- info-beamer — reproducción sincronizada: https://info-beamer.com/doc/synced-content
- Odoo 19 — External JSON-2 API: https://www.odoo.com/documentation/19.0/developer/reference/external_api.html
- Odoo 19 — External RPC API y deprecación: https://www.odoo.com/documentation/19.0/developer/reference/external_rpc_api.html
- Odoo 19 — Preparation Display: https://www.odoo.com/documentation/19.0/applications/sales/point_of_sale/preparation.html
- Proxmox VE — Container Toolkit, aislamiento y características LXC: https://pve.proxmox.com/pve-docs/pct.adoc
- MDN — Media Capabilities API: https://developer.mozilla.org/en-US/docs/Web/API/Media_Capabilities_API
- MDN — HTMLMediaElement / canPlayType: https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/canPlayType

La investigación externa identifica patrones, no una obligación de adoptar productos ajenos. Todo el diseño futuro debe ser propio y compatible con la licencia del repositorio y de cada asset incorporado.
