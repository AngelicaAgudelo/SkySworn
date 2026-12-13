# Reporte técnico — S6 Expiración automática y contador regresivo

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu2-seat-map-locking` / backend `7818746`, frontend `f1da4af`, ajuste de limpieza e2e `98f4f5d`; documentación en el commit siguiente |
| Autoría | AngelicaAgudelo + IA (Claude Code y Antigravity, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13, con las propuestas D1 a D8 tal como se plantearon; desviaciones 1 a 6 y correcciones del gate aprobadas y S6 cerrada el mismo día (sección 6.1) |

## 1. Resumen
- **Reclamo atómico en Redis (D1, D2):**
  - Se agregó el Hash `locks:holders` (campo `{flightId}:{seatId}`, valor `sessionId`), escrito en la adquisición y borrado en la liberación manual y en el worker, para que el worker sepa qué `session_locks:{flightId}:{sessionId}` limpiar cuando Redis ya eliminó la llave vencida.
  - `CLAIM_EXPIRED_LOCKS_SCRIPT` lee `TIME` de Redis en milisegundos, consulta `ZRANGEBYSCORE locks:expirations -inf nowMs LIMIT 0 limit` y revisa cada miembro con `PTTL`: solo si la llave ya no existe (`-2`) limpia `locks:expirations`, `session_locks` y `locks:holders` y lo devuelve como reclamado. Si la llave sigue viva (`> 0`), reajusta su score a `nowMs + ttl` para no bloquear el lote; dos barridos concurrentes nunca reclaman el mismo asiento.
- **Worker periódico resiliente (D3, D4, D5):**
  - `SeatLockExpirationWorker` corre con `setInterval` a partir de `SEAT_LOCK_SWEEP_INTERVAL_MS` (por defecto `5000` ms, validado entre `100` y `60000`, sin `@nestjs/schedule`), arranca en `onApplicationBootstrap` y detiene/espera el barrido en vuelo en `onModuleDestroy` para que Jest cierre sin *did not exit*.
  - Nunca solapa dos barridos; si Redis falla, no lanza excepción, emite un solo `warn` por racha de caída y un `log` al recuperarse.
  - Por cada bloqueo reclamado emite `seat.released` con `reason: 'EXPIRED'` en el Event Bus interno; el gateway (sala `flight:{flightId}`) y `FlightAvailabilityListener` (`flights:feed`) de S5 lo propagan sin cambios.
- **Reloj del servidor y contador regresivo (D6):**
  - CORS expone el header `Date` (`exposedHeaders: ['Date']`) solo al origen autorizado.
  - `serverClock.ts` aprende el desfase desde el header `Date` de cada respuesta de `apiRequest` intersectando intervalos válidos, para que un reloj local adelantado o atrasado no altere el tiempo restante.
  - `LockCountdown` muestra `MM:SS` del `lockExpiresAt` propio más próximo en *"Tu selección"*, cambia a rojo (`text-sw-red`, `data-urgent="true"`) por debajo de 60 s y nunca muestra valores negativos.
- **Vencimiento local y reconciliación (Q10, D7):**
  - `SeatMapView` programa un `setTimeout` (acotado al máximo de 32 bits) hasta el próximo vencimiento en el mapa según `serverNow()`. Al cumplirse, libera localmente los asientos vencidos: los propios salen del panel, deshabilitan *"Continuar al pago"* y disparan un toast (*"Se venció el tiempo de reserva del asiento 1A"*); los ajenos vuelven a disponible con la transición de 2 s. Cuando llega `seat.released` `EXPIRED`, el reducer es idempotente.
- **Playwright con TTL corto aislado (D8):**
  - Nuevo proyecto `chrome-short-ttl` con un API propio en `:3101` (`SEAT_LOCK_TTL_SECONDS=6`, `SEAT_LOCK_SWEEP_INTERVAL_MS=200`, Redis DB `/1`) y Vite en `:5181`, sin acortar el TTL de las otras 25 specs.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| backend | `seats/seat-lock.keys.ts`, `seats/ports/seat-lock.port.ts` | `HOLDERS_KEY`, `LOCK_KEY_PREFIX`, `SESSION_LOCKS_PREFIX`; `claimExpiredLocks(limit)` y `ClaimExpiredLocksResult` en `SeatLockPort` |
| backend | `seats/adapters/seat-lock.scripts.ts`, `redis-seat-lock.adapter.ts` | `HSET`/`HDEL` en `locks:holders` en los scripts de adquisición y liberación; `CLAIM_EXPIRED_LOCKS_SCRIPT` atómico registrado con `defineCommand` (D1, D2) |
| backend | `seats/workers/seat-lock-expiration.worker.ts`, `seats/seats.module.ts` | `SeatLockExpirationWorker` con `setInterval`, barrido por lotes acotado, anti-solapamiento, manejo de caídas de Redis y cierre ordenado en `onModuleDestroy` (D3, D4, D5) |
| backend | `common/config/env.validation.ts`, `app.factory.ts`, `.env.example` | `SEAT_LOCK_SWEEP_INTERVAL_MS` validado (`100..60000`, defecto `5000`); `exposedHeaders: ['Date']` en CORS (D3, D6) |
| frontend | `services/serverClock.ts`, `services/api.client.ts` | Estimación de hora del servidor por intersección de intervalos del header `Date` en cada respuesta HTTP (D6) |
| frontend | `views/seats/components/LockCountdown.tsx`, `LockSummaryPanel.tsx` | Contador `MM:SS` del bloqueo propio más próximo, `text-sw-red` con `< 60 s`, piso `00:00` y actualización exacta al cambio de segundo (T6.3, D6) |
| frontend | `views/seats/SeatMapView.tsx` | Vencimiento local según `serverNow()`, clamp de `setTimeout` a 32 bits, toast singular/plural para propios, resaltado para ajenos y reconciliación idempotente (T6.4, D7) |
| e2e | `backend/test/seat-lock.adapter.e2e-spec.ts`, `seats-expiration.e2e-spec.ts`, `app.e2e-spec.ts`, `frontend/e2e/seat-expiry.spec.ts`, `support/start-expiry-api.ts`, `support/env.ts`, `playwright.config.ts` | Integración contra Redis real, e2e con barrido real a TTL 1 s y CORS `Date`; proyecto Playwright `chrome-short-ttl` con dos pestañas (D8) |

## 3. Pruebas
| Prueba | Tipo | Rojo | Verde |
|---|---|---|---|
| `env.validation.spec.ts`: `SEAT_LOCK_SWEEP_INTERVAL_MS` por defecto `5000`, válido, fuera de rango (`< 100`, `> 60000`) y no entero | unit | `10-backend-unit-red.txt` | `14-backend-unit-green.txt` |
| `SeatLockExpirationWorker` (12 casos):<br>• emite `seat.released` `EXPIRED` en orden de reclamo; no emite si no hay vencidos<br>• sigue reclamando por lotes mientras `hasMore`, emitiendo antes del siguiente lote, y se detiene al tope de lotes<br>• un listener que falla no detiene los demás eventos del barrido<br>• si Redis cae, `tick()` nunca rechaza, registra un solo `warn` por racha, registra la recuperación una vez y vuelve a avisar en la siguiente caída<br>• no solapa un barrido con otro en vuelo<br>• arranca en `onApplicationBootstrap`, limpia el intervalo en `onModuleDestroy`, espera el barrido en curso y tolera destruirse sin haber arrancado | unit | `10-backend-unit-red.txt` (13 fallan en total con `env.validation`) | `14-backend-unit-green.txt` (208 en verde) |
| `RedisSeatLockAdapter.claimExpiredLocks` contra Redis real (6380):<br>• reclama solo vencidos y no toca bloqueos vigentes ni re-bloqueados por otra sesión<br>• limpia `locks:expirations`, `locks:holders` y `session_locks` (y desaparece `session_locks` al vencer el último asiento)<br>• dos barridos en paralelo devuelven cada miembro una sola vez<br>• Redis caído se traduce a `SeatLockUnavailableError` | integración (e2e) | `11-backend-e2e-red.txt` | `15-backend-e2e-green.txt` |
| `seats-expiration.e2e-spec.ts` (TTL 1 s, barrido 200 ms) y `app.e2e-spec.ts` (CORS `Date`):<br>• la sala `flight:{id}` recibe `seat.released` `EXPIRED` y `flights:feed` recibe `availability_changed` con el cupo restaurado<br>• tras el barrido no queda rastro en `lock:*`, `locks:expirations`, `locks:holders` ni `session_locks`, el mapa devuelve el asiento `AVAILABLE` y otra sesión lo bloquea con 200<br>• un asiento liberado manualmente antes de vencer no vuelve a anunciarse como `EXPIRED`<br>• CORS expone `Date` al origen autorizado; Jest termina sin *did not exit* | e2e | `11-backend-e2e-red.txt` (16 fallan en total en las 3 suites) | `15-backend-e2e-green.txt` (197 en verde) |
| `serverClock.test.ts` (10) y `api.client.test.ts` (2 nuevos):<br>• reloj local 2 min adelantado o atrasado mantiene la hora del servidor dentro de 1 s<br>• respuestas sucesivas afinan el estimado por debajo de 100 ms; un salto de reloj reinicia el intervalo<br>• `apiRequest` aprende el reloj desde `Date` en respuestas 200 y 409 | unit | `12-frontend-red.txt` | `16-frontend-green.txt` |
| `LockCountdown.test.tsx` (8) y `SeatMapView.test.tsx` — bloque S6 (8):<br>• formato `MM:SS`, actualización segundo a segundo, rojo solo por debajo de 60 s, tope `00:00` sin negativos, sigue cambios en el vencimiento más próximo y resiste relojes locales ±2 min<br>• panel muestra el bloqueo propio más próximo; al llegar a `00:00` libera el asiento, muestra toast singular/plural y reconcilia de forma idempotente con `seat.released` `EXPIRED`<br>• bloqueos ajenos vencidos pasan a disponible con transición; bloqueos ya vencidos al cargar aparecen disponibles | RTL (timers falsos) | `12-frontend-red.txt` (20 fallan) | `16-frontend-green.txt` (266 en verde, sin `TimeoutOverflowWarning`) |
| **Dos contextos con TTL corto (`chrome-short-ttl`, TTL 6 s):**<br>• A bloquea un asiento → B lo ve bloqueado y A ve el contador en rojo (`00:0x`)<br>• al vencer: A vuelve a `0 de 1`, desaparece el contador, aparece el toast de vencimiento y el asiento queda libre; B recibe `seat.released` `EXPIRED`, ve el asiento libre con transición y puede bloquearlo | Playwright | `13-playwright-red.txt` (falla esperando `role="timer"`) | `17-playwright-green.txt` (26 en verde) |

**Totales (`34-test-cov.txt` y `17-playwright-green.txt`):** shared 78, backend 405 (208 unit + 197 e2e), frontend 266, Playwright 26.

**Cobertura (líneas, `34-test-cov.txt`):**
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` (+ `dto`, `ports`, `workers`) | 100 | ≥ 80 % |
| `backend/src/seats/adapters` | 97,77 | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |
| `frontend/src/services/serverClock.ts`, `api.client.ts` | 100 | — |
| `frontend/src/views/seats`, `views/seats/components` | 100 | — |

