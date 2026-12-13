# Plan de implementación: HU2, selección de pasajeros y bloqueo temporal de asientos

> Fuente: `docs/seat_map_locking/spec.md` (no se modifica). S0 a S7 están **✅ completadas y cerradas** (2026-12-13, `reports/slice-00-report.md` a `reports/slice-07-report.md`; correcciones C1 a C3 de S2 en la sección 6.1 de su reporte y C4 en S3). HU2 lista para revisión manual en `http://localhost:5173` y apertura manual del PR (Q15).

## 0. Contexto
La HU2 se construye sobre el monorepo de HU1:
- backend: NestJS, TypeORM e ioredis;
- frontend: React, Vite y Tailwind;
- contratos compartidos: `@skysworn/shared`.

Se divide en **8 etapas verticales (S0 a S7)**. Cada una funciona de punta a punta y se verifica con criterios objetivos. La metodología combina **TDD** (rojo → verde → refactor) con **Verification-First**: el checklist de cada etapa se aprueba antes de empezar y ninguna etapa se cierra sin evidencia.

**Entregables de documentación** (todos en `docs/seat_map_locking/`):
- `plan.md`: este documento, con las decisiones, el mapa de dependencias, las tareas y los checklists.
- `reports/_TEMPLATE.md`: plantilla del reporte técnico.
- `reports/slice-0N-report.md`: un reporte al cerrar cada etapa.
- `reports/evidence/sN/`: salidas de comandos y capturas de cada etapa.

### 0.1 Punto de partida en el repositorio
| Hallazgo | Dónde | Impacto |
|---|---|---|
| `SeatLockPort.countActiveLocks` y `RedisSeatLockAdapter` (SCAN) leen las llaves provisionales `seat-lock:{f}:{s}` | `backend/src/seats/` | Se migran al contrato del spec (Q1) |
| La migración y la entidad `seats` existen. El seed crea 120 asientos por vuelo, con las filas 1 a 3 en BUSINESS ×1.8, todos AVAILABLE | `backend/src/database/` | Hay que agregar asientos BOOKED (Q6) |
| CORS admite solo `GET`, `PATCH` y `OPTIONS` y el header `Content-Type` | `backend/src/app.factory.ts` | Hay que extenderlo en S3 |
| Los límites de peticiones por ruta están fijos en el código (`SEARCH_THROTTLE`, `STATUS_THROTTLE`) | `backend/src/flights/flights.controller.ts` | Pasan a variables de entorno (Q11) |
| Si Redis falla, el filtro global responde 500 | `backend/src/common/filters/` | Debe responder 503 (S0) |
| No hay router; "Seleccionar" muestra el toast "próximamente" (A7 de HU1) | `frontend/src/App.tsx`, `FlightsView` | Se agrega un router (Q3) |
| Solo hay 3 íconos PNG de 1024 px | `docs/brand/icons/` | Se crean SVG nuevos (Q7) |
| `@nestjs/schedule` no está instalado | `backend/package.json` | Se instala en S6 |
| Deuda de HU1: `npm audit` debía resolverse "antes del Objetivo 2" | `flight_search_and_status/reports/slice-05-report.md` | Se resuelve en S0 (Q12) |

**Se reutilizan:** `parseUuidV4` (`common/pipes/uuid.pipe.ts`), `createValidationPipe`, `AllExceptionsFilter`, `OriginRestrictedIoAdapter`, el patrón de reconexión de `useFlightSocket`, `test/support/flights.fixtures.ts`, `frontend/src/test/fakeSocket.ts`, `Toast`, `Button`, `useHighlight`, `views/flights/format.ts` (formato COP) y `scripts/check-hex.mjs`.

