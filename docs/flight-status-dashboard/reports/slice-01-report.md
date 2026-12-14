# Reporte técnico — S1 API de métricas de ocupación

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu4-flight-status-dashboard` / `f3fbdb9` (código y pruebas), `ffac5a0` (reporte y evidencia) y commit de cierre de la revisión |
| Autoría | AngelicaAgudelo + IA (ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 |

## 1. Resumen
`GET /api/flights/:flightId/metrics` responde la foto de ocupación de un vuelo: datos del vuelo, conteos y tasas globales, desglose por cabina, los asientos con su estado efectivo y `serverTime`. Los conteos salen de `computeOccupancyMetrics`, la función pura de `shared` que también usará el dashboard. El endpoint es *fail-closed* (503 si Redis cae), devuelve 404 sin tocar Redis y no expone PII. Se demostró de punta a punta con `curl` contra Docker: 200, 400, 404 y 503, `locked` subiendo en 2 al bloquear 2 asientos y un bloqueo huérfano sembrado a mano sobre un asiento BOOKED que no cambia los conteos (Q11).

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| shared | `shared/src/types.ts` | `CabinMetricsDTO`, `OccupancySummaryDTO`, `OccupancyFlightDTO`, `DashboardSeatStateDTO` (`seatClass`, Q3; `lockExpiresAt: string \| null`, Q4) y `FlightOccupancyMetricsDTO` |
| shared | `shared/src/occupancy.ts` | `computeOccupancyMetrics(seats)` (A2): cada asiento cae en exactamente un conteo, así que el invariante se cumple por construcción; tasas con `Math.round(x * 10) / 10` y `0` si `total === 0`; siempre trae las dos cabinas |
| backend | `backend/src/flights/flights.repository.ts` | `findFlightSeatInventory` (A1): el vuelo con 7 columnas y los asientos con `id, seat_number, seat_class, status`, ordenados por fila y columna; `null` si el vuelo no existe |
| backend | `backend/src/flights/flights.service.ts` | `getFlightMetrics`: inventario → 404 → `getFlightLocks` → clasificación Q11 (`toDashboardSeat`) → `computeOccupancyMetrics` |
| backend | `backend/src/flights/flights.controller.ts` | `@Get(':flightId/metrics')` con `parseUuidV4('flightId')` y el throttle global (A4) |
| backend (pruebas) | `backend/test/support/flights.fixtures.ts` | `insertFlight` acepta `businessRows`; `putSeatLock` recibe `{ ttlMs, seatId, sessionId }` (resolución 4). Se adaptaron las 2 llamadas que pasaban `ttlMs` |
| docs | `docs/architecture.md`, `docs/ia.md` | Endpoint y regla Q11; bitácora |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `shared/test/occupancy.test.ts` (8 casos + 3 de tipos): conteo global y por cabina, 1/3 → 33.3 y 2/3 → 66.7, mitades exactas, 100 %, vuelo vacío, una cabina vacía, invariante sobre 200 vuelos aleatorios con semilla fija, entrada congelada | unit | `evidence/s1/01-red-shared-occupancy.txt` (`computeOccupancyMetrics is not a function`) | ✔ |
| `flights.service.spec.ts` › `getFlightMetrics` (7 casos): 404 sin Redis, DTO completo, bloqueo sobre BOOKED → BOOKED, bloqueo ajeno ignorado, `lockExpiresAt` solo en LOCKED, sin sesión en la salida, 503 propagado | unit | `evidence/s1/02-red-backend-flights-service.txt` (`getFlightMetrics` no existe) | ✔ |
| `backend/test/flights-metrics.e2e-spec.ts` (8 casos, Postgres y Redis reales): 200 por cabina con tasas y `serverTime`, orden y forma de los asientos, bloqueo huérfano sobre BOOKED y llave de asiento desconocido, bloqueo por el endpoint real reflejado al instante, sin PII (incluye el valor exacto de las 3 sesiones sembradas), 400 (no UUID y UUID v1), 404 | e2e | `03-red-…` (contrato ausente) y `04-red-backend-e2e-runtime.txt` (8/8: 404 de ruta inexistente) | ✔ |
| `backend/test/flights-metrics-redis-down.e2e-spec.ts`: 503 uniforme, sin *stack trace* ni detalles de Redis | e2e | `03-red-…` (404 en lugar de 503) | ✔ |

**Cobertura** (`npm run test:cov`, `evidence/s1/10-gate-test-cov.txt`):
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` | 100 % (`adapters`: 98,11 %) | ≥ 80 % |
| `backend/src/flights` | 100 % | ≥ 80 % |
| `backend/src/realtime` | 100 % | ≥ 80 % |
| `shared` | 100 % | ≥ 80 % |
| `frontend/src/views/dashboard` | n/a (desde S2) | ≥ 80 % |

