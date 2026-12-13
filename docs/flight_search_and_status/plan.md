# Plan de Implementación — HU1: Búsqueda, Filtro y Estado de Vuelos en Tiempo Real

> Fuente: `docs/flight_search_and_status/spec.md` (no se modifica). Estado de todas las etapas: **⏳ pendiente de aprobación**.

## 0. Contexto
El repositorio es greenfield (solo `README.md` y `docs/brand/`). La HU1 se construye en **6 Vertical Slices**, cada uno funcional de punta a punta (DB → API → UI) y verificable de forma objetiva. Metodología: **TDD** (rojo → verde → refactor) y **Verification-First** (antes de cada etapa se aprueba su checklist; ninguna etapa se cierra sin evidencia).

**Entregables de documentación** (todos en `docs/flight_search_and_status/`):
- `plan.md` — este documento (plan, decisiones, mapa de dependencias, tareas y checklists).
- `reports/_TEMPLATE.md` — plantilla de reporte técnico.
- `reports/slice-0N-report.md` — un reporte al cerrar cada etapa (S0…S5).

## 1. Decisiones (Grill Me, ronda 1)
| # | Decisión |
|---|---|
| Q1 | 6 slices: S0 Esqueleto → S1 Solo ida → S2 Ida y vuelta → S3 Cambio de estado → S4 Tiempo real → S5 Pulido y DoD |
| Q2 | TypeORM; Jest + Supertest contra Postgres/Redis reales (compose de test); Vitest + React Testing Library; Playwright |
| Q3 | `SeatLockPort.countActiveLocks(flightIds)` + `RedisSeatLockAdapter` real de solo lectura; llaves `seat-lock:{flightId}:{seatId}` con TTL (contrato para Objetivo 2) |
| Q4 | Transiciones de estado libres; `SOLD_OUT` solo por PATCH/simulador; la UI trata `availableSeats = 0` como agotado |
| Q5 | PATCH sin autenticación, con rate limit y flag `STATUS_SIMULATOR_ENABLED` |
| Q6 | "Hoy" = fecha UTC (servidor y `min` del date picker) |
| Q7 | Seed idempotente con fechas relativas (hoy+1 … hoy+14), incluye vuelos nocturnos UTC |
| Q8 | Constante `AIRPORTS` en `shared/src/types.ts` |
| Q9 | Solo los 3 íconos oficiales del kit |
| Q10 | Prerrequisito: Node 26 LTS (antes 22; cambio en S2) + Docker Desktop (WSL2). Compose con postgres, redis, backend, frontend |
| Q11 | Gate: cobertura ≥ 80 % líneas en `backend/src/flights`, `backend/src/realtime`, `shared`; 0 errores de `tsc` y ESLint; evidencia rojo→verde |
| Q12 | Un commit por slice en `feat/hu1-flight-search-realtime`; `docs/architecture.md` y `docs/ia.md`; `useSessionId.ts` fuera de alcance |

### 1.1 Supuestos nuevos a confirmar (surgieron al detallar las tareas)
| # | Supuesto | Dónde aplica |
|---|---|---|
| A1 | Límites: búsqueda 60 req/min por IP, PATCH 20 req/min por IP (`@nestjs/throttler`); body ≤ 10 kb | S0, S1, S3 |
| A2 | Formato de error 400: `{ statusCode, error, errors: [{ field, message }] }`, tipado como `ApiErrorResponse` en `shared/` (tipo adicional a los "congelados") | S0, S1 |
| A3 | `seat_class` ∈ `ECONOMY`, `BUSINESS`; seed: 20 filas × 6 columnas (A–F) = 120 asientos, filas 1–3 BUSINESS | S1 |
| A4 | Precios en COP, formateados con `Intl.NumberFormat('es-CO')` | S1 |
| A5 | Horas mostradas en hora de Colombia (`America/Bogota`), con etiqueta "hora local"; la búsqueda sigue en UTC | S1 |
| A6 | Con `STATUS_SIMULATOR_ENABLED=false` el PATCH responde 404 (no se agrega un código fuera del spec) y el simulador no se muestra | S3 |
| A7 | El botón "Seleccionar" no navega aún (Objetivo 2): muestra un toast "Selección de asientos disponible próximamente" | S3 |
| A8 | Eventos adicionales en `shared/events.ts`: `flights:subscribe` / `flights:unsubscribe` para entrar y salir de la sala `flights:feed` | S4 |

