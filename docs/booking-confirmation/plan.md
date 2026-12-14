# Plan de implementación: HU3, confirmación y procesamiento de la reserva

> Fuente: `docs/booking-confirmation/spec.md` (no se modifica). Plan acordado con grilling y **aprobado el 2026-12-13**: etapas S0 a S5, decisiones Q1 a Q13 y supuestos A1 a A10. Los 6 checklists están aprobados; **S0 cerrada** (2026-12-13), **S1 cerrada** (2026-12-13), **S2 cerrada** (2026-12-13), **S3 cerrada** (2026-12-13), **S4 cerrada** (2026-12-13) y **S5 cerrada** (2026-12-13, ver `reports/slice-05-report.md`). **HU3 cerrada** (2026-12-13); el PR lo abre manualmente la persona responsable del repositorio.

## 0. Contexto
La HU3 se construye sobre el monorepo de HU1 y HU2:
- backend: NestJS, TypeORM e ioredis;
- frontend: React, Vite, Tailwind y react-router-dom;
- contratos compartidos: `@skysworn/shared`.

Se divide en **6 etapas verticales (S0 a S5)**. Cada una funciona de punta a punta y se verifica con criterios objetivos. El método combina **TDD** (rojo → verde → refactor) con **Verification-First**: el checklist de cada etapa se aprueba antes de empezar y ninguna etapa se cierra sin evidencia.

**Documentación que se entrega** (todo en `docs/booking-confirmation/`):
- `plan.md`: este documento, con las decisiones, el mapa de dependencias, las tareas y los checklists.
- `reports/_TEMPLATE.md`: plantilla del reporte técnico.
- `reports/slice-0N-report.md`: el reporte que se escribe al cerrar cada etapa.
- `reports/evidence/sN/`: salidas de comandos y capturas de cada etapa.

### 0.1 Punto de partida en el repositorio
| Hallazgo | Dónde | Impacto |
|---|---|---|
| El ORM es TypeORM con migraciones SQL explícitas y una lista fija de migraciones; el spec pide Prisma | `backend/src/database/migrations/index.ts`, `database/entities.ts` | Desviación Q1 |
| `seats.version` (`@VersionColumn`) se dejó reservada "para Objective 3" | `backend/src/seats/seat.entity.ts` | Se incrementa al pasar a BOOKED |
| `hashSessionId` (SHA-256 hex) ya existe | `shared/src/session-hash.ts` | Es el valor de `bookings.session_hash` |
| El contrato de llaves de Redis y sus scripts Lua ya existen; `RELEASE_LOCK_SCRIPT` es el patrón de borrado condicional | `seats/seat-lock.keys.ts`, `seats/adapters/seat-lock.scripts.ts` | Verificación de propiedad y limpieza post-commit en Lua (S2) |
| Los límites por ruta salen de `ROUTE_THROTTLES` y del env validado | `common/security/route-throttle.ts`, `common/config/env.validation.ts` | Se agrega `booking` (Q12) |
| CORS acepta `Content-Type` y `x-session-id` | `backend/src/app.factory.ts` | Se agrega `idempotency-key` (S0) |
| `FlightAvailabilityListener` escucha `seat.locked` y `seat.released` | `backend/src/flights/flight-availability.listener.ts` | Se agrega `seat.booked` (S4) |
| `flight.status_changed` ya lleva `updatedAt` y el gateway lo emite a `flights:feed` y a `flight:{id}` | `backend/src/realtime/realtime.gateway.ts` | Se reutiliza para SOLD_OUT (S4) |
| En HU2, SOLD_OUT era manual (A2) | `docs/seat_map_locking/plan.md` | Q3 lo vuelve automático |
| "Continuar al pago" muestra el toast "Pago disponible próximamente" (Q8 de HU2) | `frontend/src/views/seats/SeatMapView.tsx` | Navega al checkout (S1) |
| Los reducers del mapa ignoran los asientos BOOKED y no existe `applySeatBooked` | `frontend/src/views/seats/seatEvents.ts` | Se agrega en S4 |
| `seatPrice` (redondeo COP por asiento) vive dentro de `LockSummaryPanel` | `views/seats/components/LockSummaryPanel.tsx` | Pasa a `shared` (A4) |
| `luggage.svg` existe pero la UI no lo usa (deuda C1 de HU2) | `docs/brand/icons/` | Se cierra en S1 |

**Se reutilizan:** `parseUuidV4` (`common/pipes/uuid.pipe.ts`), `RequestHeader` (`common/http/request-header.decorator.ts`), `createValidationPipe`, `AllExceptionsFilter`, `SeatLockUnavailableError` (503), `availableSeats` (`flights/flights.mapper.ts`), `LockCountdown`, `serverClock`, `useSessionId`, `useSeatMapSocket`, `useHighlight`, `formatPrice` (`views/flights/format.ts`), `BrandIcon`, `Button`, `Toast`, `test/support/flights.fixtures.ts`, `frontend/src/test/fakeSocket.ts`, `frontend/e2e/support/` y `scripts/check-hex.mjs`.

