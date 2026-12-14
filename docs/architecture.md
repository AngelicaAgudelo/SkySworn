# Arquitectura — SkySworn

> HU1 completa (`docs/flight_search_and_status/`, S0 a S5), HU2 completa (`docs/seat_map_locking/`, S0 a S7), HU3 completa (`docs/booking-confirmation/`, S0 a S5) y HU4 completa (`docs/flight-status-dashboard/`, S1 a S4). Cada sección indica el slice en que se introdujo; las etapas de la HU2, la HU3 y la HU4 se marcan "HU2 S<N>", "HU3 S<N>" y "HU4 S<N>".

## 1. Visión general

Monolito modular en **NestJS** con frontend **React + Vite**, organizado como monorepo con `npm workspaces` y TypeScript de punta a punta.

```mermaid
flowchart LR
  subgraph NAV["Navegador"]
    FE["frontend: React, Vite, Tailwind"]
  end
  subgraph API["backend: NestJS"]
    SEC["common: config, pipes, filtro, CORS, throttler, body 10kb"]
    H["common/health"]
    F["flights: búsqueda, estado y métricas (S1 en adelante, HU4 S1)"]
    S["seats + worker TTL (HU2 S0–S7)"]
    B["bookings (HU3 S0–S4)"]
    RT["realtime (S4, HU2 S5)"]
  end
  SH[("shared: tipos y eventos")]
  PG[("PostgreSQL 16: fuente de verdad")]
  RD[("Redis 7: estado efímero")]

  FE -->|"REST /api"| SEC
  SEC --> H
  SEC --> F
  SEC --> S
  SEC --> B
  F -.->|"flight.status_changed, flight.availability_changed (EventEmitter2)"| RT
  S -.->|"seat.locked, seat.released (EventEmitter2)"| RT
  S -.->|"seat.locked, seat.released"| F
  B -.->|"seat.booked, flight.status_changed SOLD_OUT"| RT
  B -.->|"seat.booked"| F
  RT -.->|"Socket.io"| FE
  H --> PG
  H --> RD
  F --> PG
  F -->|"SeatLockPort"| RD
  S --> PG
  S -->|"SeatLockPort (Lua + TTL)"| RD
  B -->|"transacción FOR UPDATE"| PG
  B -->|"SeatLockPort: verifyOwnership, releaseBookedLocks"| RD
  SH --- FE
  SH --- SEC
```

## 2. Monorepo

| Workspace | Paquete | Rol |
|---|---|---|
| `shared/` | `@skysworn/shared` | Contratos congelados de HU1 (`TripType`, `FlightStatus`, `FlightDTO`, `FlightSearchResponseDTO`, `UpdateFlightStatusRequest`, `FLIGHT_STATUS_CHANGED`, `FLIGHTS_FEED_ROOM`, `FlightStatusChangedPayload`, `FLIGHTS_SUBSCRIBE` / `FLIGHTS_UNSUBSCRIBE`, `AIRPORTS`, `ApiErrorResponse`, `HealthResponse`) y HU2 (`SeatClass`, `SeatStatus`, `SeatDTO`, `FlightSeatMapDTO`, `LockSeatRequest`, `ReleaseSeatResponse`, `SeatReleaseReason`, `hashSessionId`, `parsePassengers`, `FLIGHT_JOIN`, `FLIGHT_LEAVE`, `SEAT_LOCKED`, `SEAT_RELEASED`, `FLIGHT_AVAILABILITY_CHANGED`, `flightRoom`) y HU3 S0 (`CardBrand`, `BookingStatus`, `MAX_EXTRA_BAGGAGE`, `PNR_ALPHABET`, `PNR_LENGTH`, `BookingPassengerInput`, `PaymentInput`, `CreateBookingRequest`, `BookingFlightSummaryDTO`, `BookingItemDTO`, `BookingConfirmationDTO`, `SEAT_BOOKED`, `SeatBookedPayload`, `seatPrice`, y `extraBaggageFeeCop` en `FlightSeatMapDTO`) y HU3 S1 (`booking-input.ts`: `normalizeFullName`, `normalizeDocumentNumber`, `normalizeContactEmail`, `fullNameError`, `documentNumberError`, `contactEmailError` (Q8); `payment.ts`: `cardNumberDigits`, `isLuhnValid`, `detectCardBrand`, `cvvLength`, `cardHolderError`, `cardNumberError`, `expiryError` (fin de mes en hora de Bogotá), `cvvError` y `paymentErrors` (Q7). Una sola implementación que usan el checkout y, desde S2, el API). |
| `backend/` | `@skysworn/backend` | API NestJS bajo el prefijo `/api`. |
| `frontend/` | `@skysworn/frontend` | SPA React. |

**Cómo se consume `shared`:**
- El backend (CommonJS) usa el build `shared/dist` (`npm run build -w shared`, ejecutado automáticamente por los scripts raíz).
- El frontend compila el código fuente directamente vía alias de Vite (`@skysworn/shared → shared/src/index.ts`), sin paso de build intermedio.
- Los "enums" son objetos congelados `as const` más un tipo unión: funcionan con `@IsEnum` de class-validator y no requieren `enum` de TypeScript en el bundle del frontend.
- **Toolchain (HU2 S0):** un solo TypeScript 6.0 en todo el monorepo (Nest CLI 12 lo exige). `backend` y `shared` emiten CommonJS con `moduleResolution: Bundler` (TS 6 depreca `node10`); el frontend usa `paths` sin `baseUrl`. Vitest 5 es solo ESM, por eso la configuración de `shared` es `vitest.config.mts`.

## 3. Backend (`backend/src/`)

