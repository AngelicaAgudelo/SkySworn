# Reporte técnico — S2 Compra de punta a punta y boleto digital

| Campo | Valor |
|---|---|
| Fecha | 2026-12-13 |
| Rama / commit | `feat/hu3-booking-confirmation` / `f719c84` (código), `4eeaaa2` y `0862631` (ajustes visuales), `7f73bee` y `eb9bd4c` (aviso de vencimiento, sección 6.2), `2d07cf9` y el commit de cierre (documentación) |
| Autoría | AngelicaAgudelo + IA (ver `docs/ia.md`) |
| Checklist aprobado el | 2026-12-13 (con X1 a X10) |

## 1. Resumen
La compra ya funciona de punta a punta.
- `POST /api/bookings` sigue estos pasos:
  1. Lee el vuelo y los asientos sin bloquearlos; si no existen o son de otro vuelo → 404.
  2. Verifica en Redis que la sesión (`x-session-id`) siga siendo dueña de cada bloqueo; si no → 409 con la lista de asientos (A1).
  3. Calcula los totales en el servidor con `seatPrice` y `EXTRA_BAGGAGE_FEE_COP`.
  4. Abre una transacción con `SELECT … FOR UPDATE` ordenado por `seat.id`. Si un asiento ya está BOOKED, responde 409. Si no, inserta `bookings` y `booking_items` y pasa los asientos a BOOKED con `version + 1`.
  5. Si el PNR choca, reintenta la transacción completa hasta 5 veces (X3).
  6. Después del commit, borra los bloqueos con un script Lua, solo si siguen siendo de la sesión.
- El pago se valida con las mismas reglas de `shared/src/payment.ts` que usa el checkout (Luhn, marca, CVV por marca y vencimiento en Bogotá). Solo se guardan `card_brand` y `card_last4`.
- `GET /api/bookings/:pnrCode`:
  - acepta minúsculas y las normaliza (A2);
  - devuelve el mismo 404 si el PNR no existe o es de otra sesión (compara `session_hash`);
  - un formato inválido → 400.
- En el checkout, "Confirmar y pagar" envía `idempotency-key` (UUID v4 fijo por visita al checkout) y `x-session-id`. Mientras la petición está en vuelo, el botón queda deshabilitado con `aria-busy`.
  - Un 409 por bloqueo perdido muestra la alerta de Q13 con el asiento.
  - Un 400 marca los campos y muestra "Revisa los datos marcados".
  - Cualquier otro error aparece bajo el botón.
- `/bookings/:pnrCode` muestra el boleto:
  - PNR destacado con "Copiar código", que confirma en `aria-live`;
  - vuelo en hora de Colombia;
  - pasajeros con asiento, precio y equipaje (`luggage`);
  - `VISA •••• 4242` y el total pagado;
  - "Buscar otro vuelo".
- F5 vuelve a pedir el boleto al API.

