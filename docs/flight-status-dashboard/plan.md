# Plan de implementación: HU4, dashboard de estado del vuelo

> Fuente: `docs/flight-status-dashboard/spec.md` (no se modifica). Plan acordado con grilling (Q1 a Q18, aprobadas el 2026-12-13). Etapas S1 a S4. Cada checklist se aprueba antes de empezar su etapa. **S1 cerrada** (2026-12-13, ver `reports/slice-01-report.md`). **S2 cerrada** (2026-12-14, ver `reports/slice-02-report.md`). **S3 cerrada** (2026-12-14, ver `reports/slice-03-report.md`). **S4 cerrada** (2026-12-14, ver `reports/slice-04-report.md`). **HU4 cerrada** (2026-12-14): DoD del spec completo; el PR lo abre la persona responsable.

## 0. Contexto
La HU4 se construye sobre el monorepo de HU1 a HU3: NestJS + TypeORM + ioredis, React + Vite + Tailwind y `@skysworn/shared`. No hay tablas nuevas ni protocolos WebSocket nuevos. Se divide en **4 etapas verticales y lineales**, cada una demostrable de punta a punta. El método es **TDD** (rojo → verde → refactor) más **Verification-First**: ninguna etapa empieza sin su checklist aprobado ni se cierra sin evidencia.

**Documentación** (en `docs/flight-status-dashboard/`): `plan.md`, `reports/_TEMPLATE.md`, `reports/slice-0N-report.md` y `reports/evidence/sN/`.

### 0.1 Punto de partida en el repositorio
| Hallazgo | Dónde | Impacto |
|---|---|---|
| `seat.locked` real es `{ flightId, seatId, lockedBy, lockExpiresAt }`; el spec dice `lockedUntil` | `shared/src/events.ts` | Q2: se mantiene el real (desviación D-Q2) |
| El código usa `seatClass` / `SeatClass`; el spec, `cabinClass` | `shared/src/types.ts` | Q3: `seatClass` en el DTO nuevo, se conserva `byCabin` |
| `SeatLockPort.getFlightLocks` ya filtra los bloqueos vigentes, y `SeatLockUnavailableError` es un 503 | `backend/src/seats/ports/seat-lock.port.ts`, `seat-lock.errors.ts` | Base de `getFlightMetrics` y del *fail-closed* |
| `FlightsService` ya inyecta `SEAT_LOCK_PORT` | `backend/src/flights/flights.service.ts` | Sin cambios de módulo |
| El inventario de asientos por vuelo se lee hoy en `SeatsRepository.findFlightWithSeats` | `backend/src/seats/seats.repository.ts` | A1: consulta ligera nueva en `FlightsRepository` |
| El gateway ya reenvía `seat.locked`, `seat.released`, `seat.booked` y `flight.status_changed` a `flight:{id}` | `backend/src/realtime/realtime.gateway.ts` | Se reutiliza sin cambios |
| `useSeatMapSocket` cubre los 4 eventos y `onReconnect`, pero no expone el estado de la conexión | `frontend/src/hooks/useSeatMapSocket.ts` | Q13: `onConnectionChange` opcional |
| `SeatMapView` vence los bloqueos en el cliente con `serverClock` (Q10 de HU2) | `frontend/src/views/seats/SeatMapView.tsx`, `services/serverClock.ts` | Q4: el dashboard hace lo mismo |
| `SeatMapView` descarta los eventos que llegan antes del GET inicial | `SeatMapView.tsx` | Q5: el dashboard los guarda en un buffer; el hueco de HU2 queda como deuda |
| `seat-expiry.spec.ts` es intermitente (deuda media de HU3) | `docs/booking-confirmation/reports/slice-05-report.md` §7, `frontend/e2e-logs/expiry-api.log` | Q9: se corrige en S3 |
| La prueba e2e de "Redis caído" desconecta el cliente ioredis de una app propia | `backend/test/flights-redis-down.e2e-spec.ts` | Patrón del 503 de métricas |
| `shared` ya tiene un umbral de 80 %; el backend tiene `./src/flights/: 80` | `shared/vitest.config.mts`, `backend/jest-cov.config.ts` | Q18: solo falta `src/views/dashboard/**` |

