# Reporte técnico — S5 Pulido UX/UI, E2E y Definition of Done

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu3-booking-confirmation` / `a8cd0a3` (UX y pruebas), `7424ebd` (evidencia), `6b582bb` (helpers de e2e, reporte y documentación) y commit de cierre de la revisión |
| Autoría | AngelicaAgudelo + IA (ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 (con P1 a P7 y las cuatro propuestas de UX) |

## 1. Resumen
S5 cierra la HU3:
- **Checkout en pantallas angostas:** la región "Resumen de compra" queda fija al pie en `< lg`, con el contador (que pasó del encabezado al panel), el total y "Confirmar y pagar". En escritorio sigue siendo la barra lateral fija. El desglose de asientos y maletas sigue en el mismo panel, compacto y en dos columnas desde `sm`.
- **Campos faltantes:** con el formulario incompleto, el botón deshabilitado queda descrito por "Faltan N datos" (`aria-describedby`). Ese texto es un botón: muestra todos los errores y lleva el foco al primer campo inválido.
- **Foco no tapado (WCAG 2.4.11):** al recorrer el formulario con Tab a 640 px, el foco caía debajo del panel fijo. Lo mismo pasaba en la cabina del mapa (reproducido, `03-red-seat-map-focus-obscured.txt`). `useStickyBottomClearance` reserva el alto del panel como `scroll-padding-bottom` mientras está fijo al pie. Lo usan el checkout y el mapa.
- **Mapa de un vuelo agotado:** muestra "Este vuelo está agotado. Ya no quedan asientos disponibles." con "Volver a la búsqueda", igual que el aviso de cancelación, al cargar y en vivo.
- **Toast de la lista:** reproducido en Chrome real (`screens/chrome-list-toast-before.jpg`), tapaba los cupos de una tarjeta. Ahora aparece dentro de la franja del encabezado, que mide 73 px.
- **Playwright del spec §9:** la pestaña A busca, elige 2 pasajeros, bloquea 2 asientos, agrega 2 + 1 maletas, paga, obtiene el PNR y lo conserva tras F5. La pestaña B ve los dos asientos pasar a BOOKED sin recargar. axe (WCAG 2 A/AA) da 0 violaciones en el checkout (vacío, con errores y completo) y en el boleto, a 1280 y 640 px.
- **DoD:** Docker desde cero, demo en Chrome real con dos pestañas, matriz HTTP completa en vivo (26 casos) y el gate en verde.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| frontend | `views/checkout/components/CheckoutSummaryPanel.tsx` | Recibe `expiresAt` (`LockCountdown`), `payBlocked` y `missingFields`. "Faltan N datos" / "Falta 1 dato" describe el botón. Título solo para lectores de pantalla en `< lg`; subtotales en grilla |
| frontend | `views/checkout/CheckoutView.tsx` | Contador fuera del encabezado; envoltura `sticky bottom-0` en `< lg` / `lg:sticky lg:top-6`; `revealRequests` muestra los errores y enfoca el primer `aria-invalid="true"` |
| frontend | `views/checkout/checkoutForm.ts` | `missingFieldCount` reemplaza a `isCheckoutComplete` (0 = se puede pagar) |
| frontend | `views/checkout/components/{PassengerFormCard,PaymentForm,useTouched}.tsx` | `revealErrors` → `useTouched(revealAll)` |
| frontend | `hooks/useStickyBottomClearance.ts` (nuevo) | `scroll-padding-bottom` mientras el panel está fijo al pie; limpia al desmontar |
| frontend | `views/seats/SeatMapView.tsx` | `CLOSED_FLIGHT_NOTICES` (CANCELLED y SOLD_OUT); el hook en el panel "Tu selección" |
| frontend | `components/ui/Toast.tsx`, `views/flights/FlightsView.tsx` | `placement="top"` en la lista de vuelos |
| e2e | `e2e/checkout-polish.spec.ts` (nuevo) | Panel a la vista y foco no tapado a 640 px, indicación de faltantes, foco visible, axe en el checkout y el boleto a 1280/640 px; toast sin tapar tarjetas a 1280 × 900 |
| e2e | `e2e/booking-realtime.spec.ts` | La prueba de 2 pestañas de S4 pasa a ser la del spec §9 (búsqueda en la UI, 2 pasajeros, 2 + 1 maletas, F5); el caso SOLD_OUT verifica el aviso del mapa |
| e2e | `e2e/seat-polish.spec.ts` | Tab por la cabina a 640 px sin foco tapado |
| e2e (refactor) | `e2e/support/{axe,booking,flights,api-log}.ts` | `expectNoAxeViolations` y `expectNotObscured` (5 copias de axe → 1), `openMap` (3 copias → 1), `setPassengers` y `buyLockedSeats(…, bags)`; `checkout.spec.ts` usa `lockSeats` compartido; `apiLogStdio` guarda la salida de las APIs de e2e en `frontend/e2e-logs/` |
| docs | `docs/architecture.md`, `README.md`, `docs/ia.md`, `plan.md` | HU3 completa, demo de compra en dos pestañas, bitácora, checklist y deuda |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `CheckoutView.test.tsx` (+4): un solo `timer`, dentro del resumen; "Faltan 9 → 7 → 1 dato(s)" como descripción del botón y desaparece al completar; la indicación muestra los errores y enfoca el primer faltante; con el vuelo cancelado no hay indicación | RTL | `01-red-frontend.txt` (3 rojas; la del vuelo cancelado es guarda) | `10-gate-test.txt` |
| `SeatMapView.test.tsx` (+2): SOLD_OUT en vivo y al cargar → aviso con "Volver a la búsqueda" | RTL | `01-red-frontend.txt` | `10-gate-test.txt` |
| `useStickyBottomClearance.test.tsx` (4): reserva el alto y sigue los cambios de tamaño; nada si no está fijo al pie; devuelve el espacio al desmontar; espera al montaje | hook (Vitest) | mutación: sin la limpieza fallan 2 | `10-gate-test.txt` |
| `checkout-polish.spec.ts` (2) | Playwright | `02-red-e2e-web.txt` (sin indicación; toast sobre "Vuelo SK024-1218") | `10-gate-e2e-web.txt` |
| `booking-realtime.spec.ts` (2): spec §9 y SOLD_OUT con aviso | Playwright | `02-red-e2e-web.txt` (el aviso de agotado faltaba; el §9 ya pasaba con lo de S4, ver D-S5-4) | `10-gate-e2e-web.txt` |
| `seat-polish.spec.ts`: foco no tapado en la cabina | Playwright | `03-red-seat-map-focus-obscured.txt` (botón hasta 580 px, panel desde 546 px) | `10-gate-e2e-web.txt` |

Totales al cierre: `shared` 219, backend unit 295, backend e2e 270 (27 suites), frontend 367 y `test:e2e:web` 37, todo en verde.

**Cobertura** (`10-gate-test-cov.txt`, % de líneas):
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/bookings` | 98,76 (`adapters` 98,68) | ≥ 80 % |
| `backend/src/seats` | 100 (`adapters` 98,11) | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 (108/108) | ≥ 80 % |
| `frontend/src/views/checkout` | 100 | ≥ 80 % |
| `frontend/src/views/booking` | 100 | ≥ 80 % |
| `frontend/src/views/seats` | 100 | ≥ 80 % |

