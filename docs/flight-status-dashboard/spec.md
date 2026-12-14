# Objetivo 4: Dashboard / Vista de Estado del Vuelo (HU4)

**Historia de Usuario cubierta:** Como administrador o usuario espectador, quiero ver métricas en tiempo real de la ocupación del vuelo (asientos disponibles, bloqueados y ocupados) para monitorear la demanda del vuelo en tiempo vivo; el dashboard debe reaccionar al instante a cada evento de bloqueo, liberación manual o por tiempo expirado, reserva confirmada y cambio de estado del vuelo.

## 1. Propósito y Alcance del Slice (Full Stack)

Construir de extremo a extremo la vista de monitoreo en tiempo real de la ocupación de un vuelo (`/flights/:flightId/dashboard`), respaldada por un endpoint de lectura de métricas en vivo (`GET /api/flights/:flightId/metrics`) y sincronizada al instante mediante los eventos WebSocket existentes en la sala `flight:{flightId}`, sin necesidad de recargar la página.

* **Dentro del alcance:**

  * **Navegación hacia el dashboard:** acceso de solo lectura hacia `/flights/:flightId/dashboard` desde la lista de vuelos (`FlightsView`) y desde el mapa de asientos (`SeatMapView`).

  * **Endpoint de métricas en vivo (`GET /api/flights/:flightId/metrics`):** consulta de estado actual combinando PostgreSQL (asientos `AVAILABLE`/`BOOKED`, cabina y datos del vuelo) con Redis (bloqueos activos vigentes), devolviendo conteos globales, tasas de ocupación/demanda y desglose por cabina (`BUSINESS` y `ECONOMY`).

  * **Sincronización en tiempo real (WebSocket):** suscripción a la sala `flight:{flightId}` para reaccionar de forma instantánea e idempotente ante `seat.locked`, `seat.released` (`MANUAL` y `EXPIRED`), `seat.booked` y `flight.status_changed`, con resincronización automática al reconectar (`onReconnect`).

  * **Vista de Dashboard en React (`FlightDashboardView`):** alineada al kit de marca de SkySworn (`docs/brand/`), con tarjetas KPI en vivo (disponibles, bloqueados, ocupados, tasa de ocupación confirmada y demanda activa), barra visual segmentada, desglose comparativo por cabina (`Business` vs. `Economy`) y feed de actividad reciente en memoria (sin PII).

  * **Reutilización de arquitectura:** sin tablas nuevas en PostgreSQL ni duplicación de protocolos WebSocket; se reutilizan `SeatLockPort`, los repositorios TypeORM existentes y el hook `useSeatMapSocket`.

* **Fuera del alcance de este objetivo:**

  * Autenticación, gestión de roles o panel administrativo con inicio de sesión (la vista es pública de solo lectura).

  * Persistencia histórica de métricas, series de tiempo o tablas nuevas de auditoría en PostgreSQL.

  * Acciones de escritura desde el dashboard (bloquear, liberar, comprar asientos o cambiar el estado del vuelo).

  * Exportación de reportes en CSV/PDF o alertas por correo electrónico.

## 2. Entidades y Estado Efímero Involucrados

* **`flights` y `seats` (PostgreSQL — fuente de verdad persistente, solo lectura):**

  * Se consultan mediante TypeORM para obtener los datos del vuelo (`id`, `flight_number`, `origin`, `destination`, `departure_time`, `arrival_time`, `status`) y el inventario de asientos (`id`, `seat_number`, `cabin_class`, `status` en `AVAILABLE` o `BOOKED`).

  * No se requieren nuevas migraciones ni modificaciones al esquema de base de datos.

* **Redis (estado efímero, solo lectura):**

  * Se consultan los bloqueos activos del vuelo (`lock:flight:{flightId}:seat:*` vía `SeatLockPort`) para clasificar qué asientos `AVAILABLE` en PostgreSQL se encuentran actualmente en estado `LOCKED`.

* **Estado en memoria del cliente (Frontend):**

  * Mapa indexado por `seatId` (`id`, `seatNumber`, `cabinClass`, `state`: `AVAILABLE | LOCKED | BOOKED`) a partir del cual se derivan de forma pura e idempotente todos los contadores KPI y el desglose por cabina.

  * Lista efímera de actividad reciente en vivo (máximo 20 eventos ordenados del más reciente al más antiguo), reiniciada al recargar la página.

## 3. Reglas de Negocio y Concurrencia