## 2. Mapa de dependencias
```mermaid
graph LR
  P[Prerrequisitos<br/>Node 26 + Docker] --> S0
  S0[S0 Esqueleto] --> S1[S1 Búsqueda solo ida]
  S1 --> S2[S2 Ida y vuelta]
  S1 --> S3[S3 Cambio de estado]
  S3 --> S4[S4 Tiempo real]
  S2 --> S5[S5 Pulido y DoD]
  S4 --> S5
```
| Slice | Depende de | Qué consume |
|---|---|---|
| S0 | Prerrequisitos | Node, Docker |
| S1 | S0 | `shared/`, pipes, filtro, compose, api.client |
| S2 | S1 | DTO de búsqueda, repository, `FlightCard`, `SearchBar` |
| S3 | S1 | Entidad `Flight`, mapper `FlightDTO`, `FlightCard` |
| S4 | S3 | Evento interno `flight.status_changed`, estado de resultados en `FlightsView` |
| S5 | S2, S4 | Toda la UI y API |

S2 y S3 son independientes entre sí; se ejecutan en orden S2 → S3.

## 3. Flujo de trabajo por etapa (igual para todas)
1. Revisar y **aprobar el checklist** de la etapa contigo.
2. Escribir las pruebas de la sección "Pruebas primero" y verlas **fallar** (guardar salida como evidencia).
3. Implementar las tareas hasta verde.
4. Refactorizar con pruebas en verde.
5. Ejecutar la **verificación objetiva** completa.
6. Escribir `reports/slice-0N-report.md`, actualizar `docs/ia.md`.
7. Commit de la etapa y revisión contigo antes de iniciar la siguiente.

**Gate común (aplica a todas las etapas):** `npm run typecheck` = 0 errores · `npm run lint` = 0 errores · todas las pruebas en verde · cobertura ≥ 80 % en los módulos tocados · `git diff --stat docs/flight_search_and_status/spec.md` vacío.

---

## S0 — Esqueleto del monorepo y base de seguridad
**Objetivo:** monorepo que compila, levanta Postgres/Redis con Docker y expone `GET /api/health` consumido por el frontend, con la seguridad transversal lista.
**Demostrable:** `docker compose up -d` + `npm run dev` → la web muestra el header de marca y el backend responde health OK.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T0.1 | Instalar Node 22 LTS y Docker Desktop (WSL2); verificar versiones | — |
| T0.2 | `package.json` raíz con workspaces `backend`, `frontend`, `shared`; `tsconfig.base.json` (strict); ESLint + Prettier; `.nvmrc`, `.editorconfig`, `.gitignore`, `.env.example`; scripts `dev`, `build`, `typecheck`, `lint`, `test`, `test:cov`, `test:e2e` | raíz |
| T0.3 | Paquete `@skysworn/shared`: `types.ts` (`TripType`, `FlightStatus`, `FlightDTO`, `FlightSearchResponseDTO`, `UpdateFlightStatusRequest`, `AIRPORTS`, `ApiErrorResponse`), `events.ts` (`FLIGHT_STATUS_CHANGED`, `FLIGHTS_FEED_ROOM`, `FlightStatusChangedPayload`), `index.ts` | `shared/src/` |
| T0.4 | `docker-compose.yml` (postgres 16, redis 7 con healthchecks y volúmenes; servicios backend y frontend con Dockerfile) y `docker-compose.test.yml` (puertos distintos, datos en tmpfs) | raíz |
| T0.5 | Scaffold NestJS: prefijo `/api`, `ConfigModule` con validación de variables de entorno (falla al arrancar si falta alguna) | `backend/src/common/config/` |
| T0.6 | Conexión TypeORM (`synchronize: false`, migraciones) y proveedor de cliente Redis (ioredis) | `backend/src/common/` |
| T0.7 | `createValidationPipe()` global: `whitelist`, `forbidNonWhitelisted`, `transform`, errores con formato A2 | `backend/src/common/pipes/` |
| T0.8 | Filtro global de excepciones: HttpException → código semántico; cualquier otro error → 500 "Error interno" sin stack, SQL ni mensaje de Postgres/Redis; log interno | `backend/src/common/filters/` |
| T0.9 | CORS restringido a `FRONTEND_ORIGIN`; límite de body 10 kb; `ThrottlerModule` registrado | `backend/src/main.ts`, `common/` |
| T0.10 | `GET /api/health` → `{ status, postgres, redis }`; 503 si alguno cae | `backend/src/common/health/` |
| T0.11 | Jest: config unitaria y e2e; setup global que espera Postgres/Redis de test | `backend/jest*.config.ts`, `backend/test/` |
| T0.12 | Frontend Vite + React + TS + Tailwind; alias `@brand` → `../docs/brand` con `server.fs.allow`; `styles/` importa `tokens.css` y mapea colores a Tailwind vía variables CSS | `frontend/` |
| T0.13 | `components/layout/Header` con logo desde `@brand` y lema; `services/api.client.ts` (base URL por env, lanza `ApiError` con `errors[]`) | `frontend/src/` |
| T0.14 | Vitest + RTL configurados; script `check:hex` (falla si hay `#[0-9a-fA-F]{3,8}` en `frontend/src/components` o `views`) | `frontend/` |
| T0.15 | `docs/architecture.md` (versión inicial), `docs/ia.md` (inicial), README con instrucciones de arranque | `docs/`, raíz |
| T0.16 | Reporte `reports/slice-00-report.md` | `docs/flight_search_and_status/reports/` |

