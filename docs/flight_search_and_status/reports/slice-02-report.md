# Reporte técnico — S2 Ida y vuelta (`ROUND_TRIP`)

| Campo | Valor |
|---|---|
| Fecha | 2026-12-12 |
| Rama / commit | `feat/hu1-flight-search-realtime` / `503ea7e` (S2), `d351c68` (Node 26), `285c36c` (ajustes visuales) |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-12 (orden de ejecución de la etapa 2) |

## 1. Resumen
La búsqueda de ida y vuelta funciona de punta a punta. `GET /api/flights` exige `returnDate` en `ROUND_TRIP`, valida que sea una fecha real y que no sea anterior a la ida, y devuelve `inbound` con la ruta invertida en la fecha de regreso. Las dos consultas corren en paralelo y los bloqueos de Redis se cuentan con una sola llamada para todos los vuelos. En la UI, un control segmentado accesible ("Solo ida" / "Ida y vuelta") muestra u oculta la fecha de regreso, y los resultados aparecen en dos secciones ("Vuelos de ida" y "Vuelos de vuelta"), cada una con su encabezado de ruta y su mensaje de vacío.

**Demostrable:** `npm run dev` → en http://localhost:5173 elegir "Ida y vuelta", BOG → CTG, ida mañana y regreso 3 días después → dos secciones con sus tarjetas.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| backend | `src/common/validation/validators.ts` | Nuevo decorador `IsNotBeforeDate(property)`: solo compara cuando ambas fechas son válidas |
| backend | `src/flights/dto/search-flights-query.dto.ts` | `returnDate` obligatorio en `ROUND_TRIP` (`IsDefined`), formato y fecha real, `returnDate ≥ departureDate`; sigue prohibido en `ONE_WAY` (T2.1) |
| backend | `src/flights/flights.service.ts` | `inbound` = `destination → origin` en `returnDate`; `Promise.all` de ambas consultas; una sola llamada a `countActiveLocks` con los ids de ida y vuelta; sin Redis si no hay vuelos (T2.2) |
| frontend | `src/components/ui/SegmentedControl.tsx` | `role="radiogroup"` + `role="radio"`/`aria-checked`, tabindex itinerante, flechas con ciclo, foco visible con token (T2.3) |
| frontend | `src/views/flights/searchForm.ts` | `tripType` y `returnDate` en el formulario; validación del regreso; `withTripType` (limpia el regreso al pasar a solo ida); `toSearchQuery` omite `returnDate` en ONE_WAY |
| frontend | `src/views/flights/components/SearchBar.tsx` | Control de tipo de viaje; campo "Fecha de regreso" solo en ida y vuelta con `min` = fecha de ida (o hoy); error inline si la ida queda después del regreso; al pasar a solo ida se limpia valor y error (T2.4) |
| frontend | `src/views/flights/components/FlightResultsSection.tsx`, `FlightsView.tsx` | Sección reutilizable (`<section aria-labelledby>`) con encabezado de ruta y vacío propio; dos secciones en ida y vuelta (T2.5) |
| frontend | `src/components/layout/Header.tsx`, `FlightCard.tsx` | Hallado en la prueba en navegador: el logo se veía de ~14 px de alto porque el PNG oficial dibuja el logotipo sobre un lienzo transparente con margen; se recorta el margen con `object-cover` y se alinea con el borde del contenido. Las horas de las tarjetas pasan a columnas de ancho fijo con `tabular-nums` (antes la llegada se desplazaba según los dígitos) |
| raíz | `.nvmrc`, `package.json`, `package-lock.json`, `Dockerfile`s, `README.md` | Migración a Node 26 LTS (ver desviación 5) |
| docs | `docs/architecture.md`, `docs/ia.md`, `plan.md` | Componentes nuevos, diagrama de flujo con la consulta paralela, bitácora y checklist |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `SearchFlightsQueryDto` ROUND_TRIP: válido, mismo día, sin/vacío `returnDate`, regreso antes de la ida (mensaje exacto), `2026-13-01`, texto libre, sin comparar si la ida es inválida | unit (Jest) | `evidence/s2/01-backend-unit-red.txt` | `01b-backend-unit-green.txt` |
| `FlightsService.search` ROUND_TRIP: ruta invertida y fecha de regreso, una llamada a `countActiveLocks` con todos los ids, consultas en paralelo, inbound sin outbound; ONE_WAY hace una sola consulta (regresión) | unit | `01-…-red.txt` | `01b-…-green.txt` |
| 400 del plan: `ROUND_TRIP` sin `returnDate`, `returnDate < departureDate`, `returnDate=2026-13-01` (todos con `field: returnDate`) | e2e | `02-backend-e2e-red.txt` | `02b-backend-e2e-green.txt` |
| Funcionales (rutas `TRA`/`TRB`): outbound ordenado; inbound solo `TRB → TRA` del día de regreso, ordenado (excluye el de 00:30Z del día siguiente y el de la ruta de ida ese día); cupos en ambos grupos con BOOKED y bloqueos (114, 120, 116, 120); regreso el mismo día → 200; inbound vacío; ONE_WAY → `inbound = []` | e2e | `02-…-red.txt` | `02b-…-green.txt` |
| `SegmentedControl` (radiogroup, tabindex, clic, flechas con ciclo); `searchForm` (regreso obligatorio, inválido, antes de la ida, ignorado en ONE_WAY, `withTripType`, `toSearchQuery`); SearchBar (toggle, `min` del regreso, botón, error inline, limpieza al pasar a ONE_WAY, envío); FlightsView (dos secciones con títulos y tarjetas, vacío por sección, ONE_WAY sin sección de vuelta) | RTL / unit (Vitest) | `03-frontend-red.txt` | `03b-frontend-green.txt` |