* **Invariante de conteo obligatorio:**

  * En todo momento —tanto en la respuesta inicial del servidor como tras aplicar cualquier evento WebSocket— debe cumplirse `available + locked + booked === total`, tanto en el resumen global como en cada cabina (`BUSINESS` y `ECONOMY`).

* **Cálculo de tasas de ocupación y demanda:**

  * **Ocupación confirmada (`occupancyRate`):** `(booked / total) * 100`, redondeado a 1 decimal (`0` si `total === 0`).

  * **Demanda activa (`activeDemandRate`):** `((booked + locked) / total) * 100`, redondeado a 1 decimal.

* **Idempotencia y orden de eventos en tiempo real:**

  * Aplicar dos veces el mismo evento (`seat.locked`, `seat.released` o `seat.booked`) no altera los totales ni produce números negativos.

  * Un evento `seat.released` (por `EXPIRED` o `MANUAL`) que llegue después de un `seat.booked` sobre el mismo asiento **nunca** revierte un asiento `BOOKED` a `AVAILABLE` (consistente con la regla A6 de HU3).

  * Al recibir `seat.booked`, el asiento pasa a `BOOKED` sin importar si previamente figuraba como `LOCKED` o `AVAILABLE`.

* **Resincronización tras desconexión:**

  * Si se pierde y recupera la conexión WebSocket (`onReconnect`), el dashboard vuelve a consultar el estado actual del servidor para incorporar cualquier cambio ocurrido durante la desconexión sin quedar desfasado.

* **Estado del vuelo en vivo:**

  * Al recibir `flight.status_changed` (`SOLD_OUT` o `CANCELLED`), se actualiza el `StatusBadge` y se muestra un aviso contextual claro con enlace para volver a la búsqueda.

## 4. Contratos de Interfaz y Eventos (`shared/`)

Todos los enums reutilizados se mantienen como objetos `as const`.

* **Consultar métricas de ocupación (`GET /api/flights/:flightId/metrics`):**

  * **Entrada:** `flightId` (UUID v4 en ruta).

  * **Salida (`200 OK`):** `FlightOccupancyMetricsDTO` con:
    * `flight`: `{ id, flightNumber, origin, destination, departureTime, arrivalTime, status }`.
    * `summary`: `{ total, available, locked, booked, occupancyRate, activeDemandRate }`.
    * `byCabin`: `{ BUSINESS: CabinMetricsDTO, ECONOMY: CabinMetricsDTO }` (cada uno con `total`, `available`, `locked`, `booked`).
    * `seats`: arreglo ligero `{ id, seatNumber, cabinClass, status: 'AVAILABLE' | 'LOCKED' | 'BOOKED' }` para inicializar el estado por `seatId` del cliente sin una segunda llamada HTTP.
    * `serverTime`: marca de tiempo ISO 8601.

  * **Errores:** `400 Bad Request` (`flightId` no es UUID válido), `404 Not Found` (vuelo inexistente), `503 Service Unavailable` (Redis no disponible al consultar bloqueos activos, *fail-closed* sin *stack trace*).

* **Eventos WebSocket reutilizados (Socket.io, sala `flight:{flightId}`):**

  * `seat.locked`: `{ flightId, seatId, lockedUntil }` -> pasa el asiento a `LOCKED`, incrementa bloqueados y decrementa disponibles.

  * `seat.released`: `{ flightId, seatId, reason: 'MANUAL' | 'EXPIRED' }` -> pasa el asiento a `AVAILABLE` (si no es `BOOKED`), decrementa bloqueados e incrementa disponibles.

  * `seat.booked`: `{ flightId, seatIds }` -> pasa los asientos a `BOOKED` permanentemente y recalcula ocupación.

  * `flight.status_changed`: `{ flightId, status, updatedAt }` -> actualiza el estado del vuelo en el encabezado y activa el aviso de `SOLD_OUT` o `CANCELLED` si aplica.

## 5. Identidad Visual, Kit de Marca y Propuesta UX/UI (Frontend — SkySworn)

Todos los colores, tipografías e íconos provienen exclusivamente de los tokens de SkySworn y los activos en `docs/brand/`, sin hexadecimales quemados (`npm run check:hex` = 0).

