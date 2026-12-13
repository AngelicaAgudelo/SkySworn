# Objetivo 2: Selección de Pasajeros y Bloqueo Temporal de Múltiples Asientos (HU2)
**Historia de Usuario cubierta:** Como cliente, quiero indicar la cantidad de pasajeros al buscar o seleccionar un vuelo y elegir sus asientos en el mapa interactivo de la aeronave para reservarlos temporalmente mientras completo mis datos de pago; al hacer clic en cada asiento disponible, el sistema debe emitir un evento en tiempo real notificando a otros usuarios activos que dicho asiento ha sido bloqueado temporalmente (5 minutos).

## 1. Propósito y Alcance del Slice (Full Stack)

Construir de extremo a extremo la selección de cantidad de pasajeros en el flujo de vuelo, el mapa interactivo de asientos por aeronave y el mecanismo de bloqueo temporal atómico de **múltiples asientos por sesión** en Redis con expiración automática y sincronización instantánea entre pestañas.

* **Dentro del alcance:**

  * **Ajuste mínimo en HU1 (`FlightsView` y `GET /api/flights`):** agregar selector de cantidad de pasajeros (`passengers`, entero entre `1` y `6`, valor por defecto `1`), marcar como no seleccionables los vuelos cuyo `availableSeats` sea menor a `passengers`, y pasar `passengers` al navegar hacia `SeatMapView`.

  * **Alcance de navegación desde `ROUND_TRIP`:** el mapa de asientos opera por `flightId` individual (al seleccionar un vuelo de la lista de ida o de vuelta, se abre el mapa de ese vuelo específico), evitando flujos de doble cabina simultánea en este objetivo.

  * **Completitud de íconos en `docs/brand/`:** incorporar los íconos faltantes de HU1 (**equipaje** e **intercambio/swap**) junto con los íconos propios del mapa de asientos (asiento y candado para estado bloqueado).

  * Consulta del mapa de asientos de un vuelo combinando estado persistente (PostgreSQL) y bloqueos activos (Redis).

  * Bloqueo atómico de múltiples asientos por `sessionId` con TTL de 5 minutos (300 segundos) mediante `SeatLockPort` y `RedisSeatLockAdapter`.

  * Liberación individual de un asiento, opción de liberar todos los asientos de la sesión y liberación automática por vencimiento de TTL mediante *worker* periódico.

  * Suscripción dinámica a salas de WebSocket (`flight:{flightId}`) para emitir y recibir `seat.locked` y `seat.released` en tiempo real, actualizando también la disponibilidad en `flights:feed`.

  * Actualización de CORS en el backend para habilitar los métodos `POST` y `DELETE` y el header `x-session-id` (además de `GET`, `PATCH` y `OPTIONS` configurados en S0).

  * Vista interactiva del mapa de asientos en React alineada al kit de marca de SkySworn (`docs/brand/`), con progreso de selección (ej. *"2 de 3 asientos seleccionados"*), contador regresivo y desglose total.

* **Fuera del alcance de este objetivo:**

  * Flujo combinado de selección de asientos para ida y vuelta en una misma transacción o carrito multi-tramo.

  * Formulario con datos de cada pasajero (`passengers`), procesamiento de pago ficticio y creación de reserva definitiva (`bookings`) (Objetivo 3).

  * Dashboard consolidado de métricas de ocupación en tiempo real (Objetivo 4).

## 2. Entidades y Estado Efímero Involucrados

* **`seats` (PostgreSQL — fuente de verdad persistente):**

  * Almacena `id`, `flight_id`, `seat_number`, `row_number`, `column_letter`, `seat_class` (`BUSINESS`, `ECONOMY`), `price_modifier`, `status` (únicamente `AVAILABLE` o `BOOKED`) y `version`.

  * Nunca se persiste el estado `LOCKED` ni columnas de expiración en PostgreSQL para evitar contención innecesaria en disco.

* **Redis (estado efímero y concurrencia):**

  * **Llave de bloqueo atómico por asiento:** `lock:flight:{flightId}:seat:{seatId}` con valor `{ sessionId, expiresAt }`, creada exclusivamente con operación atómica `SET ... NX EX 300`.

  * **Índice de bloqueos por sesión y vuelo:** estructura `session_locks:{flightId}:{sessionId}` (Set de `seatId`) con TTL sincronizado, que permite validar en $O(1)$ cuántos asientos tiene bloqueados actualmente esa sesión en ese vuelo y evitar acaparamiento.

  * **Índice de expiraciones (`Sorted Set`):** `locks:expirations` donde el *member* es `{flightId}:{seatId}` y el *score* es el timestamp Unix de vencimiento. Permite que el *worker* detecte bloqueos vencidos en $O(\log N)$ con `ZRANGEBYSCORE` sin escanear llaves con `KEYS *`.

