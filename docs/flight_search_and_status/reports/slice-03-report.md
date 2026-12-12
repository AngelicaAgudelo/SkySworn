# Reporte técnico — S3 Cambio de estado del vuelo (sin tiempo real)

| Campo | Valor |
|---|---|
| Fecha | 2026-12-12 |
| Rama / commit | `feat/hu1-flight-search-realtime` / commit `feat(s3)` de esta etapa (ver `git log`) |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-12 (orden de ejecución de la etapa 3) |

## 1. Resumen
El estado de un vuelo se cambia con `PATCH /api/flights/:id/status`. La API valida el UUID v4, el enum y que no haya campos extra. Responde 404 si el vuelo no existe y limita a 20 peticiones por minuto. Con `STATUS_SIMULATOR_ENABLED=false` la ruta responde exactamente igual que una inexistente. El cambio se guarda en una sola sentencia (`UPDATE … RETURNING`). Solo después de persistir se emite `flight.status_changed` en el bus interno, con el payload tipado de `shared/`. La respuesta es el `FlightDTO` con los cupos al día.

En la UI cada tarjeta muestra un badge semántico. El botón se deshabilita y muestra el motivo ("Vuelo cancelado" / "Sin cupos") si el vuelo no se puede seleccionar. Un simulador plegable permite cambiar el estado de cualquier vuelo cargado y reemplaza la tarjeta con la respuesta. "Seleccionar" muestra el toast de A7.

