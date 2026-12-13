# Reporte técnico — S2 Selector de pasajeros y navegación desde HU1

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu2-seat-map-locking` / `3da1bcf` (código), commit de documentación posterior; correcciones C1 a C3: `f87762f`, `9f2c6d9`, `374b8f7` (sección 6.1) |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 |

## 1. Resumen
S2 conecta la búsqueda de la HU1 con el mapa de asientos:
- `GET /api/flights` acepta `passengers` (entero estricto de 1 a 6; 1 si no viene). Rechaza `0`, `7`, `1.5`, `abc`, `1e0`, `02`, `+3`, `" 2"`, el valor vacío y el parámetro repetido con 400 en `passengers`, sin repetir el valor recibido.
- El backend **excluye** los vuelos con `availableSeats < passengers`, con los bloqueos vigentes ya restados (desviación Q16). El límite se prueba exacto con el vuelo casi lleno del seed: con **4** pasajeros aparece (4 libres) y con **5** se excluye. `ALMOST_FULL_AVAILABLE_SEATS` sigue en 4.
- La barra de búsqueda tiene un stepper `−` / N / `+` con el ícono de pasajero, limitado a 1–6. "Seleccionar" (ida o vuelta) abre `/flights/{id}/seats?passengers=N`. Se retiró el toast A7 "Selección de asientos disponible próximamente".
- `SeatMapView` lee `passengers` de la URL (A8: 1 si falta o es inválido) y muestra "Asientos seleccionados: 0 de N".
- Tres íconos lineales SVG nuevos en `docs/brand/icons/` (pasajero, equipaje y swap), con el mismo trazo que asiento y candado. Pasajero y swap se usan en el frontend; el de equipaje queda en el kit y su uso en la UI se difiere a HU3 (corrección C1).

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| shared | `src/passengers.ts`, `src/types.ts` | `MIN_PASSENGERS`, `MAX_PASSENGERS`, `DEFAULT_PASSENGERS` y `parsePassengers`: una sola regla estricta (solo dígitos decimales, sin cero inicial, en rango) que usan el backend y el frontend. `passengers?: number` en `FlightSearchQuery` (T2.1) |
| backend | `flights/dto/search-flights-query.dto.ts`, `common/validation/validators.ts` | `@ParsePassengers()` convierte con `parsePassengers` y deja el valor crudo si no es válido; `@IsPassengerCount()` responde "Debe ser un número entero entre 1 y 6"; 1 por defecto (T2.1) |
| backend | `flights/flights.service.ts` | `search` filtra ida y vuelta con `availableSeats >= passengers` después de restar los bloqueos (T2.2, Q16) |
| brand | `docs/brand/icons/passenger.svg`, `luggage.svg`, `swap.svg`, `BRAND_GUIDELINES.md`, `README.md`, `brand-kit.html` | Íconos 24 × 24, trazo 1,75, `currentColor`, extremos redondeados. En el kit, la grilla de íconos pasa a 4 columnas (8 tarjetas en 4 + 4) (T2.5, Q7) |
| frontend | `views/flights/components/PassengerStepper.tsx`, `SearchBar.tsx`, `searchForm.ts` | Stepper con `role="group"` "Pasajeros", botones "Quitar un pasajero" / "Agregar un pasajero" deshabilitados en los extremos y conteo en una región `aria-live`; `withPassengers` acota a 1–6. El botón de invertir ruta usa el ícono `swap` en lugar del carácter ⇄ (T2.3, T2.5) |
| frontend | `views/flights/FlightsView.tsx` | "Seleccionar" navega con `useNavigate` usando el `passengers` de la búsqueda que está en pantalla (T2.4). Desde C2, cambiar el stepper repite esa búsqueda, así que el N en pantalla siempre es el del stepper |
| frontend | `views/flights/components/FlightCard.tsx` | ~~Ícono `luggage` con "Equipaje de mano"~~: retirado en C1 (desviación 3 rechazada) |
| frontend | `views/seats/SeatMapView.tsx` | `?passengers` → `parsePassengers` → "Asientos seleccionados: 0 de N"; título de pestaña "SkySworn — Asientos" (T2.6) |
| frontend | `components/ui/BrandIcon.tsx` | Agrega `passenger` y `swap` (`luggage` se agregó y se retiró en C1) |
| e2e | `backend/test/flights-passengers.e2e-spec.ts`, `frontend/e2e/passengers.spec.ts` | Límite exacto 4 / 5, regla en la vuelta, 400 por valores inválidos; flujo completo en Chrome, axe y anchos de 625, 800 y 1280 px |
| docs | `plan.md`, `docs/architecture.md`, `docs/ia.md` | Checklist, caso de prueba 4 / 5, T2.5 con pasajero, Q7, arquitectura y bitácora |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `parsePassengers`: acepta `1`, `4`, `6`; rechaza 13 cadenas inválidas (`0`, `7`, `1.5`, `abc`, `1e0`, `-1`, `" 2"`, `"2 "`, `02`, `+3`, `0x3`, vacío, `10`) y lo que no es cadena; rango 1 / 6 / 1 | unit (shared) | `00-shared-red.txt` | `15-test-cov.txt` |
| DTO: `passengers` por defecto 1; `1`, `3`, `6` se convierten a entero; 10 valores inválidos → error en `passengers` | unit | `01-backend-unit-red.txt` (no compila: `passengers` no existe) | `15-…` |
| Servicio: con 4 pasajeros queda el vuelo de 4 libres (`116` BOOKED) y se excluye el de 5 libres con 2 bloqueos; con 5 no queda ninguno; el filtro se aplica a la vuelta | unit | `01-…` (2 fallos) | `15-…` |
| Endpoint contra Postgres y Redis reales: sin `passengers` = 1; con `ALMOST_FULL_AVAILABLE_SEATS` (4) aparecen el vuelo de 4 libres y el de 5 libres con un bloqueo vigente; con 5 se excluyen los dos; la vuelta de ROUND_TRIP sigue la misma regla; `0`, `7`, `1.5`, `abc`, `1e0` y vacío → 400 solo en `passengers` | e2e | `02-backend-e2e-red.txt` (10 fallos: 400 por campo no permitido) | `15-…` |
| Stepper: empieza en 1 con el ícono, no baja de 1, sube hasta 6 y ahí se detiene; la búsqueda lleva el N elegido; el botón swap usa el ícono `swap` y no el carácter ⇄ | RTL | `03-frontend-red.txt` | `15-…` |
| FlightsView: envía `passengers`; "Seleccionar" navega con el `flightId` y `passengers` correctos desde la ida y desde la vuelta. La prueba "usa el N de la búsqueda en pantalla aunque el stepper haya cambiado" se reemplazó en C2 (ver sección 6.1) | RTL | `03-…` | `15-…` |
| SeatMapView: "0 de 3" con `?passengers=3`; "0 de 1" sin el parámetro y con `0`, `7`, `2.5` y `abc`; título de pestaña y su restauración | RTL | `03-…` (salvo el título, ver desviación 6) | `15-…` |
| FlightCard: ~~"Equipaje de mano" con el ícono `luggage`~~; desde C1, la tarjeta no muestra texto ni ícono de equipaje | RTL | `20-fix-c1-frontend-red.txt` | `21-fix-c1-frontend-green.txt` |
| Chrome: stepper 1–6; con 4 pasajeros se ve el vuelo de las 14:45 con "4 cupos disponibles" y con 5 desaparece; "Seleccionar" → URL `?passengers=2` y "0 de 2"; vuelta → mapa de MDE → BOG con "0 de 3"; `?passengers=9` → "0 de 1"; axe WCAG 2 A/AA sin violaciones y sin desborde a 625, 800 y 1280 px | Playwright | — (ver desviación 7) | `16-playwright.txt` |

**Totales:** backend 254 (unit + e2e, `test:cov`), frontend 169, shared 62, Playwright 19. Después de C1 a C3 (`33-fix-test-cov.txt`, `34-fix-playwright.txt`): backend 254, frontend 176, shared 62, Playwright 19.

**Cobertura (`15-test-cov.txt`):**
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` | 100 | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |

## 4. Evidencias
Todas están en `reports/evidence/s2/`.

| Comando | Resultado | Archivo |
|---|---|---|
| `curl -i "…/api/flights?…&passengers=7"` (API real sobre la base de desarrollo) | 400 con `errors[{ field: 'passengers', message: 'Debe ser un número entero entre 1 y 6' }]` | `05-curl.txt` |
| `curl` BOG → MDE mañana con `passengers=4` y `=5` | con 4: SK011, SK012, **SK013 (4 libres)**, SK014; con 5: SK013 desaparece | `05-curl.txt` |
| `npm run typecheck`, `npm run lint` | 0 errores | `11-typecheck.txt`, `12-lint.txt` |
| `npm run check:hex` | sin coincidencias | `13-check-hex.txt` |
| `git diff --stat 0222f71 -- docs/seat_map_locking/spec.md` | vacío | `14-spec-diff.txt` |
| `npm run test:cov` (incluye el e2e del backend) | en verde | `15-test-cov.txt` |
| `npx playwright test` | 19 en verde | `16-playwright.txt`, `16b-playwright-search-bar-{625,800,1280}px.png`, `16c-playwright-seat-map-0-of-2.png` |
| Chrome real: búsqueda con 4 y 5 pasajeros | SK013 con "4 cupos disponibles" con 4, ausente con 5 | `06-browser-4-passengers.jpg`, `07-browser-5-passengers.jpg` |
| Chrome real: "Seleccionar" con 5 pasajeros | `/flights/{id}/seats?passengers=5`, "Asientos seleccionados: 0 de 5", pestaña "SkySworn — Asientos", 0 errores de consola | `08-browser-seat-map-0-of-5.jpg` |
| Chrome real: `brand-kit.html` | pasajero, equipaje e intercambio junto a los demás íconos, 8 tarjetas en 4 + 4 | `10-brand-kit-icons.jpg` |