## 1. Decisiones (Grill Me, 2026-12-13)
| # | Decisión |
|---|---|
| Q1 | Se adopta el contrato de llaves del spec: `lock:flight:{flightId}:seat:{seatId}`, con valor JSON `{ sessionId, expiresAt }`. `countActiveLocks` (HU1) se adapta y se elimina el esquema `seat-lock:` |
| Q2 | **Desviación de seguridad del spec.** `lockedBy` se publica como SHA-256 hex del `sessionId`, en `GET /seats` y en `seat.locked`. Si se publicara el `sessionId` crudo, cualquiera podría copiarlo en `x-session-id` y liberar asientos ajenos, y el 403 no protegería nada. La función de hash vive en `shared`; el frontend la calcula con `crypto.subtle` para reconocer sus propios asientos. El `sessionId` real solo viaja en el body del POST y en el header del DELETE |
| Q3 | Se usa `react-router-dom` con las rutas `/` (FlightsView) y `/flights/:flightId/seats?passengers=N` (SeatMapView). Al recargar con F5, la vista se recupera desde la URL y `sessionStorage` |
| Q4 | La adquisición del bloqueo es **un solo script Lua**. En una sola operación atómica: limpia los miembros vencidos de `session_locks`, verifica el tope `min(maxSeats ?? 6, 6)`, ejecuta `SET NX EX`, agrega el asiento al Set con `SADD` y renueva su TTL con `EXPIRE`, y registra el vencimiento con `ZADD` en `locks:expirations`. Si la misma sesión pide un asiento que ya tiene, devuelve su bloqueo vigente |
| Q5 | "Liberar todos" se hace en el cliente con hasta 6 DELETE en paralelo, sin endpoint nuevo. Si alguno falla, ese asiento sigue como "mío" y se muestra un toast |
| Q6 | El seed marca asientos BOOKED de forma determinista e idempotente y deja al menos un vuelo casi lleno. Se ajustan las aserciones de HU1 que asumen 120 asientos libres |
| Q7 | Se dibujan íconos SVG lineales propios (equipaje, swap, asiento y candado; pasajero agregado y aprobado en S2) en `docs/brand/icons/`, con el mismo trazo del kit y `currentColor`. Se actualizan `BRAND_GUIDELINES.md`, `README.md` y `brand-kit.html` |
| Q8 | "Continuar al pago" solo se habilita con N de N asientos. Muestra el toast "Pago disponible próximamente" y conserva los bloqueos |
| Q9 | Volver a bloquear un asiento propio **no renueva** el TTL: devuelve el mismo `lockExpiresAt` |
| Q10 | Cuando el contador llega a 00:00, el cliente marca el asiento como vencido y después reconcilia con `seat.released` (EXPIRED). Las lecturas ignoran los bloqueos cuyo `expiresAt` ya pasó |
| Q11 | Todos los límites por ruta salen de variables de entorno validadas: búsqueda 60, PATCH 20 y lock/unlock 120 peticiones por minuto por IP (`SEAT_LOCK_THROTTLE_LIMIT`, `SEAT_LOCK_THROTTLE_TTL_MS`). En pruebas se suben para que la prueba de concurrencia no reciba 429 |
| Q12 | `npm audit` (Vitest y Nest CLI a la versión mayor nueva) se resuelve en S0, antes de cualquier funcionalidad |
| Q13 | 8 etapas en cadena: S0 → S7 |
| Q14 | Se usa el gate de HU1, con Playwright incremental desde S1 y evidencia en el navegador real |
| Q15 | Commit y push al cerrar cada etapa en `feat/hu2-seat-map-locking`. **El PR lo abre manualmente la persona responsable del repositorio, no el agente** |
| Q16 | **Desviación del spec.** Con `passengers`, el backend **excluye** los vuelos con `availableSeats < passengers`; por eso no se muestra la alerta "Cupos insuficientes". El frontend aplica la misma regla a los eventos en vivo y oculta el vuelo cuyo cupo baja de `passengers` |

### 1.1 Supuestos (decisiones menores, a confirmar con cada checklist)
| # | Supuesto | Etapa |
|---|---|---|
| A1 | `flight.availability_changed` se emite después de cada bloqueo, liberación o vencimiento, con `availableSeats` recalculado (total − BOOKED − bloqueos vigentes) | S5 |
| A2 | `SOLD_OUT` sigue siendo manual (Q4 de HU1); quedarse sin cupo por bloqueos no cambia el estado del vuelo | S3 |
| A3 | El worker reclama cada bloqueo vencido con `ZREM`: el primero que lo quita gana. Solo emite `seat.released` si la llave ya no existe o pertenece a otro dueño con otro `expiresAt` | S6 |
| A4 | El adaptador traduce cualquier fallo de Redis a `SeatLockUnavailableError`, que el filtro global responde como 503 con un mensaje controlado y sin stack | S0 |
| A5 | `SEAT_LOCK_TTL_SECONDS` (por defecto 300) permite un TTL corto en pruebas. `@Interval(5000)` es fijo, como en el spec; las pruebas unitarias llaman a `sweep()` directamente y una e2e espera el barrido real | S3, S6 |
| A6 | `crypto.subtle` exige un contexto seguro; `localhost` lo es, tanto en desarrollo como en Docker | S3 |
| A7 | Las peticiones del mapa que no existen en el spec (un asiento que no pertenece al vuelo, un bloqueo inexistente) responden 404, como define el contrato | S3, S4 |
| A8 | Las URLs con `passengers` inválido (fuera de 1 a 6 o no entero) usan 1 por defecto en el frontend, y la API rechaza esos valores con 400 | S2 |

## 2. Mapa de dependencias
```mermaid
graph LR
  S0[S0 Base y deuda] --> S1[S1 Mapa de solo lectura]
  S1 --> S2[S2 Pasajeros en HU1]
  S1 --> S3[S3 Bloqueo multi-asiento]
  S2 --> S3
  S3 --> S4[S4 Liberación manual]
  S3 --> S5[S5 Tiempo real]
  S4 --> S5
  S4 --> S6[S6 Expiración TTL]
  S5 --> S6
  S6 --> S7[S7 Pulido, E2E y DoD]
```
| Etapa | Depende de | Qué consume |
|---|---|---|
| S0 | HU1 cerrada | Suite de HU1 en verde como red de seguridad |
| S1 | S0 | Router, llaves nuevas, 503 |
| S2 | S1 | Ruta del mapa a la cual navegar |
| S3 | S1, S2 | Mapa, `SeatDTO`, `passengers` (= `maxSeats`) |
| S4 | S3 | Lua y estructuras de Redis, panel de resumen |
| S5 | S3, S4 | Eventos internos de bloqueo y liberación |
| S6 | S4, S5 | Limpieza de índices (S4) y emisión de eventos (S5) |
| S7 | Todas | La UI y la API completas |