* **Composición de estado en lectura:**

  * Al consultar el mapa de asientos de un vuelo, el servicio lee los asientos desde PostgreSQL y los cruza en memoria con los locks vigentes en Redis para devolver el estado efectivo al cliente: `AVAILABLE`, `LOCKED` (con `lockedBy` y `lockExpiresAt`) o `BOOKED`.

## 3. Reglas de Negocio y Concurrencia

* **Identidad de sesión por pestaña:**

  * El frontend genera y persiste un `sessionId` (UUID v4) en `sessionStorage` para que dos pestañas del mismo navegador actúen como usuarios independientes durante la demostración en vivo.

* **Cantidad de pasajeros (`passengers`):**

  * Entero obligatorio en la búsqueda y selección de vuelo, acotado entre **1 y 6 pasajeros** por reserva.

  * En `FlightsView`, si un vuelo tiene menos `availableSeats` que `passengers`, permanece visible con alerta (*"Cupos insuficientes para X pasajeros"*) y botón de selección deshabilitado.

* **Validación del estado del vuelo antes de bloquear:**

  * Solo se permiten bloqueos en vuelos `SCHEDULED` o `DELAYED`. Si el vuelo está `CANCELLED` o `SOLD_OUT`, el intento de bloqueo se rechaza con `409 Conflict`.

* **Bloqueo atómico y multi-asiento por sesión:**

  * Si un asiento está `BOOKED` en PostgreSQL, cualquier intento de bloqueo se rechaza con `409 Conflict`.

  * Una sesión puede bloquear hasta `passengers` asientos simultáneamente en el mismo vuelo, siempre respetando el tope duro del servidor de **6 asientos por sesión y vuelo**. Al intentar superar el límite, el backend responde `409 Conflict`.

  * Si dos o más usuarios intentan bloquear el mismo asiento `AVAILABLE` en el mismo milisegundo, `SET ... NX` en Redis garantiza que exactamente uno obtenga `200 OK` y los demás reciban `409 Conflict`.

  * Si el mismo `sessionId` vuelve a solicitar bloqueo sobre un asiento que ya posee, la operación es idempotente y devuelve el bloqueo vigente sin generar error.

* **Liberación manual y automática:**

  * El cliente puede liberar un asiento haciendo clic nuevamente sobre él (`DELETE`) o usar la acción *"Liberar todos"*.

  * Solo el `sessionId` dueño del bloqueo puede liberarlo; cualquier otro `sessionId` recibe `403 Forbidden`.

  * Cada asiento mantiene su propio TTL de 5 minutos en Redis; un *worker* programado (cada 5 segundos) consulta `locks:expirations`, limpia los bloqueos vencidos y emite `seat.released` con `reason: 'EXPIRED'` en el Event Bus interno.

## 4. Contratos de Interfaz y Eventos (`shared/`)

Todos los enums nuevos o reutilizados se mantienen como objetos `as const` (siguiendo la convención aprobada en S0).

* **Ajuste en búsqueda de vuelos (`GET /api/flights`):**

  * Agregar query param opcional `passengers` (entero `1..6`, valor por defecto `1`). El backend valida el rango estricto.

* **Obtener mapa de asientos (`GET /api/flights/:flightId/seats`):**

  * **Entrada:** `flightId` (UUID v4 en ruta).

  * **Salida (`200 OK`):** información resumida del vuelo (`flightId`, `flightNumber`, `origin`, `destination`, `departureTime`, `basePrice`, `status`) y arreglo ordenado por `rowNumber` y `columnLetter` de `SeatDTO` (`id`, `flightId`, `seatNumber`, `rowNumber`, `columnLetter`, `seatClass`, `priceModifier`, `status`, `lockedBy`, `lockExpiresAt`).

  * **Errores:** `400 Bad Request` (UUID inválido), `404 Not Found` (vuelo inexistente), `503 Service Unavailable` (Redis no disponible).

