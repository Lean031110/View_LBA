# ViewLBA — evolución de cartelería digital

> Documentación de investigación y diseño. Corte de auditoría: 23 de diciembre de 2026.
> Rama de documentación: docs/digital-signage-audit-2026-12.
> Código base auditado: main en 3b5715d0a241608b2e730df2a7cd8ead4ee2d417.

Esta documentación convierte la investigación sobre cartelería digital, menús electrónicos y reproducción multimedia en un plan aplicable al código real de ViewLBA. No implica que las funcionalidades propuestas estén implementadas.

## Documentos

1. [Auditoría del estado actual y contraste con la investigación](audits/VIEWLBA_DIGITAL_SIGNAGE_AUDIT_2026-12.md)
2. [Diseño del motor de pantallas, zonas, playlists, eventos y medios](architecture/SIGNAGE_ENGINE_DESIGN.md)
3. [Integración propuesta con Odoo 19 Community](integrations/ODOO_19_SIGNAGE_INTEGRATION.md)
4. [Backlog y hoja de ruta priorizada](roadmap/DIGITAL_SIGNAGE_BACKLOG.md)
5. [Despliegue objetivo en Proxmox LXC](deployment/PROXMOX_LXC.md)

## Decisión principal

No reemplazar la arquitectura actual ni reescribir ViewLBA. Conservar Next.js, Prisma/SQLite, Socket.IO, el servicio RTMP/HTTP-FLV y la instalación existente. Evolucionar por capas: primero asignación independiente por pantalla; después layouts multizona, biblioteca de medios y playlists; posteriormente programación avanzada, campañas interruptivas, caché offline de archivos y el adaptador Odoo.

## Estado de esta entrega

- Solo documentación nueva en una rama separada.
- No se modificó código de aplicación, configuración, base de datos, instaladores ni CI.
- No se fusionó nada a main.
- No se ejecutaron pruebas locales ni se desplegó en el restaurante.
- Los hallazgos de código son una revisión estática de la rama main indicada arriba; las pruebas y CI se identifican con su evidencia específica.
