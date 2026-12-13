# Reporte técnico — S1 Mapa de asientos de solo lectura

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu2-seat-map-locking` / `878ac39`, `7a52e13`, `f1a0da5` |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 (orden de ejecución de la etapa 1) |

## 1. Resumen
S1 deja visible el mapa de cabina de cualquier vuelo en `/flights/{id}/seats`:
- `GET /api/flights/:flightId/seats` devuelve el resumen del vuelo y sus 120 asientos ordenados, con el estado efectivo (`AVAILABLE`, `LOCKED` o `BOOKED`) que resulta de cruzar PostgreSQL con los bloqueos vigentes de Redis. Responde 400, 404 y 503.
- `lockedBy` nunca es el `sessionId`: es su SHA-256 (Q2), calculado con Web Crypto en `shared`.
- El seed marca asientos BOOKED de forma determinista e idempotente; BOG → MDE de las 19:45 UTC queda casi lleno todos los días (4 libres).
- La vista muestra la leyenda de 4 estados arriba, la cuadrícula `A B C` · pasillo · `D E F`, las filas Business con su recargo, los ocupados en gris deshabilitados y el candado en los bloqueados por otro pasajero. En S1 todavía no se puede seleccionar (S3).
- Íconos lineales SVG de asiento y candado en `docs/brand/icons/`, documentados en el kit.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| shared | `src/types.ts`, `src/session-hash.ts` | `SeatClass`, `SeatStatus` (`AVAILABLE`, `LOCKED`, `BOOKED`), `SeatDTO`, `FlightSeatMapDTO`; `hashSessionId` (SHA-256 hex, Web Crypto) (T1.1, Q2) |
| backend | `seats/seat.entity.ts`, `flights/flights.repository.ts`, `test/support/flights.fixtures.ts` | La entidad usa los enums de `shared`; el enum persistido sigue siendo `AVAILABLE`/`BOOKED` (`PersistedSeatStatus`, `PERSISTED_SEAT_STATUSES`) (T1.2) |
| backend | `database/seed/seed.ts`, `run-seed.ts` | `seedBookedSeatNumbers` (12 a 54 BOOKED por vuelo según horario y día; 116 en el vuelo casi lleno), repartidos con FNV-1a + finalizador MurmurHash3; un `UPDATE … FROM unnest(...)` parametrizado que solo toca asientos `AVAILABLE` (idempotente y convergente) (T1.3, Q6) |
| backend | `seats/ports/seat-lock.port.ts`, `seats/adapters/redis-seat-lock.adapter.ts` | `getFlightLocks(flightId)`: el mismo SCAN de `countActiveLocks` + `MGET`; descarta llaves que vencen entre SCAN y MGET, valores fuera de contrato y bloqueos con `expiresAt` pasado (Q10). Fallo de Redis → `SeatLockUnavailableError` (T1.4) |
| backend | `seats/seats.repository.ts` | `findFlightWithSeats`: vuelo por PK y asientos por `flight_id`, ordenados por `row_number`, `column_letter` (T1.5) |
| backend | `seats/seats.service.ts`, `seats/seats.mapper.ts` | `getSeatMap`: 404 antes de leer Redis; `toSeatDTO` hace ganar `BOOKED` sobre cualquier bloqueo; un hash por sesión distinta (T1.6) |
| backend | `seats/seats.controller.ts`, `seats/seats.module.ts` | `GET /api/flights/:flightId/seats` con `parseUuidV4('flightId')` (T1.7) |
| brand | `docs/brand/icons/seat.svg`, `lock.svg`, `BRAND_GUIDELINES.md`, `README.md`, `brand-kit.html` | Íconos lineales 24 × 24, trazo 1,75, `currentColor`; el kit los pinta con `mask` en rojo junto a los íconos existentes (T1.8, Q7) |
| frontend | `services/seats.service.ts` | `getSeatMap(flightId, signal)` (T1.9) |
| frontend | `views/seats/` (`SeatMapView`, `AircraftSeatGrid`, `SeatButton`, `SeatLegend`, `SeatGlyph`, `SeatMapSkeleton`, `seatStyles.ts`, `seatAppearance.ts`), `App.tsx` | Ruta `/flights/:flightId/seats`; skeleton, 404, error con "Reintentar" y enlace de vuelta (T1.10) |
| frontend | `components/ui/BrandIcon.tsx`, `tailwind.config.ts`, `views/flights/format.ts` | Íconos del kit con `currentColor` vía `mask`; token `sw-neutral` (gris derivado del token de texto atenuado con `color-mix`); `formatDepartureDay`, `formatSurcharge` |
| e2e | `frontend/e2e/seat-map.spec.ts` | Mapa del vuelo casi lleno del seed, axe, 625 px y vuelo inexistente |
| docs | `docs/architecture.md`, `docs/ia.md`, `plan.md` | Endpoint, vista, seed BOOKED, contrato de `lockedBy`, bitácora y checklist |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| Valores exactos de `SeatClass` y `SeatStatus`; `expectTypeOf` de `SeatDTO` y `FlightSeatMapDTO`; `hashSessionId` = SHA-256 hex de `node:crypto` y nunca contiene el `sessionId` | unit (shared) | `01-shared-red.txt` | `15-test-cov.txt` |
| Servicio: resumen + orden del repositorio; bloqueo vigente → `LOCKED` con el hash; `BOOKED` gana sobre un bloqueo; bloqueos de asientos ajenos al vuelo se ignoran; 404 sin tocar Redis; 503 se propaga | unit | `02-backend-unit-red.txt` | `15-…` |
| Endpoint: 200 con las 8 claves del resumen, 120 asientos ordenados y las 10 claves de `SeatDTO`; `BOOKED` / `LOCKED` (hash) / bloqueo con `expiresAt` vencido → `AVAILABLE`; el `sessionId` no aparece en la respuesta; UUID inválido → 400; vuelo inexistente → 404; Redis desconectado → 503 sin detalles internos | e2e (Postgres y Redis reales) | `03-backend-e2e-red.txt` | `15-…` |
| Adaptador: `getFlightLocks` devuelve asiento, dueño y vencimiento; varias páginas de SCAN (230 llaves); descarta vencidos por `expiresAt` y valores fuera de contrato; lista vacía; Redis inalcanzable → `SeatLockUnavailableError` | e2e (Redis real) | `03-…-red.txt` | `15-…` |
| Seed: idempotente (2.ª corrida 0 vuelos, 0 asientos, 0 reservas); cada vuelo tiene exactamente sus BOOKED planeados; una base sembrada antes converge; patrón determinista; un vuelo casi lleno por día; ninguna fila completa reservada salvo excepción | e2e | `03-…-red.txt`, `07-seed-scatter-red.txt` | `15-…`, `05-seed-x2.txt` |
| Leyenda de 4 estados con el candado; pasillo entre C y D (filas y encabezado); "Business · recargo 80 %" y "Economy"; BOOKED deshabilitado; LOCKED por otro con candado y deshabilitado | RTL | `04-frontend-red.txt` | `15-…` |
| Vista: skeleton + `role="status"`, resumen del vuelo, leyenda antes de la cabina, 404 con enlace, error con "Reintentar", ruta en `App` | RTL | `04-…` | `15-…` |
| Mapa del vuelo casi lleno (116 ocupados, 4 libres, 20 filas, pasillo más ancho que el espacio entre asientos), sin violaciones WCAG 2 A/AA, sin desborde a 625 px, vuelo inexistente → volver a la búsqueda; más los 9 de HU1 | Playwright | — (ver desviación 4) | `09-playwright.txt` |

**Totales:** backend 228 (unit + e2e, `test:cov`), frontend 154, shared 34, Playwright 13.

**Cobertura (`15-test-cov.txt`):**
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` (incluye `adapters` y `ports`) | 100 | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |

