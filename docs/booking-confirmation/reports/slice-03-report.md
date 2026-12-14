# Reporte técnico — S3 Idempotencia, concurrencia y resiliencia

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu3-booking-confirmation` / `<commit S3>` |
| Autoría | AngelicaAgudelo + IA (ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 |

## 1. Resumen
Se cerró la robustez de `POST /api/bookings` y del checkout en S3:
- **Idempotencia (`Idempotency-Key`, Q2):**
  - Paso 1 antes de Redis: búsqueda por `idempotency_key` en PostgreSQL; si existe con el mismo `session_hash` → `200 OK` con la reserva existente sin tocar Redis ni duplicar registros; si pertenece a otra sesión → `409 Conflict` (`IdempotencyKeyConflictError`).
  - Dentro de la transacción (`confirm`), segunda lectura de `idempotency_key` después de bloquear `Flight` y `Seat`s (`FOR UPDATE`) y captura de `uq_bookings_idempotency_key` (`IdempotencyKeyCollisionError`) para resolver carreras entre vuelos/asientos distintos. En reintentos (`created: false`), se omite la limpieza en Redis.
- **Concurrencia y estado del vuelo:**
  - Bloqueo pesimista en orden único: `Flight` (`FOR UPDATE`) → `Seat`s (`FOR UPDATE ORDER BY seat.id ASC`), previniendo *deadlocks* por construcción.
  - Si el vuelo está `CANCELLED` o `SOLD_OUT` → `409 Conflict` (`FlightNotBookableError`) sin mutar PostgreSQL.
  - Cualquier colisión en `UNIQUE(seat_id)` (`uq_booking_items_seat_id`) se mapea a `409 Conflict` (`SeatsAlreadyBookedError` con los asientos afectados, cerrando la deuda de S2).
- **Resiliencia, *rate limiting* y auditoría de logs:**
  - Redis caído antes de la transacción → `503 Service Unavailable` (*fail-closed*, sin *stack trace* ni `ECONNREFUSED`). Fallo post-commit en `releaseBookedLocks` → `warn` sin secretos y reserva confirmada (`201`).
  - `@RouteThrottle('booking')` en `POST /api/bookings` (`BOOKING_THROTTLE_LIMIT=10`, `BOOKING_THROTTLE_TTL_MS=60000` por defecto), manteniendo `GET /api/bookings/:pnrCode` con el límite global (A8).
  - Auditoría A7 con logger espía en todos los desenlaces (`201`, `200`, `400`, `404`, `409`, `429`, `503`, fallo de limpieza): cero fugas de `cardNumber`, `cvv`, `documentNumber` ni `x-session-id` sin hash.
- **Frontend (Q11):**
  - `idempotencyKey` persistida en `sessionStorage` por vuelo (`skysworn.bookingIdempotencyKey.<flightId>`), sobreviviente a `F5`, reutilizada en reintentos, borrada tras éxito, y protegida contra doble clic sincrónico mediante `useRef`.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| backend | `bookings/booking.errors.ts` | `IdempotencyKeyConflictError` (409), `FlightNotBookableError` (409) e `IdempotencyKeyCollisionError` (señal interna) |
| backend | `bookings/ports/bookings-repository.port.ts` | `findByIdempotencyKey`, `status` en `BookableFlightSeats.flight`, `ConfirmBookingResult { booking, created }` |
| backend | `bookings/adapters/typeorm-bookings.repository.ts` | Bloqueo `Flight` + `Seat`s en orden fijo (`FOR UPDATE`), segunda lectura de idempotencia, rechazo `CANCELLED`/`SOLD_OUT`, mapeo de `uq_bookings_idempotency_key` y `uq_booking_items_seat_id` |
| backend | `bookings/bookings.service.ts` | Flujo Q2 pasos 1–4, re-lectura ante `IdempotencyKeyCollisionError` y limpieza en Redis condicionada a `created` |
| backend | `bookings/bookings.controller.ts` | `@RouteThrottle('booking')` en `POST /api/bookings` y respuesta dinámica `201` vs. `200` |
| frontend | `views/checkout/idempotencyKey.ts`, `views/checkout/CheckoutView.tsx` | Persistencia de `idempotency-key` por vuelo en `sessionStorage`, limpieza al confirmar y guarda sincrónica `submittingRef` contra doble clic |
| docs | `docs/booking-confirmation/plan.md`, `docs/architecture.md`, `docs/ia.md` | Cierre del checklist S3 y actualización de flujos e historial |

## 3. Pruebas
| Prueba | Tipo (unit / e2e / integración / RTL / Playwright) | Rojo (evidencia) | Verde |
|---|---|---|---|
| `bookings.service.spec.ts` (19 casos): replay idempotente, conflicto entre sesiones, `IdempotencyKeyCollisionError`, `FlightNotBookableError`, `503` Redis | unit (Jest) | `01-red-backend-unit.txt` | `10-gate-test.txt` |
| `bookings.e2e-spec.ts` (+8 casos S3): replay secuencial (mismo/distinto body), 2 POST simultáneos (mismo vuelo y vuelos distintos), otra sesión → 409, colisión real `UNIQUE(seat_id)` y carrera entre 2 sesiones → 409, `CANCELLED`/`SOLD_OUT` → 409, fallo post-commit → 201 + `warn` | e2e (PostgreSQL + Redis reales) | `02-red-backend-e2e.txt` | `10-gate-test-e2e.txt` |
| `bookings-redis-down.e2e-spec.ts`: `503` sin detalles internos al caer Redis, con replay `200` aún operativo | e2e (PostgreSQL + Redis reales) | `02-red-backend-e2e.txt` | `10-gate-test-e2e.txt` |
| `bookings-throttle.e2e-spec.ts`: `BOOKING_THROTTLE_LIMIT=2` → 3.ª petición `429` (`Retry-After`), `GET` con límite global | e2e (PostgreSQL + Redis reales) | `02-red-backend-e2e.txt` | `10-gate-test-e2e.txt` |
| `bookings-log-audit.e2e-spec.ts`: logger espía en `201/200/400/404/409/503` sin secretos (A7) | e2e (PostgreSQL + Redis reales) | `02-red-backend-e2e.txt` | `10-gate-test-e2e.txt` |
| `CheckoutView.test.tsx` (+3 casos S3, 38 total): `sessionStorage` entre remontajes (F5), borrado al confirmar, doble clic sincrónico | RTL (Vitest) | `03-red-frontend.txt` | `10-gate-test.txt` |
| Suite completa Playwright (`test:e2e:web -- --workers=1`, 33 casos) | Playwright | — | `11-gate-e2e-web.txt` |

Totales al cierre: `shared` 219, `backend` unit 288, `frontend` 344, `backend` e2e 261 (26 suites) y `test:e2e:web` 33, todo en verde.

**Cobertura** (`10-gate-test-cov.txt`):
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/bookings` | 98,7 (`adapters` 98,61; `dto` 100; `ports` 100) | ≥ 80 % |
| `backend/src/seats` | 100 (`adapters` 98,11) | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |
| `frontend/src/views/checkout` | 100 (`idempotencyKey.ts` 100) | ≥ 80 % |
| `frontend/src/views/booking` | 100 | ≥ 80 % |