**Demostrable:** `npm run dev` → buscar BOG → MDE → abrir "Simulador de estado", elegir un vuelo y "Cancelado" → badge rojo y botón "Vuelo cancelado" deshabilitado.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| backend | `src/flights/dto/update-flight-status.dto.ts` | `status` obligatorio y restringido al enum `FlightStatus`; campos extra rechazados por el ValidationPipe global (T3.1) |
| backend | `src/common/pipes/uuid.pipe.ts` | `parseUuidV4(field)`: `ParseUUIDPipe` v4 con el formato de error A2 (`errors[].field = id`) (T3.1) |
| backend | `src/flights/flights.repository.ts` | `updateStatus(id, status)`: CTE `UPDATE … RETURNING` + conteo de asientos de la fila actualizada en una sentencia; `null` si no existe |
| backend | `src/flights/flights.service.ts` | `updateStatus`: 404 → emite `FLIGHT_STATUS_CHANGED` `{ flightId, status, updatedAt }` tras persistir → `FlightDTO` con bloqueos de Redis (T3.2) |
| backend | `src/flights/flights.controller.ts`, `status-simulator.guard.ts` | `PATCH /api/flights/:id/status`, throttle 20/min, guard del flag (A6) (T3.3) |
| backend | `src/app.module.ts`, `package.json` | `EventEmitterModule.forRoot()`; dependencia `@nestjs/event-emitter` 3 |
| frontend | `src/components/ui/StatusBadge.tsx`, `statusLabels.ts` | Badge con tokens: A tiempo (marfil), Retrasado (durazno), Cancelado (rojo sólido), Agotado (contorno rojo) (T3.4) |
| frontend | `src/views/flights/flightStatus.ts` | `effectiveStatus` (0 cupos → Agotado; cancelado siempre gana) y `canSelectFlight` (T3.5) |
| frontend | `src/views/flights/components/FlightCard.tsx`, `FlightResultsSection.tsx` | Badge, botón deshabilitado con el motivo, `onSelect` hacia la vista; sin conteo de cupos si no se puede seleccionar (T3.6) |
| frontend | `src/components/ui/Toast.tsx`, `FlightsView.tsx` | Toast con región `aria-live="polite"` siempre montada; "Seleccionar" → "Selección de asientos disponible próximamente" (A7) |
| frontend | `src/views/flights/components/StatusSimulator.tsx`, `results.ts`, `services/flights.service.ts` | Panel `<details>` plegable; `updateFlightStatus` (id codificado en la ruta); `replaceFlight` inmutable; error visible con `role="alert"` (T3.7) |
| frontend | `src/components/ui/Button.tsx` | Hallado en la prueba en navegador: el primario deshabilitado (coral al 50 %, texto blanco) tenía contraste ≈ 2:1 y "Vuelo cancelado" casi no se leía. Ahora se ve en marfil con texto atenuado y borde suave. Afecta también a "Buscar vuelos" deshabilitado |
| frontend / infra | `vite.config.ts`, `vite-env.d.ts`, `src/config.ts`, `Dockerfile`, `docker-compose.yml`, `.env.example` | Un solo flag `STATUS_SIMULATOR_ENABLED` para backend y frontend (ver desviación 3); Vitest con valores fijos de entorno |
| docs | `docs/architecture.md`, `docs/ia.md`, `plan.md` | Módulos nuevos, diagrama del flujo de cambio de estado, bitácora y checklist |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `UpdateFlightStatusDto`: 4 estados válidos, `LANDED`, minúsculas, sin `status`, campo extra | unit (Jest) | `evidence/s3/01-backend-unit-red.txt` | `01b-backend-unit-green.txt` |
| `parseUuidV4`: v4 válido; `abc`, UUID v1 y UUID nulo → 400 con `field: id` | unit | `01-…-red.txt` | `01b-…-green.txt` |
| `FlightsService.updateStatus`: un emit con payload exacto e ISO; emit solo después de que se resuelve la persistencia; 404 sin emit ni Redis | unit | `01-…-red.txt` | `01b-…-green.txt` |
| 400 del plan: `id=abc`, UUID v1, `status=LANDED`, sin `status`, campo extra (sin evento en todos); cuerpo array → 400; la fila no cambia | e2e (Postgres real) | `02-backend-e2e-red.txt` | `02b-backend-e2e-green.txt` |
| 404 con UUID v4 inexistente, sin evento | e2e | `02-…-red.txt` | `02b-…` |
| 200: `FlightDTO` de 9 campos con cupos (120 − 4 BOOKED), fila en Postgres cambiada (consulta directa), `updated_at` avanzó, un solo evento con `updatedAt` = `updated_at` de la BD; transición libre CANCELLED → SCHEDULED; el estado nuevo aparece en `GET /api/flights` | e2e | `02-…-red.txt` | `02b-…` |
| Throttle: petición 21 en un minuto → 429 con `Retry-After` | e2e | `02-…-red.txt` | `02b-…` |
| Flag apagado → 404 idéntico al de ruta inexistente; la fila no cambia; la búsqueda sigue funcionando | e2e | pasa antes de implementar (aún no existe la ruta) → **mutación**: con el guard roto falla (`02c-flag-mutation-red.txt`) | `02b-…` |
| Matriz `canSelectFlight` (4 estados × 0 y > 0 cupos) y `effectiveStatus`; `replaceFlight` (outbound, inbound, id desconocido = misma referencia, sin mutar) | unit (Vitest) | `03-frontend-red.txt` | `03b-frontend-green.txt` |
| `StatusBadge` (etiquetas y tokens, sin hex); `Toast` (región viva previa al mensaje, cierre a los 4 s, un id nuevo reinicia el tiempo) | RTL | `03-…-red.txt` | `03b-…` |
| `FlightCard`: badge "A tiempo"; DELAYED sigue habilitado; CANCELLED / SOLD_OUT / 0 cupos → badge, botón deshabilitado con motivo, clic sin efecto, sin conteo de cupos | RTL | `03-…-red.txt`, `03c-seats-hidden-red.txt` | `03b-…` |
| `StatusSimulator`: plegado hasta abrir, opciones de vuelos y estados, aplica y reporta el vuelo, muestra el error de la API, descarta un vuelo que ya no está en la lista | RTL | `03-…-red.txt` | `03b-…` |
| `FlightsView`: "Seleccionar" → toast; el simulador actualiza la tarjeta sin tocar los filtros; oculto con el flag apagado o sin vuelos | RTL | `03-…-red.txt` | `03b-…` |
| `updateFlightStatus`: PATCH, JSON, id codificado | unit | `03-…-red.txt` | `03b-…` |