## 2. Cambios realizados
| Área | Archivo / módulo | Cambio |
|---|---|---|
| backend | `bookings/payment.validator.ts` | Decoradores `IsCardHolder`, `IsCardNumber`, `IsCardExpiry` e `IsCardCvv` que usan las reglas de `shared`; `cardSummary` → `{ cardBrand, cardLast4 }` |
| backend | `bookings/dto/create-booking.dto.ts`, `dto/pnr-code.pipe.ts` | DTO con 1 a 6 pasajeros, asientos distintos, maletas de 0 a 2, normalización de Q8 y pago anidado; validación del PNR (A2) |
| backend | `bookings/pnr.generator.ts` | 6 caracteres de `PNR_ALPHABET` con `crypto.randomInt` |
| backend | `bookings/ports/bookings-repository.port.ts`, `adapters/typeorm-bookings.repository.ts` | Lectura previa, transacción con `pessimistic_write` ordenado, `uq_bookings_pnr_code` → `PnrCollisionError`, `findByPnr` por PNR + hash |
| backend | `bookings/bookings.service.ts`, `bookings.controller.ts`, `bookings.module.ts`, `booking.errors.ts` | Flujo del paso 1 al 6; errores 404/409 con el formato A2 |
| backend | `seats/ports/seat-lock.port.ts`, `seats/adapters/redis-seat-lock.adapter.ts`, `seat-lock.scripts.ts` | `verifyOwnership` (un MGET) y `releaseBookedLocks` (Lua: DEL condicional al dueño, SREM, ZREM y HDEL solo si `locks:holders` todavía nombra a la sesión) |
| backend | `common/database/typeorm.logger.ts`, `typeorm.options.ts` | `SafeTypeOrmLogger`: registra las consultas fallidas **sin sus parámetros** (D12) |
| backend | `common/validation/validators.ts` | `SatisfiesRule` y `NormalizeWith`: adaptan una regla de `shared` a class-validator |
| backend (pruebas) | `test/support/flights.fixtures.ts` | Borra las reservas antes que los vuelos (deuda X5 de S0) |
| frontend | `services/bookings.service.ts` | `createBooking` y `getBookingByPnr` |
| frontend | `views/checkout/CheckoutView.tsx`, `serverErrors.ts`, `components/*` | Envío, `aria-busy`, 409 → alerta Q13, 400 → errores por campo |
| frontend | `views/booking/BookingConfirmationView.tsx`, `App.tsx`, `routes.ts` | Vista del boleto, ruta `/bookings/:pnrCode` y título "SkySworn — Boleto PNR" |
| frontend | `CheckoutSummaryPanel.tsx`, `BookingConfirmationView.tsx` | Padding del panel lateral igual al de las tarjetas apiladas entre `sm` y `lg` (D17) |
| docs | `docs/architecture.md`, `docs/ia.md`, `plan.md` | Módulo `bookings`, endpoints, scripts de Redis, logger, vista del boleto y conteos |

## 3. Pruebas
| Prueba | Tipo | Rojo (evidencia) | Verde |
|---|---|---|---|
| `payment.validator.spec.ts`, `create-booking.dto.spec.ts`, `pnr-code.pipe.spec.ts`, `pnr.generator.spec.ts`: tarjeta vencida o inválida, marca, CVV, 0/7 pasajeros, maletas 3 y 1.5, asientos repetidos, normalización, alfabeto del PNR | unit (Jest) | `01-red-backend-unit.txt` | `10-gate-test.txt` |
| `bookings.service.spec.ts`: 404, 409 con asientos en orden de cabina, totales del servidor, 4 colisiones → éxito y 5 → error controlado, limpieza que falla → `warn` sin datos sensibles, `findByPnr` con hash | unit | `01-red-backend-unit.txt` | `10-gate-test.txt` |
| `typeorm.logger.spec.ts`: la consulta fallida se registra sin parámetros; `false` silencia | unit | `05-red-typeorm-logs-parameters.txt` | `10-gate-test.txt` |
| `test/bookings.e2e-spec.ts` (25): 201 con asientos BOOKED y `version + 1`, Redis sin `lock:*`, `session_locks`, `locks:expirations` ni `locks:holders`; número y CVV ausentes de todas las columnas y de la respuesta; 400 (tarjeta vencida, maletas 3, asientos repetidos, 0/7 pasajeros, headers, propiedades extra); 404 (vuelo/asiento); 409 por bloqueo vencido, ajeno o asiento BOOKED **sin cambios en la BD**; GET 200/404/400; integración del repositorio (X4, X6) | e2e (PostgreSQL + Redis reales) | `02-red-backend-e2e.txt` | `10-gate-test-e2e.txt` |
| `test/seat-lock.adapter.e2e-spec.ts`: `verifyOwnership` y `releaseBookedLocks` (no borra el bloqueo de otra sesión; Redis caído → 503) | e2e | `02-red-backend-e2e.txt` | `10-gate-test-e2e.txt` |
| `bookings.service.test.ts`, `CheckoutView.test.tsx` ("purchase (S2)", 4 pruebas), `BookingConfirmationView.test.tsx`: `aria-busy`, 409 con asientos perdidos, 400 inline, tarjeta enmascarada, portapapeles + `aria-live`, fallo del portapapeles, 404, reintento | RTL | `03-red-frontend.txt` | `10-gate-test.txt` |
| `e2e/booking.spec.ts`: bloquear 2 → checkout con 1 maleta → pagar con `4242 4242 4242 4242` → boleto con PNR → F5 → el mismo boleto; el mapa muestra los asientos ocupados | Playwright | `04-red-e2e-web.txt` | `10-gate-test-e2e-web.txt` |