**Totales:** backend 90 unitarias + 61 e2e/integración (antes 77 + 52) · frontend 71 (antes 49) · shared 20.

**Cobertura (`npm run test:cov`, `evidence/s2/07-test-cov.txt`):**
| Módulo | % líneas | Meta |
|---|---|---|
| `shared` | 100 % | ≥ 80 % |
| `backend/src/flights` | 98,11 % (`flights.service.ts` y `dto` 100 %) | ≥ 80 % |
| `backend/src/seats` | 100 % | ≥ 80 % |
| backend total | 99,32 % | ≥ 80 % |
| `frontend/src` | 99,19 % (`views/flights` 100 %, `SegmentedControl` 100 %) | ≥ 80 % |

Sin cubrir en lo nuevo: la rama de envío del formulario inválido en `SearchBar.tsx:61-63` (el botón está deshabilitado, así que el clic no llega) y las ramas de `ArrowUp`/`ArrowDown` del control segmentado (se prueban `ArrowRight`/`ArrowLeft`).

## 4. Evidencias
Todas en `docs/flight_search_and_status/reports/evidence/s2/` (rutas locales reemplazadas por `<repo>`).

| Comando | Resultado | Archivo |
|---|---|---|
| `curl "…tripType=ROUND_TRIP&origin=BOG&destination=CTG&departureDate=2026-12-14&returnDate=2026-12-17"` | 200; `outbound` 4 vuelos BOG→CTG del 14, `inbound` 3 vuelos CTG→BOG del 17, ambos ordenados | `08-curl.txt` |
| `curl` con `returnDate < departureDate` | 400 `field: returnDate` | `08-curl.txt` |
| `curl` sin `returnDate` / con `2026-13-01` | 400 `field: returnDate` | `08-curl.txt` |
| `curl` regreso el mismo día / ONE_WAY | 200 / `inbound: []` | `08-curl.txt` |
| `redis-cli SET seat-lock:{inbound[0]}:demo-seat … EX 30` + `curl` | `availableSeats` del vuelo de regreso 120 → 119 → 120 tras `DEL` | `08-curl.txt` |
| `npm run typecheck` / `npm run lint` | 0 errores / 0 warnings | `04-typecheck.txt`, `05-lint.txt` |
| `npm run build` | build de los 3 workspaces | `06-build.txt` |
| `npm run test:cov` | backend 18 suites (151 pruebas), shared 20, frontend 71; umbrales cumplidos | `07-test-cov.txt` |
| `npm run check:hex` | 0 coincidencias | `09-check-hex.txt` |
| `git diff --stat docs/flight_search_and_status/spec.md` | vacío | `10-spec-diff.txt` |
| `npx prettier --check .` | sin diferencias | — |

