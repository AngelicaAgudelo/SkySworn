# Reporte técnico — S3 Bloqueo atómico multi-asiento

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu2-seat-map-locking` / C4 `fcbf12a`, corrección de Redis `af899d2`, backend `96a9de1`, frontend `3805cdd`, documentación `bed9acc`; cierre en el commit siguiente |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 (incluye las discrepancias 2 a 8 y C4 centrado) |

## 1. Resumen
- **C4 (heredada de S2):** el ícono, `−`, N y `+` quedan centrados dentro del recuadro de pasajeros; el recuadro sigue alineado con la grilla.
- **`POST /api/flights/:flightId/seats/:seatId/lock`:** responde **200** (no 201) con el `SeatDTO` en estado LOCKED y `lockedBy` hasheado.
  - Un solo **script Lua**, atómico, hace todo en este orden:
    1. Devuelve el bloqueo vigente si la sesión ya tiene ese asiento (sin renovar el TTL, Q9) y `TAKEN` si lo tiene otra sesión.
    2. Limpia de `session_locks` los asientos vencidos o ajenos.
    3. Aplica el tope y luego `SET NX EX`, `SADD` + `EXPIRE` y `ZADD` en `locks:expirations`.
  - `expiresAt` sale del reloj de Redis (`TIME`).
  - El tope es `min(maxSeats ?? 6, 6)` por sesión y vuelo.
  - Respuestas: 404 si el vuelo no existe o el asiento es de otro vuelo; 409 si el asiento está tomado o BOOKED, si se alcanzó el tope o si el vuelo está CANCELLED o SOLD_OUT; 503 *fail-closed* sin detalles si Redis falla.
  - Cada bloqueo nuevo emite `seat.locked` en el bus interno; S5 lo enviará por socket.
- **CORS** acepta `POST`, `DELETE` y el header `x-session-id`, solo desde el origen del frontend. La liberación (DELETE con Lua, 403 y 404) queda en S4, como decidiste.
- **Límite de peticiones:** `TEST_ENV` fija `SEAT_LOCK_THROTTLE_LIMIT=10000` para que las ráfagas reciban solo 200 o 409. Una prueba aparte, con límite 2, demuestra que la tercera petición recibe 429.
- **Frontend:**
  - `useSessionId` guarda un UUID v4 por pestaña en `sessionStorage` y calcula su hash.
  - El asiento se deshabilita mientras su petición está en vuelo.
  - Ante un 409 se muestra el motivo del servidor y se vuelve a pedir el mapa sin skeleton; el asiento queda como "bloqueado por otro".
  - `LockSummaryPanel` muestra "N de M", la lista `2A — Business` con el precio en COP, el total y "Continuar al pago", habilitado solo con N de N (toast Q8).
  - Al recargar (F5), los asientos siguen como "míos".

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| frontend | `views/flights/components/PassengerStepper.tsx` | C4: `justify-center` en el grupo de controles |
| shared | `src/types.ts`, `src/events.ts` | `LockSeatRequest` (T3.1). `SEAT_LOCKED` y `SeatLockedPayload` (ver desviación 1) |
| backend | `common/config/env.validation.ts`, `.env.example` | `SEAT_LOCK_TTL_SECONDS` (entero ≥ 1; 300 por defecto, A5) |
| backend | `seats/seat-lock.keys.ts` | `flightLockKeyPrefix` y `expirationMember` (`{flightId}:{seatId}`), con UUID obligatorio |
| backend | `seats/ports/seat-lock.port.ts` | `acquireLock` → `ACQUIRED` / `ALREADY_HELD` (con el bloqueo) / `TAKEN` / `LIMIT_REACHED`; `getSessionLocks` |
| backend | `seats/adapters/seat-lock.scripts.ts`, `redis-seat-lock.adapter.ts` | Script Lua de adquisición (T3.2) registrado con `defineCommand` (EVALSHA). `getSessionLocks` con SMEMBERS + MGET, sin los asientos vencidos ni los ajenos. Cualquier fallo de Redis → `SeatLockUnavailableError` |
| backend | `seats/dto/lock-seat.dto.ts` | `sessionId` UUID v4; `maxSeats` opcional, entero de 1 a 6 (reutiliza `IsPassengerCount`); propiedades extra → 400 (T3.3) |
| backend | `seats/seats.repository.ts`, `seats.service.ts` | `findFlightSeat` (el asiento se busca por `id` y `flight_id`). `SeatsService.lock` con las reglas de T3.4 y la emisión de `seat.locked` |
| backend | `seats/seats.controller.ts` | `POST :seatId/lock` con `@HttpCode(200)` y `@RouteThrottle('seatLock')` (T3.5) |
| backend | `app.factory.ts` | CORS con `POST`, `DELETE` y `x-session-id` (T3.6) |
| backend | `common/redis/redis.module.ts` | No vuelve a cerrar un cliente ya cerrado (desviación 5) |
| frontend | `hooks/useSessionId.ts`, `services/seats.service.ts` | `useSessionId` y `lockSeat` (T3.7) |
| frontend | `views/seats/SeatMapView.tsx`, `components/SeatButton.tsx`, `AircraftSeatGrid.tsx` | Clic para bloquear, `pendingSeatIds` (deshabilitado + `aria-busy`), toast y recarga del mapa ante un 409 (T3.8) |
| frontend | `views/seats/components/LockSummaryPanel.tsx` | Panel "Tu selección" (T3.9), junto al mapa en escritorio |
| e2e | `frontend/e2e/seat-lock.spec.ts`, `passengers.spec.ts` | 2 de 2 + F5, colisión en una segunda pestaña, centrado del stepper (C4) |

## 3. Pruebas
| Prueba | Tipo | Rojo | Verde |
|---|---|---|---|
| Centrado del stepper en solo ida y en ida y vuelta, a 625, 800 y 1366 px (diferencia ≤ 1 px entre los márgenes izquierdo y derecho) | Playwright | `00-c4-playwright-red.txt` (5 de 6 casos fuera: 415, 206 y 382 px) | `02-c4-playwright-green.txt` |
| `LockSeatRequest`, `SEAT_LOCKED` y `SeatLockedPayload` | unit (shared) | `10-shared-red.txt` | `15-shared-green.txt` |
| Configuración del TTL; llaves `expirationMember` y prefijo; DTO (12 casos inválidos); `SeatsService.lock` (16 casos: 404 ×2, 409 ×4, tope ×3, evento, idempotencia, 503) | unit | `11-backend-unit-red.txt` | `14-backend-unit-green.txt` |
| Adaptador contra Redis real: las 3 estructuras con el reloj de Redis, sin renovar el TTL, `TAKEN` sin tocar el bloqueo, tope, limpieza de asientos vencidos, 10 en paralelo → 1 `ACQUIRED`, `getSessionLocks`, Redis inalcanzable | integración | `12-backend-e2e-red.txt` | `13-backend-e2e-green.txt` |
| Endpoint: **10 sesiones a la vez sobre el mismo asiento → exactamente 1×200 y 9×409** (servidor HTTP real); **6 peticiones a la vez de una sesión con `maxSeats=2` → exactamente 2×200**; N+1 → 409; 7.º → 409 sin `maxSeats` y con 6; `maxSeats=99` → 400; el tope cuenta por vuelo; Q9 con el mismo `lockExpiresAt` y el mismo score; CANCELLED y SOLD_OUT → 409; DELAYED → 200; BOOKED → 409; asiento de otro vuelo → 404; UUID inválidos o propiedades extra → 400; Redis caído → 503 sin detalles; `seat.locked` una sola vez | e2e | `12-…` | `13-…` |
| CORS: preflight de POST y DELETE con `x-session-id` desde el origen permitido; nada desde otro origen | e2e | `12-…` (2 fallos) | `13-…` |
| Límite de peticiones: con `SEAT_LOCK_THROTTLE_LIMIT=2` la tercera petición recibe 429 | e2e | `12-…` | `13-…` |
| `useSessionId` (crea, conserva tras F5, reemplaza un valor manipulado, hash), `lockSeat` (POST, body, ids codificados) | RTL / unit | `16-frontend-red.txt` | `34-test-cov.txt` |
| `SeatMapView`: petición con la sesión y `maxSeats`; asiento deshabilitado mientras la petición está en vuelo; un segundo clic no envía nada; lista y total ($ 772.800); "Continuar" solo con N de N + toast Q8; con N de N no hay petición; 409 → toast y "bloqueado por otro" sin skeleton; otro 409 → motivo del servidor; 503 → el asiento sigue disponible; F5 → los asientos siguen como míos | RTL | `16-…` | `34-…` |
| 2 de 2 → "Continuar" habilitado → F5 → siguen como míos; segunda pestaña con un mapa viejo → toast de colisión y candado | Playwright | `17-playwright-red.txt` (ver desviación 9) | `18-playwright-green.txt` (22 en verde) |

**Totales (`34-test-cov.txt`):** shared 66, backend 322 (unit + e2e), frontend 191, Playwright 22.

**Cobertura:**
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` (+ `adapters`, `dto`, `ports`) | 100 / 98,55 / 100 / 100 | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |

La única línea sin cubrir de `seats/adapters` es la guarda de "respuesta inesperada del script": no se puede alcanzar sin cambiar el script.

## 4. Evidencias
Todas están en `reports/evidence/s3/`.

| Comando / acción | Resultado | Archivo |
|---|---|---|
| Playwright de C4, antes y después | 6 capturas de cada uno | `01-c4-before-*.png`, `03-c4-after-*.png` |
| `redis-cli --scan`, `GET`, `TTL`, `SMEMBERS`, `ZRANGE … WITHSCORES` sobre Redis de desarrollo, después de bloquear 2A y 3D en Chrome | 2 llaves con TTL 287–288 y valor JSON `{sessionId, expiresAt}`; el set de la sesión con los 2 asientos y TTL 286; los 2 miembros del sorted set con el score en ms | `22-redis-cli.txt` |
| `curl` con un tercer asiento y la misma sesión | `409 "Ya seleccionaste el máximo de 2 asientos para este vuelo"`; `maxSeats=99` → 400 | `23-curl-cap-409.txt` |
| Chrome real (API 3001 y Vite 5174 propios sobre la base de desarrollo; ya detenidos) | "2 de 2", $ 842.400, "Continuar" habilitado | `24-browser-2-of-2.jpg` |
| Chrome real: F5 + tercer clic | 2A y 3D siguen como míos; toast "Ya elegiste todos tus asientos" y ninguna petición | `25-browser-after-f5-third-click.jpg` |
| Chrome real: segunda pestaña con el mapa viejo, 3C bloqueado por otra sesión por `curl` | toast "Este asiento acaba de ser seleccionado por otro pasajero"; 3C con candado sin recargar; sin errores de consola en ninguna de las dos pestañas desde que se empezó a registrar (después de la carga) | `26-browser-409-collision.jpg` |
| Playwright | capturas de 2 de 2, después del F5 y del 409 | `19-…`, `20-…`, `21-…` |
| `npm run typecheck`, `npm run lint`, `check:hex` | 0 errores; 0 coincidencias | `30-typecheck.txt`, `31-lint.txt`, `32-check-hex.txt` |
| `git diff --stat 0222f71 -- spec.md` | vacío | `33-spec-diff.txt` |
| `npm run test:cov` | en verde | `34-test-cov.txt` |