S2 y S3 podrían avanzar en paralelo una vez cerrada S1, pero S3 usa `passengers` para `maxSeats`; por eso el orden es lineal: S0 → S7.

## 3. Flujo de trabajo por etapa (igual para todas)
1. Revisar y **aprobar el checklist** de la etapa.
2. Escribir las pruebas de "Pruebas primero" y verlas **fallar**. La salida se guarda en `reports/evidence/sN/`.
3. Implementar hasta que estén en verde.
4. Refactorizar con las pruebas en verde.
5. Ejecutar la **verificación objetiva** completa, con capturas del navegador real cuando hay UI.
6. Escribir `reports/slice-0N-report.md` y actualizar `docs/ia.md` y `docs/architecture.md`.
7. Commit y push de la etapa. Revisión contigo antes de empezar la siguiente.

**Gate común (aplica a todas las etapas):**
- `npm run typecheck` y `npm run lint` terminan con 0 errores.
- `npm test`, `npm run test:e2e -w backend` y Playwright (desde S1) quedan en verde.
- Cobertura ≥ 80 % de líneas en `backend/src/seats`, `backend/src/realtime`, `backend/src/flights` y `shared`.
- `npm run check:hex -w frontend` no encuentra ninguna coincidencia.
- `git diff --stat docs/seat_map_locking/spec.md` queda vacío.

---

## S0: Base, deuda heredada y migración de llaves
**Objetivo:** preparar la base sin cambios visibles: dependencias sin vulnerabilidades críticas, router, límites por variable de entorno, 503 cuando Redis falla y llaves con el contrato del spec.
**Demostrable:** la app de HU1 funciona igual que antes, servida desde `/`. Con Redis detenido, la búsqueda responde 503.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T0.1 | Subir Vitest y `@nestjs/cli` a la versión mayor que corrige `npm audit`; ajustar la configuración afectada | `package.json` de los workspaces |
| T0.2 | Instalar `react-router-dom`; `App.tsx` usa `<Routes>` con `/` → FlightsView y un 404 simple | `frontend/src/App.tsx`, `main.tsx` |
| T0.3 | Variables `SEARCH_THROTTLE_*`, `STATUS_THROTTLE_*` y `SEAT_LOCK_THROTTLE_*` en `env.validation.ts` y `.env.example`, con los valores por defecto de Q11; los controladores las leen | `backend/src/common/config/`, `flights.controller.ts` |
| T0.4 | `SeatLockUnavailableError` y su traducción a 503 en `AllExceptionsFilter` (A4) | `backend/src/seats/`, `common/filters/` |
| T0.5 | `seat-lock.keys.ts` pasa al contrato del spec: `lockKey`, `sessionLocksKey` y `EXPIRATIONS_KEY`; `countActiveLocks` hace SCAN sobre `lock:flight:{f}:seat:*` | `backend/src/seats/` |

### Pruebas primero (rojo)
- **config:** se rechazan límites de peticiones no enteros o menores que 1; los valores por defecto coinciden con Q11.
- **keys:** `lockKey(f, s)` es `lock:flight:{f}:seat:{s}`; un `flightId` que no es UUID lanza un error (evita patrones de SCAN arbitrarios).
- **adapter e2e:** `countActiveLocks` cuenta las llaves nuevas e ignora las `seat-lock:` antiguas.
- **e2e 503:** con el cliente Redis desconectado, `GET /api/flights` responde 503 y el body no contiene `stack` ni `ECONNREFUSED`.
- **e2e throttle:** con `SEARCH_THROTTLE_LIMIT=2`, la tercera petición recibe 429.
- **frontend:** `/` renderiza FlightsView y una ruta desconocida muestra el 404.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `npm audit --audit-level=critical` | 0 críticas |
| Gate común | en verde |
| `docker compose stop redis` + `curl -i "localhost:3000/api/flights?…"` | `503` con mensaje controlado |
| Navegador: `http://localhost:5173/` | HU1 idéntica (captura) |

### Checklist de completitud S0 — ✅ completada (2026-12-13)
- [x] `npm audit` sin vulnerabilidades críticas y la suite completa en verde tras las actualizaciones
- [x] Router instalado sin regresiones visibles en HU1
- [x] Todos los límites por ruta leídos de variables de entorno validadas
- [x] Caída de Redis → 503 sin filtrar detalles internos
- [x] Llaves con el contrato del spec; `seat-lock:` eliminado; `availableSeats` de HU1 correcto
- [x] Gate común superado
- [x] Reporte S0, commit y push

---