### Pruebas primero (rojo)
- **shared:** valores exactos de los enums `TripType` y `FlightStatus`; `FLIGHT_STATUS_CHANGED === 'flight.status_changed'`; `FLIGHTS_FEED_ROOM === 'flights:feed'`; `expectTypeOf` de `FlightDTO` con los 9 campos.
- **config:** el esquema de entorno rechaza la ausencia de `DATABASE_URL`, `REDIS_URL` y `FRONTEND_ORIGIN`.
- **pipe:** DTO de prueba con campo extra → `BadRequestException` con `errors[{ field }]`.
- **filtro:** `new Error('relation "flights" ... password')` → 500 cuyo body no contiene `stack`, `relation` ni `password`.
- **e2e health:** `GET /api/health` → 200 `{ status:'ok', postgres:'up', redis:'up' }`.
- **e2e seguridad:** body > 10 kb → 413; `Origin` no autorizado → sin header `Access-Control-Allow-Origin`; origen autorizado → header presente.
- **frontend:** `Header` renderiza un logo con alt "SkySworn" y el lema; `api.client` parsea JSON en 2xx y lanza `ApiError` con `errors[]` en 400.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `node -v` / `docker compose version` | ≥ v22 / v2.x |
| `docker compose up -d postgres redis && docker compose ps` | ambos `healthy` |
| `npm run typecheck && npm run lint` | 0 errores |
| `npm test && npm run test:e2e -w backend` | todo en verde |
| `npm run build` | build exitoso de los 3 workspaces |
| `curl -i localhost:3000/api/health` | `200` + JSON esperado |
| `npm run check:hex -w frontend` | 0 coincidencias |

### Checklist de completitud S0 — ✅ completada 2026-12-12 (ver `reports/slice-00-report.md`)
- [x] Node 22 y Docker instalados y verificados
- [x] Monorepo con 3 workspaces; `shared` importable desde backend y frontend sin errores
- [x] Tipos y eventos de `shared/` creados según el spec y A2
- [x] Postgres y Redis `healthy` con compose; compose de test separado
- [x] Validación de entorno al arranque
- [x] ValidationPipe global (`whitelist` + `forbidNonWhitelisted`) probado
- [x] Filtro global sin fuga de detalles internos probado
- [x] CORS, límite de body y throttler configurados y probados
- [x] `GET /api/health` funcionando contra servicios reales
- [x] Frontend con tokens de marca, header con logo y lema; `check:hex` limpio
- [x] Gate común superado
- [x] `architecture.md`, `ia.md`, README iniciales
- [x] Reporte S0 escrito y commit realizado

---