## 1. Decisiones (grilling, 2026-12-13)
| # | Decisión |
|---|---|
| Q1 | **Desviación del spec.** Se sigue con TypeORM; no se agrega Prisma. La migración `1797033600002-CreateBookings` es SQL explícito, el adaptador es `bookings/adapters/typeorm-bookings.repository.ts` y la transacción usa `dataSource.transaction` con `SELECT … FOR UPDATE ORDER BY id`. Así no conviven dos ORMs sobre las mismas tablas |
| Q2 | Orden de `POST /api/bookings`: (1) se busca la reserva por `idempotency_key`; si existe y la sesión es la misma → 200 con esa reserva, y si la sesión es otra → 409. (2) Se verifica en Redis que la sesión sea dueña de los bloqueos. (3) Transacción: `FOR UPDATE` de los asientos, segunda consulta de la clave, validación de BOOKED, `bookings` + `booking_items`, asientos a BOOKED y SOLD_OUT si corresponde. (4) Limpieza en Redis y eventos. La misma clave con otro body devuelve la reserva existente (spec). Si se viola `UNIQUE(idempotency_key)`, se lee la reserva otra vez y se responde 200 |
| Q3 | El vuelo pasa a SOLD_OUT automáticamente solo cuando **todos** sus asientos quedan en BOOKED, dentro de la misma transacción. Los bloqueos temporales no cuentan. Reemplaza A2 de HU2 |
| Q4 | `FlightSeatMapDTO` gana el campo aditivo `extraBaggageFeeCop`, leído de `EXTRA_BAGGAGE_FEE_COP` (120000 por defecto), para mostrar la tarifa y la suma en vivo |
| Q5 | El checkout reutiliza `GET /flights/:id/seats` y filtra los asientos de la sesión por su hash, sin endpoint nuevo. Ruta: `/flights/:flightId/checkout?passengers=N` ("Volver al mapa" conserva N). Hay una tarjeta por cada bloqueo de la sesión |
| Q6 | Se acepta la ventana, muy poco probable, entre la verificación en Redis y el commit. La limpieza post-commit (Lua) borra solo las llaves que siguen siendo de la sesión; `seat.booked` corrige la vista de cualquier otra sesión. Queda como deuda baja |
| Q7 | Pago: Luhn; marca por prefijo (4 → VISA; 51–55 y 2221–2720 → MASTERCARD; 34 y 37 → AMEX; el resto → OTHER); CVV de 4 dígitos en AMEX y de 3 en las demás; `MM/YY` válido hasta el último día del mes en hora de Bogotá; titular de 2 a 60 letras. `cardNumber` y `cvv` se descartan en cuanto se extraen `cardBrand` y `cardLast4` |
| Q8 | `fullName`: 3 a 80 caracteres (letras con tildes, espacios, `'` y `-`), con trim y espacios repetidos colapsados. `documentNumber`: 5 a 20 caracteres alfanuméricos, normalizados a mayúsculas. `contactEmail`: en minúsculas, máximo 254 caracteres. Los `seatId` enviados pueden ser un subconjunto de los bloqueos de la sesión (spec) |
| Q9 | El boleto siempre se carga con `GET /api/bookings/:pnrCode`: después del POST, el frontend navega a `/bookings/:pnrCode`. Un solo camino de código cubre F5 |
| Q10 | 6 etapas lineales, de S0 a S5. Mismo gate que HU2. Commit y push al cerrar cada etapa en `feat/hu3-booking-confirmation`. **El PR lo abre manualmente la persona responsable del repositorio, no el agente** |
| Q11 | Se usa una `Idempotency-Key` (UUID v4) por visita al checkout, guardada en `sessionStorage` por vuelo (sobrevive a F5 con la petición en vuelo). Se reutiliza en los reintentos y se borra después del éxito. Un 400 no crea nada, así que reutilizarla es seguro |
| Q12 | `@RouteThrottle('booking')` con `BOOKING_THROTTLE_LIMIT=10` y `BOOKING_THROTTLE_TTL_MS=60000` por IP. En las pruebas se suben para que las ráfagas de concurrencia no reciban 429 |
| Q13 | Si la compra recibe 409 porque un bloqueo venció o es de otra sesión, el checkout muestra una alerta con los asientos perdidos (p. ej. "3A") y el enlace "Volver al mapa de asientos", deshabilita "Confirmar y pagar" y conserva en memoria lo que ya se escribió. Hay un solo campo "Correo de contacto" por reserva |

### 1.1 Supuestos (decisiones menores, a confirmar con cada checklist)
| # | Supuesto | Etapa |
|---|---|---|
| A1 | El 409 por bloqueo perdido trae `errors: [{ field: 'seatIds', message: '<seatNumber>' }]` por cada asiento perdido, y el frontend arma la alerta de Q13 con esa lista | S2 |
| A2 | La ruta del PNR acepta `[A-HJ-NP-Z2-9]{6}` sin distinguir mayúsculas de minúsculas (se normaliza a mayúsculas); cualquier otro valor → 400 | S2 |
| A3 | `BookingConfirmationDTO.flight` = `{ flightId, flightNumber, origin, destination, departureTime, arrivalTime }`; cada `BookingItemDTO` = `{ seatId, seatNumber, seatClass, passengerFullName, seatPriceCop, extraBaggageCount, baggageFeeCop }`. `documentNumber` no se devuelve | S0 |
| A4 | El precio de un asiento es `Math.round(basePrice × priceModifier)`, calculado con `seatPrice` de `shared`, el mismo helper en el backend y en el frontend | S0 |
| A5 | `seat.booked` se emite después de la limpieza en Redis, falle o no (spec §3); `flight.status_changed` SOLD_OUT se emite después del commit | S4 |
| A6 | Si la limpieza falla y luego llega un `seat.released` EXPIRED para un asiento BOOKED, no cambia nada: los reducers ya ignoran los asientos BOOKED | S4 |
| A7 | Ningún log, error ni evento contiene `cardNumber`, `cvv`, `documentNumber` ni el `sessionId` sin hash. Se verifica con un logger espía en las pruebas e2e | S3 |
| A8 | `GET /api/bookings/:pnrCode` queda con el throttle global; el 404 uniforme (inexistente o de otra sesión) evita la enumeración | S2 |
| A9 | La cobertura ≥ 80 % se exige con un umbral por carpeta: `backend/src/bookings`, `shared`, `frontend/src/views/checkout` y `frontend/src/views/booking` | S0 |
| A10 | Demo de SOLD_OUT: el vuelo casi lleno del seed (BOG → MDE 19:45, 4 asientos libres) se agota al comprar con 4 pasajeros | S4 |