## S1: Mapa de asientos de solo lectura
**Objetivo:** ver el mapa de cabina de un vuelo con su estado efectivo (AVAILABLE, LOCKED o BOOKED), con la marca de SkySworn.
**Demostrable:** abrir `/flights/{id}/seats` y ver la cuadrícula A B C, pasillo, D E F, las filas Business con su recargo, la leyenda y los asientos BOOKED en gris.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T1.1 | Contratos en `shared/src/types.ts`: `SeatClass`, `SeatStatus` (`AVAILABLE`, `LOCKED`, `BOOKED`), `SeatDTO`, `FlightSeatMapDTO` | `shared/src/` |
| T1.2 | La entidad `Seat` usa los enums de `shared`; el enum persistido sigue siendo solo `AVAILABLE` y `BOOKED` | `backend/src/seats/seat.entity.ts` |
| T1.3 | Seed: asientos BOOKED con un patrón fijo y un vuelo casi lleno (Q6); se actualizan `seed.e2e-spec` y las aserciones de HU1 | `backend/src/database/seed/` |
| T1.4 | `SeatLockPort.getFlightLocks(flightId)`: lee las llaves del vuelo con SCAN + MGET y descarta las vencidas (Q10) | `seats/ports/`, `seats/adapters/` |
| T1.5 | `SeatsRepository.findFlightWithSeats(flightId)`: consulta parametrizada ordenada por `row_number` y `column_letter` | `seats/seats.repository.ts` |
| T1.6 | `SeatsService.getSeatMap`: une PostgreSQL con Redis; `lockedBy` = hash (Q2) y `lockExpiresAt` | `seats/seats.service.ts` |
| T1.7 | `GET /api/flights/:flightId/seats` con `parseUuidV4` (400), 404 y 503 | `seats/seats.controller.ts` |
| T1.8 | Íconos SVG de asiento y candado; documentación del kit (Q7) | `docs/brand/icons/` |
| T1.9 | `services/seats.service.ts` (`getSeatMap`) | `frontend/src/services/` |
| T1.10 | `SeatMapView`, `AircraftSeatGrid`, `SeatButton` y `SeatLegend` con tokens; skeleton, error y botón de volver | `frontend/src/views/seats/` |

### Pruebas primero (rojo)
- **shared:** valores exactos de `SeatClass` y `SeatStatus`; `expectTypeOf` de `SeatDTO` y `FlightSeatMapDTO`.
- **service (unit):** un asiento BOOKED en PostgreSQL gana sobre cualquier bloqueo; un bloqueo vigente → LOCKED con el hash; un bloqueo vencido → AVAILABLE.
- **e2e:** 200 con el orden correcto y el resumen del vuelo; UUID inválido → 400; vuelo inexistente → 404; Redis caído → 503.
- **seed e2e:** idempotente; el número de BOOKED por vuelo coincide con el patrón.
- **RTL:** las columnas A B C y D E F quedan separadas por un pasillo; Business muestra su recargo; la leyenda tiene 4 estados; BOOKED está deshabilitado; LOCKED por otra sesión muestra el candado.
- **Playwright:** `seat-map.spec.ts` abre el mapa de un vuelo del seed y verifica la leyenda y un asiento BOOKED.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `curl -s localhost:3000/api/flights/{id}/seats \| jq '.seats \| length'` | 120 |
| `curl -i …/seats` con UUID inválido o un vuelo que no existe | 400 / 404 |
| `EXPLAIN` de la consulta del mapa | usa el índice único `(flight_id, seat_number)` o el de la FK |
| Navegador | captura del mapa con leyenda, Business y asientos BOOKED |

### Checklist de completitud S1 — ✅ completada (2026-12-13)
- [x] Contratos de `shared` creados y usados por el backend y el frontend
- [x] Seed con BOOKED determinista; pruebas de HU1 ajustadas y en verde
- [x] `GET /seats` con estado efectivo, `lockedBy` hasheado y códigos 400, 404 y 503
- [x] Íconos de asiento y candado en SVG dentro del kit, documentados
- [x] Mapa con pasillo, Business diferenciado y leyenda permanente, sin hex quemados
- [x] Playwright del mapa en verde y captura en el navegador real
- [x] Gate común superado
- [x] Reporte S1, commit y push

---

## S2: Selector de pasajeros y navegación desde HU1
**Objetivo:** elegir de 1 a 6 pasajeros en la búsqueda, ver solo los vuelos con cupo suficiente (Q16) y abrir el mapa del vuelo elegido.
**Demostrable:** con 4 pasajeros el vuelo casi lleno del seed (4 libres) aparece y con 5 desaparece de los resultados; "Seleccionar" abre `/flights/{id}/seats?passengers=N`.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T2.1 | `passengers` en `FlightSearchQuery` (`shared`) y en `SearchFlightsQueryDto`: entero estricto de 1 a 6, 1 por defecto | `shared/`, `backend/src/flights/dto/` |
| T2.2 | `FlightsService.search` excluye los vuelos con `availableSeats < passengers` (Q16) | `backend/src/flights/` |
| T2.3 | Stepper `-` / N / `+` con el ícono de pasajero en `SearchBar`, junto a las fechas | `views/flights/components/` |
| T2.4 | "Seleccionar" (en ida o en vuelta) navega a la ruta del mapa con `passengers`; se retira el toast A7 | `FlightsView`, `FlightCard` |
| T2.5 | Íconos SVG de pasajero, equipaje y swap (alineados a `docs/brand/`); el stepper usa el de pasajero y el botón swap de `SearchBar` el de swap | `docs/brand/icons/`, `SearchBar` |
| T2.6 | SeatMapView lee `passengers` de la URL (A8) y muestra "0 de N" | `views/seats/` |

