# Reporte técnico — S1 Checkout de solo lectura

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu3-booking-confirmation` / `0a0dd91` (código), `917bdde` (reporte) |
| Autoría | AngelicaAgudelo + IA (ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 (con D1 a D6) |

## 1. Resumen
Ya se puede pasar del mapa al checkout:
- "Continuar al pago" navega a `/flights/:flightId/checkout?passengers=N` y ya no muestra el toast Q8 de HU2.
- El checkout muestra una tarjeta por cada asiento bloqueado por la sesión, en orden de cabina (`3A — Business`), con nombre, documento y equipaje adicional de 0 a 2 maletas. El selector lleva `<BrandIcon name="luggage"/>` y la tarifa `extraBaggageFeeCop` del API. Con esto se cierra la deuda C1 de HU2.
- El formulario de pago simulado trae el aviso "Pago simulado — no se realizará ningún cargo real", el número agrupado mientras se escribe, `MM/AA`, CVV y "Correo de contacto". Las validaciones en línea usan las reglas de Q7 y Q8, que viven en `shared` (D3).
- El resumen suma asientos y maletas adicionales en COP, en vivo. "Confirmar y pagar" sigue deshabilitado mientras el formulario no sea válido. En S1 todavía no envía nada.
- El pago se deshabilita, con un aviso y un enlace al mapa, cuando el contador llega a 00:00, cuando llega `seat.released` de un asiento propio, cuando otra sesión toma ese asiento o cuando, al reconectar, el mapa ya no lo muestra como propio. Si el vuelo se cancela en vivo, se deshabilita con un enlace a la búsqueda (D1).
- Sin bloqueos activos, la página muestra un estado vacío con "Volver al mapa de asientos". F5 conserva el checkout.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| shared | `shared/src/booking-input.ts` | Q8: normalización (trim, espacios colapsados, mayúsculas y minúsculas) y mensajes de error de nombre, documento y correo |
| shared | `shared/src/payment.ts` | Q7: Luhn, marca por prefijo, largo del CVV por marca, vencimiento hasta fin de mes en hora de Bogotá (UTC-5 fijo), titular de 2 a 60 letras y `paymentErrors` |
| frontend | `views/checkout/CheckoutView.tsx` | Carga (mapa + hash de la sesión), estados, asientos del checkout fijados al abrir, pérdida de bloqueos (reloj del servidor, socket y reconexión), cancelación en vivo y título "SkySworn — Pago" |
| frontend | `views/checkout/components/` | `PassengerFormCard`, `PaymentForm`, `CheckoutSummaryPanel`, `CheckoutSkeleton` y `useTouched` (errores al salir del campo) |
| frontend | `views/checkout/checkoutForm.ts`, `cardFormat.ts` | Totales y validez del formulario; formato 4-4-4-4 o 4-6-5 (AMEX) y `MM/AA` |
| frontend | `App.tsx`, `routes.ts`, `views/seats/SeatMapView.tsx` | Ruta del checkout; `seatMapPath` y `checkoutPath`, que también usa `FlightsView`; "Continuar al pago" navega |
| frontend | `components/ui/BrandIcon.tsx` | Ícono `luggage` |
| frontend (refactor) | `services/api.client.ts`, `components/ui/buttonStyles.ts`, `views/seats/lockMessages.ts`, `views/seats/components/FlightSummary.tsx` | `toApiError` (estaba copiado en 2 vistas y el checkout iba a ser la tercera), `TEXT_LINK_CLASS` (3 copias), mensajes de bloqueo y `FlightSummary` compartidos por el mapa y el checkout |
| docs | `docs/architecture.md`, `docs/ia.md`, `plan.md` | Vista del checkout, contratos nuevos, deuda C1 cerrada, conteos |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `shared/test/payment.test.ts`: Luhn, marca por prefijo (bordes 2220/2221/2720/2721, 50/56, 34/35/37), CVV por marca, vencimiento en el último segundo de noviembre y el primero de diciembre en Bogotá, titular, `paymentErrors` | unit (Vitest) | `01-red-shared.txt` | `10-gate-test.txt` |
| `shared/test/booking-input.test.ts`: normalización y límites de nombre (3/80), documento (5/20), correo (254) | unit (Vitest) | `01-red-shared.txt` | `10-gate-test.txt` |
| `views/checkout/cardFormat.test.ts`: agrupación y tope por marca, `MM/AA` | unit | `02-red-frontend.txt` | `10-gate-test.txt` |
| `views/checkout/CheckoutView.test.tsx` (31 pruebas): skeleton, 404, error con reintento, vacío con enlace que conserva N, bloqueo vencido al cargar, una tarjeta por asiento propio en orden de cabina, tarifa del API e ícono, total en vivo 0 → 2 → 3 → 1 maletas, errores en línea, aviso de pago simulado, agrupación, 6 errores de pago, botón deshabilitado hasta que todo es válido, 00:00 con *fake timers* sin perder lo escrito, `seat.released` EXPIRED y MANUAL, `seat.locked` ajeno, eventos de otro vuelo o asiento ignorados, `flight.join`, CANCELLED en vivo y al cargar, DELAYED, reconexión con y sin fallo | RTL | `02-red-frontend.txt` | `10-gate-test.txt` |
| `SeatMapView.test.tsx`: "Continuar al pago" navega con `?passengers=2` y no libera los asientos; `App.test.tsx`: ruta del checkout | RTL | `02-red-frontend.txt` | `10-gate-test.txt` |
| `e2e/checkout.spec.ts`: bloquear 2 de 2 → "Continuar al pago" → 2 tarjetas con los mismos asientos, total igual al del mapa, +2 y +1 maletas suman 120.000 cada una, aviso, F5 conserva; sin bloqueos → estado vacío → mapa con el mismo N | Playwright | `03-red-e2e-web.txt` | `10-gate-test-e2e-web.txt` |

Línea base antes de tocar código: `test:e2e:web` con 30 pruebas en verde (`00-baseline-e2e-web.txt`). Al cierre: shared 219 (eran 108), backend unit 215, frontend 319 (eran 271), e2e del backend 220 y `test:e2e:web` 32 (eran 30), todo en verde.

**Cobertura** (`10-gate-test-cov.txt`):
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/bookings` | 100 | ≥ 80 % |
| `backend/src/seats` | 100 | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `shared` | 100 | ≥ 80 % |
| `frontend/src/views/checkout` | 100 (sentencias 97,98; ramas 90,8) | ≥ 80 % |
| `frontend/src/views/booking` | sin archivos (S2) | ≥ 80 % |