**Prueba en navegador (IA, Chrome, `npm run dev`):** "Ida y vuelta" BOG → CTG, ida 2026-12-14 y regreso 2026-12-17 → 4 vuelos de ida y 3 de vuelta en dos secciones (`11-browser-round-trip.jpg`). Regreso antes de la ida → error inline bajo "Fecha de regreso" y botón deshabilitado. Volver a "Solo ida" y de nuevo a "Ida y vuelta" deja el regreso vacío y sin error. Flechas del teclado mueven selección y foco en el control segmentado. Posiciones medidas en el DOM: horas alineadas en las 7 tarjetas y logotipo alineado con el título (x = 117). No se pudo probar a 640 px porque la ventana estaba maximizada; el responsive es T5.4.

## 5. Checklist de completitud S2
- [x] Validaciones `ROUND_TRIP` del spec con 400 por campo
- [x] `inbound` correcto (ruta invertida, fecha de regreso, orden)
- [x] Segmented control funcional y accesible
- [x] Limpieza de `returnDate` y su error al cambiar a solo ida
- [x] Dos secciones visualmente separadas (RTL + prueba en navegador)
- [x] Sin regresiones de S1 (todas las pruebas de S1 en verde; ONE_WAY sigue con `inbound = []`)
- [x] Gate común superado
- [x] Reporte S2 escrito y commit realizado

## 6. Desviaciones respecto al spec y al plan
| # | Desviación | Justificación | Decidida por |
|---|---|---|---|
| 1 | `ROUND_TRIP` sin `returnDate` devuelve dos mensajes en `returnDate` ("Campo obligatorio" y el de formato) | Es el mismo comportamiento que ya tenía `departureDate` en S1. Unificarlo pide cambiar el validador de fechas para ambos campos; se deja para S5 si se quiere | IA |
| 2 | El regreso antes de la ida se reporta solo en `returnDate`, con el mensaje "La fecha de regreso no puede ser anterior a la fecha de ida" (API) y "El regreso no puede ser antes de la ida" (UI) | Un solo campo por error, igual que origen = destino en S1 (desviación 4 de S1). En la UI el error aparece bajo "Fecha de regreso" aunque el cambio se haya hecho en la fecha de ida | IA |
| 3 | Componente extra `FlightResultsSection` | Evita duplicar el encabezado, la lista y el vacío entre las secciones de ida y de vuelta | IA |
| 4 | Si la ruta de vuelta no tiene vuelos pero la de ida sí, la sección de vuelta muestra "No encontramos vuelos de regreso para esta fecha." | Mensaje de vacío por sección (T2.5); el texto no lo define el spec | IA |
| 5 | Se cambia Q10: Node 26 LTS en vez de Node 22 (`.nvmrc`, `engines >=26 <27`, imágenes `node:26-alpine`, `@types/node` 26); npm 11 exige aprobar el script de instalación de `esbuild` (`allowScripts`) | Node 26 es la LTS activa desde octubre de 2026 y Node 22 está en mantenimiento; es la versión instalada en la máquina. Verificado: gate completo en verde con v26.15.0, imágenes Docker construidas y migraciones desde la imagen | IA |

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| Mensajes duplicados cuando falta una fecha obligatoria (desviación 1) | Baja | S5 |
| Si se mueve la fecha de ida después del regreso ya elegido, el regreso no se ajusta solo: aparece el error inline y hay que corregirlo a mano | Baja | S5 (UX) |

## 8. Riesgos y siguientes pasos
- **Cerrado:** prueba en navegador, decisiones registradas en §6, commits publicados en la rama.
- **Riesgo:** "hoy" en UTC (Q6) aplica también a la fecha de regreso a través de la fecha de ida.
- **Siguiente:** S3 — cambio de estado del vuelo (PATCH, evento interno, badges y simulador); requiere aprobación del checklist S3.
