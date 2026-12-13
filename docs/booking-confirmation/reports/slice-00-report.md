# Reporte técnico — S0 Base: contratos, esquema y configuración

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu3-booking-confirmation` / `5a0adc7` (código), `8f6bc72` (reporte) |
| Autoría | AngelicaAgudelo + IA (ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 (con las decisiones 1 a 8 de la revisión previa) |

## 1. Resumen
Quedan listos los contratos, el esquema y la configuración de la HU3, sin cambios visibles de comportamiento:
- `shared` tiene los contratos de la reserva, el evento `seat.booked` y `seatPrice`, que ahora usa `LockSummaryPanel`.
- La migración `1797033600002-CreateBookings` crea `bookings` y `booking_items`. Se probó en `up` y `down` contra PostgreSQL real y `db-init` la aplica desde cero.
- `GET /api/flights/:id/seats` devuelve `extraBaggageFeeCop`.
- El preflight de CORS acepta `idempotency-key` solo desde `FRONTEND_ORIGIN`.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| shared | `shared/src/types.ts` | `CardBrand` y `BookingStatus` (`as const`); `MAX_EXTRA_BAGGAGE`, `PNR_ALPHABET` y `PNR_LENGTH`; `BookingPassengerInput`, `PaymentInput`, `CreateBookingRequest`, `BookingFlightSummaryDTO`, `BookingItemDTO` y `BookingConfirmationDTO` (A3); `extraBaggageFeeCop` en `FlightSeatMapDTO` (Q4) |
| shared | `shared/src/events.ts`, `pricing.ts` | `SEAT_BOOKED = 'seat.booked'` y `SeatBookedPayload`; `seatPrice(basePrice, priceModifier)` (A4) |
| backend | `database/migrations/1797033600002-CreateBookings.ts`, `migrations/index.ts` | Enums `card_brand` y `booking_status`, tablas, restricciones e índice (sección 6, D6); registrada en `MIGRATIONS` |
| backend | `bookings/booking.entity.ts`, `booking-item.entity.ts`, `database/entities.ts` | Entidades `Booking` y `BookingItem` (Q1), registradas en `ENTITIES` |
| backend | `common/config/env.validation.ts`, `common/security/route-throttle.ts` | `EXTRA_BAGGAGE_FEE_COP` (entero ≥ 0; un valor vacío no cuenta como 0), `BOOKING_THROTTLE_LIMIT` y `BOOKING_THROTTLE_TTL_MS`; entrada `booking` en `ROUTE_THROTTLES` |
| backend | `seats/seats.service.ts` | `getSeatMap` devuelve `extraBaggageFeeCop` desde el entorno |
| backend | `app.factory.ts` | `idempotency-key` en `allowedHeaders` |
| backend | `jest-cov.config.ts`, `test/test-env.ts` | Umbral del 80 % en `./src/bookings/`; `BOOKING_THROTTLE_LIMIT=10000` en las pruebas (Q12) |
| frontend | `views/seats/components/LockSummaryPanel.tsx`, `test/seatMap.ts`, `vite.config.ts` | Usa `seatPrice` de `shared`; el fixture trae `extraBaggageFeeCop`; umbrales para `views/checkout/**` y `views/booking/**` (A9) |
| infra / docs | `.env.example`, `docker-compose.yml`, `docs/architecture.md`, `plan.md` | Variables nuevas documentadas y pasadas al backend; dos comentarios de `.env.example` pasados al inglés; arquitectura (tablas, CORS, entorno, conteos) |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `shared/test/bookings.test.ts`: enums, alfabeto PNR, `seatPrice` y `expectTypeOf` de los DTOs y del evento | unit (Vitest + typecheck) | `01-red-shared.txt` (9 fallos) | `05-green-shared.txt` |
| `shared/test/seats.test.ts`: `FlightSeatMapDTO` con `extraBaggageFeeCop` | unit (typecheck) | `01-red-shared.txt` | `05-green-shared.txt` |
| `env.validation.spec.ts`: valores por defecto de Q4 y Q12, tarifa negativa, decimal, vacía o no numérica → error | unit | `02-red-config.txt` | `06-green-config-seats-unit.txt` |
| `route-throttle.spec.ts`: `booking` lee sus propias variables | unit | `02-red-config.txt` | `06-green-config-seats-unit.txt` |
| `seats.service.spec.ts`: `getSeatMap` lee la tarifa del entorno (95000 en la prueba, no el valor por defecto) | unit | `04-red-seat-map-unit.txt` | `06-green-config-seats-unit.txt` |
| `bookings-migration.e2e-spec.ts`: columnas, índice, `UNIQUE` (`seat_id`, `pnr_code`, `idempotency_key`), los CHECK, el enum, la cascada, las FK, el mapeo de las entidades y `down` → `up` | integración (Postgres real) | `03-red-e2e.txt` | `07-green-e2e.txt` |
| `seats-map.e2e-spec.ts`: `extraBaggageFeeCop = 120000` | e2e | `03-red-e2e.txt` | `07-green-e2e.txt` |
| `app.e2e-spec.ts`: el preflight de `POST /api/bookings` con `idempotency-key` y `x-session-id` desde el origen permitido recibe CORS; desde otro origen no | e2e | `03-red-e2e.txt` | `07-green-e2e.txt` |

Línea base antes de tocar código (`00-baseline-*.txt`): shared 78, backend 208, frontend 271 y e2e 197, todo en verde. Al cierre: shared 108, backend unit 215, frontend 271 y e2e 220.

**Cobertura** (`10-gate-test-cov.txt`; en el backend, unit + e2e):
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/bookings` | 100 | ≥ 80 % |
| `backend/src/seats` | 100 | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |
| `frontend/src/views/checkout` | sin archivos (S1) | ≥ 80 % |
| `frontend/src/views/booking` | sin archivos (S2) | ≥ 80 % |

El umbral de `views/checkout/**` se probó con un archivo temporal sin cubrir: Vitest falló con `Coverage for lines (0%) does not meet "src/views/checkout/**" threshold (80%)`. Sin archivos, no bloquea. Así, el umbral queda configurado y empieza a aplicarse cuando exista la primera vista.

## 4. Evidencias
Todo está en `reports/evidence/s0/`:
- Gate (`10-gate-*.txt`): `typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov`, `test:e2e` y `check:hex` (0 coincidencias) terminan en `exit 0`. `test:e2e:web` empieza a contar desde S1, según el plan. `git diff --stat docs/booking-confirmation/spec.md` sale vacío.
- `20-docker-from-scratch.txt`: `docker compose down -v && docker compose up --build -d --wait` deja todo sano y `db-init` termina con `Exited (0)`.
- `21-db-init-migrations.txt`: las 3 migraciones se ejecutan y el seed se aplica después.
- `22-psql-schema.txt`: `\d bookings` y `\d booking_items` muestran columnas, `UNIQUE`, CHECK, FK e índice, y la tabla `migrations` tiene 3 filas.
- `23-curl-seat-map.txt`: `extraBaggageFeeCop: 120000` en el API de Docker.
- `24-curl-cors-preflight.txt`: desde `http://localhost:5173` responde 204 con `Access-Control-Allow-Headers: Content-Type,x-session-id,idempotency-key`. Desde `https://evil.example.com` no hay headers de CORS (404, la ruta todavía no existe).
- `25-seat-map-panel-shared-seatprice-1366.jpg`: Chrome real sobre el stack Docker. 1A Business $574.200 (319.000 × 1,8), 4A Economy $319.000 y total $893.200, sin errores de consola desde que empezó el registro. Después de "Liberar todos", Redis quedó sin llaves de bloqueo para ese vuelo.

## 5. Checklist de completitud
- [x] Contratos y eventos de HU3 en `shared`, con `seatPrice` compartido: `05-green-shared.txt`, captura `25`
- [x] Migración `bookings` y `booking_items` con todas las restricciones del spec, `up` y `down` limpios: `07-green-e2e.txt`, `21`, `22`
- [x] Entidades TypeORM registradas (desviación Q1 documentada): prueba "entities (Q1)" en `07-green-e2e.txt`
- [x] Env `EXTRA_BAGGAGE_FEE_COP` y `BOOKING_THROTTLE_*` validados y documentados: `06`, `.env.example`, `docker-compose.yml`
- [x] `extraBaggageFeeCop` en el mapa de asientos: `07`, `23`
- [x] CORS acepta `idempotency-key` solo desde el origen autorizado: `07`, `24`
- [x] Umbrales de cobertura por carpeta configurados: sección 3
- [x] Gate común superado: `10-gate-*.txt`
- [x] Reporte S0, commit y push

## 6. Desviaciones respecto al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| D1. TypeORM en lugar de Prisma (migración SQL explícita y entidades) | Q1: no conviven dos ORMs sobre las mismas tablas | Plan (Q1) |
| D2. CHECK adicionales: `total = asientos + equipaje`, PNR con el alfabeto `[A-HJ-NP-Z2-9]{6}`, montos ≥ 0; largos `contact_email varchar(254)`, `passenger_full_name varchar(80)` y `passenger_document varchar(20)` (Q8) | Defensa en profundidad con muy poco costo | Revisión previa (decisión 6) |
| D3. `bookings.flight_id` y `booking_items.seat_id` sin `ON DELETE`: un vuelo o asiento con reservas no se puede borrar | El spec no lo define; borrar en cascada eliminaría reservas pagadas. Lo cubre una prueba | Revisión humana (2026-12-13) |
| D4. Tipo adicional `BookingFlightSummaryDTO` en `shared` | Le pone nombre a la forma de `flight` en A3, para que el backend y el boleto reutilicen el mismo tipo | Revisión humana (2026-12-13) |
| D5. `EXTRA_BAGGAGE_FEE_COP` vacío → error (no se toma como 0) | Con `@Type(() => Number)`, `''` se convertiría en 0, que es un valor válido, y la tarifa quedaría gratis sin aviso | Revisión humana (2026-12-13) |
| D6. Los umbrales de `views/checkout` y `views/booking` no verifican nada hasta que existan esas carpetas | Comportamiento comprobado de Vitest (sección 3) | Revisión previa (decisión 4) |

### 6.1 Aprobaciones
Revisión humana realizada (2026-12-13): D3, D4 y D5 aprobadas, junto con la deuda de la sección 7 para S2. D1, D2 y D6 ya estaban aprobadas (plan y revisión previa). **S0 cerrada sin pendientes.**

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| `deleteFlightsOnRoutes` (fixture e2e) no borra reservas: cuando S2 cree reservas en sus pruebas, debe borrarlas antes, por D3 | Baja | S2 |
| `booking_items` no garantiza en la base que el asiento sea del mismo vuelo que la reserva (haría falta `flight_id` en el ítem y una FK compuesta); lo valida la transacción de S2 | Baja | S2 (se decide allí) |

## 8. Riesgos y siguientes pasos
- `docker compose down -v` recreó la base de desarrollo (5432) con el seed. Cualquier dato manual anterior se perdió, como estaba aprobado.
- Siguiente: S1, checkout de solo lectura.
