# Reporte técnico — S5 Sincronización en tiempo real

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu2-seat-map-locking` / shared + backend `493b4fd`, frontend `5803c01`; documentación en el commit siguiente |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13, con las propuestas D1 a D10 tal como se plantearon; desviaciones, corrección de la nota de S2 y deuda aprobadas y S5 cerrada el mismo día (sección 6.1) |

## 1. Resumen
- **Salas por vuelo:**
  - `flight.join` y `flight.leave` con `{ flightId }` validan UUID v4 antes de cualquier `join` y responden con ack `true` o `false`.
  - Un socket está en **una sola sala** `flight:{id}` (D3): al unirse a otro vuelo sale del anterior.
- **Eventos en vivo:**
  - `seat.locked` y `seat.released` del bus interno salen solo a `flight:{id}`, con el payload exacto del contrato.
  - `flight.status_changed` sale a `flights:feed` y también a `flight:{id}` (D1). Un socket que está en las dos salas lo recibe una vez.
- **Disponibilidad (D2):** `FlightAvailabilityListener` (módulo `flights`) escucha `seat.locked` y `seat.released`, recalcula `availableSeats` con la misma fórmula del mapper (total − BOOKED − bloqueos vigentes) y emite `flight.availability_changed` a `flights:feed`. El worker de S6 lo recibirá sin cambios, porque solo emite `seat.released`.
- **Mapa (`SeatMapView`):**
  - `useSeatMapSocket` se une a la sala en cada `connect`, sale al desmontar y vuelve a pedir `GET /seats` sin skeleton después de reconectar.
  - Los reducers `applySeatLocked` y `applySeatReleased` son idempotentes y nunca tocan un asiento BOOKED.
  - Solo los cambios de otra sesión llevan la transición: un anillo naranja de 2 s mientras cambia el color.
  - `CANCELLED` (en vivo o al cargar, D6) desactiva todos los asientos, el `×`, "Liberar todos" y "Continuar", atenúa la cabina y muestra el aviso "Este vuelo fue cancelado. Ya no es posible elegir asientos." con el enlace "Volver a la búsqueda". Los bloqueos propios vencen por TTL (D7).
- **Lista (`FlightsView`):** aplica `flight.availability_changed` en la tarjeta con resaltado y sin toast. El filtro Q16 se aplica al pintar (D4): un vuelo se oculta si su cupo baja de `passengers` y vuelve a aparecer si sube.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| shared | `src/events.ts` | `FLIGHT_JOIN`, `FLIGHT_LEAVE`, `FlightRoomRequest`, `flightRoom(id)`, `FLIGHT_AVAILABILITY_CHANGED` y `FlightAvailabilityChangedPayload` (T5.1) |
| backend | `realtime/realtime.gateway.ts` | Join y leave validados con `isUUID(…, '4')`, una sala de vuelo por socket, listeners de `seat.*` y de `availability_changed`, estado también a la sala del vuelo (T5.2, D1, D3) |
| backend | `flights/flight-availability.listener.ts` | Recalcula y emite la disponibilidad; un fallo de Redis o PostgreSQL se registra y no se lanza (T5.3, D2) |
| backend | `flights/flights.mapper.ts`, `flights.repository.ts`, `flights.module.ts` | `availableSeats(counts, locks)`, la fórmula única que también usa `toFlightDTO`; `countSeats(flightId)`; registro del listener |
| frontend | `services/socket.ts` | `SOCKET_URL` y `rejoinOnConnect`, compartidos por los dos hooks (D5) |
| frontend | `hooks/useSeatMapSocket.ts`, `hooks/useFlightSocket.ts` | Hook nuevo del mapa (T5.4); el del feed suma `onAvailabilityChanged` |
| frontend | `views/seats/seatEvents.ts`, `SeatMapView.tsx` | Reducers idempotentes, transición con `useHighlight`, estado en vivo, aviso de cancelación y reconciliación (T5.5, T5.6) |
| frontend | `views/seats/components/SeatButton.tsx`, `AircraftSeatGrid.tsx`, `LockSummaryPanel.tsx` | Props `highlighted` y `disabled` |
| frontend | `components/ui/buttonStyles.ts`, `Button.tsx` | `buttonClassName`, para el enlace "Volver a la búsqueda" con aspecto de botón (ver desviación 3) |
| frontend | `views/flights/results.ts`, `FlightsView.tsx` | `applyAvailabilityChange` y `withRoomFor` (Q16 al pintar) (T5.7, D4) |
| e2e | `backend/test/realtime-seats.e2e-spec.ts`, `frontend/e2e/seat-realtime.spec.ts`, `frontend/e2e/seat-lock.spec.ts`, `frontend/e2e/support/flights.ts` | Ver la sección 3 y la desviación 2 |

## 3. Pruebas
| Prueba | Tipo | Rojo | Verde |
|---|---|---|---|
| Nombres de `flight.join`, `flight.leave`, `flight.availability_changed`, `flightRoom` y los payloads | unit (shared) | `10-shared-red.txt` | `11-shared-green.txt` |
| `FlightAvailabilityListener`:<br>• después de `seat.locked` y de `seat.released` (MANUAL y EXPIRED) emite total − BOOKED − bloqueos<br>• nunca negativo<br>• si Redis o PostgreSQL fallan, registra un aviso y no emite | unit | `12-backend-unit-red.txt` | `14-backend-unit-green.txt` |
| Gateway con clientes Socket.io reales (21 casos):<br>• join y leave rechazan con `false` un id que no es UUID, un UUID v1, uno con un carácter extra, un número, `{}`, sin payload o un texto suelto<br>• un join rechazado no entra a ninguna sala<br>• después de `leave` no llega nada<br>• unirse a otro vuelo sale del anterior (D3)<br>• unirse dos veces entrega cada evento una vez<br>• la sala del vuelo no saca al socket de `flights:feed`<br>• solo la sala recibe `seat.locked` con el payload exacto (otra sala, el feed y un socket sin sala no lo reciben; el `sessionId` crudo nunca viaja)<br>• volver a bloquear un asiento propio no envía nada<br>• `seat.released` MANUAL exacto<br>• un 403 no envía nada<br>• `availability_changed` exacto después de un bloqueo, de otro y de una liberación, y igual al `availableSeats` de `GET /api/flights`<br>• la sala del vuelo no recibe la disponibilidad<br>• `status_changed` llega a la sala del vuelo y una sola vez a un socket que está en las dos salas | e2e | `13-backend-e2e-red.txt` (21 de 21 fallan) | `15-backend-e2e-green.txt` |
| `useSeatMapSocket`: un socket al origen del API, join en cada `connect`, `onReconnect` solo después de una caída, handlers por ref, leave + desconexión al desmontar, cambio de vuelo → socket nuevo. `useFlightSocket` reenvía `availability_changed` | unit (hooks) | `16-frontend-red.txt` | `17-frontend-green.txt` |
| `applyAvailabilityChange` y `withRoomFor` | unit | `16-…` | `17-…` |
| `SeatMapView`:<br>• join de la sala<br>• bloqueo y liberación de otra sesión con transición, que se apaga a los 2 s<br>• el eco propio no cambia nada ni resalta<br>• idempotencia<br>• un asiento propio liberado por el servidor sale del panel<br>• BOOKED nunca cambia<br>• eventos de otro vuelo ignorados<br>• al reconectar: join + `GET` sin skeleton; si la recarga falla, el mapa se queda<br>• DELAYED actualiza el badge y deja el mapa usable<br>• CANCELLED en vivo o al cargar → todo deshabilitado, aviso y enlace de vuelta | RTL | `16-…` (24 fallan) | `17-…` |
| `FlightsView`:<br>• el cupo se actualiza en el lugar con resaltado y sin toast<br>• con 2 pasajeros, el vuelo se oculta al bajar a 1 y vuelve con 2 (Q16)<br>• estado vacío si el único vuelo se queda sin cupo<br>• sección de vuelta<br>• vuelos fuera de pantalla y eventos antes de buscar se ignoran | RTL | `16-…` | `17-…` |
| **Dos y tres contextos:**<br>• A bloquea 2 → B los ve bloqueados con transición y C ve el cupo −2 en la lista<br>• A libera 1 con `×` → B lo ve libre y C ve −1<br>• B toma ese asiento y A lo ve bloqueado<br>• al final, C vuelve al cupo original<br>• un PATCH a CANCELLED bloquea B en vivo y el enlace del aviso lleva a `/` | Playwright | `18-playwright-red.txt` (fallan esperando `flight.join`) | `19-playwright-green.txt` (25 en verde) |

**Totales (`34-test-cov.txt`):** shared 78, backend 380 (194 unit + 186 e2e), frontend 238, Playwright 25.

**Cobertura (líneas):**
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` (+ `dto`, `ports`) | 100 | ≥ 80 % |
| `backend/src/seats/adapters` | 97,5 | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |
| `frontend/src/views/seats`, `views/flights` | 100 | — |

