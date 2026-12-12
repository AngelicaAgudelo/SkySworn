# Reporte técnico — S0 Esqueleto del monorepo y base de seguridad

| Campo | Valor |
|---|---|
| Fecha | 2026-12-12 |
| Rama / commit | `feat/hu1-flight-search-realtime` / `caf166c` |
| Autoría | AngelicaAgudelo + IA (Claude Code, ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-12 (orden de ejecución de la etapa 0) |

## 1. Resumen
Monorepo `npm workspaces` (`shared`, `backend`, `frontend`) en TypeScript estricto que compila, levanta Postgres 16 y Redis 7 con Docker y expone `GET /api/health` contra servicios reales, consumido por el frontend. La seguridad transversal (validación global, filtro de excepciones, CORS, límite de body, throttler) está lista y probada.

**Demostrable:** `docker compose up -d postgres redis` + `npm run dev` → la web (http://localhost:5173) muestra el header de marca con logo y lema y el indicador "Servicio disponible"; `curl localhost:3000/api/health` → `200 {"status":"ok","postgres":"up","redis":"up"}`. También funciona el stack completo con `docker compose up --build -d --wait`.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| raíz | `package.json`, `tsconfig.base.json`, `eslint.config.mjs`, `.prettierrc.json`, `.prettierignore`, `.nvmrc`, `.editorconfig`, `.gitattributes`, `.gitignore`, `.env.example`, `.dockerignore` | Workspaces y scripts `dev`, `build`, `typecheck`, `lint`, `format(:check)`, `test`, `test:cov`, `test:e2e`, `check:hex`, `db:test:up/down` (T0.2) |
| shared | `shared/src/types.ts`, `events.ts`, `index.ts` | Contratos congelados del spec §5 + `AIRPORTS` (Q8), `ApiErrorResponse` (A2), `FlightSearchQuery`, `HealthResponse` (T0.3) |
| infra | `docker-compose.yml`, `docker-compose.test.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf` | Postgres/Redis con healthchecks y volúmenes; compose de test en 5433/6380 con tmpfs; imágenes de backend (usuario `node`) y frontend (nginx) (T0.4) |
| backend | `src/app.factory.ts`, `src/main.ts`, `src/app.module.ts` | Prefijo `/api`, CORS, body 10 kb, pipe y filtro globales, `ThrottlerGuard` global (T0.5, T0.9) |
| backend | `src/common/config/env.validation.ts` | Validación de entorno al arrancar (T0.5) |
| backend | `src/common/database/*`, `src/database/data-source.ts`, `src/database/migrations/` | TypeORM `synchronize: false` + CLI de migraciones (T0.6) |
| backend | `src/common/redis/*` | Cliente ioredis global con cierre ordenado (T0.6) |
| backend | `src/common/pipes/validation.pipe.ts` | `createValidationPipe()` con errores A2 (T0.7) |
| backend | `src/common/filters/all-exceptions.filter.ts` | Filtro global sin fuga de detalles (T0.8) |
| backend | `src/common/security/body-parser.ts` | Parsers con límite 10 kb y errores A2 (T0.9) |
| backend | `src/common/health/*` | `GET /api/health` con timeout de 1,5 s y 503 (T0.10) |
| backend | `jest.config.ts`, `jest-e2e.config.ts`, `jest-cov.config.ts`, `test/*` | Jest unit/e2e/cobertura combinada; global setup que espera Postgres/Redis de test (T0.11) |
| frontend | `vite.config.ts`, `tailwind.config.ts`, `postcss.config.js`, `src/styles/index.css` | Vite + React + Tailwind; alias `@brand` y `server.fs.allow`; colores Tailwind → variables de `tokens.css` (T0.12) |
| frontend | `src/components/layout/Header.tsx`, `MainLayout.tsx`, `src/services/api.client.ts`, `health.service.ts`, `src/App.tsx` | Header con logo y lema; cliente HTTP con `ApiError` (T0.13) |
| frontend | `scripts/check-hex.mjs`, Vitest + RTL | `check:hex` y entorno de pruebas (T0.14) |
| docs | `docs/architecture.md`, `docs/ia.md`, `README.md` | Versiones iniciales (T0.15) |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| Enums `TripType`/`FlightStatus`, constantes de eventos, `expectTypeOf` de `FlightDTO` (9 campos), `FlightSearchResponseDTO`, `UpdateFlightStatusRequest`, `ApiErrorResponse`, payload del evento, `AIRPORTS` | unit + type tests (Vitest) | `evidence/s0/01-shared-red.txt` (7 fallos + 3 errores de tipos) | `02-shared-green.txt` (20/20) |
| `validateEnv`: rechaza ausencia de `DATABASE_URL`, `REDIS_URL`, `FRONTEND_ORIGIN` y formatos inválidos; defaults | unit (Jest) | `03-backend-unit-red.txt` | `04-backend-unit-green.txt` |
| ValidationPipe: campo extra → 400 `errors[{ field: 'foo' }]`; campos anidados | unit | `03-…-red.txt` | `04-…-green.txt` |
| Filtro: `Error('relation "flights" … password')` → 500 sin `stack`/`relation`/`password`; 400/404/409/429; 5xx sin detalle | unit | `03-…-red.txt` | `04-…-green.txt` |
| HealthService (up/down/timeout) y HealthController (503) | unit | `03-…-red.txt` | `11-test-cov.txt` |
| `GET /api/health` 200 contra Postgres/Redis reales; prefijo `/api` | e2e | ver nota | `05-backend-e2e.txt` |
| Body > 10 kb → 413 A2 sin stack; JSON malformado → 400 | e2e | `06-backend-e2e-mutation-red.txt` | `05-backend-e2e.txt` |
| CORS: origen no autorizado sin header; autorizado con header; preflight PATCH | e2e | `06-backend-e2e-mutation-red.txt` | `05-backend-e2e.txt` |
| Throttler: la petición 4 con límite 3 → 429 A2 + `Retry-After` | e2e | ver nota | `05-backend-e2e.txt` |
| `Header`: logo alt "SkySworn" desde el kit y lema; `api.client`: JSON en 2xx, `ApiError` con `errors[]` en 400, error de red, JSON inválido; `App`: estado del servicio | RTL / unit (Vitest) | `07-frontend-red.txt` | `08-frontend-green.txt` |

**Nota sobre la evidencia en rojo de las e2e:** se escribieron antes de `app.factory.ts`, pero su primera ejecución ocurrió con el código ya implementado y pasaron directamente. Para demostrar que detectan regresiones se hizo una **prueba de mutación** (CORS abierto + body parser sin límite): fallaron exactamente las 2 pruebas esperadas (`06-backend-e2e-mutation-red.txt`) y luego se restauró el código.

**Cobertura (`npm run test:cov`, unit + e2e):**
| Módulo | % líneas | Meta |
|---|---|---|
| `shared` | 100 % | ≥ 80 % |
| `backend/src/common` (módulos tocados en S0) | 99,26 % (total backend) | ≥ 80 % |
| `frontend/src` | 98,18 % | ≥ 80 % |
| `backend/src/flights`, `backend/src/realtime` | aún no existen (S1, S4) | — |

## 4. Evidencias
Todas en `docs/flight_search_and_status/reports/evidence/s0/` (rutas locales reemplazadas por `<repo>`).

| Comando | Resultado | Archivo |
|---|---|---|
| `node -v` / `docker compose version` | v22.24.0 / v5.8.1 | `00-env.txt` |
| `docker compose up -d postgres redis && docker compose ps` | ambos `healthy` | `00-env.txt` |
| `npm run typecheck && npm run lint` | 0 errores, 0 warnings | `09-typecheck.txt`, `10-lint.txt` |
| `npm run test:cov` (incluye e2e) | shared 20 ✓ · backend 35 ✓ (unit + e2e) · frontend 11 ✓ | `11-test-cov.txt` |
| `npm run build` | build de los 3 workspaces | `12-build.txt` |
| `npm run check:hex -w frontend` | 0 coincidencias | `13-check-hex.txt` |
| `curl -i localhost:3000/api/health` (con `npm run dev`) | `200` + `{"status":"ok","postgres":"up","redis":"up"}`; CORS correcto; web 200 | `14-curl-health.txt` |
| `docker compose up --build -d --wait` | 4 servicios sanos, health 200, backend como `node` | `15-docker-stack.txt` |
| `npx prettier --check .` | sin diferencias | — |

## 5. Checklist de completitud S0
- [x] Node 22 y Docker instalados y verificados (winget: Node 22.24.0, Docker Desktop con Engine 29.10.1)
- [x] Monorepo con 3 workspaces; `shared` importable desde backend y frontend sin errores
- [x] Tipos y eventos de `shared/` creados según el spec y A2
- [x] Postgres y Redis `healthy` con compose; compose de test separado
- [x] Validación de entorno al arranque
- [x] ValidationPipe global (`whitelist` + `forbidNonWhitelisted`) probado
- [x] Filtro global sin fuga de detalles internos probado
- [x] CORS, límite de body y throttler configurados y probados
- [x] `GET /api/health` funcionando contra servicios reales
- [x] Frontend con tokens de marca, header con logo y lema; `check:hex` limpio
- [x] Gate común superado (ver nota sobre `spec.md` en §6)
- [x] `architecture.md`, `ia.md`, README iniciales
- [x] Reporte S0 escrito y commit realizado

## 6. Desviaciones respecto al spec y al plan
| Desviación | Justificación | Aprobada por |
|---|---|---|
| `ApiErrorResponse` incluye `message` además de `statusCode`, `error`, `errors` | Mensaje general legible para toasts/errores no asociados a un campo; `errors` siempre presente (vacío si no aplica) | AngelicaAgudelo (2026-12-12) |
| "Enums" como objetos congelados `as const` + tipo unión, no `enum` de TS | Compatibles con `@IsEnum` y con el frontend (esbuild) sin generar código especial; los valores son idénticos al spec | AngelicaAgudelo (2026-12-12) |
| Tipos extra en `shared`: `FlightSearchQuery`, `HealthResponse`, `Airport`, `ApiFieldError`, `DependencyState` | Tipan el query de búsqueda y el health de punta a punta | AngelicaAgudelo (2026-12-12) |
| Throttler global por defecto 100 req/min (configurable `THROTTLE_LIMIT`/`THROTTLE_TTL_MS`) | A1 solo define límites por ruta (S1/S3); el global evita endpoints sin protección | AngelicaAgudelo (2026-12-12) |
| CORS permite solo `GET`, `PATCH`, `OPTIONS` y header `Content-Type` | Son los únicos que usa la HU1 | AngelicaAgudelo (2026-12-12) |
| Frontend en contenedor: build estático servido por nginx (no dev server) | Imagen más pequeña (74 MB) y cercana a producción; el desarrollo usa `npm run dev` | AngelicaAgudelo (2026-12-12) |
| Tailwind 3.4 (no v4), Vitest 3, NestJS 11, Express 5 | Versiones estables con configuración conocida; Vitest 3 por compatibilidad de tipos con Vite 6 | AngelicaAgudelo (2026-12-12) |
| `docs/` y `*.md` excluidos de Prettier | Garantiza que `spec.md` nunca se reformatee | AngelicaAgudelo (2026-12-12) |
| Gate `git diff --stat spec.md`: el archivo no estaba versionado | `spec.md`, `plan.md` y `_TEMPLATE.md` se versionan en este commit (sin cambios de contenido) para que el gate sea verificable desde S1 | AngelicaAgudelo (2026-12-12) |

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| `npm audit`: vulnerabilidades críticas en `vitest` 3 / `tinypool` (solo desarrollo; no van en las imágenes). La corrección es Vitest 5 (major, requiere subir Vite) | Media | S5 o antes si se expone el runner |
| `npm audit`: moderadas en `glob`/`minimatch` vía `typeorm` 0.3 (uso en CLI/carga de archivos), `@nestjs/cli`, `jest` | Baja | Reevaluar al cerrar la HU1 (TypeORM 1.x es major) |
| El throttler usa la IP del socket; detrás de un proxy hay que configurar `trust proxy` | Baja | Despliegue |
| El estilo de foco (`:focus-visible`) es básico | Baja | S5 (T5.6) |

## 8. Riesgos y siguientes pasos
- **Riesgo:** pruebas e2e dependen de `npm run db:test:up`; el global setup falla con un mensaje claro si no están arriba.
- **Riesgo:** Docker Desktop recién instalado; si Windows se reinicia, hay que abrirlo antes de `docker compose`.
- **Siguiente:** S1 — migraciones `flights`/`seats`, seed, `SeatLockPort`/`RedisSeatLockAdapter`, `GET /api/flights` ONE_WAY y UI de búsqueda (requiere aprobación del checklist S1).
