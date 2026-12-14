# Reporte técnico — S2 Dashboard estático

| Campo | Valor |
|---|---|
| Fecha | 2026-12-14 |
| Rama / commit | `feat/hu4-flight-status-dashboard` / `1cb98e8` (código y pruebas), `ff49106` (helper de axe) y `212bff9` (reporte y evidencia) |
| Autoría | AngelicaAgudelo + IA (ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13, con A6, A10–A12 y las resoluciones R1 a R13 |

## 1. Resumen
`/flights/:flightId/dashboard` muestra la foto de ocupación que devuelve `GET /api/flights/:flightId/metrics`, con la identidad de SkySworn:
- un encabezado con el estado, el número de vuelo, la ruta y el horario en hora de Colombia;
- 4 tarjetas KPI: Disponibles con su %, Bloqueados, Ocupados, y Ocupación confirmada con la demanda activa y la barra global;
- el desglose Business/Economy, cada cabina con su barra;
- una leyenda;
- un banner si el vuelo ya viene SOLD_OUT o CANCELLED.

**Estados especiales:** la carga usa skeleton. El 404 y el 400 muestran "Vuelo no encontrado". El 503 y los errores de red muestran el mensaje con "Reintentar".

**Navegación:**
- desde cada `FlightCard` ("Ver ocupación", en todos los estados);
- desde el mapa de asientos ("Ver ocupación en vivo");
- desde el dashboard hacia el mapa de asientos (`?passengers=1`) y de vuelta a la búsqueda.

**Verificación en vivo:** en Chrome, sobre Docker reconstruido con este código, los números coinciden con `curl`. El 404, el 503 (con Redis detenido, y "Reintentar" después de reiniciarlo) y los dos banners funcionan, la consola queda limpia y no hay desborde a 1280 ni a 640 px. Todavía no hay tiempo real: llega en S3.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| frontend | `services/flights.service.ts` | `getFlightMetrics(flightId, signal)`, que codifica el id en la ruta |
| frontend | `routes.ts`, `App.tsx` | `dashboardPath()` y la ruta `/flights/:flightId/dashboard` |
| frontend | `views/dashboard/FlightDashboardView.tsx` | Estados `loading`, `success` y `error` (404/400 → no encontrado; otro → "Reintentar"), con `AbortController` y el título "SkySworn — Ocupación" (A10) |
| frontend | `views/dashboard/components/` | `DashboardHeader`, `ClosedFlightBanner` (A11), `OccupancyKpiGrid`, `OccupancyBar` (`role="img"`, orden ocupados → bloqueados → disponibles, Q15), `CabinBreakdownCard`, `OccupancyLegend`, `OccupancySwatch` y `DashboardSkeleton` |
| frontend | `views/dashboard/occupancyStates.ts` | Orden, etiquetas, tokens (de `seatStyles`, R1) y `describeCounts` para los `aria-label`, con singular y plural |
| frontend | `views/dashboard/format.ts` | `formatPercent` (`es-CO`, 1 decimal fijo, U+202F antes de `%`, Q14) y `availableRate` = `100 − activeDemandRate` (0 sin asientos, R3) |
| frontend | `views/seats/components/seatStyles.ts` | `APPEARANCE_FILL` (relleno por estado), del que ahora se arma `APPEARANCE_STYLES` sin cambiar sus clases (D-S2-1) |
| frontend | `views/flights/components/FlightCard.tsx` | Enlace "Ver ocupación" bajo el botón, en todos los estados (Q7) |
| frontend | `views/seats/SeatMapView.tsx` | Enlace "Ver ocupación en vivo" bajo el resumen del vuelo, en el encabezado (R9) |
| frontend | `vite.config.ts` | Umbral `src/views/dashboard/**: { lines: 80 }` (Q18, R13) |
| frontend (pruebas) | `FlightCard.test.tsx` | Los `render` existentes se envuelven en `MemoryRouter` (R8), sin cambiar ninguna aserción |
| e2e | `frontend/e2e/dashboard.spec.ts` | Navegación real y números contra el API, el layout a 640 px y el 404/400 (R12) |
| e2e | `frontend/e2e/support/axe.ts`, `frontend/e2e/axe-helper.spec.ts` | `expectNoAxeViolations` espera a que terminen las transiciones y animaciones finitas antes de auditar; con eso se corrige la intermitencia de `checkout-polish.spec.ts` (D-S2-6) |
| docs | `docs/architecture.md`, `docs/ia.md` | La fila de `views/dashboard/` y la bitácora |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `flights.service.test.ts` › `getFlightMetrics`: URL, método, `signal` e id codificado | unit | `01-red-…` (`getFlightMetrics is not a function`) | ✔ |
| `views/dashboard/format.test.ts`: `formatPercent` con 5 valores y U+202F; `availableRate` como complemento, en los extremos y sin asientos | unit | `01-red-…` (módulo inexistente) | ✔ |
| `FlightDashboardView.test.tsx` (19 casos) | RTL | `01-red-…` (módulo inexistente) | ✔ |
| `FlightCard.test.tsx`: "Ver ocupación" → `/flights/:id/dashboard` en SCHEDULED, DELAYED, SOLD_OUT, sin cupos y CANCELLED | RTL | `01-red-…` (5 fallos) | ✔ |
| `SeatMapView.test.tsx`: "Ver ocupación en vivo" dentro del `<header>` | RTL | `01-red-…` | ✔ |
| `App.test.tsx`: la ruta del dashboard | RTL | `01-red-…` | ✔ |
| `e2e/dashboard.spec.ts`: búsqueda → tarjeta → dashboard con los conteos de `GET /metrics` → mapa → "Ver ocupación en vivo" → "Volver a vuelos"; UUID inexistente y malformado → "Vuelo no encontrado" | Playwright | `02-red-e2e-dashboard.txt` (2/2) | ✔ |
| `e2e/dashboard.spec.ts`: 640 px en 1 columna, sin desborde y con "Ver mapa de asientos" en una línea | Playwright (regresión) | `03-red-e2e-640-header.txt` (70 px > 46) | ✔ |
| `e2e/axe-helper.spec.ts`: un botón que se habilita con una transición de 2 s; la auditoría no debe medir los colores intermedios | Playwright (regresión) | `14-red-axe-helper-transition.txt` (`color-contrast: button` con el helper original) | ✔ |

Los 19 casos de `FlightDashboardView.test.tsx` cubren:
- el skeleton y el `role="status"` de la carga;
- el encabezado y el título de la pestaña (que se restaura al salir);
- los KPI y sus porcentajes `es-CO` con U+202F;
- la barra global con su orden, ancho, tokens y `aria-label`;
- la leyenda, en el mismo orden y con los mismos tokens;
- las dos cabinas;
- un segmento omitido cuando su conteo es 0, y un vuelo sin asientos;
- los enlaces;
- el banner de SOLD_OUT y de CANCELLED, y la ausencia de banner con SCHEDULED y DELAYED;
- 404 y 400 sin "Reintentar";
- 503 y error de red → "Reintentar" → éxito.

**Cobertura** (`npm run test:cov`, `evidence/s2/10-gate-test-cov.txt`):
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` | 100 % (`adapters`: 98,11 %) | ≥ 80 % |
| `backend/src/flights` | 100 % | ≥ 80 % |
| `backend/src/realtime` | 100 % | ≥ 80 % |
| `shared` | 100 % | ≥ 80 % |
| `frontend/src/views/dashboard` | 100 % (ramas: 94,73 %) | ≥ 80 % (umbral activo) |

## 4. Evidencias
Todo en `docs/flight-status-dashboard/reports/evidence/s2/`:
- **El rojo, antes de implementar:** `01`, `02` y `03`. El `03` es la regresión de 640 px que apareció en la revisión visual.
- **Gate (corrida final, completa y en verde):** `10-gate-*.txt` y `10-gate-summary.txt` (`typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov`, `test:e2e`, `check:hex` y `spec.md` sin cambios). `11-gate-e2e-web.txt` es `test:e2e:web -- --workers=1`. Totales: `shared` 241, backend unit 302, frontend 403 (antes 367), backend e2e 279 (29 suites) y Playwright 41 con `--workers=1` (antes 37: +3 del dashboard y +1 del helper de axe); `check:hex` = 0 y `spec.md` sin cambios.
- **Corrida descartada (`12-discarded-run-host-sleep.txt`):** la segunda corrida del gate se descartó porque el equipo se suspendió a mitad de `test:cov`. `throttler.e2e-spec.ts` quedó 1895,9 s en su `beforeAll`, y el registro de Windows muestra 1901 s de suspensión. No es un defecto del código. En esa misma corrida, `format:check` marcó `DashboardHeader.tsx` sin formatear después del arreglo de 640 px; se corrigió antes de la corrida final.
- **Intermitencia de `checkout-polish.spec.ts` (`12-flaky-run-checkout-axe.txt`):** en la tercera corrida, axe reportó `color-contrast: .group` sobre "Confirmar y pagar", que la prueba audita justo después de `toBeEnabled()`. `13-repro-checkout-axe-repeat10.txt`: 10 de 10 corridas en verde, o sea que es una carrera poco frecuente. La causa se midió en Chrome real: un botón primario recién habilitado pasa unos 150 ms por colores intermedios (a los 100 ms, fondo `rgb(255,115,80)` con texto `rgb(226,226,228)`, cerca de 2:1) por la clase `transition`. La regresión `14-red-…` lo reproduce siempre, con una transición de 2 s. El arreglo está en el helper compartido, así que cubre toda auditoría axe.
- **`20-live-curl.txt`:** el frontend de Docker reconstruido (el bundle contiene el dashboard), 2 bloqueos con `POST …/lock` en SK012-1215 y la respuesta de `/metrics`: 82/2/36 de 120, 30 % y 31,7 %, Business 10/2/6 y Economy 72/0/30.
- **`22`–`28-chrome-*.jpg`**, en Chrome real sobre Docker:
  - la tarjeta con "Ver ocupación";
  - el dashboard con los mismos números de `curl`: 82 y 68,3 %, 2, 36, 30,0 % y 31,7 %, y las cabinas;
  - el mapa con "Ver ocupación en vivo" y los mismos asientos 1A y 1B en durazno;
  - el 404;
  - el 503 con "Reintentar";
  - la vista recuperada después de reiniciar Redis;
  - el banner de CANCELLED.

  El banner de SOLD_OUT se verificó con el texto de la página. El vuelo SK021-1228 se devolvió a SCHEDULED. La consola quedó sin mensajes después de F5.
- **`21-live-404-503-retry.txt`:** `curl` con 404, 400, `docker compose stop redis` → 503, y Redis de vuelta → 200.
- **`30-dashboard-1280px.png` y `30-dashboard-640px.png`, más `30-layout-1280-640.txt`:** Chrome sin desborde horizontal, con 4 y 2 columnas a 1280 y 1 y 1 a 640, y la consola sin errores.
- **`31-flight-card-*.png` y `32-seat-map-header-1280px.png`:** los enlaces nuevos a 640 y a 1280 px.

## 5. Checklist de completitud
- [x] Ruta, servicio y enlaces de navegación, con pruebas. → `App.test.tsx`, `flights.service.test.ts`, `FlightCard.test.tsx`, `SeatMapView.test.tsx`, `e2e/dashboard.spec.ts`.
- [x] KPI, barra accesible, desglose por cabina y leyenda con los tokens de `SeatLegend`. → `FlightDashboardView.test.tsx`; `APPEARANCE_FILL` y `APPEARANCE_STYLES` compartidos.
- [x] Porcentajes con el formato de Q14. → `format.test.ts`, la aserción de U+202F y la captura.
- [x] Estados de carga, 404 y 503 con "Reintentar"; banner con el estado inicial. → RTL, Playwright, `21-live-…` y las capturas `25`–`28`.
- [x] Números en Chrome = `curl` (captura y salida en `evidence/s2/`). → `20-live-curl.txt` y `23-chrome-dashboard-matches-curl.jpg`.
- [x] Umbral de `views/dashboard` activo y gate común en verde. → `vite.config.ts` y `10-gate-summary.txt`.
- [x] Reporte `slice-02-report.md`, commit y push.

## 6. Desviaciones respecto al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| R1. El estado bloqueado usa el token "bloqueado por otro pasajero" (`sw-peach`) y no "seleccionado por ti" | El dashboard no tiene sesión propia | Checklist S2 (2026-12-13) |
| R3. % de disponibles = `100 − activeDemandRate` | El DTO no trae esa tasa; así disponibles + demanda suman 100,0 en pantalla | Checklist S2 |
| R5. Breakpoints desde `md` (KPI 1 → 2 → 4 columnas; cabinas lado a lado desde `md`), en lugar de `sm` como decía A12 | 640 px es justo `sm`; A12 pedía 1 columna a 640 | Checklist S2 |
| R6. Un 400 (id malformado) se muestra como "Vuelo no encontrado" | Una URL mal formada no nombra ningún vuelo; mismo criterio que `SeatMapView` con el 403 | Checklist S2 |
| R7. El 404 no repite el enlace a la búsqueda dentro de la tarjeta | "Volver a vuelos" está arriba en todos los estados | Checklist S2 |
| R9. "Ver ocupación en vivo" va bajo el resumen del vuelo, dentro del `<header>` | Junto al `<h1>` competía con el título; debajo queda alineado con "Volver a la búsqueda" | Checklist S2 (R9: "en el encabezado") |
| D-S2-1 (nueva). `APPEARANCE_FILL` extraído en `seatStyles.ts` | La barra necesita solo el relleno (el borde de cada segmento se vería dentro de la pista); extraerlo mantiene una sola fuente de tokens para el mapa y el dashboard. `APPEARANCE_STYLES` produce exactamente las mismas clases | Revisión humana (2026-12-14) |
| D-S2-2 (nueva). La pista de la barra es `bg-sw-ivory` con borde `sw-border`, y no un segmento disponible con borde | Disponibles es el resto de la pista, del mismo color que el asiento libre del mapa; con pista blanca, el segmento marfil no se distinguía | Revisión humana (2026-12-14) |
| D-S2-3 (nueva). El encabezado del dashboard pasa a fila desde `md` (no desde `sm`) | Regresión visual a 640 px: "Ver mapa de asientos" se partía en dos líneas (`03-red-…`). Prueba de Playwright que la cubre | Revisión humana (2026-12-14) |
| D-S2-4 (nueva). `aria-label` en singular y plural ("1 bloqueado", "1 asiento") | Con "1 bloqueados" el lector de pantalla lee un texto incorrecto | Revisión humana (2026-12-14) |
| D-S2-5 (nueva). La segunda corrida del gate se descartó y se repitió completa | El equipo se suspendió a mitad de `test:cov` (`12-discarded-…`) | Revisión humana (2026-12-14) |
| D-S2-6 (nueva). Se corrigió `expectNoAxeViolations` (`e2e/support/axe.ts`), que es de HU2/HU3 y está fuera del alcance de S2 | La intermitencia de `checkout-polish.spec.ts` apareció en el gate de S2. Invariante: axe audita la página quieta. Se arregló en el helper y no en esa prueba, porque el mismo riesgo existe en cada auditoría (también en las del dashboard en S4). Lleva una prueba de regresión determinista | Revisión humana (2026-12-14) |

### 6.1 Aprobaciones
- 2026-12-13: checklist de S2, A6, A10–A12 y R1 a R13 aprobados antes de empezar.
- 2026-12-14: revisión humana realizada. D-S2-1 a D-S2-6 aprobadas, incluido el arreglo del helper de axe, y las dos deudas bajas de la sección 7 asignadas a S4. **S2 cerrada sin pendientes.**

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| El indicador global del pie ("Servicio disponible / no disponible", `App.tsx`) consulta `/health` solo al montar la app. Después de que Redis vuelve, sigue en "Servicio no disponible" hasta recargar (se vio en la verificación del 503, captura `27`). Existía antes de S2 | Baja (aprobada) | S4 (pulido) |
| En las tarjetas KPI de conteo queda espacio vacío bajo el número cuando la tarjeta de ocupación, con su barra, es más alta (grid de 4 columnas a 1280 px) | Baja (estética, aprobada) | S4 (revisión visual) |

## 8. Riesgos y siguientes pasos
- S3 parte de esta vista. El estado por `seatId` (A6) reemplaza el render directo de `summary` y `byCabin`, y los KPI se derivan con `computeOccupancyMetrics`.
- El indicador "En vivo" / "Reconectando…" (Q13) entra en el encabezado en S3; hay espacio junto a "Ver mapa de asientos".
- `seat-expiry.spec.ts` pasó en todas las corridas de S2; su intermitencia sigue abierta hasta S3 (Q9).
