# Reporte técnico — S1 Búsqueda solo ida (`ONE_WAY`) de punta a punta

| Campo | Valor |
|---|---|
| Fecha | 2026-12-12 |
| Rama / commit | `feat/hu1-flight-search-realtime` / `1564288` |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-12 (orden de ejecución de la etapa 1) |

## 1. Resumen
Búsqueda de vuelos solo ida funcionando de punta a punta: migraciones `flights`/`seats` con restricciones en la BD, seed idempotente con fechas relativas (588 vuelos, 70 560 asientos), `SeatLockPort` + `RedisSeatLockAdapter` de solo lectura, `GET /api/flights` con validación estricta por campo, rate limit de 60 req/min y `availableSeats = total − BOOKED − bloqueos vigentes en Redis`, y la UI de búsqueda con validación inline y tarjetas de resultados.

**Demostrable:** `npm run migration:run -w backend && npm run seed -w backend && npm run dev` → en http://localhost:5173 elegir BOG → MDE y una fecha de mañana en adelante → tarjetas ordenadas por hora, con hora local, duración, número de vuelo, cupos y precio en COP.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| backend | `src/database/migrations/1797033600000-CreateFlights.ts`, `…01-CreateSeats.ts`, `migrations/index.ts` | Tablas, enums, checks (IATA `^[A-Z]{3}$`, `origin <> destination`, `arrival > departure`, `base_price > 0`), único `flight_number`, índice `(origin, destination, departure_time)`, FK con `ON DELETE CASCADE`, único `(flight_id, seat_number)` (T1.1, T1.2) |
| backend | `src/flights/flight.entity.ts`, `src/seats/seat.entity.ts`, `src/database/entities.ts` | Entidades TypeORM; `@VersionColumn` en `seats.version`; `numeric` → `number` (T1.3) |
| backend | `src/database/seed/seed.ts`, `run-seed.ts` | Seed idempotente hoy+1…hoy+14 UTC, 12 rutas, 3–4 horarios (incluye 23:30Z), 120 asientos por vuelo, filas 1–3 BUSINESS (T1.4) |
| backend | `src/seats/ports/seat-lock.port.ts`, `adapters/redis-seat-lock.adapter.ts`, `seat-lock.keys.ts`, `seats.module.ts` | Puerto + adaptador (SCAN por vuelo en pipeline, deduplicación) y contrato de llaves `seat-lock:{flightId}:{seatId}` (T1.5) |
| backend | `src/common/validation/calendar-date.ts`, `validators.ts` | Fechas UTC estrictas y decoradores reutilizables (también para S2) |
| backend | `src/flights/dto/search-flights-query.dto.ts` | `tripType` enum; IATA con trim + mayúsculas + regex; fecha real ≥ hoy UTC; `origin ≠ destination`; `returnDate` prohibido en ONE_WAY (T1.6) |
| backend | `src/flights/flights.repository.ts`, `flights.mapper.ts`, `flights.service.ts`, `flights.controller.ts`, `flights.module.ts`, `app.module.ts` | Consulta única parametrizada con conteos; `toFlightDTO` con 9 campos; servicio; `GET /api/flights` con `@Throttle` 60/min (T1.7–T1.9) |
| backend | `src/common/database/typeorm.options.ts`, `src/database/data-source.ts`, `package.json` | Migraciones/entidades como listas explícitas; scripts `seed`, `seed:prod`, `migration:run:prod` |
| backend | `jest-cov.config.ts`, `test/global-setup.ts`, `test/support/flights.fixtures.ts` | Umbral 80 % en `src/flights` y `src/seats`; BD de pruebas recreada con las migraciones reales en cada ejecución; fixtures |
| frontend | `src/services/flights.service.ts` | `searchFlights(query, signal)` (T1.10) |
| frontend | `src/views/flights/components/SearchBar.tsx`, `searchForm.ts`, `src/utils/dates.ts` | Selects `IATA — Ciudad`, fecha con `min` = hoy UTC, validación inline, botón deshabilitado si falta algo u origen = destino (T1.11) |
| frontend | `src/views/flights/components/FlightCard.tsx`, `format.ts` | Hora de Colombia (con `+1`), duración, número de vuelo, cupos, precio COP, "Seleccionar" (T1.12) |
| frontend | `src/views/flights/FlightsView.tsx`, `src/App.tsx` | Estados idle/cargando/error/resultados/vacío; cancela búsquedas anteriores (T1.13) |
| frontend | `src/components/ui/Button.tsx`, `Input.tsx`, `Select.tsx`, `FieldShell.tsx`, `fieldStyles.ts` | Componentes atómicos con tokens de marca y error inline accesible (T1.14) |
| docs | `docs/architecture.md`, `docs/ia.md`, `README.md`, `plan.md` | Módulos, diagrama ER, flujo de búsqueda, contrato Redis, arranque con migraciones/seed |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `isCalendarDate`, `todayUtc`, `addDaysUtc`, `utcDayRange` | unit (Jest) | `evidence/s1/01-backend-unit-red.txt` | `01b-backend-unit-green.txt` |
| `SearchFlightsQueryDto`: 20 casos 400 por campo, normalización, mensajes sin eco del valor | unit | `01-…-red.txt` | `01b-…-green.txt` |
| `toFlightDTO` (9 campos, ISO, nunca negativo) y `FlightsService.search` (una llamada a `countActiveLocks`, sin Redis si no hay vuelos) | unit | `01-…-red.txt` | `01b-…-green.txt` |
| Contrato de llaves (`seatLockKey`, patrón, rechazo de ids no UUID) | unit | `01-…-red.txt` | `01b-…-green.txt` |
| 17 casos 400 del plan (incluye `<script>`, `' OR 1=1--`, `' bog '` = `BOG`, fechas inválidas/pasadas, `returnDate` en ONE_WAY, `foo=1`) + parámetro repetido; nunca 500 ni fuga de SQL | e2e | `02-backend-e2e-red.txt` | `02b-backend-e2e-green.txt` |
| Rango UTC (00:00Z incluido, 23:30Z incluido, 00:30Z del día siguiente y 23:59Z del anterior excluidos), orden ascendente, 120 − 3 BOOKED − 2 locks = 115, lock de otro vuelo, lock vencido, 9 campos, `inbound = []`, normalización, ruta vacía | e2e | `02-…-red.txt` | `02b-…-green.txt` |
| Petición 61 → 429 + `Retry-After` | e2e | `02-…-red.txt` | `02b-…-green.txt` |
| `RedisSeatLockAdapter`: 250 llaves (varias páginas de SCAN), varios vuelos, llave de otro formato, TTL vencido, ids repetidos, lista vacía sin consultar Redis | integración | `02-…-red.txt` | `02b-…-green.txt` |
| Seed ×2 = mismos conteos; 120 asientos AVAILABLE y 18 BUSINESS por vuelo; plan: 12 rutas, 14 días, 3–4 horarios con tarifas distintas, 23:30Z | integración | `02-…-red.txt` | `02b-…-green.txt` |
| Migraciones: índice compuesto, checks (ruta, IATA, precio), únicos y cascada | integración | `02-…-red.txt` ("relation flights does not exist") | `02b-…-green.txt` |
| `searchFlights` arma el query string; SearchBar (opciones, `min` UTC, botón deshabilitado, error inline origen = destino y fecha pasada, envío, carga); FlightCard (campos, `+1`, selección); FlightsView (orden, encabezado, vacío, carga, error con detalle); formatos; ui | RTL / unit (Vitest) | `03-frontend-red.txt` | `03b-frontend-green.txt` |

