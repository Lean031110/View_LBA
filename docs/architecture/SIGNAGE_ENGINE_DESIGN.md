# Diseño objetivo: motor de cartelería digital de ViewLBA

**Estado:** propuesta arquitectónica, no implementada.  
**Objetivo:** tres pantallas independientes, con capacidad de crecer a más dispositivos sin reescribir el reproductor.

## 1. Principios de diseño

1. Mantener Next.js, React, Prisma/SQLite, Socket.IO y los servicios RTMP/realtime actuales.
2. Separar administración, programación, contenido, composición, reproducción y adaptadores externos.
3. Cada pantalla recibe una **publicación efectiva** calculada para su identidad; no un bundle global idéntico para todas.
4. El servidor decide qué debe mostrarse; el reproductor se limita a descargar, validar, renderizar y reportar.
5. Los contenidos críticos deben seguir disponibles aunque el servidor o la conexión exterior fallen.
6. Ningún layout debe ejecutar código arbitrario aportado por el usuario.
7. Cada estado debe tener fallback explícito y observable.
8. Toda configuración editorial se valida con esquemas versionados y migraciones compatibles.

## 2. Arquitectura lógica

    Panel de administración
       │
       ├── Biblioteca de medios ── Playlists ── Layouts
       │                                  │
       ├── Programador y campañas ────────┤
       │                                  ▼
       └── Asignación por pantalla ── Resolver de publicación
                                          │
                                 API /screen/config
                                          │
                                  Realtime Socket.IO
                                          │
                    ┌─────────────────────┼─────────────────────┐
                    ▼                     ▼                     ▼
                 Player 1              Player 2              Player 3
                 Browser               Browser               Browser
                    │                     │                     │
               Asset cache           Asset cache           Asset cache
                    └─────────────────────┼─────────────────────┘
                                          │
                                 Heartbeat / Playback log

    Odoo 19 ── Adaptador servidor ── Snapshot normalizado ── Widget de cocina
    OBS ── RTMP existente ── Stream service ── Proxy ── Widget de vídeo en vivo

El servidor mantiene el plano de control y los clientes ejecutan el plano de presentación. Odoo y OBS no se conectan directamente al navegador de una TV.

## 3. Modelos de dominio propuestos

Los nombres son conceptuales. Antes de migrar, revisar el esquema actual, definir claves foráneas, índices, borrado y versionado. No crear una tabla nueva para todo si una entidad existente puede evolucionar de forma limpia.

### 3.1 MediaAsset

Representa un archivo físico o una variante reproducible.

Campos conceptuales:
- id, title, description, type: image | video | audio | document.
- storageKey y URL interna; nunca una ruta absoluta enviada al cliente.
- mimeType, container, videoCodec, audioCodec, profile, width, height, fps, bitrate, durationMs.
- sizeBytes, sha256, posterAssetId, thumbnailKey.
- status: pending | processing | ready | rejected | missing.
- createdAt, updatedAt, createdBy, license/source metadata.
- validFrom y validUntil opcionales.

Un asset no debe confundirse con una promoción. Una promoción es una pieza editorial; puede referenciar uno o varios assets. Un archivo puede reutilizarse en varias campañas y playlists.

### 3.2 Playlist y PlaylistItem

Playlist:
- id, name, description, active, loopMode, shuffleMode, version.
- reglas de selección y límites de repetición si se necesitan.

PlaylistItem:
- playlistId, assetId o widgetId, orderIndex, durationMs, transition.
- fit, focalPoint, volume, muted, startOffset, endBehavior.
- optional validFrom/validUntil.

El reproductor debe poder continuar desde el item correcto después de una interrupción temporal; para eso necesita conservar el índice, offset y versión de playlist.

### 3.3 Layout y LayoutZone

Layout:
- id, name, version, aspectRatio, canvasWidth, canvasHeight, background.
- status: draft | published | archived.

LayoutZone:
- id, layoutId, name, x, y, width, height en unidades normalizadas 0..1.
- zIndex dentro de bandas reservadas.
- widgetType de una lista permitida.
- config JSON validado por el schema propio de ese widget.
- fit, safeMargins, minWidth, minHeight, visibility rules y optional audio policy.

Propuesta de widgets iniciales:
- clock/date
- image
- video
- live-stream
- playlist
- dish/menu-card
- promotion
- ticker
- logo
- QR
- social-links
- kitchen-orders
- static-text
- status/connection