### Pruebas primero (rojo)
- **DTO:** `passengers` con los valores 0, 7, 1.5, `abc` y `1e0` → 400; sin el parámetro → 1.
- **e2e:** con un vuelo de `ALMOST_FULL_AVAILABLE_SEATS` (4) libres, como el del seed: con `passengers=4` aparece y con `passengers=5` se excluye (límite exacto).
- **RTL:** el stepper no baja de 1 ni pasa de 6; "Seleccionar" navega con el `flightId` y `passengers` correctos, tanto en la lista de ida como en la de vuelta.
- **Playwright:** buscar con 2 pasajeros → seleccionar → el mapa muestra "Asientos seleccionados: 0 de 2".

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `curl -i "…/api/flights?…&passengers=7"` | 400 con `errors[{ field: 'passengers' }]` |
| Navegador | captura del stepper y de la navegación al mapa |

### Checklist de completitud S2 — ✅ completada (2026-12-13), correcciones C1 a C3 cerradas (ver `reports/slice-02-report.md`, sección 6.1)
- [x] `passengers` validado de forma estricta (1 a 6) en la API, con 1 por defecto
- [x] Vuelos sin cupo suficiente excluidos en el backend (desviación Q16 documentada)
- [x] Stepper integrado en la barra de búsqueda, con ícono y límites
- [x] Navegación por `flightId` individual desde ONE_WAY y ROUND_TRIP
- [x] Íconos de pasajero, equipaje y swap en el kit y consumidos por el frontend (el uso del ícono de equipaje en la UI queda diferido a HU3; ver C1)
- [x] Playwright del flujo en verde, con captura
- [x] Gate común superado
- [x] Reporte S2, commit y push

---

## S3: Bloqueo atómico multi-asiento
**Objetivo:** al hacer clic, bloquear hasta N asientos por sesión con un TTL de 5 minutos, de forma atómica y con el tope del servidor.
**Demostrable:** con 2 pasajeros, bloquear 2 asientos (coral, con la marca de verificación) y ver el progreso "2 de 2", el total en COP y "Continuar" habilitado; un tercer clic se rechaza con 409.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T3.0 | Antes de las demás tareas: corrección menor C4 heredada de S2. El selector de pasajeros a 1366 px en ida y vuelta queda equilibrado (ver `reports/slice-02-report.md`, sección 6.2) | `views/flights/components/` |
| T3.1 | `LockSeatRequest` y el helper `hashSessionId` en `shared` (Q2) | `shared/src/` |
| T3.2 | Script Lua de adquisición (Q4, Q9) y `SeatLockPort.acquireLock` / `getSessionLocks`, con `SEAT_LOCK_TTL_SECONDS` (A5) | `seats/adapters/`, `seats/ports/` |
| T3.3 | `LockSeatDto` (`sessionId` UUID v4, `maxSeats` opcional de 1 a 6; `whitelist`) | `seats/dto/` |
| T3.4 | `SeatsService.lock`: asiento de otro vuelo → 404; vuelo CANCELLED o SOLD_OUT → 409; asiento BOOKED → 409; tope alcanzado → 409; colisión con otra sesión → 409; emite `seat.locked` en el bus interno | `seats/seats.service.ts` |
| T3.5 | `POST /api/flights/:flightId/seats/:seatId/lock` con el throttle de Q11 | `seats/seats.controller.ts` |
| T3.6 | CORS con `POST`, `DELETE` y el header `x-session-id` | `backend/src/app.factory.ts` |
| T3.7 | `useSessionId` (UUID v4 en `sessionStorage`) y su hash | `frontend/src/hooks/` |
| T3.8 | `SeatButton` interactivo (deshabilitado mientras la petición está en vuelo); toast "Este asiento acaba de ser seleccionado por otro pasajero" ante un 409 | `views/seats/components/` |
| T3.9 | `LockSummaryPanel`: "Asientos seleccionados: N de M", lista `3A — Business` con el precio en COP, total y "Continuar al pago" (Q8) | `views/seats/components/` |

### Pruebas primero (rojo)
- **Concurrencia (e2e, Redis real):** 10 POST simultáneos con `sessionId` distintos sobre el mismo asiento → exactamente 1 recibe 200 y 9 reciben 409.
- **Límite:** con `maxSeats=N`, el asiento N+1 recibe 409; sin `maxSeats` o con `maxSeats=6`, el 7.º recibe 409; con `maxSeats=99` → 400.
- **Tope atómico:** 6 POST simultáneos de la misma sesión con `maxSeats=2` → exactamente 2 reciben 200.
- **Idempotencia:** volver a pedir un asiento propio → 200 con el mismo `lockExpiresAt` (Q9).
- **Reglas:** vuelo CANCELLED o SOLD_OUT → 409; asiento BOOKED → 409; `seatId` de otro vuelo → 404; propiedades extra o UUID inválidos → 400; Redis caído → 503.
- **CORS e2e:** el preflight de POST con `x-session-id` desde el origen permitido recibe los headers de CORS; desde otro origen no los recibe.
- **RTL:** el asiento se deshabilita durante la petición; un 409 muestra el toast y deja el asiento como bloqueado por otro; "Continuar" se habilita solo con N de N; el total se calcula correctamente.
- **Playwright:** bloquear 2 de 2 → "Continuar" queda habilitado; F5 → los asientos siguen como "míos".

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `redis-cli --scan --pattern 'lock:flight:*'` + `TTL` | llaves con TTL ≤ 300 y valor JSON |
| `redis-cli SMEMBERS session_locks:{f}:{s}` / `ZRANGE locks:expirations 0 -1 WITHSCORES` | índices consistentes |
| Navegador | capturas de "2 de 2", del 409 y del estado tras F5 |

