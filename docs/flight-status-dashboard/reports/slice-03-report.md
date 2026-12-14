# Reporte técnico — S3 Tiempo real

| Campo | Valor |
|---|---|
| Fecha | 2026-12-14 |
| Rama / commit | `feat/hu4-flight-status-dashboard` / `1787fd5` (dashboard en vivo), `7f208a6` (helper de eventos recibidos y flags de Playwright) y el commit de este reporte |
| Autoría | AngelicaAgudelo + IA (ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-14, con A6–A9 y las decisiones D1 a D8 |

## 1. Resumen
`/flights/:flightId/dashboard` reacciona en vivo, sin recargar, a `seat.locked`, `seat.released` (MANUAL y EXPIRED), `seat.booked` y `flight.status_changed`:
- **Foto del servidor.** El dashboard pide `GET /metrics` cada vez que el servidor confirma el `flight.join` (D1): el primero es la carga inicial y los siguientes, la resincronización. Los eventos que llegan mientras la petición está en curso se guardan en orden y se aplican sobre la foto (Q5).
- **Reducers puros** (`dashboardEvents.ts`) sobre el mapa por `seatId`. Los KPI y las cabinas salen de `computeOccupancyMetrics`, igual que en el API. Repetir un evento no cambia nada, un BOOKED nunca vuelve atrás y los eventos de otro vuelo o de un asiento desconocido se ignoran.
- **Vencimiento local (Q4).** Un temporizador con el reloj del servidor libera el bloqueo a tiempo. El EXPIRED posterior del worker es un no-op (A8).
- **Feed de actividad.** Hasta 20 entradas, la más reciente primero, en hora de Colombia, con `aria-live="polite"` y sin PII. Solo los eventos que cambian algo crean entrada (Q6).
- **Indicador de conexión.** "En vivo" / "Reconectando…" / "Sin sincronizar". Si falla la resincronización se conservan los datos y aparece "No se pudo sincronizar con el servidor" con "Reintentar" (Q12).
- **Badge y banner en vivo** con SOLD_OUT y CANCELLED, y resaltado breve de las tarjetas KPI que cambian (Q16).

**Deuda de `seat-expiry` (Q9).** El helper de la prueba solo miraba frames de WebSocket. Socket.io entrega por *long-polling* hasta que hace (o si nunca logra) el *upgrade*, así que un EXPIRED que llegaba por polling no se veía y la prueba esperaba hasta su timeout. Ver la sección 7.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| frontend | `views/dashboard/dashboardEvents.ts` | `snapshotFromMetrics`, `applyLocked/Released/Booked/StatusChanged`, `applyEvent`, `expireLocks`, `nextLockExpiry`, `occupancyOf` y `pushFeed` (máximo 20). Cada reducer devuelve `{ snapshot, messages }`, con el mismo `snapshot` y sin mensajes cuando nada cambia |
| frontend | `views/dashboard/useLiveOccupancy.ts` | Estado en vivo con `useReducer`: buffer de eventos por petición, GET con cada join confirmado, resincronización con 503 (Q12) y temporizador de vencimiento local con `serverNow()` |
| frontend | `views/dashboard/FlightDashboardView.tsx` | Usa `useLiveOccupancy`. Monta `LiveDashboard` con `key={flightId}` (otro vuelo empieza de cero), deriva los KPI y resalta las tarjetas que cambian |
| frontend | `components/LiveActivityFeed.tsx`, `components/ConnectionIndicator.tsx` | Nuevos |
| frontend | `components/DashboardHeader.tsx`, `components/OccupancyKpiGrid.tsx` | El indicador junto a "Ver mapa de asientos". Anillo de resaltado con `motion-safe:transition` |
| frontend | `hooks/useSeatMapSocket.ts` | `onConnectionChange?` (`true` con el *ack* del join, `false` en `disconnect`). `onReconnect` pasa a ser opcional. `SeatMapView` y `CheckoutView` no cambian |
| frontend (pruebas) | `test/fakeSocket.ts` | `serverAck(event, …)`. El *ack* se guarda aparte de `emitted`, así las aserciones existentes no cambian |
| frontend (pruebas) | `App.test.tsx`, `FlightDashboardView.test.tsx` | El dashboard espera el join confirmado (D1). Las fotos de S2 ahora traen `seats` y sus conteos salen de `computeOccupancyMetrics`; las aserciones de S2 no cambian |
| e2e | `e2e/dashboard-realtime.spec.ts` | Los 2 escenarios de dos pestañas (spec §9 y Q17) |
| e2e | `e2e/support/flights.ts`, `seat-expiry.spec.ts`, `hu2-full-flow.spec.ts` | `waitForReceivedEvent` compartido, que escucha el WebSocket **y** el long-polling; antes estaba copiado en las dos specs y solo miraba WebSocket |
| e2e | `e2e/socket-events-helper.spec.ts` | Regresión determinista: la pestaña B con el WebSocket bloqueado debe ver el evento |
| infra | `package.json` | `test:e2e:web` reenvía sus argumentos a Playwright (`… -w frontend --`). npm se quedaba con `--workers`, `--project` y `--repeat-each` como config propia (`npm warn Unknown cli config "--workers"`) |
| docs | `docs/architecture.md`, `docs/ia.md`, `plan.md` | Flujo en vivo, el hook, la bitácora y la aprobación del checklist |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `dashboardEvents.test.ts` (30 casos): idempotencia, EXPIRED/MANUAL después de BOOKED, `seat.booked` desde AVAILABLE y LOCKED, singular y orden numérico, otro vuelo y asiento desconocido, invariante en 500 eventos pseudoaleatorios, vencimiento local y su no-op, feed de 20, sin `lockedBy` | unit | `01-red-unit-rtl.txt` (módulo inexistente) | ✔ |
| `useSeatMapSocket.test.ts`: `onConnectionChange` con el *ack*, con un join rechazado y en `disconnect`; nada después de desmontar; handlers opcionales | unit | `01-red-…` (`No acknowledgement pending`) | ✔ |
| `FlightDashboardView.test.tsx` › en tiempo real (20 casos): GET solo después del *ack*, cada evento (MANUAL y EXPIRED por separado), repetidos, A9, badge y banner con SOLD_OUT/CANCELLED, DELAYED sin banner, feed de 20, buffer en la carga inicial y en la resincronización, "Reconectando…", resincronización sin entradas, 503 con los datos conservados y "Reintentar", vencimiento local y resaltado | RTL | `01-red-…` | ✔ |
| `e2e/dashboard-realtime.spec.ts`: bloquear 2 → liberar 1 → comprar 1, y SOLD_OUT en vivo, en dos pestañas y sin recargar | Playwright | `02-red-e2e-dashboard-realtime.txt` | ✔ |
| `e2e/socket-events-helper.spec.ts`: el evento llega por WebSocket y por long-polling | Playwright (regresión) | `05-red-socket-events-helper.txt` (`missed` por polling) | ✔ (`06-…`, 10 de 10) |

**Cobertura** (`npm run test:cov`, `evidence/s3/10-gate-test-cov.txt`):
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` | 100 % (`adapters`: 98,11 %) | ≥ 80 % |
| `backend/src/flights` | 100 % | ≥ 80 % |
| `backend/src/realtime` | 100 % | ≥ 80 % |
| `shared` | 100 % | ≥ 80 % |
| `frontend/src/views/dashboard` | 100 % (ramas: 95,53 %) | ≥ 80 % (umbral activo) |

## 4. Evidencias
Todo en `docs/flight-status-dashboard/reports/evidence/s3/`:
- **Rojo:** `01` (unit y RTL), `02` (Playwright de dos pestañas) y `05` (helper de eventos recibidos).
- **Investigación de `seat-expiry`:** `03-repro-seat-expiry-repeat30.txt` (30 de 30 aislada), `04-h6-experiment.spec.ts.txt` y `04-h6-experiment-polling.txt` (con el WebSocket bloqueado, el EXPIRED llega por polling: `seen={"ws":false,"polling":true}`), y `06-green-…` (10 de 10).
- **Gate (corrida completa, en verde):** `10-gate-*.txt`, `10-gate-summary.txt` y `11-gate-e2e-web.txt`. Totales: `shared` 241, backend unit 302, frontend 456 (antes 403), backend e2e 279 (29 suites) y Playwright 45 con `--workers=1` (antes 41: +2 del dashboard en vivo y +2 del helper de eventos); `check:hex` = 0 y `spec.md` sin cambios.
- **Chrome real sobre Docker reconstruido** (`22-live-curl-and-restart.txt` y las capturas `20`–`26`):
  - SK051-1217: la pestaña A bloquea 1A y 1C → B pasa a 100 / 2 / 18 con las tarjetas resaltadas (`20`); libera 1C → 101 / 1; con `?passengers=1` compra 1A (PNR `7RJ7F3`) → 101 / 0 / 19 y 15,8 %, igual que `curl` (`21`).
  - `docker compose stop backend` → "Reconectando…" con los datos conservados (`23`); al volver, "En vivo", una tercera petición a `/metrics`, números iguales a `curl` y el feed sin entradas nuevas.
  - Redis detenido y backend reiniciado → la resincronización recibe 503: "No se pudo sincronizar con el servidor", "Reintentar" y "Sin sincronizar", con los datos intactos (`24`). Con Redis de vuelta, "Reintentar" → "En vivo".
  - API de TTL corto (`start-expiry-api.ts`, 6 s): 1A bloqueado a las 02:14:42 y "liberado por tiempo expirado" a las 02:14:48; el EXPIRED del worker no agregó otra entrada (`25-chrome-lock-expiry.gif`, `25-chrome-b-expired.jpg`).
  - SOLD_OUT en SK013-1219 (4 libres): A compra los 4 (PNR `VET5PB`) → B, sin recargar, muestra 0 / 0 / 120, 100,0 %, "Agotado" y el banner; el feed termina en "Asientos 8A, 15F, 16F, 20F confirmados" y "Vuelo marcado como Agotado" (`26`).
  - Consola sin errores en todos los pasos. El layout a 640 px lo cubre `dashboard.spec.ts` ("fits 640 px…", en verde con el indicador nuevo); la ventana de Chrome no se pudo redimensionar en esta sesión.
- Los datos de la demo quedan en la BD de desarrollo: SK051-1217 con 1A comprado y SK013-1219 agotado.

## 5. Checklist de completitud
- [x] Reducers puros, idempotentes y con el invariante, probados. → `dashboardEvents.test.ts` (incluye 500 eventos pseudoaleatorios).
- [x] Buffer inicial y de resincronización (Q5), vencimiento local (Q4) y feed de 20 sin ruido (Q6). → RTL, Playwright y `25-…`.
- [x] Indicador de conexión con `onConnectionChange` (Q13) y aviso de 503 en la resincronización (Q12). → `useSeatMapSocket.test.ts`, RTL, `23` y `24`.
- [x] Badge y banner en vivo con SOLD_OUT y CANCELLED. → RTL, Playwright y `26`.
- [x] Los 2 escenarios de Playwright en dos pestañas, en verde. → `dashboard-realtime.spec.ts`.
- [x] Causa raíz de `seat-expiry` documentada y corregida, con N corridas en verde. → sección 7; `03`–`06`, y `seat-expiry` en verde en la suite completa del gate.
- [x] Gate común en verde y reporte `slice-03-report.md`, commit y push.

## 6. Desviaciones respecto al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| D1. El GET (inicial y de resincronización) se dispara con el *ack* del `flight.join`, no con `onReconnect` | `onReconnect` llega antes de entrar a la sala, así que un evento en ese hueco se perdía. Con el *ack*, todo evento posterior a la foto llega al cliente | Checklist S3 (2026-12-14) |
| D3. `serverTime` no recalibra el reloj | `api.client` ya calibra `serverClock` con el header `Date` de cada respuesta, incluido `/metrics` | Checklist S3 |
| D-S3-1 (nueva). D4 sin helper SQL: el SOLD_OUT usa el vuelo casi lleno del seed (BOG → MDE 19:45, 4 libres, K6), en el día 13, que ninguna otra spec usa | Es el mismo escenario sin escribir en la BD por fuera del dominio; la pestaña A compra los 4 por la UI y el backend real emite `seat.booked` y SOLD_OUT | Revisión humana (2026-12-14) |
| D-S3-2 (nueva). `feedEntryFor(event)` del plan se reemplaza por los `messages` que devuelve cada reducer | El texto depende de lo que **cambió** (p. ej., solo los asientos que no estaban BOOKED), y eso lo sabe el reducer; así la entrada nunca contradice el estado | Revisión humana (2026-12-14) |
| D-S3-3 (nueva). `onReconnect` de `useSeatMapSocket` pasa a ser opcional | El dashboard no lo usa (D1); un handler vacío obligatorio sería ruido. Los demás consumidores no cambian | Revisión humana (2026-12-14) |
| D-S3-4 (nueva). Se corrigió el script raíz `test:e2e:web`, fuera del alcance de S3 | Los flags de Playwright nunca llegaban (el `--workers=1` del gate tampoco; no tenía efecto porque la config ya fija `workers: 1`). Apareció al reproducir `seat-expiry` con `--repeat-each` | Revisión humana (2026-12-14) |

### 6.1 Aprobaciones
- 2026-12-14: checklist de S3, A6–A9 y D1 a D8 aprobados antes de empezar.
- 2026-12-14: revisión humana realizada. D-S3-1 a D-S3-4 aprobadas y la investigación de `seat-expiry` cerrada: H6 corregida, H1 registrada como hipótesis residual por si la falla reaparece. **S3 cerrada sin pendientes.**

## 7. Deuda técnica
**`seat-expiry.spec.ts` (Q9), qué se probó y qué no:**
| Hipótesis | Evidencia | Resultado |
|---|---|---|
| H1. El barrido del worker queda colgado (`running` sin resolver) | Todas las peticiones y el worker usan el mismo cliente ioredis; en la falla de HU3 el bloqueo sí se tomó, así que la conexión estaba viva. En 30 corridas aisladas y en la suite completa el EXPIRED siempre llegó | No reproducida |
| H2. La pestaña B no estaba en la sala | `openMap` espera el `flight.join` enviado; los bloqueos de A sí llegaron a B en vivo (la prueba lo comprueba antes del vencimiento) | Descartada |
| H3. `hu2-full-flow` deja estado en la DB 1 de Redis | Usa otra ruta y otro día (CTG → BOG, día 10) | Descartada |
| H4. El *claim* reprograma el miembro | El script usa el reloj de Redis para el bloqueo y para el barrido; `PTTL` > 0 solo reprograma un bloqueo vivo | Descartada |
| H5. Salto del reloj de la VM de Docker | Hoy el desfase Redis − host es despreciable (las ~560 ms medidas son la latencia de `docker exec`) | Sin evidencia |
| **H6. El helper solo leía frames de WebSocket** | Con el WebSocket bloqueado, el EXPIRED llega por long-polling y el helper nunca lo ve (`04-…`: `{"ws":false,"polling":true}`); la regresión `05-red-…` lo reproduce siempre | **Corregida** |

H6 es un defecto real y determinista de la prueba, y explica el síntoma de HU3: la UI ya mostraba el asiento libre (vencimiento local), no había un error del API y la prueba agotó sus 30 s en `await expiredOnB`. No hay un trace de esa corrida que confirme que la pestaña B estaba en polling, así que **no se puede afirmar que H6 haya sido la causa de aquella falla**. Lo que sí queda garantizado es que la prueba ya no depende del transporte. Si la intermitencia vuelve, el log del API (`frontend/e2e-logs/expiry-api.log`) y el trace distinguirán entre "el evento no salió" (H1) y "salió y no se vio".

| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| `seat-expiry`: si vuelve a fallar, H1 queda como hipótesis residual (ver arriba) | Baja (aprobada; investigación cerrada) | Siguiente HU, solo con evidencia nueva |
| El espacio vacío bajo los números de las tarjetas KPI de conteo (deuda de S2) sigue igual, ahora más visible con el anillo de resaltado | Baja (ya aprobada) | S4 |
| Indicador global del pie (`/health` solo al montar), deuda de S2 | Baja (ya aprobada) | S4 |

## 8. Riesgos y siguientes pasos
- S4: revisión visual a 1280, 1024, 768 y 640 px (incluido el feed y el indicador), axe en el dashboard con los estados en vivo (normal, SOLD_OUT, "Sin sincronizar") y las dos deudas bajas de S2.
- El README todavía cuenta 37 pruebas de Playwright; se actualiza en S4 junto con la demo de dos pestañas.