Un widget no debe incorporar JavaScript arbitrario, iframes generales ni URLs de terceros libres. Los widgets nuevos se agregan en código, se validan en servidor y luego aparecen en el editor.

### 3.4 ScreenAssignment / ScreenProfile

La entidad Screen existente sigue siendo la identidad física/lógica del reproductor. La asignación editorial debe ir en una entidad separada o en una relación explícita y versionada.

Debe resolver:
- pantalla destino;
- layout publicado;
- playlist o regla de programación;
- zona horaria del negocio;
- perfil de reproducción y de audio;
- fallback de emergencia;
- última publicación entregada y confirmada.

No almacenar una copia mutable del layout en tres pantallas diferentes. Referenciar una versión publicada evita que un cambio de edición a mitad de jornada rompa lo que se está emitiendo.

### 3.5 ScheduleRule / CampaignEvent

ScheduleRule programa la salida habitual. CampaignEvent representa un contenido especial, acotado y con prioridad. Mantenerlos separados hace más fácil entender qué regla ganó.

Una regla debe tener:
- targetType: screen | group | all.
- targetId(s), weekdays, date range, time range, timezone.
- priority, enabled, validFrom, validUntil.
- acción: set-playlist | set-layout | show-overlay | takeover.
- criterios de conflicto y fallback.

CampaignEvent añade:
- start/end, maximumDuration, repeat/frequency cap, cooldown.
- interruptionMode: overlay | takeover | replace.
- resumePolicy: resume-exact | restart-current-item | return-to-schedule.
- allowedScreens y exclusions.
- si requiere aprobación y quién la publicó.

### 3.6 PlaybackLog y ScreenHeartbeat

ScreenHeartbeat describe disponibilidad, no prueba que un asset se haya visto.

PlaybackLog debe capturar:
- screenId, publicationVersion, playlistId, itemId/assetId/widgetId.
- startedAt, endedAt, result, reason, actualDuration, playbackError.
- si fue interrumpido y por qué.
- estado de red/cache al comenzar.

Guardar eventos de reproducción de forma acotada y con política de retención. No registrar datos personales de clientes ni enviar capturas de pantalla a servicios externos.

## 4. Motor de layout

El editor y el reproductor deben usar el mismo renderer para evitar una previsualización diferente de lo emitido.

Requisitos:
- Canvas 16:9 como perfil inicial, con escalado proporcional a resolución real.
- Coordenadas normalizadas, no pixeles físicos del televisor.
- Grid/snap, guías, safe-area, bloqueo de widgets y control de capas.
- Vista previa en 16:9 y al tamaño lógico del TV seleccionado.
- Detectar zonas solapadas no intencionales, zonas fuera del canvas, textos demasiado pequeños y medios que no caben.
- Permitir zonas anidadas solo si se justifica; comenzar con composición plana.
- Resolver fuente, contraste, recorte, tipografía, motion y volumen por widget.
- Tema visual aplicado como tokens y estilos; los temas no deben sobrescribir permisos, rutas o lógica de contenido.
- Fallback independiente por widget: si falla un stream, se muestra su fallback y el resto del layout continúa.

### 4.1 Ejemplo de tres perfiles

La asignación exacta de sala debe configurarse en el panel y no quedar codificada en el programa.

| Perfil ejemplo | Composición |
|---|---|
| Menú principal | Menú/slide de platos en zona dominante, reloj/logo y ticker de avisos. |
| Promociones | Video de marca o plato en zona principal, promociones rotativas, QR y mensajes temporales. |
| Cocina/producción | Vista de pedidos preparada para el personal, estado de sincronización y avisos operativos. |

Cada una debe poder sustituirse por otra programación según horario sin desconectar la pantalla.

## 5. Resolver de programación

No usar un conjunto de if anidados repartidos por el frontend. Crear un resolver de servidor que genere la **publicación efectiva** para una pantalla y una hora determinadas.

Precedencia recomendada, configurable:
1. Emergencia activa / mensaje operativo urgente.
2. Campaña con permiso de takeover.
3. Regla específica de pantalla.
4. Regla de grupo.
5. Regla global del establecimiento.
6. Perfil de respaldo de esa pantalla.

Desempate: prioridad explícita, ventana más específica, inicio más reciente y orden estable. El resultado debe ser determinista y explicar por qué ganó una regla.