Al cierre: shared 219, backend unit 281 (eran 215), frontend 341 (eran 319), e2e del backend 249 (eran 220) y `test:e2e:web` 33 (eran 32), todo en verde.

**Cobertura** (`10-gate-test-cov.txt`):
| Módulo | % líneas | Meta |
|---|---|---|
| `backend/src/bookings` | 100 (`adapters` 97,91; `dto` 100) | ≥ 80 % |
| `backend/src/seats` | 100 (`adapters` 98,11) | ≥ 80 % |
| `backend/src/flights` | 100 | ≥ 80 % |
| `backend/src/realtime` | 100 | ≥ 80 % |
| `backend/src/common/database` | 100 | ≥ 80 % |
| `frontend/src/views/booking` | 100 (ramas 91,3) | ≥ 80 % |
| `frontend/src/views/checkout` | 100 (ramas 90,09) | ≥ 80 % |

## 4. Evidencias
Todo está en `reports/evidence/s2/`:
- Rojo (`01` a `05`): fallos de compilación e import antes de implementar, el timeout de Playwright esperando el POST y la fuga de parámetros en el log de TypeORM.
- Gate (`10-gate-*.txt`): `typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov`, `test:e2e`, `test:e2e:web` (33 en verde) y `check:hex` (0 coincidencias) terminan en `exit 0`. `10-gate-spec-unchanged.txt` está vacío (`spec.md` sin cambios).
- Corrida final sobre `eb9bd4c` (`11-final-e2e-web.txt`, `12-final-static.txt`): `test:e2e:web` 33 de 33 y `typecheck`, `lint`, `format:check`, `build`, `test`, `test:cov` y `test:e2e` con `exit 0`; `check:hex` sin coincidencias; `spec.md` sin cambios desde `0ba3e16`, el commit que lo agregó.
- Aviso de vencimiento (`40-red-expiry-toast-from-server.txt`, `41-short-ttl-repeat-after-fix.txt`): el rojo de la prueba RTL nueva y el proyecto `chrome-short-ttl` repetido 6 veces, 12 de 12 en verde (antes fallaba 2 de 8).
- Capturas de Playwright (`20-*`): boleto a 1280 y 640 px, y después de F5. Se regeneraron con el ajuste D17.
- Stack Docker (`30-docker-up.txt`): `docker compose up --build -d --wait`, todo sano.
- Verificación objetiva (`31-api-verification.txt`), en vuelo SK081, asientos 1A y 1C Business:
  - `POST` → 201, PNR `EAKH9W`. Total 471.600 × 2 + 120.000 = 1.063.200.
  - `psql`: seats → `BOOKED`, `version 2`. `bookings` → solo `VISA` / `4242`. Correo normalizado a minúsculas. Ninguna fila contiene el número de tarjeta ni `cvv`.
  - `redis-cli --scan` → sin llaves del vuelo. `session_locks`, `locks:expirations` y `locks:holders` vacíos para esos asientos.
  - GET:

    | Petición | Respuesta |
    |---|---|
    | Misma sesión | 200 |
    | PNR en minúsculas | 200 |
    | Otra sesión | 404 "Reserva no encontrada" |
    | `ZZZZZZ` | El mismo 404 |
    | `ABC10O` | 400 |

  - Recompra con otra clave → 409 con `1A` y `1C`.
  - Logs del backend: 0 líneas con el número de tarjeta, el documento o el id de sesión.