## 4. Evidencias
Todas están en `reports/evidence/s1/`.

| Comando | Resultado | Archivo |
|---|---|---|
| `curl …/api/flights/{id}/seats` (base de desarrollo, con 2 bloqueos reales en Redis) | 120 asientos: 82 AVAILABLE, 2 LOCKED, 36 BOOKED; `lockedBy` es un hash; el `sessionId` no aparece | `06-curl.txt` |
| `curl -i` con UUID inválido / vuelo inexistente | 400 en `flightId` / 404 "Vuelo no encontrado" | `06-curl.txt` |
| `EXPLAIN ANALYZE` de las dos consultas del mapa | asientos: `Bitmap Index Scan on uq_seats_flight_seat_number` + sort de 120 filas (1,3 ms); vuelo: `Index Scan using pk_flights` | `14-explain.txt` |
| `npm run seed -w backend` dos veces sobre la base de desarrollo | 19 342 asientos reservados la 1.ª vez, 0 la 2.ª | `05-seed-x2.txt` |
| `npm run typecheck`, `npm run lint` | 0 errores | `10-typecheck.txt`, `11-lint.txt` |
| `npm run test:cov` (incluye el e2e del backend) | en verde | `15-test-cov.txt` |
| `npx playwright test` | 13 en verde | `09-playwright.txt`, `09b-playwright-seat-map-625px.png` |
| `npm run check:hex` | sin coincidencias | `12-check-hex.txt` |
| `git diff --stat 0222f71 -- docs/seat_map_locking/spec.md` | vacío | `13-spec-diff.txt` |
| Chrome real: mapa de SK012 con bloqueos reales de otra sesión | leyenda, Business, ocupados en gris, candado; 0 errores de consola | `08-browser-seat-map.jpg` |
| Chrome real: `brand-kit.html` | asiento y candado junto a los íconos existentes, mismo ancho de tarjeta | `16-brand-kit-icons.png` |

