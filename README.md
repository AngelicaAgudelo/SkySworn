<p align="center">
  <img src="./docs/brand/logo/logo-horizontal.png" alt="SkySworn Logo" width="340" />
</p>

# ✈️ SkySworn — Sistema de reservas de vuelos

**Tu próximo destino, más cerca.** · *Every journey, a promise.*

SkySworn es una plataforma de reservas de vuelos que lleva al pasajero desde la búsqueda de rutas hasta el boleto confirmado, con la disponibilidad de asientos sincronizada en tiempo real entre todas las pestañas abiertas.

---

## Funcionalidades

| Historia | Funcionalidad | Documentación |
|---|---|---|
| HU1 | Búsqueda de vuelos solo ida o ida y vuelta, con cupos y cambios de estado en vivo y un simulador de estado (Retrasado, Cancelado, Agotado) | [`docs/flight_search_and_status/`](./docs/flight_search_and_status/) |
| HU2 | Mapa de asientos por cabina (Business y Economy) para 1 a 6 pasajeros, con bloqueo temporal de 5 minutos en Redis, contador regresivo, liberación manual o por vencimiento y sincronización en vivo | [`docs/seat_map_locking/`](./docs/seat_map_locking/) |
| HU3 | Checkout con datos de pasajeros, equipaje adicional y pago simulado; compra atómica e idempotente, boleto con código PNR consultable tras recargar y vuelo agotado automáticamente | [`docs/booking-confirmation/`](./docs/booking-confirmation/) |
| HU4 | Dashboard de ocupación en vivo por vuelo: disponibles, bloqueados, ocupados, tasas de ocupación y demanda, desglose por cabina y actividad reciente | [`docs/flight-status-dashboard/`](./docs/flight-status-dashboard/) |

Cada carpeta contiene el `spec.md` de la historia, su `plan.md` y los reportes de cada etapa con su evidencia. La arquitectura está en [`docs/architecture.md`](./docs/architecture.md) y el uso de IA, en [`docs/ia.md`](./docs/ia.md).

**Stack:** NestJS 11 + TypeORM + ioredis, React 18 + Vite + Tailwind, Socket.io, PostgreSQL 16 y Redis 7, en un monorepo de `npm workspaces` con TypeScript de punta a punta.

---

## Identidad de marca

SkySworn hace cada viaje más simple, cálido y accesible, guiada por cuatro pilares: **Cercana**, **Optimista**, **Ágil** y **Confiable**.

- **Lema principal:** *Every journey, a promise.*
- **Lema en español:** *Tu próximo destino, más cerca.*
- **Kit de marca:** identidad visual, tokens de diseño (`tokens.css` / `tokens.json`), logos, íconos y hoja de marca interactiva en [`docs/brand/`](./docs/brand/README.md).

| Rol | Color | HEX |
| :--- | :--- | :--- |
| Primario / marca | Rojo | `#D92332` |
| Primario / CTA | Coral | `#FF572E` |
| Secundario / hover | Naranja | `#FF782E` |
| Acento suave | Durazno | `#FFB078` |
| Fondo | Marfil | `#FFF8F3` |
| Texto | Carbón | `#1F1F24` |

---

## Instalación y ejecución

### Prerrequisitos
- **Git**
- **Docker Desktop** (WSL2 en Windows) con Docker Compose v2. Es lo único necesario para la opción A.
- **Node.js 26 LTS** (versión fijada en `.nvmrc`) y npm 11, para la opción B y para correr las pruebas.
- Puertos libres en `localhost`: 5432 (PostgreSQL), 6379 (Redis), 3000 (API) y 5173 (web). Las pruebas usan además 5433 y 6380.

```bash
git clone https://github.com/AngelicaAgudelo/SkySworn.git
cd SkySworn
cp .env.example .env              # en PowerShell: Copy-Item .env.example .env
```
`.env.example` trae valores listos para desarrollo local, cada uno comentado. `.env` no se versiona.

### Opción A: todo en Docker (recomendada para revisar)
```bash
docker compose up --build -d --wait   # postgres, redis, db-init (migraciones + seed), API :3000 y web :5173
```
El servicio `db-init` migra y siembra antes de que arranque la API; no hay pasos manuales. Al terminar, `docker compose ps` muestra `postgres`, `redis` y `backend` en `healthy` y `frontend` arriba.

- Web: http://localhost:5173
- API: http://localhost:3000/api/health → `{"status":"ok","postgres":"up","redis":"up"}`

Para detener: `docker compose down`. Para empezar desde cero (borra la base y Redis): `docker compose down -v`.