## 2. Mapa de dependencias
```mermaid
graph LR
  S0[S0 Base: contratos, esquema y config] --> S1[S1 Checkout de solo lectura]
  S1 --> S2[S2 Compra de punta a punta y boleto]
  S2 --> S3[S3 Idempotencia, concurrencia y resiliencia]
  S2 --> S4[S4 Tiempo real y SOLD_OUT]
  S3 --> S4
  S4 --> S5[S5 Pulido, E2E y DoD]
```
| Etapa | Depende de | Qué consume |
|---|---|---|
| S0 | HU2 cerrada | Suite de HU1 y HU2 en verde como red de seguridad |
| S1 | S0 | Contratos de `shared`, `extraBaggageFeeCop` y `seatPrice` |
| S2 | S1 | Formularios del checkout, migración y entidades, CORS |
| S3 | S2 | `POST /api/bookings` funcionando y su transacción |
| S4 | S2, S3 | La compra confirmada, SOLD_OUT dentro de la transacción y la validación del estado del vuelo |
| S5 | Todas | La UI y la API completas |

S3 y S4 podrían avanzar en paralelo una vez cerrada S2, pero S4 necesita las reglas del estado del vuelo y la limpieza resiliente de S3; por eso el orden es lineal: S0 → S5.

## 3. Flujo de trabajo por etapa (igual para todas)
1. Revisar y **aprobar el checklist** de la etapa.
2. Escribir las pruebas de "Pruebas primero" y verlas **fallar**. La salida se guarda en `reports/evidence/sN/`.
3. Implementar hasta que estén en verde.
4. Refactorizar con las pruebas en verde.
5. Ejecutar la **verificación objetiva** completa, con capturas del navegador real cuando hay UI.
6. Escribir `reports/slice-0N-report.md` y actualizar `docs/ia.md` y `docs/architecture.md`.
7. Commit y push de la etapa. Revisión contigo antes de empezar la siguiente.

**Gate común (aplica a todas las etapas):**
- `npm run typecheck`, `npm run lint`, `npm run format:check` y `npm run build` terminan con 0 errores.
- `npm test`, `npm run test:e2e` y `npm run test:e2e:web` (desde S1) quedan en verde.
- `npm run test:cov`: ≥ 80 % de líneas en `backend/src/bookings`, `backend/src/seats`, `backend/src/flights`, `backend/src/realtime`, `shared` y en las vistas nuevas (A9).
- `npm run check:hex` no encuentra ninguna coincidencia.
- `git diff --stat docs/booking-confirmation/spec.md` queda vacío.

---

## S0: Base (contratos, esquema y configuración)
**Objetivo:** dejar listos los contratos, el esquema persistente y la configuración, sin cambios visibles de comportamiento.
**Demostrable:** después de `docker compose down -v && docker compose up --build -d --wait`, existen `bookings` y `booking_items` con sus restricciones; `GET /seats` devuelve `extraBaggageFeeCop`; el preflight de CORS acepta `idempotency-key`.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T0.1 | Contratos en `shared/src/types.ts`: `CardBrand`, `BookingStatus` (`CONFIRMED`), `BookingPassengerInput`, `PaymentInput`, `CreateBookingRequest`, `BookingItemDTO`, `BookingConfirmationDTO` (A3), `MAX_EXTRA_BAGGAGE = 2`, `PNR_ALPHABET` y `PNR_LENGTH`; `extraBaggageFeeCop` en `FlightSeatMapDTO` (Q4) | `shared/src/` |
| T0.2 | `seatPrice(basePrice, priceModifier)` se mueve a `shared` y `LockSummaryPanel` lo consume (A4) | `shared/src/`, `views/seats/components/` |
| T0.3 | `SEAT_BOOKED = 'seat.booked'` y `SeatBookedPayload { flightId, seatIds }` | `shared/src/events.ts` |
| T0.4 | Migración `1797033600002-CreateBookings`: enums `card_brand` y `booking_status`; `bookings` (`UNIQUE pnr_code`, `UNIQUE idempotency_key`, FK a `flights`, CHECK `card_last4 ~ '^[0-9]{4}$'`, CHECK de montos ≥ 0, `session_hash varchar(64)`); `booking_items` (FK con `ON DELETE CASCADE`, `UNIQUE seat_id`, FK a `seats`, CHECK `extra_baggage_count BETWEEN 0 AND 2`); índice en `booking_items.booking_id`; se registra en `MIGRATIONS` | `backend/src/database/migrations/` |
| T0.5 | Entidades `Booking` y `BookingItem` en `ENTITIES` | `backend/src/bookings/`, `database/entities.ts` |
| T0.6 | Variables `EXTRA_BAGGAGE_FEE_COP` (entero ≥ 0, 120000 por defecto) y `BOOKING_THROTTLE_LIMIT` / `BOOKING_THROTTLE_TTL_MS` (Q12) en `env.validation.ts`, `.env.example`, `test-env.ts` y `docker-compose.yml`; entrada `booking` en `ROUTE_THROTTLES` | `backend/src/common/` |
| T0.7 | `SeatsService.getSeatMap` devuelve `extraBaggageFeeCop` | `backend/src/seats/` |
| T0.8 | CORS: `allowedHeaders` con `idempotency-key` | `backend/src/app.factory.ts` |
| T0.9 | Umbrales de cobertura por carpeta (A9) | `backend/jest-cov.config.ts`, config de Vitest |