| Carpeta | Contenido |
|---|---|
| `app.factory.ts` | `createApp()`: única forma de construir la app (la usan `main.ts` y las pruebas e2e), con toda la seguridad transversal. |
| `common/config/` | `validateEnv`: valida el entorno al arrancar con class-validator; si falta `DATABASE_URL`, `REDIS_URL` o `FRONTEND_ORIGIN` la app no inicia. Los límites por ruta (`SEARCH_THROTTLE_*`, `STATUS_THROTTLE_*`, `SEAT_LOCK_THROTTLE_*`) son enteros ≥ 1 y ventanas ≥ 1000 ms (HU2 S0). `SEAT_LOCK_TTL_SECONDS` (defecto 300, ≥ 1, HU2 S3) y `SEAT_LOCK_SWEEP_INTERVAL_MS` (defecto 5000, `100..60000`, HU2 S6). HU3 S0: `BOOKING_THROTTLE_LIMIT` (defecto 10) y `BOOKING_THROTTLE_TTL_MS` (defecto 60000), y `EXTRA_BAGGAGE_FEE_COP` (defecto 120000, entero ≥ 0; un valor vacío no cuenta como 0). |
| `common/database/` | TypeORM (`synchronize: false`, solo migraciones) con opciones compartidas entre Nest y el CLI. HU3 S2: `SafeTypeOrmLogger` registra las consultas fallidas sin sus parámetros (nunca correo, documento ni `session_hash`) y solo los `warn` del driver; `new SafeTypeOrmLogger(false)` lo silencia en las pruebas. |
| `common/redis/` | Cliente ioredis global (token `REDIS_CLIENT`), cierre ordenado al apagar. |
| `common/pipes/` | `createValidationPipe()` global: `whitelist`, `forbidNonWhitelisted`, `transform`; errores con formato A2. `parseUuidV4(field)`: UUID v4 estricto en parámetros de ruta, error A2 en `field`. |
| `common/filters/` | `AllExceptionsFilter`: códigos HTTP semánticos; cualquier error no controlado o 5xx → `500 "Error interno"` sin stack, SQL ni mensajes de Postgres/Redis; un 503 responde "Servicio no disponible temporalmente, intenta de nuevo en un momento" (HU2 S0). Se registra internamente con la cadena de causas (`Caused by:`). |
| `common/security/` | Body parser JSON/urlencoded con límite de **10 kb**; sus errores (413, JSON malformado) responden con formato A2. `route-throttle.ts` (HU2 S0): `RouteThrottlerGuard` (guard global) y el decorador `@RouteThrottle('search' \| 'status' \| 'seatLock' \| 'booking')` (`booking` desde HU3 S0), que reemplaza el límite global de esa ruta por el de sus variables de entorno. |
| `common/http/` | `RequestHeader` (HU2 S4): decorador de parámetro que lee un header por nombre y, a diferencia de `@Headers()`, acepta pipes. |
| `common/health/` | `GET /api/health` → `{ status, postgres, redis }`, 503 si alguna dependencia no responde en 1,5 s. |
| `common/validation/` | Fechas de calendario en UTC (`isCalendarDate`, `todayUtc`, `utcDayRange`) y decoradores de class-validator (`IsCalendarDate`, `IsNotBeforeTodayUtc`, `IsDifferentFrom`, `IsAbsentUnless`, `NormalizeIata`; HU2 S2: `ParsePassengers` + `IsPassengerCount`, que aceptan solo dígitos decimales en rango vía `parsePassengers` de `shared`; HU3 S2: `SatisfiesRule(rule)` y `NormalizeWith(fn)`, que convierten una regla o normalización de `shared` en decorador, así el API y el checkout usan la misma implementación). |
| `database/` | `data-source.ts` (CLI de TypeORM y seed), `entities.ts`, `migrations/` (lista explícita `MIGRATIONS`, sin globs: funciona igual con ts-node, Jest y `dist/`; HU3 S0 agrega `1797033600002-CreateBookings`) y `seed/` (siembra idempotente). |
| `bookings/` (HU3 S0–S3) | Entidades `Booking` y `BookingItem` (S0). `POST /api/bookings` (`201` al crear / `200` en reintento idempotente, `@RouteThrottle('booking')`, headers `x-session-id` e `idempotency-key` como UUID v4) y `GET /api/bookings/:pnrCode` (`dto/pnr-code.pipe.ts`: 6 caracteres de `PNR_ALPHABET`, sin distinguir mayúsculas; otro valor → 400; throttle global según A8). `dto/create-booking.dto.ts` (1–6 pasajeros, asientos distintos, maletas 0–2, normalización Q8, pago anidado con los decoradores de `payment.validator.ts`, que usan `shared/src/payment.ts`). `BookingsService.create` (Q2 + S3): búsqueda previa por `idempotency_key` (misma sesión → `200`, otra → `409`) → lectura del vuelo y los asientos (404, o `409` si el vuelo está `CANCELLED`/`SOLD_OUT`) → `SeatLockPort.verifyOwnership` (409 `SeatsNotHeldError` con `errors[{ field: 'seatIds', message: '<seatNumber>' }]`, A1; o `503` *fail-closed* si Redis cae) → totales en el servidor con `seatPrice` y `EXTRA_BAGGAGE_FEE_COP` → `BookingsRepositoryPort.confirm` con hasta 5 PNR (`pnr.generator.ts`, `crypto.randomInt`; reintenta ante `PnrCollisionError` y re-lee ante `IdempotencyKeyCollisionError`) → `releaseBookedLocks` después del commit solo cuando `created: true` (si falla, `warn` sin sesión ni tarjeta; el bloqueo vence solo). `adapters/typeorm-bookings.repository.ts`: transacción con `SELECT … FOR UPDATE` en orden fijo (`Flight` → `Seat`s ordenados por `seat.id`), segunda consulta de `idempotency_key`, validación de vuelo y asientos BOOKED, mapeo de `uq_booking_items_seat_id` → `409 SeatsAlreadyBookedError`, inserción de `bookings` (solo `card_brand` y `card_last4`) e ítems, y actualización de asientos a BOOKED con `version + 1`. `findByPnr(pnr, sessionHash)` → el mismo 404 "Reserva no encontrada" si no existe o es de otra sesión. HU3 S4: dentro de la misma transacción, con la fila del vuelo ya bloqueada, un `UPDATE flights SET status = 'SOLD_OUT', updated_at = now() … WHERE NOT EXISTS (asiento fuera de BOOKED) RETURNING updated_at` agota el vuelo solo cuando todos sus asientos quedaron BOOKED (Q3; los bloqueos temporales no cuentan) y `confirm` devuelve ese instante como `soldOutAt`. Después de la limpieza en Redis, falle o no, `BookingsService` emite `seat.booked { flightId, seatIds }` y, si hubo `soldOutAt`, `flight.status_changed { SOLD_OUT, updatedAt }` (A5, K7, sección 10.2); un reintento idempotente o una compra rechazada no emiten nada. |
| `flights/` | `flight.entity.ts`, `dto/search-flights-query.dto.ts`, `dto/update-flight-status.dto.ts`, `flights.repository.ts` (QueryBuilder parametrizado; `updateStatus` es un único `UPDATE … RETURNING` en CTE con el conteo de asientos), `flights.mapper.ts` (`toFlightDTO`, único punto de salida), `flights.service.ts` (emite `flight.status_changed` tras persistir; HU2 S2: `search` descarta los vuelos con `availableSeats < passengers`, con los bloqueos vigentes ya restados, Q16), `flights.controller.ts` (`GET /api/flights` con `@RouteThrottle('search')`, 60 req/min por defecto; `PATCH /api/flights/:id/status` con `@RouteThrottle('status')`, 20 req/min por defecto), `status-simulator.guard.ts` (flag `STATUS_SIMULATOR_ENABLED`: apagado → 404 idéntico al de una ruta inexistente). HU2 S5: `flight-availability.listener.ts` (`FlightAvailabilityListener`: con cada `seat.locked` o `seat.released`, venga de una petición o del worker de S6, lee `countSeats` y `countActiveLocks` y emite `flight.availability_changed` con `availableSeats(counts, locks)`, la misma fórmula de `toFlightDTO`; si Redis o PostgreSQL fallan, registra un aviso y no emite; desde HU3 S4 también con cada `seat.booked`). HU4 S1: `GET /api/flights/:flightId/metrics` (`parseUuidV4('flightId')`, throttle global) → `FlightsService.getFlightMetrics`: `FlightsRepository.findFlightSeatInventory` lee solo el vuelo y `id, seat_number, seat_class, status` de sus asientos ordenados por fila y columna (404 sin tocar Redis); después `getFlightLocks` (503 *fail-closed*). Q11: un asiento es LOCKED solo si está AVAILABLE en PostgreSQL y tiene un bloqueo vigente; un bloqueo sobre un BOOKED cuenta como BOOKED y el de un asiento ajeno al inventario se ignora. Los conteos y tasas salen de `computeOccupancyMetrics` de `shared`; la respuesta (`FlightOccupancyMetricsDTO`) nunca incluye el `sessionId` ni `lockedBy`. |
| `realtime/` | `realtime.gateway.ts` (`RealtimeGateway`: `flights:subscribe` / `flights:unsubscribe` entran y salen de la sala `flights:feed` y responden con ack `true`; `@OnEvent(flight.status_changed)` reenvía a la sala exactamente `{ flightId, status, updatedAt }`), `origin-restricted-io.adapter.ts` (adaptador Socket.io: CORS y handshake solo desde `FRONTEND_ORIGIN`, mensajes ≤ 10 kb). HU2 S5: `flight.join` / `flight.leave` con `{ flightId }` validan UUID v4 (`isUUID(…, '4')`) antes de tocar salas y responden con ack `true` o `false`; un socket está en una sola sala `flight:{id}` (al unirse a otra sale de la anterior); `seat.locked` y `seat.released` van solo a `flight:{id}`, `flight.availability_changed` a `flights:feed`, y `flight.status_changed` a las dos salas en una sola emisión. HU3 S4: `seat.booked { flightId, seatIds }` va solo a `flight:{id}`. Cada listener reenvía solo los campos del contrato (sección 10.1). |
| `seats/` | `seat.entity.ts`, `ports/seat-lock.port.ts` (`SEAT_LOCK_PORT`), `adapters/redis-seat-lock.adapter.ts`, `seat-lock.keys.ts` (contrato de llaves, sección 6), `seat-lock.errors.ts` (`SeatLockUnavailableError`: el adaptador traduce cualquier fallo de Redis a 503, *fail-closed*). HU2 S1: `seats.repository.ts` (`findFlightWithSeats`: vuelo por PK y asientos por `flight_id` ordenados por fila y columna), `seats.service.ts` (`getSeatMap`: PostgreSQL + `getFlightLocks`; `BOOKED` gana sobre cualquier bloqueo; `lockedBy` = `hashSessionId`; desde HU3 S0 también devuelve `extraBaggageFeeCop` desde el entorno), `seats.mapper.ts` (`toSeatDTO`, único punto de salida de un asiento) y `seats.controller.ts` (`GET /api/flights/:flightId/seats`: 400 / 404 / 503). HU2 S3: `POST /api/flights/:flightId/seats/:seatId/lock` (`@HttpCode(200)`, `@RouteThrottle('seatLock')`, body `dto/lock-seat.dto.ts`) → `SeatsService.lock`: `findFlightSeat` busca el asiento por `id` y `flight_id` (404 si el vuelo no existe o el asiento es de otro vuelo); 409 si el vuelo no está SCHEDULED ni DELAYED o el asiento está BOOKED; después `acquireLock` con el tope `min(maxSeats ?? 6, 6)` y `SEAT_LOCK_TTL_SECONDS` (300 por defecto): `TAKEN` o `LIMIT_REACHED` → 409; `ACQUIRED` emite `seat.locked` (`SeatLockedPayload`) en el bus interno; `ALREADY_HELD` devuelve el bloqueo vigente sin evento. HU2 S4: `DELETE /api/flights/:flightId/seats/:seatId/lock` (`@RouteThrottle('seatLock')`, header `x-session-id` validado como UUID v4 con `@RequestHeader` + `parseUuidV4`) → `SeatsService.release`, que decide solo con Redis (`releaseLock`; solo `lock` crea llaves, después de comprobar que el asiento es del vuelo): `RELEASED` → 200 `{ flightId, seatId, status: 'AVAILABLE' }` y `seat.released` (`SeatReleasedPayload`, `reason: 'MANUAL'`) en el bus interno; `NOT_OWNER` → 403; `NOT_FOUND` → 404 (vuelo o asiento inexistente, de otro vuelo, vencido o nunca bloqueado). HU2 S6: `workers/seat-lock-expiration.worker.ts` (`SeatLockExpirationWorker`: `setInterval` cada `SEAT_LOCK_SWEEP_INTERVAL_MS`, sin solapamiento, acotado a 50 lotes de 100 por tick, registra un solo `warn` por caída de Redis, espera y limpia el intervalo en `onModuleDestroy`; reclama vencidos con `claimExpiredLocks` y emite `seat.released` con `reason: 'EXPIRED'`, que el gateway y `FlightAvailabilityListener` propagan). La entidad usa los enums de `shared`; el enum persistido sigue siendo solo `AVAILABLE` y `BOOKED` (`PersistedSeatStatus`). `SeatsModule` exporta solo el puerto. HU3 S2: el puerto suma `verifyOwnership` (un `MGET` de las llaves; devuelve los asientos que la sesión ya no tiene) y `releaseBookedLocks` (script Lua, sección 6). |

