# Reporte técnico — S4 Tiempo real y SOLD_OUT automático

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu3-booking-confirmation` / `b404d9f` (código y evidencia) + commit de documentación |
| Autoría | AngelicaAgudelo + IA (ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 (con K1 a K7) |

## 1. Resumen
Ahora todas las pestañas ven una compra en el momento:
- **`seat.booked`:** después de la limpieza en Redis (falle o no), `BookingsService` emite `SEAT_BOOKED { flightId, seatIds }` en el bus interno. `RealtimeGateway` lo reenvía solo a `flight:{flightId}` y `FlightAvailabilityListener` recalcula el cupo para `flights:feed` con la fórmula de HU2. Un reintento idempotente (`200`) o una compra rechazada no emiten nada.
- **SOLD_OUT automático (Q3):** dentro de la misma transacción, con la fila del vuelo ya bloqueada, el vuelo pasa a `SOLD_OUT` solo si no queda ningún asiento fuera de BOOKED. Los bloqueos temporales no cuentan. `confirm` devuelve el `updated_at` como `soldOutAt` y el servicio emite `flight.status_changed` después de `seat.booked` (K7), hacia las dos salas.
- **Mapa:** `applySeatBooked` es idempotente. Los asientos comprados quedan grises y deshabilitados para siempre, con el resaltado de 2 s. Los propios comprados en otra pestaña salen de la selección. Ningún `seat.released` o `seat.locked` posterior los revive (A6).
- **Checkout:** un `seat.booked` sobre un asiento propio deshabilita el pago con la alerta de Q13. El de la propia compra se ignora (K2): en vivo llegó 4 ms antes que el 201 (`20-docker-verification.txt`). La expiración, la cancelación y la reconexión ya estaban desde S1 (D1).
- **Lista:** el cupo en vivo y el SOLD_OUT ya funcionaban desde HU1 y HU2; en S4 se verificaron con pruebas (T4.7, K8).

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| backend | `bookings/ports/bookings-repository.port.ts` | `ConfirmBookingResult.soldOutAt: string \| null` |
| backend | `bookings/adapters/typeorm-bookings.repository.ts` | `sellOutIfFull`: `UPDATE flights … WHERE NOT EXISTS (asiento fuera de BOOKED) RETURNING updated_at` dentro de la transacción |
| backend | `bookings/bookings.service.ts` | Inyecta `EventEmitter2`; `announce` emite `seat.booked` y, con `soldOutAt`, `flight.status_changed` SOLD_OUT; el resultado del servicio vuelve a ser `{ booking, created }` |
| backend | `realtime/realtime.gateway.ts` | `@OnEvent(SEAT_BOOKED)` → `seat.booked` solo a `flight:{id}`, con los campos del contrato |
| backend | `flights/flight-availability.listener.ts` | `@OnEvent(SEAT_BOOKED)` → recalcula `flight.availability_changed` |
| frontend | `hooks/useSeatMapSocket.ts` | Handler `onSeatBooked` |
| frontend | `views/seats/seatEvents.ts`, `SeatMapView.tsx` | `applySeatBooked` idempotente; resaltado de los asientos que cambian |
| frontend | `views/checkout/CheckoutView.tsx` | `seat.booked` sobre un asiento propio → perdido (`'gone'`, K4), ignorado mientras `submittingRef` está activo (K2) |
| e2e | `frontend/e2e/support/booking.ts`, `booking-realtime.spec.ts`, `booking.spec.ts` | Helpers de compra compartidos y spec de 2 y 3 contextos |
| docs | `plan.md`, `docs/architecture.md` (sección 10.2), `docs/ia.md` | Checklist de S4, flujo y bitácora |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `bookings.service.spec.ts` (+6): `seat.booked` después de la limpieza y también si falla; SOLD_OUT después de `seat.booked`; nada en reintento previo o dentro de la transacción, ni en un 409 | unit (Jest) | `01-red-backend-unit.txt` | `10-gate-test.txt` |
| `flight-availability.listener.spec.ts` (+1): recalcula con `seat.booked` | unit (Jest) | `01-red-backend-unit.txt` | `10-gate-test.txt` |
| `bookings-realtime.e2e-spec.ts` (9): solo `flight:{id}` recibe `seat.booked` (no otra sala ni el feed, sin el `sessionId`); sin evento en el reintento ni en el 409; cupo correcto en el feed; SOLD_OUT en la BD y en las dos salas, en orden K7 y con el `updatedAt` de la BD; el mapa de asientos devuelve SOLD_OUT; con asientos libres o bloqueados por otra sesión, no hay SOLD_OUT; el reintento de la compra que agotó el vuelo no emite nada | e2e (2 a 4 clientes Socket.io reales, PostgreSQL y Redis) | `02-red-backend-e2e.txt` (5 rojas; las 4 guardas negativas ya pasaban) | `10-gate-test-e2e.txt` |
| `useSeatMapSocket.test.ts`: reenvía `seat.booked` al handler vigente | hook (Vitest) | `03-red-frontend.txt` | `10-gate-test.txt` |
| `seatEvents.test.ts` (4): BOOKED sin bloqueo; misma referencia si no cambia nada; idempotente; A6 | unit (Vitest) | `03-red-frontend.txt` | `10-gate-test.txt` |
| `SeatMapView.test.tsx` (+5): BOOKED con transición; idempotencia y A6; los propios salen de la selección sin aviso de vencimiento; otro vuelo se ignora; insignia "Agotado" en vivo | RTL | `03-red-frontend.txt` (3 rojas; otro vuelo y "Agotado" ya pasaban) | `10-gate-test.txt` |
| `CheckoutView.test.tsx` (+3): `seat.booked` propio → pago deshabilitado con enlace; otros asientos u otro vuelo → nada; eco de la propia compra antes del 201 → sin alerta y navega al boleto (K2) | RTL | `03-red-frontend.txt` | `10-gate-test.txt` |
| `FlightsView.test.tsx` (+1): SOLD_OUT en vivo → "Agotado" y toast; con 0 cupos la tarjeta sale (Q16) | RTL | pasaba (verificación de T4.7) | `10-gate-test.txt` |
| `booking-realtime.spec.ts` (2): A compra 2 asientos y B los ve BOOKED con transición, sin recargar; comprar los 4 libres del vuelo casi lleno (día +11) → toast "Agotado" en la lista, insignia y asientos ocupados en el mapa, SOLD_OUT en el API | Playwright (Chrome) | `04-red-e2e-web.txt` | `11-gate-e2e-web.txt` |

Totales al cierre: `shared` 219, backend unit 295, frontend 357, backend e2e 270 (27 suites) y `test:e2e:web` 35, todo en verde.

**Cobertura** (`10-gate-test-cov.txt`):
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/bookings` | 98,76 (`adapters` 98,68) | ≥ 80 % |
| `backend/src/seats` | 100 (`adapters` 98,11) | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |
| `frontend/src/views/checkout` | 100 | ≥ 80 % |
| `frontend/src/views/booking` | 100 | ≥ 80 % |
| `frontend/src/views/seats` | 100 | ≥ 80 % |