**Totales:** backend 105 unitarias + 75 e2e/integración (antes 90 + 61) · frontend 111 (antes 71) · shared 20.

**Cobertura (`npm run test:cov`, `evidence/s3/07-test-cov.txt`):**
| Módulo | % líneas | Meta |
|---|---|---|
| `shared` | 100 % | ≥ 80 % |
| `backend/src/flights` | 98,73 % (`dto` 100 %, `status-simulator.guard.ts` 100 %) | ≥ 80 % |
| `backend/src/common/pipes` | 100 % | ≥ 80 % |
| backend total | 99,39 % | ≥ 80 % |
| `frontend/src` | 99,25 % (`components/ui` 100 %, `views/flights` 99,56 %) | ≥ 80 % |

## 4. Evidencias
Todas en `docs/flight_search_and_status/reports/evidence/s3/` (rutas locales reemplazadas por `<repo>`).

| Comando | Resultado | Archivo |
|---|---|---|
| `curl -X PATCH …/api/flights/<id>/status -d '{"status":"DELAYED"}'` | 200 `FlightDTO` con `DELAYED` | `08-curl.txt` |
| `psql -c "select status, updated_at from flights where id='<id>'"` | `DELAYED`, `updated_at` de 21:37 → 23:39 | `08-curl.txt` |
| `curl -X PATCH …/api/flights/not-a-uuid/status` | 400 `field: id` | `08-curl.txt` |
| `curl` con `LANDED` / con `availableSeats` / UUID v4 inexistente | 400 `status` / 400 `availableSeats` / 404 "Vuelo no encontrado" | `08-curl.txt` |
| `npm run typecheck` / `npm run lint` / `npx prettier --check .` | 0 errores / 0 warnings / sin diferencias | `04-typecheck.txt`, `05-lint.txt` |
| `npm run build` | build de los 3 workspaces | `06-build.txt` |
| `npm run test:cov` | backend 23 suites (180 pruebas), shared 20, frontend 111; umbrales cumplidos | `07-test-cov.txt` |
| `npm run check:hex` | 0 coincidencias | `09-check-hex.txt` |
| `git diff --stat docs/flight_search_and_status/spec.md` | vacío | `10-spec-diff.txt` |

**Prueba en navegador (IA, Chrome, build de esta etapa):** búsqueda BOG → MDE del 14-dic. Desde el simulador se marcó SK011 como Cancelado, SK012 como Agotado y SK013 como Retrasado. Cada tarjeta cambió al instante y los filtros se conservaron. SK013 (Retrasado) mantiene "Seleccionar", y el clic muestra el toast (`11-browser-delayed-toast.jpg`). Tras recargar y volver a buscar, los estados siguen ahí porque se leen de Postgres (`12-browser-cancelled-soldout-after-reload.jpg`). La consola quedó sin errores. Los vuelos de la demo se devolvieron a SCHEDULED.

Durante la prueba aparecieron dos defectos que se corrigieron:
- el botón deshabilitado no se leía bien (ver §2, `Button.tsx`);
- una tarjeta "Agotado" decía "120 cupos disponibles", porque el backend no deriva SOLD_OUT de los cupos (Q4). Ahora el conteo se oculta cuando el vuelo no se puede seleccionar. Hay una prueba nueva, con su rojo en `03c-seats-hidden-red.txt`.

**Entorno de la prueba manual:** los puertos 3000 y 5173 estaban ocupados por un `npm run dev` anterior a esta sesión (PIDs 2340 y 6632, con el `dist` viejo del backend). Esos procesos respondían 404 "Cannot PATCH" y por eso **no sirven como evidencia**. No se detuvieron porque no los inició esta sesión. La verificación se hizo con este build en `:3002` / `:5174`, y en el log se ve `Mapped {/api/flights/:id/status, PATCH}`.