### 3.1 Seguridad transversal

| Control | Implementación |
|---|---|
| Validación de entrada | ValidationPipe global con whitelist + forbidNonWhitelisted |
| Errores sin fuga de información | Filtro global; mensajes 5xx genéricos |
| CORS | Solo `FRONTEND_ORIGIN` recibe `Access-Control-Allow-Origin`; métodos `GET`, `PATCH`, `POST`, `DELETE`, `OPTIONS`, headers permitidos `Content-Type`, `x-session-id` (HU2 S3) e `idempotency-key` (HU3 S0), y header expuesto `Date` para sincronizar el contador regresivo (HU2 S6) |
| Origen del WebSocket | El navegador no aplica CORS al upgrade de WebSocket: `OriginRestrictedIoAdapter` rechaza con 403 cualquier handshake (polling o websocket) cuyo `Origin` no sea `FRONTEND_ORIGIN`, incluido el que no trae `Origin` |
| Tamaño de payload | 10 kb (413) |
| Rate limiting | `RouteThrottlerGuard` global (por defecto 100 req/min por IP, configurable con `THROTTLE_LIMIT`/`THROTTLE_TTL_MS`); límites por ruta desde variables de entorno validadas (HU2 S0): búsqueda 60/min, PATCH 20/min, lock/unlock 120/min |
| Redis caído | 503 con mensaje controlado, sin stack ni detalles de conexión (HU2 S0) |
| Cabeceras | `X-Powered-By` deshabilitado |
| Contenedores | Backend como usuario `node`; puertos publicados solo en `127.0.0.1` |

### 3.2 Formato de error (A2)

```json
{ "statusCode": 400, "error": "Bad Request", "message": "Parámetros inválidos",
  "errors": [{ "field": "origin", "message": "..." }] }
```
`errors` siempre está presente (vacío si el error no es de validación).

## 4. Frontend (`frontend/src/`)

