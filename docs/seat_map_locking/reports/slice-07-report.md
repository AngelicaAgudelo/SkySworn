# Reporte técnico — S7 Pulido UX/UI, accesibilidad, E2E y cierre de HU2

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu2-seat-map-locking` / código y pruebas `4071547`; documentación y evidencias en el commit siguiente |
| Autoría | AngelicaAgudelo + IA (Antigravity / Gemini 4 Neon, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13, con las propuestas D1 a D8 tal como se plantearon; desviación 1 aprobada y S7 cerrada el mismo día (sección 6.1) |

## 1. Resumen
S7 cierra la **HU2 (Selección de Pasajeros y Bloqueo Temporal de Múltiples Asientos)** resolviendo la deuda UX/UI y de accesibilidad heredada de S3 y S4, automatizando el escenario integral de dos pestañas de punta a punta y verificando el stack Docker completo desde cero.

- **Panel *"Tu selección"* en pantallas angostas (T7.1 / D1, deuda S3):** se mantiene un único `<section aria-label="Tu selección">` en el DOM que en `< lg` (`< 1024 px`, incluidos `625 px` y `640 px`) queda fijo al pie del viewport (`sticky bottom-0 z-30`) con espaciado compacto y lista de asientos acotada (`max-h-28 overflow-y-auto`), mientras conserva el diseño de barra lateral (`lg:sticky lg:top-6 lg:w-80`) en escritorio. Los botones de asiento añaden `scroll-mb-64 lg:scroll-mb-6` para que el foco por teclado no quede cubierto detrás del panel inferior.
- **Diferenciación del *hover* de asientos disponibles (T7.2 / D2, deuda S3):** se agregó el token `sw-peach-soft` (`color-mix(in srgb, var(--sw-peach) 28%, var(--sw-ivory))`) en `frontend/tailwind.config.ts` sin hexadecimales ni cambios en `docs/brand/tokens.css`, y se aplicó `hover:border-sw-coral hover:bg-sw-peach-soft hover:-translate-y-px` a los asientos libres, diferenciándolos con claridad del relleno Durazno sólido + candado de *"bloqueado por otro"*.
- **Completitud de iconografía en la UI (D3):** se renderizó `<BrandIcon name="seat" />` junto al encabezado `<h1>Elige tus asientos</h1>` de `SeatMapView`.
- **Accesibilidad, teclado y `axe` con asientos propios (T7.1 + T7.3 / D4, deuda S4):** `SeatButton` expone `aria-pressed` únicamente en asientos interactivos (`available` / `mine`); se validaron foco visible (`outline` naranja), bloqueo/liberación por teclado (`Enter` y `Space`) y escaneos `axe-core` WCAG 2 A/AA con **0 violaciones** sobre la vista completa con 2 asientos propios (`×`, *"Liberar todos"*, `LockCountdown` y *"Continuar al pago"* habilitado) en `1280 px` y `640 px`.
- **Ajuste visual detectado en captura (desviación 1):** al revisar las capturas de Playwright en `640 px`, el `Toast` inferior cubría *"Continuar al pago"* sobre el panel `sticky`; `Toast` incorporó `placement="above-sticky"` (`top-20 lg:bottom-6 lg:top-auto`) en `SeatMapView`, manteniendo el botón y el aviso despejados.
- **Escenario integral de dos pestañas y stack Docker desde cero (T7.3, T7.5 / D5, D7):** se añadió `frontend/e2e/hu2-full-flow.spec.ts` en `chrome-short-ttl` (pasajeros → búsqueda → mapa → bloqueo multi-asiento → sincronización en 2 contextos → liberación manual → expiración automática) y se levantó el stack limpio con `docker compose down -v && docker compose up --build -d --wait`, validando 2 pestañas en Chrome real sobre `http://localhost:5173` con 0 errores de consola y dejándolo arriba y sano para revisión manual.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| frontend | `frontend/tailwind.config.ts` | Token derivado `sw-peach-soft` (`color-mix` de `--sw-peach` al 28 % con `--sw-ivory`, 0 hex) (D2) |
| frontend | `frontend/src/views/seats/components/SeatButton.tsx` | *Hover* en `hover:border-sw-coral hover:bg-sw-peach-soft hover:-translate-y-px`, `aria-pressed` solo en asientos interactivos y `scroll-mb-64 lg:scroll-mb-6` (D1, D2, D4) |
| frontend | `frontend/src/views/seats/components/LockSummaryPanel.tsx` | Espaciado compacto en `< lg` y lista acotada `max-h-28 overflow-y-auto lg:max-h-none` (D1) |
| frontend | `frontend/src/views/seats/SeatMapView.tsx` | `<BrandIcon name="seat" />` junto a `<h1>`, contenedor único `sticky bottom-0 z-30` en `< lg` y `Toast` con `placement="above-sticky"` (D1, D3, desviación 1) |
| frontend | `frontend/src/components/ui/Toast.tsx`, `Toast.test.tsx` | Prop opcional `placement?: 'bottom' \| 'above-sticky'` para evitar solapamiento con paneles fijos al pie en `< lg` (desviación 1) |
| pruebas | `frontend/src/views/seats/components/AircraftSeatGrid.test.tsx`, `SeatMapView.test.tsx` | Pruebas RTL para `aria-pressed`, *hover* diferenciado, ícono `seat`, panel `sticky` / lista acotada / `scroll-mb-64` y bloqueo/liberación con teclado (`Enter` / `Space`) |
| e2e | `frontend/e2e/seat-polish.spec.ts`, `hu2-full-flow.spec.ts`, `playwright.config.ts` | Pruebas Playwright de panel accesible a 625 px sin scroll, *hover* computado distinto del Durazno bloqueado, teclado + foco visible + `axe` WCAG 2 A/AA con asientos propios (1280 y 640 px), y flujo integral de 2 pestañas con expiración en `chrome-short-ttl` (D4, D5) |
| docs | `docs/architecture.md`, `README.md`, `docs/seat_map_locking/plan.md`, `docs/ia.md`, `docs/seat_map_locking/reports/slice-07-report.md` | Diagrama y tablas actualizados con HU2 completa, guía de demo en 2 pestañas, cierre del plan, bitácora IA y matriz del DoD (T7.6, T7.7, D8) |