## S1 — Búsqueda solo ida (`ONE_WAY`) de punta a punta
**Objetivo:** buscar vuelos solo ida con validación estricta y `availableSeats` real (Postgres − BOOKED − bloqueos Redis), visibles en tarjetas de la UI.
**Demostrable:** buscar BOG → MDE en una fecha del seed y ver tarjetas ordenadas con cupos y precio.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T1.1 | Migración `flights`: UUID, `flight_number` único, `origin`/`destination` `char(3)` con check `^[A-Z]{3}$` y check `origin <> destination`, `departure_time`/`arrival_time` `timestamptz`, `base_price numeric` con check > 0, enum `status`, `created_at`/`updated_at`, índice `(origin, destination, departure_time)` | `backend/src/database/migrations/` |
| T1.2 | Migración `seats`: FK a `flights` con `ON DELETE CASCADE`, único `(flight_id, seat_number)`, `row_number`, `column_letter`, `seat_class` (A3), `price_modifier`, `status` (`AVAILABLE`/`BOOKED`), `version` | idem |
| T1.3 | Entidades TypeORM `Flight` y `Seat` (`@VersionColumn` en `version`) | `backend/src/flights/`, `backend/src/seats/` |
| T1.4 | Seed idempotente `npm run seed -w backend`: rutas BOG, MDE, CTG, CLO en ambos sentidos, días hoy+1…hoy+14, 3–4 horarios por día con tarifas distintas, al menos un vuelo a las 23:30 UTC; 120 asientos `AVAILABLE` por vuelo (A3) | `backend/src/database/seed/` |
| T1.5 | `SeatLockPort` (token de inyección + interfaz `countActiveLocks(flightIds): Promise<Map<string, number>>`) y `RedisSeatLockAdapter` (SCAN `seat-lock:{flightId}:*` en pipeline); `SeatsModule` exporta el puerto | `backend/src/seats/ports/`, `adapters/` |
| T1.6 | `SearchFlightsQueryDto`: `tripType` enum; `origin`/`destination` con trim + mayúsculas + `^[A-Z]{3}$`; `departureDate` en formato estricto y fecha real del calendario, ≥ hoy UTC; `origin ≠ destination`; `returnDate` prohibido en `ONE_WAY` | `backend/src/flights/dto/` |
| T1.7 | `FlightsRepository.findByRouteAndDay(origin, destination, day)`: rango `[day 00:00Z, day+1 00:00Z)`, orden `departure_time ASC`, conteo de asientos total y `BOOKED` en una sola consulta parametrizada (QueryBuilder) | `backend/src/flights/flights.repository.ts` |
| T1.8 | `FlightsService.search`: arma `outbound` (e `inbound: []` en ONE_WAY); `availableSeats = max(0, total − booked − locks)`; mapper `toFlightDTO` solo con los 9 campos públicos | `backend/src/flights/` |
| T1.9 | `FlightsController` `GET /api/flights` con throttle 60/min (A1) | `backend/src/flights/flights.controller.ts` |
| T1.10 | `services/flights.service.ts` → `searchFlights(params)` | `frontend/src/services/` |
| T1.11 | `SearchBar` (solo modo ONE_WAY por ahora): selects de origen y destino `IATA — Ciudad` desde `AIRPORTS`; fecha con `min` = hoy UTC; validación inline por campo; botón "Buscar vuelos" deshabilitado si falta algo o si origen = destino | `frontend/src/views/flights/components/` |
| T1.12 | `FlightCard`: salida y llegada (A5), duración, número de vuelo, cupos, precio COP (A4), botón "Seleccionar" | idem |
| T1.13 | `FlightsView`: estado de filtros y resultados; carga y error básicos (los skeletons llegan en S5) | `frontend/src/views/flights/FlightsView.tsx` |
| T1.14 | `ui/Input` con error inline y `ui/Button` (CTA coral, variantes por token) | `frontend/src/components/ui/` |
| T1.15 | Reporte S1 | `reports/slice-01-report.md` |

