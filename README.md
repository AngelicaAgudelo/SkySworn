<p align="center">
  <img src="./docs/brand/logo/logo-horizontal.png" alt="SkySworn Logo" width="340" />
</p>

# ✈️ SkySworn — Airline Reservation System

**Tu próximo destino, más cerca.** · *Every journey, a promise.*

SkySworn is a modern airline booking platform designed to simplify flight search, reservation management, and the overall passenger booking experience. Built with a focus on clarity, speed, and reliability, the platform guides travelers seamlessly from exploring routes to confirming their next trip.

---

## Core Features

- **Flight Search & Availability** — Quickly search routes, schedules, and available fares.
- **Flight Selection & Booking** — Streamlined, friction-free flight selection and checkout flow.
- **Passenger Information Management** — Clear and structured passenger data entry.
- **Reservation Creation & Management** — Create, review, and manage flight reservations effortlessly.
- **Booking Confirmation** — Instant confirmation with transparent trip details.

---

## Brand Identity

SkySworn represents a commitment to making every journey simpler, warmer, and more accessible—guided by four core pillars: **Cercana**, **Optimista**, **Ágil**, and **Confiable**.

- **Primary Tagline:** *Every journey, a promise.*
- **Spanish Tagline:** *Tu próximo destino, más cerca.*
- **Brand Kit & Guidelines:** Explore the full visual identity, design tokens (`tokens.css` / `tokens.json`), logos, iconography, and interactive brand sheet in [`docs/brand/`](./docs/brand/README.md).

| Role | Color | HEX |
| :--- | :--- | :--- |
| Primary / Brand | Rojo | `#D92332` |
| Primary / CTA | Coral | `#FF572E` |
| Secondary / Hover | Naranja | `#FF782E` |
| Soft Accent | Durazno | `#FFB078` |
| Background | Marfil | `#FFF8F3` |
| Text | Carbón | `#1F1F24` |

---

## Getting Started

### Prerrequisitos
- **Node.js 26 LTS** (`.nvmrc`) y npm 11
- **Docker Desktop** (WSL2 en Windows) con Docker Compose v2

### Arranque en desarrollo
```bash
cp .env.example .env              # variables locales (ver comentarios en el archivo)
npm install                       # instala los 3 workspaces
docker compose up -d postgres redis   # Postgres 16 + Redis 7 (esperar "healthy")
npm run migration:run -w backend  # crea las tablas flights y seats
npm run seed -w backend           # vuelos hoy+1 … hoy+14 (UTC); idempotente
npm run dev                       # shared (watch) + API :3000 + web :5173
```
- Web: http://localhost:5173 — búsqueda de vuelos solo ida o ida y vuelta (p. ej. BOG → MDE desde mañana)
- API: http://localhost:3000/api/health → `{"status":"ok","postgres":"up","redis":"up"}`
- Búsqueda: `curl "localhost:3000/api/flights?tripType=ONE_WAY&origin=BOG&destination=MDE&departureDate=YYYY-MM-DD"`

El seed siembra 588 vuelos (rutas BOG, MDE, CTG y CLO en ambos sentidos, 3–4 horarios diarios, uno a las 23:30 UTC) con 120 asientos cada uno. Re-ejecutarlo el mismo día no cambia nada; al día siguiente agrega el nuevo día del rango.

### Stack completo en contenedores
```bash
docker compose up --build -d --wait   # postgres, redis, db-init (migraciones + seed), API :3000 y web :5173
```
El servicio `db-init` migra y siembra antes de que arranque la API; no hay pasos manuales. Para empezar desde cero: `docker compose down -v`.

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
2. En la **pestaña A**, abre el mapa del mismo vuelo con **2 pasajeros** y bloquea 2 asientos: en la pestaña B, sin recargar, Bloqueados sube 2 y Disponibles baja 2; las tarjetas que cambian se resaltan y el feed dice "Asiento 4A bloqueado".
3. Libera 1 asiento en la pestaña A: la pestaña B vuelve 1 a Disponibles ("liberado manualmente").
4. Compra el otro asiento (con 1 pasajero, tarjeta `4242 4242 4242 4242`): en la pestaña B sube Ocupados, cambia el % de ocupación y aparece "Asiento 4A confirmado".
5. Deja un bloqueo sin comprar: a los 5 minutos la pestaña B lo libera sola ("liberado por tiempo expirado"), a la hora del servidor.
6. Opcional: abre el dashboard del vuelo casi lleno (BOG → MDE de las 14:45, hora de Colombia) y compra sus 4 asientos libres desde la pestaña A: la pestaña B llega a 100,0 %, el estado cambia a **Agotado** y aparece "Este vuelo está agotado".
7. Opcional: con `docker compose stop redis` el pie pasa a "Servicio no disponible" en menos de 15 s; con `docker compose start redis` vuelve a "Servicio disponible", sin recargar.