| Carpeta | Contenido |
|---|---|
| `styles/` | `index.css` importa `@brand/tokens.css`; Tailwind mapea la paleta a las variables CSS (`bg-sw-ivory`, `text-sw-red`, `shadow-sw-cta`…). |
| `App.tsx` (HU2 S0) | `react-router-dom` 7 (`BrowserRouter` en `main.tsx`): `/` → `FlightsView`, `/flights/:flightId/seats` → `SeatMapView` (HU2 S1), `/flights/:flightId/checkout` → `CheckoutView` (HU3 S1), `/bookings/:pnrCode` → `BookingConfirmationView` (HU3 S2), cualquier otra ruta → `views/not-found/NotFoundView` con enlace de vuelta a la búsqueda. El indicador de salud del API se muestra en todas las rutas; desde HU4 S4 lo alimenta `useServiceHealth`, así que refleja el estado actual y no solo el del montaje. React Router 8 exige React 19, por eso se usa la 7. |
| `components/layout/` | `Header` (logo oficial desde `docs/brand`, enlace SPA a `/`, y lema "Every journey, a promise.") y `MainLayout`. |
| `services/` | `api.client.ts` (base URL por `VITE_API_URL`, lanza `ApiError` con `errors[]`; desde HU2 S6 registra el header `Date` de cada respuesta en `serverClock.ts`), `serverClock.ts` (HU2 S6: estima `serverNow()` intersectando los intervalos de desfase entre el header `Date` y el RTT de cada respuesta, reiniciando si el reloj local salta), `health.service.ts`, `flights.service.ts` (`searchFlights`, `updateFlightStatus`), `seats.service.ts` (`getSeatMap`, HU2 S1; `lockSeat`, HU2 S3; `releaseSeat`, HU2 S4, con el `sessionId` en el header `x-session-id`), `bookings.service.ts` (HU3 S2: `createBooking` con `x-session-id` e `idempotency-key`, y `getBookingByPnr`). Desde HU2 S4, `apiRequest` acepta `DELETE` y headers adicionales. |
| `hooks/` | `useFlightSocket` (una conexión por vista montada contra el origen de `VITE_API_URL`; se suscribe a `flights:feed` en cada `connect`; `onReconnect` solo tras una desconexión; handlers por ref, sin reconectar al re-renderizar; desconecta al desmontar; HU2 S5: también `onAvailabilityChanged`), `useSeatMapSocket` (HU2 S5: una conexión por mapa; `flight.join` en cada `connect`, `flight.leave` y desconexión al desmontar; si cambia el vuelo, abre un socket nuevo; `onSeatLocked`, `onSeatReleased`, `onStatusChanged` y `onReconnect`; HU4 S3: `onReconnect` pasa a ser opcional y se suma `onConnectionChange?(connected)`, que vale `true` cuando llega el *ack* del `flight.join` y `false` en `disconnect`), `useHighlight` (ids resaltados durante un tiempo; repetir reinicia el plazo), `useServiceHealth` (HU4 S4: consulta `GET /health` al montar, cada 15 s mientras la pestaña está visible y de inmediato al volver a ella o con el evento `online`; aborta la consulta anterior para que una respuesta vieja nunca pise una nueva; `checking` / `up` / `down` para el pie de `App.tsx`), `useStickyBottomClearance` (HU3 S5: mientras un panel está fijo al pie con `sticky bottom-0`, reserva su alto como `scroll-padding-bottom` del documento, así el navegador nunca deja un campo enfocado debajo de él, WCAG 2.4.11; en `lg+`, donde es barra lateral, no reserva nada; lo usan el checkout y el mapa). La URL del socket y la regla "volver a entrar en cada `connect`, avisar solo después de una caída" viven en `services/socket.ts` (`SOCKET_URL`, `rejoinOnConnect`). |
| `config.ts` | `isStatusSimulatorEnabled()`: lee `STATUS_SIMULATOR_ENABLED`, la misma variable del backend (Vite usa el `.env` raíz con `envDir` y la expone con `envPrefix`). |
| `components/ui/` | `Button` (CTA coral con texto blanco en tamaño "texto grande" WCAG —19 px bold— porque blanco sobre coral da 3,2:1; el hover eleva el botón en vez de pasar a naranja, que daba 2,6:1; ícono opcional del kit en blanco; deshabilitado en marfil con texto atenuado), `Skeleton` (bloque decorativo `aria-hidden` con pulso solo si el usuario no pide menos movimiento), `Input` y `Select` con label y error inline accesible (`aria-invalid`, `aria-describedby`), `SegmentedControl` (`role="radiogroup"` con tabindex itinerante y flechas), `StatusBadge` (A tiempo / Retrasado durazno / Cancelado rojo / Agotado contorno rojo), `Toast` (región `aria-live="polite"` siempre montada, se cierra a los 4 s; `placement="above-sticky"` la eleva arriba en `< lg` para no tapar el panel inferior del mapa, HU2 S7; `placement="top"` la deja dentro de la franja del encabezado, HU3 S5: la lista de vuelos la usa para no tapar la última tarjeta). |
| `views/flights/` | `FlightsView` (estados idle / cargando / error / resultados; mientras carga ya muestra las secciones de la búsqueda con tarjetas skeleton y un `role="status"` solo para lectores de pantalla; cancela la búsqueda anterior con `AbortController`; ícono `search-flights` junto al título del bloque de búsqueda), `components/SearchBar` (tipo de viaje "Solo ida" / "Ida y vuelta", selects `IATA — Ciudad`, fecha de ida con `min` = hoy UTC, fecha de regreso con `min` = fecha de ida, validación inline, botón con el ícono `swap` que invierte origen y destino y revalida ambos campos; en pantallas angostas origen ⇄ destino comparten fila; HU2 S2: en escritorio, solo ida ocupa una fila e ida y vuelta dos en 4 columnas, con pasajeros bajo la ruta y el botón bajo las fechas; todos los controles miden 46 px con `FIELD_HEIGHT_CLASS`; cada cambio del stepper llama a `onPassengersChange` con la consulta del formulario, o `null` si es inválido), `components/PassengerStepper` (HU2 S2: ícono `passenger` junto a `−` / N / `+` de 1 a 6 con los botones deshabilitados en los extremos y el conteo en una región `aria-live`), `components/FlightResultsSection` (sección con encabezado de ruta; `flights = null` → 3 `FlightCardSkeleton` con la misma caja que la tarjeta real; lista vacía → `EmptyResults` con el ícono `travel-calm` y una sugerencia: otra fecha o invertir la ruta), `components/FlightCard` (badge del estado efectivo; CTA "Seleccionar" con el ícono `easy-booking`; botón deshabilitado con el motivo y sin conteo de cupos si no se puede seleccionar), `components/StatusSimulator` (panel `<details>` plegable: vuelo cargado + estado → PATCH → reemplaza la tarjeta con la respuesta), `flightStatus.ts` (`effectiveStatus`, `canSelectFlight`: Q4); desde HU2 S2, "Seleccionar" navega a `/flights/:id/seats?passengers=N` con el N de la búsqueda en pantalla, que siempre coincide con el stepper: si hay una búsqueda en pantalla (cargando o con resultados), cambiar el stepper la repite con skeletons, o descarta los resultados si el formulario quedó inválido, `results.ts` (`replaceFlight`, `findFlight`, `applyStatusChange` y, desde HU2 S5, `applyAvailabilityChange`: inmutables; devuelven la misma referencia si no hay cambio; `withRoomFor` aplica Q16 al pintar, así que un vuelo oculto por una caída de cupo vuelve a aparecer cuando se liberan asientos), `searchForm.ts` (validación pura, `withTripType`, que limpia el regreso al pasar a solo ida, y `withPassengers`, que acota a 1–6) y `format.ts` (COP, hora de Colombia, duración). |
| `views/seats/` (HU2 S1–S7) | `SeatMapView` (cargando con skeleton y `role="status"`; 404 → "Vuelo no encontrado"; otro error → alerta con "Reintentar"; éxito → encabezado con ícono `seat` de la marca junto a "Elige tus asientos", resumen del vuelo y tarjeta de cabina con la leyenda arriba; HU2 S2: N sale de `?passengers` con `parsePassengers` y vale 1 si falta o es inválido, A8; título "SkySworn — Asientos"), `components/AircraftSeatGrid` (filas numeradas `A B C` · pasillo · `D E F` en una grilla CSS; filas consecutivas de una misma clase forman una sección con su título: "Business · recargo 80 %" / "Economy"), `components/SeatButton` (`aria-label` "Asiento 3A, Business, disponible"; `aria-pressed` en asientos interactivos `available`/`mine`; deshabilitado si está ocupado o bloqueado por otro; *hover* de libre en `sw-peach-soft` + borde coral y elevación de 1 px para distinguirlo del relleno Durazno sólido de "bloqueado por otro"; `scroll-mb-64` en `< lg` para no ocultar el foco tras el panel inferior, HU2 S7), `components/SeatLegend` y `SeatGlyph`, `components/seatStyles.ts` y `seatAppearance.ts`. HU2 S3: clic en libre → `lockSeat` (`sessionId` + `maxSeats=N`, `aria-busy` en vuelo, 409 → toast + recarga sin skeleton). `components/LockSummaryPanel` (región única "Tu selección": en `< lg` queda fija al pie con `sticky bottom-0 z-30` y lista acotada `max-h-28 overflow-y-auto`, y en `lg+` es barra lateral `sticky top-6`; muestra "N de M", `2A — Business` con precio en COP redondeado, `×` por fila, "Liberar todos" en paralelo con `Promise.allSettled`, total y "Continuar al pago" habilitado solo con N de N, HU2 S3/S4/S7). HU2 S5: `seatEvents.ts` (reducers idempotentes, `data-highlighted` 2 s para cambios de otros, aviso y bloqueo total ante `CANCELLED`, recarga al reconectar). HU2 S6: `components/LockCountdown` (`MM:SS` contra `serverNow()`, rojo `< 60 s`, piso `00:00`) y vencimiento local con reconciliación idempotente ante `seat.released` `EXPIRED`; si ese evento llega antes que el temporizador local, el aviso de vencimiento se muestra igual (HU3 S2). `useSeatMapSocket` sincroniza sus handlers en `useLayoutEffect`. HU3 S4: el hook suma `onSeatBooked`; `applySeatBooked` (idempotente, deja BOOKED y sin bloqueo cada asiento conocido que no lo estaba) y `SeatMapView` resalta 2 s los asientos que cambiaron, incluidos los propios comprados en otra pestaña, que salen de la selección; ningún evento posterior revive un BOOKED (A6). HU3 S5: un vuelo `SOLD_OUT` (al cargar o en vivo) muestra el aviso "Este vuelo está agotado. Ya no quedan asientos disponibles." con "Volver a la búsqueda", igual que el de cancelación (`CLOSED_FLIGHT_NOTICES`). |
| `views/checkout/` (HU3 S1) | `CheckoutView`: lee el mapa con `getSeatMap` y el hash de la sesión, y guarda como "asientos del checkout" los bloqueos propios vigentes en el reloj del servidor, en orden de cabina (Q5); cargando con skeleton y `role="status"`; 404 → "Vuelo no encontrado"; otro error → alerta con "Reintentar"; sin bloqueos → "No tienes asientos reservados en este vuelo" con "Volver al mapa de asientos" (conserva `?passengers`). Encabezado con ícono `passenger`, `FlightSummary` (extraído de `SeatMapView`) y `LockCountdown` del bloqueo que vence primero. Un asiento se pierde al llegar a 00:00 en el reloj del servidor, con `seat.released` (EXPIRED → "Se venció el tiempo de reserva…"; otro motivo → "Ya no tienes reservado…"), con `seat.locked` de otra sesión o, al reconectar, si el mapa leído de nuevo ya no lo muestra como propio; `flight.status_changed` CANCELLED muestra la alerta con "Volver a la búsqueda". En ambos casos "Confirmar y pagar" se deshabilita y el formulario conserva lo escrito (Q13). `components/PassengerFormCard` (`3A — Business` con su precio, nombre, documento y equipaje 0–2 en `SegmentedControl` con `luggage` y la tarifa `extraBaggageFeeCop`), `components/PaymentForm` (aviso `role="note"` de pago simulado, correo de contacto, titular, número agrupado 4-4-4-4 o 4-6-5 en AMEX, `MM/AA` y CVV; errores en línea al salir del campo, vía `useTouched`), `components/CheckoutSummaryPanel` (asientos + maletas adicionales = total en COP; "Confirmar y pagar" deshabilitado mientras el formulario no sea válido), `checkoutForm.ts` (totales y validez con las reglas de `shared`) y `cardFormat.ts`. `routes.ts` arma `seatMapPath`, `checkoutPath` y `bookingPath`. HU3 S2–S3: "Confirmar y pagar" envía la compra con una `idempotency-key` por vuelo persistida en `sessionStorage` (`idempotencyKey.ts`, sobrevive a F5 y se borra al confirmar, Q11), guarda sincrónica con `useRef` contra doble clic, queda deshabilitado con `aria-busy` en vuelo y, con éxito, navega a `/bookings/:pnr`; un 409 cuyos `seatIds` coinciden con asientos del checkout los marca perdidos (alerta de Q13); un 400 se reparte por campo (`serverErrors.ts`) con "Revisa los datos marcados" bajo el botón; cualquier edición borra los errores del servidor. HU3 S4: un `seat.booked` sobre un asiento del checkout lo marca perdido ("Ya no tienes reservado…", la misma alerta de Q13), salvo mientras la compra de esta pestaña está en vuelo o ya terminó (K2: el evento de la propia compra llega antes que el 201). HU3 S5: `LockCountdown` pasa del encabezado a `CheckoutSummaryPanel`, la única región "Resumen de compra": en `< lg` queda fija al pie (`sticky bottom-0`, título solo para lectores de pantalla y subtotales en dos columnas desde `sm`) y en `lg+` es barra lateral `sticky top-6`, así el contador, el total y el botón siempre están a la vista. Si solo faltan datos, el botón deshabilitado lleva `aria-describedby` hacia "Faltan N datos" (`missingFieldCount` en `checkoutForm.ts`), un botón que muestra todos los errores (`revealErrors` → `useTouched(revealAll)`) y enfoca el primer campo con `aria-invalid="true"`; con una alerta de pérdida o cancelación, la indicación no aparece. |
| `views/booking/` (HU3 S2) | `BookingConfirmationView`: lee el boleto con `getBookingByPnr` (por eso sobrevive a F5); cargando con skeleton y `role="status"`; 404 o 400 → "Boleto no encontrado" con "Buscar otro vuelo"; otro error → alerta con "Reintentar". Encabezado con ícono `seat` y "Compra confirmada"; PNR destacado con "Copiar código" y su estado `aria-live` en la misma fila; vuelo en hora de Colombia; pasajeros con asiento, precio y equipaje (`luggage`); panel "Pago" con `VISA •••• 4242`, asientos, maletas y "Total pagado". Título "SkySworn — Boleto PNR". |
| `views/dashboard/` (HU4 S2) | `FlightDashboardView` en `/flights/:flightId/dashboard` (título "SkySworn — Ocupación"): lee `getFlightMetrics`; cargando con `DashboardSkeleton` y `role="status"`; 404 o 400 → "Vuelo no encontrado"; otro error (503, red) → alerta con "Reintentar"; "Volver a vuelos" en todos los estados. Éxito → `DashboardHeader` (ícono `seat`, `StatusBadge`, número, ruta, día y horario en hora de Colombia, "Ver mapa de asientos" a `?passengers=1`, Q7), `ClosedFlightBanner` (SOLD_OUT / CANCELLED, A11), `OccupancyKpiGrid` (Disponibles con su %, Bloqueados, Ocupados, Ocupación confirmada + Demanda activa + barra global; 1 columna hasta `md`, 2 en `md`, 4 en `xl`) y "Desglose por cabina" con `OccupancyLegend` y dos `CabinBreakdownCard` (lado a lado desde `md`). `OccupancyBar` es `role="img"` con un `aria-label` completo y segmentos ocupados → bloqueados → disponibles (Q15). `occupancyStates.ts` toma rellenos y muestras de `APPEARANCE_FILL`/`APPEARANCE_STYLES` de `seats/components/seatStyles.ts` (bloqueado = "bloqueado por otro", R1), así el mapa y el dashboard comparten tokens. `format.ts`: `formatPercent` (`es-CO`, 1 decimal fijo, espacio fino U+202F antes de `%`, Q14) y `availableRate` = `100 − activeDemandRate` (0 sin asientos, R3). Enlaces de entrada: "Ver ocupación" en cada `FlightCard` (todos los estados) y "Ver ocupación en vivo" bajo el resumen de `SeatMapView`; `routes.ts` suma `dashboardPath`. HU4 S3 (tiempo real): `useLiveOccupancy` abre el socket de la sala con `useSeatMapSocket` y pide `GET /metrics` **cada vez que el servidor confirma el join** (`onConnectionChange(true)`, D1): el primero es la carga inicial y los siguientes, la resincronización. Mientras una petición está en curso, los eventos se guardan en orden y se aplican sobre la foto (Q5). `dashboardEvents.ts` tiene los reducers puros (`applyLocked`, `applyReleased`, `applyBooked`, `applyStatusChanged`, `expireLocks`) sobre `Map<seatId, DashboardSeat>`: devuelven el mismo objeto y ningún mensaje si nada cambia, nunca revierten un BOOKED e ignoran otro vuelo o un asiento desconocido (A9). Los KPI y las cabinas salen de `computeOccupancyMetrics` (A6). Vencimiento local (Q4): un temporizador libera el bloqueo más próximo a la hora del servidor (`serverNow`), y el EXPIRED posterior del worker es un no-op (A8). `LiveActivityFeed`: `aria-live="polite"`, máximo 20 entradas, más reciente primero, hora de Colombia; solo los eventos que cambian algo crean entrada (Q6). `ConnectionIndicator` en el encabezado: "En vivo" / "Reconectando…" / "Sin sincronizar". Si falla la resincronización se conservan los datos y aparece "No se pudo sincronizar con el servidor" con "Reintentar" (Q12). Las tarjetas KPI que cambian se resaltan 2 s con `useHighlight` (el anillo solo se anima con `motion-safe`, Q16). HU4 S4: la barra global sale de la tarjeta de ocupación a una fila de ancho completo bajo el grid, junto a "Demanda activa" (lo que la barra pinta: ocupados + bloqueados) y el total de asientos; así las 4 tarjetas KPI tienen el mismo alto en todos los anchos, y cada tarjeta (incluida la fila de demanda, `kpi-demand`) se resalta solo cuando cambia su propio valor. `e2e/dashboard-a11y.spec.ts` audita con axe WCAG 2 A/AA a 1280 y 640 px los estados en vivo (con feed), SOLD_OUT, 503, no encontrado y "Sin sincronizar", y recorre el foco con Tab (`expectVisibleFocusOnTab`). |
| `hooks/useSessionId.ts` (HU2 S3) | UUID v4 por pestaña en `sessionStorage` (`skysworn.sessionId`; un valor que no es UUID v4 se reemplaza) y su `hashSessionId`. El `sessionId` solo viaja en el body del POST y en el header `x-session-id` del DELETE (HU2 S4). |
| `components/ui/BrandIcon.tsx` (HU2 S1) | Pinta los SVG lineales del kit (`seat`, `lock`; desde HU2 S2 también `passenger` y `swap`; desde HU3 S1, `luggage`) con `currentColor` mediante `mask`, sin copiar los archivos ni insertar HTML. |
| `utils/` | `dates.ts` (`todayUtc`, `isCalendarDate`). |