* **Bloquear asiento (`POST /api/flights/:flightId/seats/:seatId/lock`):**

  * **Entrada:** `flightId` y `seatId` (UUID v4 en ruta) y cuerpo JSON `{ sessionId, maxSeats }` (`sessionId` UUID v4; `maxSeats` opcional entero `1..6`, siempre acotado por el tope del servidor de `6`).

  * **Salida (`200 OK`):** `SeatDTO` actualizado en estado `LOCKED` con `lockedBy` y `lockExpiresAt`.

  * **Errores:** `400 Bad Request`, `404 Not Found` (vuelo o asiento inexistente o no perteneciente al vuelo), `409 Conflict` (asiento ya bloqueado por otro usuario, ya reservado, vuelo cancelado/agotado o límite de asientos por sesión alcanzado), `503 Service Unavailable`.

* **Liberar asiento manualmente (`DELETE /api/flights/:flightId/seats/:seatId/lock`):**

  * **Entrada:** `flightId` y `seatId` (UUID v4 en ruta) y header `x-session-id` (UUID v4).

  * **Salida (`200 OK`):** `{ flightId, seatId, status: 'AVAILABLE' }`.

  * **Errores:** `400 Bad Request`, `403 Forbidden` (el lock pertenece a otro `sessionId`), `404 Not Found` (no existe bloqueo activo o asiento inválido), `503 Service Unavailable`.

* **Eventos WebSocket (Socket.io):**

  * **Cliente a servidor:** `flight.join` y `flight.leave` con payload `{ flightId }`.

  * **Servidor a cliente en sala `flight:{flightId}`:**

    * `seat.locked`: payload con `flightId`, `seatId`, `lockedBy` y `lockExpiresAt` (ISO 8601).

    * `seat.released`: payload con `flightId`, `seatId` y `reason` (`MANUAL` o `EXPIRED`).

  * **Servidor a cliente en sala `flights:feed`:** `flight.availability_changed` con `flightId` y `availableSeats` para actualizar en vivo la lista de vuelos de HU1.

## 5. Identidad Visual, Kit de Marca y Propuesta UX/UI (Frontend — SkySworn)

Todos los colores, tipografías e íconos provienen exclusivamente de los tokens de SkySworn y los activos en `docs/brand/`, sin hexadecimales quemados en componentes.

* **Actualización de activos en `docs/brand/`:**

  * Agregar los íconos de **equipaje** e **intercambio (swap)** pendientes de HU1 y los íconos de **asiento** y **candado** para el mapa de cabina, manteniendo el mismo estilo de trazo y paleta de SkySworn.

* **Selector de pasajeros en `FlightsView`:**

  * Control compacto tipo *stepper* (`-` / `1` / `+`, rango 1 a 6) integrado en la barra de búsqueda junto a las fechas, con ícono de pasajero y validación inmediata.

* **Mapa de cabina en `SeatMapView`:**

  * Grilla estructurada en filas numeradas y columnas con pasillo central (`A B C` — pasillo — `D E F`), diferenciando visualmente **Business** (primeras filas con etiqueta de recargo) de **Economy**.

  * Leyenda visual permanente en la parte superior del mapa:

    * **Disponible:** fondo Marfil (`#FFF8F3`) con borde suave oscuro y *hover* en Durazno (`#FFB078`).

    * **Seleccionado por mí (`LOCKED` con mi `sessionId`):** relleno Coral (`#FF572E`) con texto blanco de alto contraste e ícono de verificación.

    * **Bloqueado por otro usuario (`LOCKED` con otro `sessionId`):** relleno Durazno (`#FFB078`) con ícono de candado y cursor deshabilitado.

    * **Ocupado (`BOOKED`):** tono neutro gris deshabilitado sin interacción.

* **Panel de resumen multi-asiento y temporizador:**

  * Indicador de progreso claro: ej. **"Asientos seleccionados: 2 de 3"**.

  * Lista de los asientos seleccionados por el usuario con su etiqueta (`3A — Business`), precio individual en COP y botón rápido `×` para liberar cada uno, además de un botón secundario *"Liberar todos"*.

  * **Contador regresivo en vivo (`MM:SS`):** sincronizado contra el `lockExpiresAt` del servidor, mostrando el tiempo restante del **bloqueo más próximo a vencer** entre los asientos seleccionados y resaltado en Rojo (`#D92332`) cuando falte menos de 1 minuto.

  * Total acumulado en COP y botón principal en Coral (*"Continuar al pago"*) que **solo se habilita cuando la cantidad de asientos seleccionados coincide exactamente con `passengers`** (ej. 3 de 3).