**Lo que salió del navegador real (las pruebas no lo detectaban):**
1. En ida y vuelta a 1366 px, la quinta columna (pasajeros) recortaba los selects ("BOG — Bogo", `09a`). En escritorio, ida y vuelta pasa a dos filas: ruta, ida y regreso arriba; pasajeros y "Buscar vuelos" abajo, bajo las fechas (`09b`). Solo ida sigue en una fila.
2. El "−" del stepper se veía más corto que el "+": Poppins no tiene el signo menos U+2212 y el navegador usaba otra fuente (`09c`). Los dos signos ahora son trazos SVG iguales (`09d`).
3. A 625 px el stepper ocupaba todo el ancho con los controles pegados al ícono; ahora el ícono queda a la izquierda y `−` N `+` a la derecha (`16b-…-625px.png`). **Revertido en C3:** la revisión (hallazgo 4) pidió lo contrario, el ícono junto a los controles.
4. El `<output>` del conteo creaba un segundo `role="status"` permanente en la página, que competía con "Buscando vuelos…" (lo detectaron dos pruebas de RTL al pasar a verde). Ahora es un `span` con `aria-live="polite"` que anuncia "3 pasajeros".
5. Con 8 tarjetas, la grilla de íconos del kit dejaba la última fila incompleta (3 + 3 + 2) y, con `auto-fit`, pasaba a 5 + 3. Ahora tiene 4 columnas fijas (2 en pantallas angostas).
6. La pestaña del mapa seguía diciendo "SkySworn — Vuelos".

## 5. Checklist de completitud
- [x] `passengers` validado de forma estricta (1 a 6) en la API, con 1 por defecto (`02`, `05`, `15`)
- [x] Vuelos sin cupo suficiente excluidos en el backend (desviación Q16 documentada) (`05`, `06`, `07`, `15`)
- [x] Stepper integrado en la barra de búsqueda, con ícono y límites (`06`, `16`, `16b`)
- [x] Navegación por `flightId` individual desde ONE_WAY y ROUND_TRIP (`08`, `16`)
- [x] Íconos de pasajero, equipaje y swap en el kit y consumidos por el frontend (`10`, `06`)
- [x] Playwright del flujo en verde, con captura (`16`, `16c`)
- [x] Gate común superado (`11` a `16`)
- [x] Reporte S2, commit y push