- **Kit de marca sin duplicar activos:** alias `@brand → docs/brand` y `server.fs.allow` en Vite. Única excepción: `public/favicon.png` (64 px, 2,7 kB) derivado de `docs/brand/logo/app-icon.png`, porque `index.html` no resuelve alias y el original pesa 549 kB.
- **SPA en Docker:** nginx responde `index.html` para cualquier ruta (`try_files`), así las rutas del router sobreviven a F5.
- **Sin hexadecimales quemados:** `npm run check:hex -w frontend` revisa `src/components` y `src/views`.
- **XSS:** ESLint prohíbe `dangerouslySetInnerHTML` (`no-restricted-syntax`).
- **Íconos del kit:** `search-flights` (búsqueda), `easy-booking` (CTA de tarjeta) y `travel-calm` (estado vacío), importados desde `@brand/icons`; desde HU2 S1, `lock.svg` en los asientos bloqueados por otro pasajero; desde HU2 S2, `passenger.svg` (selector) y `swap.svg` (invertir ruta); y desde HU2 S7, `seat.svg` junto al título de `SeatMapView`, todos vía `BrandIcon`; desde HU3 S1, `luggage.svg` en el selector de equipaje de cada pasajero del checkout (cierra la deuda C1 de HU2).
- **Tokens derivados sin hexadecimales:** en `tailwind.config.ts`, `sw-neutral` (`color-mix` de `--sw-text-muted` con `--sw-white`, HU2 S1) pinta asientos ocupados y `sw-peach-soft` (`color-mix` de `--sw-peach` al 28 % con `--sw-ivory`, HU2 S7) diferencia el *hover* de un asiento disponible del relleno Durazno sólido de "bloqueado por otro".
- **Accesibilidad:** labels y `aria-pressed` en controles interactivos, anillo de foco naranja visible (`:focus-visible`), `scroll-mb-64` en asientos y, desde HU3 S5, `useStickyBottomClearance` para que el foco nunca quede tapado por el panel inferior en pantallas angostas (WCAG 2.4.11, verificado con Playwright recorriendo el formulario y la cabina con Tab), y contraste/estructura verificados con `axe-core` (WCAG 2 A/AA) en búsqueda, mapa solo lectura, mapa con asientos propios, checkout (vacío, con errores y completo) y boleto en `1280 px` y `640 px` (`e2e/support/axe.ts`).