### Checklist de completitud S3 — ✅ completada (2026-12-13, ver `reports/slice-03-report.md`; C4 cerrada en `fcbf12a`; desviaciones aprobadas en su sección 6.1)
- [x] Lua atómico: SET NX EX, tope por sesión, índices; idempotente sin renovar el TTL
- [x] Prueba de concurrencia 10 → 1×200 / 9×409 en verde contra Redis real
- [x] Tope N+1 y 7.º → 409, verificado también en concurrencia
- [x] Validaciones 400, 404, 409 y 503 cubiertas
- [x] CORS con POST, DELETE y `x-session-id`, solo desde el origen autorizado
- [x] `sessionId` por pestaña y `lockedBy` hasheado (Q2)
- [x] Panel con progreso, lista, total y "Continuar" condicionado
- [x] Playwright de bloqueo y recarga en verde, con capturas
- [x] Gate común superado
- [x] Reporte S3, commit y push

---

## S4: Liberación manual con control de propiedad
**Objetivo:** liberar un asiento propio con un clic o con el botón ×, o liberar todos; nunca liberar uno ajeno.
**Demostrable:** liberar 1 de 2 asientos (vuelve a "1 de 2") y luego "Liberar todos" (vuelve a "0 de 2").

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T4.1 | Respuesta de liberación en `shared` (`{ flightId, seatId, status: 'AVAILABLE' }`) | `shared/src/types.ts` |
| T4.2 | Script Lua de liberación: GET, compara el `sessionId`, DEL condicional, SREM y ZREM. Devuelve `RELEASED`, `NOT_OWNER` o `NOT_FOUND` | `seats/adapters/` |
| T4.3 | `SeatsService.release` → 200, 403 o 404; emite `seat.released` (MANUAL) | `seats/seats.service.ts` |
| T4.4 | `DELETE /…/lock` con el header `x-session-id` validado como UUID v4 | `seats/seats.controller.ts`, `seats/dto/` |
| T4.5 | Clic sobre un asiento propio, botón × en el panel y "Liberar todos" (Q5) | `views/seats/` |

### Pruebas primero (rojo)
- **e2e:** el dueño → 200, el asiento queda AVAILABLE y los índices se limpian; otra sesión → 403 y el bloqueo sigue intacto; sin bloqueo → 404; header ausente o inválido → 400; Redis caído → 503.
- **Carrera:** DELETE del dueño en paralelo con POST de otra sesión → el estado final es consistente: el asiento queda libre o bloqueado por la otra sesión, nunca con índices huérfanos.
- **RTL:** × libera ese asiento; "Liberar todos" con un fallo parcial deja el asiento fallido como "mío" y muestra un toast.
- **Playwright:** bloquear 2, liberar 1 y luego todos.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `curl -X DELETE -H 'x-session-id: <otra>' …` | 403 |
| `redis-cli` después de liberar | sin la llave del asiento, ni el miembro en `session_locks` ni en `locks:expirations` |

### Checklist de completitud S4 — ✅ completada (2026-12-13, ver `reports/slice-04-report.md`; checklist aprobado con las discrepancias 1 a 10; desviaciones 1 a 8 y deuda aprobadas en su sección 6.1)
- [x] Liberación atómica por Lua con verificación de propiedad
- [x] 403, 404, 400 y 503 cubiertos
- [x] Índices de Redis consistentes después de liberar
- [x] Clic, × y "Liberar todos" en la UI, con manejo de fallos parciales
- [x] Playwright en verde, con captura
- [x] Gate común superado
- [x] Reporte S4, commit y push

---

## S5: Sincronización en tiempo real
**Objetivo:** que todos los usuarios del mapa y de la lista de vuelos vean al instante los bloqueos y las liberaciones.
**Demostrable:** dos pestañas lado a lado; un bloqueo o una liberación en A se refleja en B con una transición, sin recargar.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T5.1 | Eventos en `shared/src/events.ts`: `flight.join`, `flight.leave`, `seat.locked` (la constante y su payload ya existen desde S3), `seat.released` (`MANUAL`, `EXPIRED`; la constante, `SeatReleaseReason` y su payload ya existen desde S4), `flight.availability_changed`, `flightRoom(id)` y sus payloads | `shared/src/` |
| T5.2 | Gateway: `flight.join` y `flight.leave` validan UUID v4 y responden con ack; los listeners del bus envían `seat.*` a `flight:{id}` y `availability_changed` a `flights:feed` | `backend/src/realtime/` |
| T5.3 | `flight.availability_changed` después de cada bloqueo o liberación (A1). **Aprobado en el checklist (D2):** lo emite `FlightAvailabilityListener` del módulo `flights`, que escucha `seat.locked` y `seat.released`, en lugar de `SeatsService` | `backend/src/flights/` |
| T5.4 | `useSeatMapSocket`: join en cada conexión, leave al desmontar, vuelve a consultar el mapa al reconectar | `frontend/src/hooks/` |
| T5.5 | Reducer del mapa: aplica `seat.locked` y `seat.released` de forma idempotente; transición con `useHighlight` | `views/seats/` |
| T5.6 | `flight.status_changed` CANCELLED con el mapa abierto: bloquea toda interacción y muestra un aviso con un botón para volver a la búsqueda | `views/seats/` |
| T5.7 | FlightsView aplica `availability_changed`: actualiza el cupo y oculta el vuelo si baja de `passengers` (Q16) | `views/flights/` |