* **Vista de Dashboard (`/flights/:flightId/dashboard`):**

  * **Encabezado:** número de vuelo, ruta (`BOG → MDE`), horario, `StatusBadge` en vivo, indicador de conexión (*"En vivo"* / *"Reconectando..."*) y enlaces rápidos a *"Ver mapa de asientos"* y *"Volver a vuelos"*.

  * **Tarjetas KPI (grid responsivo a `1280 px` y `640 px`):**
    * **Disponibles** (conteo actual y porcentaje).
    * **Bloqueados** (conteo actual de reservas temporales activas).
    * **Ocupados** (conteo confirmado `BOOKED`).
    * **Ocupación confirmada y demanda activa:** porcentajes destacados acompañados de una barra visual segmentada (ocupados + bloqueados + disponibles) con atributos accesibles.

  * **Desglose por cabina:** tarjeta comparativa `Business` vs. `Economy` mostrando conteos individuales (`disponibles`, `bloqueados`, `ocupados` / `total`) y barra proporcional por cabina.

  * **Feed de actividad reciente en vivo:** lista cronológica inversa (máximo 20 entradas) con hora local y descripción legible en español (*"Asiento 3A bloqueado"*, *"Asiento 3A liberado por tiempo expirado"*, *"Asiento 3A liberado manualmente"*, *"Asientos 1A, 1B confirmados"*, *"Vuelo marcado como Agotado"*), anunciada con `aria-live="polite"`.

  * **Estados especiales:** estado vacío claro ante `404` (*"Vuelo no encontrado"*) con enlace a la búsqueda, estado de error recuperable ante `503` con botón *"Reintentar"*, y banner informativo si el vuelo está `SOLD_OUT` o `CANCELLED`.

## 6. Seguridad, Validación de Inputs y Resiliencia

* **Validación estricta de parámetros:** `flightId` validado con `ParseUUIDPipe` (`version: '4'`) para rechazar identificadores mal formados con `400 Bad Request`.

* **Cero exposición de PII:** ni `GET /api/flights/:flightId/metrics` ni el feed de actividad en el frontend exponen `sessionId`, `session_hash`, correos, nombres de pasajeros, documentos ni datos de pago.

* **CORS, *rate limiting* y *fail-closed*:**

  * Mantiene la política CORS restringida al origen del frontend y el throttle global existente.

  * Si Redis no está disponible al consultar los bloqueos activos, `GET /api/flights/:flightId/metrics` responde `503 Service Unavailable` (*fail-closed*, sin *stack trace*) en lugar de reportar `locked: 0` engañoso.

* **Seguridad estática en frontend:** cero `dangerouslySetInnerHTML`, cero consultas SQL concatenadas y `npm run check:hex` = 0.

## 7. Estructura de Carpetas del Proyecto (Sin Ambigüedades)

Todos los commits y comentarios de código nuevos continúan en inglés.

* **Paquete compartido (`shared/src/`):**

  * `types.ts`: `CabinMetricsDTO`, `DashboardSeatStateDTO` y `FlightOccupancyMetricsDTO`.

  * `occupancy.ts`: función pura `computeOccupancyMetrics(seats)` reutilizada por backend y frontend para garantizar exactamente los mismos cálculos e invariantes.

* **Backend (`backend/src/`):**

  * `flights/flights.controller.ts`: nuevo endpoint `GET /api/flights/:flightId/metrics`.

  * `flights/flights.service.ts`: método `getFlightMetrics(flightId)` que combina el inventario de asientos en PostgreSQL con los bloqueos activos en Redis vía `SeatLockPort` y delega el cálculo a `computeOccupancyMetrics` de `shared/`.

* **Frontend (`frontend/src/`):**

  * `services/flights.service.ts`: llamada REST `getFlightMetrics(flightId)`.

  * `views/dashboard/FlightDashboardView.tsx`: contenedor principal conectado a `useSeatMapSocket`.

  * `views/dashboard/components/`: `OccupancyKpiGrid.tsx`, `OccupancyBar.tsx`, `CabinBreakdownCard.tsx` y `LiveActivityFeed.tsx`.

  * `views/dashboard/dashboardEvents.ts`: funciones puras para aplicar eventos WebSocket al estado del dashboard y construir entradas del feed sin PII.

  * `App.tsx`, `views/flights/components/FlightCard.tsx` y `views/seats/SeatMapView.tsx`: registro de la ruta `/flights/:flightId/dashboard` y enlaces de navegación.

## 8. Flujo entre Componentes

1. El espectador accede a `/flights/:flightId/dashboard` desde una tarjeta en `FlightsView` o desde el encabezado de `SeatMapView`.