* **Feedback en tiempo real y micro-interacciones:**

  * Deshabilitar el asiento mientras su petición `POST /lock` está en vuelo para evitar doble clic.

  * Ante colisión (`409 Conflict`), mostrar *toast* claro (*"Este asiento acaba de ser seleccionado por otro pasajero"*) y actualizar su estado visual sin recargar.

  * Aplicar transición sutil sobre cualquier asiento afectado por `seat.locked` o `seat.released` de otro usuario para hacer evidente la sincronización en dos ventanas lado a lado.

  * Si el vuelo cambia a `CANCELLED` vía `flight.status_changed` mientras el usuario está en el mapa, bloquear toda interacción y mostrar aviso claro con botón para volver a la búsqueda.

## 6. Seguridad, Validación de Inputs y Resiliencia

* **Validación estricta de contratos:**

  * `passengers` y `maxSeats` validados como enteros estrictos entre `1` y `6`; `flightId`, `seatId` y `sessionId` validados como UUID v4 con `whitelist` y `forbidNonWhitelisted` activos.

  * Verificar siempre en servidor que `seatId` pertenezca al `flightId` de la ruta (previniendo manipulación de parámetros cruzados).

* **Límite anti-acaparamiento en servidor:**

  * El backend aplica siempre un tope duro de máximo **6 asientos bloqueados simultáneamente por `sessionId` y vuelo**, sin confiar en el valor enviado por el frontend.

* **Control de propiedad y prevención de IDOR en liberación:**

  * `DELETE` valida de forma atómica en Redis (mediante script Lua `GET` + `DEL` condicional) que el valor almacenado coincida exactamente con el `sessionId` del header `x-session-id`, evitando que un usuario libere bloqueos ajenos o condiciones de carrera al expirar el TTL.

* **CORS, *fail-closed* y WebSockets:**

  * Extender CORS para permitir `POST`, `DELETE` y el header `x-session-id` únicamente desde el origen autorizado del frontend.

  * Ante caída de Redis, responder `503 Service Unavailable` (*fail-closed*) con mensaje controlado y sin *stack traces*.

  * Validar `flightId` como UUID v4 en `flight.join` y `flight.leave` antes de unir el socket a la sala `flight:{flightId}`.

  * Parametrizar el *rate limiter* mediante variable de entorno para que la suite automatizada de concurrencia valide `409 Conflict` sin ser bloqueada por `429 Too Many Requests`.

## 7. Estructura de Carpetas del Proyecto (Sin Ambigüedades)

Todos los commits y comentarios de código nuevos a partir de este objetivo deben escribirse en inglés.

* **Backend (`backend/src/`):**

  * `seats/ports/seat-lock.port.ts`: interfaz `SeatLockPort` (`acquireLock`, `releaseLock`, `getFlightLocks`, `getSessionLocks`, `getExpiredLocks`).

  * `seats/adapters/redis-seat-lock.adapter.ts`: implementación en Redis con `SET ... NX EX`, `session_locks`, `locks:expirations` (`Sorted Set`) y script Lua de liberación atómica.

  * `seats/workers/seat-lock-expiration.worker.ts`: tarea periódica (`@Interval(5000)`) que limpia bloqueos vencidos y emite `seat.released` (`EXPIRED`).

  * `seats/seats.controller.ts`, `seats/seats.service.ts`, `seats/seats.repository.ts` y `seats/dto/`: endpoints REST, reglas de negocio, consultas parametrizadas a `seats` y DTOs validados.

  * `realtime/realtime.gateway.ts`: manejo de salas `flight:{flightId}` (`flight.join`, `flight.leave`) y listeners de `seat.locked`, `seat.released` y `flight.availability_changed`.

* **Frontend (`frontend/src/`):**

  * `views/seats/SeatMapView.tsx`: pantalla principal del mapa de asientos conectada al socket de la sala del vuelo.

  * `views/seats/components/`: `AircraftSeatGrid.tsx`, `SeatButton.tsx`, `SeatLegend.tsx`, `LockSummaryPanel.tsx` y `LockCountdown.tsx`.

  * `hooks/useSeatMapSocket.ts`: suscripción a `flight.join` / `flight.leave`, manejo de `seat.locked` / `seat.released` y reconciliación tras reconexión.

  * `services/seats.service.ts`: llamadas REST para listar asientos, bloquear y liberar.

* **Paquete compartido (`shared/src/`):**

  * `types.ts`: `SeatClass`, `SeatStatus`, `SeatDTO`, `FlightSeatMapDTO`, `LockSeatRequest` y respuesta de liberación.

  * `events.ts`: constantes y payloads de `flight.join`, `flight.leave`, `seat.locked`, `seat.released` y `flight.availability_changed`.

