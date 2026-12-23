# Integración de ViewLBA con Odoo 19 Community

**Estado:** diseño y verificación pendiente contra la instancia real del restaurante.  
**Principio:** ViewLBA consume una proyección mínima y de solo lectura. Odoo sigue siendo el sistema de registro de ventas/pedidos.

## 1. No asumir modelos ni módulos

No se encontró ningún conector Odoo en el commit de ViewLBA auditado. Esta integración no existe todavía.

La investigación inicial menciona el modelo restaurant.order como modelo principal de pedidos de cocina. No se debe programar contra ese nombre sin consultar el catálogo real de la base Odoo. Los modelos disponibles dependen de versión exacta, edición, módulos instalados y módulos de terceros.

En el POS de Odoo los nombres de partida que conviene investigar son:
- pos.order y pos.order.line.
- pos.config.
- restaurant.table y restaurant.floor cuando esté instalado el módulo de restaurante.
- modelos y campos del sistema de preparación/cocina, solo si están realmente presentes.
- campos y métodos expuestos por cualquier módulo adicional de kitchen display.

Odoo 19 tiene documentación oficial de Preparation Display, con etapas como To prepare, Ready y Completed. Eso documenta la funcionalidad de Odoo, pero no prueba que el addon correspondiente esté instalado ni que forme parte de la edición Community de esta instalación. Antes de implementar, consultar Apps/Installed Modules y la página de descripción de modelos de la base.

La pantalla de preparación de Odoo no debe confundirse con el display publicitario de ViewLBA. Para Lo D’ Leo, la cocina puede necesitar un flujo de producción real; las TVs del salón necesitan un menú y marketing. Son perfiles y permisos diferentes.

## 2. APIs: qué usar y qué verificar

### 2.1 External JSON-2 de Odoo 19

Odoo 19 documenta External JSON-2 como API nueva. Su forma general es POST al endpoint:

    /json/2/<model>/<method>

con cabecera Authorization: bearer <API_KEY>, Content-Type: application/json y cuerpo JSON con argumentos nombrados.

La API aplica los permisos, reglas de registros y accesos a campos del usuario que ejecuta la llamada. La documentación recomienda un usuario bot dedicado con los permisos mínimos.

**Condición importante:** la documentación de Odoo indica que External API está disponible en planes Custom de Odoo Online y no en planes One App Free/Standard. Eso no debe extrapolarse automáticamente a una instalación Community autohospedada. En la instancia concreta se debe comprobar:
- si el servidor expone /json/2;
- si requiere X-Odoo-Database;
- cómo se autentica el usuario de integración;
- si la API está habilitada por build/edición/configuración;
- si los modelos y métodos necesarios son accesibles con los permisos concedidos.

Documentación oficial:
https://www.odoo.com/documentation/19.0/developer/reference/external_api.html

### 2.2 APIs RPC tradicionales

La documentación Odoo 19 señala que XML-RPC y JSON-RPC en /xmlrpc, /xmlrpc/2 y /jsonrpc están deprecadas desde la versión 19 y programa su retirada para Odoo 22 (otoño de 2028) y Odoo Online 21.1 (invierno de 2027).

Pueden ser útiles para compatibilidad o una prueba local si la versión desplegada las mantiene, pero no diseñar la integración nueva como si fueran una API de vida indefinida. Elegir JSON-2 cuando esté disponible en el despliegue o exponer un controlador acotado mantenido por un módulo propio.

Documentación oficial:
https://www.odoo.com/documentation/19.0/developer/reference/external_rpc_api.html

### 2.3 Controlador propio de Odoo

Si la instancia Community no tiene una API de consulta conveniente o el modelo de preparación no existe, desarrollar un addon pequeño y versionado (nombre de trabajo: viewlba_signage_bridge). Este addon expone únicamente datos de cocina/menú definidos por contrato y no una puerta genérica a cualquier modelo.

El controlador debe:
- exigir autenticación de servicio y autorización;
- validar límites temporales, filtros y tamaño;
- filtrar por POS, categorías y estación;
- devolver una estructura versionada;
- evitar datos personales y financieros;
- llevar pruebas de permisos, datos modificados y carga;
- nunca permitir ejecutar métodos arbitrarios del ORM desde un request libre.