### Pruebas primero (rojo)
- **e2e 400 (cada caso verifica el `field` en `errors`):** falta `tripType`; `tripType=FOO`; falta `origin`; `origin=BO`; `origin=B0G`; `origin=BOG;`; `origin=<script>`; `origin=' bog '` con `destination=BOG` (iguales tras normalizar); `departureDate=2026-02-30`; `departureDate=mañana`; `departureDate=2026/12/20`; fecha pasada; `returnDate` enviado en `ONE_WAY`; parámetro extra `foo=1`; `origin=' OR 1=1--` → 400 (nunca 500).
- **e2e funcionales:** `origin=' bog '` se acepta como BOG; resultados ordenados por `departureTime`; el vuelo de las 23:30Z del día buscado aparece y el de las 00:30Z del día siguiente no; con 3 asientos `BOOKED` y 2 llaves Redis → `availableSeats = 115`; una llave de otro vuelo no descuenta; una llave con TTL vencido no descuenta; el `FlightDTO` tiene exactamente los 9 campos; `inbound = []`; la petición 61 en un minuto → 429.
- **adaptador Redis (integración):** cuenta por vuelo correctamente con varias llaves y vuelos.
- **seed:** ejecutarlo 2 veces deja el mismo número de filas.
- **frontend:** botón deshabilitado hasta tener datos válidos; error inline si origen = destino; `min` del date picker = hoy UTC; `FlightCard` muestra todos los campos y el precio formateado; `searchFlights` arma el query string correcto.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `npm run migration:run -w backend && npm run seed -w backend` (x2) | sin errores; conteos iguales |
| `EXPLAIN` de la consulta de búsqueda | usa el índice `(origin, destination, departure_time)` |
| `curl "localhost:3000/api/flights?tripType=ONE_WAY&origin=BOG&destination=MDE&departureDate=<hoy+1>"` | 200, `outbound` ordenado, `inbound: []` |
| `curl "...origin=BOG&destination=BOG..."` | 400 con `errors[].field` |
| `npm run test:cov` | ≥ 80 % en `flights` y `shared` |
| Prueba manual en navegador | búsqueda y tarjetas visibles |

### Checklist de completitud S1 — ✅ completada 2026-12-12 (ver `reports/slice-01-report.md`)
- [x] Migraciones de `flights` y `seats` con constraints e índice compuesto
- [x] Seed idempotente con fechas relativas y vuelo nocturno UTC
- [x] `SeatLockPort` + `RedisSeatLockAdapter` probados contra Redis real; esquema de llaves documentado
- [x] Todas las validaciones `ONE_WAY` del spec responden 400 con detalle por campo
- [x] Rango UTC de 24 h y orden ascendente verificados
- [x] `availableSeats` = total − BOOKED − locks, verificado con datos sembrados en la prueba
- [x] `FlightDTO` sin campos internos
- [x] Solo consultas parametrizadas (sin SQL concatenado)
- [x] Rate limit de búsqueda probado (429)
- [x] UI: barra de búsqueda con validación inline y tarjetas con todos los datos
- [x] Gate común superado
- [x] Reporte S1 escrito y commit realizado

---

## S2 — Ida y vuelta (`ROUND_TRIP`)
**Objetivo:** buscar ida y vuelta devolviendo y mostrando dos grupos separados.
**Demostrable:** BOG ⇄ CTG con regreso a 3 días, secciones "Vuelos de ida" y "Vuelos de vuelta".

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T2.1 | DTO: `returnDate` obligatorio en `ROUND_TRIP`, formato y fecha real, `returnDate ≥ departureDate` | `backend/src/flights/dto/` |
| T2.2 | Servicio: `inbound` = `destination → origin` en `returnDate`; ambas consultas en paralelo; una sola llamada a `countActiveLocks` para todos los vuelos | `backend/src/flights/flights.service.ts` |
| T2.3 | `ui/SegmentedControl` accesible (`role="radiogroup"`) para "Solo ida" / "Ida y vuelta" | `frontend/src/components/ui/` |
| T2.4 | `SearchBar`: mostrar u ocultar la fecha de regreso; `min` de regreso = fecha de ida; al pasar a `ONE_WAY` limpiar el valor y el error de `returnDate`; error inline si la ida queda después del regreso | `frontend/src/views/flights/components/` |
| T2.5 | Resultados en dos secciones con encabezado de ruta y mensaje de vacío por sección | `FlightsView.tsx` |
| T2.6 | Reporte S2 | `reports/slice-02-report.md` |

### Pruebas primero (rojo)
- **e2e 400:** `ROUND_TRIP` sin `returnDate`; `returnDate < departureDate`; `returnDate=2026-13-01`.
- **e2e funcionales:** regreso el mismo día → 200; `inbound` contiene solo `destination → origin` del día de regreso, ordenado; cupos correctos en ambos grupos; `ONE_WAY` sigue devolviendo `inbound = []` (regresión).
- **frontend:** el toggle muestra u oculta el campo de regreso; cambiar a ONE_WAY limpia valor y error; `min` del regreso sigue a la ida; se renderizan dos secciones con sus títulos.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `curl "...tripType=ROUND_TRIP&origin=BOG&destination=CTG&departureDate=<d>&returnDate=<d+3>"` | 200 con `outbound` e `inbound` no vacíos |
| `curl` con `returnDate < departureDate` | 400 `field: returnDate` |
| `npm test && npm run test:e2e -w backend && npm run test:cov` | verde, ≥ 80 % |