## 5. Infraestructura

| Archivo | Servicios |
|---|---|
| `docker-compose.yml` | `postgres` (16), `redis` (7) con healthchecks y volúmenes; `db-init` (misma imagen del backend: migraciones + seed idempotente, una sola vez); `backend` (Node 26, arranca solo si `db-init` terminó bien) y `frontend` (build estático servido por nginx). `docker compose up --build -d --wait` deja el stack usable sin pasos manuales |
| `docker-compose.test.yml` | `postgres-test` (5433) y `redis-test` (6380) con datos en `tmpfs`, para las e2e del backend y Playwright; la suite de Playwright crea su propia base `skysworn_e2e` en `postgres-test`, la migra y la siembra en cada corrida |

## 6. Contrato de llaves Redis (HU2 S0, Q1 del plan de la HU2)

| Llave | Tipo | Contenido |
|---|---|---|
| `lock:flight:{flightId}:seat:{seatId}` | String con TTL | `{ sessionId, expiresAt }` en JSON |
| `session_locks:{flightId}:{sessionId}` | Set | `seatId` bloqueados por la sesión en ese vuelo |
| `locks:expirations` | Sorted Set | miembro `{flightId}:{seatId}`, score = vencimiento (ms de Redis `TIME`) |
| `locks:holders` | Hash (HU2 S6) | campo `{flightId}:{seatId}`, valor = `sessionId` (sobrevive a la llave para que el worker limpie `session_locks`) |

El esquema provisional `seat-lock:{flightId}:{seatId}` de la HU1 se eliminó; sus llaves ya no se cuentan. Desde la HU2 S3 se escriben solo mediante el script de adquisición (abajo).

Implementación: `seats/seat-lock.keys.ts` exporta `lockKey`, `flightLocksPattern` (`lock:flight:{flightId}:seat:*`), `sessionLocksKey` y `EXPIRATIONS_KEY`; exige UUID en `flightId`, `seatId` y `sessionId` para que ningún comodín (`*`, `?`, `[`) llegue a una llave o a un patrón de SCAN. `RedisSeatLockAdapter.countActiveLocks(flightIds)` usa `SCAN … MATCH … COUNT 200` (nunca `KEYS`) con un cursor por vuelo, enviando los SCAN pendientes de cada ronda en un único pipeline y deduplicando llaves. Redis no devuelve llaves con TTL vencido, así que solo se cuentan bloqueos vigentes.

`getFlightLocks(flightId)` (HU2 S1) reutiliza el mismo SCAN y lee los valores con un `MGET`; descarta las llaves que vencieron entre SCAN y MGET, los valores que no cumplen el contrato y los bloqueos cuyo `expiresAt` ya pasó (Q10). Es el único lugar que aplica esa regla.

**Adquisición (HU2 S3, Q4 y Q9):** `adapters/seat-lock.scripts.ts` contiene un único script Lua, registrado con `defineCommand` (EVALSHA). En una sola operación atómica:
1. Si la llave del asiento existe, devuelve `ALREADY_HELD` con su `expiresAt` cuando es de la misma sesión (no renueva el TTL), o `TAKEN` en otro caso. Un valor ilegible cuenta como ajeno y nunca se sobrescribe.
2. Quita de `session_locks` los asientos cuyo bloqueo venció o cambió de dueño.
3. Si la sesión ya tiene `maxSeats` asientos, devuelve `LIMIT_REACHED`.
4. Si no, lee `TIME` de Redis, escribe la llave con `SET … NX EX ttl`, hace `SADD` + `EXPIRE ttl` en el set de la sesión (el bloqueo más nuevo es el último en vencer), `ZADD locks:expirations <vencimiento en ms> {flightId}:{seatId}` y `HSET locks:holders {flightId}:{seatId} sessionId` (HU2 S6).

El `expiresAt` en ISO se calcula en Lua a partir de `TIME`, así que todas las instancias del API y el worker de S6 usan un solo reloj. `getSessionLocks(flightId, sessionId)` lee el set con `SMEMBERS` + `MGET` y descarta los bloqueos vencidos o ajenos.

**Liberación (HU2 S4):** un segundo script Lua del mismo archivo, también con `defineCommand`. Si la llave no existe devuelve `NOT_FOUND` sin tocar nada: el miembro de `locks:expirations` de un bloqueo recién vencido le corresponde al worker de S6 (A3). Si el `sessionId` guardado no es el del header devuelve `NOT_OWNER`. Si es el dueño, hace `DEL` de la llave, `SREM` en `session_locks`, `ZREM` en `locks:expirations` y `HDEL` en `locks:holders` en la misma operación, así que nunca quedan miembros huérfanos (un set vacío desaparece solo).

**Expiración automática (HU2 S6):** un tercer script Lua (`CLAIM_EXPIRED_LOCKS_SCRIPT`, registrado con `defineCommand`) lee `TIME` en ms y obtiene hasta `limit` miembros con `ZRANGEBYSCORE locks:expirations -inf nowMs LIMIT 0 limit`. Para cada miembro revisa `PTTL` de su llave de lock: si sigue viva (`ttl > 0`), reajusta su score a `nowMs + ttl`; si ya no existe (`ttl == -2`), hace `ZREM`, lee `sessionId` desde `locks:holders`, ejecuta `SREM` en `session_locks` + `HDEL` en `locks:holders` y devuelve el miembro como reclamado (si `ttl == -1`, limpia los índices sin anunciar evento). Como Lua es atómico, dos barridos en paralelo nunca reclaman el mismo asiento. `SeatLockExpirationWorker` ejecuta el barrido en lotes de 100 (hasta 50 lotes por tick) cada `SEAT_LOCK_SWEEP_INTERVAL_MS` y emite `seat.released` (`EXPIRED`) en el bus interno.

**Limpieza después de una compra (HU3 S2, Q6):** `RELEASE_BOOKED_LOCKS_SCRIPT` recibe la sesión y los asientos comprados; por cada uno borra la llave solo si sigue siendo de la sesión, hace `SREM` del set de la sesión y `ZREM` + `HDEL` solo si `locks:holders` todavía nombra a la sesión. Así nunca borra el bloqueo de otra persona.

**`lockedBy` público (Q2):** la API nunca publica el `sessionId`; publica `hashSessionId(sessionId)` (SHA-256 hex con Web Crypto, en `shared`), que el frontend calcula con `useSessionId` (HU2 S3) para reconocer sus propios asientos.

## 7. Datos (S1)

```mermaid
erDiagram
  flights ||--o{ seats : "ON DELETE CASCADE"
  flights ||--o{ bookings : "NO ACTION (HU3 S0)"
  bookings ||--|{ booking_items : "ON DELETE CASCADE"
  seats ||--o| booking_items : "UNIQUE seat_id, NO ACTION"
  flights {
    uuid id PK
    varchar flight_number UK
    char origin "CHECK ^[A-Z]{3}$"
    char destination "CHECK distinto de origin"
    timestamptz departure_time
    timestamptz arrival_time "CHECK > departure_time"
    numeric base_price "CHECK > 0"
    flight_status status
  }
  seats {
    uuid id PK
    uuid flight_id FK
    varchar seat_number "UNIQUE con flight_id"
    smallint row_number
    char column_letter
    seat_class seat_class
    numeric price_modifier
    seat_status status "AVAILABLE o BOOKED"
    int version
  }
  bookings {
    uuid id PK
    varchar pnr_code UK "CHECK ^[A-HJ-NP-Z2-9]{6}$"
    uuid flight_id FK
    uuid idempotency_key UK
    varchar session_hash "hashSessionId, 64"
    varchar contact_email "254"
    booking_status status "CONFIRMED"
    int seats_subtotal_cop "CHECK >= 0"
    int baggage_total_cop "CHECK >= 0"
    int total_amount_cop "CHECK = asientos + equipaje"
    card_brand card_brand "VISA, MASTERCARD, AMEX, OTHER"
    char card_last4 "CHECK ^[0-9]{4}$"
    timestamptz created_at
  }
  booking_items {
    uuid id PK
    uuid booking_id FK "índice ix_booking_items_booking_id"
    uuid seat_id FK "UNIQUE"
    varchar passenger_full_name "80"
    varchar passenger_document "20"
    int seat_price_cop "CHECK >= 0"
    smallint extra_baggage_count "CHECK 0..2"
    int baggage_fee_cop "CHECK >= 0"
  }
```