## 3. Arquitectura segura

    Odoo 19 Community
       │
       │ API interna / HTTPS / usuario bot de mínimo privilegio
       ▼
    OdooSignageAdapter (solo servidor ViewLBA)
       │
       ├── lector de pedidos
       ├── normalizador de DTO
       ├── cursor de sincronización
       ├── reintentos y backoff
       ├── cache SQLite
       └── estado de frescura
                 │
                 ▼
          ViewLBA API / realtime
                 │
                 ▼
            TV cocina

Las TVs nunca se conectan directamente a Odoo. La API key de Odoo no se guarda en React, localStorage, bundle, Service Worker ni payload de /api/content. Solo vive en el servidor ViewLBA, en archivo/env protegido con permisos mínimos, y debe estar redactada en logs.

## 4. Datos de cocina: contrato mínimo

DTO ilustrativo, no respuesta directa del ORM:

    {
      "schemaVersion": 1,
      "source": "odoo",
      "generatedAt": "2026-12-23T12:00:00-05:00",
      "stale": false,
      "orders": [
        {
          "ticket": "K-104",
          "tableLabel": "Mesa 3",
          "station": "Cocina",
          "stage": "preparing",
          "createdAt": "2026-12-23T11:58:00-05:00",
          "items": [
            {
              "name": "Hamburguesa de la casa",
              "quantity": 2,
              "note": "Sin cebolla"
            }
          ]
        }
      ]
    }

Campos permitidos deben ser definidos con el restaurante. En general no enviar:
- nombre, teléfono, email, dirección o cuenta del cliente;
- empleado/mesero, salvo necesidad operativa demostrada;
- importe total, método de pago o información bancaria;
- notas libres no revisadas que puedan contener datos personales;
- líneas de pedido ya completadas o anuladas, excepto si son necesarias para cancelar una preparación.

No mostrar identificadores internos de Odoo ni usar el ID incremental como código público si ya existe un ticket/tracking number apropiado. El ticket mostrado debe poder rastrearse por el personal sin revelar datos personales.

## 5. Community y estados de preparación

Hay dos escenarios:

### Escenario A: los módulos instalados ya exponen estados suficientes

1. Inspeccionar modelos disponibles, campos, reglas y flujos en la base.
2. Leer solo pedidos relevantes para el punto de venta y la ventana activa.
3. Mapear cada estado real a los estados internos de ViewLBA.
4. Mantener el significado original del estado. No convertir “pagado” en “en preparación”.
5. Si los cambios de etapa se hacen en Odoo, ViewLBA debe ser de solo lectura.

### Escenario B: Community no expone una cola/etapas de cocina utilizables

Crear un addon Community propio para llevar los eventos de preparación. El flujo mínimo podría contener:
- ticket recibido;
- enviado a estación/categoría;
- en preparación;
- listo;
- entregado/cerrado;
- cancelado.

Los items deben dividirse por estación cuando el restaurante así lo opere (cocina, bar, postres). Cambios de una línea no deben duplicar el ticket completo. Deben conservarse hora, actor, estado anterior y nuevo.

Antes de crear esta funcionalidad, confirmar cómo el POS Community registra los pedidos y qué eventos existen cuando una comanda se envía a impresión o a cocina. No escribir un módulo que se enganche a un flujo inexistente.

**Fuente oficial para la funcionalidad Preparation Display (verificar edición/módulo en la instalación):**
https://www.odoo.com/documentation/19.0/applications/sales/point_of_sale/preparation.html

## 6. Sincronización

Empezar con polling del servidor ViewLBA porque es fácil de probar, auditar y recuperar.

Política inicial orientativa:
- polling corto, configurable y limitado a la instalación;
- cursor incremental con solapamiento temporal para no perder órdenes por diferencias de reloj;
- deduplicación por ID externo + versión/updatedAt;
- relectura de la ventana reciente para detectar cancelaciones y cambios;
- backoff exponencial si Odoo no responde;
- timeout y límites de registros;
- última sincronización exitosa y número de errores;
- sincronización completa controlada al detectar huecos o cambio de cursor.