## 3. Pruebas
| Prueba | Tipo | Rojo | Verde |
|---|---|---|---|
| `AircraftSeatGrid.test.tsx`: `aria-pressed` solo en interactivos y clases de *hover* `sw-peach-soft` vs. `bg-sw-peach` | RTL | `01-frontend-red.txt` | `03-frontend-green.txt`, `35-test-cov.txt` |
| `SeatMapView.test.tsx` (bloque S7): ícono `seat` en el encabezado, panel `sticky bottom-0` + lista `max-h-28` + `scroll-mb-64`, y bloqueo/liberación por teclado (`Enter` / `Space`) con `aria-pressed` | RTL | `01-frontend-red.txt` (4 fallan en total) | `03-frontend-green.txt`, `35-test-cov.txt` (271 en verde) |
| `Toast.test.tsx`: `placement="above-sticky"` aplica `top-20 lg:bottom-6` | RTL | — (ajuste visual post-captura) | `35-test-cov.txt` (100 % cobertura en `Toast.tsx`) |
| `seat-polish.spec.ts`:<br>• panel *"Tu selección"* y *"Continuar al pago"* dentro del viewport `625 × 900` en `scrollY = 0` + 0 desborde + ícono `seat`<br>• *hover* computado de asiento libre distinto de su fondo en reposo y del Durazno sólido de *"bloqueado por otro"* (tras `getAnimations().finished`)<br>• navegación por teclado (`Tab`/`Shift+Tab`), `outline` visible ≥ 2 px, `Enter` bloquea/libera con `aria-pressed`, y `axe` WCAG 2 A/AA = 0 violaciones con 2 asientos propios en `1280 px` y `640 px` | Playwright (`chrome`) | `02-playwright-red.txt` (3 fallan) | `04-playwright-green.txt` |
| `hu2-full-flow.spec.ts` (2 contextos a `640 × 900`, TTL 6 s):<br>pasajeros (`2`) → búsqueda → *"Seleccionar"* → mapa (CTA visible sin scroll) → bloqueo de 2 asientos en A → sincronización en vivo en B → liberación con `×` en A y en vivo en B → vencimiento automático del 2.º asiento con toast y `seat.released` `EXPIRED` → B lo bloquea | Playwright (`chrome-short-ttl`) | `02-playwright-red.txt` (4.ª falla: CTA en `y = 1649`) | `04-playwright-green.txt` (30 en verde) |
| Suites completas del repositorio (`shared`, `backend` unit + e2e contra Postgres/Redis reales, `frontend`) | unit / e2e | — | `35-test-cov.txt`, `36-backend-e2e.txt` |