## 4. Evidencias
Todo en `docs/booking-confirmation/reports/evidence/s5/`:
- **Rojo:** `01-red-frontend.txt`, `02-red-e2e-web.txt` y `03-red-seat-map-focus-obscured.txt`.
- **Gate (`10-gate-*.txt`):**
  - `typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov`, `test:e2e`, `test:e2e:web -- --workers=1` y `check:hex` terminan con salida 0.
  - `10-gate-spec-unchanged.txt` está vacío (0 bytes).
  - `11-gate-e2e-web-first-run-1-failed.txt` guarda la primera corrida, con `seat-expiry` en rojo (ver sección 7).
- **Controles estáticos (`12-static-checks.txt`):** 0 `dangerouslySetInnerHTML`. Cada consulta SQL es una constante con parámetros `$n`; las interpolaciones `${…}` que aparecen son mensajes de log o de error y valores del seed. ESLint ya bloquea las dos cosas desde HU1 S5.
- **Docker desde cero (`20-docker-from-scratch.txt`):** `down -v` y `up --build -d --wait` terminan con todo sano. `db-init` aplica `CreateFlights`, `CreateSeats` y `CreateBookings`. Seed: 588 vuelos, 70 560 asientos, 0 reservas. `/api/health` → `ok`.
- **Chrome real con dos pestañas (`21-chrome-two-tabs.txt`, `screens/chrome-*`):**
  - A busca BOG → CTG (SK031-1215) con 2 pasajeros y bloquea 1A y 1B; B los ve bloqueados en vivo.
  - "Faltan 9 datos" muestra los 9 errores y enfoca el primer nombre. Con 2 + 1 maletas el total es $ 1.389.600; con el CVV a medias queda "Falta 1 dato".
  - Al pagar: PNR `X5JV73`, que se mantiene tras F5. B, sin recargar, ve "Asiento 1A/1B, Business, ocupado".
  - Consola sin mensajes en las dos pestañas.
  - `psql`: solo marca y últimos 4, versión 2 en los asientos y ninguna columna de número de tarjeta o CVV. `redis-cli`: 0 llaves de bloqueo. Logs: 0 coincidencias de tarjeta o documento.