## 6. Desviaciones respecto al plan
| # | Desviación | Justificación | Aprobada por |
|---|---|---|---|
| 1 | El caso e2e del vuelo casi lleno valida el límite exacto con el valor del seed: 4 pasajeros → aparece, 5 → se excluye (el plan decía 2 libres con 3 y 2 pasajeros). `ALMOST_FULL_AVAILABLE_SEATS` sigue en 4. | La prueba usa la misma constante que el seed, así que prueba lo mismo que se demuestra en el navegador. | Persona responsable del repositorio (instrucción de la etapa, 2026-12-13) |
| 2 | **Adición aprobada:** ícono SVG de pasajero (`docs/brand/icons/passenger.svg`) en T2.5, junto con equipaje y swap, alineado al kit; Q7 y T2.5 se actualizaron en el plan. | El spec pide el stepper "con ícono de pasajero" y el kit no lo traía. | Persona responsable del repositorio (instrucción de la etapa, 2026-12-13) |
| 3 | El ícono de equipaje se usa en `FlightCard`, con el texto "Equipaje de mano". | El spec de la HU1 ubica el ícono de equipaje en las tarjetas de vuelo, y el checklist pide que el frontend lo consuma. El texto le da sentido al ícono. Si la tarifa no incluye equipaje de mano, basta con cambiar o quitar ese texto. | **Rechazada** (persona responsable del repositorio, 2026-12-13): el modelo no tiene datos de equipaje. Hay que quitar la etiqueta "Equipaje de mano" (corrección C1, sección 6.1) |
| 4 | En escritorio, la barra de ida y vuelta ocupa dos filas. | Con cinco controles en una fila los selects de ruta se recortaban a 1366 px (ver sección 4). | IA (regla de `~/AGENTS.md`: pixel perfection); **aprobada** (persona responsable del repositorio, 2026-12-13) |
| 5 | "Seleccionar" usa el `passengers` de la búsqueda que está en pantalla, no el valor actual del stepper. | Los resultados se filtraron con ese N: si el stepper cambió después, un vuelo en pantalla podría no tener cupo para el valor nuevo. | **Rechazada** (persona responsable del repositorio, 2026-12-13): la pantalla se contradice (el selector dice 5 y el mapa abre con "0 de 4"). Se reemplaza por la corrección C2 (sección 6.1) |
| 6 | Correcciones fuera del alcance de S2: título de pestaña del mapa y grilla de íconos del kit. La prueba RTL del título se escribió junto con el cambio (no hay rojo guardado). | Detectadas en el navegador real; son cambios de una línea con su prueba. | IA (regla de `~/AGENTS.md`); **aprobada** (persona responsable del repositorio, 2026-12-13) |
| 7 | La spec de Playwright se escribió después de la implementación (no hay rojo guardado), como en S1. | Necesita la ruta y el endpoint para existir; cada regla que verifica ya tenía rojo en RTL o e2e. | IA; **aprobada** (persona responsable del repositorio, 2026-12-13) |
| 8 | C2: si el formulario es inválido cuando cambia el stepper (por ejemplo, origen igual a destino, o se pasó a ida y vuelta sin fecha de regreso), no se busca y los resultados en pantalla se descartan (vuelve al estado inicial). | Los resultados estaban filtrados con el N anterior; dejarlos en pantalla rompería el criterio de C2 ("el selector, la lista y el 0 de N siempre coinciden"), y buscar con un formulario inválido no es posible. | IA; **aprobada** (persona responsable del repositorio, 2026-12-13) |
| 9 | C2: la búsqueda se repite también si la anterior todavía está cargando, no solo cuando ya hay resultados. | Sin esto, la respuesta de la búsqueda en curso llegaría con el N anterior y contradiría al stepper. La búsqueda anterior se cancela con `AbortController`, como ya hacía `runSearch`. | IA; **aprobada** (persona responsable del repositorio, 2026-12-13) |
| 10 | C2: la búsqueda repetida usa todos los valores actuales del formulario (si es válido), no solo el N nuevo sobre la búsqueda en pantalla. | El stepper actúa como "Buscar vuelos"; así la lista siempre corresponde a lo que muestra el formulario. | IA; **aprobada** (persona responsable del repositorio, 2026-12-13) |
| 11 | C3: todos los controles de formulario comparten una altura de 46 px (`FIELD_HEIGHT_CLASS` en `components/ui/fieldStyles.ts`). Afecta a `Input` y `Select` en toda la app, incluido el simulador de estado. | En el navegador, en la misma fila, los selects medían 45 px, el swap y el stepper 46 y las fechas 48: los bordes inferiores no coincidían. | IA (regla de `~/AGENTS.md`: pixel perfection); **aprobada** (persona responsable del repositorio, 2026-12-13) |
| 12 | C2: el caso de Playwright "con 4 aparece, con 5 se excluye" se fusionó con el nuevo "subir el stepper después de buscar"; se escribió después de la implementación (su rojo es el de RTL, `22-fix-c2-frontend-red.txt`). Sin la corrección, el caso falla esperando la respuesta con `passengers=5`. | El caso anterior pulsaba "Buscar vuelos" después de subir el stepper; ese paso ya sobra y el caso nuevo prueba lo mismo y además la navegación con "0 de 5". | IA; **aprobada** (persona responsable del repositorio, 2026-12-13) |