**Totales (`35-test-cov.txt`, `36-backend-e2e.txt`, `04-playwright-green.txt`):**
- `shared`: **78** pruebas en verde
- `backend`: **405** pruebas en verde (**208** unitarias + **197** e2e/integración contra Postgres/Redis reales)
- `frontend`: **271** pruebas RTL/unitarias en verde
- Playwright: **30** pruebas en verde (**28** en `chrome` + **2** en `chrome-short-ttl`)

**Cobertura (líneas, `35-test-cov.txt`):**
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` (+ `dto`, `ports`, `workers`) | 100 | ≥ 80 % |
| `backend/src/seats/adapters` | 97,77 | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `backend` total | 99,55 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |
| `frontend` total (`views/seats` 100 %, `Toast.tsx` 100 %) | 99,52 | ≥ 80 % |

## 4. Evidencias
Todas en `docs/seat_map_locking/reports/evidence/s7/`.

| Comando / acción | Resultado | Archivo |
|---|---|---|
| Corridas en rojo (RTL y Playwright) | 4 fallas RTL y 4 fallas Playwright antes de implementar | `01-frontend-red.txt`, `02-playwright-red.txt` |
| Corridas en verde (RTL y Playwright completo) | 270→271 RTL y 30 Playwright en verde | `03-frontend-green.txt`, `04-playwright-green.txt` |
| Capturas de Playwright (T7.1–T7.3) | Panel `sticky` en 625 px, *hover* `peach-soft` frente a Durazno bloqueado, vista con asientos propios en 1280 y 640 px, y flujo integral de 2 pestañas (bloqueo, liberación, expiración con toast arriba) | `10-pw-narrow-sticky-625px.png` a `18-pw-hu2-flow-b-took-expired.png` |
| Stack Docker desde cero (`docker compose down -v && docker compose up --build -d --wait`) | 5 servicios; `db-init` ejecuta 2 migraciones y siembra `+588 flights, +70560 seats, 19342 seats booked`; `/api/health` 200 `{ok, up, up}`; nginx 200 en `:5173`; el stack queda levantado y sano | `05-docker-from-scratch.txt` |
| Chrome real con 2 pestañas contra el stack Docker (`http://localhost:5173`) | Búsqueda con 2 pasajeros (`BOG → MDE`), mapa `1280 px` y `640 px` con *hover* diferenciado, bloqueo multi-asiento y sincronización en vivo, `F5` sobre nginx SPA, toast *"Pago disponible próximamente"* sin tapar el CTA, liberación con `×` y *"Liberar todos"*, **0 errores de consola** y Redis limpio tras liberar | `20-docker-chrome-flights-2pax.png` a `23-docker-chrome-a-640px-toast-clear.png`, `24-docker-chrome-verify.txt` |
| `npm run typecheck` | 0 errores (incluye `tsconfig.e2e.json`) | `30-typecheck.txt` |
| `npm run lint` y `npm run format:check` | 0 errores, 0 warnings, formato limpio | `31-lint.txt` |
| Controles estáticos (`check:hex`, `frontend/src`, `tailwind.config.ts`, `dangerouslySetInnerHTML`, SQL concatenado) | 0 coincidencias en todos los controles | `32-static-checks.txt` |
| `git diff --stat 39ad453 -- docs/seat_map_locking/spec.md` | vacío (0 bytes) | `33-spec-diff.txt` |
| `npm run build` | Build limpio de `shared`, `backend` y `frontend` | `34-build.txt` |
| `npm run test:cov` y `npm run test:e2e` | Todos los workspaces y 197 pruebas e2e de backend en verde | `35-test-cov.txt`, `36-backend-e2e.txt` |