## 8. Flujo entre Componentes

1. En `FlightsView`, el usuario selecciona la cantidad de pasajeros (`1..6`) y elige un vuelo con cupo suficiente, navegando a `SeatMapView` para ese `flightId`.

2. `SeatMapView` consulta `GET /api/flights/:flightId/seats` y el hook `useSeatMapSocket` emite `flight.join` para unirse a `flight:{flightId}`.

3. Al hacer clic en cada asiento disponible, el frontend envía `POST /api/flights/:flightId/seats/:seatId/lock` con `sessionId` y `maxSeats`.

4. `SeatsService` valida estado del vuelo, estado `BOOKED` en PostgreSQL y cupo de la sesión; solicita el bloqueo atómico vía `SeatLockPort` (Redis `SET NX EX 300` + registro en `session_locks` y `locks:expirations`) y emite `seat.locked` + `flight.availability_changed` en el Event Bus interno.

5. `RealtimeGateway` propaga `seat.locked` a `flight:{flightId}` y `flight.availability_changed` a `flights:feed`.

6. Si el usuario libera un asiento (`DELETE`) o `SeatLockExpirationWorker` detecta un vencimiento en `locks:expirations`, se emite `seat.released` + `flight.availability_changed` y todos los clientes conectados se actualizan en vivo.

## 9. Casos Borde, Pruebas y Definition of Done (DoD)

* **Casos borde a cubrir:**

  * **Reconexión de WebSocket:** al reconectarse tras una caída breve, re-unirse a `flight:{flightId}` y re-consultar `GET /api/flights/:flightId/seats` para reconciliar eventos perdidos.

  * **Recarga de página (F5):** como `sessionId` persiste en `sessionStorage`, al recargar la misma pestaña el usuario sigue viendo sus asientos como "Seleccionados por mí" con su tiempo restante real.

  * **Cierre de pestaña sin liberar:** todos los bloqueos expiran automáticamente a los 5 minutos mediante el TTL y el *worker*.

  * **Desfase de reloj local:** calcular el contador regresivo sincronizando contra `lockExpiresAt` del servidor para evitar tiempos negativos o inflados.

* **Pruebas mínimas requeridas (TDD rojo-verde desde el inicio, incluyendo e2e):**

  * **Concurrencia:** 10 peticiones simultáneas `POST /lock` con distintos `sessionId` sobre el mismo asiento -> exactamente 1 recibe `200 OK` y 9 reciben `409 Conflict`.

  * **Límite multi-asiento:** una misma sesión puede bloquear hasta `N` asientos (`<= 6`), pero al intentar bloquear el asiento `N + 1` (o el 7.º) recibe `409 Conflict`.

  * **Expiración TTL:** con TTL corto configurable en test, el *worker* limpia el bloqueo vencido, emite `seat.released` (`EXPIRED`) y permite que otra sesión bloquee el asiento.

  * **Seguridad y propiedad:** `403 Forbidden` si otra sesión intenta liberar un lock ajeno; `400 Bad Request` ante `passengers` fuera de `1..6`, UUIDs inválidos o propiedades extra; `409 Conflict` en vuelos `CANCELLED` o `SOLD_OUT`; `503 Service Unavailable` si Redis cae.

  * **Prueba manual en dos pestañas:** seleccionar 2 pasajeros en pestaña A, bloquear 2 asientos y confirmar que ambos pasan a bloqueados al instante en pestaña B; liberar 1 en A y verificar que vuelve a estar disponible en B.

* **Definition of Done (DoD):**

  * Íconos faltantes de HU1 (equipaje e intercambio) e íconos del mapa de asientos (asiento y candado) incorporados en `docs/brand/` y consumidos por el frontend.

  * Selector de pasajeros (1–6) integrado en `FlightsView` con validación de cupo suficiente y navegación por `flightId` individual hacia `SeatMapView`.

  * Mapa interactivo de asientos estilizado con SkySworn (`docs/brand/`), soporte multi-asiento, contador regresivo sincronizado y botón de continuar habilitado al completar los asientos requeridos.

  * Bloqueo atómico, liberación manual con control de propiedad, *worker* de expiración TTL y sincronización WebSocket verificados en dos pestañas.

  * Pruebas unitarias, de concurrencia y e2e pasando en verde, con commits y comentarios en inglés.