### Opción B: desarrollo con recarga en caliente
```bash
npm install                           # instala los 3 workspaces
docker compose up -d --wait postgres redis   # solo PostgreSQL 16 y Redis 7
npm run migration:run -w backend      # crea flights, seats, bookings y booking_items
npm run seed -w backend               # vuelos de hoy+1 a hoy+14 (UTC); idempotente
npm run dev                           # shared (watch) + API :3000 + web :5173
```
Si el stack de la opción A está arriba, deténlo antes (`docker compose stop backend frontend`) para liberar los puertos 3000 y 5173.

### Datos de ejemplo
El seed siembra 588 vuelos: las rutas entre BOG, MDE, CTG y CLO en ambos sentidos, con 3 o 4 horarios diarios (uno a las 23:30 UTC) y 120 asientos cada uno (filas 1 a 3 en Business). Volver a ejecutarlo el mismo día no cambia nada; al día siguiente agrega el nuevo día del rango. Cada día hay un vuelo casi lleno: BOG → MDE de las 14:45, hora de Colombia.

```bash
curl "http://localhost:3000/api/flights?tripType=ONE_WAY&origin=BOG&destination=MDE&departureDate=YYYY-MM-DD"
curl "http://localhost:3000/api/flights/<flightId>/metrics"
```

### Demo de tiempo real (dos ventanas)

#### 1. Selección de pasajeros y bloqueo de asientos en vivo (HU2)
1. Abre http://localhost:5173 en **dos ventanas o pestañas independientes** lado a lado (la vista se adapta desde ~625 px con el panel *"Tu selección"* fijo al pie en pantallas angostas). Cada pestaña mantiene su propio `sessionId` en `sessionStorage`.
2. En la **pestaña A**, selecciona **2 pasajeros** en el stepper, busca una ruta (p. ej. BOG → MDE para mañana) y pulsa **Seleccionar** en el primer vuelo.
3. En la **pestaña B**, abre la misma URL del mapa de asientos (o navega desde la búsqueda al mismo vuelo). Opcionalmente, deja una tercera pestaña en la lista de resultados para ver cómo baja el conteo de cupos en vivo.
4. En la **pestaña A**, haz clic en 2 asientos disponibles: pasan a Coral con verificación, el panel muestra `2 de 2`, el contador regresivo (`MM:SS`, rojo bajo 1 min) y habilita **Continuar al pago**. En la **pestaña B**, ambos asientos pasan al instante a Durazno con candado y transición.
5. Recarga la **pestaña A** con `F5`: los asientos siguen marcados como tuyos con su tiempo restante real.
6. Libera 1 asiento con `×` (o haciendo clic sobre él) y luego usa **Liberar todos**: la **pestaña B** los ve disponibles en vivo y puede seleccionarlos de inmediato. Si no los liberas, vencen automáticamente a los 5 minutos vía el *worker* de expiración.

#### 2. Compra en dos pestañas y boleto con PNR (HU3)
1. Abre http://localhost:5173 en dos pestañas. En la **pestaña B**, abre el mapa de asientos del vuelo que vas a comprar (por ejemplo, el primer BOG → CTG de pasado mañana).
2. En la **pestaña A**, elige **2 pasajeros**, busca la misma ruta, pulsa **Seleccionar** y bloquea 2 asientos. La pestaña B los ve bloqueados al instante.
3. Pulsa **Continuar al pago**. Si el formulario está incompleto, "Confirmar y pagar" queda deshabilitado y debajo dice "Faltan N datos": al pulsarlo se muestran los errores y el foco va al primer campo pendiente. En pantallas angostas, el resumen (contador, total y botón) queda fijo al pie.
4. Completa nombre y documento de cada pasajero y agrega equipaje (0 a 2 maletas de 23 kg; el total se actualiza en vivo). Paga con una tarjeta de prueba, por ejemplo `4242 4242 4242 4242`, vencimiento `12/99` y CVV `123`. El pago es simulado y no hace ningún cargo.
5. La pestaña A muestra el boleto con el **PNR** y "Copiar código". Con `F5` el boleto se vuelve a cargar igual. En la pestaña B, sin recargar, los 2 asientos pasan a ocupados (gris, con transición).
6. Opcional: compra los 4 asientos libres del vuelo casi lleno (BOG → MDE de las 14:45, hora de Colombia) con 4 pasajeros. El vuelo pasa solo a **Agotado**: la lista lo anuncia con un aviso y su mapa muestra "Este vuelo está agotado".

