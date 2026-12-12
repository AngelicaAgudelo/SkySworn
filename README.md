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
- **Node.js 22 LTS** (`.nvmrc`) y npm 10
- **Docker Desktop** (WSL2 en Windows) con Docker Compose v2

### Arranque en desarrollo
```bash
cp .env.example .env              # variables locales (ver comentarios en el archivo)
npm install                       # instala los 3 workspaces
docker compose up -d postgres redis   # Postgres 16 + Redis 7 (esperar "healthy")
npm run dev                       # shared (watch) + API :3000 + web :5173
```
- Web: http://localhost:5173 — header de marca y estado del servicio
- API: http://localhost:3000/api/health → `{"status":"ok","postgres":"up","redis":"up"}`

### Stack completo en contenedores
```bash
docker compose up --build -d --wait
```

### Calidad y pruebas
| Comando | Qué hace |
|---|---|
| `npm run typecheck` | `tsc` estricto en los 3 workspaces |
| `npm run lint` | ESLint (0 warnings) |
| `npm run db:test:up` | Postgres/Redis de pruebas (puertos 5433/6380, datos en tmpfs) |
| `npm test` | Pruebas unitarias (shared, backend, frontend) |
| `npm run test:e2e` | e2e del backend contra Postgres/Redis reales |
| `npm run test:cov` | Todas las pruebas con cobertura (gate ≥ 80 % líneas) |
| `npm run build` | Build de shared, backend y frontend |
| `npm run check:hex` | Falla si hay colores hex quemados en componentes/vistas |

## Repository Structure

```text
SkySworn/
├── shared/            # @skysworn/shared — tipos, DTOs y eventos compartidos
├── backend/           # API NestJS (common/, database/, flights/, seats/, realtime/…)
├── frontend/          # React + Vite + Tailwind (styles/, components/, views/, services/…)
├── scripts/           # utilidades de verificación (check-hex)
├── docs/
│   ├── architecture.md
│   ├── ia.md
│   ├── brand/         # kit de marca (consumido directamente por Vite)
│   └── flight_search_and_status/   # spec, plan y reportes de la HU1
├── docker-compose.yml
└── docker-compose.test.yml
```

---

*Developed as part of a technical assessment.*
