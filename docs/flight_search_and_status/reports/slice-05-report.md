# Reporte técnico — S5 Pulido UX/UI, E2E y Definition of Done

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu1-flight-search-realtime` / _pendiente_ |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 (orden de ejecución de la etapa 5) |

## 1. Resumen
S5 cierra la HU1. La búsqueda muestra skeletons con la forma de la tarjeta mientras carga, un estado vacío con el ícono `travel-calm` y una sugerencia (otra fecha o invertir la ruta), y un botón ⇄ que invierte origen y destino y revalida. La vista es usable a 625 px (dos ventanas en 1280 px) sin desbordes. Los tres íconos oficiales del kit tienen su lugar: `search-flights` junto al título de la búsqueda, `easy-booking` en el CTA "Seleccionar" y `travel-calm` en el estado vacío.

La validación quedó automatizada con Playwright: 9 pruebas en 3 specs (ONE_WAY, ROUND_TRIP y tiempo real con dos contextos de navegador: DELAYED → CANCELLED → SOLD_OUT sin recarga), más un escaneo axe WCAG 2 A/AA que encontró y obligó a corregir el contraste del CTA. La suite usa su propia base, API y web, así que corre junto a `npm run dev` sin tocar la base de desarrollo.

`docker compose up --build -d --wait` levanta ahora el stack completo desde cero sin pasos manuales: un servicio `db-init` migra y siembra antes de la API. Las prohibiciones de XSS y SQL armado con valores son reglas de ESLint.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| frontend | `components/ui/Skeleton.tsx`, `views/flights/components/FlightCardSkeleton.tsx` | Skeleton decorativo (`aria-hidden`, pulso solo con `motion-safe`) y tarjeta skeleton con la misma caja que `FlightCard` (T5.1) |
| frontend | `FlightsView.tsx`, `FlightResultsSection.tsx` | El estado de carga guarda la consulta y pinta las secciones (ida y, si aplica, vuelta) con 3 skeletons; `role="status"` "Buscando vuelos…" solo para lectores de pantalla (T5.1) |
| frontend | `views/flights/components/EmptyResults.tsx` | Estado vacío con `travel-calm` y sugerencia por sección (T5.2, T5.5) |
| frontend | `SearchBar.tsx`, `searchForm.ts` (`swapRoute`) | Botón ⇄ "Invertir origen y destino" que marca ambos campos como tocados (revalida). Nueva grilla: origen ⇄ destino en un bloque; filas completas en `sm` (T5.3, T5.4) |
| frontend | `components/ui/Button.tsx` | Prop `icon` (ícono del kit en blanco sobre coral, oculto si está deshabilitado). CTA a 19 px bold y hover que eleva en vez de pasar a naranja (contraste, ver desviación 1) (T5.5, T5.6) |
| frontend | `FlightCard.tsx` | Ícono `easy-booking` en "Seleccionar"; `data-testid="departure-time"`; columna de acción `w-56`; "+1" en rojo (el naranja daba 2,6:1 sobre blanco) |
| frontend | `components/ui/fieldStyles.ts` | Anillo de foco naranja visible en inputs y selects (`focus-visible:ring-2`): antes `outline-none` anulaba el `:focus-visible` global (T5.6) |
| frontend | `e2e/*.spec.ts`, `e2e/support/*`, `playwright.config.ts`, `tsconfig.e2e.json` | Playwright (T5.7): `start-api.ts` recrea `skysworn_e2e` en `postgres-test`, migra, siembra, compila la API a `backend/dist-e2e` y la arranca en :3100; Vite en :5180. `@axe-core/playwright`. `pg` declarado como dependencia de desarrollo donde se usa |
| frontend | `vite.config.ts` | Vitest solo toma `src/**/*.test.*` (no las specs de Playwright) |
| raíz | `eslint.config.mjs` | Regla de backend contra SQL armado con template literals o `+` en `query`, `where`, `select`, `orderBy`, `from`, joins… (T5.8). Mensajes de las reglas en inglés |
| raíz | `docker-compose.yml` | Servicio `db-init` (migraciones + seed) con la imagen del backend; la API depende de que termine bien (T5.9) |
| raíz | `.gitignore`, `.prettierignore`, `.dockerignore`, `package.json` | Artefactos de Playwright y `dist-e2e` ignorados; `frontend/e2e` fuera del contexto Docker; script `test:e2e:web` |
| backend | `common/config/env.validation.ts`, `main.ts` | Dos mensajes de desarrollo que seguían en español pasan a inglés (convención de idioma) |
| docs | `docs/architecture.md`, `README.md`, `docs/ia.md`, `plan.md` | Versión final de arquitectura (sección 11: pruebas y controles estáticos), arranque con Docker en un paso, guía de demo, comandos de Playwright, bitácora y checklist (T5.10) |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| Skeletons en la sección de ida mientras carga, sin sección de vuelta en ONE_WAY | RTL | `evidence/s5/01-frontend-red.txt` | `10-test-cov.txt` |
| Estado vacío con "otra fecha", "invertir la ruta" e ícono `travel-calm` | RTL | `01-…-red.txt` | `10-…` |
| Swap invierte y busca la ruta inversa; swap con un solo campo revalida y muestra "Selecciona el origen" | RTL | `01-…-red.txt` | `10-…` |
| ONE_WAY: botón deshabilitado sin datos, skeleton visible (API demorada 800 ms), 4 vuelos ordenados con precio y "Seleccionar" habilitado, sin sección de vuelta | Playwright | `02-playwright-red.txt` | `12-playwright-green.txt` |
| Swap en el navegador real; estado vacío a hoy+30 | Playwright | `02-…` | `12-…` |
| axe-core WCAG 2 A/AA sobre la página de resultados: 0 violaciones | Playwright | `02-…` (contraste del CTA) | `12-…` |
| 625 px: sin scroll horizontal y todos los "Seleccionar" dentro del ancho | Playwright | pasaba antes (la vista ya era responsive) | `12-…` |
| ROUND_TRIP: dos secciones (4 + 3 vuelos) con rutas invertidas; regreso con `min` = ida y error inline; volver a solo ida oculta el regreso y busca un tramo | Playwright | pasaban antes (funcionalidad de S2) | `12-…` |
| Tiempo real con 2 contextos: DELAYED (badge, botón habilitado, resaltado, toast) → CANCELLED ("Vuelo cancelado" deshabilitado) → SOLD_OUT ("Sin cupos" deshabilitado); filtros intactos y sin recarga (marcador en `window`) | Playwright | ver nota | `12-…`, `13-playwright-other-context-sold-out.png` |
| Reglas de ESLint contra SQL armado y `dangerouslySetInnerHTML` | mutación | `03-static-mutation-red.txt` (4 errores en archivos temporales) | `07-lint.txt` |

**Nota sobre el rojo de tiempo real:** en `02-playwright-red.txt` la prueba falló por un error de la propia prueba (`<details open="">` devuelve `""`, que es falsy, y el helper volvía a cerrar el panel antes del segundo cambio). El primer cambio (DELAYED) ya pasaba en la otra pestaña, como se esperaba de S4. Se corrigió el helper, no el producto.

**Totales:** backend 105 unitarias + 81 e2e/integración (sin cambios) · frontend 135 (antes 133) · shared 22 · Playwright 9.

**Cobertura (`npm run test:cov`, `evidence/s5/10-test-cov.txt`):**
| Módulo | % líneas | Meta |
|---|---|---|
| `shared` | 100 % | ≥ 80 % |
| `backend/src/flights` | 98,73 % | ≥ 80 % |
| `backend/src/realtime` | 100 % | ≥ 80 % |
| backend total | 99,43 % | ≥ 80 % |
| `frontend/src` | 99,32 % (`views/flights` 99,3 %) | ≥ 80 % |

## 4. Evidencias
Todas en `docs/flight_search_and_status/reports/evidence/s5/` (rutas locales reemplazadas por `<repo>`; sin códigos de color).

| Comando | Resultado | Archivo |
|---|---|---|
| `docker compose down -v && docker compose up --build -d --wait` | 5 servicios; `db-init` migra y siembra 588 vuelos / 70 560 asientos y termina; backend y frontend healthy; `/api/health` ok; búsqueda real con 4 vuelos; web 200 | `04-docker-from-scratch.txt` |
| `npm run typecheck` | 0 errores (incluye `tsconfig.e2e.json`) | `06-typecheck.txt` |
| `npm run lint` + `prettier --check .` | 0 errores, 0 warnings, sin diferencias | `07-lint.txt` |
| `npm run build` | build de los 3 workspaces | `08-build.txt` |
| `npm run check:hex` | 0 coincidencias | `09-check-hex.txt` |
| `npm run test:cov` | umbrales cumplidos | `10-test-cov.txt` |
| `npm run test:e2e` | 13 suites, 81 pruebas | `11-backend-e2e.txt` |
| `npm run test:e2e:web` | 9 pruebas Playwright en verde (53 s) | `12-playwright-green.txt` |
| greps de T5.8 | 0 / 0 / 0 | `14-static-checks.txt` |
| `git diff --stat docs/flight_search_and_status/spec.md` | vacío | `15-spec-diff.txt` |

**Prueba en navegador (IA, Chrome):**
1. **Antes de cambiar nada** se revisó la vista de dev en Chrome (no se guardó captura): sin swap, "Buscando vuelos…" como texto, sin íconos del kit en la UI.
2. **Stack Docker desde cero (build de producción con nginx), dos pestañas, Ida y vuelta BOG ⇄ CTG.** En la pestaña A, el simulador marcó SK041-1218 (vuelo de **vuelta**) como Retrasado. En la pestaña B, sin recarga (`performance.getEntriesByType('navigation').length = 1` y marcador en `window` intacto), la tarjeta de la sección "Vuelos de vuelta" pasó a "Retrasado" (`05-browser-docker-other-tab-inbound-delayed.jpg`). Luego volvió a "A tiempo" y B mostró el toast "Vuelo SK041-1218 ahora está A tiempo".
3. **Ajustes visuales encontrados en la prueba:** (a) el ícono `search-flights` en blanco dentro de "Buscar vuelos" era ilegible a 24 px (trazos finos en un lienzo de 1024 px): se movió junto al título, a 48 px y en sus colores; el calendario de `easy-booking` sí se lee en el CTA. (b) Una página en blanco en dev resultó ser una transformación de Vite obsoleta tras escribir un archivo en dos pasos; no era del código (tsc y Vitest pasaban).
4. **Fallo de entorno encontrado y corregido:** la primera versión de `start-api` compilaba con `nest build`, que borra `backend/dist` y tumbó el `nest --watch` de `npm run dev`. Ahora compila con `tsc --outDir dist-e2e`; se verificó que la API de dev sigue arriba durante una corrida completa de Playwright.

## 5. Checklist de completitud S5 = DoD del spec — matriz
| Criterio del DoD (spec §10 + plan) | Estado | Evidencia |
|---|---|---|
| Entorno local con Docker (Postgres + Redis) y seed cargado sin errores | ✅ | `04-docker-from-scratch.txt` (desde `down -v`; `db-init` "+588 flights") |
| Estructura de carpetas respetada en `backend/`, `frontend/`, `shared/` y `docs/brand/` | ✅ | §8 del spec contra `docs/architecture.md` §3–4; los nuevos archivos viven en `components/ui/`, `views/flights/components/` y `frontend/e2e/`. `views/seats`, `views/dashboard`, `bookings/` y `useSessionId.ts` siguen fuera de alcance (Q12) |
| Contratos de `shared/` compilando sin errores en ambos lados | ✅ | `06-typecheck.txt`, `08-build.txt` |
| UI alineada al kit de marca (sin hex quemados, logo, lema, íconos oficiales) | ✅ | `09-check-hex.txt`; logo y lema en `Header` (pruebas RTL); 3 íconos del kit (§2); capturas 05 y 13 |
| Búsqueda obligatoria ONE_WAY y ROUND_TRIP con UX completa (skeletons, vacío, responsive, swap) | ✅ | Playwright 1–3, 5, 7–9; RTL de skeleton, vacío y swap |
| Accesibilidad básica (labels, foco visible, contraste AA) | ✅ | Playwright 4 (axe WCAG 2 A/AA = 0 violaciones); anillo de foco en controles |
| Sincronización en tiempo real verificada en 2 pestañas (Playwright + manual) | ✅ | Playwright 6 (2 contextos, 3 estados); prueba manual §4.2 sobre el stack Docker |
| Controles de seguridad en inputs y pruebas del módulo `flights` en verde | ✅ | `11-backend-e2e.txt` (validación, 400/404, rate limit, CORS, payload), `10-test-cov.txt`; reglas ESLint de XSS/SQL con mutación (`03-…`) |
| Gate común (typecheck, lint, pruebas, cobertura ≥ 80 %, spec sin cambios) | ✅ | `06`, `07`, `10`, `11`, `12`, `15` |
| Documentación final (`architecture.md`, `ia.md`, README) | ✅ | Este commit |
| Reporte S5 con la matriz del DoD y evidencias | ✅ | Este documento |
| PR abierto tras tu aprobación | ⏳ | Pendiente de tu aprobación (T5.12) |

## 6. Desviaciones respecto al spec y al plan
| # | Desviación | Justificación | Decidida por |
|---|---|---|---|
| 1 | El CTA primario usa texto de 19 px bold y su hover eleva el botón (−1 px) en vez de pasar a naranja | Blanco sobre coral da 3,2:1: solo cumple AA como "texto grande" (≥ 18,66 px bold). Blanco sobre naranja da 2,6:1 y no cumple en ningún tamaño; axe lo detectó con el cursor sobre "Buscar vuelos". Se mantienen los colores del spec (coral) y la elevación ya está en `.sw-btn-primary` del kit | IA |
| 2 | El ícono `search-flights` va junto al título de la búsqueda, no dentro de la barra | A 24 px en blanco sobre coral sus trazos no se distinguen (§4.3). A 48 px en sus colores sí, y sigue siendo el encabezado del bloque de búsqueda | IA |
| 3 | El swap usa el carácter ⇄ | Q9 limita la UI a los 3 íconos del kit y ninguno representa "invertir". Lleva `aria-label` y `title` | IA |
| 4 | T5.8 se resolvió con reglas de ESLint (más los greps como evidencia), no con scripts nuevos | Una regla de lint falla en cada `npm run lint` y en el editor; un grep solo cuando alguien lo corre. La de XSS ya existía; se agregó la de SQL y se comprobó con mutación | IA |
| 5 | `docker-compose.yml` incluye un servicio `db-init` | El plan pedía "up + migraciones + seed" como pasos; con `db-init` un solo `up` deja la demo lista y la API no arranca sobre una base sin migrar | IA |
| 6 | Playwright usa el Chrome instalado por defecto y no guarda video | Evita descargar navegadores y ffmpeg. `PW_BROWSER=bundled` usa el Chromium de Playwright. La evidencia es la salida, las capturas y la traza (`--trace on`), que no se versiona: pesa 4 MB y contiene rutas locales; se regenera con `npx playwright test e2e/realtime.spec.ts --trace on` en `frontend/` | IA |
| 7 | Los 625 px reemplazan a 640 px en la prueba responsive | Dos ventanas de 640 px dejan ~625 px de viewport útil tras la barra de desplazamiento, por debajo del breakpoint `sm` | IA |

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| `npm audit`: 26 vulnerabilidades (2 críticas en `tinypool` vía Vitest 3, moderadas en `minimatch` vía `@nestjs/cli`/TypeORM), todas en dependencias de desarrollo y con arreglo solo por versión mayor (Vitest 5, Nest CLI 12) | Media | Mantenimiento antes del Objetivo 2 |
| Los íconos del kit son PNG de 1024 px (~200 kB cada uno) mostrados a 24–56 px; el kit no trae SVG ni ícono de swap ni de equipaje | Baja | Pedir SVG al dueño del kit |
| Sin control de orden de eventos (del plan y S4) | Baja | Objetivo posterior |
| PATCH sin autenticación (del plan, Q5) | Alta en producción, aceptable en demo | Antes de exponer el simulador fuera de local |

## 8. Riesgos y siguientes pasos
- **Riesgo:** `docker compose down -v` borra los volúmenes de desarrollo; en esta corrida se reconstruyeron con el seed (sin datos manuales que perder).
- **Siguiente:** tu revisión de este reporte y, con tu aprobación, el PR de `feat/hu1-flight-search-realtime` hacia `main` (T5.12).
