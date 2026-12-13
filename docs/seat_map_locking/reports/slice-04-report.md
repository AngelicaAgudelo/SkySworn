# Reporte técnico — S4 Liberación manual con control de propiedad

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu2-seat-map-locking` / backend `58d1e25`, frontend `603548c`, prueba adicional `6b12af8`; documentación en el commit siguiente |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 (con las discrepancias 1 a 10 tal como se propusieron); desviaciones y deuda aprobadas y S4 cerrada el mismo día (sección 6.1) |

## 1. Resumen
- **`DELETE /api/flights/:flightId/seats/:seatId/lock`** con el header `x-session-id` (UUID v4):
  - **200** `{ flightId, seatId, status: 'AVAILABLE' }` si la sesión es la dueña.
  - **403** si el bloqueo es de otra sesión; el bloqueo y sus índices quedan intactos.
  - **404** si no hay bloqueo vigente: vuelo o asiento inexistente, asiento de otro vuelo, bloqueo vencido o nunca creado. Lo decide Redis sin consultar PostgreSQL (discrepancia 4).
  - **400** si el header falta o no es UUID v4, o si los UUID de la ruta son inválidos.
  - **503** *fail-closed*, sin detalles, si Redis falla.
- **Un script Lua atómico:**
  - Lee la llave y compara el `sessionId`.
  - Solo si coincide, hace `DEL` de la llave, `SREM` en `session_locks` y `ZREM` en `locks:expirations`.
  - `NOT_FOUND` no toca nada: el miembro de `locks:expirations` de un bloqueo recién vencido le corresponde al worker de S6 (A3, discrepancia 5).
- **Evento interno:** `seat.released` con `reason: 'MANUAL'`, una sola vez por liberación real. Queda listo para que S5 lo envíe por socket.
- **Límite de peticiones:** el DELETE usa el mismo `@RouteThrottle('seatLock')` que el POST (Q11).
- **Frontend:**
  - Se puede liberar de tres formas: con un clic sobre un asiento propio, con el `×` de cada fila de "Tu selección" o con "Liberar todos" (un DELETE por asiento en paralelo con `Promise.allSettled`, Q5).
  - Mientras la petición está en vuelo, el asiento y su `×` quedan deshabilitados (`aria-busy`), y "Liberar todos" y "Continuar al pago" esperan.
  - Un 403 o 404 recarga el mapa sin skeleton.
  - Un 503 o un fallo de red deja el asiento como "mío" y muestra un toast.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| shared | `src/types.ts`, `src/events.ts` | `ReleaseSeatResponse` (T4.1); `SEAT_RELEASED`, `SeatReleaseReason` (`MANUAL`, `EXPIRED`) y `SeatReleasedPayload` (discrepancia 1) |
| backend | `seats/adapters/seat-lock.scripts.ts` | `RELEASE_LOCK_SCRIPT` (T4.2) |
| backend | `seats/ports/seat-lock.port.ts`, `adapters/redis-seat-lock.adapter.ts` | `releaseLock` → `RELEASED` / `NOT_OWNER` / `NOT_FOUND`, registrado con `defineCommand`; cualquier fallo de Redis → `SeatLockUnavailableError` (discrepancia 2) |
| backend | `seats/seats.service.ts` | `release`: 200 / 403 / 404 y `seat.released` (MANUAL) (T4.3) |
| backend | `seats/seats.controller.ts`, `common/http/request-header.decorator.ts` | `DELETE :seatId/lock` con `@RequestHeader('x-session-id', parseUuidV4('x-session-id'))` y `@RouteThrottle('seatLock')` (T4.4; ver desviación 2) |
| backend | `flights/flights.service.spec.ts` | El mock de `SeatLockPort` incluye `releaseLock` |
| frontend | `services/api.client.ts`, `services/seats.service.ts` | `apiRequest` acepta `DELETE` y headers adicionales; `releaseSeat` (discrepancia 6) |
| frontend | `views/seats/SeatMapView.tsx` | Clic sobre un asiento propio = liberar; `releaseSeats` con `Promise.allSettled`; peticiones en vuelo guardadas por asiento como `lock` o `release` (T4.5, discrepancias 7 y 8) |
| frontend | `views/seats/components/LockSummaryPanel.tsx` | `×` por fila ("Liberar asiento 2A"), "Liberar todos" debajo de la lista y "Continuar" deshabilitado mientras haya liberaciones en vuelo |
| e2e | `backend/test/seats-release.e2e-spec.ts`, `seat-lock.adapter.e2e-spec.ts`, `seats-lock-throttle.e2e-spec.ts`; `frontend/e2e/seat-lock.spec.ts` | Ver la sección 3 |

## 3. Pruebas
| Prueba | Tipo | Rojo | Verde |
|---|---|---|---|
| `ReleaseSeatResponse`, `SeatReleaseReason` (congelado, `MANUAL` y `EXPIRED`), `SEAT_RELEASED` y su payload | unit (shared) | `10-shared-red.txt` | `11-shared-green.txt` |
| `SeatsService.release`: 200 con el cuerpo del contrato, sin leer PostgreSQL, evento MANUAL una vez, 403 y 404 sin evento, 503 sin evento | unit | `12-backend-unit-red.txt` | `14-backend-unit-green.txt` |
| `parseUuidV4` con un valor ausente o vacío (el header que no llega) → 400 con el formato de campo | unit | pasó sin cambios: solo deja fijado el comportamiento (desviación 6) | `14-…` |
| Adaptador contra Redis real:<br>• `RELEASED` borra la llave, su miembro en el set y su miembro en el sorted set, y no toca otro asiento de la sesión<br>• el set vacío desaparece<br>• `NOT_OWNER` deja intactos el valor, el TTL, el set del dueño y el score<br>• `NOT_FOUND` sin bloqueo<br>• un bloqueo vencido conserva su miembro en `locks:expirations` (A3)<br>• otra sesión bloquea justo después<br>• dos liberaciones simultáneas → `RELEASED` + `NOT_FOUND`<br>• Redis inalcanzable | integración | `13-backend-e2e-red.txt` | `15-backend-e2e-green.txt` |
| Endpoint:<br>• dueño → 200, el asiento sale AVAILABLE en `GET /seats` y los índices quedan limpios (otro asiento de la sesión sigue bloqueado)<br>• evento MANUAL una vez; el segundo DELETE → 404 sin evento<br>• otra sesión → 403 sin filtrar el `sessionId` del dueño, con el bloqueo y el mapa intactos<br>• liberar en un vuelo cancelado después de bloquear → 200<br>• 404: nunca bloqueado, asiento de otro vuelo (su bloqueo sigue intacto), vuelo o asiento inexistente<br>• 400: header ausente, no UUID o UUID v1 (el bloqueo sigue intacto), `flightId` o `seatId` inválido<br>• Redis caído → 503 sin detalles | e2e | `13-…` | `15-…` |
| **Carreras:**<br>• DELETE del dueño ∥ POST de otra sesión, en 20 rondas: el DELETE siempre es 200; si el POST gana, el asiento, el set y el score son de la otra sesión; si pierde, no queda nada; el set del dueño nunca conserva el asiento<br>• dos DELETE simultáneos del dueño → exactamente un 200 y un 404, y un solo evento | e2e | `13-…` | `15-…` |
| Con `SEAT_LOCK_THROTTLE_LIMIT=2`, el tercer DELETE recibe 429 | e2e | `13-…` | `15-…` |
| `apiRequest` con headers y sin body; `releaseSeat` (DELETE, `x-session-id`, ids codificados) | unit | `16-frontend-red.txt` | `17-frontend-green.txt` |
| `SeatMapView`:<br>• clic sobre un asiento propio → DELETE con la sesión; el asiento y su `×` quedan deshabilitados mientras tanto<br>• el segundo clic no envía nada<br>• el `×` libera solo ese asiento<br>• liberar abre cupo para otro asiento<br>• "Liberar todos" envía 3 DELETE en paralelo y se deshabilita mientras tanto<br>• fallo parcial (503) → ese asiento sigue como mío y el toast lo nombra; con varios fallos, "No pudimos liberar los asientos 1A y 2B"<br>• 503 en un solo asiento → lo conserva<br>• 404 y 403 → motivo + mapa recargado sin skeleton<br>• si la recarga falla, el mapa actual se queda<br>• sin asientos propios no aparece "Liberar todos"<br>• "Continuar" espera a la liberación | RTL | `16-…` | `17-…`, `34-test-cov.txt` |
| Bloquear 2, liberar con `×` ("1 de 2"), liberar con un clic ("0 de 2"), bloquear 2 y "Liberar todos" ("0 de 2", sin el botón) y F5 → nada propio | Playwright | `18-playwright-red.txt` (desviación 5) | `19-playwright-green.txt` (23 en verde) |

**Totales (`34-test-cov.txt`):** shared 72, backend 353 (188 unit + 165 e2e), frontend 207, Playwright 23.

**Cobertura (líneas):**
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` (+ `dto`, `ports`) | 100 | ≥ 80 % |
| `backend/src/seats/adapters` | 97,5 | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |

Las dos líneas sin cubrir de `seats/adapters` son las guardas de "respuesta inesperada del script" (adquisición y liberación). No se pueden alcanzar sin cambiar los scripts.

## 4. Evidencias
Todas están en `reports/evidence/s4/`.

| Comando / acción | Resultado | Archivo |
|---|---|---|
| `curl` + `redis-cli` sobre el API de desarrollo (3001) y Redis de desarrollo | POST de A → 200 y las 3 estructuras escritas; DELETE de B → **403** con la llave intacta; sin header → 400; DELETE de A → 200; **después de liberar: `EXISTS` de la llave 0, `EXISTS` del set de la sesión 0, `ZSCORE` vacío**; DELETE repetido → 404; `GET /seats` → AVAILABLE con `lockedBy` nulo | `22-curl-redis-release.txt` |
| Playwright | captura de "1 de 2" después del `×` y de "0 de 2" después de "Liberar todos" | `20-…`, `21-…` |
| Chrome real (API 3001 y Vite 5174 propios, ya detenidos): 3 de 3 | lista con `×`, "Liberar todos" debajo y total $ 1.263.600 | `23-browser-3-of-3.jpg` |
| Chrome real: `×` en 1C y clic sobre 1B | "1 de 3", solo 2A en la lista | `24-browser-after-x-and-click.jpg` |
| Chrome real: el bloqueo de 1B se pasó a otra sesión con `redis-cli SET … KEEPTTL` y se pulsó "Liberar todos" | 2A queda libre; 1B recibe 403 y, al recargar el mapa, sale "bloqueado por otro pasajero"; "0 de 3". Peticiones observadas: POST 200 y DELETE 200; sin errores de consola. El bloqueo manipulado se borró después | `25-browser-release-all-403.jpg` |
| `npm run typecheck`, `npm run lint`, `check:hex` | 0 errores; 0 coincidencias | `30-…`, `31-…`, `32-…` |
| `git diff --stat dd27dbc -- spec.md` | vacío | `33-spec-diff.txt` |
| `npm run test:cov` | en verde | `34-test-cov.txt` |