2. `FlightDashboardView` solicita `GET /api/flights/:flightId/metrics`, inicializa el estado por `seatId`, calcula y renderiza las tarjetas KPI y el desglose por cabina, y se suscribe a la sala `flight:{flightId}` vía `useSeatMapSocket`.

3. En otra pestaña, un cliente bloquea un asiento (`seat.locked`), lo libera o deja vencer su TTL (`seat.released`), o confirma una compra (`seat.booked`, y potencialmente `flight.status_changed` a `SOLD_OUT`).

4. `FlightDashboardView` aplica el evento de forma pura e idempotente sobre el mapa de asientos en memoria, recalcula instantáneamente KPIs, barras y desglose por cabina mediante `computeOccupancyMetrics`, y agrega el registro al `LiveActivityFeed`.

5. Si el socket se desconecta y reconecta, `onReconnect` vuelve a consultar `GET /api/flights/:flightId/metrics` para garantizar sincronización exacta con PostgreSQL y Redis.

## 9. Casos Borde, Pruebas y Definition of Done (DoD)

* **Casos borde a cubrir:**

  * **Eventos duplicados o fuera de orden:** recibir dos veces `seat.locked` o recibir `seat.released EXPIRED` después de `seat.booked` mantiene intacto `available + locked + booked === total` y nunca revive un asiento `BOOKED`.

  * **Vuelo agotado en vivo (`SOLD_OUT`):** al comprarse los últimos asientos desde otra pestaña, `available` y `locked` llegan a `0`, `occupancyRate` llega a `100 %`, el badge cambia a *"Agotado"* y aparece el aviso contextual sin recargar.

  * **Redis no disponible:** `GET /api/flights/:flightId/metrics` responde `503 Service Unavailable` y la vista muestra un mensaje controlado con botón *"Reintentar"*.

  * **Recarga (`F5`) y reconexión:** al recargar `/flights/:flightId/dashboard` o reconectar el socket, los conteos reflejan el estado real de PostgreSQL + Redis.

* **Pruebas mínimas requeridas (TDD rojo-verde desde el inicio, incluyendo e2e):**

  * **Unitarias (`shared` y `backend`):** cálculo exacto de `computeOccupancyMetrics` (incluyendo redondeo a 1 decimal y vuelos vacíos), idempotencia de `dashboardEvents.ts` y pruebas unitarias de `FlightsService.getFlightMetrics`.

  * **Backend e2e (PostgreSQL y Redis reales):** `GET /api/flights/:flightId/metrics` -> `200 OK` reflejando asientos `AVAILABLE`, `LOCKED` y `BOOKED` por cabina; `400 Bad Request` con UUID inválido; `404 Not Found` con vuelo inexistente; `503 Service Unavailable` con Redis detenido; verificación de ausencia de PII.

  * **Frontend (RTL):** renderizado de KPIs, barra segmentada, desglose por cabina, reacción en vivo a `seat.locked`, `seat.released` (`MANUAL`/`EXPIRED`), `seat.booked` y `flight.status_changed`, límite de 20 elementos en el feed, estados `404`/`503` y resincronización en `onReconnect`.

  * **Playwright (dos pestañas + `axe`):**
    * Pestaña B abre `/flights/:flightId/dashboard`; Pestaña A bloquea 2 asientos -> Pestaña B incrementa `Bloqueados` (+2) y decrementa `Disponibles` (-2) al instante; Pestaña A libera 1 asiento -> Pestaña B revierte (-1 / +1); Pestaña A compra el asiento restante -> Pestaña B incrementa `Ocupados` (+1) y actualiza `% de ocupación` y el feed en vivo sin recargar.
    * `0` violaciones `axe` WCAG 2 A/AA en `FlightDashboardView` a `1280 px` y `640 px`.

* **Definition of Done (DoD):**

  * `GET /api/flights/:flightId/metrics` verificado con `200`, `400`, `404` y `503`, cumpliendo siempre `available + locked + booked === total`.

  * Sincronización en vivo ante `seat.locked`, `seat.released` (manual y expirado), `seat.booked` y `flight.status_changed` verificada en dos pestañas reales.

  * Levantamiento limpio desde cero con `docker compose down -v && docker compose up --build -d --wait`, consola limpia en `http://localhost:5173` y `npm run check:hex` = 0.

  * Cobertura >= 80% en `shared`, `backend/src/flights` y `frontend/src/views/dashboard`; `typecheck`, `lint`, `format:check`, `build`, `test:cov`, `test:e2e`, `test:e2e:web -- --workers=1` y `axe` en verde, con commits y comentarios en inglés.