### Pruebas primero (rojo)
- **shared:** los valores exactos de `CardBrand`, `BookingStatus`, `SEAT_BOOKED` y `PNR_ALPHABET` (sin `0`, `O`, `1` ni `I`); `seatPrice` redondea a pesos; `expectTypeOf` de los DTOs.
- **config:** `EXTRA_BAGGAGE_FEE_COP` negativo o no entero → error al arrancar; los valores por defecto coinciden con Q4 y Q12.
- **migraciones e2e:** `up` y `down` limpios; insertar dos `booking_items` con el mismo `seat_id` → violación de unicidad; lo mismo con `pnr_code` e `idempotency_key` repetidos; `extra_baggage_count = 3` → violación del CHECK; borrar un `booking` borra sus ítems.
- **seats e2e:** `GET /seats` incluye `extraBaggageFeeCop = 120000`.
- **CORS e2e:** el preflight de `POST /api/bookings` con `idempotency-key` y `x-session-id` desde el origen permitido recibe los headers de CORS; desde otro origen no los recibe.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `docker compose down -v && docker compose up --build -d --wait` | stack sano; `db-init` aplica las 3 migraciones |
| `psql -c '\d bookings' -c '\d booking_items'` | columnas, `UNIQUE` y CHECK del spec |
| `curl -s localhost:3000/api/flights/{id}/seats \| jq .extraBaggageFeeCop` | `120000` |
| Gate común | en verde |

### Checklist de completitud S0 — aprobado (2026-12-13), ✅ ejecutado y cerrado (2026-12-13, ver `reports/slice-00-report.md`; desviaciones D1 a D6 y deuda para S2 aprobadas)
- [x] Contratos y eventos de HU3 en `shared`, con `seatPrice` compartido
- [x] Migración `bookings` y `booking_items` con todas las restricciones del spec, `up` y `down` limpios
- [x] Entidades TypeORM registradas (desviación Q1 documentada)
- [x] Env `EXTRA_BAGGAGE_FEE_COP` y `BOOKING_THROTTLE_*` validados y documentados
- [x] `extraBaggageFeeCop` en el mapa de asientos
- [x] CORS acepta `idempotency-key` solo desde el origen autorizado
- [x] Umbrales de cobertura por carpeta configurados
- [x] Gate común superado
- [x] Reporte S0, commit y push

---

## S1: Checkout de solo lectura
**Objetivo:** pasar del mapa al checkout y ver una tarjeta por asiento bloqueado, con equipaje, pago simulado y resumen en vivo. Todavía no se envía nada.
**Demostrable:** bloquear 2 de 2 → "Continuar al pago" → `/flights/{id}/checkout?passengers=2` muestra 2 tarjetas (`3A — Business`), el contador, el ícono de equipaje con la tarifa y el total, que sube 120.000 COP por cada maleta.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T1.1 | Ruta `/flights/:flightId/checkout` en `App.tsx`; "Continuar al pago" navega con `passengers` y se retira el toast Q8 de HU2 | `frontend/src/App.tsx`, `views/seats/SeatMapView.tsx` |
| T1.2 | `CheckoutView`: carga con `getSeatMap` y filtra los asientos propios (Q5); encabezado con el resumen del vuelo y `LockCountdown`; skeleton, error y estado vacío con "Volver al mapa de asientos" | `views/checkout/CheckoutView.tsx` |
| T1.3 | `PassengerFormCard`: título `3A — Business`, nombre completo, documento y selector de 0, 1 o 2 maletas con `<BrandIcon name="luggage"/>` y la tarifa unitaria | `views/checkout/components/` |
| T1.4 | `PaymentForm`: titular, número agrupado visualmente (4-4-4-4, o 4-6-5 en AMEX), `MM/YY`, CVV y el aviso "Pago simulado — no se realizará ningún cargo real"; campo "Correo de contacto" (Q13) | `views/checkout/components/` |
| T1.5 | Validación inline en el cliente con las mismas reglas de Q7 y Q8 (helpers puros, sin duplicar las del backend: se prueban con los mismos casos) | `views/checkout/` |
| T1.6 | `CheckoutSummaryPanel`: subtotal de asientos + subtotal de equipaje = total en COP; "Confirmar y pagar" en coral, deshabilitado mientras el formulario no sea válido | `views/checkout/components/` |
| T1.7 | Expiración local: con el contador en 00:00, el botón se deshabilita y aparece un aviso con "Volver al mapa de asientos" | `views/checkout/` |

### Pruebas primero (rojo)
- **RTL:** una tarjeta por asiento propio, en orden de cabina; cambiar el equipaje de 0 a 2 actualiza el subtotal y el total; un nombre o documento inválido muestra su error inline; una tarjeta inválida (Luhn, vencida, CVV incorrecto para su marca) muestra su error; sin bloqueos → estado vacío con enlace; con el contador en 00:00 (fake timers) → botón deshabilitado y aviso.
- **helpers:** Luhn, detección de marca y vencimiento a fin de mes en Bogotá, con los mismos casos tabulados que usará el backend en S2.
- **Playwright:** bloquear 2 asientos → "Continuar al pago" → el checkout muestra 2 tarjetas y el total; F5 conserva el checkout.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| Navegador real | capturas del checkout a 1280 y 640 px con el ícono de equipaje y el total en vivo |
| `npm run check:hex` | 0 coincidencias |
| Gate común | en verde |