- Chrome real sobre el stack Docker (`32` a `36`):
  - `32-chrome-409-lost-lock-1366.jpg`: se borró en Redis el bloqueo de 2C con el formulario lleno. "Confirmar y pagar" mostró "Ya no tienes reservado el asiento 2C" y el botón quedó deshabilitado. Se volvió al mapa, se eligió 2C otra vez y se repitió el pago.
  - `33-chrome-ticket-1366.jpg`: boleto `27XYJY`, 1F + 2C Business con $ 1.452.000, `VISA •••• 4242`.
  - `34-chrome-ticket-after-f5-copied-1366.jpg`: después de F5, el boleto sigue igual y "Copiar código" muestra "Código copiado". Consola sin errores.
  - `35-chrome-purchase-db.txt`: 1F y 2C BOOKED, y Redis sin llaves del vuelo.
  - `37-chrome-copy-status-inline-1366.jpg`: "Código copiado" se muestra junto al botón (D18).
  - `36-chrome-ticket-765-iframe.jpg`: la ventana de Chrome no bajó de 1366 px, así que el boleto se renderizó en un iframe de 768 px. Las tres tarjetas miden 24 px de padding.

## 5. Checklist de completitud
- [x] Validación de pago (Q7) y de pasajeros (Q8) en el backend, con `whitelist` y `forbidNonWhitelisted`: unit, e2e
- [x] PNR sin caracteres ambiguos, con hasta 5 reintentos: unit (4 → éxito, 5 → error controlado), e2e
- [x] Transacción atómica con `FOR UPDATE` ordenado; asientos a BOOKED; totales calculados en el servidor: e2e, `31`
- [x] 409 por bloqueo perdido sin mutar PostgreSQL, con la lista de asientos (A1): e2e, `31`, `32`
- [x] Limpieza post-commit en Redis, condicional al dueño: e2e del adaptador, `31`, `35`
- [x] `GET /bookings/:pnr` con 404 uniforme ante un PNR de otra sesión: e2e, `31`
- [x] Ningún dato sensible de pago persistido ni devuelto: e2e, `31` (BD, respuesta y logs)
- [x] Vista del boleto con "Copiar código" accesible, que sobrevive a F5: RTL, Playwright, `33`, `34`
- [x] Playwright de la compra completa en verde, con capturas: `10-gate-test-e2e-web.txt`, `20-*`
- [x] Gate común superado: `10-gate-*.txt`
- [x] Reporte S2, commit y push