### Pruebas primero (rojo)
- **shared:** los nombres exactos de los eventos.
- **e2e gateway (2 clientes socket.io reales):** solo los miembros de la sala `flight:{id}` reciben `seat.locked` y `seat.released`; un join con un id inválido se rechaza y no entra a la sala; `availability_changed` llega a `flights:feed` con el valor correcto.
- **Hook:** vuelve a unirse a la sala y a consultar el mapa al reconectar (con `fakeSocket`).
- **RTL:** un evento de otra sesión actualiza el asiento con la transición; un vuelo CANCELLED desactiva el mapa; FlightsView oculta un vuelo que se queda sin cupo.
- **Playwright (2 contextos):** A bloquea 2 asientos → B los ve bloqueados; A libera 1 → B lo ve disponible.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| Playwright de 2 contextos | en verde, con capturas de A y B |
| Manual: detener el backend 5 s y volver a levantarlo | el mapa se reconcilia |

### Checklist de completitud S5 — ✅ completada (2026-12-13, ver `reports/slice-05-report.md`; checklist aprobado con las propuestas D1 a D10; desviaciones 1 a 7, corrección de la nota de S2 y deuda aprobadas en su sección 6.1)
- [x] Salas `flight:{id}` con join y leave validados
- [x] `seat.locked`, `seat.released` y `flight.availability_changed` propagados a quien corresponde
- [x] Reconciliación al reconectar
- [x] Transición visible y aviso de vuelo cancelado
- [x] Lista de HU1 actualizada en vivo (regla Q16)
- [x] Prueba con 2 contextos en verde, con evidencia
- [x] Gate común superado
- [x] Reporte S5, commit y push

---

## S6: Expiración automática y contador regresivo
**Objetivo:** que los bloqueos vencidos se liberen solos y que el usuario vea en vivo cuánto tiempo le queda.
**Demostrable:** con un TTL corto, el contador llega a 00:00 (en rojo durante el último minuto) y el asiento vuelve a estar disponible en ambas pestañas.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T6.1 | `SeatLockPort.claimExpiredLocks(limit)` con script Lua atómico (`TIME`, `ZRANGEBYSCORE`, `PTTL`, `ZREM`, `SREM` y `HDEL` vía `locks:holders`). **Aprobado en el checklist (D1, D2):** en vez de `@nestjs/schedule` y `getExpiredLocks` separado | `seats/ports/`, `seats/adapters/` |
| T6.2 | `SeatLockExpirationWorker` con `setInterval` desde `SEAT_LOCK_SWEEP_INTERVAL_MS` (defecto 5000 ms, D3), resiliente a caídas de Redis (D4) y cierre limpio en `onModuleDestroy`; emite `seat.released` EXPIRED (D5; `FlightAvailabilityListener` de S5 emite `availability_changed`) | `seats/workers/` |
| T6.3 | `LockCountdown` (MM:SS) que toma el `lockExpiresAt` más próximo; rojo con menos de 60 s; corrige el desfase de reloj con el header `Date` de la respuesta | `views/seats/components/` |
| T6.4 | Vencimiento local al llegar a 00:00 y reconciliación con el evento (Q10) | `views/seats/` |

### Pruebas primero (rojo)
- **Worker (unit):** solo reclama los bloqueos vencidos; si otra sesión volvió a bloquear el asiento, no emite el evento; si dos barridos corren en paralelo, el evento se emite una sola vez.
- **e2e:** con `SEAT_LOCK_TTL_SECONDS=2`, tras un barrido real (≤ 7 s) se emite `seat.released` EXPIRED y otra sesión puede bloquear el asiento.
- **RTL (fake timers):** el formato MM:SS; el rojo por debajo de 1 minuto; nunca muestra tiempo negativo; un reloj local adelantado o atrasado no altera el tiempo restante.
- **Playwright:** con TTL corto, el asiento vuelve a disponible en el otro contexto.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `redis-cli ZRANGE locks:expirations 0 -1` después del barrido | sin miembros vencidos |
| Navegador | captura del contador en rojo y del asiento liberado |

### Checklist de completitud S6 — ✅ completada (2026-12-13, ver `reports/slice-06-report.md`; checklist aprobado con las propuestas D1 a D8; desviaciones 1 a 6 y correcciones del gate aprobadas en su sección 6.1)
- [x] Worker cada 5 s (configurable vía `SEAT_LOCK_SWEEP_INTERVAL_MS`), sin `KEYS *`, idempotente ante carreras
- [x] `seat.released` EXPIRED y `availability_changed` emitidos
- [x] Contador sincronizado con el servidor, rojo con menos de 1 minuto, sin valores negativos
- [x] Vencimiento local y reconciliación
- [x] TTL configurable probado de punta a punta
- [x] Gate común superado
- [x] Reporte S6, commit y push

---