### Checklist de completitud S1 — aprobado (2026-12-13, con D1 a D6), ✅ ejecutado y cerrado (2026-12-13, ver `reports/slice-01-report.md`; desviaciones D7 a D10 y deuda para S5 aprobadas)
- [x] "Continuar al pago" navega al checkout (sin el toast Q8)
- [x] Una tarjeta por asiento bloqueado, con nombre, documento y equipaje de 0 a 2 con `luggage`
- [x] Formulario de pago simulado con número agrupado y el aviso explícito
- [x] Resumen en vivo: asientos + equipaje = total, en COP
- [x] Validaciones inline coherentes con Q7 y Q8 (en `shared`, D3)
- [x] Estado vacío y expiración local con enlace al mapa (y reacción en vivo, D1)
- [x] Playwright del paso mapa → checkout en verde, con capturas
- [x] Gate común superado
- [x] Reporte S1, commit y push

---

## S2: Compra de punta a punta y boleto digital
**Objetivo:** confirmar la compra con datos ficticios, persistir la reserva de forma atómica, obtener el PNR y ver el boleto, que sobrevive a F5.
**Demostrable:** completar el checkout → "Confirmar y pagar" → `/bookings/{PNR}` con el PNR, "Copiar código", los pasajeros con su equipaje, `VISA •••• 4242` y el total pagado; F5 conserva el boleto; en el mapa, los asientos quedan BOOKED.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T2.1 | `payment.validator.ts`: Luhn, marca, CVV por marca, vencimiento (Q7); devuelve `{ cardBrand, cardLast4 }` y nunca guarda el número | `backend/src/bookings/` |
| T2.2 | `pnr.generator.ts`: 6 caracteres de `PNR_ALPHABET` con `crypto.randomInt`; el servicio reintenta hasta 5 veces si choca `UNIQUE(pnr_code)` | `backend/src/bookings/` |
| T2.3 | DTOs: `CreateBookingDto` (1 a 6 pasajeros, `seatId` sin repetir, `extraBaggageCount` entero de 0 a 2, sanitización de Q8, `payment` anidado) y validación de la ruta del PNR (A2) | `backend/src/bookings/dto/` |
| T2.4 | `SeatLockPort.verifyOwnership(flightId, sessionId, seatIds)` (Lua, devuelve los asientos perdidos) y `releaseBookedLocks(flightId, sessionId, seatIds)` (Lua: DEL condicional al dueño, SREM, ZREM y HDEL; Q6) | `seats/ports/`, `seats/adapters/` |
| T2.5 | `BookingsRepositoryPort` + `TypeormBookingsRepository`: transacción con `FOR UPDATE ORDER BY id`, asientos inexistentes o de otro vuelo → 404, asiento BOOKED → 409, inserción de `bookings` e ítems, asientos a BOOKED (con `version + 1`) y `findByPnr` | `backend/src/bookings/ports/`, `adapters/` |
| T2.6 | `BookingsService.create` (Q2 pasos 2 a 4): ownership → 409 con A1; totales en el servidor; `session_hash`; limpieza post-commit con `warn` si falla. `findByPnr` compara el hash → 404 uniforme | `backend/src/bookings/bookings.service.ts` |
| T2.7 | `BookingsController`: `POST /api/bookings` (201; headers `x-session-id` e `idempotency-key` validados como UUID v4) y `GET /api/bookings/:pnrCode` | `backend/src/bookings/bookings.controller.ts`, `bookings.module.ts` |
| T2.8 | `services/bookings.service.ts`: `createBooking` y `getBookingByPnr` | `frontend/src/services/` |
| T2.9 | Envío desde el checkout: "Confirmar y pagar" con `aria-busy` mientras la petición está en vuelo; éxito → navega a `/bookings/:pnr` (Q9); 409 por bloqueo perdido → alerta de Q13; 400 → errores inline por campo | `views/checkout/` |
| T2.10 | `BookingConfirmationView`: PNR destacado, "Copiar código" con confirmación en `aria-live`, resumen del vuelo, pasajeros con asiento y equipaje (`luggage`), `VISA •••• 4242`, total pagado y "Buscar otro vuelo"; 404 → "Boleto no encontrado" | `views/booking/` |

