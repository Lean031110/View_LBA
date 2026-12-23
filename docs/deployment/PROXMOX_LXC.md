# Despliegue de ViewLBA en Proxmox VE mediante LXC

**Estado:** guía objetivo para preparar un entorno de pruebas. No se ha instalado ni probado en el Proxmox del restaurante.  
**Aplicación:** servidor ViewLBA; las TVs siguen siendo players de navegador externos.

## 1. Arquitectura

Un LXC dedicado debe alojar la app Next.js, realtime-service, stream-service, SQLite, medios y logs. OBS transmite desde un equipo de la LAN a la entrada RTMP. Las TVs navegan a la IP local del LXC.

No ejecutar OBS, un navegador gráfico ni transcodificación continua dentro del LXC. El servidor sirve la señal y la web; cada televisor decodifica su propia reproducción.

## 2. Tipo de contenedor

Preferir **unprivileged LXC** y una distribución Linux soportada que incluya systemd. Proxmox documenta que en el contenedor no privilegiado el UID 0 interno se mapea a un usuario no privilegiado del host. Los contenedores tienen aislamiento mediante namespaces/cgroups, AppArmor y seccomp.

No marcar privileged ni habilitar nesting por costumbre. ViewLBA no necesita Docker dentro de LXC para su instalación Linux documentada. Habilitar funciones adicionales solo si una prueba reproducible demuestra que el instalador o el servicio las necesita.

Documentación oficial:
https://pve.proxmox.com/pve-docs/pct.adoc

## 3. Recursos iniciales

No asumir que 2 GB RAM o una cantidad fija de CPU es suficiente sin medir. El consumo depende de:
- tres TVs solicitando assets simultáneamente;
- bitrate y número de viewers RTMP/FLV;
- tamaño de biblioteca y operaciones de backup;
- consultas de contenido y sockets;
- generación de thumbnails/transcodificación futura.

Para el primer piloto, dimensionar con margen y medir:
- RAM usada y pico;
- CPU por servicio;
- IO wait y latencia de SQLite;
- ancho de banda real por pantalla;
- espacio ocupado por medios y backups.

Si se añade transcodificación en servidor, ejecutarla como trabajo separado con límite de concurrencia/CPU y ventana de baja carga. No dejar que una conversión de vídeo degrade el stream en directo.

## 4. Directorios y persistencia

Seguir el layout del runbook existente:
- app/código en /opt/pantalla-restaurante;
- DB y medios en /var/lib/pantalla-restaurante;
- logs en /var/log/pantalla-restaurante;
- entorno/secretos en /etc/pantalla-restaurante.env.

Mantener DB, medios, backups y secretos fuera del directorio de código. Mapear almacenamiento persistente adecuado del host al contenedor solo cuando haya necesidad operativa clara y con permisos documentados.

No usar carpetas efímeras de build para medios subidos. Mantener las rutas MEDIA_DIR, BACKUP_DIR, LOG_DIR y DATA_DIR alineadas con el entorno real.

## 5. Servicios y puertos

La arquitectura Linux existente documenta estas unidades:
- pantalla-restaurante.service — Next.js :3000.
- pantalla-restaurante-realtime.service — Socket.IO :3003 y API interna :3004.
- pantalla-restaurante-stream.service — RTMP :1935, HTTP-FLV :8000 y control :8100.

Regla de firewall:
- 3000/tcp: TVs y panel desde redes permitidas.
- 3003/tcp: TVs y panel, solo LAN autorizada.
- 1935/tcp: únicamente host/hosts OBS autorizados.
- 3004/tcp: localhost.
- 8000/tcp: localhost.
- 8100/tcp: localhost.

Nunca abrir por comodidad todos los puertos del contenedor a la LAN completa. Las APIs internas no deben quedar accesibles desde Wi-Fi de clientes ni desde Internet.

En una evolución de security VLAN:
- VLAN/SSID de administración: panel y SSH/gestión.
- VLAN/SSID de pantallas: solo app, realtime y medios.
- VLAN de invitados: sin acceso a ViewLBA ni Odoo.

## 6. Seguridad operativa

- Sistema y paquetes actualizados; reinicios de mantenimiento planificados.
- Usuario de servicio dedicado sin shell interactivo.
- Secrets en archivo de permisos restringidos, no dentro del repo ni .env compartido.
- App y servicios con permisos mínimos y límites de recursos.
- No activar acceso SSH desde redes de clientes.
- Backups fuera del LXC/host físico; prueba de restore.
- Logs con rotación y retención acotada.
- Firewall de Proxmox además del firewall del sistema invitado.
- No exponer directamente el panel admin a Internet.
- Usar HTTPS interno para login/admin y API externa cuando sea factible; los navegadores deben confiar en el certificado. Documentar la alternativa temporal HTTP LAN y su riesgo.

## 7. Arranque y recuperación

El runbook existente utiliza systemd y Restart=always. Verificar en LXC:
- que las tres unidades aparecen habilitadas;
- el orden de dependencias app/realtime/stream;
- que un crash reinicia solo el servicio afectado;
- que tras reinicio completo del contenedor el stack recupera health;
- que no se inicia una segunda instancia ni se corrompe SQLite;
- que backup y limpieza de logs no compiten con carga intensa.

La cartelera debe recuperar su última publicación y sus archivos locales aunque el router/Internet se reinicie.

## 8. Procedimiento de validación en Proxmox

1. Crear contenedor de prueba con template Linux actualizado y unprivileged.
2. Asignar IP fija/reserva DHCP, DNS local y hostname.
3. Configurar almacenamiento persistente y cuota.
4. Instalar ViewLBA con el instalador Linux oficial del repositorio; no inventar un contenedor Docker alternativo.
5. Ejecutar migrate deploy y primer ADMIN según runbook.
6. Comprobar /api/health y los endpoints internos vía manage.sh health.
7. Verificar listeners y binds con ss -lntp; confirmar que 3004/8000/8100 no son accesibles desde otra máquina LAN.
8. Conectar OBS desde un host autorizado y validar RTMP.
9. Abrir una TV player, emparejarla y verificar heartbeat.
10. Probar dos y tres TVs simultáneas.
11. Desconectar Internet; confirmar contenido local y stream LAN.
12. Desconectar LAN entre player y server; confirmar el último bundle/cache disponible, anotando que el SW actual no garantiza cache de uploads.
13. Reiniciar el LXC durante operación y confirmar recuperación.
14. Llenar una cuota de prueba controlada y verificar que la app falla de forma segura.
15. Ejecutar backup, crear cambios de contenido, restore en copia aislada y comprobar consistencia.
16. Observar CPU, RAM, disco y bitrate durante varias horas.
17. Documentar resultado, hardware, versión, configuraciones y fallos; solo entonces preparar el despliegue en producción.

## 9. Consideraciones específicas de televisores

El LXC no hace compatible el navegador del Smart TV. La compatibilidad depende del modelo, versión del SO, navegador, soporte MSE, codec, aceleración hardware, políticas de autoplay, almacenamiento persistente y capacidad de arranque kiosk.

Para cada televisor documentar:
- marca/modelo/año y versión de sistema;
- navegador/version;
- resolución/refresh rate;
- soporte H.264/AAC, HLS nativo, MSE y setSinkId;
- si la PWA/service worker se admite;
- si el navegador conserva cache después de reiniciar;
- cómo arrancar directamente en pantalla completa;
- cómo recuperarse de un crash o actualización del TV.

Si el navegador de una Smart TV es limitado, utilizar un mini-PC/Android player externo compatible puede ser más fiable que forzarlo con flags o extensiones no soportadas.