**Totales:** backend 77 unitarias + 52 e2e/integración (antes 26 + 9) · frontend 49 (antes 11) · shared 20.

**Cobertura (`npm run test:cov`, unit + e2e, `evidence/s1/10-test-cov.txt`):**
| Módulo | % líneas | Meta |
|---|---|---|
| `shared` | 100 % | ≥ 80 % |
| `backend/src/flights` (incl. `dto`) | 98,03 % | ≥ 80 % |
| `backend/src/seats` (incl. `adapters`, `ports`) | 100 % | ≥ 80 % |
| backend total | 99,3 % | ≥ 80 % |
| `frontend/src` | 98,97 % (`views/flights` 100 %) | ≥ 80 % |

Sin cubrir: el `to` del transformer `numeric` (`flight.entity.ts:15`, solo se usa al escribir con el repositorio) y ramas defensivas del adaptador ante un error de pipeline de Redis.

## 4. Evidencias
Todas en `docs/flight_search_and_status/reports/evidence/s1/` (rutas locales reemplazadas por `<repo>`).

| Comando | Resultado | Archivo |
|---|---|---|
| `npm run migration:run -w backend && npm run seed -w backend` (×2) | 2 migraciones aplicadas; 1.ª ejecución +588 vuelos / +70 560 asientos, 2.ª +0 / +0; 168 vuelos a las 23:30Z; días 2026-12-13…2026-12-26 | `04-migrate-seed-x2.txt` |
| `EXPLAIN (ANALYZE)` de la consulta de búsqueda | `Bitmap Index Scan on ix_flights_route_departure`; asientos por `uq_seats_flight_seat_number`; 0,5 ms | `05-explain.txt` |
| `curl …tripType=ONE_WAY&origin=BOG&destination=MDE&departureDate=<hoy+1>` | 200, 4 vuelos ordenados (10:15Z…23:30Z), `inbound: []`, `X-RateLimit-Limit: 60` | `06-curl.txt` |
| `curl …origin=BOG&destination=BOG…` | 400 `errors[{ field: "destination" }]` | `06-curl.txt` |
| `curl …origin=' OR 1=1--…` | 400 `field: origin` | `06-curl.txt` |
| `redis-cli SET seat-lock:{id}:demo-seat … EX 30` + `curl` | `availableSeats` 120 → 119 → 120 tras `DEL` | `06-curl.txt` |
| `npm run typecheck` / `npm run lint` | 0 errores / 0 warnings | `07-typecheck.txt`, `08-lint.txt` |
| `npm run build` | build de los 3 workspaces | `09-build.txt` |
| `npm run test:cov` | 17 suites backend (129 pruebas), shared 20, frontend 49; umbrales cumplidos | `10-test-cov.txt` |
| `npm run check:hex` | 0 coincidencias | `11-check-hex.txt` |
| `git diff --stat docs/flight_search_and_status/spec.md` | vacío | `12-spec-diff.txt` |
| `docker compose build backend` + `run … migration:run:prod` / `seed:prod` | imagen construida; "No migrations are pending"; seed +0 (idempotente desde la imagen) | `13-docker-migrate-seed.txt` |
| `npx prettier --check .` | sin diferencias | — |