#### 3. Dashboard de ocupación en vivo (HU4)
1. En la **pestaña B**, busca un vuelo (p. ej. BOG → MDE para mañana) y pulsa **Ver ocupación** en su tarjeta, o **Ver ocupación en vivo** desde su mapa de asientos. El dashboard (`/flights/:flightId/dashboard`) muestra "En vivo", las tarjetas Disponibles, Bloqueados, Ocupados y Ocupación confirmada, la demanda activa con la barra global, el desglose Business/Economy y la actividad reciente. Los números son los de `GET /api/flights/:flightId/metrics`.
2. En la **pestaña A**, abre el mapa del mismo vuelo con **2 pasajeros** y bloquea 2 asientos: en la pestaña B, sin recargar, Bloqueados sube 2 y Disponibles baja 2; las tarjetas que cambian se resaltan y el feed dice, por ejemplo, "Asiento 4A bloqueado".
3. Libera 1 asiento en la pestaña A: la pestaña B vuelve 1 a Disponibles ("liberado manualmente").
4. Compra el otro asiento (con 1 pasajero, tarjeta `4242 4242 4242 4242`): en la pestaña B sube Ocupados, cambia el % de ocupación y el feed anuncia la compra ("Asiento … confirmado").
5. Deja un bloqueo sin comprar: a los 5 minutos la pestaña B lo libera sola ("liberado por tiempo expirado"), a la hora del servidor.
6. Opcional: abre el dashboard del vuelo casi lleno (BOG → MDE de las 14:45, hora de Colombia) y compra sus 4 asientos libres desde la pestaña A: la pestaña B llega a 100,0 %, el estado cambia a **Agotado** y aparece "Este vuelo está agotado".
7. Opcional: con `docker compose stop redis` el pie pasa a "Servicio no disponible" en menos de 15 s; con `docker compose start redis` vuelve a "Servicio disponible", sin recargar.

#### 4. Simulador de estado de vuelos (HU1)
1. En dos ventanas lado a lado, busca la misma ruta y fecha (p. ej. BOG → MDE, mañana; o **Ida y vuelta** BOG ⇄ CTG).
2. En una, abre **Simulador de estado**, elige un vuelo y aplica *Retrasado*, *Cancelado* o *Agotado*.
3. En la otra (tanto en la lista como en el mapa del vuelo afectado), el cambio se refleja sin recargar con resaltado y aviso; si el vuelo se cancela, el mapa se bloquea y ofrece volver a la búsqueda.
4. Opcional: detén la API unos segundos y vuelve a levantarla; las vistas re-consultan y reconcilian solas al reconectar.

### Calidad y pruebas
Requieren `npm install`. Las pruebas de integración, la cobertura y Playwright necesitan la base y el Redis de pruebas: levántalos una vez con `npm run db:test:up` (y bórralos con `npm run db:test:down`). Nunca tocan los datos de desarrollo.

| Comando | Qué hace |
|---|---|
| `npm run db:test:up` | Postgres/Redis de pruebas (puertos 5433/6380, datos en tmpfs) |
| `npm run typecheck` | `tsc` estricto en los 3 workspaces |
| `npm run lint` | ESLint (0 warnings) |
| `npm run format:check` | Prettier |
| `npm test` | Pruebas unitarias (shared, backend, frontend) |
| `npm run test:e2e` | e2e del backend contra Postgres/Redis reales |
| `npm run test:e2e:web -- --workers=1` | Playwright de punta a punta: 58 pruebas de HU1 a HU4 en dos pestañas reales, con `axe` WCAG 2 A/AA a 1280 y 640 px (detalle en `docs/architecture.md` §11). Requiere Chrome instalado (o `PW_BROWSER=bundled` tras `npx playwright install chromium`); levanta sus propias APIs (`:3100`/`:3101`, con su salida en `frontend/e2e-logs/`) y webs (`:5180`/`:5181`) |
| `npm run test:cov` | Todas las pruebas con cobertura (gate ≥ 80 % líneas) |
| `npm run build` | Build de shared, backend y frontend |
| `npm run check:hex` | Falla si hay colores hex quemados en componentes/vistas |

`npm run lint` también bloquea `dangerouslySetInnerHTML` en el frontend y SQL armado con interpolaciones o concatenación en el backend.

## Estructura del repositorio

```text
SkySworn/
├── shared/            # @skysworn/shared: tipos, DTOs, eventos y reglas compartidas (p. ej. computeOccupancyMetrics)
├── backend/           # API NestJS (common/, database/, flights/, seats/, bookings/, realtime/…)
├── frontend/          # React + Vite + Tailwind (styles/, components/, views/, services/…) y e2e/ (Playwright)
├── scripts/           # utilidades de verificación (check-hex)
├── docs/
│   ├── architecture.md
│   ├── ia.md
│   ├── brand/                      # kit de marca (consumido directamente por Vite)
│   ├── flight_search_and_status/   # spec, plan y reportes de la HU1
│   ├── seat_map_locking/           # spec, plan y reportes de la HU2
│   ├── booking-confirmation/       # spec, plan y reportes de la HU3
│   └── flight-status-dashboard/    # spec, plan y reportes de la HU4
├── .env.example
├── docker-compose.yml
└── docker-compose.test.yml
```

---

*Desarrollado como parte de una prueba técnica.*