## 4. Evidencias
Todo está en `reports/evidence/s1/`:
- Gate (`10-gate-*.txt`): `typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov`, `test:e2e`, `test:e2e:web` (32 en verde) y `check:hex` (0 coincidencias) terminan en `exit 0`; `10-gate-spec-unchanged.txt` está vacío (`spec.md` sin cambios).
- Capturas de Playwright (`20-*`): checkout a 1280 y 640 px con dos maletas en el primer pasajero y una en el segundo, después de F5 y el estado vacío.
- Chrome real sobre el stack Docker (`30-*`): `30-docker-up.txt` (`docker compose up --build -d --wait` con todo sano) y `31-chrome-checkout-bags-inline-error-1366.jpg`: vuelo BOG → CLO, 1B Business $ 421.200 + 4E Economy $ 234.000 = $ 655.200; con 2 maletas en 1B, el total pasa a $ 895.200; "Ana 3" muestra "Usa solo letras, espacios, ' y -" al salir del campo; sin errores de consola. F5 conservó las 2 tarjetas; "Liberar todos" dejó Redis sin llaves de ese vuelo (`redis-cli --scan` → 0). La ventana de Chrome no bajó de 1366 px, así que la vista de 640 px queda en las capturas de Playwright (`20-checkout-640px.png`).