Casos que deben probarse:
- Dos reglas con misma hora.
- Regla de pantalla frente a regla global.
- Evento que comienza exactamente al terminar otro.
- Rango que cruza medianoche.
- Cambio de día, mes, año y horario de verano si aplica a otra región.
- Reloj del cliente desfasado.
- Reinicio mientras se muestra un takeover.
- Servidor caído: último plan publicado válido.
- Evento vencido durante desconexión.
- Cambio de zona horaria del restaurante.

Usar America/Havana como valor inicial de negocio, persistido en Settings y comunicado a todos los dispositivos. El cliente no decide la hora de programación con su zona local.

## 6. Interrupciones y promoción de alta prioridad

No basta con poner un entero priority en la tabla. Implementar un estado de reproducción con pila de interrupciones:

- La base mantiene playlist, item y offset actual.
- Overlay añade una capa y no detiene el audio/vídeo de fondo.
- Takeover puede congelar o detener el contenido subyacente, según política.
- Replace temporal sustituye la programación.
- Al concluir, el player aplica la política de reanudación; no vuelve siempre al inicio sin razón.
- Si una campaña se cancela, expira o se revoca, se retira sin dejar capa residual.
- Si dos eventos no pueden coexistir, gana el resolver; nunca dos eventos compiten indefinidamente.

Controles antiabuso:
- duración máxima;
- máximo de reproducciones por hora/día;
- cooldown por campaña y por pantalla;
- prioridad máxima reservada a ADMIN;
- preview y confirmación al publicar;
- auditoría de quién la activó, cuándo y para qué pantallas.

Para mensajes aleatorios utilizar selección ponderada o shuffle determinista con semilla temporal, historial reciente y frecuencia máxima. No repetir un mensaje inmediatamente, no mostrar contenido vencido y no ocultar mensajes urgentes detrás de una selección aleatoria.

## 7. Reproductor multimedia y compatibilidad

ViewLBA ya tiene StreamPlayer para FLV/MSE, HLS/hls.js y vídeo directo. Mantenerlo como un tipo de widget, no confundirlo con todas las fuentes multimedia.

### 7.1 Formatos

No declarar soporte universal por extensión. Registrar contenedor, codec de vídeo y audio, perfil, resolución, fps y bitrate. Un MP4 puede contener codecs distintos. Un archivo WebM no garantiza hardware decode en todos los Smart TV.

Punto de partida para pruebas:
- Vídeo local: MP4 con H.264/AVC y AAC-LC.
- Imágenes: JPEG, PNG y WebP; validar GIF animado por su consumo y legibilidad.
- Audio: MP3/AAC como primera matriz de prueba, y otros formatos solo si el hardware los reproduce bien.
- Streams: conservar el pipeline FLV/HLS actual y medir latencia, estabilidad y consumo.

No hacer transcodificación en el mismo request de reproducción. Si se requiere, usar una cola offline de procesamiento con FFmpeg, límites de CPU/espacio y variantes generadas antes de publicar.

### 7.2 Detección de capacidades

En cada player:
- Capturar modelo del navegador, SO, resolución, devicePixelRatio, codecs declarados y soporte de MSE.
- Consultar HTMLMediaElement.canPlayType() y MediaCapabilities.decodingInfo() cuando exista.
- Hacer una prueba controlada de playback con timeout, eventos error/stalled/waiting y resultado observado.
- No depender de la predicción API para garantizar reproducción real.
- Si el contenido no es compatible, elegir una variante o mostrar un fallback sin congelar el resto del layout.

Referencias:
https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/canPlayType
https://developer.mozilla.org/en-US/docs/Web/API/Media_Capabilities_API

## 8. Biblioteca de medios y publicación

Flujo propuesto:
1. Operador sube un asset.
2. Backend valida tamaño, tipo real, firma, dimensiones y codec.
3. Se genera thumbnail/poster y metadatos.
4. El asset queda pending/ready/rejected con motivo visible.
5. Operador lo agrega a playlist o a promoción.
6. El editor verifica que cada elemento tenga una duración, zona y fallback válidos.
7. Preview.
8. Publicación crea una versión inmutable del paquete de pantalla.
9. El player descarga recursos faltantes, valida checksum y confirma disponibilidad.
10. Activación atómica: el player cambia al nuevo bundle cuando los recursos necesarios están completos.

Nunca eliminar el último bundle funcional antes de confirmar el paquete siguiente. Los medios referenciados por una publicación activa no se pueden borrar silenciosamente.

## 9. Offline-first de verdad

La caché debe cubrir tanto datos como archivos.