**Se reutilizan:** `parseUuidV4`, `AllExceptionsFilter`, `SeatLockUnavailableError`, `SeatLockPort`, `useSeatMapSocket`, `rejoinOnConnect`, `serverClock`, `useHighlight`, `StatusBadge`, `statusLabels`, `seatStyles`/`SeatLegend` (tokens de estado), `Button`, `Skeleton`, `BrandIcon`, `format.ts` (horas), `test/fakeSocket.ts`, `backend/test/support/flights.fixtures.ts`, `frontend/e2e/support/*` (incluye `axe.ts`) y `scripts/check-hex.mjs`.

## 1. Decisiones (grilling, 2026-12-13)
| # | Decisión |
|---|---|
| Q1 | Toda la documentación va en `docs/flight-status-dashboard/` (y no en `docs/booking-confirmation/`, que es de HU3) |
| Q2 | **Desviación.** Se mantiene `seat.locked` = `{ flightId, seatId, lockedBy, lockExpiresAt }`. El dashboard nunca muestra ni guarda `lockedBy` |
| Q3 | **Desviación.** El DTO usa `seatClass: SeatClass` en lugar de `cabinClass`; `byCabin: { BUSINESS, ECONOMY }` se conserva |
| Q4 | Vencimiento local: cada asiento `LOCKED` del arreglo `seats` trae `lockExpiresAt` (aditivo, no es PII; `null` en los demás). `serverTime` calibra `serverClock`, y el `seat.released` EXPIRED que llega después es un no-op |
| Q5 | Primero la suscripción y después el GET. Los eventos que llegan con el GET en curso (carga inicial y resincronización) se guardan en orden y se aplican sobre la foto del servidor. El hueco equivalente de `SeatMapView` queda como deuda baja |
| Q6 | El feed solo agrega una entrada cuando el evento **cambia** el estado. La resincronización no crea entradas. `flight.status_changed` genera entrada con cualquier estado; el banner aparece solo con SOLD_OUT y CANCELLED |
| Q7 | Enlace "Ver ocupación" en cada `FlightCard`, en todos los estados; "Ver ocupación en vivo" en el encabezado de `SeatMapView`. "Ver mapa de asientos" del dashboard lleva a `/flights/:id/seats?passengers=1` |
| Q8 | 4 etapas lineales: S1 API → S2 dashboard estático → S3 tiempo real → S4 pulido y DoD |
| Q9 | La intermitencia de `seat-expiry.spec.ts` se investiga y corrige en S3 |
| Q10 | Rama `feat/hu4-flight-status-dashboard`. Por etapa: checklist aprobado → TDD → reporte → commit y push → tu revisión. **El PR lo abre manualmente la persona responsable** |
| Q11 | `LOCKED` = `AVAILABLE` en PostgreSQL **y** con un bloqueo vigente. Un bloqueo sobre un asiento BOOKED cuenta como BOOKED, y un bloqueo de un `seatId` ajeno al vuelo se ignora. El invariante se cumple por construcción |
| Q12 | Un 503 en la resincronización conserva los datos y muestra un aviso en línea, "No se pudo sincronizar con el servidor", con "Reintentar"; el indicador queda en "Sin sincronizar". La pantalla de error completa es solo para la carga inicial |
| Q13 | `useSeatMapSocket` gana `onConnectionChange?(connected: boolean)`, que es aditivo y no cambia nada en `SeatMapView`. Indicador: "En vivo" / "Reconectando…" |
| Q14 | Porcentajes con `Intl.NumberFormat('es-CO')`, 1 decimal fijo y espacio fino antes del signo (`66,7 %`), con `tabular-nums`. `shared` devuelve el número (`66.7`) |
| Q15 | Mismos tokens de estado que `SeatLegend`/`seatStyles`, en KPI, barras y leyenda. Orden de los segmentos: ocupados → bloqueados → disponibles. Cada barra lleva `role="img"` y un `aria-label` completo |
| Q16 | Una tarjeta KPI que cambia se resalta brevemente con `useHighlight`, respetando `prefers-reduced-motion`. El anuncio accesible lo hace el feed (`aria-live="polite"`) |
| Q17 | Segundo escenario de Playwright en dos pestañas: SOLD_OUT en vivo, con un vuelo casi lleno creado por los fixtures de e2e |
| Q18 | `src/views/dashboard/**: 80` en `frontend/vite.config.ts`. Se mantienen `shared` (80) y `./src/flights/` (80) |