### Checklist de completitud S2 — ✅ completada 2026-12-12 (ver `reports/slice-02-report.md`)
- [x] Validaciones `ROUND_TRIP` del spec con 400 por campo
- [x] `inbound` correcto (ruta invertida, fecha de regreso, orden)
- [x] Segmented control funcional y accesible
- [x] Limpieza de `returnDate` y su error al cambiar a solo ida
- [x] Dos secciones visualmente separadas
- [x] Sin regresiones de S1
- [x] Gate común superado
- [x] Reporte S2 escrito y commit realizado

---

## S3 — Cambio de estado del vuelo (sin tiempo real)
**Objetivo:** cambiar el estado vía PATCH (persistencia + evento interno) y reflejar badges y habilitación de selección en la pestaña que hizo el cambio.
**Demostrable:** con el simulador, marcar un vuelo como CANCELLED y ver el badge rojo y el botón deshabilitado.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T3.1 | `UpdateFlightStatusDto` (`status` IsEnum, sin campos extra); `ParseUUIDPipe({ version: '4' })` para `:id` | `backend/src/flights/dto/` |
| T3.2 | `FlightsService.updateStatus`: buscar → 404 si no existe → guardar → emitir `flight.status_changed` `{ flightId, status, updatedAt (ISO) }` después de persistir → devolver `FlightDTO` con cupos | `backend/src/flights/flights.service.ts` |
| T3.3 | `PATCH /api/flights/:id/status` con throttle 20/min y guard del flag (A6) | `backend/src/flights/flights.controller.ts` |
| T3.4 | `ui/StatusBadge`: SCHEDULED "A tiempo", DELAYED "Retrasado" (durazno), CANCELLED "Cancelado" (rojo), SOLD_OUT "Agotado" (rojo), solo con tokens | `frontend/src/components/ui/` |
| T3.5 | Función pura `canSelectFlight(flight)` = status ∈ {SCHEDULED, DELAYED} y `availableSeats > 0`; `availableSeats = 0` muestra el badge "Agotado" (Q4) | `frontend/src/views/flights/` |
| T3.6 | `FlightCard`: badge + botón deshabilitado (`disabled` y texto del motivo); acción de "Seleccionar" según A7 | idem |
| T3.7 | `StatusSimulator`: panel discreto y plegable; elegir vuelo cargado y estado → `updateFlightStatus` → actualizar la lista local con la respuesta; error visible | `frontend/src/views/flights/components/` |
| T3.8 | Reporte S3 | `reports/slice-03-report.md` |

### Pruebas primero (rojo)
- **e2e 400:** `id=abc`; UUID v1 válido pero no v4; `status=LANDED`; body sin `status`; body con campo extra.
- **e2e 404:** UUID v4 inexistente.
- **e2e 200:** la respuesta trae el nuevo estado; la fila en Postgres cambió (consulta directa) y `updated_at` avanzó.
- **evento:** espía del `EventEmitter2`: un solo emit con payload exacto y `updatedAt` en ISO 8601; ningún emit en 400 ni en 404.
- **flag y throttle:** flag apagado → 404; petición 21 en un minuto → 429.
- **frontend:** matriz de `canSelectFlight` (4 estados × cupos 0 y > 0); etiquetas del badge; el simulador llama al servicio y la tarjeta se actualiza.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `curl -X PATCH .../api/flights/<id>/status -d '{"status":"DELAYED"}'` | 200 `FlightDTO` con `DELAYED` |
| `psql -c "select status from flights where id='<id>'"` | `DELAYED` |
| `curl -X PATCH .../api/flights/not-a-uuid/status` | 400 |
| `npm test && npm run test:e2e -w backend && npm run test:cov` | verde, ≥ 80 % |

### Checklist de completitud S3 — ✅ completada 2026-12-12 (ver `reports/slice-03-report.md`)
- [x] PATCH con validación de UUID v4, enum y sin campos extra
- [x] 404 para vuelo inexistente
- [x] Persistencia verificada en Postgres
- [x] Evento `flight.status_changed` emitido una vez, después de persistir, con payload tipado de `shared/`
- [x] Flag del simulador y rate limit probados
- [x] Badges semánticos y reglas de habilitación (incluye 0 cupos)
- [x] Simulador usable desde la UI
- [x] Gate común superado
- [x] Reporte S3 escrito y commit realizado