### Pruebas primero (rojo)
- **unit:** validador de pago (tabla compartida con S1); el PNR solo usa el alfabeto permitido; 5 colisiones seguidas → error controlado, 4 → éxito; totales = Σ `seatPrice` + Σ maletas × tarifa, ignorando cualquier total enviado por el cliente (que de todos modos lo rechaza `forbidNonWhitelisted`).
- **e2e (PostgreSQL y Redis reales):** compra exitosa → 201, asientos BOOKED en la BD, ninguna llave de bloqueo en Redis (`lock:*`, `session_locks`, `locks:expirations` y `locks:holders`); `cardNumber` y `cvv` no aparecen en ninguna columna ni en la respuesta. 400: tarjeta vencida, `extraBaggageCount = 3`, `seatId` repetidos, 0 o 7 pasajeros, headers ausentes o inválidos, propiedades extra. 404: vuelo o asiento inexistente. 409: bloqueo vencido o de otra sesión, **sin cambios en la BD**. `GET /bookings/:pnr`: el dueño → 200; otra sesión o un PNR inexistente → el mismo 404; formato inválido → 400.
- **RTL:** `aria-busy` durante el envío; un 409 muestra los asientos perdidos; el boleto muestra la tarjeta enmascarada, y "Copiar código" llama al portapapeles y avisa a los lectores de pantalla.
- **Playwright:** bloquear → checkout con 1 maleta → pagar con `4242 4242 4242 4242` → boleto con PNR → F5 → el mismo boleto.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `curl -i -X POST …/api/bookings -H 'x-session-id: …' -H 'idempotency-key: …'` | `201` con `pnrCode` de 6 caracteres |
| `psql -c "SELECT status FROM seats WHERE id IN (…)"` | `BOOKED` |
| `psql -c "SELECT * FROM bookings"` | `card_last4` y `card_brand`, sin el número ni el CVV |
| `redis-cli --scan --pattern 'lock:flight:*'` después de la compra | sin las llaves compradas |
| `curl -i …/api/bookings/{PNR} -H 'x-session-id: <otra>'` | `404` |
| Navegador real | capturas del boleto antes y después de F5 |

### Checklist de completitud S2 — aprobado (2026-12-13, con X1 a X10), ✅ ejecutado y cerrado (2026-12-13, ver `reports/slice-02-report.md`; desviaciones D11 a D18 y deuda para S3 aprobadas)
- [x] Validación de pago (Q7) y de pasajeros (Q8) en el backend, con `whitelist` y `forbidNonWhitelisted`
- [x] PNR sin caracteres ambiguos, con hasta 5 reintentos
- [x] Transacción atómica con `FOR UPDATE` ordenado; asientos a BOOKED; totales calculados en el servidor
- [x] 409 por bloqueo perdido sin mutar PostgreSQL, con la lista de asientos (A1)
- [x] Limpieza post-commit en Redis, condicional al dueño
- [x] `GET /bookings/:pnr` con 404 uniforme ante un PNR de otra sesión
- [x] Ningún dato sensible de pago persistido ni devuelto
- [x] Vista del boleto con "Copiar código" accesible, que sobrevive a F5
- [x] Playwright de la compra completa en verde, con capturas
- [x] Gate común superado
- [x] Reporte S2, commit y push

---

## S3: Idempotencia, concurrencia y resiliencia
**Objetivo:** que un doble clic, un reintento de red o una carrera entre sesiones nunca dupliquen la compra ni vendan dos veces un asiento, y que las fallas de la infraestructura respondan como define el spec.
**Demostrable:** el mismo POST enviado dos veces devuelve el mismo PNR; con Redis detenido, la compra responde 503 sin detalles internos.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T3.1 | Q2 paso 1: búsqueda por `idempotency_key` antes de Redis; misma sesión → 200, otra → 409; segunda consulta dentro de la transacción después de `FOR UPDATE`; la violación de `UNIQUE(idempotency_key)` se resuelve leyendo la reserva | `bookings/bookings.service.ts`, `adapters/` |
| T3.2 | El controlador responde 201 si la reserva se crea y 200 si se repite | `bookings/bookings.controller.ts` |
| T3.3 | Vuelo CANCELLED o SOLD_OUT → 409 (se lee el estado dentro de la transacción con `FOR UPDATE` de la fila del vuelo) | `bookings/adapters/` |
| T3.4 | Redis caído antes de la transacción → `SeatLockUnavailableError` (503, *fail-closed*); limpieza post-commit fallida → `warn` sin datos sensibles y 201 | `bookings/bookings.service.ts` |
| T3.5 | `@RouteThrottle('booking')` en el POST (Q12) | `bookings/bookings.controller.ts` |
| T3.6 | Frontend (Q11): la clave se guarda en `sessionStorage` por vuelo, se reutiliza en los reintentos y se borra después del éxito; un doble clic no genera un segundo envío | `views/checkout/`, `services/bookings.service.ts` |

### Pruebas primero (rojo)
- **Idempotencia (e2e):** 2 POST **simultáneos** con la misma clave y la misma sesión → exactamente 1 fila en `bookings` y el mismo PNR en ambas respuestas (201 y 200); un reintento secuencial → 200 con la misma reserva; la misma clave con otra sesión → 409.
- **Concurrencia (e2e):** se fuerza la ventana (se inserta directo en BD un ítem del asiento, o se usan dos sesiones con bloqueos manipulados en Redis) → exactamente 1 reserva y la otra recibe 409, sin filas huérfanas.
- **Estado del vuelo (e2e):** CANCELLED o SOLD_OUT → 409 sin cambios.
- **Resiliencia (e2e):** con el cliente Redis desconectado → 503 sin `stack` ni `ECONNREFUSED`, y la BD sin cambios; un fallo forzado en `releaseBookedLocks` → 201 y un `warn` en el log.
- **Throttle (e2e):** con `BOOKING_THROTTLE_LIMIT=2`, la tercera petición → 429.
- **Logs limpios (A7):** un logger espía en todos los escenarios anteriores nunca contiene el número de tarjeta, el CVV, el documento ni el `sessionId` crudo.
- **RTL:** un doble clic envía una sola petición; un reintento después de un error de red usa la misma clave.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| El mismo `curl` POST dos veces | `201` y luego `200` con el mismo `pnrCode` |
| `psql -c "SELECT count(*) FROM bookings WHERE idempotency_key = '…'"` | `1` |
| `docker compose stop redis` + `curl` POST | `503` con mensaje controlado |
| `docker compose logs backend \| grep -E '4242424242424242\|<cvv>\|<sessionId>'` | sin coincidencias |

