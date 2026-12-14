# Reporte técnico — S4 Pulido UX/UI, accesibilidad y DoD

| Campo | Valor |
|---|---|
| Fecha | 2026-12-14 |
| Rama / commit | `feat/hu4-flight-status-dashboard` / `66e3b51` (código y pruebas) y el commit de este reporte |
| Autoría | AngelicaAgudelo + IA (ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-14, con X1 a X12, `useServiceHealth` para el pie (opción a) y la barra global en su propia fila (opción 1) |

## 1. Resumen
S4 cierra la HU4:
- **Deuda de S2 (pie de salud).** El indicador "Servicio disponible / no disponible" ya no se queda con el estado del montaje. `useServiceHealth` consulta `/health` cada 15 s mientras la pestaña está visible, y de inmediato al volver a ella o con el evento `online`. En Chrome sobre Docker, con Redis detenido pasa a rojo y al reiniciarlo vuelve a "Servicio disponible", las dos veces en menos de 18 s y sin recargar.
- **Deuda de S2 (espacio vacío en los KPI).** La barra global y la demanda activa salen de la tarjeta de ocupación a una fila de ancho completo bajo el grid. Las 4 tarjetas miden 98 px en todos los anchos; antes, a 1280 px, medían 146 con unos 70 px de contenido, y a 1024 y 768 "Ocupados" quedaba igual de vacía.
- **Accesibilidad.** axe WCAG 2 A/AA da 0 violaciones en `FlightDashboardView` a 1280 y 640 px en 5 estados: en vivo con entradas en el feed, SOLD_OUT, 503 en la carga, vuelo no encontrado y "Sin sincronizar". Además, una prueba recorre con Tab cada control y exige un `outline` sólido visible (WCAG 2.4.7, que axe no revisa). Dos mutaciones comprueban que las pruebas detectan fallas.
- **DoD verificado de punta a punta** sobre Docker reconstruido desde cero: la matriz HTTP de `/metrics` y la demo en dos pestañas de Chrome real (bloquear, liberar, vencer con el TTL real de 300 s, comprar y agotar), con la consola limpia.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| frontend | `hooks/useServiceHealth.ts` (nuevo) | Estado `checking` / `up` / `down` de `/health`: sondeo de 15 s solo con la pestaña visible, nueva consulta con `visibilitychange` y `online`, y aborto de la consulta anterior para que una respuesta vieja no pise una nueva |
| frontend | `App.tsx` | El pie usa `useServiceHealth` en lugar de un único `getHealth` al montar |
| frontend | `views/dashboard/components/OccupancyKpiGrid.tsx` | La tarjeta "Ocupación confirmada" queda solo con su %. Debajo del grid va una fila `kpi-demand` con "Demanda activa", el total de asientos y la barra global |
| frontend | `views/dashboard/FlightDashboardView.tsx` | `KPI_VALUES` separa `occupancy` y `demand`: cada tarjeta se resalta solo cuando cambia su propio valor |
| e2e | `e2e/dashboard-a11y.spec.ts` (nuevo) | axe a 1280 y 640 px en los 5 estados. Para el 503 y "Sin sincronizar" se intercepta `/metrics`, y para cortar el socket, el WebSocket y el *long-polling* (`socketOutage`), sin detener servicios compartidos |
| e2e | `e2e/support/axe.ts` | `expectVisibleFocusOnTab(page, names)`: Tab hasta llegar a cada control nombrado, exigiendo en cada parada `:focus-visible` y un `outline` sólido de al menos 2 px |
| e2e | `e2e/dashboard.spec.ts` | Regresión a 1280, 1024 y 768 px: las 4 tarjetas con el mismo alto (±1 px) y la barra fuera de ellas, en su propia fila del ancho del grid |
| frontend (pruebas) | `services/health.service.test.ts` (nuevo) | `GET /api/health` con el `signal` y el 503 como `ApiError` (el archivo estaba al 0 % en la cobertura) |
| docs | `README.md`, `docs/architecture.md`, `docs/ia.md`, `plan.md` | La demo del dashboard en dos pestañas, el hook de salud, el layout de los KPI, la spec de accesibilidad, el conteo de pruebas y el cierre de S4 |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `hooks/useServiceHealth.test.ts` (7 casos): estado inicial, down → up en el siguiente sondeo, una dependencia caída, sin sondeo con la pestaña oculta y consulta al volver, `online`, una respuesta vieja no pisa una nueva, aborto al desmontar | unit | `01-red-unit-rtl.txt` (módulo inexistente) | ✔ |
| `App.test.tsx`: el pie vuelve a "Servicio disponible" en el siguiente sondeo, sin recargar | RTL | `01-red-…` | ✔ |
| `FlightDashboardView.test.tsx`: "Demanda activa" y la barra fuera de las tarjetas, en `kpi-demand`; resaltado por valor (un bloqueo resalta disponibles, bloqueados y demanda, pero no la ocupación confirmada) | RTL | `01-red-…` (4 fallos) | ✔ |
| `e2e/dashboard.spec.ts`: tarjetas del mismo alto con la barra en su propia fila, a 1280, 1024 y 768 px | Playwright (regresión) | `02-red-e2e-a11y-layout.txt` (48 px de diferencia; barra dentro de la tarjeta) | ✔ |
| `e2e/dashboard-a11y.spec.ts`: axe en 5 estados × 2 anchos, más foco con Tab en vivo y en el 503 | Playwright | Sin rojo de producto: el dashboard ya cumplía. El primer intento falló por dos errores de la prueba (ver §4); `03-mutation-a11y.txt` prueba que detecta fallas reales | ✔ |

**Cobertura** (`npm run test:cov`, `evidence/s4/30-gate-test-cov.txt`):
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` | 100 % (`adapters`: 98,11 %) | ≥ 80 % |
| `backend/src/flights` | 100 % | ≥ 80 % |
| `backend/src/realtime` | 100 % | ≥ 80 % |
| `shared` | 100 % | ≥ 80 % |
| `frontend/src/views/dashboard` | 100 % (ramas: 95,53 %) | ≥ 80 % (umbral activo) |

## 4. Evidencias
Todo en `docs/flight-status-dashboard/reports/evidence/s4/`:
- **Antes y después:** `00-before-dashboard-{1280,1024,768,640}px.png` y `00-before-layout.txt` (posición y alto de cada tarjeta), y `05-after-…` con el mismo formato. Las 4 tarjetas pasan de 146/146/146/146 a 98 px a 1280; a 1024 y 768 px, de 98/98/146/146 a 98. Sin desborde horizontal y con la consola vacía en los 4 anchos.
- **Rojo:**
  - `01-red-unit-rtl.txt` (hook inexistente y 4 fallos de RTL);
  - `02-red-e2e-a11y-layout.txt` (las 3 regresiones de layout).

  En esa misma corrida, 4 pruebas de accesibilidad fallaron por defectos de la propia prueba, no del producto: el `POST …/lock` lleva el `sessionId` en el cuerpo, no en un header, y `context.setOffline` no cierra un WebSocket ya abierto en Chromium. Las dos cosas se corrigieron en la prueba.
- **Mutaciones (`03-mutation-a11y.txt`):**
  - sin `aria-label` en `OccupancyBar`, axe reporta `role-img-alt` en las 3 barras;
  - con `outline: none` en `:focus-visible`, `expectVisibleFocusOnTab` falla (`none 3px …`).

  El código se restauró y se verificó con `git diff`.
- **Verde focalizado:** `04-green-e2e-dashboard.txt` (las 18 pruebas de Playwright del dashboard).
- **Estáticas (`06-static-checks.txt`):**
  - `check:hex` = 0;
  - 0 `dangerouslySetInnerHTML`;
  - 0 SQL interpolado: se revisó cada `${` de los archivos que arman SQL, incluidos los de varias líneas, y solo hay logs y valores;
  - `spec.md` idéntico al commit que lo creó (`3bc6db3`). No existe en `main`, así que el diff contra `main` no sirve como criterio.
- **Idioma (`07-english-check.txt`):** 0 comentarios nuevos en español en el código de HU4 y 0 commits en español en los 14 de la rama.
- **Docker desde cero (`10-docker-from-scratch.txt`):** `down -v` + `up --build -d --wait` sobre `66e3b51`. Los 4 servicios quedan `healthy`; `db-init` corre las 3 migraciones (verificado con `psql`) y el seed (588 vuelos y 70 560 asientos).
- **Matriz HTTP en vivo (`11-live-metrics-matrix.txt`):**
  - 200 con el invariante global y por cabina, sin PII;
  - 2 bloqueos → `locked` 0 → 2 y `available` 84 → 82, con el invariante intacto;
  - 400 con un id malformado y con un UUID v1;
  - 404;
  - 503 con Redis detenido, y 200 al reiniciarlo.
- **Chrome real con dos pestañas (`20`–`26`; detalle en `26-chrome-demo-log.txt`):**
  - bloquear 2 → +2/−2;
  - liberar 1 → −1/+1;
  - comprar → +1 ocupado y 30,8 % (PNR `7NYNGX`);
  - vencimiento con el TTL real de 300 s → "liberado por tiempo expirado" una sola vez por asiento;
  - pie rojo con Redis detenido → verde al reiniciarlo, sin recargar;
  - SOLD_OUT en vivo en SK013-1215 (PNR `X7SYWV`): badge "Agotado", banner y 100,0 %.

  La consola no mostró errores en ningún paso.
- **Gate (`30-gate-*.txt`, `31-gate-e2e-web.txt` y `32-…`):** corrida completa en verde: `typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov`, `test:e2e`, `test:e2e:web -- --workers=1` y `check:hex` = 0.
  - Totales: `shared` 241, backend unit 302, frontend 467 (antes 456: +7 de `useServiceHealth`, +2 de RTL y +2 de `health.service`), backend e2e 279 (29 suites) y Playwright 58 con `--workers=1` (antes 45: +10 de axe, +3 de layout).
  - `32-gate-rerun-after-health-service-test.txt`: la cobertura mostró `services/health.service.ts` al 0 %. Está fuera de las carpetas con umbral, pero es el servicio que ahora sondea, así que se le agregó una prueba (URL, `signal` y el 503). Se repitió la parte afectada: `test:cov` del frontend, `typecheck`, `lint` y `format:check`.

## 5. Checklist de completitud (= DoD del spec)
| Ítem del DoD | Evidencia | Estado |
|---|---|---|
| `GET /api/flights/:flightId/metrics` con 200, 400, 404 y 503, y el invariante siempre | `flights-metrics.e2e-spec.ts` y `flights-metrics-redis-down.e2e-spec.ts` (en `30-gate-test-e2e.txt`), `11-live-metrics-matrix.txt` sobre Docker desde cero; invariante en `shared/test/occupancy.test.ts` (vuelos aleatorios) y en `dashboardEvents.test.ts` (500 eventos) | ✅ |
| Sincronización en vivo de `seat.locked`, `seat.released` (manual y expirado), `seat.booked` y `flight.status_changed` en dos pestañas reales | `dashboard-realtime.spec.ts` (2 escenarios) y la demo en Chrome `20`–`26` (el vencimiento con el TTL real de Docker) | ✅ |
| Docker desde cero (`down -v && up --build -d --wait`), consola limpia en `:5173` y `check:hex` = 0 | `10-docker-from-scratch.txt`, consola sin errores en `26-…` y en `05-after-layout.txt`, `06-static-checks.txt` | ✅ |
| Cobertura ≥ 80 % en `shared`, `backend/src/flights`, `seats`, `realtime` y `frontend/src/views/dashboard` (X1) | §3 y `30-gate-test-cov.txt` | ✅ |
| `typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov`, `test:e2e` y `test:e2e:web -- --workers=1` en verde | `30-gate-*.txt` y `31-gate-e2e-web.txt` | ✅ |
| axe: 0 violaciones WCAG 2 A/AA a 1280 y 640 px (foco visible, `role="img"` con `aria-label` completo, `aria-live="polite"`) | `dashboard-a11y.spec.ts` (5 estados × 2 anchos + Tab) y `03-mutation-a11y.txt` | ✅ |
| Cero `dangerouslySetInnerHTML`, cero SQL concatenado y `spec.md` sin cambios | `06-static-checks.txt` (además, `npm run lint` bloquea los dos primeros) | ✅ |
| Commits y comentarios en inglés; docs actualizados | `07-english-check.txt`; `README.md`, `docs/architecture.md`, `docs/ia.md` y `plan.md` | ✅ |
| Deudas de S2: pie de salud y espacio vacío de los KPI | `useServiceHealth` + `23`/`24`; la regresión de layout + `00`/`05` | ✅ |
| Reporte `slice-04-report.md`, commit y push; el PR lo abre la persona responsable | Este reporte | ✅ |

## 6. Desviaciones respecto al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| X3. axe en 5 estados (no solo el normal) | El spec pide 0 violaciones en `FlightDashboardView`; los estados con aviso, banner o error tienen su propio marcado | Checklist S4 (2026-12-14) |
| X9. La demo agrega el vencimiento por tiempo y el agotado | El DoD pide los 4 eventos "manual y expirado" en dos pestañas reales | Checklist S4 |
| Opción 1. "Demanda activa" va en la fila de la barra global, no en la tarjeta de ocupación | La barra pinta ocupados + bloqueados, que es justamente la demanda; así las 4 tarjetas KPI tienen el mismo alto | Checklist S4 |
| D-S4-1 (nueva). La fila de demanda muestra el total de asientos ("120 asientos") | Es el denominador de la barra y no aparecía en ningún otro lugar del resumen global; replica el encabezado de las tarjetas por cabina | Revisión humana (2026-12-14) |
| D-S4-2 (nueva). Cada tarjeta se resalta solo con su propio valor (`occupancy` y `demand` por separado) | Con la demanda en su propia fila, un bloqueo que no cambia la ocupación confirmada ya no debe resaltar esa tarjeta | Revisión humana (2026-12-14) |
| D-S4-3 (nueva). "Sin sincronizar" se provoca cortando el socket desde Playwright (`routeWebSocket` + `route`), no con `context.setOffline` | `setOffline` no cierra un WebSocket abierto en Chromium (se midió: el indicador siguió "En vivo" 15 s); detener el backend o Redis de pruebas afectaría a otras specs | Revisión humana (2026-12-14) |
| D-S4-4 (nueva). El criterio de "`spec.md` sin cambios" es `git diff HEAD` más su historial (un solo commit, `3bc6db3`) | `spec.md` se creó en esta rama: contra `main` siempre aparece como archivo nuevo | Revisión humana (2026-12-14) |
| D-S4-5 (nueva). Las capturas a 640 px salen de Chrome real vía Playwright, no de la ventana de la demo | `resize_window` no tuvo efecto en esta sesión de Chrome (`innerWidth` siguió en 1821, igual que en S3) | Revisión humana (2026-12-14) |

### 6.1 Aprobaciones
- 2026-12-14: checklist de S4, X1 a X12, la opción a) para el pie y la opción 1 para los KPI aprobados antes de empezar.
- 2026-12-14: revisión humana realizada. D-S4-1 a D-S4-5 aprobadas, junto con la prueba agregada a `services/health.service.ts` después del gate (`f9a1fcf`). **S4 cerrada sin pendientes y, con ella, la HU4.**

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| `SeatMapView` descarta los eventos que llegan antes de su GET inicial (Q5) | Baja | Siguiente HU |
| `useSeatMapSocket` también lo usa el dashboard, y el nombre ya no describe todo su uso | Baja | Renombrar a `useFlightRoomSocket` si aparece un tercer consumidor |
| `seat-expiry`: H1 queda como hipótesis residual si la intermitencia vuelve | Baja (investigación cerrada) | Siguiente HU, solo con evidencia nueva |

Las dos deudas bajas de S2 quedan cerradas en S4.

## 8. Riesgos y siguientes pasos
- **HU4 cerrada** (2026-12-14): S1 a S4 cerradas y el DoD del spec completo. El PR lo abre manualmente la persona responsable (Q10).
- Los datos de la demo quedan en la BD de desarrollo: SK012-1215 con 4A comprado y SK013-1215 agotado. Con `docker compose down -v` se vuelve al seed.