### 1.1 Supuestos (se confirman con el checklist de cada etapa)
| # | Supuesto | Etapa |
|---|---|---|
| A1 | `FlightsRepository.findFlightSeatInventory(flightId)` selecciona solo el vuelo + `id, seat_number, seat_class, status` de sus asientos, ordenados por fila y columna. Así `flights` no depende de `SeatsRepository` | S1 |
| A2 | `computeOccupancyMetrics(seats: readonly { seatClass, status }[])` → `{ summary, byCabin }`. Redondea con `Math.round(x * 10) / 10` y devuelve `0` si `total === 0`. Siempre trae las dos cabinas, aunque sea con ceros | S1 |
| A3 | `flight` del DTO = `{ id, flightNumber, origin, destination, departureTime, arrivalTime, status }` en ISO 8601. `serverTime` = `new Date().toISOString()` al responder | S1 |
| A4 | `GET /metrics` usa el throttle global, sin `@RouteThrottle` propio. Mensajes: 404 "Vuelo no encontrado" y el 503 uniforme existente | S1 |
| A5 | El orden del 404 sigue al de `getSeatMap`: primero PostgreSQL (404 sin tocar Redis) y después Redis (503) | S1 |
| A6 | El estado del cliente es `Map<seatId, { id, seatNumber, seatClass, state, lockExpiresAt }>`, y los KPI se derivan con `computeOccupancyMetrics`, la misma función que usa el backend | S3 |
| A7 | Textos del feed: "Asiento 3A bloqueado", "Asiento 3A liberado manualmente", "Asiento 3A liberado por tiempo expirado", "Asientos 1A, 1B confirmados" (ordenados por número), "Vuelo marcado como <etiqueta de `statusLabels`>". Hora local de Colombia `HH:mm:ss`. Cada entrada usa un id incremental como key | S3 |
| A8 | Un vencimiento local (Q4) crea la entrada "liberado por tiempo expirado"; el evento EXPIRED que llega después no crea otra (Q6) | S3 |
| A9 | Los eventos con un `flightId` distinto, o de un `seatId` desconocido, se ignoran sin entrada en el feed | S3 |
| A10 | `document.title` = "SkySworn — Ocupación". Encabezado: número, `BOG → MDE`, día y horario de salida–llegada (hora Colombia), `StatusBadge`, indicador y enlaces | S2 |
| A11 | Banner SOLD_OUT: "Este vuelo está agotado". Banner CANCELLED: "Este vuelo fue cancelado". Ambos con el enlace "Volver a la búsqueda"; S2 lo muestra según el estado inicial y S3, en vivo | S2/S3 |
| A12 | El grid de KPI tiene 4 columnas a 1280 px y 1 columna a 640 px (2 en el punto intermedio). El desglose por cabina pone Business y Economy lado a lado en ≥ `sm` y apilados por debajo | S2 |

## 2. Mapa de dependencias
```mermaid
graph LR
  HU3[HU3 cerrada: suite en verde] --> S1[S1 API de métricas]
  S1 --> S2[S2 Dashboard estático]
  S2 --> S3[S3 Tiempo real]
  S3 --> S4[S4 Pulido, axe y DoD]
```
| Etapa | Depende de | Qué consume |
|---|---|---|
| S1 | HU3 cerrada | `SeatLockPort`, el filtro de errores, los fixtures de e2e y la suite completa como red de seguridad |
| S2 | S1 | `FlightOccupancyMetricsDTO`, `computeOccupancyMetrics` y el endpoint |
| S3 | S2 | Los componentes que muestran el estado y los estados de carga y error |
| S4 | S3 | La vista completa en vivo |