### Checklist de completitud S3 — aprobado (2026-12-13), ✅ ejecutado y cerrado (2026-12-13, ver `reports/slice-03-report.md`)
- [x] Idempotencia: 2 POST simultáneos → 1 reserva y 1 PNR; otra sesión → 409
- [x] Sin doble venta bajo concurrencia (`FOR UPDATE` + `UNIQUE(seat_id)`)
- [x] Vuelo CANCELLED o SOLD_OUT → 409
- [x] Redis caído → 503 *fail-closed*; fallo de la limpieza post-commit → `warn` y compra confirmada
- [x] Throttle `booking` configurable → 429
- [x] Logs y errores sin datos sensibles (A7)
- [x] Clave de idempotencia por visita en el frontend (Q11)
- [x] Gate común superado
- [x] Reporte S3, commit y push

---

## S4: Tiempo real y SOLD_OUT automático
**Objetivo:** que todas las pestañas vean al instante los asientos comprados, que el cupo se actualice en la lista y que el vuelo pase solo a SOLD_OUT; que el checkout reaccione a expiraciones y cancelaciones en vivo.
**Demostrable:** dos pestañas; A compra 2 asientos y B los ve pasar a BOOKED (gris, con transición) sin recargar. Al comprar los 4 asientos libres del vuelo casi lleno, la lista muestra SOLD_OUT.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T4.1 | `BookingsService` emite `SEAT_BOOKED` después de la limpieza (A5) | `bookings/bookings.service.ts` |
| T4.2 | `RealtimeGateway`: `@OnEvent(SEAT_BOOKED)` → `seat.booked { flightId, seatIds }` a `flight:{flightId}` | `realtime/realtime.gateway.ts` |
| T4.3 | `FlightAvailabilityListener` también escucha `SEAT_BOOKED` | `flights/flight-availability.listener.ts` |
| T4.4 | SOLD_OUT (Q3): la transacción lo aplica y, tras el commit, se emite `FLIGHT_STATUS_CHANGED` con `updatedAt` | `bookings/` |
| T4.5 | `useSeatMapSocket` gana `onSeatBooked`; `applySeatBooked` (idempotente) en `seatEvents.ts`; `SeatMapView` aplica BOOKED con la transición de `useHighlight` | `hooks/`, `views/seats/` |
| T4.6 | `CheckoutView` se suscribe a `flight:{flightId}`: `seat.released` EXPIRED de un asiento propio, o un `seat.booked` sobre uno (otra pestaña), deshabilita el pago con el aviso de Q13; `flight.status_changed` CANCELLED deshabilita el pago y enlaza a la búsqueda; al reconectar se vuelve a leer el mapa | `views/checkout/` |
| T4.7 | `FlightsView` y SeatMapView muestran SOLD_OUT al recibir `flight.status_changed` (comportamiento de HU1, se verifica) | `views/flights/`, `views/seats/` |

### Pruebas primero (rojo)
- **e2e gateway (2 clientes socket.io reales):** después de una compra, solo los miembros de `flight:{id}` reciben `seat.booked` con ambos `seatIds`; `flights:feed` recibe `flight.availability_changed` con el valor correcto; comprar los últimos asientos emite `flight.status_changed` SOLD_OUT en ambas salas y deja `flights.status = SOLD_OUT` en la BD; con asientos libres no se emite.
- **unit:** el listener recalcula la disponibilidad con `seat.booked`; si la limpieza falla, `seat.booked` se emite igual.
- **hook y RTL:** `seat.booked` deja los asientos BOOKED y deshabilitados con la transición; aplicarlo dos veces no cambia nada; un `seat.released` EXPIRED posterior no cambia un asiento BOOKED (A6); en el checkout, la expiración de un asiento propio o CANCELLED deshabilitan el pago con aviso y enlace.
- **Playwright (2 contextos):** A compra 2 asientos → B los ve BOOKED sin recargar.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| Playwright de 2 contextos | en verde, con capturas de A y B |
| Compra de los 4 asientos libres del vuelo casi lleno (A10) | SOLD_OUT en la BD y en la lista de vuelos, en vivo |
| Manual: PATCH del simulador a CANCELLED con el checkout abierto | pago deshabilitado y aviso con enlace |

### Checklist de completitud S4 — aprobado (2026-12-13, con K1 a K7), ✅ ejecutado y cerrado (2026-12-13, ver `reports/slice-04-report.md`; K8, el refactor de los helpers de Playwright y la deuda aprobados, con los dos ajustes de UX llevados a S5)
- [x] `seat.booked` llega solo a la sala del vuelo, con los `seatIds` comprados
- [x] `flight.availability_changed` se recalcula con cada compra
- [x] SOLD_OUT automático cuando todos los asientos quedan BOOKED (Q3), en la BD y en vivo
- [x] SeatMapView aplica BOOKED de forma idempotente, con transición
- [x] El checkout reacciona en vivo a la expiración y a la cancelación
- [x] Prueba de 2 contextos en verde, con evidencia
- [x] Gate común superado
- [x] Reporte S4, commit y push

---