## 4. Evidencias
Todas están en `reports/evidence/s5/`.

| Comando / acción | Resultado | Archivo |
|---|---|---|
| Playwright, 3 contextos | A con 2 propios; B con los 2 bloqueados y el anillo; C con el cupo −2 resaltado; B con 1B a mitad de la transición a libre | `20` a `23` |
| Playwright, cancelación | aviso, cabina atenuada y panel deshabilitado | `24-playwright-realtime-b-cancelled.png` |
| Chrome real (API 3001 y Vite 5174 propios sobre la base de desarrollo, ya detenidos): dos pestañas en SK051-1218 | B ve al instante 1B y 1C bloqueados por A | `25-browser-b-sees-a-locks.jpg` |
| Chrome real, **reconexión:** se detuvo el API, se borró en Redis la llave de 1C (como si hubiera vencido sin aviso), se esperó y se levantó de nuevo el API | B pasó solo a 1C libre (reconcilió con `GET /seats`); después A liberó 1B y B lo recibió en vivo con `data-highlighted`, así que la pestaña volvió a entrar a la sala. Sin errores de consola | `26-browser-b-reconciled-after-api-restart.jpg` |
| Chrome real, cancelación con un PATCH | aviso alineado al ancho del mapa y del panel (desviación 4). El vuelo volvió a SCHEDULED y no queda ninguna llave suya en Redis de desarrollo | `27-browser-b-cancelled-live.jpg` |
| `npm run typecheck`, `npm run lint`, `check:hex` | 0 errores; 0 coincidencias | `30-…`, `31-…`, `32-…` |
| `git diff --stat dd27dbc -- spec.md` | vacío | `33-spec-diff.txt` |
| `npm run test:cov` | en verde | `34-test-cov.txt` |