## 6. Desviaciones respecto al plan y al spec
| Desviación | Justificación | Aprobada por |
|---|---|---|
| D11. `verifyOwnership` usa un `MGET` en vez de Lua (T2.4) | Es una lectura: no necesita atomicidad. La garantía real la dan el `FOR UPDATE` y la limpieza condicional en Lua; un MGET es un solo viaje a Redis | Revisión humana (2026-12-13) |
| D12. `SafeTypeOrmLogger` adelanta parte de A7 (auditoría de logs, S3) | Con `logging: ['error']`, TypeORM imprimía los INSERT fallidos con sus parámetros (correo, `session_hash` y, potencialmente, el documento; evidencia `05`). Ahora registra la consulta sin parámetros | Revisión humana (2026-12-13) |
| D13. Los precios salen de la lectura previa a la transacción, no de la fila bloqueada | `basePrice` y `priceModifier` no tienen camino de escritura en la aplicación; leerlos otra vez dentro de la transacción no cambia el resultado | Revisión humana (2026-12-13) |
| D14. El 409 por asiento ya BOOKED usa el mismo formato que el de bloqueo perdido (`errors[{ field: 'seatIds', message: '<seatNumber>' }]`), con el mensaje "Estos asientos ya fueron comprados" | El frontend reutiliza la misma alerta de Q13 | Revisión humana (2026-12-13) |
| D15. Un 400 en el checkout marca los campos **y** muestra "Revisa los datos marcados" bajo el botón; cualquier edición borra los errores del servidor | Sin el aviso, un error en un campo fuera de la pantalla pasaba inadvertido | Revisión humana (2026-12-13) |
| D16. Detalles de la vista del boleto: ícono `seat` en el encabezado "Compra confirmada"; panel "Pago" al costado; si el portapapeles falla, el estado dice "No se pudo copiar, el código es X"; un 400 del GET se trata como "Boleto no encontrado" | El spec no define el ícono ni la distribución. El mensaje de fallo deja el código legible por voz. Un PNR mal formado, para la persona, es un boleto inexistente | Revisión humana (2026-12-13) |
| D17. El panel lateral del checkout (S1) y del boleto usa `sm:p-6` en vez de `lg:p-6` | Entre 640 y 1023 px el panel queda apilado bajo tarjetas con `sm:p-6`, y su contenido se veía 8 px más a la izquierda (visto en Chrome y en la captura de 640 px) | Revisión humana (2026-12-13) |
| D18. "Código copiado" aparece a la izquierda del botón, en la misma fila del PNR | Debajo del PNR, el mensaje empujaba 24 px la línea del vuelo al pulsar (visto en Chrome, `34`) | Revisión humana (2026-12-13) |
| La tabla de casos de pago no se comparte literalmente entre las pruebas del frontend y del backend | Las reglas tienen una sola implementación en `shared` (D3). El backend prueba el cableado de los decoradores con sus propios casos | Consecuencia de D3 (aprobada con el checklist de S1) |

### 6.1 Aprobaciones
Revisión humana realizada (2026-12-13): D11 a D18 aprobadas, junto con la deuda de la sección 7 para S3. **S2 cerrada.**

### 6.2 Defecto encontrado en el cierre (HU2)
La corrida final de Playwright falló en 2 de 33 pruebas (`chrome-short-ttl`); repetidas, fallaban 2 de 8 veces. El trace mostró que el aviso "Se venció el tiempo de reserva…" nunca llegaba a pintarse: `SeatMapView` solo lo mostraba desde su temporizador local de 00:00, y cuando el `seat.released` (EXPIRED) del worker llegaba primero, el asiento se liberaba en silencio. Regla rota: la persona se entera del vencimiento de su bloqueo, lo detecte quien lo detecte.
- `SeatMapView` muestra el mismo aviso cuando el evento EXPIRED de un asiento propio llega antes que el temporizador. El que llega segundo no cambia nada.
- La prueba RTL nueva destapó además que `useSeatMapSocket` sincronizaba sus handlers en un `useEffect`: un evento que llegaba justo después de un commit usaba el `sessionHash` del render anterior y resaltaba un asiento propio como cambio de otra persona. Ahora se sincroniza en `useLayoutEffect`.
- Evidencia: `40` (rojo) y `41` (12 de 12 en verde). Commits `7f73bee` y `eb9bd4c`.

## 7. Deuda técnica
| Deuda | Severidad | Slice u objetivo sugerido |
|---|---|---|
| X7: repetir una `idempotency-key` después de una compra exitosa choca con `UNIQUE(idempotency_key)` → 500 | Media | S3 (idempotencia, T3.x) |
| Dos compras simultáneas que pasan la verificación de propiedad y chocan en `UNIQUE(seat_id)` de `booking_items` → 500 en vez de 409 | Media (requiere un bloqueo robado justo en la ventana) | S3 (concurrencia) |
| No se valida el estado del vuelo (CANCELLED/SOLD_OUT) al comprar | Media | S3 (T3.3) |
| `seat.booked` y SOLD_OUT en tiempo real | — | S4 |

## 8. Riesgos y siguientes pasos
- Hasta S3, una doble pulsación rápida está cubierta por el botón deshabilitado con `aria-busy`, pero un reintento manual con la misma clave tras un éxito da 500 (X7).
- Siguiente: S3, idempotencia, concurrencia, 429/503 y auditoría de logs.