- **Matriz HTTP en vivo (`22-http-matrix-live.txt`), 26 de 26 como se esperaba:**
  - 201, y 200 en el reintento con la misma clave.
  - 409 con la misma clave desde otra sesión.
  - 400: tarjeta vencida, Luhn, 3 maletas, `seatId` repetido, 0 pasajeros, `totalAmountCop` enviado por el cliente y los dos headers inválidos.
  - 404: vuelo y asiento inexistentes.
  - 409: bloqueo de otra sesión, asiento nunca bloqueado, asiento ya BOOKED y vuelo CANCELLED.
  - GET: 200 (también con el PNR en minúsculas), 404 con otra sesión o un PNR inexistente, y 400 con un PNR mal formado o un header inválido.
  - 503 con Redis detenido, sin stack en la respuesta.
  - 429 en la petición 11 de una ráfaga de 12.
  - Total calculado en el servidor = asientos + maletas.
- **Capturas de Playwright:** `checkout-empty-1280px`, `checkout-errors-1280px`, `checkout-focus-640px`, `checkout-scrolled-640px`, `checkout-complete-640px`, `ticket-640px`, `ticket-1280px`, `list-toast-1280x900`, `tab-a-ticket(-after-reload)` y `tab-b-seats-booked` (en `frontend/test-results/` de cada corrida).

## 5. Checklist de completitud (DoD del spec)
- [x] Migraciones de `bookings` y `booking_items` aplicadas limpiamente desde `docker compose down -v && docker compose up --build -d --wait`: `20-docker-from-scratch.txt`
- [x] `POST /api/bookings` y `GET /api/bookings/:pnrCode` verificados con todos sus códigos HTTP, idempotencia, control de propiedad y precios calculados en el servidor: `22-http-matrix-live.txt` y las e2e del backend (`10-gate-test-e2e.txt`)
- [x] `<BrandIcon name="luggage"/>` en el checkout y el boleto (capturas) y `npm run check:hex` = 0: `10-gate-check-hex.txt`
- [x] Transición permanente a BOOKED y sincronización en vivo (`seat.booked` + `flight.availability_changed`) en dos pestañas: `booking-realtime.spec.ts`, `21-chrome-two-tabs.txt`
- [x] Cobertura ≥ 80 % en `backend/src/bookings`, `shared` y las vistas nuevas; `typecheck`, `lint`, `format:check`, `build`, `test:cov`, `test:e2e`, `test:e2e:web` y axe en verde; commits y comentarios en inglés
- [x] Documentación final (`architecture.md`, `README.md`, `ia.md`, `plan.md`) y este reporte con la matriz del DoD
- [x] Commit y push en `feat/hu3-booking-confirmation`, sin PR