## 5. Checklist de completitud
- [x] Salas `flight:{id}` con join y leave validados (UUID v4, ack, una por socket) (`15`)
- [x] `seat.locked`, `seat.released` y `flight.availability_changed` propagados a quien corresponde; estado también a la sala del vuelo (`15`, `19`)
- [x] Reconciliación al reconectar (`17`, `26`)
- [x] Transición visible y aviso de vuelo cancelado (`17`, `21`, `23`, `24`, `27`)
- [x] Lista de HU1 actualizada en vivo con la regla Q16 al pintar (`17`, `22`)
- [x] Prueba con 2 contextos en verde, con evidencia (`19` a `24`)
- [x] Gate común superado (`30` a `34`)
- [x] Reporte S5, commit y push

## 6. Desviaciones respecto al plan
Las propuestas D1 a D10 del checklist se aprobaron antes de empezar y no se repiten aquí. Estas son las decisiones tomadas durante la implementación:

| # | Desviación | Justificación | Aprobada por |
|---|---|---|---|
| 1 | La spec de Playwright define `FLIGHT_JOIN = 'flight.join'` como literal en lugar de importarlo de `@skysworn/shared`. | Playwright carga `shared` como CommonJS y no encuentra exportaciones con nombre (`SyntaxError` en el primer rojo). Las specs existentes solo importan tipos. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 2 | La prueba de S3 "otra pestaña ve el asiento bloqueado y su clic recibe el toast de colisión" ahora corta el socket de la pestaña B (`route('**/socket.io/**', abort)`). | Con S5, B ve el bloqueo en vivo y nunca hace clic en un mapa viejo. Sin el corte, el caso dejaría de probar el 409 en el navegador real. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 3 | "Volver a la búsqueda" del aviso es un **enlace** con aspecto de botón secundario. El estilo se extrajo a `buttonStyles.ts` (`buttonClassName`). | Lleva a otra página, así que semánticamente es un enlace. Exportar la función desde `Button.tsx` rompía la regla de lint `react-refresh/only-export-components`. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 4 | El aviso de cancelación mide lo mismo que el mapa y el panel (`max-w-lg`, y `53.5rem` desde `lg`), no todo el ancho. | En la primera captura (1280 px) el aviso llegaba a 1200 px mientras el contenido de abajo terminaba en unos 856 px, y su borde derecho no se alineaba con nada. | IA (regla de `~/AGENTS.md`: cuidar el detalle visual); **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 5 | Con el vuelo cancelado, la cabina completa (también la leyenda) se atenúa al 60 %. | Un asiento disponible deshabilitado se ve igual que uno habilitado: sin atenuar, el bloqueo no se notaba en la captura. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 6 | `FlightsView` resalta la tarjeta cuando cambia el cupo, pero no muestra un toast. | En la demo de dos pestañas cada bloqueo y cada liberación cambian el cupo: un toast por clic sería ruido. El cambio de estado (HU1) sí conserva su toast. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |
| 7 | El simulador de estado lista solo los vuelos visibles (los mismos que filtra Q16). | Así el simulador nunca ofrece un vuelo que no está en pantalla. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |

**Corrección a la nota de S2 (D4).** El hallazgo 2 de `slice-02-report.md` decía que la rama "Agotado / Sin cupos" de `FlightCard` se alcanzaría con la caída de cupos de `flight.availability_changed`. Con Q16 no es así: un cupo en 0 siempre es menor que `passengers` (≥ 1), así que el vuelo se **oculta**. La rama se conserva y solo se alcanza con un estado `SOLD_OUT` o `CANCELLED` del simulador (HU1).

### 6.1 Cierre de S5 (2026-12-13)
La persona responsable del repositorio aprobó las desviaciones 1 a 7, la corrección de la nota de S2 y la deuda de la sección 7 (incluida D9), y **dio por cerrada S5** sin pendientes.

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| **D9, aprobada como deuda (confirmada al cerrar S5):** un evento que llega mientras el `GET /seats` inicial está en vuelo se descarta. Si la respuesta se tomó antes del evento, el mapa queda desactualizado hasta el siguiente evento de ese asiento o la siguiente reconexión. La ventana es de milisegundos al montar | Baja | — |
| La disponibilidad se calcula de forma asíncrona, después de la respuesta HTTP. Con dos cambios casi simultáneos del mismo vuelo, los eventos pueden llegar en otro orden y dejar un cupo viejo hasta el siguiente cambio (es la deuda "sin control de orden de eventos" de HU1) | Baja | — |
| Cada cambio de bloqueo hace un `COUNT` en PostgreSQL y un SCAN en Redis para recalcular el cupo. Es aceptable a escala de demo; con mucho tráfico conviene agrupar o cachear | Baja | — |
| Heredadas: panel lejos en pantallas angostas, *hover* Durazno y axe sobre el panel con asientos propios | Media / Baja | S7 (T7.1 a T7.3) |

## 8. Riesgos y siguientes pasos
- La verificación en el navegador usó un API (3001) y un Vite (5174) propios sobre la base de desarrollo, ya detenidos. SK051-1218 volvió a SCHEDULED y no queda ninguna llave suya en Redis.
- Siguiente etapa: **S6, expiración automática y contador regresivo.** El worker solo tiene que emitir `seat.released` (EXPIRED): el gateway y el listener de disponibilidad ya lo reenvían, y el mapa ya saca de "Tu selección" un asiento propio liberado por el servidor.