---

## S4 — Tiempo real con Socket.io
**Objetivo:** propagar `flight.status_changed` a todas las pestañas suscritas a `flights:feed`, actualizando in-place sin recargar y conservando los filtros.
**Demostrable:** dos ventanas con la misma búsqueda; cambiar el estado en una y verlo al instante en la otra.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T4.1 | Constantes `flights:subscribe` / `flights:unsubscribe` (A8) | `shared/src/events.ts` |
| T4.2 | `RealtimeGateway` (`@WebSocketGateway`, CORS al origen del front): unirse y salir de la sala `flights:feed` | `backend/src/realtime/realtime.gateway.ts` |
| T4.3 | Listener `@OnEvent(FLIGHT_STATUS_CHANGED)` → `server.to('flights:feed').emit(...)` | `backend/src/realtime/` |
| T4.4 | Función pura `applyStatusChange(results, payload)`: actualiza el vuelo en `outbound` o `inbound`, ignora `flightId` desconocido, no muta el estado | `frontend/src/views/flights/` |
| T4.5 | Hook `useFlightSocket({ onStatusChanged, onReconnect })`: conectar, suscribirse en cada `connect`, `onReconnect` solo tras una desconexión, limpieza al desmontar | `frontend/src/hooks/useFlightSocket.ts` |
| T4.6 | `FlightsView`: aplicar eventos; en reconexión, repetir `GET` con los filtros actuales si ya hubo una búsqueda | `FlightsView.tsx` |
| T4.7 | Resaltado breve (~2 s) de la tarjeta afectada y `ui/Toast` con `aria-live="polite"` ("Vuelo SK123 ahora está Retrasado") | `frontend/src/components/ui/` |
| T4.8 | Reporte S4 | `reports/slice-04-report.md` |

### Pruebas primero (rojo)
- **integración backend (socket.io-client real):** dos clientes suscritos reciben el payload tras un PATCH; un cliente no suscrito no lo recibe; el payload cumple `FlightStatusChangedPayload`.
- **frontend:** `applyStatusChange` en outbound, en inbound, con id desconocido (sin cambios, misma referencia) e inmutabilidad; el hook se suscribe al conectar, no re-consulta en la primera conexión y sí en la reconexión; el toast se anuncia; los filtros no cambian tras un evento.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `npm run test:e2e -w backend` | pruebas del gateway en verde |
| `npm test -w frontend` | pruebas del hook y del reducer en verde |
| Manual: 2 ventanas + simulador | cambio visible al instante en ambas, sin recarga |
| Manual: detener el backend 5 s y levantarlo | la vista re-consulta y reconcilia |

### Checklist de completitud S4 — ✅ completada 2026-12-13 (ver `reports/slice-04-report.md`)
- [x] Gateway con sala `flights:feed` y listener del bus interno
- [x] Evento recibido por todos los clientes suscritos (probado con 2 clientes reales)
- [x] Actualización in-place en outbound/inbound conservando filtros
- [x] Eventos de vuelos fuera de pantalla ignorados
- [x] Re-consulta automática tras reconexión
- [x] Resaltado y toast accesible
- [x] Gate común superado (cobertura de `realtime` ≥ 80 %)
- [x] Reporte S4 escrito y commit realizado

---