## 4. Evidencias
Todo en `docs/flight-status-dashboard/reports/evidence/s1/`:
- `01`–`04`: el rojo, antes de implementar.
- Totales del gate: `shared` 241, backend unit 302, frontend 367, backend e2e 279 (29 suites), Playwright 37 con `--workers=1`; `check:hex` = 0 y `spec.md` sin cambios.
- `10-gate-*.txt` y `10-gate-summary.txt`: `typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov`, `test:e2e`, `check:hex` y `spec.md` sin cambios. `11-gate-e2e-web.txt`: `test:e2e:web -- --workers=1`.
- `20-live-curl-matrix.txt`: contra el backend de Docker reconstruido con este commit (contenedor creado a las 04:27 UTC). 200 antes (94/0/26 de 120), 400 con `abc` y con un UUID v1, 404 con un UUID inexistente, 2 bloqueos con `POST …/lock` → 92/2/26, invariante `true` global y por cabina, y 0 coincidencias de la sesión o de nombres de PII en el cuerpo.
- `21-live-psql-redis-503.txt`: `psql` (BUSINESS 13 AVAILABLE + 5 BOOKED, ECONOMY 81 + 21 = los conteos de la API), `redis-cli` (las 2 llaves `lock:flight:{id}:seat:*` con su TTL, iguales a los asientos bloqueados) y `docker compose stop redis` → 503 con el cuerpo uniforme.
- `22-live-redis-back-orphan-and-logs.txt`: Redis de vuelta → 200. Un bloqueo huérfano escrito a mano con `redis-cli SET` sobre el asiento 1A (BOOKED) deja 1A en BOOKED y los conteos sin cambios (Q11). `docker compose logs backend` no contiene ninguna de las 2 sesiones usadas en vivo (resolución 10).

## 5. Checklist de completitud
- [x] Contratos en `shared`, con `seatClass` (Q3) y `lockExpiresAt` (Q4). → `shared/src/types.ts`, pruebas de tipos en `occupancy.test.ts`.
- [x] `computeOccupancyMetrics` con redondeo, vuelo vacío e invariante probados. → `occupancy.test.ts`.
- [x] Clasificación de Q11 probada en unit y en e2e (bloqueo huérfano). → `flights.service.spec.ts`, `flights-metrics.e2e-spec.ts`, `22-live-…`.
- [x] 200, 400, 404 y 503 verificados en e2e y con `curl` contra Docker. → e2e y `20-`/`21-live-…`.
- [x] Sin PII en la respuesta (aserción e2e). → incluye el valor exacto de las sesiones sembradas; logs sin sesiones en vivo.
- [x] Gate común en verde, con evidencia del rojo en `evidence/s1/`.
- [x] Reporte `slice-01-report.md`, commit y push.

## 6. Desviaciones respecto al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| D-Q3: `seats[].seatClass` en lugar de `cabinClass` | Es el nombre que ya usan `SeatDTO`, la entidad y el enum `SeatClass`; `byCabin` se conserva | Plan Q3 (2026-12-13) |
| Q4: `seats[].lockExpiresAt: string \| null` (aditivo) | El dashboard vence los bloqueos en el cliente como `SeatMapView`; `null` y no opcional, igual que `SeatDTO` | Plan Q4 + resolución 1 (2026-12-13) |
| `OccupancySummaryDTO` como tipo nombrado | El spec describe `summary` en línea; el plan (S1, tarea 1) ya lo nombraba | Plan S1 tarea 1 |
| D-S1-1 (nueva). `OccupancyFlightDTO` como tipo nombrado para `flight` | El plan no lo nombraba; así el frontend lo reutiliza en S2 sin redeclararlo | Revisión humana (2026-12-13) |
| D-S1-2 (nueva). `putSeatLock(redis, flightId, { ttlMs, seatId, sessionId })` con objeto de opciones | Agrega `seatId` y `sessionId` opcionales (resolución 4) sin parámetros posicionales opcionales; se adaptaron las 2 llamadas que pasaban `ttlMs` | Revisión humana (2026-12-13) |
| D-S1-3 (nueva). El primer rojo de la e2e se volvió a generar | El primer intento incluía un error del propio helper de supertest (`async` resolvía la petición antes de `.expect`); se corrigió el helper antes de guardar la evidencia `03` y `04` | Revisión humana (2026-12-13) |

### 6.1 Aprobaciones
- 2026-12-13: checklist de S1, A1–A5 y resoluciones 1 a 10 aprobados antes de empezar.
- 2026-12-13: revisión humana realizada. D-S1-1 a D-S1-3 y la deuda baja de las dos lecturas (sección 7) aprobadas. **S1 cerrada sin pendientes.**

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| `findFlightSeatInventory` hace 2 lecturas (vuelo y asientos) sin transacción; un cambio de estado del vuelo entre ambas solo afecta el `status` de esa foto, y el dashboard lo corrige con `flight.status_changed` | Baja (aprobada) | Aceptada |

## 8. Riesgos y siguientes pasos
- S2 consume `FlightOccupancyMetricsDTO` y `computeOccupancyMetrics` tal cual; el umbral `src/views/dashboard/**: 80` entra en S2 (Q18).
- Con Redis caído, el log del servidor registra el *stack trace* del 503 (comportamiento existente de `AllExceptionsFilter`, sin sesión); la respuesta HTTP no lo incluye.