## 4. Evidencias
Todas están en `reports/evidence/s6/`.

| Comando / acción | Resultado | Archivo |
|---|---|---|
| Corridas en rojo (unit backend, e2e backend, frontend, Playwright) | 13, 16, 20 y 1 fallas de comportamiento antes de implementar | `10` a `13` |
| Corridas en verde (unit backend, e2e backend, frontend, Playwright) | 208, 197, 266 y 26 en verde; Jest sale limpio | `14` a `17` |
| Playwright (`chrome-short-ttl`, TTL 6 s) | Panel de A con `00:05` en rojo; A vencido con `0 de 1` y toast de `1A`; B con `1A` libre y anillo naranja | `20` a `22` |
| Navegador real (API `:3001` con `SEAT_LOCK_TTL_SECONDS=75` y Vite `:5174` sobre la base de desarrollo, ya detenidos): dos pestañas en `SK111-1216` (`CTG → CLO`) | Pestaña A bloquea `1A` (`01:14` normal, B lo ve bloqueado); al bajar de 1 min pasa a `00:59` en rojo; al vencer vuelve a `0 de 1` con *"Continuar al pago"* deshabilitado y el toast *"Se venció el tiempo de reserva del asiento 1A"*; pestaña B lo ve libre en vivo con transición. Sin errores de consola en ninguna pestaña | `25-browser-a-countdown-red.png`, `26-browser-a-expired.png`, `27-browser-b-released.png` |
| `redis-cli` en `skysworn-redis-1` tras el barrido | `ZRANGE locks:expirations 0 -1 WITHSCORES`, `HGETALL locks:holders`, `--scan lock:flight:*` y `--scan session_locks:*` vacíos | `28-redis-after-sweep.txt` |
| `npm run typecheck`, `npm run lint`, `check:hex` | 0 errores; 0 coincidencias | `30`, `31`, `32` |
| `git diff --stat dd27dbc -- docs/seat_map_locking/spec.md` | vacío (0 bytes) | `33-spec-diff.txt` |
| `npm run test:cov` | en verde en todos los workspaces, sin advertencias de timer | `34-test-cov.txt` |