No hay paralelismo posible: cada etapa renderiza o prueba lo que produce la anterior.

## 3. Flujo de trabajo por etapa
1. Aprobar el checklist.
2. Escribir las pruebas de "Pruebas primero" y verlas **fallar**. La salida se guarda en `reports/evidence/sN/`.
3. Implementar hasta el verde.
4. Refactorizar con las pruebas en verde.
5. Ejecutar la verificación objetiva, con capturas reales en Chrome cuando hay UI.
6. Escribir `reports/slice-0N-report.md` y actualizar `docs/architecture.md` y `docs/ia.md`.
7. Commit y push. Revisión contigo antes de la siguiente etapa.

**Gate común:**
- `npm run typecheck`, `lint`, `format:check` y `build` con 0 errores.
- `npm test`, `npm run test:e2e` y `npm run test:e2e:web -- --workers=1` en verde.
- `npm run test:cov` con ≥ 80 % en `shared`, `backend/src/flights`, `backend/src/seats`, `backend/src/realtime` y `frontend/src/views/dashboard` (desde S2).
- `npm run check:hex` = 0.
- `git diff --stat docs/flight-status-dashboard/spec.md` vacío.

---

## S1: API de métricas de punta a punta
**Objetivo:** `GET /api/flights/:flightId/metrics` correcto, *fail-closed* y sin PII.
**Demostrable:** `curl` contra Docker devuelve 200 con el invariante, y 400, 404 y 503.

### Tareas
1. `shared/src/types.ts`: `CabinMetricsDTO`, `OccupancySummaryDTO`, `DashboardSeatStateDTO` (`{ id, seatNumber, seatClass, status, lockExpiresAt }`) y `FlightOccupancyMetricsDTO`.
2. `shared/src/occupancy.ts`: la función pura `computeOccupancyMetrics` (A2), exportada desde `index.ts`.
3. `FlightsRepository.findFlightSeatInventory` (A1).
4. `FlightsService.getFlightMetrics`: inventario → 404 → `getFlightLocks` → clasificación de Q11 → `computeOccupancyMetrics`.
5. `FlightsController`: `@Get(':flightId/metrics')` con `parseUuidV4('flightId')`.

### Pruebas primero (rojo)
- `shared/test/occupancy.test.ts`:
  - cuenta global y por cabina;
  - redondeo (1/3 → 33.3 y 2/3 → 66.7);
  - vuelo vacío → tasas en 0 y las dos cabinas en ceros;
  - el invariante sobre asientos aleatorios (generador determinista).
- `flights.service.spec.ts`:
  - 404 sin consultar Redis;
  - un bloqueo sobre un asiento BOOKED → BOOKED;
  - un bloqueo de un asiento ajeno al vuelo → se ignora;
  - `lockExpiresAt` solo en los asientos LOCKED;
  - el 503 se propaga.
- `backend/test/flights-metrics.e2e-spec.ts` (PostgreSQL y Redis reales):
  - 200 con AVAILABLE, LOCKED y BOOKED en las dos cabinas;
  - un bloqueo huérfano sobre un asiento BOOKED;
  - 400 con un UUID inválido y con un UUID v1;
  - 404;
  - ausencia de PII: el cuerpo no contiene `sessionId`, `lockedBy`, `session`, `hash`, `email`, `document` ni `passenger`.
- `backend/test/flights-metrics-redis-down.e2e-spec.ts`: 503 con el cuerpo uniforme y sin *stack trace*.

### Verificación objetiva
- Contra Docker: `curl` en los 4 códigos. Bloquear 2 asientos con `curl POST …/lock` y comprobar que `locked` sube en 2 y que `available + locked + booked === total` (`jq`).
- Detener Redis (`docker compose stop redis`) → 503. Reiniciarlo → 200.
- Contrastar con `psql` (`count(*) group by seat_class, status`) y `redis-cli` (las llaves `lock:flight:{id}:seat:*`).