- Índice `ix_flights_route_departure (origin, destination, departure_time)`; el `EXPLAIN` de la búsqueda lo usa (`reports/evidence/s1/05-explain.txt`).
- Las restricciones viven en la BD además de en la API (defensa en profundidad).
- **Reservas (HU3 S0):** la BD nunca guarda el número de tarjeta ni el CVV. Un vuelo o un asiento con reservas no se pueden borrar (FK sin acción), y `UNIQUE(seat_id)` es la última barrera contra la doble venta. La migración se prueba en `up` y `down` contra PostgreSQL real (`test/bookings-migration.e2e-spec.ts`).
- **Seed** (`npm run seed -w backend`): días hoy+1 … hoy+14 en UTC, 12 rutas, 3–4 horarios (10:15, 15:30, 19:45 y 23:30 UTC), 120 asientos por vuelo (filas 1–3 BUSINESS). Número de vuelo `SK{ruta}{horario}-{MMDD}`; `ON CONFLICT DO NOTHING` lo hace idempotente. Los asientos se generan con un único `INSERT … SELECT` parametrizado sobre `generate_series` (≈ 70 000 filas en segundos).
- **Asientos BOOKED del seed (HU2 S1, Q6):** `seedBookedSeatNumbers(flight)` elige de forma determinista los asientos ocupados de cada vuelo (12 a 54 según horario y día), repartidos por la cabina con un hash estable (FNV-1a + finalizador de MurmurHash3). BOG → MDE de las 19:45 UTC queda casi lleno todos los días (4 libres). Un único `UPDATE … FROM unnest(...)` parametrizado solo cambia asientos `AVAILABLE`: la segunda corrida no reserva nada y una base sembrada antes converge al patrón.

## 8. Flujo de búsqueda (S1 + S2)

```mermaid
sequenceDiagram
  participant UI as FlightsView
  participant C as FlightsController
  participant S as FlightsService
  participant R as FlightsRepository
  participant L as SeatLockPort (Redis)
  UI->>C: GET /api/flights?tripType&origin&destination&departureDate[&returnDate][&passengers]
  C->>C: ValidationPipe + SearchFlightsQueryDto (400 por campo)
  C->>S: search(query)
  par ida
    S->>R: findByRouteAndDay(origin, destination, departureDate)
  and vuelta (solo ROUND_TRIP)
    S->>R: findByRouteAndDay(destination, origin, returnDate)
  end
  R-->>S: vuelos [día 00:00Z, día+1 00:00Z) + total y BOOKED
  S->>L: countActiveLocks(ids de ida + vuelta) (una sola llamada)
  L-->>S: Map(flightId → bloqueos)
  S->>S: descarta availableSeats < passengers (1 por defecto; HU2 S2, Q16)
  S-->>UI: { outbound, inbound } (FlightDTO[]; inbound = [] en ONE_WAY)
```

## 9. Cambio de estado (S3)

```mermaid
sequenceDiagram
  participant UI as StatusSimulator
  participant G as ThrottlerGuard + StatusSimulatorGuard
  participant C as FlightsController
  participant S as FlightsService
  participant R as FlightsRepository
  participant E as EventEmitter2
  UI->>G: PATCH /api/flights/:id/status { status }
  G->>G: 20 req/min (429) · flag apagado → 404
  G->>C: parseUuidV4('id') + UpdateFlightStatusDto (400 por campo)
  C->>S: updateStatus(id, status)
  S->>R: UPDATE … RETURNING (CTE con conteo de asientos)
  R-->>S: fila actualizada o null (404)
  S->>E: emit(flight.status_changed, { flightId, status, updatedAt })
  S-->>UI: FlightDTO con cupos (incluye bloqueos Redis)
  Note over E: RealtimeGateway lo reenvía por Socket.io (sección 10)
```

- La UI trata `availableSeats = 0` como agotado y la cancelación siempre gana (`effectiveStatus`); solo SCHEDULED y DELAYED con cupos suficientes para `passengers` permiten seleccionar.
- "Seleccionar" navega a `/flights/:flightId/seats?passengers=N` (HU2 S2); en `SeatMapView`, "Continuar al pago" (habilitado con N de N asientos) navega a `/flights/:flightId/checkout?passengers=N` (HU3 S1; antes mostraba el toast Q8 de HU2).

## 10. Tiempo real (S4)

```mermaid
sequenceDiagram
  participant A as Pestaña A (simulador)
  participant S as FlightsService
  participant E as EventEmitter2
  participant G as RealtimeGateway
  participant B as Pestañas suscritas (A, B, …)
  B->>G: connect (Origin = FRONTEND_ORIGIN) + flights:subscribe
  G-->>B: ack true (join flights:feed)
  A->>S: PATCH /api/flights/:id/status
  S->>E: emit(flight.status_changed) tras persistir
  E->>G: @OnEvent
  G->>B: to(flights:feed).emit(flight.status_changed, payload)
  B->>B: applyStatusChange + resaltado 2 s + toast aria-live
```

- **Actualización in-place:** `FlightsView` aplica el evento solo si el vuelo está en pantalla (ida o vuelta); los eventos de otros vuelos se ignoran sin toast. Los filtros viven en `SearchBar` y no se tocan.
- **Toast único por evento:** la pestaña que hace el PATCH también recibe el evento; el toast sale del evento, no de la respuesta HTTP, así que se anuncia una sola vez sin importar cuál llegue primero.
- **Reconexión:** Socket.io reconecta solo; en cada `connect` posterior a una caída el hook vuelve a suscribirse y la vista repite `GET /api/flights` con la última consulta. Con resultados en pantalla la re-consulta es silenciosa (sin "Buscando…", y si falla se conservan los resultados); si la última búsqueda había fallado, se reintenta de forma visible.
- **Sin orden de eventos:** dos eventos del mismo vuelo se aplican en el orden de llegada (deuda del plan, severidad baja).

### 10.1 Salas por vuelo (HU2 S5)

```mermaid
sequenceDiagram
  participant A as Pestaña A (mapa)
  participant B as Pestaña B (mapa)
  participant C as Pestaña C (lista)
  participant S as SeatsService
  participant L as FlightAvailabilityListener
  participant G as RealtimeGateway
  B->>G: flight.join { flightId } (UUID v4)
  G-->>B: ack true (sale de otra sala flight:*)
  C->>G: flights:subscribe
  A->>S: POST …/lock (o DELETE)
  S->>G: seat.locked / seat.released (EventEmitter2)
  G->>B: to(flight:{id}).emit(seat.*)
  S->>L: seat.locked / seat.released
  L->>L: countSeats + countActiveLocks
  L->>G: flight.availability_changed
  G->>C: to(flights:feed).emit(flight.availability_changed)
```

- **Mapa:** los eventos se aplican con reducers idempotentes; el eco de un cambio propio no cambia nada ni resalta. Los eventos que llegan antes de que cargue el mapa se descartan (deuda D9 del plan).
- **Reconexión:** en cada `connect` posterior a una caída, el hook vuelve a hacer `flight.join` y la vista vuelve a pedir `GET /api/flights/:flightId/seats`; si falla, se conserva el mapa actual.
- **Cancelación:** `flight.status_changed` llega también a la sala del vuelo, así que el mapa no necesita suscribirse a todo el feed.
- **Lista:** el cupo se actualiza en el lugar con resaltado y sin toast; Q16 se aplica al pintar.

### 10.2 Compra en tiempo real y SOLD_OUT automático (HU3 S4)