**Lo que salió del navegador real (no lo detectaban las pruebas):**
1. Los asientos BOOKED se agrupaban en filas completas (filas 3 y 4 enteras). Causa: con FNV-1a sin finalizador, asientos que solo difieren en el último carácter quedan con hashes vecinos. Se agregó el finalizador de MurmurHash3 y una prueba que falla con el hash anterior (`07-seed-scatter-red.txt`: 4 filas completas).
2. La leyenda partía "Bloqueado por otro pasajero" en dos líneas y sus columnas no alineaban: ahora es una grilla de 2 columnas en una tarjeta más ancha (`max-w-lg`).
3. La tarjeta de cabina estaba centrada mientras el título estaba alineado a la izquierda: se alineó a la izquierda (el panel de resumen de S3 ocupará la derecha).
4. En el kit, los SVG con trazo 2 se veían más gruesos que los PNG y la fila de 2 tarjetas era más ancha que la de 3: trazo 1,75 y las 5 tarjetas en una misma grilla.

## 5. Checklist de completitud
- [x] Contratos de `shared` creados y usados por el backend y el frontend (`01`, `15`)
- [x] Seed con BOOKED determinista; pruebas de HU1 ajustadas y en verde (`05`, `15`, `09`)
- [x] `GET /seats` con estado efectivo, `lockedBy` hasheado y códigos 400, 404 y 503 (`06`, `15`)
- [x] Íconos de asiento y candado en SVG dentro del kit, documentados (`16`)
- [x] Mapa con pasillo, Business diferenciado y leyenda permanente, sin hex quemados (`08`, `12`)
- [x] Playwright del mapa en verde y captura en el navegador real (`09`, `08`)
- [x] Gate común superado (`10` a `15`)
- [x] Reporte S1, commit y push

## 6. Desviaciones respecto al plan
| # | Desviación | Justificación | Aprobada por |
|---|---|---|---|
| 1 | La prueba unitaria "bloqueo vencido → AVAILABLE" del servicio se reemplazó por pruebas del adaptador (Redis real) y del endpoint (asiento 6D con `expiresAt` vencido). | T1.4 pone la regla de Q10 en el adaptador. Repetirla en el servicio duplicaba la regla y la prueba unitaria habría probado un doble que viola el contrato del puerto. La regla vive en un solo lugar y se prueba por el camino real. | IA (regla de `~/AGENTS.md`); aprobada por la persona responsable del repositorio el 2026-12-13 |
| 2 | El resumen del vuelo va en el primer nivel del DTO (`{ flightId, flightNumber, …, seats }`), no anidado. | Es la lectura literal del spec §4 ("información resumida del vuelo … y arreglo … de `SeatDTO`") y evita un tipo extra. | IA; aprobada por la persona responsable del repositorio el 2026-12-13 |
| 3 | El seed reserva con un `UPDATE` aparte del `INSERT`, no calculando el estado al insertar. | Así una base ya sembrada (desarrollo, volumen de Docker) converge al patrón sin `down -v`, y la segunda corrida sigue sin cambiar nada. Solo toca asientos `AVAILABLE`, así que nunca deshace una reserva. | IA; aprobada por la persona responsable del repositorio el 2026-12-13 |
| 4 | La spec de Playwright se escribió después de la implementación (no hay rojo guardado). | Necesita la ruta y el endpoint para existir; las reglas que verifica ya tenían rojo en RTL y e2e. | IA; aprobada por la persona responsable del repositorio el 2026-12-13 |
| 5 | Token visual `sw-neutral` nuevo en `tailwind.config.ts`. | El kit no tiene un gris neutro y el spec pide "tono neutro gris" para BOOKED. Se deriva del token de texto atenuado con `color-mix`, sin hexadecimales y sin tocar `tokens.css`. | IA; aprobada por la persona responsable del repositorio el 2026-12-13 |
| 6 | El servidor Vite que ya corría en 5173 (no iniciado en esta sesión) servía una configuración de Tailwind vieja y no generaba `bg-sw-neutral`. | Se comprobó con `vite build` que la clase sí se genera; la prueba en navegador se hizo con un Vite y un API propios (5174), que se detuvieron al terminar. El proceso de 5173 no se tocó: **hay que reiniciarlo** para ver el gris de los ocupados. | IA; aprobada por la persona responsable del repositorio el 2026-12-13 |

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| `countActiveLocks` (HU1) cuenta llaves sin mirar `expiresAt`; `getFlightLocks` sí lo mira. Solo difieren en la ventana entre `expiresAt` y el vencimiento del TTL, que S3 escribirá iguales | Baja | S3 (al escribir llaves con TTL = `expiresAt`) o S6 |
| Los asientos disponibles todavía no hacen nada al hacer clic (solo lectura) | — | S3 |
| Arrastrada de S0: moderadas de `npm audit` en herramientas de prueba y TypeORM 0.3 | Baja | Ver reporte S0 |

## 8. Riesgos y siguientes pasos
- La base de desarrollo ya tiene el patrón BOOKED (se reseteó y volvió a sembrar durante la etapa porque el primer patrón agrupaba filas). Un volumen de Docker sembrado antes converge con el `db-init` en el próximo `up`.
- Siguiente etapa: **S2, selector de pasajeros y navegación desde HU1**. Usará la ruta `/flights/:flightId/seats` y el vuelo casi lleno del seed para demostrar la exclusión por cupo (Q16).
