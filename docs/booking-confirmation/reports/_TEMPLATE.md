# Reporte técnico — S<N> <nombre del slice>

| Campo | Valor |
|---|---|
| Fecha | AAAA-MM-DD |
| Rama / commit | `feat/hu3-booking-confirmation` / `<hash>` |
| Autoría | <persona> + IA (ver `docs/ia.md`) |
| Checklist aprobado el | AAAA-MM-DD |

## 1. Resumen
<Qué se construyó y qué se puede demostrar al cerrar el slice.>

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| backend | `backend/src/...` | |
| frontend | `frontend/src/...` | |
| shared | `shared/src/...` | |
| infra / docs | | |

## 3. Pruebas
| Prueba | Tipo (unit / e2e / integración / RTL / Playwright) | Rojo (evidencia) | Verde |
|---|---|---|---|
| | | | |

**Cobertura:**
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/bookings` | | ≥ 80 % |
| `backend/src/seats` | | ≥ 80 % |
| `backend/src/flights` | | ≥ 80 % |
| `backend/src/realtime` | | ≥ 80 % |
| `shared` | | ≥ 80 % |
| `frontend/src/views/checkout` | | ≥ 80 % |
| `frontend/src/views/booking` | | ≥ 80 % |

## 4. Evidencias
- Salida de `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`, `npm test`, `npm run test:e2e`, `npm run test:e2e:web`, `npm run test:cov` y `npm run check:hex`
- Comandos de verificación objetiva del slice (`curl`, `psql`, `redis-cli`, `docker compose ps`, …) con su salida
- Capturas del navegador real, trazas o videos (Playwright) cuando aplique, guardados en `reports/evidence/sN/`

## 5. Checklist de completitud
<Copiar el checklist aprobado del slice desde `plan.md` y marcar cada ítem con su evidencia.>

## 6. Desviaciones respecto al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| | | |

### 6.1 Aprobaciones
<Desviaciones, correcciones y deuda aprobadas en la revisión del slice, con fecha.>

## 7. Deuda técnica
| Deuda | Severidad (Alta / Media / Baja) | Slice u objetivo sugerido |
|---|---|---|
| | | |

## 8. Riesgos y siguientes pasos
- 