```mermaid
sequenceDiagram
  participant A as Pestaña A (checkout)
  participant S as BookingsService
  participant R as TypeormBookingsRepository
  participant E as EventEmitter2
  participant L as FlightAvailabilityListener
  participant G as RealtimeGateway
  participant B as Pestaña B (mapa, flight:{id})
  participant C as Pestaña C (lista, flights:feed)
  A->>S: POST /api/bookings
  S->>R: confirm (transacción)
  R->>R: asientos → BOOKED; vuelo → SOLD_OUT si no queda ninguno libre
  R-->>S: { booking, created: true, soldOutAt }
  S->>S: releaseBookedLocks (si falla: warn)
  S->>E: seat.booked
  E->>G: @OnEvent → to(flight:{id})
  G->>B: seat.booked { flightId, seatIds }
  E->>L: @OnEvent → countSeats + countActiveLocks
  S->>E: flight.status_changed SOLD_OUT (solo con soldOutAt)
  E->>G: @OnEvent → to([flights:feed, flight:{id}])
  G->>B: flight.status_changed
  G->>C: flight.status_changed
  S-->>A: 201
  L->>G: flight.availability_changed
  G->>C: flight.availability_changed
```

- **Orden (K7):** primero `seat.booked` y después `flight.status_changed`, ambos antes de la respuesta HTTP porque `EventEmitter2` llama a sus listeners de forma síncrona; `flight.availability_changed` llega al final, cuando el listener termina sus consultas.
- **Eco de la propia compra (K2):** el checkout que compró recibe su `seat.booked` antes del 201 y lo ignora mientras el envío está en vuelo.
- **Lista (K8):** con Q16 la tarjeta del vuelo ya desaparece cuando sus últimos asientos se bloquean; el SOLD_OUT se anuncia con el toast "Vuelo X ahora está Agotado".
- **Limpieza fallida:** si `releaseBookedLocks` falla, los bloqueos siguen contando hasta su TTL y el cupo publicado queda por debajo del real hasta que el worker emite `seat.released` EXPIRED (K5, deuda baja).

### 10.3 Dashboard de ocupación en vivo (HU4 S1–S4)

```mermaid
sequenceDiagram
  participant V as FlightDashboardView (useLiveOccupancy)
  participant G as RealtimeGateway
  participant M as GET /api/flights/:flightId/metrics
  participant A as Otra pestaña
  V->>G: flight.join { flightId }
  G-->>V: ack true → onConnectionChange(true)
  V->>V: abre el buffer de eventos
  V->>M: GET /metrics (carga inicial o resincronización)
  A->>G: bloquea, libera o compra
  G->>V: seat.* durante el GET → al buffer, en orden
  M-->>V: foto (PostgreSQL + bloqueos vigentes de Redis, Q11)
  V->>V: aplica la foto y después el buffer (Q5)
  G->>V: eventos siguientes → reducers puros → computeOccupancyMetrics
  V->>V: KPI, barras, cabinas y feed (solo si algo cambió, Q6)
```

- **Mismo cálculo en los dos lados:** el endpoint y el cliente derivan los conteos y las tasas con `computeOccupancyMetrics` de `shared`, así que `available + locked + booked === total` se cumple en la foto y después de cada evento.
- **Resincronización:** cada reconexión termina en un nuevo *ack* del join y repite el ciclo; la resincronización no crea entradas en el feed. Si el GET falla, se conservan los datos y aparece "No se pudo sincronizar con el servidor" con "Reintentar" (Q12).
- **Vencimiento local (Q4):** un temporizador libera el bloqueo más próximo a la hora del servidor; el `seat.released` EXPIRED que llega después del worker es un no-op.
- **Salud del servicio (HU4 S4):** `useServiceHealth` consulta `GET /api/health` cada 15 s y al volver a la pestaña, y el pie muestra "Servicio no disponible" mientras Redis o PostgreSQL no respondan.

## 11. Pruebas y controles estáticos (HU1 S5, HU2 S0–S7, HU3 S0–S5, HU4 S1–S4)

| Nivel | Herramienta | Qué cubre |
|---|---|---|
| Unitarias | Jest (backend: 302), Vitest + RTL (frontend: 467, shared: 241) | DTOs, validadores, servicios, mappers, worker de expiración, reloj de servidor, reducers puros, hooks y componentes |
| Integración | Jest + Supertest + `socket.io-client` contra Postgres/Redis reales (`docker-compose.test.yml`, 279 pruebas) | API completa, migraciones (HU3 S0: `bookings` y `booking_items` con `up` y `down`), compra e idempotencia/resiliencia (HU3 S2–S3: 201/200 idempotente secuencial y concurrente, 409 entre sesiones, `UNIQUE(seat_id)` y vuelo `CANCELLED`/`SOLD_OUT`, 503 *fail-closed* con Redis caído, 429 con `@RouteThrottle('booking')`, auditoría A7 sin fugas en logs; HU3 S4: `seat.booked` solo en la sala del vuelo, cupo recalculado y SOLD_OUT automático en la BD y en las dos salas), seed determinista, scripts Lua, rate limits, CORS y gateway |
| End-to-end | Playwright (`frontend/e2e/`, 58 pruebas en `chrome` y `chrome-short-ttl`) | HU1 (ONE_WAY, ROUND_TRIP, skeleton, vacío, swap, 625 px, tiempo real 2 contextos) y HU2 (pasajeros 1–6, mapa de cabina, bloqueo multi-asiento + F5 + colisión 409, liberación `×`/clic/"Liberar todos", tiempo real en 3 contextos y cancelación en vivo, panel inferior `sticky` en 625/640 px, *hover* diferenciado, teclado + `axe` WCAG 2 A/AA con asientos propios en 1280/640 px, y flujo integral de 2 pestañas con expiración TTL corta) y HU3 S1 (mapa → checkout con 2 tarjetas, equipaje y total en vivo, F5 y estado vacío) y HU3 S2 (compra con 1 maleta → boleto con PNR → F5 → el mismo boleto; asientos ocupados en el mapa), HU3 S4–S5 (escenario del spec §9: la pestaña A busca, compra 2 asientos con 2 + 1 maletas y conserva el PNR tras F5 mientras B los ve BOOKED en vivo; SOLD_OUT con toast y aviso en el mapa; resumen del checkout a la vista, "Faltan N datos", foco no tapado y axe en el checkout y el boleto a 1280/640 px; toast de la lista sin tapar tarjetas) y HU4 S2 (búsqueda → "Ver ocupación" → dashboard con los conteos de `GET /metrics` → mapa → "Ver ocupación en vivo"; 640 px en 1 columna; 404/400), HU4 S3 (dos pestañas: bloquear 2 → liberar 1 → comprar 1, y SOLD_OUT en vivo) y HU4 S4 (tarjetas KPI del mismo alto a 768–1280 px; axe WCAG 2 A/AA a 1280/640 px en vivo con feed, SOLD_OUT, 503, no encontrado y "Sin sincronizar", y foco visible con Tab) |

```mermaid
flowchart LR
  PW["npx playwright test"] --> API["start-api.ts: recrea skysworn_e2e, migra, siembra, compila a backend/dist-e2e y arranca la API :3100"]
  PW --> WEB["vite :5180 (VITE_API_URL → :3100)"]
  API --> PG[("postgres-test :5433")]
  API --> RD[("redis-test :6380")]
```

- Puertos, base y carpeta de compilación propios: la suite corre aunque `npm run dev` o Docker estén activos y nunca toca la base de desarrollo. Desde HU2 S6, el proyecto `chrome-short-ttl` levanta además un API propio en `:3101` contra Redis DB `/1` (`SEAT_LOCK_TTL_SECONDS=6`, barrido cada 200 ms) y su propio Vite en `:5181`, para `seat-expiry.spec.ts` y `hu2-full-flow.spec.ts`.
- Usa el Chrome instalado (`channel: 'chrome'`); con `PW_BROWSER=bundled` usa el Chromium de `npx playwright install chromium`.
- Desde HU3 S5, la salida de cada API de la suite (`api`, `expiry-api`) se guarda en `frontend/e2e-logs/<nombre>.log` (ignorado por git, se reescribe en cada corrida): los web servers de Playwright la descartaban y una advertencia del worker no dejaba rastro. Los helpers compartidos viven en `e2e/support/` (`axe.ts` con `expectNoAxeViolations`, que desde HU4 S2 espera a que terminen las transiciones y animaciones finitas para no auditar colores intermedios, y `expectNotObscured`, `booking.ts`, `flights.ts`).

**Controles estáticos (ESLint, `npm run lint`):** en `frontend/` se prohíbe `dangerouslySetInnerHTML`; en `backend/` se prohíbe pasar a `query`, `where`, `select`, `orderBy`, `from`, joins y similares un template literal con interpolaciones o una concatenación con `+` (SQL armado con valores). `npm run check:hex` bloquea colores hexadecimales en componentes y vistas.