## 5. Checklist de completitud
- [x] Liberación atómica por Lua con verificación de propiedad (`15`, `22`)
- [x] 403, 404, 400 y 503 cubiertos (`15`, `22`)
- [x] Índices de Redis consistentes después de liberar, también en las carreras (`15`, `22`)
- [x] Clic, × y "Liberar todos" en la UI, con manejo de fallos parciales (`17`, `23` a `25`)
- [x] Playwright en verde, con captura (`19` a `21`)
- [x] Gate común superado (`30` a `34`)
- [x] Reporte S4, commit y push

## 6. Desviaciones respecto al plan
Las discrepancias 1 a 10 del checklist se aprobaron antes de empezar y no se repiten aquí. Estas son las decisiones tomadas durante la implementación:

| # | Desviación | Justificación | Aprobada por |
|---|---|---|---|
| 1 | En "Liberar todos", el toast nombra solo los asientos que siguen siendo propios (503 o sin red). Los que reciben 403 o 404 no salen en el toast: se recarga el mapa y aparecen como libres o de otro. Al liberar un solo asiento, cualquier error muestra el motivo del servidor. | El usuario pidió soltarlo todo, y un asiento cuyo bloqueo ya no es suyo cumple ese objetivo. Decirle "no pudimos liberar 1B" cuando 1B ya no es suyo sería falso. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 2 | El header se valida con un decorador nuevo, `RequestHeader` (`common/http/`), y no con `@Headers()`. | `@Headers()` de Nest no acepta pipes (lo mostró el typecheck). El decorador reutiliza `parseUuidV4`, con el mismo formato de error que los parámetros de ruta. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 3 | "Liberar todos" va debajo de la lista, alineado a la derecha, y no junto al progreso. | En el panel de 320 px, la captura de Playwright mostró que "Asientos seleccionados: 1 de 2" y "Liberar todos" no cabían en una fila y los dos textos se partían en dos líneas (versión descartada, sin commit). | IA (regla de `~/AGENTS.md`: cuidar el detalle visual); **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 4 | "Continuar al pago" se deshabilita mientras hay una liberación en vuelo. | Evita continuar con N de N mientras uno de esos asientos se está soltando. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 5 | La spec de Playwright se escribió después de las pruebas RTL y de la implementación. Su rojo se obtuvo con los 4 archivos de la implementación apartados (`git stash`). | Es el mismo método que la desviación 9 de S3: un rojo real contra el producto sin la funcionalidad. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 6 | La prueba del pipe con el header ausente pasó desde el principio. | `ParseUUIDPipe` ya rechazaba `undefined`; la prueba deja fijado ese comportamiento. El rojo de la regla está en la e2e (`13`). | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 7 | La prueba RTL de S3 que lee el texto de cada fila del panel ahora espera el `×` al final (`'1A — Business$ 496.800×'`). | La fila incluye su control de liberación; el precio y la etiqueta no cambian. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 8 | Un valor de bloqueo que no es JSON válido responde `NOT_OWNER` (403), no `NOT_FOUND`. | La llave existe y no se puede demostrar que sea del que la pide. Borrarla o responder 404 dejaría liberar algo de dueño desconocido. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |

### 6.1 Cierre de S4 (2026-12-13)
La persona responsable del repositorio aprobó las desviaciones 1 a 8 y la deuda de la sección 7, y **dio por cerrada S4** sin pendientes. Cubrir con axe el panel "Tu selección" con asientos propios (`×` y "Liberar todos") pasa a S7 (T7.3).

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| La carrera DELETE ∥ POST verifica los invariantes en cada ronda, pero no obliga a que se den los dos órdenes (que gane el POST o que pierda), ni se midió cuántas veces ocurre cada uno | Baja | — |
| Hasta S5, una segunda pestaña no ve las liberaciones de la primera hasta que hace clic o recarga | — | S5 |
| La prueba de axe solo recorre el mapa sin asientos propios; el panel con `×` y "Liberar todos" no pasa por axe | Baja | S7 (T7.3, aprobada) |
| Heredadas de S3 (panel lejos en pantallas angostas y *hover* Durazno) | Media / Baja | S7 (T7.1, T7.2) |

## 8. Riesgos y siguientes pasos
- La verificación en el navegador usó un API (3001) y un Vite (5174) propios sobre la base de desarrollo, ya detenidos. En Redis de desarrollo no queda ninguna llave del vuelo SK051-1218.
- Siguiente etapa: **S5, sincronización en tiempo real.** Consumirá `SEAT_LOCKED` y `SEAT_RELEASED` del bus interno, ya emitidos.