## 4. Evidencias
Todo en `docs/booking-confirmation/reports/evidence/s4/`:
- **Rojo (`01` a `04`):** unit, e2e, RTL y Playwright antes de implementar.
- **Gate (`10-gate-*.txt`, `11-gate-e2e-web.txt`):**
  - `typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov`, `test:e2e` y `test:e2e:web --workers=1` (35 en verde), todos con salida 0.
  - `check:hex`: 0 coincidencias.
  - `10-gate-spec-unchanged.txt` vacío.
- **Docker en vivo (`20-docker-verification.txt`), sobre el stack reconstruido:**
  - A10: un cliente Socket.io en `flights:feed` y otro en `flight:{id}` del vuelo casi lleno `SK013-1221`. Se bloquean los 4 asientos libres (el cupo baja de 3 a 0) y luego:
    - `seat.booked` con los 4 asientos;
    - `flight.status_changed` SOLD_OUT en las dos salas;
    - `POST` → `201`, y el reintento → `200` con el mismo PNR;
    - `availability_changed` = 0.
  - `psql`: `SOLD_OUT`, 120/120 BOOKED y 1 reserva. `redis-cli`: sin llaves. Logs del backend: 0 coincidencias de tarjeta o documento.
  - Cancelación en Chrome real sobre `localhost:5173`: con el checkout abierto, `PATCH` CANCELLED → alerta "Este vuelo fue cancelado…" con "Volver a la búsqueda" y "Confirmar y pagar" deshabilitado. Después, el vuelo se devolvió a `SCHEDULED`.
- **Capturas (`screens/`):** `tab-a-ticket.png`, `tab-b-seats-booked.png` (1A y 1B grises con el anillo de transición), `list-sold-out-toast.png`, `seat-map-sold-out.png`, `checkout-before-cancel.png` y `checkout-after-cancel.png`.