## 5. Checklist de completitud
- [x] "Continuar al pago" navega al checkout (sin el toast Q8): RTL `SeatMapView`, Playwright
- [x] Una tarjeta por asiento bloqueado, con nombre, documento y equipaje de 0 a 2 con `luggage`: RTL, Playwright, capturas `20` y `30`
- [x] Formulario de pago simulado con número agrupado y el aviso explícito: RTL, capturas
- [x] Resumen en vivo: asientos + equipaje = total, en COP: RTL, Playwright (total del mapa + 120.000 por maleta)
- [x] Validaciones inline coherentes con Q7 y Q8: `shared` (una sola implementación, D3) y RTL
- [x] Estado vacío y expiración local con enlace al mapa (y reacción en vivo, D1): RTL, Playwright
- [x] Playwright del paso mapa → checkout en verde, con capturas: `10-gate-test-e2e-web.txt`, `20-*`
- [x] Gate común superado: `10-gate-*.txt`
- [x] Reporte S1, commit y push

## 6. Desviaciones respecto al plan y al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| D1. La reacción en vivo del checkout (`seat.released`, `seat.locked` ajeno, `flight.status_changed` CANCELLED y relectura al reconectar) se adelanta de T4.6 (S4) a S1; `seat.booked` queda en S4 | El hook `useSeatMapSocket` ya trae esos handlers; con ellos, el aviso del spec §3 llega antes de que la persona intente pagar | Revisión del checklist (2026-12-13) |
| D3. Las reglas de Q7 y Q8 viven en `shared/src/payment.ts` y `shared/src/booking-input.ts` (el plan las ubicaba en `views/checkout`); `booking-input.ts` reemplaza el nombre tentativo `passenger.ts` para no confundirlo con `passengers.ts` (conteo de pasajeros) | Una sola implementación para el formulario y el API: no hay una segunda copia que se desvíe | Revisión del checklist (2026-12-13) |
| D4. `CheckoutView` programa su propio temporizador con `serverNow()`, como `SeatMapView`, en vez de agregar un callback a `LockCountdown` | El componente se queda de solo presentación y no cambia el mapa | Revisión del checklist (2026-12-13) |
| D7. Una pérdida que no es por vencimiento (`seat.released` MANUAL, `seat.locked` de otra sesión o reconexión) dice "Ya no tienes reservado el asiento 3A" en vez de "Se venció el tiempo de reserva…" | "Se venció" sería falso en esos casos; las dos alertas llevan el mismo enlace al mapa | Revisión humana (2026-12-13) |
| D8. El resumen dice "Maletas adicionales (3)" en vez de "Equipaje adicional (3 maletas)" | El texto largo partía la fila en dos líneas en el panel de 320 px a 1280 px (visto en la captura) | Revisión humana (2026-12-13) |
| D9. En S1, "Confirmar y pagar" queda habilitado con el formulario válido pero no hace nada | El envío es T2.9 (S2); el checklist de S1 pide solo el estado deshabilitado mientras el formulario sea inválido | Revisión humana (2026-12-13) |
| D10. El encabezado del checkout usa el ícono `passenger` | Sigue el patrón del mapa (ícono + título); el spec no define el ícono de esta vista | Revisión humana (2026-12-13) |

### 6.1 Aprobaciones
Revisión humana realizada (2026-12-13): D7 a D10 aprobadas, junto con las dos deudas de la sección 7 asignadas a S5 (contador y resumen a la vista en pantallas angostas; botón deshabilitado que no dice qué falta). D1, D3 y D4 ya estaban aprobadas con el checklist. **S1 cerrada sin pendientes.**

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| En pantallas angostas, el contador y el resumen no quedan a la vista al bajar por el formulario (el plan lo asigna a T5.1) | Media | S5 |
| Si el formulario no es válido, el botón deshabilitado no dice qué falta; los errores aparecen al salir de cada campo | Baja | S5 (revisión UX) |
| La tarifa de equipaje sale del mapa leído al abrir el checkout; si el entorno cambia mientras la página está abierta, el total del servidor en S2 manda | Baja | S2 (el servidor recalcula) |

## 8. Riesgos y siguientes pasos
- El total que se muestra es informativo: S2 lo recalcula en el servidor con el mismo `seatPrice`.
- Siguiente: S2, compra de punta a punta y boleto.
