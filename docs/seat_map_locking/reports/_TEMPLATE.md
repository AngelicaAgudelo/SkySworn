# Reporte técnico — S<N> <nombre del slice>

| Campo | Valor |
|---|---|
| Fecha | AAAA-MM-DD |
| Rama / commit | `feat/hu2-seat-map-locking` / `<hash>` |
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
| `backend/src/seats` | | ≥ 80 % |
| `backend/src/flights` | | ≥ 80 % |
| `backend/src/realtime` | | ≥ 80 % |
| `shared` | | ≥ 80 % |

## 4. Evidencias
- Salida de `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run test:cov`
- Comandos de verificación objetiva del slice (`curl`, `psql`, `docker compose ps`, …) con su salida
- Capturas del navegador real, trazas o videos (Playwright) cuando aplique, guardados en `reports/evidence/sN/`

## 5. Checklist de completitud
<Copiar el checklist aprobado del slice desde `plan.md` y marcar cada ítem con evidencia.>

## 6. Desviaciones respecto al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| | | |

## 7. Deuda técnica
| Deuda | Severidad (Alta / Media / Baja) | Slice u objetivo sugerido |
|---|---|---|
| | | |

## 8. Riesgos y siguientes pasos
- 
