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

## Decisiones tomadas por la IA durante la ejecución (para revisión)

Ver la sección 6 de cada reporte de slice ("Desviaciones").