## 5. Checklist de completitud S3
- [x] PATCH con validación de UUID v4, enum y sin campos extra
- [x] 404 para vuelo inexistente
- [x] Persistencia verificada en Postgres (e2e con consulta directa + `psql`)
- [x] Evento `flight.status_changed` emitido una vez, después de persistir, con payload tipado de `shared/`
- [x] Flag del simulador y rate limit probados (flag con prueba de mutación)
- [x] Badges semánticos y reglas de habilitación (incluye 0 cupos)
- [x] Simulador usable desde la UI (probado en Chrome)
- [x] Gate común superado
- [x] Reporte S3 escrito y commit realizado

## 6. Desviaciones respecto al spec y al plan
| # | Desviación | Justificación | Decidida por |
|---|---|---|---|
| 1 | T3.2 decía "buscar → 404 → guardar". Se hace un único `UPDATE … RETURNING` (CTE) que devuelve la fila con sus cupos, o nada si no existe | Elimina la carrera entre comprobar y guardar, y es un solo viaje a la BD. `updated_at = now()` se fija en la sentencia: avanza aunque el estado no cambie, así que el evento siempre lleva una hora real | IA |
| 2 | El UUID inválido devuelve `errors: [{ field: "id", message: "Debe ser un UUID v4" }]` en vez del mensaje por defecto de `ParseUUIDPipe` | Mismo formato A2 que el resto de errores 400 | IA |
| 3 | El frontend lee el mismo `STATUS_SIMULATOR_ENABLED` del backend. Vite pasa a usar el `.env` raíz (`envDir`) y expone esa variable (`envPrefix`); en Docker llega como `ARG`. Apagado por defecto, igual que en el backend | Un solo interruptor para la API y el panel, sin dos variables que puedan quedar desalineadas. De paso, la sección "Frontend (Vite)" del `.env` raíz, que antes Vite ignoraba, ahora sí aplica. Vitest fija `VITE_API_URL` y el flag para que el `.env` local no cambie los resultados (comprobado con un `.env` alterado) | IA |
| 4 | `ui/Toast` se crea en S3 (el plan lo ubicaba en T4.7) | A7 necesita el toast para "Seleccionar". S4 lo reutiliza | IA |
| 5 | Con el flag apagado, la ruta responde 404 con el mismo cuerpo que Nest da a una ruta inexistente (`Cannot PATCH …`), incluso con un UUID inválido | A6: que la ruta "no exista". El guard corre antes de los pipes | IA |
| 6 | Los vuelos no seleccionables no muestran el conteo de cupos; el botón dice "Vuelo cancelado" o "Sin cupos" | Evita una tarjeta "Agotado" con "120 cupos disponibles" (Q4: SOLD_OUT no se deriva en BD) | IA |
| 7 | El primario deshabilitado pasa a marfil con texto atenuado (antes, coral al 50 %) | El texto del motivo tiene que leerse (contraste ≈ 6:1 en vez de ≈ 2:1) | IA |
| 8 | No se emite un toast de éxito en la pestaña que aplica el cambio | La tarjeta cambia a la vista. En S4 el evento por Socket.io también llegará a esta pestaña y mostrará el toast, así que no habrá duplicado | IA |

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| PATCH sin autenticación (solo flag + rate limit), ya registrada en el plan (Q5) | Alta (aceptable en demo) | Objetivo posterior |
| Un vuelo DELAYED con 0 cupos se muestra como "Agotado" y pierde la señal de retraso | Baja | S5 (UX) |
| Si falla la consulta de bloqueos a Redis después de persistir y emitir, el PATCH responde 500 aunque el cambio quedó guardado | Baja | S5 |

## 8. Riesgos y siguientes pasos
- **Riesgo:** los procesos `npm run dev` antiguos en 3000/5173 siguen sirviendo un build previo; conviene detenerlos antes de la siguiente demo.
- **Siguiente:** S4, tiempo real con Socket.io. El listener se conecta a `FLIGHT_STATUS_CHANGED` (ya emitido) y la UI reutiliza `Toast` y un reductor análogo a `replaceFlight`.
