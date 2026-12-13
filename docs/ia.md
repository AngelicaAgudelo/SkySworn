# Uso de IA en el proyecto

Registro de cómo se usó asistencia de IA para construir SkySworn, qué se delegó y cómo se verificó.

## Herramienta

- **Claude Code** (modelo Claude Opus 5.5) en la terminal, trabajando sobre este repositorio.

## Metodología

1. La especificación (`docs/flight_search_and_status/spec.md`) y el plan (`plan.md`) se definen y aprueban por la persona responsable; la IA no modifica el spec.
2. Cada slice se ejecuta con **TDD**: la IA escribe primero las pruebas, guarda la salida en rojo y luego implementa hasta verde.
3. **Verification-First:** ningún slice se cierra sin la verificación objetiva del plan (typecheck, lint, pruebas, cobertura, comandos `curl`/`docker`), cuyas salidas quedan en `docs/flight_search_and_status/reports/evidence/`.
4. La persona revisa el reporte y el diff antes del commit y antes de pasar al siguiente slice.

## Bitácora

| Fecha | Slice | Qué hizo la IA | Verificación humana pendiente / realizada |
|---|---|---|---|
| 2026-12-12 | S0 | Instaló Node 22 y Docker Desktop (winget); creó el monorepo, `shared`, seguridad transversal del backend, health, frontend con marca, compose y Dockerfiles; escribió pruebas antes del código; documentación inicial y reporte S0. | Revisión del reporte `reports/slice-00-report.md` y del commit. |
| 2026-12-12 | S1 | Escribió primero las pruebas (unit, e2e contra Postgres/Redis reales, RTL) y guardó el rojo; implementó migraciones `flights`/`seats`, seed idempotente, `SeatLockPort` + `RedisSeatLockAdapter`, `GET /api/flights` ONE_WAY con validación estricta y rate limit, y la UI de búsqueda (SearchBar, FlightCard, FlightsView, ui/Button/Input/Select). Detectó y corrigió: seed lento (pasó a `INSERT … SELECT` parametrizado) y `testTimeout` no heredado en la config de cobertura. Verificó `EXPLAIN`, `curl` y migraciones/seed desde la imagen Docker. | Pendiente: revisión del reporte `reports/slice-01-report.md`, prueba manual en navegador y del commit. |
| 2026-12-12 | S2 | Escribió primero las pruebas (unit, e2e contra Postgres/Redis reales, RTL) y guardó el rojo; implementó `returnDate` obligatorio y coherente en `ROUND_TRIP` (`IsNotBeforeDate`), `inbound` con la ruta invertida en paralelo y una sola consulta de bloqueos, `ui/SegmentedControl` accesible, fecha de regreso en `SearchBar` y dos secciones de resultados (`FlightResultsSection`). Verificó con `curl` (200, 400 y bloqueo Redis en un vuelo de regreso). Migró el proyecto a Node 26 LTS. Probó el flujo en Chrome y corrigió el tamaño del logo y la alineación de horas en las tarjetas. Decidió y registró las desviaciones (regla de `~/AGENTS.md`). | Realizada por la IA: prueba en navegador. Commits `d351c68`, `503ea7e`, `285c36c` publicados. |
| 2026-12-12 | S3 | Escribió primero las pruebas (unit, e2e contra Postgres real, RTL) y guardó el rojo; implementó `PATCH /api/flights/:id/status` (UUID v4 estricto, enum, sin campos extra, 404, 20 req/min, flag que responde 404), actualización atómica con `UPDATE … RETURNING`, evento `flight.status_changed` tras persistir (`@nestjs/event-emitter`), `ui/StatusBadge`, `ui/Toast`, reglas `canSelectFlight`/`effectiveStatus`, botón con motivo y `StatusSimulator`. Unificó el flag para backend y frontend (Vite lee el `.env` raíz) y fijó el entorno de Vitest. Comprobó con mutación que la prueba del flag detecta un guard roto. Verificó con `curl` + `psql` y en Chrome; de la prueba en navegador salieron dos ajustes (botón deshabilitado legible y sin conteo de cupos en tarjetas no seleccionables). | Realizada por la IA: prueba en navegador. Commit `d08d6bf` publicado. Pendiente: revisión humana del reporte `reports/slice-03-report.md`. |
| 2026-12-13 | S4 | Escribió primero las pruebas (integración con dos clientes `socket.io-client` reales contra Postgres/Redis, RTL con un socket simulado global) y guardó el rojo; implementó `RealtimeGateway` (sala `flights:feed`, ack, listener de `flight.status_changed`), un adaptador que solo acepta el origen del front (comprobado con mutación y `curl`), `applyStatusChange`, `useFlightSocket` con re-consulta tras reconexión, resaltado de 2 s y toast accesible. Descartó con evidencia la hipótesis de que el rate limit global frenaba los mensajes WS (no agregó `@SkipThrottle`). Probó en Chrome dos pestañas y una caída real del backend con un cambio hecho en Postgres durante la caída; de la prueba salió el ajuste de ancho de la columna de acción de `FlightCard`. | Realizada por la IA: prueba en navegador. Commit `9ce0c51` publicado. Pendiente: revisión humana del reporte `reports/slice-04-report.md`. |
| 2026-12-13 | S5 | Escribió primero las specs de Playwright (ONE_WAY, ROUND_TRIP, tiempo real con 2 contextos, axe y 625 px) y las pruebas RTL, y guardó el rojo; implementó skeletons, estado vacío con sugerencia, swap que revalida, íconos del kit, foco visible y una infraestructura e2e aislada (base, puertos y carpeta de compilación propios). axe encontró el contraste del CTA (blanco sobre coral 3,2:1 y hover naranja 2,6:1): se resolvió con texto grande y hover por elevación. Convirtió la prohibición de SQL armado en regla de ESLint (probada con mutación), agregó `db-init` al compose y verificó el stack desde `down -v`. Probó en Chrome dos pestañas sobre el stack Docker; de esa prueba salieron mover el ícono de búsqueda (ilegible a 24 px) y aislar la compilación del e2e (tumbaba `npm run dev`). | Realizada por la IA: prueba en navegador y Playwright. Commit `77a40aa` publicado. Pendiente: revisión humana del reporte `reports/slice-05-report.md` y aprobación del PR. |

## Decisiones tomadas por la IA durante la ejecución (para revisión)

Ver la sección 6 de cada reporte de slice ("Desviaciones").