Manifiesto por publicación:
- publicationId y version.
- assets: id, URL versionada, sha256, sizeBytes, mime/codec, required.
- layout, playlists, configuración de widgets.
- validUntil y fallback policy.

Ciclo:
- solicitar manifiesto;
- comparar con inventario local;
- descargar faltantes a zona temporal;
- verificar longitud/checksum;
- confirmar espacio;
- activar versión nueva atómicamente;
- mantener al menos la última versión válida anterior;
- borrar huérfanos solo después de verificar dependencias y retención.

Estrategias:
- assets pequeños y shell: cache-first si están versionados;
- manifest/config: network-first con fallback al último bundle válido;
- medios grandes: descarga controlada en segundo plano, reintento por rangos si se implementa correctamente;
- streams live: no cachear como fichero normal; fallback explícito si no hay conexión.

La cuota debe ser configurable y visible. El panel debe mostrar uso de almacenamiento por pantalla y archivos que no se pueden descargar. El navegador puede expulsar datos; una instalación kiosk administrada con disco local tiene que probarse realmente.

## 10. Observabilidad

Añadir un panel de salud por pantalla:
- ONLINE/OFFLINE y último heartbeat.
- publicación y versión activa.
- layout, playlist e item actuales.
- porcentaje de cache y espacio disponible.
- reloj local/servidor y desvío.
- último error de medios, codec no compatible y último fallback.
- stream status, latencia, reconexiones y audio.
- última confirmación de sincronización.

Los reports deben contestar:
- ¿Qué se mostró?
- ¿En qué TV?
- ¿Cuándo empezó/terminó?
- ¿Se reprodujo completamente o falló?
- ¿Qué evento lo interrumpió?
- ¿La TV estaba offline?

Agregar retención y exportación local. Las capturas remotas pueden ser útiles, pero deben ser función optativa, protegida y local; no activar vigilancia continua por defecto.

## 11. Seguridad del motor

- Usar rutas API separadas: admin autenticado, player autenticado y assets con acceso controlado.
- La TV recibe un token de dispositivo con permisos limitados, no una sesión admin.
- No enviar claves Odoo, streamKey, secretos internos ni modelos de base de datos a los clientes.
- Permitir al reproductor descargar solo los assets de sus publicaciones autorizadas.
- Esquemas estrictos para layout, playlist, campaign y widgets; rechazar propiedades desconocidas críticas.
- No permitir javascript:, data:, iframes arbitrarios, paths absolutos o URL remota libre en widget.
- Límites de peso/duración, tamaño total, número de zonas/items y profundidad de configuración.
- Control de frecuencia de sockets, heartbeats y solicitudes de sincronización.
- Auditoría para asignar pantalla, publicar layout, activar campaña y borrar asset.
- Separar la VLAN/subred de administración de la red de pantallas si el router lo permite.

## 12. Interfaces de API sugeridas

Son rutas conceptuales; no se deben crear hasta cerrar el contrato de datos.

- GET /api/player/bootstrap — configuración e identidad de player.
- GET /api/player/publication — publicación efectiva y versión.
- GET /api/player/manifest/:version — manifiesto de assets.
- POST /api/player/heartbeat — salud, capacidades y espacio.
- POST /api/player/playback — eventos de reproducción.
- GET /api/player/media/:assetId — entrega de asset autorizado.
- Socket.IO events: publication:available, media:invalidate, emergency:activate, emergency:clear.

Las rutas administrativas existentes mantienen autorización de rol y CSRF/Origin policy aplicables. El player nunca debe poder publicar cambios editoriales.

## 13. Criterios de calidad antes de darlo por terminado

- Ninguna TV obtiene configuración de otra pantalla.
- Si se reasigna una TV, el token y el perfil quedan correctamente ligados.
- El layout se ve igual en preview y reproducción.
- Una zona rota no deja negra toda la TV.
- La programación usa la zona horaria del restaurante.
- Una campaña se activa/expira en el instante esperado y respeta reanudación.
- Un medio no compatible se rechaza antes de publicar o cae a una alternativa.
- Los assets necesarios continúan disponibles tras desconexión y reinicio.
- Un update interrumpido no destruye la última publicación válida.
- Odoo caído/no autenticado no bloquea el resto de la cartelera.
- Las tres TVs reproducen contenido diferente durante una prueba de 24 h.
- Las pruebas automatizadas cubren conflictos, corrupción de caché, cortes eléctricos simulados, cambios de versión, storage lleno y reconexión.