## 4. Evidencias
Todo en `docs/booking-confirmation/reports/evidence/s3/`:
- Rojo (`01` a `03`): fallos previos a implementar en unit, e2e y RTL.
- Gate (`10-gate-*.txt`, `11-gate-e2e-web.txt`): `typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov`, `test:e2e`, `test:e2e:web --workers=1` (33 en verde) y `check:hex` (0 coincidencias) con salida 0; `10-gate-spec-unchanged.txt` vacío (`spec.md` sin cambios respecto a `0ba3e16`).
- Docker en vivo (`20-docker-verification.txt`): reconstrucción (`docker compose up --build -d --wait`), bloqueo de `1A` en `SK011-1214`, `POST` #1 → `201` (`MK78TD`), `POST` #2 idempotente → `200` (`MK78TD`, `psql count(*) = 1`), `POST` #3 con otra sesión → `409`, `docker compose stop redis` + `POST` → `503` controlado sin *stack trace*, `docker compose start redis` hasta sano, y 0 coincidencias de datos sensibles en `docker compose logs backend`.

## 5. Checklist de completitud
- [x] Idempotencia: 2 POST simultáneos → 1 reserva y 1 PNR; otra sesión → 409 (`bookings.e2e-spec.ts`, `20-docker-verification.txt`)
- [x] Sin doble venta bajo concurrencia (`FOR UPDATE` + `UNIQUE(seat_id)`) (`bookings.e2e-spec.ts`)
- [x] Vuelo CANCELLED o SOLD_OUT → 409 (`bookings.service.spec.ts`, `bookings.e2e-spec.ts`)
- [x] Redis caído → 503 *fail-closed*; fallo de la limpieza post-commit → `warn` y compra confirmada (`bookings-redis-down.e2e-spec.ts`, `bookings.e2e-spec.ts`, `20-docker-verification.txt`)
- [x] Throttle `booking` configurable → 429 (`bookings-throttle.e2e-spec.ts`)
- [x] Logs y errores sin datos sensibles (A7) (`bookings-log-audit.e2e-spec.ts`, `20-docker-verification.txt`)
- [x] Clave de idempotencia por visita en el frontend (Q11) (`CheckoutView.test.tsx`)
- [x] Gate común superado (`10-gate-*.txt`, `11-gate-e2e-web.txt`)
- [x] Reporte S3, commit y push

## 6. Desviaciones respecto al spec
Ninguna nueva respecto al plan aprobado (Q1–Q13 y A1–A10).

### 6.1 Aprobaciones
Checklist de S3 aprobado (2026-12-13).

## 7. Deuda técnica
| Deuda | Severidad (Alta / Media / Baja) | Slice u objetivo sugerido |
|---|---|---|
| Ventana mínima entre verificación en Redis y commit (aceptada en Q6) | Baja | — |
| Misma `idempotency-key` con body distinto devuelve la reserva existente (Q2) | Baja | — |
| `seat.booked` y transición automática a `SOLD_OUT` en tiempo real | — | S4 |

## 8. Riesgos y siguientes pasos
- Siguiente: **S4** (emisión de `seat.booked`, actualización en vivo de `SeatMapView`, reacción del checkout en vivo y transición automática a `SOLD_OUT` dentro de la transacción).