## S5: Pulido UX/UI, E2E y Definition of Done
**Objetivo:** cerrar la UX y la marca, automatizar el escenario de dos pestañas del spec y demostrar el DoD con evidencia.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T5.1 | Responsive a 640 y 1280 px en el checkout y el boleto; foco visible; etiquetas y `aria-describedby` en los errores; el resumen de compra no puede quedar fuera de la vista en pantallas angostas | `views/checkout/`, `views/booking/` |
| T5.2 | Revisión de pixel perfection con capturas, contra el kit de marca (`docs/brand/`) | `frontend/src/` |
| T5.3 | Playwright integral (spec §9): A busca un vuelo → bloquea 2 asientos → checkout con equipaje adicional → paga → PNR → F5; B ve los 2 asientos BOOKED en vivo; axe WCAG 2 A/AA sin violaciones en el checkout y el boleto, a 1280 y 640 px | `frontend/e2e/` |
| T5.4 | Verificaciones estáticas: `check:hex`, sin `dangerouslySetInnerHTML`, sin SQL concatenado | scripts |
| T5.5 | Stack desde cero: `docker compose down -v && docker compose up --build -d --wait` + demo en Chrome real | raíz |
| T5.6 | Documentación: `docs/architecture.md` (módulo bookings, tablas, transacción, idempotencia, eventos), `README.md` (demo de compra en dos pestañas), `docs/ia.md` y la deuda C1 de HU2 cerrada | `docs/`, raíz |
| T5.7 | Matriz del DoD del spec, punto por punto, con su evidencia | `reports/slice-05-report.md` |

### Pruebas primero (rojo)
- Las especificaciones de Playwright de T5.3 y las aserciones de axe se escriben antes de los ajustes de UI.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `npm run test:e2e:web` | todas en verde, con trazas y capturas |
| Docker desde cero | stack sano, migraciones aplicadas y demo funcional |
| Gate común | en verde |

### Checklist de completitud S5 = DoD del spec — aprobado (2026-12-13, con P1 a P7 y las cuatro propuestas de UX), ✅ ejecutado y cerrado (2026-12-13, ver `reports/slice-05-report.md`; D-S5-1 a D-S5-5 y la deuda media de `seat-expiry` aprobadas)
- [x] Migraciones de `bookings` y `booking_items` aplicadas limpiamente desde `docker compose down -v && docker compose up --build -d --wait`
- [x] `POST /api/bookings` y `GET /api/bookings/:pnrCode` verificados con todos sus códigos HTTP, la idempotencia, el control de propiedad y el cálculo de precios en el servidor
- [x] `<BrandIcon name="luggage"/>` integrado en el checkout y el boleto; `npm run check:hex` = 0
- [x] Transición permanente a BOOKED y sincronización en vivo (`seat.booked` + `flight.availability_changed`) verificadas en dos pestañas
- [x] Cobertura ≥ 80 % en `backend/src/bookings`, `shared` y las vistas nuevas; `typecheck`, `lint`, `format:check`, `build`, `test:cov`, `test:e2e`, `test:e2e:web` y axe en verde; commits y comentarios en inglés
- [x] Documentación final (`architecture.md`, `README.md`, `ia.md`, `plan.md`) y reporte S5 con la matriz del DoD
- [x] Commit y push en `feat/hu3-booking-confirmation` (el PR lo abre manualmente la persona responsable del repositorio)

---

## 4. Deuda técnica conocida desde el plan
| Deuda | Origen | Severidad |
|---|---|---|
| Ventana entre la verificación en Redis y el commit: un bloqueo puede vencer y ser tomado por otra sesión en esos milisegundos; la otra sesión ve el asiento pasar a BOOKED | Q6 | Baja |
| Se usa TypeORM en lugar de Prisma (desviación de nombres y herramienta respecto al spec) | Q1 | Baja |
| El `sessionId` es un secreto portador en `sessionStorage`: el boleto solo se recupera desde la misma pestaña (por diseño del spec, sin cuentas) | Spec §1 | Media |
| La misma `idempotency-key` con un body distinto devuelve la reserva existente, sin detectar el cambio | Q2 | Baja |
| ~~En pantallas angostas, el contador y el resumen de compra no quedan a la vista al bajar por el formulario del checkout (T5.1)~~ Cerrada en S5: resumen fijo al pie en `< lg`, con el contador | S1 | Media |
| ~~"Confirmar y pagar" deshabilitado no dice qué falta~~ Cerrada en S5: "Faltan N datos" con `aria-describedby`, muestra los errores y enfoca el primer campo | S1 | Baja (S5) |
| ~~El mapa de un vuelo agotado solo muestra la insignia "Agotado", sin un aviso como el de cancelación~~ Cerrada en S5 | S4 | Baja (S5) |
| ~~El toast de la lista de vuelos aparece sobre la última tarjeta, a media altura en pantallas de 900 px~~ Cerrada en S5: el toast va en la franja del encabezado | S4 (HU1) | Baja (S5) |
| Si falla la limpieza post-commit en Redis, el cupo publicado queda por debajo del real hasta el TTL (K5) | S4 | Baja |
| `seat-expiry.spec.ts` intermitente (1 de 4 corridas completas): el API de TTL corto no emitió `seat.released` EXPIRED; el log queda en `frontend/e2e-logs/expiry-api.log` | S5 | Media (aprobada) |
| Heredadas de HU2: SCAN por vuelo, sin control de orden de los eventos, PATCH del simulador sin autenticación | HU2 §4 | Baja / Alta en producción |

## 5. Verificación de este entregable (documentación)
- Archivos nuevos: `docs/booking-confirmation/plan.md`, `reports/_TEMPLATE.md` y `reports/evidence/`.
- `spec.md` sin cambios; ningún archivo de código creado.
- Los 6 checklists quedan aprobados y en "⏳ pendiente de ejecución".
