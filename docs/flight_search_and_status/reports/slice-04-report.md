# Reporte técnico — S4 Tiempo real con Socket.io

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu1-flight-search-realtime` / `9ce0c51` |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-12 (orden de ejecución de la etapa 4) |

## 1. Resumen
Cada cambio de estado se propaga al instante a todas las pestañas suscritas. `RealtimeGateway` escucha el evento interno `flight.status_changed`, que ya emitía S3 después de persistir, y lo reenvía a la sala `flights:feed`. Los clientes entran y salen de la sala con `flights:subscribe` / `flights:unsubscribe` (A8), y el servidor confirma con un ack. Solo el origen `FRONTEND_ORIGIN` puede abrir el socket.

En la UI, `useFlightSocket` abre una conexión por vista y se suscribe en cada `connect`. `FlightsView` aplica el evento in-place con `applyStatusChange`, en la ida o en la vuelta. La tarjeta afectada se resalta 2 s y un toast `aria-live="polite"` anuncia "Vuelo SK011-1214 ahora está Retrasado". Los eventos de vuelos que no están en pantalla se ignoran y los filtros no cambian. Tras una reconexión, la vista repite la búsqueda con los mismos filtros para recuperar lo que se perdió durante la caída.

**Demostrable:** dos ventanas con BOG → MDE; en una, el simulador marca un vuelo como Retrasado; la otra cambia el badge, resalta la tarjeta y muestra el toast sin recargar.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| shared | `src/events.ts` | `FLIGHTS_SUBSCRIBE` / `FLIGHTS_UNSUBSCRIBE` (T4.1, A8) |
| backend | `src/realtime/realtime.gateway.ts`, `realtime.module.ts` | Gateway con sala `flights:feed` y ack `true` (T4.2); `@OnEvent(FLIGHT_STATUS_CHANGED)` → `server.to('flights:feed').emit(...)` con exactamente los 3 campos del payload (T4.3) |
| backend | `src/realtime/origin-restricted-io.adapter.ts`, `src/app.factory.ts` | Adaptador Socket.io: CORS al origen del front, `allowRequest` que rechaza otros orígenes (403), mensajes ≤ 10 kb (A1) |
| backend | `jest-cov.config.ts`, `package.json` | Umbral ≥ 80 % para `src/realtime/`; `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io` 4 y `socket.io-client` (dev) |
| frontend | `src/views/flights/results.ts` | `findFlight` y `applyStatusChange` puros: misma referencia si el vuelo no está o el estado no cambia (T4.4) |
| frontend | `src/hooks/useFlightSocket.ts` | Conexión al origen de `VITE_API_URL`; suscripción en cada `connect`; `onReconnect` solo tras una desconexión; handlers por ref; limpieza al desmontar (T4.5) |
| frontend | `src/views/flights/FlightsView.tsx` | Aplica eventos, resalta y anuncia; en la reconexión repite la última búsqueda (T4.6) |
| frontend | `src/hooks/useHighlight.ts`, `FlightCard.tsx`, `FlightResultsSection.tsx` | Resaltado de 2 s (borde y anillo naranja, `data-highlighted`) (T4.7). El toast reutiliza `ui/Toast` de S3 |
| frontend | `FlightCard.tsx` | Columna de precio y acción con ancho fijo (`sm:w-52`). Lo encontró la prueba en navegador: "Vuelo cancelado" ensanchaba la columna y desalineaba el separador y las horas de esa tarjeta respecto a las demás |
| frontend | `src/test/fakeSocket.ts`, `src/test/setup.ts` | `socket.io-client` simulado de forma global: ninguna prueba abre una conexión real |
| docs | `docs/architecture.md`, `docs/ia.md`, `plan.md` | Módulo `realtime`, control de origen del WebSocket, diagrama del flujo en tiempo real, bitácora y checklist |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| Constantes `flights:subscribe` / `flights:unsubscribe` | contrato (Vitest) | `evidence/s4/01-shared-red.txt` | `01b-shared-green.txt` |
| Dos clientes `socket.io-client` reales suscritos reciben el payload exacto (`updatedAt` = `updated_at` de Postgres, solo 3 llaves) tras un PATCH real | integración (Jest, Postgres/Redis reales) | `02-backend-e2e-red.txt` | `02b-backend-e2e-green.txt` |
| Un cliente conectado sin suscribirse no recibe nada; tras `flights:unsubscribe` deja de recibir; suscribirse dos veces no duplica eventos | integración | `02-…-red.txt` | `02b-…` |
| 120 `flights:subscribe` desde 2 clientes reciben ack (el rate limit HTTP no frena los mensajes de sala) | integración | pasa antes y después (ver desviación 3) | `02b-…` |
| Handshake desde un origen distinto de `FRONTEND_ORIGIN` → rechazado | integración | pasa sin servidor; **mutación** con `allowRequest` que acepta todo → falla (`02c-origin-mutation-red.txt`) | `02b-…` |
| `applyStatusChange` en ida, en vuelta, id desconocido y mismo estado (misma referencia), sin mutar; `findFlight` | unit (Vitest) | `03-frontend-red.txt` | `03b-frontend-green.txt` |
| `useFlightSocket`: un socket al origen de la API; se suscribe al conectar sin re-consulta; tras una caída se suscribe de nuevo y pide una sola re-consulta; usa el handler más reciente sin reconectar; desmontar desconecta y quita listeners | RTL (`renderHook`) | `03-…-red.txt` | `03b-…` |
| `FlightsView`: actualización in-place + resaltado + toast `aria-live`; vuelo de la vuelta; filtros intactos; eventos de vuelos fuera de pantalla y antes de buscar ignorados; el resaltado dura ~2 s; reconexión → re-consulta con los mismos filtros, sin "Buscando…" y reconciliando; si la re-consulta falla se conservan los resultados; una búsqueda fallida se reintenta al reconectar; sin búsqueda previa no se consulta | RTL | `03-…-red.txt` | `03b-…` |

**Totales:** backend 105 unitarias + 81 e2e/integración (antes 105 + 75) · frontend 133 (antes 111) · shared 22 (antes 20).

**Cobertura (`npm run test:cov`, `evidence/s4/07-test-cov.txt`):**
| Módulo | % líneas | Meta |
|---|---|---|
| `shared` | 100 % | ≥ 80 % |
| `backend/src/realtime` | 100 % | ≥ 80 % |
| `backend/src/flights` | 98,73 % | ≥ 80 % |
| backend total | 99,43 % | ≥ 80 % |
| `frontend/src` | 99,24 % (`hooks` 100 %, `views/flights` 99,27 %) | ≥ 80 % |

## 4. Evidencias
Todas en `docs/flight_search_and_status/reports/evidence/s4/` (rutas locales reemplazadas por `<repo>`; salidas sin códigos de color).

| Comando | Resultado | Archivo |
|---|---|---|
| `npm run test:e2e` | 13 suites, 81 pruebas; gateway en verde | `02b-backend-e2e-green.txt` |
| `npm test -w frontend` | 18 archivos, 133 pruebas | `03b-frontend-green.txt` |
| `curl` al handshake de Socket.io con `Origin` permitido / ajeno / sin `Origin` | 200 con `maxPayload: 10240` / 403 / 403 | `08-curl-handshake.txt` |
| `npm run typecheck` / `npm run lint` + `prettier --check` | 0 errores / 0 warnings / sin diferencias | `04-typecheck.txt`, `05-lint.txt` |
| `npm run build` | build de los 3 workspaces | `06-build.txt` |
| `npm run test:cov` | umbrales cumplidos, incluido el nuevo de `src/realtime/` | `07-test-cov.txt` |
| `npm run check:hex` | 0 coincidencias | `09-check-hex.txt` |
| `git diff --stat docs/flight_search_and_status/spec.md` | vacío | `10-spec-diff.txt` |

**Prueba en navegador (IA, Chrome, build de esta etapa en `:3002` / `:5174`):**
1. **Dos pestañas, misma búsqueda** BOG → MDE del 14-dic. En la pestaña A, el simulador marcó SK011-1214 como Retrasado. En la pestaña B, sin recargar (`performance.getEntriesByType('navigation').length = 1`), la tarjeta pasó a "Retrasado", con el borde naranja y el toast "Vuelo SK011-1214 ahora está Retrasado" (`11-browser-other-tab-delayed.jpg`). La pestaña A también se actualizó.
2. **Caída y reconexión:** se detuvo el backend. Con el backend caído, SK012-1214 se canceló directo en Postgres, así que ese cambio no generó evento. Tras 5 s se levantó de nuevo. Las dos pestañas reconectaron solas, repitieron la búsqueda y mostraron SK012 como "Cancelado" con "Vuelo cancelado" deshabilitado. Los filtros siguieron en BOG / MDE / 2026-12-14 y no hubo recarga (`12-browser-reconnect-reconciled.jpg`).
3. **Ajuste visual encontrado:** en la captura 12 la tarjeta cancelada tiene la columna derecha más ancha y el separador y las horas desalineados respecto a las demás. Se corrigió con un ancho fijo y se verificó con HMR (`13-browser-card-column-aligned.jpg`).
4. Consola sin errores en ambas pestañas. SK011 y SK012 se devolvieron a SCHEDULED.

Los procesos antiguos en 3000/5173 (PIDs 2340 y 6632, anteriores a esta sesión) siguen activos y no se tocaron. Al terminar se detuvieron los servidores de esta sesión en `:3002` / `:5174`.

## 5. Checklist de completitud S4
- [x] Gateway con sala `flights:feed` y listener del bus interno
- [x] Evento recibido por todos los clientes suscritos (probado con 2 clientes reales)
- [x] Actualización in-place en outbound/inbound conservando filtros
- [x] Eventos de vuelos fuera de pantalla ignorados
- [x] Re-consulta automática tras reconexión (RTL + caída real del backend en Chrome)
- [x] Resaltado y toast accesible
- [x] Gate común superado (cobertura de `realtime` 100 %)
- [x] Reporte S4 escrito y commit realizado

## 6. Desviaciones respecto al spec y al plan
| # | Desviación | Justificación | Decidida por |
|---|---|---|---|
| 1 | El handshake de Socket.io se rechaza (403) si el `Origin` no es `FRONTEND_ORIGIN`, aunque venga por websocket o no traiga `Origin`. El plan solo pedía "CORS al origen del front" | El navegador no aplica CORS al upgrade de WebSocket, así que con solo CORS cualquier página podría abrir el socket. La regla vive en un adaptador porque el decorador `@WebSocketGateway` no puede leer `ConfigService` | IA |
| 2 | `flights:subscribe` y `flights:unsubscribe` responden con ack `true` | Permite a un cliente saber que ya está en la sala. Las pruebas lo usan para no depender de esperas fijas. El front no lo necesita | IA |
| 3 | No se agregó `@SkipThrottle` al gateway | Se sospechaba que el `ThrottlerGuard` global compartiría un solo cupo entre todos los sockets (`req.ip` no existe en WS). La prueba con 120 suscripciones de 2 clientes pasó sin él, así que se descartó. La prueba queda como regresión | IA |
| 4 | Si un evento trae el mismo estado que ya está en pantalla, la tarjeta no cambia, pero sí se resalta y se anuncia | La pestaña que hizo el PATCH recibe tanto la respuesta HTTP como el evento, en cualquier orden. Si el toast sale siempre del evento, se anuncia una sola vez (cierra la desviación 8 de S3) | IA |
| 5 | La re-consulta tras reconectar no muestra "Buscando…" si ya hay resultados, y si falla los conserva. Si la última búsqueda había fallado (p. ej., servidor caído), se reintenta de forma visible | No hacer parpadear la lista por una reconexión, y recuperar sola la búsqueda que falló por la caída | IA |
| 6 | Ancho fijo de la columna de acción en `FlightCard` | Hallado en la prueba en navegador (ver §4.3). Viene de S3 | IA |

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| Sin control de orden de eventos (ya en el plan). `FlightDTO` no trae `updatedAt` para comparar | Baja | Objetivo posterior |
| Un evento pendiente entre que se detecta la caída y se re-consulta podría aplicarse sobre los datos recién traídos. Es el mismo caso que el anterior | Baja | Objetivo posterior |
| ~~Un backend apagado de forma ordenada (`app.close()`) podría cerrar los sockets con el motivo `io server disconnect`, y con ese motivo el cliente no reconecta solo~~ **Descartada (2026-12-13):** con socket.io 4.8.4, al cerrar el servidor con `io.close()` el cliente recibe `transport close` y queda en reconexión automática (`socket.active = true`). Solo un `socket.disconnect()` explícito del servidor produce `io server disconnect`, y el código no lo usa | — | — |
| La prueba de tiempo real en navegador fue manual; la automatización con 2 contextos de Playwright está planeada en S5 (T5.7) | Media | S5 |

## 8. Riesgos y siguientes pasos
- **Riesgo:** los procesos `npm run dev` antiguos en 3000/5173 siguen sirviendo un build anterior a S3 y S4; conviene detenerlos antes de una demo.
- **Siguiente:** S5. Playwright con 2 contextos (DELAYED → CANCELLED → SOLD_OUT), skeletons, estado vacío, swap, responsive a 640 px, stack Docker desde cero y documentación final.