## 5. Checklist de completitud
- [x] `seat.booked` llega solo a la sala del vuelo, con los `seatIds` comprados (`bookings-realtime.e2e-spec.ts`, `20-docker-verification.txt`)
- [x] `flight.availability_changed` se recalcula con cada compra (listener unit, e2e, Docker)
- [x] SOLD_OUT automático cuando todos los asientos quedan BOOKED (Q3), en la BD y en vivo (e2e, Playwright, `psql`)
- [x] SeatMapView aplica BOOKED de forma idempotente, con transición (`seatEvents.test.ts`, RTL, Playwright)
- [x] El checkout reacciona en vivo a la expiración y a la cancelación (S1/D1 + `seat.booked` en S4; RTL y Chrome real)
- [x] Prueba de 2 contextos en verde, con evidencia (`booking-realtime.spec.ts`, capturas)
- [x] Gate común superado
- [x] Reporte S4, commit y push

## 6. Desviaciones respecto al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| K1. `ConfirmBookingResult.soldOutAt` y `UPDATE … WHERE NOT EXISTS … RETURNING updated_at` dentro de la transacción | El `updatedAt` del evento sale de la BD, y el SOLD_OUT se decide con la fila del vuelo ya bloqueada (no hay carrera entre dos compras del mismo vuelo) | Checklist (2026-12-13) |
| K2. El checkout ignora `seat.booked` mientras su compra está en vuelo o ya terminó | El bus interno es síncrono: el evento llega antes que el 201 (medido en vivo: 4 ms antes) | Checklist (2026-12-13) |
| K3. De T4.6, solo `seat.booked` era nuevo (lo demás venía de S1/D1); T4.7 se verificó sin código nuevo | Ya implementado y probado en etapas anteriores | Checklist (2026-12-13) |
| K4. `seat.booked` sobre un asiento propio usa el texto "Ya no tienes reservado…" (D7) | Sin texto nuevo; es la misma pérdida con el mismo enlace | Checklist (2026-12-13) |
| K6. El Playwright de SOLD_OUT usa el vuelo casi lleno del día +11, y la compra en vivo usa BOG → CTG del día +12 | Ninguna otra spec usa esos días, así que la BD compartida de e2e no afecta a las demás | Checklist (2026-12-13) |
| K7. Orden: commit → limpieza → `seat.booked` → `flight.status_changed`; `availability_changed` llega al final | Los asientos se ven ocupados antes del aviso de agotado; el cupo depende de una consulta asíncrona | Checklist (2026-12-13) |
| K8 (nueva). En la lista, el SOLD_OUT se ve como toast "Vuelo X ahora está Agotado" y no como insignia en la tarjeta | Q16 de HU2 oculta la tarjeta cuando sus últimos asientos quedan bloqueados, antes de la compra; no se cambió ese comportamiento aprobado. La insignia "Agotado" sí aparece en el mapa de asientos | Revisión humana (2026-12-13) |
| Refactor de pruebas: `lockSeats`, `cardTitle` y la compra completa pasan a `frontend/e2e/support/booking.ts`, y `booking.spec.ts` los usa | Evita duplicar el flujo de compra en dos specs | Revisión humana (2026-12-13) |

### 6.1 Aprobaciones
Checklist de S4 y K1 a K7 aprobados (2026-12-13). Revisión humana realizada (2026-12-13): K8, el refactor de los helpers de Playwright y la deuda de la sección 7 aprobados; los dos ajustes de UX (aviso de vuelo agotado en el mapa y posición del toast en la lista) pasan a S5. **S4 cerrada sin pendientes.**

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| K5. Si `releaseBookedLocks` falla, los bloqueos y los asientos BOOKED se restan dos veces del cupo publicado (con piso 0) hasta que el worker emite `seat.released` EXPIRED | Baja | — |
| El mapa de un vuelo agotado solo muestra la insignia "Agotado" (todos los asientos grises), sin un aviso como el de cancelación | Baja | S5 (pulido) |
| El toast de la lista aparece sobre la última tarjeta, a media altura en pantallas de 900 px (comportamiento de HU1) | Baja | S5 (pulido) |
| Heredadas: ventana de Q6, misma `idempotency-key` con otro body (Q2) | Baja | — |

## 8. Riesgos y siguientes pasos
- Siguiente: **S5** (pulido UX/UI, Playwright integral del spec §9 con axe a 1280 y 640 px, Docker desde cero y matriz del DoD).
