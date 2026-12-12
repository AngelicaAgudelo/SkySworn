# Arquitectura — SkySworn

> Versión inicial (S0 de la HU1). Se amplía en cada slice; la versión final llega en S5.

## 1. Visión general

Monolito modular en **NestJS** con frontend **React + Vite**, organizado como monorepo con `npm workspaces` y TypeScript de punta a punta.

```mermaid
flowchart LR
  subgraph NAV["Navegador"]
    FE["frontend: React, Vite, Tailwind"]
  end
  subgraph API["backend: NestJS"]
    SEC["common: config, pipes, filtro, CORS, throttler, body 10kb"]
    H["common/health"]
    F["flights (S1 en adelante)"]
    RT["realtime (S4)"]
  end
  SH[("shared: tipos y eventos")]
  PG[("PostgreSQL 16: fuente de verdad")]
  RD[("Redis 7: estado efímero")]

  FE -->|"REST /api"| SEC
  SEC --> H
  SEC --> F
  F -.->|"eventos internos"| RT
  RT -.->|"Socket.io"| FE
  H --> PG
  H --> RD
  F --> PG
  F -->|"SeatLockPort"| RD
  SH --- FE
  SH --- SEC
```

## 2. Monorepo

| Workspace | Paquete | Rol |
|---|---|---|
| `shared/` | `@skysworn/shared` | Contratos congelados del spec §5 (`TripType`, `FlightStatus`, `FlightDTO`, `FlightSearchResponseDTO`, `UpdateFlightStatusRequest`, `FLIGHT_STATUS_CHANGED`, `FLIGHTS_FEED_ROOM`, `FlightStatusChangedPayload`) y extras: `AIRPORTS` (Q8), `ApiErrorResponse` (A2), `HealthResponse`. |
| `backend/` | `@skysworn/backend` | API NestJS bajo el prefijo `/api`. |
| `frontend/` | `@skysworn/frontend` | SPA React. |

**Cómo se consume `shared`:**
- El backend (CommonJS) usa el build `shared/dist` (`npm run build -w shared`, ejecutado automáticamente por los scripts raíz).
- El frontend compila el código fuente directamente vía alias de Vite (`@skysworn/shared → shared/src/index.ts`), sin paso de build intermedio.
- Los "enums" son objetos congelados `as const` más un tipo unión: funcionan con `@IsEnum` de class-validator y no requieren `enum` de TypeScript en el bundle del frontend.

## 3. Backend (`backend/src/`)

| Carpeta | Contenido (S0) |
|---|---|
| `app.factory.ts` | `createApp()`: única forma de construir la app (la usan `main.ts` y las pruebas e2e), con toda la seguridad transversal. |
| `common/config/` | `validateEnv`: valida el entorno al arrancar con class-validator; si falta `DATABASE_URL`, `REDIS_URL` o `FRONTEND_ORIGIN` la app no inicia. |
| `common/database/` | TypeORM (`synchronize: false`, solo migraciones) con opciones compartidas entre Nest y el CLI. |
| `common/redis/` | Cliente ioredis global (token `REDIS_CLIENT`), cierre ordenado al apagar. |
| `common/pipes/` | `createValidationPipe()` global: `whitelist`, `forbidNonWhitelisted`, `transform`; errores con formato A2. |
| `common/filters/` | `AllExceptionsFilter`: códigos HTTP semánticos; cualquier error no controlado o 5xx → `500 "Error interno"` sin stack, SQL ni mensajes de Postgres/Redis (se registra internamente). |
| `common/security/` | Body parser JSON/urlencoded con límite de **10 kb**; sus errores (413, JSON malformado) responden con formato A2. |
| `common/health/` | `GET /api/health` → `{ status, postgres, redis }`, 503 si alguna dependencia no responde en 1,5 s. |
| `database/` | `data-source.ts` (CLI de TypeORM) y `migrations/` (vacía hasta S1). |

### 3.1 Seguridad transversal

| Control | Implementación |
|---|---|
| Validación de entrada | ValidationPipe global con whitelist + forbidNonWhitelisted |
| Errores sin fuga de información | Filtro global; mensajes 5xx genéricos |
| CORS | Solo `FRONTEND_ORIGIN` recibe `Access-Control-Allow-Origin`; métodos `GET`, `PATCH`, `OPTIONS` |
| Tamaño de payload | 10 kb (413) |
| Rate limiting | `ThrottlerGuard` global (por defecto 100 req/min por IP, configurable con `THROTTLE_LIMIT`/`THROTTLE_TTL_MS`); límites por ruta en S1 (búsqueda 60/min) y S3 (PATCH 20/min) |
| Cabeceras | `X-Powered-By` deshabilitado |
| Contenedores | Backend como usuario `node`; puertos publicados solo en `127.0.0.1` |

### 3.2 Formato de error (A2)

```json
{ "statusCode": 400, "error": "Bad Request", "message": "Parámetros inválidos",
  "errors": [{ "field": "origin", "message": "..." }] }
```
`errors` siempre está presente (vacío si el error no es de validación).

## 4. Frontend (`frontend/src/`)

| Carpeta | Contenido (S0) |
|---|---|
| `styles/` | `index.css` importa `@brand/tokens.css`; Tailwind mapea la paleta a las variables CSS (`bg-sw-ivory`, `text-sw-red`, `shadow-sw-cta`…). |
| `components/layout/` | `Header` (logo oficial desde `docs/brand` y lema) y `MainLayout`. |
| `services/` | `api.client.ts` (base URL por `VITE_API_URL`, lanza `ApiError` con `errors[]`), `health.service.ts`. |

- **Kit de marca sin duplicar activos:** alias `@brand → docs/brand` y `server.fs.allow` en Vite.
- **Sin hexadecimales quemados:** `npm run check:hex -w frontend` revisa `src/components` y `src/views`.
- **XSS:** ESLint prohíbe `dangerouslySetInnerHTML`.

## 5. Infraestructura

| Archivo | Servicios |
|---|---|
| `docker-compose.yml` | `postgres` (16), `redis` (7) con healthchecks y volúmenes; `backend` (Node 22) y `frontend` (build estático servido por nginx) |
| `docker-compose.test.yml` | `postgres-test` (5433) y `redis-test` (6380) con datos en `tmpfs` |

## 6. Contrato de llaves Redis (provisional, Q3)

`seat-lock:{flightId}:{seatId}` con TTL. En S1 el `RedisSeatLockAdapter` las cuenta en modo solo lectura; el Objetivo 2 las escribirá.
