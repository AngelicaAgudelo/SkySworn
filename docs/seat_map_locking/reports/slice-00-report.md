# Reporte técnico — S0 Base, deuda heredada y migración de llaves

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu2-seat-map-locking` / `ae19107`, `c19d70f`, `92d4b3a`, `e7e631f` |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 (orden de ejecución de la etapa 0) |

## 1. Resumen
S0 deja lista la base de la HU2 sin cambios visibles en la HU1:
- `npm audit` pasó de 2 vulnerabilidades críticas a 0.
- El frontend tiene router: `/` sigue mostrando la búsqueda y cualquier otra ruta muestra una vista 404 con enlace de vuelta.
- Los límites de peticiones por ruta salen de variables de entorno validadas.
- Las llaves de Redis siguen el contrato del spec (`lock:flight:{f}:seat:{s}`).
- Con Redis caído, la búsqueda responde **503** con un mensaje controlado. Antes respondía 500: se reprodujo en el sistema real antes de tocar el código (`01-redis-down-red.txt`).

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| infra | `package.json` de la raíz, `shared`, `frontend` y `backend`; `package-lock.json` | Vitest 3 → 5 y `@vitest/coverage-v8` 3 → 5 (Vitest 3 traía `tinypool` con 2 críticas). `@nestjs/cli` y `@nestjs/schematics` 11 → 12. TypeScript 5.7 → 6.0 en todo el monorepo (desviación 1) (T0.1) |
| infra | `backend/tsconfig.json`, `shared/tsconfig*.json`, `frontend/tsconfig.json`, `shared/vitest.config.mts` | `moduleResolution: Bundler` con `module: CommonJS` (misma emisión); `paths` sin `baseUrl`; la configuración de Vitest de `shared` pasa a `.mts` porque Vitest 5 es solo ESM (T0.1) |
| frontend | `App.tsx`, `main.tsx`, `views/not-found/NotFoundView.tsx`, `components/layout/Header.tsx` | `react-router-dom` 7: `BrowserRouter`, `/` → `FlightsView` y `*` → "Página no encontrada" con el enlace "Volver a la búsqueda". El logo del header navega con `<Link>` sin recargar la página (T0.2) |
| frontend | `index.html`, `public/favicon.png` | Favicon de 64 px (2,7 kB) derivado de `docs/brand/logo/app-icon.png`; antes cada carga daba 404 en `/favicon.ico` (desviación 5) |
| backend | `common/config/env.validation.ts`, `.env.example` | `SEARCH_THROTTLE_*` (60), `STATUS_THROTTLE_*` (20) y `SEAT_LOCK_THROTTLE_*` (120): límites enteros ≥ 1 y ventanas ≥ 1000 ms (T0.3) |
| backend | `common/security/route-throttle.ts`, `app.module.ts`, `flights/flights.controller.ts` | `RouteThrottlerGuard` (guard global) + `@RouteThrottle('search' \| 'status' \| 'seatLock')`: el guard lee el límite de la ruta desde `ConfigService`. Se eliminan `SEARCH_THROTTLE` y `STATUS_THROTTLE` (T0.3) |
| backend | `seats/seat-lock.errors.ts`, `seats/adapters/redis-seat-lock.adapter.ts`, `seats/ports/seat-lock.port.ts` | `SeatLockUnavailableError` (extiende `ServiceUnavailableException`); el adaptador traduce cualquier fallo de Redis a ese error (A4) (T0.4) |
| backend | `common/filters/all-exceptions.filter.ts` | 503 → "Servicio no disponible temporalmente, intenta de nuevo en un momento"; el log interno incluye la cadena de causas (`Caused by:`) (T0.4) |
| backend | `seats/seat-lock.keys.ts` | `lockKey`, `flightLocksPattern`, `sessionLocksKey` y `EXPIRATIONS_KEY`; los tres ids deben ser UUID. Se eliminan el esquema `seat-lock:` y `flightIdFromLockKey`, que no se usaba (T0.5) |
| backend | `common/redis/redis.module.ts` | El aviso de conexión mostraba `Redis connection: ` vacío (el `AggregateError` de ioredis no trae `message`); ahora muestra `ECONNREFUSED` (desviación 6) |
| backend | `test/support/flights.fixtures.ts`, `test/flights-search.e2e-spec.ts`, `test/flights-round-trip.e2e-spec.ts` | `putSeatLock()` escribe bloqueos con el contrato del spec; la limpieza borra solo las llaves creadas por cada prueba, en vez de usar `KEYS seat-lock:*` |
| docs | `docs/architecture.md`, `docs/ia.md`, `plan.md` | Toolchain, router, throttle por entorno, 503, contrato de llaves (sección 6), bitácora y checklist |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| Línea base: toda la suite de HU1 en verde antes de tocar código | todas | — | `00-baseline.txt` |
| Redis detenido → `GET /api/flights` respondía 500 (bug reproducido en el sistema real) | manual (`curl` + `docker compose stop redis`) | `01-redis-down-red.txt` | `10-redis-down-green.txt`, `21-docker-redis-down.txt` |
| Suite completa tras actualizar Vitest 5, Nest CLI 12 y TS 6 | todas | — | `02-deps-upgrade.txt` |
| Migraciones y seed con `ts-node` sobre TS 6 | manual | — | `03-ts-node-migrate-seed.txt` |
| Contrato de llaves: formato de las 3 llaves, `locks:expirations`, rechazo de `flightId`/`seatId`/`sessionId` no UUID (incluidos `*` y `''`) | unit | `04-backend-unit-red.txt` | `06-backend-green.txt` |
| Config: valores por defecto de Q11; rechazo de `0`, `-1`, `1.5`, `abc`, `''` y de ventanas < 1000 ms | unit | `04-…-red.txt` | `06-…` |
| Filtro: `SeatLockUnavailableError` → 503 con mensaje controlado; el log incluye la causa | unit | `04-…-red.txt` | `06-…` |
| Adaptador: cuenta las llaves nuevas (250, en varias páginas de SCAN), ignora `seat-lock:` y las parecidas (`lock:flight:{id}-other:…`), ignora las vencidas; Redis inalcanzable → `SeatLockUnavailableError` | e2e (Redis real) | `05-backend-e2e-red.txt` | `06-…` |
| Cliente Redis desconectado → `GET /api/flights` 503, sin `stack`, `ECONNREFUSED`, `Connection is closed` ni `redis` en el body | e2e | `05-…-red.txt` | `06-…` |
| `SEARCH_THROTTLE_LIMIT=2` → la 3.ª búsqueda recibe 429; `STATUS_THROTTLE_LIMIT=2` → el 3.er PATCH recibe 429 | e2e | `05-…-red.txt` | `06-…` |
| Límite por defecto de la búsqueda: `X-RateLimit-Limit: 60` | e2e | — | `06-…` |
| `/` muestra la búsqueda; una ruta desconocida muestra el 404 y su enlace vuelve a la búsqueda; el logo enlaza a `/` | RTL | `07-frontend-red.txt` | `08-frontend-green.txt` |
| Los 9 Playwright de HU1 (ONE_WAY, ROUND_TRIP, tiempo real, axe y 640 px) con el router | Playwright | — | `09-playwright.txt` |

**Totales:** backend 122 unit + 85 e2e (`test:cov` 207), frontend 137, shared 22, Playwright 9.

**Cobertura (`15-test-cov.txt`):**
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/seats` (incluye `adapters` y `ports`) | 100 | ≥ 80 % |
| `backend/src/flights` | 98,7 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |

## 4. Evidencias
Todas están en `reports/evidence/s0/`.

| Comando | Resultado | Archivo |
|---|---|---|
| `npm audit --audit-level=critical` | exit 0; 0 críticas y 0 altas (antes: 2 críticas, `tinypool`) | `18-npm-audit.txt` |
| `npm run typecheck`, `npm run lint` | 0 errores | `13-typecheck.txt`, `14-lint.txt` |
| `npm run test:cov`, `npm run test:e2e` | en verde | `15-test-cov.txt`, `16-backend-e2e.txt` |
| `npm run check:hex` | sin coincidencias | `17-check-hex.txt` |
| `git diff --stat 39ad453 -- docs/seat_map_locking/spec.md` | vacío | `19-spec-diff.txt` |
| `docker compose stop redis` + `curl -i …/api/flights?…` (API local) | `503` en 0,37 s; el log muestra `ECONNREFUSED` y `Caused by: MaxRetriesPerRequestError`; con Redis de vuelta, 200 | `10-redis-down-green.txt` |
| `docker compose up --build -d --wait` + la misma prueba sobre la imagen | stack sano; 200 → 503 → 200; nginx sirve `/`, `/ruta-inexistente` y `/favicon.png` | `20-docker-stack.txt`, `21-docker-redis-down.txt` |
| Chrome real: `http://localhost:5173/` y `/ruta-inexistente` → "Volver a la búsqueda" | HU1 sin cambios; 404 con la marca; vuelve a `/` sin recargar; 0 errores de consola | `11-browser-home.png`, `12-browser-not-found.png` |