## 5. Checklist de completitud
- [x] Lua atómico: SET NX EX, tope por sesión, índices; idempotente sin renovar el TTL (`13`, `22`)
- [x] Prueba de concurrencia 10 → 1×200 / 9×409 en verde contra Redis real (`13`)
- [x] Tope N+1 y 7.º → 409, verificado también en concurrencia (`13`, `23`)
- [x] Validaciones 400, 404, 409 y 503 cubiertas (`13`, `23`)
- [x] CORS con POST, DELETE y `x-session-id`, solo desde el origen autorizado (`13`)
- [x] `sessionId` por pestaña y `lockedBy` hasheado (Q2) (`34`, `26`)
- [x] Panel con progreso, lista, total y "Continuar" condicionado (`24`, `19`)
- [x] Playwright de bloqueo y recarga en verde, con capturas (`18` a `21`)
- [x] Gate común superado (`30` a `34`)
- [x] Reporte S3, commit y push

## 6. Desviaciones respecto al plan
| # | Desviación | Justificación | Aprobada por |
|---|---|---|---|
| 1 | `SEAT_LOCKED` y `SeatLockedPayload` se agregan a `shared` en S3; el plan los ubicaba en T5.1 (S5). Los demás eventos siguen en S5. | T3.4 exige emitir `seat.locked` en el bus interno; sin la constante compartida, el nombre quedaría repetido como texto. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 2 | El score de `locks:expirations` está en **milisegundos** Unix (el spec dice "timestamp Unix" sin unidad). | Coincide exactamente con el `expiresAt` en ISO con milisegundos (lo comprueba la e2e) y con lo que usará `ZRANGEBYSCORE` en el worker de S6. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 3 | `maxSeats: null` se rechaza con 400; solo la ausencia del campo equivale al tope de 6. | Validación estricta del spec §6: `null` no es un entero de 1 a 6. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 4 | Con N de N, el frontend no envía la petición y muestra "Ya elegiste todos tus asientos". Las peticiones en vuelo cuentan para ese límite. | Discrepancia 6 aprobada; el servidor sigue aplicando el tope (`23`). El texto evita "los 1 asientos". | Discrepancia aprobada; el texto, IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 5 | Corrección fuera del alcance (`af899d2`): `RedisLifecycle` no vuelve a cerrar un cliente ya cerrado. | Al agregar una e2e de "Redis caído", Jest avisó "did not exit". Causa medida con un script aislado: cerrar de nuevo un cliente ioredis en estado `end` deja el proceso vivo unos 2 s. Pasaba en cualquier archivo con Redis caído que corriera último; desde la corrección ninguno lo muestra. | IA (regla de `~/AGENTS.md`); **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 6 | "Asientos seleccionados: N de M" pasa del encabezado al panel "Tu selección", que va junto al mapa en escritorio y debajo en pantallas angostas. | T3.9 ubica el progreso en el panel; tenerlo en ambos lugares lo duplicaría. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 7 | El precio de cada asiento se redondea a pesos una vez (`Math.round(basePrice × priceModifier)`), y el total suma esos precios. | El COP no tiene centavos; así la suma de la lista coincide siempre con el total mostrado. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 8 | `getSessionLocks` (puerto y adaptador) existe y está probado, pero ningún flujo lo usa todavía. | El spec §7 lo incluye en la interfaz de `SeatLockPort`, y T3.2 lo pide. | Plan (T3.2) |
| 9 | La spec de Playwright se escribió después de las pruebas RTL y de la implementación del frontend. Su rojo se obtuvo corriéndola con la implementación apartada (`git stash` de los 4 archivos modificados). | Es un rojo real contra el producto sin la funcionalidad, no uno simulado. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 10 | La spec de bloqueo usa vuelos BOG → CLO, no el vuelo casi lleno de BOG → MDE. | Playwright comparte el Redis de pruebas y los bloqueos duran 5 minutos: bloquear el vuelo casi lleno rompería las specs que cuentan sus 4 asientos libres. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |

### 6.1 Cierre de S3 (2026-12-13)
La persona responsable del repositorio aprobó las desviaciones 1 a 7, 9 y 10 y **dio por cerrada S3**. La 8 ya estaba cubierta por el plan (T3.2). La 5 (corrección del cierre de Redis, `af899d2`) se aprobó después, el mismo día, así que S3 no deja pendientes. También se aprobó la deuda de la sección 7, que pasa a S7 con prioridad en diferenciar el *hover* de un asiento libre del color de "bloqueado por otro" (T7.2).

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| Hasta S5, una segunda pestaña no ve los bloqueos de la primera hasta que hace clic (409 + recarga del mapa) o recarga la página | — | S5 |
| En pantallas angostas el panel queda debajo de las 20 filas: "Continuar al pago" exige mucho desplazamiento | Media (UX) | S7 (T7.1: panel fijo abajo o resumen compacto; aprobada) |
| El *hover* de un asiento disponible es Durazno, igual que el relleno de "bloqueado por otro" (lo pide el spec §5); al pasar el mouse, un asiento libre puede confundirse con uno ajeno | Baja (UX) | S7 (T7.2, aprobada como prioritaria) |
| `iso8601` en Lua es una implementación propia del calendario (Redis no trae `os.date`) | Baja (cubierta por la e2e que compara el ISO con el score en ms) | — |

## 8. Riesgos y siguientes pasos
- La verificación en el navegador usó un API (3001) y un Vite (5174) propios sobre la base de desarrollo, ya detenidos. En Redis de desarrollo quedan 3 bloqueos de prueba (SK051-1215: 2A, 3D, 3C) que vencen solos a los 5 minutos.
- Siguiente etapa: **S4, liberación manual con control de propiedad.** Usará `sessionLocksKey`, `expirationMember` y el `x-session-id` que CORS ya permite.