### Checklist de completitud S1 — aprobado (2026-12-13, con las resoluciones 1 a 10), ✅ ejecutado y cerrado (2026-12-13, ver `reports/slice-01-report.md`; D-S1-1 a D-S1-3 y la deuda baja de las dos lecturas aprobadas)
- [x] Contratos en `shared`, con `seatClass` (Q3) y `lockExpiresAt` (Q4).
- [x] `computeOccupancyMetrics` con redondeo, vuelo vacío e invariante probados.
- [x] Clasificación de Q11 probada en unit y en e2e (bloqueo huérfano).
- [x] 200, 400, 404 y 503 verificados en e2e y con `curl` contra Docker.
- [x] Sin PII en la respuesta (aserción e2e).
- [x] Gate común en verde, con evidencia del rojo en `evidence/s1/`.
- [x] Reporte `slice-01-report.md`, commit y push.

---

## S2: Dashboard estático
**Objetivo:** la vista renderiza la foto del servidor con la identidad de SkySworn, y se puede navegar hasta ella.
**Demostrable:** en Chrome, los números coinciden con `curl`. Al hacer F5 se recalcula, y los estados 404 y 503 funcionan.

### Tareas
1. `services/flights.service.ts`: `getFlightMetrics(flightId, signal)`.
2. `routes.ts`: `dashboardPath(flightId)`. `App.tsx`: la ruta `/flights/:flightId/dashboard`.
3. `views/dashboard/FlightDashboardView.tsx` con los estados `loading` (skeleton), `success`, 404 ("Vuelo no encontrado" + enlace a la búsqueda) y 503 ("Reintentar").
4. Componentes: `OccupancyKpiGrid`, `OccupancyBar` (`role="img"`, Q15), `CabinBreakdownCard` y la leyenda, con los tokens de `seatStyles` y el formato de Q14 (`formatPercent` en `views/dashboard/format.ts`).
5. Encabezado (A10) y banner de SOLD_OUT/CANCELLED según el estado inicial (A11).
6. Enlaces: "Ver ocupación" en `FlightCard` y "Ver ocupación en vivo" en `SeatMapView` (Q7).
7. `vite.config.ts`: el umbral `src/views/dashboard/**: 80`.

### Pruebas primero (rojo)
- RTL de `FlightDashboardView`:
  - KPI, barra con su `aria-label`, desglose por cabina y porcentajes `es-CO`;
  - 404, 503 → "Reintentar" → éxito;
  - banner con SOLD_OUT y con CANCELLED.
- RTL de `FlightCard` y `SeatMapView`: el enlace y su destino.
- `flights.service.test.ts`: la URL y el `signal`.

### Verificación objetiva
- Docker. En Chrome, abrir el dashboard de un vuelo del seed y comparar cada KPI con `curl …/metrics | jq`. Capturas a 1280 y 640 px.
- Llegar al dashboard desde la búsqueda y desde el mapa de asientos.
- Probar una URL con UUID inexistente (404) y Redis detenido (503 → reiniciar → "Reintentar").
- Consola limpia y `check:hex` = 0.

### Checklist de completitud S2 — aprobado (2026-12-13, con A6, A10–A12 y las resoluciones R1 a R13), ✅ ejecutado y cerrado (2026-12-14, ver `reports/slice-02-report.md`; D-S2-1 a D-S2-6 y las dos deudas bajas para S4 aprobadas)
- [x] Ruta, servicio y enlaces de navegación, con pruebas.
- [x] KPI, barra accesible, desglose por cabina y leyenda con los tokens de `SeatLegend`.
- [x] Porcentajes con el formato de Q14.
- [x] Estados de carga, 404 y 503 con "Reintentar"; banner con el estado inicial.
- [x] Números en Chrome = `curl` (captura y salida en `evidence/s2/`).
- [x] Umbral de `views/dashboard` activo y gate común en verde.
- [x] Reporte `slice-02-report.md`, commit y push.

---

## S3: Tiempo real
**Objetivo:** el dashboard reacciona al instante y de forma idempotente a los 4 eventos, se resincroniza al reconectar y muestra el feed.
**Demostrable:** dos pestañas reales: bloquear, liberar, dejar vencer, comprar y agotar, todo sin recargar.