**Prueba manual en navegador:** realizada por AngelicaAgudelo el 2026-12-12 (`npm run dev`, BOG → MDE para mañana): barra de búsqueda, validación inline y tarjetas conformes. Además, la IA verificó la API en vivo (búsqueda, 9 campos, bloqueos Redis 120 → 118, casos 400).

## 5. Checklist de completitud S1
- [x] Migraciones de `flights` y `seats` con constraints e índice compuesto
- [x] Seed idempotente con fechas relativas y vuelo nocturno UTC
- [x] `SeatLockPort` + `RedisSeatLockAdapter` probados contra Redis real; esquema de llaves documentado (`architecture.md` §6)
- [x] Todas las validaciones `ONE_WAY` del spec responden 400 con detalle por campo
- [x] Rango UTC de 24 h y orden ascendente verificados
- [x] `availableSeats` = total − BOOKED − locks, verificado con datos sembrados en la prueba
- [x] `FlightDTO` sin campos internos
- [x] Solo consultas parametrizadas (sin SQL concatenado) — ver desviación 2
- [x] Rate limit de búsqueda probado (429)
- [x] UI: barra de búsqueda con validación inline y tarjetas con todos los datos (RTL + prueba manual de AngelicaAgudelo, 2026-12-12)
- [x] Gate común superado
- [x] Reporte S1 escrito y commit realizado