## 6. Desviaciones respecto al plan y al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| P2. axe solo en Playwright, no en RTL (el spec §9 dice "RTL + axe") | jsdom no calcula el layout ni el contraste, y el spec pide medir a 1280 y 640 px | Checklist (2026-12-13) |
| P3. La prueba de 2 pestañas de S4 se convierte en la del spec §9 en vez de duplicarla | Un solo flujo de compra en vivo que cubre búsqueda, maletas y F5 | Checklist (2026-12-13) |
| D-S5-1 (nueva). El contador pasa del encabezado (spec §5: "Encabezado con resumen del vuelo y `LockCountdown`") al panel de resumen, en todos los anchos | Fijo al pie en `< lg` y lateral fijo en `lg+`, queda siempre a la vista. Así hay un solo `timer` para los lectores de pantalla y no un segundo contador duplicado | Revisión humana (2026-12-13) |
| D-S5-2 (nueva). En `< lg` el panel fijo incluye también el desglose (compacto), no solo contador, total y botón como se propuso | Una sola región y un solo botón "Confirmar y pagar" en el árbol de accesibilidad; dos copias del botón (barra y panel) duplicaban controles para lectores de pantalla y pruebas. Mide unos 240 px a 640 × 900 | Revisión humana (2026-12-13) |
| D-S5-3 (nueva). `useStickyBottomClearance` también en `SeatMapView` | Mismo defecto (foco tapado por el panel fijo) reproducido en la cabina; una sola regla para los dos paneles | Revisión humana (2026-12-13) |
| D-S5-4 (nueva). El Playwright del §9 no tuvo rojo propio | Verifica comportamiento entregado en S1 a S4; el rojo de S5 está en las pruebas de la UX nueva | Revisión humana (2026-12-13) |
| D-S5-5 (nueva). La salida de las APIs de Playwright va a `frontend/e2e-logs/*.log` (ignorado por git) en vez de descartarse | Sin ese archivo no se pudo diagnosticar el rojo de `seat-expiry` (sección 7) | Revisión humana (2026-12-13) |

### 6.1 Aprobaciones
Checklist de S5, P1 a P7 y las cuatro propuestas de UX aprobados (2026-12-13). Revisión humana realizada (2026-12-13): D-S5-1 a D-S5-5 aprobadas, junto con la deuda media de `seat-expiry.spec.ts` (sección 7). **S5 cerrada sin pendientes; HU3 cerrada.**

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| `seat-expiry.spec.ts` falló 1 vez en 4 corridas completas de Playwright: el API de TTL corto no emitió `seat.released` EXPIRED en 23 s (el trace muestra los dos sockets conectados y solo pings). En otras 15 corridas (12 aislada y 3 completas) pasó. Como el stdout del API se descartaba, no quedó evidencia de la causa; desde S5 se guarda en `frontend/e2e-logs/expiry-api.log` | Media (prueba intermitente), aprobada (2026-12-13) | Siguiente HU: con el log a mano, revisar si el barrido del worker quedó detenido (`running` sin resolver) |
| `checkout-polish.spec.ts` (toast) tuvo un timeout porque medía el toast después de una captura y el toast vive 4 s | — | Corregida en S5: una sola lectura síncrona antes de la captura (10 de 10 repetida; mutación con el toast abajo → rojo) |
| Heredadas: ventana de Q6, misma `idempotency-key` con otro body (Q2), K5, SCAN por vuelo, PATCH del simulador sin autenticación | Baja / Alta en producción | — |

## 8. Riesgos y siguientes pasos
- La HU3 queda completa. El PR lo abre manualmente la persona responsable del repositorio (Q10).
- D-S5-1 a D-S5-5 y la deuda de `seat-expiry` aprobadas (2026-12-13). Siguiente: el PR manual y, en la próxima HU, la causa de la prueba intermitente con `frontend/e2e-logs/expiry-api.log`.