#### 4. Simulador de estado de vuelos (HU1)
1. En dos ventanas lado a lado, busca la misma ruta y fecha (p. ej. BOG → MDE, mañana; o **Ida y vuelta** BOG ⇄ CTG).
2. En una, abre **Simulador de estado**, elige un vuelo y aplica *Retrasado*, *Cancelado* o *Agotado*.
3. En la otra (tanto en la lista como en el mapa del vuelo afectado), el cambio se refleja sin recargar con resaltado y aviso; si el vuelo se cancela, el mapa se bloquea y ofrece volver a la búsqueda.
4. Opcional: detén la API unos segundos y vuelve a levantarla; las vistas re-consultan y reconcilian solas al reconectar.

### Calidad y pruebas
| Comando | Qué hace |
|---|---|
| `npm run typecheck` | `tsc` estricto en los 3 workspaces |
| `npm run lint` | ESLint (0 warnings) |
| `npm run db:test:up` | Postgres/Redis de pruebas (puertos 5433/6380, datos en tmpfs) |
| `npm test` | Pruebas unitarias (shared, backend, frontend) |
| `npm run test:e2e` | e2e del backend contra Postgres/Redis reales |
| `npm run test:e2e:web` | Playwright de punta a punta (58 pruebas en `chrome` y `chrome-short-ttl`: HU1 ONE_WAY/ROUND_TRIP/tiempo real + HU2 pasajeros, mapa de cabina, bloqueo multi-asiento, colisión 409, liberación, tiempo real en 2–3 pestañas, expiración TTL corta, responsive 625/640 px, teclado y `axe` WCAG 2 A/AA + HU3 checkout, compra en dos pestañas con PNR y F5, SOLD_OUT y `axe` en el checkout y el boleto + HU4 dashboard de ocupación: navegación y números de `GET /metrics`, layout a 640–1280 px, tiempo real en dos pestañas con SOLD_OUT en vivo, y `axe` WCAG 2 A/AA a 1280/640 px en 5 estados con foco visible por teclado). Requiere `npm run db:test:up` y Chrome instalado (o `PW_BROWSER=bundled` tras `npx playwright install chromium`); levanta sus propias APIs (`:3100`/`:3101`, con su salida en `frontend/e2e-logs/`) y webs (`:5180`/`:5181`). Corre con `-- --workers=1` |
| `npm run test:cov` | Todas las pruebas con cobertura (gate ≥ 80 % líneas) |
| `npm run build` | Build de shared, backend y frontend |
| `npm run check:hex` | Falla si hay colores hex quemados en componentes/vistas |

`npm run lint` también bloquea `dangerouslySetInnerHTML` en el frontend y SQL armado con interpolaciones o concatenación en el backend.

## Repository Structure

```text
SkySworn/
├── shared/            # @skysworn/shared — tipos, DTOs y eventos compartidos
├── backend/           # API NestJS (common/, database/, flights/, seats/, bookings/, realtime/…)
├── frontend/          # React + Vite + Tailwind (styles/, components/, views/, services/…) y e2e/ (Playwright)
├── scripts/           # utilidades de verificación (check-hex)
├── docs/
│   ├── architecture.md
│   ├── ia.md
│   ├── brand/         # kit de marca (consumido directamente por Vite)
│   ├── flight_search_and_status/   # spec, plan y reportes de la HU1
│   ├── seat_map_locking/           # spec, plan y reportes de la HU2
│   └── booking-confirmation/       # spec, plan y reportes de la HU3
├── docker-compose.yml
└── docker-compose.test.yml
```

---

*Developed as part of a technical assessment.*