## S5 — Pulido UX/UI, E2E y Definition of Done
**Objetivo:** completar los criterios de UX y marca del spec, automatizar la validación con dos pestañas y cerrar el DoD con evidencia.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T5.1 | `ui/Skeleton` y tarjetas skeleton durante la carga | `frontend/src/components/ui/` |
| T5.2 | Estado vacío amigable con sugerencia (otra fecha, invertir ruta) | `views/flights/components/` |
| T5.3 | Botón swap de origen y destino (revalida) | `SearchBar` |
| T5.4 | Responsive: usable a 640 px de ancho (2 ventanas lado a lado en 1280 px) | `frontend/src/` |
| T5.5 | Marca: logo y lema en el header, íconos `search-flights` (barra), `easy-booking` (CTA de tarjeta) y `travel-calm` (estado vacío) | `components/layout/`, `views/` |
| T5.6 | Accesibilidad básica: labels, foco visible, contraste AA de texto sobre Marfil | `frontend/src/` |
| T5.7 | Playwright: flujo ONE_WAY, flujo ROUND_TRIP y prueba de tiempo real con 2 contextos (DELAYED → CANCELLED → SOLD_OUT: badge y botón actualizados en el otro contexto sin recarga) | `frontend/e2e/` o `e2e/` |
| T5.8 | Verificaciones estáticas: `check:hex` = 0; `grep dangerouslySetInnerHTML` = 0; `grep` de SQL crudo o concatenado en el backend = 0 | scripts |
| T5.9 | Stack completo desde cero: `docker compose down -v && docker compose up --build` + migraciones + seed | raíz |
| T5.10 | Documentación final: `docs/architecture.md` (módulos, flujo de eventos, puertos/adaptadores, contrato de llaves Redis), README (arranque, pruebas, demo), `docs/ia.md` | `docs/`, raíz |
| T5.11 | Matriz del DoD del spec punto por punto, con evidencia | `reports/slice-05-report.md` |
| T5.12 | Revisión final y PR de la rama hacia `main` (solo con tu aprobación) | GitHub |

### Pruebas primero (rojo)
- Las especificaciones de Playwright (T5.7) se escriben antes de los ajustes de UI.
- RTL: skeleton visible mientras carga; estado vacío con sugerencia; el swap invierte los campos y revalida.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `npx playwright test` | 3 specs en verde (con traza o video como evidencia) |
| `docker compose down -v && docker compose up --build -d` + seed | stack completo sano desde cero |
| Scripts de T5.8 | 0 coincidencias |
| `npm run typecheck && npm run lint && npm run test:cov` | 0 errores, cobertura ≥ 80 % |

### Checklist de completitud S5 = DoD del spec — ✅ completada 2026-12-13, salvo el PR (ver `reports/slice-05-report.md`)
- [x] Entorno local con Docker (Postgres + Redis) y seed cargado sin errores
- [x] Estructura de carpetas respetada en `backend/`, `frontend/`, `shared/` y `docs/brand/`
- [x] Contratos de `shared/` compilando sin errores en ambos lados
- [x] UI alineada al kit de marca (sin hex quemados, logo, lema, íconos oficiales)
- [x] Búsqueda obligatoria ONE_WAY y ROUND_TRIP con UX completa (skeletons, vacío, responsive, swap)
- [x] Sincronización en tiempo real verificada en 2 pestañas (Playwright + manual)
- [x] Controles de seguridad en inputs implementados y pruebas del módulo `flights` en verde
- [x] Documentación final (`architecture.md`, `ia.md`, README)
- [x] Reporte S5 con la matriz del DoD y evidencias
- [ ] PR abierto tras tu aprobación

---

## 4. Plantilla de reporte (`reports/_TEMPLATE.md`)
```
# Reporte técnico — S<N> <nombre>
Fecha · Commit · Autor/IA
## 1. Resumen
## 2. Cambios realizados (archivos y módulos)
## 3. Pruebas (nuevas, evidencia rojo → verde, resultados, cobertura)
## 4. Evidencias (salidas de comandos, capturas, trazas)
## 5. Checklist de completitud (marcado)
## 6. Desviaciones respecto al spec y justificación
## 7. Deuda técnica (descripción · severidad · slice/objetivo sugerido)
## 8. Riesgos y siguientes pasos
```

## 5. Deuda técnica conocida desde el plan
| Deuda | Origen | Severidad |
|---|---|---|
| PATCH sin autenticación (protegido solo por flag y rate limit) | Q5 | Alta (aceptable solo en demo) |
| Transiciones de estado libres; `SOLD_OUT` no derivado en BD | Q4 | Media |
| "Hoy" en UTC: desde las 19:00 hora de Colombia se rechaza la fecha local | Q6 | Baja |
| Falta el ícono de equipaje en el kit | Q9 | Baja |
| Esquema de llaves Redis provisional, a validar en el Objetivo 2 | Q3 | Media |
| Sin control de orden de eventos (un evento atrasado podría sobrescribir uno más nuevo) | S4 | Baja |

## 6. Verificación de este entregable (documentación)
- Archivos nuevos: `docs/flight_search_and_status/plan.md` y `docs/flight_search_and_status/reports/_TEMPLATE.md`.
- `spec.md` sin cambios; ningún archivo de código creado.
- El Mermaid se renderiza y los 6 checklists están en estado "⏳ pendiente de aprobación".