## S7: Pulido UX/UI, E2E y Definition of Done
**Objetivo:** cerrar la UX y la marca, automatizar el escenario de dos pestañas y demostrar el DoD con evidencia.

### Tareas
| ID | Tarea | Ruta principal |
|---|---|---|
| T7.1 | Responsive a 640 px (dos ventanas lado a lado en 1280 px); foco visible; `aria-label` por asiento ("3A, Business, disponible"); desde S3, el panel "Tu selección" no puede quedar debajo de las 20 filas en pantallas angostas (panel fijo abajo o resumen compacto) | `views/seats/` |
| T7.2 | Revisión de pixel perfection con capturas en ambas vistas, con la leyenda y los colores del spec §5; **prioridad aprobada en S3:** el *hover* de un asiento disponible debe diferenciarse del relleno Durazno de "bloqueado por otro" | `frontend/src/` |
| T7.3 | Playwright completo: pasajeros → mapa → bloqueo multi-asiento → sincronización en 2 contextos → liberación → expiración; axe sin violaciones serias, **aprobado en S4:** también sobre el panel "Tu selección" con asientos propios (`×` y "Liberar todos") | `frontend/e2e/` |
| T7.4 | Verificaciones estáticas: `check:hex`, sin `dangerouslySetInnerHTML`, sin SQL concatenado | scripts |
| T7.5 | Stack desde cero: `docker compose down -v && docker compose up --build` + migraciones + seed | raíz |
| T7.6 | Documentación: `docs/architecture.md` (módulo seats, llaves de Redis, Lua, worker, salas), README (demo de dos pestañas), `docs/ia.md` | `docs/`, raíz |
| T7.7 | Matriz del DoD del spec punto por punto con evidencia | `reports/slice-07-report.md` |

### Pruebas primero (rojo)
- Las especificaciones de Playwright de T7.3 y las aserciones de accesibilidad se escriben antes de los ajustes de UI.

### Verificación objetiva
| Comando | Resultado esperado |
|---|---|
| `npm run test:e2e -w frontend` | todas en verde, con trazas y capturas |
| Docker desde cero | stack sano y demo funcional |
| Gate común | en verde |

### Checklist de completitud S7 = DoD del spec — ✅ completada y cerrada (2026-12-13, ver `reports/slice-07-report.md`; checklist aprobado con D1 a D8 y desviación 1 aprobada en su sección 6.1)
- [x] Íconos de equipaje, swap, asiento y candado en `docs/brand/` y consumidos por el frontend (excepción aprobada: el de equipaje existe en `docs/brand/`, pero su uso en la UI queda diferido a HU3; `seat.svg` renderizado junto al título de `SeatMapView`)
- [x] Selector de pasajeros (1 a 6) con validación de cupo y navegación por `flightId`
- [x] Mapa interactivo con la marca, multi-asiento, panel inferior `sticky` en `< lg`, *hover* diferenciado con `sw-peach-soft`, contador sincronizado y "Continuar" condicionado
- [x] Bloqueo atómico, liberación con control de propiedad, worker TTL y WebSocket verificados en dos pestañas (Playwright integral + Chrome real contra stack Docker desde cero)
- [x] Pruebas unitarias, de concurrencia, e2e y accesibilidad (`axe` WCAG 2 A/AA con asientos propios en 1280/640 px) en verde; commits y comentarios en inglés
- [x] Documentación final (`architecture.md`, `README.md`, `ia.md`, `plan.md`) y reporte S7 con la matriz del DoD
- [x] Commit y push en `feat/hu2-seat-map-locking` (el PR lo abre manualmente la persona responsable del repositorio)

---

## 4. Deuda técnica conocida desde el plan
| Deuda | Origen | Severidad |
|---|---|---|
| El ícono de equipaje (`docs/brand/icons/luggage.svg`) existe pero la UI no lo usa: su uso queda diferido a HU3, cuando el equipaje adicional se modele en la reserva y en el cálculo del pago. Es una excepción al DoD del spec ("íconos consumidos por el frontend") | S2, C1 | Baja |
| `countActiveLocks` y `getFlightLocks` usan SCAN por vuelo: O(llaves del keyspace), aceptable a escala de demo | Q1 | Baja |
| El `sessionId` es un secreto portador en `sessionStorage` sin autenticación: si alguien lo roba con XSS, puede liberar los asientos de esa sesión | Q2 | Media (no hay usuarios autenticados en el alcance) |
| Q16 se desvía del spec: los vuelos sin cupo se ocultan en vez de mostrarse con alerta | Q16 | Baja |
| No hay control de orden de eventos (heredado de HU1); en S5 también afecta a `flight.availability_changed`, que se calcula de forma asíncrona | HU1 S4 | Baja |
| Un evento que llega mientras el `GET /seats` inicial está en vuelo se descarta (D9, aprobada como deuda) | S5 | Baja |
| PATCH del simulador sin autenticación (heredado de HU1) | HU1 Q5 | Alta en producción, aceptable en la demo |

## 5. Verificación de este entregable (documentación)
- Archivos nuevos: `docs/seat_map_locking/plan.md`, `reports/_TEMPLATE.md` y `reports/evidence/`.
- `spec.md` sin cambios; ningún archivo de código creado.
- Los 8 checklists quedan en estado "⏳ pendiente de aprobación".