## 5. Checklist de completitud
- [x] D1 a D8 aprobadas antes de implementar (2026-12-13)
- [x] Worker atómico sin `KEYS *`, idempotente ante carreras e intervalo configurable (`14`, `15`)
- [x] `seat.released` EXPIRED y `availability_changed` emitidos (`15`, `17`)
- [x] Contador sincronizado con el servidor, en rojo con menos de 1 minuto y sin valores negativos (`16`, `20`, `25`)
- [x] Vencimiento local y reconciliación (`16`, `21`, `22`, `26`, `27`)
- [x] TTL corto probado de punta a punta: e2e, Playwright y navegador real con dos pestañas, captura del contador en rojo y Redis limpio tras el barrido (`15`, `17`, `20`–`22`, `25`–`28`)
- [x] Gate común superado: typecheck, lint, test, test:cov ≥ 80 %, check:hex y spec sin cambios (`30`–`34`)
- [x] Reporte S6, `architecture.md` y `ia.md` actualizados, commit y push

## 6. Desviaciones respecto al plan
Las propuestas D1 a D8 del checklist se aprobaron antes de empezar y no se repiten aquí. Estas son las decisiones tomadas durante la implementación:

| # | Desviación | Justificación | Aprobada por |
|---|---|---|---|
| 1 | `CLAIM_EXPIRED_LOCKS_SCRIPT` comprueba la llave con `PTTL` (en vez de `EXISTS`): si `ttl > 0` reajusta el score en `locks:expirations` a `nowMs + ttl`; si `ttl == -1` (llave sin TTL, nunca escrita por `acquire`) limpia los índices sin anunciar evento; solo `ttl == -2` se devuelve como reclamado. | Evita que un desfase de 1 ms entre el score y el TTL real de la llave deje un miembro vivo bloqueando la cabeza del lote `LIMIT 0 100`, y descarta llaves anómalas sin emitir falsos `EXPIRED`. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 2 | `SeatLockExpirationWorker.sweep()` acota cada barrido a `MAX_BATCHES_PER_SWEEP = 50` lotes de 100 (5 000 bloqueos por tick) y envuelve cada `events.emit` en `try/catch`. | Si hubiera una ráfaga grande de vencimientos, ceder tras 50 lotes evita acaparar el *event loop*; aislar cada `emit` asegura que un fallo en un listener no oculte los demás bloqueos ya retirados de Redis. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 3 | `serverClock.ts` aprende de **todas** las respuestas HTTP de `apiRequest` (incluidos `409` u otros errores) e intersecta los intervalos `[stamped - receivedAt, stamped + 1000 - sentAt]` (reiniciando si dejan de solaparse por un salto de reloj), en lugar de tomar solo el punto medio de `GET /seats` y `POST /lock`. | Mantiene la precisión muy por debajo de 1 s pese a la resolución de segundos del header `Date`, y se recupera solo si cambia la hora local de la pestaña. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 4 | `LockCountdown` programa un `setTimeout` exacto al cambio de segundo (`remaining % 1000 \|\| 1000`) en vez de un `setInterval(1000)`, y `SeatMapView` acota el `setTimeout` de vencimiento local a `2_147_483_647` ms (límite de 32 bits). | Evita saltos visuales en el cambio de segundo y elimina el `TimeoutOverflowWarning` de Node cuando las pruebas usan fechas lejanas (`2099-…` en el fixture `LOCKED_BY_OTHER`). | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 5 | El toast de vencimiento dice *"Se venció el tiempo de reserva del asiento 3A"* (y en plural *"Se venció el tiempo de reserva de los asientos 1A y 2B"* con `Intl.ListFormat('es')`), frente al *"… de 3A"* de D7. | Alinea el copy con el de fallos de liberación de S4 (*"No pudimos liberar el asiento …"*) y cubre múltiples asientos que venzan a la vez en un solo aviso. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 6 | El proyecto Playwright `chrome-short-ttl` levanta **dos** servidores extra (API `:3101` contra **Redis DB `/1`** con `SEAT_LOCK_TTL_SECONDS=6` y `SEAT_LOCK_SWEEP_INTERVAL_MS=200`, más Vite `:5181`), en vez de un único tercer `webServer` con TTL de 3 s. | Vite inyecta `VITE_API_URL` por instancia (necesita su propio servidor); usar Redis DB `/1` impide que el worker del API principal (`:3100`, DB `/0`) reclame los bloqueos cortos; y 6 s dan margen estable para verificar y capturar el contador en rojo antes de llegar a `00:00`. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |

### 6.1 Cierre de S6 (2026-12-13)
La persona responsable del repositorio aprobó las desviaciones 1 a 6 y las dos correcciones del gate (el clamp de 32 bits en `SeatMapView.tsx` y la limpieza en `afterAll` de `seat-lock.adapter.e2e-spec.ts`), y **dio por cerrada S6** sin pendientes.

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| `CLAIM_EXPIRED_LOCKS_SCRIPT` arma las llaves `lock:flight:*` y `session_locks:*` dentro de Lua a partir de prefijos, lo que asume un solo nodo Redis (sin *hash tags* de Redis Cluster, consistente con Q1). | Baja | Solo si se migra a Redis Cluster |
| Si la ventana permanece en segundo plano mucho tiempo o un bloqueo supera 24,8 días (no ocurre con TTL de 300 s), el `setTimeout` acotado a 32 bits no se reprograma automáticamente al disparar antes de tiempo. | Baja | — |
| Heredadas: panel lejos en pantallas angostas, *hover* Durazno, axe sobre el panel con asientos propios; y de S5: D9 (evento durante el `GET /seats` inicial), orden de eventos y `SCAN` por cambio de bloqueo. | Media / Baja | S7 (T7.1 a T7.3) |

## 8. Riesgos y siguientes pasos
- La verificación en el navegador real usó un API (`:3001`, `SEAT_LOCK_TTL_SECONDS=75`) y un Vite (`:5174`) propios sobre la base de desarrollo, ambos ya detenidos, y se eliminó `backend/dist-s6/`. En Redis de desarrollo no quedó ninguna llave ni miembro de bloqueo (`28-redis-after-sweep.txt`).
- Siguiente etapa: **S7, pulido UX/UI, E2E completo, stack Docker desde cero y matriz del DoD.**