## 5. Checklist de completitud S7 = Matriz del DoD (`spec.md` §9 + `plan.md` S7)

| Criterio del DoD (`spec.md` §9 + `plan.md`) | Estado | Evidencia |
|---|---|---|
| Íconos faltantes de HU1 (`luggage.svg`, `swap.svg`) e íconos del mapa de asientos (`seat.svg`, `lock.svg`, más `passenger.svg` aprobado en S2) en `docs/brand/` y consumidos por el frontend *(excepción aprobada C1: `luggage.svg` queda en el kit y su uso en UI se difiere a HU3)* | ✅ | `docs/brand/icons/*.svg`; `BrandIcon.tsx`; `10`–`12`, `20`–`23` (`seat`, `lock`, `passenger`, `swap` visibles en Chrome); reportes S1/S2 |
| Selector de pasajeros (`1–6`) integrado en `FlightsView` con validación de cupo suficiente (desviación aprobada Q16) y navegación por `flightId` individual hacia `SeatMapView` (ida y vuelta) | ✅ | `04-playwright-green.txt` (`passengers.spec.ts` #6–#12, `hu2-full-flow.spec.ts` #29); `36-backend-e2e.txt` (`flights-passengers.e2e-spec.ts`); `20-docker-chrome-flights-2pax.png` |
| Mapa interactivo de asientos estilizado con SkySworn (`docs/brand/`, 0 hex), soporte multi-asiento, panel *"Tu selección"* accesible en pantallas angostas (`sticky bottom-0`), *hover* diferenciado (`sw-peach-soft`), contador regresivo sincronizado y botón *"Continuar al pago"* habilitado al completar N de N | ✅ | `32-static-checks.txt` (0 hex); `10`–`14`, `21`–`23`; `04-playwright-green.txt` (`seat-map`, `seat-lock`, `seat-polish`, `hu2-full-flow`) |
| Bloqueo atómico (10 sesiones simultáneas → 1×200 / 9×409, tope N+1 y 7.º → 409), liberación manual con control de propiedad (`403` ajeno, `404`, índices limpios), *worker* de expiración TTL y sincronización WebSocket verificados en dos pestañas | ✅ | `36-backend-e2e.txt` (`seats-lock`, `seats-release`, `seats-expiration`, `seat-lock.adapter`, `realtime-seats`); `04-playwright-green.txt` (`seat-realtime`, `seat-expiry`, `hu2-full-flow`); `24-docker-chrome-verify.txt` |
| Accesibilidad y controles estáticos: teclado, foco visible, `aria-*` (`aria-label`, `aria-pressed`, `role="timer"`), `axe` WCAG 2 A/AA = 0 violaciones incluyendo panel con asientos propios (`×` y *"Liberar todos"*) en `1280 px` y `640 px`; 0 `dangerouslySetInnerHTML`, 0 SQL concatenado, 0 `#hex` | ✅ | `04-playwright-green.txt` (`seat-polish.spec.ts` #26); `31-lint.txt`, `32-static-checks.txt` |
| Stack Docker limpio desde cero (`docker compose down -v && docker compose up --build -d --wait`) sano y verificado en Chrome real | ✅ | `05-docker-from-scratch.txt`, `20`–`24` (stack activo y sano en `:3000` / `:5173`) |
| Gate común en verde (`typecheck`, `lint`, `format:check`, `build`, `check:hex`, `test:cov` ≥ 80 %, e2e, Playwright) y `spec.md` intacto; commits y comentarios en inglés | ✅ | `30`–`36`, `04-playwright-green.txt`, commit `4071547` |
| Documentación final (`architecture.md`, `README.md`, `plan.md`, `ia.md`) y reporte S7 con matriz del DoD | ✅ | Este documento y archivos actualizados en este commit |
| Commit y push en `feat/hu2-seat-map-locking`; PR abierto manualmente por la persona responsable del repositorio | ⏳ | Push realizado; PR pendiente de apertura manual (Q15) |

## 6. Desviaciones respecto al plan
Las propuestas D1 a D8 se aprobaron antes de implementar y no se repiten aquí.

| # | Desviación | Justificación | Aprobada por |
|---|---|---|---|
| 1 | `Toast` incorpora la prop opcional `placement?: 'bottom' \| 'above-sticky'` (usada como `"above-sticky"` en `SeatMapView`, que aplica `top-20 lg:bottom-6 lg:top-auto`). | Al revisar la captura de Playwright `17-pw-hu2-flow-a-after-expiry.png` en `640 px`, el `Toast` inferior cubría *"Continuar al pago"* dentro del nuevo panel `sticky bottom-0`. Ubicarlo arriba solo en `< lg` mantiene despejado el panel sin afectar `FlightsView` ni el diseño de escritorio. | IA; **Aprobada** (persona responsable del repositorio, 2026-12-13) |

### 6.1 Cierre de S7 (2026-12-13)
La persona responsable del repositorio aprobó la desviación 1 (`placement="above-sticky"` en `Toast.tsx`) y **dio por cerrada S7** sin pendientes. HU2 queda lista para revisión manual en `http://localhost:5173` y apertura manual del PR hacia `main` (Q15).

## 7. Deuda técnica remanente al cerrar HU2
La deuda de pantallas angostas (S3), *hover* Durazno (S3) y `axe` sobre el panel con asientos propios (S4) quedó **cerrada en S7**. Quedan únicamente las deudas de baja prioridad o fuera del alcance de HU2 ya aceptadas en etapas anteriores:

| Deuda | Severidad | Origen / objetivo sugerido |
|---|---|---|
| `docs/brand/icons/luggage.svg` está en el kit pero su uso en la UI queda diferido a HU3 (cuando el equipaje adicional se modele en la reserva y el pago). | Baja | S2 (C1 aprobada) → HU3 |
| `countActiveLocks` y `getFlightLocks` usan `SCAN` por vuelo (y `FlightAvailabilityListener` re-escanea por cambio de bloqueo): suficiente a escala de demo. | Baja | Q1 / S5 |
| `sessionId` en `sessionStorage` sin autenticación de usuario (alcance sin cuentas de usuario). | Media | Q2 |
| Desviación Q16: los vuelos con `availableSeats < passengers` se excluyen en vez de mostrarse con alerta. | Baja | Q16 (aprobada) |
| Sin control de orden de eventos WebSocket (heredado de HU1) y descarte de eventos que lleguen mientras corre el `GET /seats` inicial (D9). | Baja | HU1 S4 / HU2 S5 |
| `CLAIM_EXPIRED_LOCKS_SCRIPT` asume un solo nodo Redis (sin *hash tags* de Redis Cluster); el `setTimeout` de 32 bits no reprograma bloqueos > 24,8 días. | Baja | S6 |
| `PATCH /api/flights/:id/status` del simulador sin autenticación (heredado de HU1). | Alta en producción / aceptable en demo | HU1 Q5 |

## 8. Riesgos y siguientes pasos
- **Estado del entorno:** el stack Docker completo (`postgres`, `redis`, `backend :3000`, `frontend :5173`) queda **levantado y sano** desde un arranque limpio, con Redis sin bloqueos residuales, listo para revisión manual.
- **Siguiente paso:** revisión manual rápida en `http://localhost:5173` y apertura manual del PR de `feat/hu2-seat-map-locking` hacia `main` por la persona responsable del repositorio (Q15).