### 6.1 Revisión de la etapa (2026-12-13): correcciones C1 a C3 (cerradas)
En la revisión se volvieron a correr typecheck, lint y todas las pruebas: shared 62, frontend 169, backend unitarias 144 y e2e 110, todas en verde. Las correcciones siguientes se hicieron en una sola pasada **antes de empezar S3**; las tres quedaron **cerradas el 2026-12-13**:

| # | Corrección | Origen | Criterio de cierre | Cierre |
|---|---|---|---|---|
| C1 | Quitar la etiqueta "Equipaje de mano" de `FlightCard`: el modelo no tiene datos de equipaje | Desviación 3, rechazada | La tarjeta ya no muestra ese texto ni el ícono `luggage`, y la prueba RTL de `FlightCard` se ajusta. **Decisión (persona responsable del repositorio, 2026-12-13):** el ícono SVG de equipaje se conserva en `docs/brand/icons/luggage.svg`, y su uso en la UI queda diferido al Objetivo 3 (HU3), donde el equipaje adicional se modelará de forma real en la reserva y en el cálculo del pago | ✅ 2026-12-13, `f87762f`. Se quitaron el texto y el ícono de la tarjeta y `luggage` del mapa de `BrandIcon` (quedó sin uso); el SVG y los documentos del kit se conservan (en `BRAND_GUIDELINES.md` el uso pasa a "diferido a HU3"). Evidencia: `20-fix-c1-frontend-red.txt`, `21-fix-c1-frontend-green.txt`, `24`/`25` (tarjetas sin equipaje) |
| C2 | Repetir la búsqueda automáticamente cuando cambia el selector de pasajeros y ya hay resultados válidos | Hallazgo 1 y desviación 5, rechazada | El selector, la lista filtrada y el "0 de N" del mapa siempre coinciden. Hay pruebas RTL, escritas primero en rojo, del caso "se busca con 4, se sube a 5 y SK013 desaparece" y de la navegación con el N nuevo | ✅ 2026-12-13, `9f2c6d9`. `SearchBar` avisa cada cambio del stepper con la consulta del formulario (o `null` si es inválido) y `FlightsView` repite la búsqueda con `runSearch` si hay una búsqueda en pantalla (cargando o con resultados), cancelando la anterior. **No es silenciosa:** muestra los skeletons, porque las tarjetas en pantalla se filtraron con el N anterior y no deben quedar seleccionables (ni sobrevivir a un error) bajo el N nuevo. Ver desviaciones 8 a 10 y 12. 7 pruebas RTL nuevas (5 en rojo; las 2 restantes son guardas: sin búsqueda previa y tras un error). Evidencia: `22-fix-c2-frontend-red.txt`, `23-fix-c2-frontend-green.txt`; Chrome real con API y Vite propios: `24-fix-c2-browser-4-passengers.png` (SK013 visible), `25-fix-c2-browser-raised-to-5.png` (SK013 fuera, stepper en 5), `26-fix-c2-browser-seat-map-0-of-5.png`; Playwright: `35-fix-playwright-stepper-raised.png` |
| C3 | Ajuste visual de la barra de ida y vuelta: el espacio vacío bajo Origen y Destino en la segunda fila, y el selector que se ve desbalanceado, con el ícono separado de los controles | Hallazgo 4 | Capturas antes y después en el navegador real a 1366, 800 y 625 px, sin recortes ni huecos | ✅ 2026-12-13, `374b8f7`. En escritorio, ida y vuelta usa 4 columnas: ruta (2) + ida + regreso arriba; pasajeros bajo la ruta y "Buscar vuelos" bajo las dos fechas, sin espacio vacío. El ícono del stepper queda junto a `−` N `+` a cualquier ancho. Todos los controles miden 46 px (desviación 11). Sin desborde horizontal en los 6 casos. Evidencia: `27-fix-c3-before-{one-way,round-trip}-{1366,800,625}px.png` y `28-fix-c3-after-…` |