No depender de que los registros solo se creen. Los pedidos pueden editarse, cancelarse, moverse de mesa o cambiar de estado. La sincronización incremental debe detectar modificaciones.

Posteriormente se puede añadir notificación push/bus mediante un módulo Odoo, pero mantener polling de respaldo. No basar la recuperación en una sola conexión WebSocket.

## 7. Offline y datos obsoletos

La información de cocina no tiene el mismo ciclo de vida que el menú publicitario.

- Menú/branding pueden permanecer disponibles offline durante un periodo largo.
- Pedidos y estados de cocina pueden quedar obsoletos en minutos.
- Si la sincronización falla, la pantalla debe mostrar “Datos no actualizados desde …”.
- Nunca marcar un pedido como listo si el último dato conocido no lo confirma.
- Definir TTL por tipo de dato y una política para ocultar o archivar pedidos antiguos.
- Al restablecer Odoo, reconciliar cambios antes de quitar el aviso de datos desactualizados.

Un ticket antiguo puede producir una acción equivocada en cocina. El fallback no debe aparentar tiempo real.

## 8. Seguridad y permisos

Crear usuario técnico dedicado, no reutilizar el usuario de Leandro, del hermano, un administrador de Odoo ni la cuenta del cajero.

Permisos:
- solo lectura para primera fase;
- modelos y campos concretos;
- solo el/los puntos de venta necesarios;
- limitar acceso de datos de empleados y clientes;
- no dar permisos de contabilidad, facturas, pagos, empleados ni configuración general.

Si ViewLBA en una fase futura modifica estados:
- definir un rol diferente de lectura;
- validar transición permitida;
- registrar actor y origen;
- proteger contra doble clic y repetición;
- implementar idempotencia y control de concurrencia.

Operación:
- TLS para tráfico que salga de la máquina o VLAN local;
- secreto fuera del repositorio y con permisos restringidos;
- rotación de API key;
- timeouts, rate limit y logs sin tokens;
- firewall: solo IP ViewLBA puede consultar Odoo;
- no usar CORS como frontera de seguridad del backend.

## 9. Panel de administración de la integración

Mostrar:
- Conectado / Error / Deshabilitado.
- Endpoint y base identificados sin revelar secretos.
- Última consulta correcta, latencia y último error redactado.
- Edición, módulos y capacidades detectadas.
- Punto de venta y categorías incluidas.
- Número de tickets activos por estación.
- Retraso de datos y TTL aplicado.
- Prueba de lectura que solo devuelve datos mínimos.

El admin debe poder pausar la integración sin romper el resto de ViewLBA.

## 10. Plan de prueba Odoo

Antes de conectar producción:
1. Clonar/restaurar una base de prueba anonimizada.
2. Confirmar versión exacta de Odoo 19, edición y módulos instalados.
3. Revisar /doc y descubrir los modelos/campos reales.
4. Crear usuario bot y verificar permisos mínimos.
5. Crear pedido de prueba, añadir línea, modificar cantidad, cancelar, pagar y cerrar sesión.
6. Comprobar qué estados/eventos son observables.
7. Confirmar que los cambios se reflejan sin duplicados.
8. Detener Odoo y comprobar que ViewLBA sigue mostrando su contenido local.
9. Restaurar conexión y reconciliar estado.
10. Verificar que el DTO no contiene datos prohibidos.
11. Probar el endpoint desde el LXC y comprobar que las TVs no pueden alcanzarlo.
12. Revisar logs y revocar la API key al acabar la prueba.

## 11. Decisiones pendientes antes de implementar

- ¿Odoo 19 exacto? Community confirmado por el usuario, pero build y módulos instalados por verificar.
- ¿Odoo corre localmente en Proxmox/LAN o en otra máquina/hosting?
- ¿Se necesita solo mostrar pedidos o permitir a cocina cambiar el estado desde la pantalla?
- ¿Qué estaciones reales existen: cocina, bar, postres u otras?
- ¿Qué información exacta puede ver el cliente en una TV del salón frente a una pantalla interna de cocina?

La primera versión debe ser de solo lectura y con pantalla de cocina separada del menú de clientes, salvo que el usuario decida otra cosa.