### Tareas
1. `views/dashboard/dashboardEvents.ts`, con funciones puras:
   - `applyLocked`, `applyReleased`, `applyBooked`, `applyStatusChanged` y `expireLocks(now)`;
   - cada una devuelve el mismo objeto si nada cambia (Q6) y nunca revierte un BOOKED;
   - `feedEntryFor(event)` sin PII (A7) y `pushFeed`, con un máximo de 20 entradas.
2. `useSeatMapSocket`: `onConnectionChange` opcional (Q13), con prueba.
3. `FlightDashboardView`:
   - suscripción → buffer → GET → aplicar el buffer (Q5);
   - `serverClock` calibrado con `serverTime` y temporizador de vencimiento local (Q4, A8);
   - indicador "En vivo" / "Reconectando…" / "Sin sincronizar";
   - resincronización en `onReconnect` con buffer y el aviso de Q12;
   - resaltado de KPI con `useHighlight` (Q16).
4. `LiveActivityFeed` con `aria-live="polite"`.
5. Banner y badge en vivo con `flight.status_changed` (A11).
6. **Deuda heredada (Q9):** reproducir la intermitencia de `seat-expiry.spec.ts` (corridas repetidas con `--repeat-each`), revisar `e2e-logs/expiry-api.log`, formular hipótesis sobre el barrido del worker y corregir la causa raíz con una prueba que la cubra.

### Pruebas primero (rojo)
- `dashboardEvents.test.ts`:
  - idempotencia (doble `seat.locked`, doble `seat.booked`);
  - EXPIRED después de BOOKED;
  - `seat.booked` desde AVAILABLE y desde LOCKED;
  - seat o flight desconocido;
  - invariante después de cada evento;
  - el feed recortado a 20 en orden inverso;
  - sin `lockedBy` en las entradas;
  - el vencimiento local y su no-op posterior.
- `useSeatMapSocket.test.ts`: `onConnectionChange` en connect y disconnect.
- RTL con `fakeSocket`:
  - reacción a cada evento (MANUAL y EXPIRED por separado);
  - status_changed → badge y banner;
  - un evento durante el GET inicial se aplica (Q5);
  - `onReconnect` vuelve a consultar y no crea entradas;
  - 503 en la resincronización conserva los datos y muestra el aviso (Q12);
  - indicador de conexión.
- Playwright `dashboard-realtime.spec.ts`:
  - escenario del spec: +2/−2 bloqueados/disponibles, liberar −1/+1, comprar → ocupados +1, % y feed;
  - SOLD_OUT en vivo (Q17).
- `seat-expiry.spec.ts`: la prueba que reproduzca la causa raíz encontrada.

### Verificación objetiva
- Chrome con dos pestañas sobre Docker: bloquear, liberar, dejar vencer (con un API de TTL corto, como `start-expiry-api.ts`), comprar y agotar. GIF o capturas en `evidence/s3/`.
- `docker compose restart backend` → "Reconectando…" → "En vivo", con números iguales a `curl`.
- `seat-expiry.spec.ts` en verde en N corridas repetidas, con la salida guardada.

### Checklist de completitud S3 — aprobado (2026-12-14, con A6–A9 y las decisiones D1 a D8), ✅ ejecutado y cerrado (2026-12-14, ver `reports/slice-03-report.md`; D-S3-1 a D-S3-4 y el cierre de la investigación de `seat-expiry` aprobados)
- [x] Reducers puros, idempotentes y con el invariante, probados.
- [x] Buffer inicial y de resincronización (Q5), vencimiento local (Q4) y feed de 20 sin ruido (Q6).
- [x] Indicador de conexión con `onConnectionChange` (Q13) y aviso de 503 en la resincronización (Q12).
- [x] Badge y banner en vivo con SOLD_OUT y CANCELLED.
- [x] Los 2 escenarios de Playwright en dos pestañas, en verde.
- [x] Causa raíz de `seat-expiry` documentada y corregida, con N corridas en verde.
- [x] Gate común en verde y reporte `slice-03-report.md`, commit y push.

---