## 6. Desviaciones respecto al spec y al plan
| # | Desviación | Justificación | Aprobada por |
|---|---|---|---|
| 1 | Número de vuelo `SK{ruta}{horario}-{MMDD}` (p. ej. `SK011-1213`) | El spec exige `flight_number` único; con fechas relativas un mismo vuelo se repite cada día, así que la fecha forma parte del número. Es la llave de idempotencia del seed | AngelicaAgudelo (2026-12-12) |
| 2 | Los asientos del seed se insertan con `manager.query` (un `INSERT … SELECT` sobre `generate_series`), no con el QueryBuilder | Fila a fila con el QueryBuilder el seed superaba 20 s (70 560 filas). Es SQL estático en `database/seed/`, con todos los valores como parámetros `$1…$7`; sin concatenación. La búsqueda sigue usando solo el QueryBuilder | AngelicaAgudelo (2026-12-12) |
| 3 | `ROUND_TRIP` en S1: se valida `tripType` y el formato de `returnDate`, pero responde `inbound: []` | La obligatoriedad, la coherencia de `returnDate` y el cálculo de `inbound` son T2.1/T2.2. La UI de S1 solo envía `ONE_WAY` | AngelicaAgudelo (2026-12-12) |
| 4 | El error de origen = destino se reporta en el campo `destination` | Un solo campo por error; en la UI aparece bajo "Destino" | AngelicaAgudelo (2026-12-12) |
| 5 | `returnDate` vacío (`returnDate=`) en ONE_WAY también responde 400 | "No debe aceptar" `returnDate`: se rechaza el parámetro presente, aunque venga vacío | AngelicaAgudelo (2026-12-12) |
| 6 | Componentes extra `ui/Select`, `FieldShell` y `fieldStyles.ts` | Los selects de aeropuertos necesitan el mismo patrón de label + error inline que `Input` | AngelicaAgudelo (2026-12-12) |
| 7 | Restricciones de BD adicionales: `arrival_time > departure_time`, `row_number > 0`, `column_letter ~ ^[A-Z]$`, `price_modifier > 0` | Defensa en profundidad; el spec no las prohíbe | AngelicaAgudelo (2026-12-12) |
| 8 | Si Redis no responde, la búsqueda responde 500 "Error interno" (sin degradar) | El spec define `availableSeats` incluyendo los bloqueos; mostrar cupos sin descontarlos podría ofrecer asientos bloqueados | AngelicaAgudelo (2026-12-12) |
| 9 | El botón "Seleccionar" aún no tiene acción en la vista | A7 (toast) y la habilitación por estado son T3.5–T3.6 | AngelicaAgudelo (2026-12-12) |
| 10 | El indicador de estado del servicio (S0) se movió a una línea discreta bajo la vista | La vista de búsqueda reemplaza el bloque provisional de S0 | AngelicaAgudelo (2026-12-12) |
| 11 | `MIGRATIONS` y `ENTITIES` como listas explícitas (sin globs); el global setup de e2e borra y re-migra la BD de pruebas | Las mismas migraciones corren igual en ts-node, Jest y `dist/`; cada ejecución de pruebas parte de un esquema limpio | AngelicaAgudelo (2026-12-12) |
| 12 | El CLI de TypeORM ejecuta `CREATE EXTENSION IF NOT EXISTS "uuid-ossp"` | Lo hace por los `@PrimaryGeneratedColumn('uuid')`; el esquema usa `gen_random_uuid()` nativo. Inofensivo | AngelicaAgudelo (2026-12-12) |

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| El sufijo `MMDD` se repite cada año: un seed ejecutado un año después en la misma fecha omitiría ese vuelo (`ON CONFLICT DO NOTHING`) | Baja | Si el seed se usa fuera de demo, usar `YYMMDD` |
| El seed no elimina vuelos pasados (la BD crece un día por ejecución diaria) | Baja | S5 / despliegue |
| Sin modo degradado si Redis cae (desviación 8) | Media | Objetivo 2 (definir política junto con los bloqueos) |
| Cobertura de ramas de `src/flights` (60 %) y del adaptador (55 %): ramas de metadatos de TypeORM y ramas defensivas ante errores de pipeline | Baja | S5 |
| Las pruebas e2e comparten la BD de pruebas; el aislamiento es por rutas exclusivas por archivo (`TSA`, `TTA`, `MIG-`, `SK…` en 2030) | Baja | Si crece el número de suites |

## 8. Riesgos y siguientes pasos
- **Cerrado:** prueba manual en navegador realizada y desviaciones aprobadas por AngelicaAgudelo (2026-12-12). Nota: el commit `1564288` quedó en español (ya publicado); desde S2 los commits van en inglés.
- **Riesgo:** "hoy" en UTC (Q6): desde las 19:00 hora de Colombia la fecha local de hoy ya no se puede buscar (deuda conocida del plan).
- **Siguiente:** S2 — `ROUND_TRIP` (validaciones de `returnDate`, `inbound`, segmented control y dos secciones), requiere aprobación del checklist S2.