**Gate después de C1 a C3 (2026-12-13):** `npm run typecheck` y `npm run lint` sin errores (`29-fix-typecheck.txt`, `30-fix-lint.txt`); `check:hex` sin coincidencias (`31-fix-check-hex.txt`); `spec.md` sin cambios (`32-fix-spec-diff.txt`); `npm run test:cov` en verde: shared 62, backend 254 (unit + e2e), frontend 176 (`33-fix-test-cov.txt`); Playwright 19 en verde (`34-fix-playwright.txt`). La verificación en el navegador usó un API (3001) y un Vite (5174) propios sobre la base de desarrollo, detenidos al terminar; el proceso de 5173 no se tocó.

**Hallazgo 2 (decisión: se conserva).** Con Q16 la API nunca devuelve vuelos con `availableSeats = 0`, porque `passengers` vale al menos 1. Por eso la rama "Agotado / Sin cupos" de `FlightCard.tsx` no se alcanza **en la búsqueda inicial** por cupo en 0. La rama se conserva para reflejar transiciones en tiempo real: `SOLD_OUT` por cambio de estado (HU1) y la caída de cupos que traerá `flight.availability_changed` (S5). No se elimina.

### 6.2 Cierre de S2 (2026-12-13)
La persona responsable del repositorio aprobó las desviaciones 8 a 12 y **dio por cerrada S2**. Queda una corrección menor que se hace **al inicio de S3**, antes de sus tareas:

| # | Corrección | Origen | Criterio de cierre |
|---|---|---|---|
| C4 | En ida y vuelta a 1366 px, el selector de pasajeros ocupa el ancho de las dos columnas de ruta, pero el ícono, `−`, N y `+` quedan agrupados a la izquierda y el resto del recuadro queda vacío. Hay que limitar el ancho del selector o centrar sus controles | Revisión de `28-fix-c3-after-round-trip-1366px.png` | El selector se ve equilibrado y sigue alineado con la grilla. Capturas antes y después en el navegador real a 1366, 800 y 625 px (solo ida y ida y vuelta), sin recortes ni huecos |

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| "Volver a la búsqueda" y el botón atrás del navegador dejan el formulario vacío: la búsqueda vive en el estado de `FlightsView`, no en la URL | Media (UX) | S7 (llevar la búsqueda a los query params de `/`) |
| El frontend todavía no oculta en vivo los vuelos cuyo cupo baja de `passengers` (parte de Q16 que depende de `flight.availability_changed`) | — | S5 |
| Arrastrada de S1: el Vite de 5173 (no iniciado por la IA) sigue sirviendo una configuración vieja; hay que reiniciarlo | Baja | Manual |

## 8. Riesgos y siguientes pasos
- La verificación en el navegador se hizo con un API (3001) y un Vite (5174) propios sobre la base de desarrollo; los dos se detuvieron al terminar. El proceso de 5173 no se tocó.
- Siguiente etapa: **S3, bloqueo atómico multi-asiento**. Usará `passengers` de la URL como `maxSeats` y el contador "0 de N" como punto de partida del panel de resumen.