## S4: Pulido UX/UI, accesibilidad y DoD
**Objetivo:** pixel perfection, 0 violaciones de `axe` y el DoD completo del spec.
**Demostrable:** Docker desde cero, y toda la suite, la cobertura y la evidencia en Chrome en verde.

### Tareas
1. Revisión visual a 1280, 1024, 768 y 640 px: alineaciones, `tabular-nums`, saltos de layout cuando cambian los números, foco visible y contraste. Se corrige todo lo que se vea mal, también si está fuera del dashboard.
2. `axe` WCAG 2 A/AA en `FlightDashboardView` a 1280 y 640 px (estado normal, SOLD_OUT y error).
3. Docs: `docs/architecture.md` (endpoint, flujo del buffer, diagrama), `README.md` (demo de dos pestañas) y `docs/ia.md`.
4. Matriz DoD del spec con la evidencia de cada ítem.

### Pruebas primero (rojo)
- Las aserciones de `axe` en Playwright, antes de los ajustes.
- Las pruebas de regresión de cualquier defecto visual que se encuentre.

### Verificación objetiva
- `docker compose down -v && docker compose up --build -d --wait`, luego la consola limpia en `http://localhost:5173`.
- La suite completa del gate, más `npm run test:e2e:web -- --workers=1` con `axe`.
- Cobertura por carpeta.

### Checklist de completitud S4 = DoD del spec — aprobado (2026-12-14, con X1 a X12, `useServiceHealth` para el pie y la barra global en su propia fila), ✅ ejecutado y cerrado (2026-12-14, ver `reports/slice-04-report.md`; D-S4-1 a D-S4-5 y la prueba de `health.service` aprobadas)
- [x] `/metrics` con 200, 400, 404 y 503, y el invariante siempre.
- [x] Sincronización en vivo de los 4 eventos (manual y expirado) en dos pestañas reales.
- [x] Docker desde cero, consola limpia y `check:hex` = 0.
- [x] Cobertura ≥ 80 % en `shared`, `backend/src/flights`, `backend/src/seats`, `backend/src/realtime` y `frontend/src/views/dashboard` (X1).
- [x] `typecheck`, `lint`, `format:check`, `build`, `test:cov`, `test:e2e`, `test:e2e:web -- --workers=1` y `axe` (0 violaciones a 1280 y 640) en verde.
- [x] Commits y comentarios en inglés; docs actualizados.
- [x] Reporte `slice-04-report.md` con la matriz DoD, commit y push. El PR lo abre la persona responsable.

## 4. Deuda técnica conocida desde el plan
| Deuda | Severidad | Destino |
|---|---|---|
| `SeatMapView` descarta los eventos que llegan antes de su GET inicial (Q5) | Baja | Siguiente HU |
| `useSeatMapSocket` lo usa también el dashboard; el nombre ya no describe todo su uso | Baja | Renombrar a `useFlightRoomSocket` si aparece un tercer consumidor |
| El feed es solo en memoria; se pierde con F5 (alcance del spec) | Aceptada | — |
| `seat-expiry.spec.ts` intermitente (heredada de HU3) | Media | S3: el helper que solo leía WebSocket (H6) está corregido y cubierto; H1 queda registrada como hipótesis residual por si la falla reaparece (ver `slice-03-report.md` §7). Cerrada en S3 |
| `findFlightSeatInventory` lee el vuelo y los asientos en 2 lecturas sin transacción; un cambio de estado entre ambas solo desfasa el `status` de esa foto | Baja (aprobada en S1) | Aceptada: el dashboard lo corrige con `flight.status_changed` |
| El indicador global del pie (`App.tsx`) consulta `/health` solo al montar la app y sigue en "Servicio no disponible" cuando Redis ya volvió (visto en S2; existía antes) | Baja (aprobada en S2) | S4: cerrada con `useServiceHealth` (sondeo de 15 s con la pestaña visible, y al volver a ella o con `online`) |
| Espacio vacío bajo el número de las tarjetas KPI de conteo a 1280 px, cuando la tarjeta de ocupación con su barra es más alta | Baja (aprobada en S2) | S4: cerrada; la barra global y la demanda activa van en su propia fila y las 4 tarjetas tienen el mismo alto |