## 5. Checklist de completitud
- [x] `npm audit` sin vulnerabilidades críticas y la suite completa en verde tras las actualizaciones (`18`, `02`, `15`, `16`)
- [x] Router instalado sin regresiones visibles en HU1 (`08`, `09`, `11`, `12`)
- [x] Todos los límites por ruta leídos de variables de entorno validadas (`06`; `SEAT_LOCK_THROTTLE_*` queda validada y registrada para S3)
- [x] Caída de Redis → 503 sin filtrar detalles internos (`06`, `10`, `21`)
- [x] Llaves con el contrato del spec; `seat-lock:` eliminado; `availableSeats` de HU1 correcto (`06`: `flights-search` 120 − 3 − 2 = 115 con las llaves nuevas)
- [x] Gate común superado (`13` a `19`)
- [x] Reporte S0, commit y push

## 6. Desviaciones respecto al plan
| # | Desviación | Justificación | Aprobada por |
|---|---|---|---|
| 1 | **TypeScript 6.0 en todo el monorepo** (el plan solo pedía Vitest y Nest CLI). | Nest CLI 12 depende de TS ~6.0 y `@nestjs/schematics` 12 lo exige como peer. npm puso TS 6 en `backend/node_modules`: el backend compilaba con 6 y Jest con 5.7. Fijar 5.7 en el backend dejaba un árbol inválido (`npm ls`: `invalid: "^6.0.0"`). Se compararon tres opciones: (a) quedarse en Nest CLI 11, que no resuelve nada crítico; (b) mezclar versiones de TS; (c) TS 6 para todos. Se eligió (c): un solo compilador, preparado para TS 7. Ajustes: `moduleResolution: Bundler` en lugar de `Node16`, porque `Node16` emitiría `import()` dinámico real en CommonJS y Jest no lo carga; `baseUrl` eliminado; `vitest.config.mts`. Se verificó con migraciones y seed vía `ts-node` (`03`) y con la imagen Docker (`20`). | IA (regla de `~/AGENTS.md`), para revisión |
| 2 | Quedan 21 moderadas y 1 baja en `npm audit`. | Los arreglos requieren cambios mayores que no las resuelven o que no corresponden a S0: Jest 30 se probó y mantiene las mismas (vía `glob`/`minimatch` de `babel-plugin-istanbul`), así que se revirtió; TypeORM 1.x es una migración de ORM. Ver deuda. | IA, para revisión |
| 3 | `react-router-dom` **7.18**, no la última (8.x). | React Router 8 exige React ≥ 19.2.7; el proyecto usa React 18. | IA |
| 4 | Las pruebas de throttle de HU1 (61 búsquedas y 21 PATCH con límites fijos) se reemplazan por pruebas con `*_THROTTLE_LIMIT=2`, más una aserción del límite por defecto (`X-RateLimit-Limit: 60`). | Prueban lo mismo (429 al superar el límite) más el cableado desde el entorno, y son más rápidas. Los valores por defecto de Q11 quedan cubiertos por la prueba de config. | IA |
| 5 | Favicon nuevo (`public/favicon.png`), fuera del alcance de S0. | El navegador real mostró un 404 en `/favicon.ico` en cada carga (deuda de HU1). Es la única copia de un activo del kit: `index.html` no resuelve el alias `@brand` y el original pesa 549 kB. | IA |
| 6 | Aviso de conexión de Redis legible. | Se detectó al reproducir el bug: el log decía `Redis connection: ` sin texto. | IA |
| 7 | `lockKey` y `sessionLocksKey` exigen UUID también en `seatId` y `sessionId` (el plan solo lo pedía para `flightId`). | Ambos son UUID en el modelo (`seats.id`, sesión v4 en Q2/T3.3); así ningún comodín llega a una llave. | IA |

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| Moderadas de Jest 29 (`glob`/`minimatch` vía `babel-plugin-istanbul` y `test-exclude`): solo herramientas de prueba, sin exposición en tiempo de ejecución | Baja | Cuando Jest publique una versión que lo corrija, o migrar el backend a Vitest |
| TypeORM 0.3 depende de `glob` 10 (moderada). La app no usa globs de entidades ni de migraciones (listas explícitas), así que el código vulnerable no se alcanza | Baja | Migración a TypeORM 1.x como objetivo propio |
| `@nestjs/cli` 12.0.15 trae `minimatch` 11.0.9 (baja); solo herramienta de build | Baja | Actualizar el CLI cuando publique el arreglo |
| `SEAT_LOCK_THROTTLE_*` validadas pero sin ruta que las use | — | S3 (`@RouteThrottle('seatLock')` en lock/unlock) |

## 8. Riesgos y siguientes pasos
- El proyecto queda en TypeScript 6.0; TS 7 (compilador nativo) ya es `latest`. `typescript-eslint` 8.75 soporta hasta `<6.1`, así que pasar a 7 depende de que lo soporte.
- Siguiente etapa: **S1, mapa de asientos de solo lectura**. Se apoya en el router, en `flightLocksPattern` para `getFlightLocks` y en `SeatLockUnavailableError` para el 503 de `GET /seats`.
