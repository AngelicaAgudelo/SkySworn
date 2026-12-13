# Especificación Completa — Objetivo 3: Confirmación y Procesamiento de la Reserva (HU3)

* **Rama sugerida:** `feat/hu3-booking-confirmation`

* **Historia de Usuario cubierta:** Como cliente, quiero confirmar la compra de mi reserva con datos ficticios de pago (ingresando los datos de los pasajeros y equipaje adicional si lo necesito) para obtener el boleto con mi código de reserva único (**PNR**); tras procesar la reserva exitosamente, el asiento pasa a estado "Ocupado/Reservado" (`BOOKED`) de manera permanente y se emite un evento global que deshabilita la selección de este asiento para todos los clientes en tiempo real.

## 1. Propósito y Alcance del Slice (Full Stack)

Construir de extremo a extremo el flujo de checkout desde los asientos bloqueados en HU2, la captura de datos de pasajeros y **equipaje adicional**, la validación de pago ficticio seguro, la persistencia transaccional de la reserva en PostgreSQL con transición permanente a `BOOKED`, la emisión del boleto digital con código **PNR único** y la sincronización instantánea entre pestañas.

* **Dentro del alcance:**

  * **Transición desde HU2 (`SeatMapView` -> `CheckoutView`):** habilitar la navegación desde el botón *"Continuar al pago"* en `LockSummaryPanel` hacia `/flights/:flightId/checkout` (reemplazando el toast temporal Q8 de HU2).

  * **Cierre de excepción de marca de HU2:** renderizar `<BrandIcon name="luggage"/>` (`docs/brand/icons/luggage.svg`) en el selector de equipaje adicional del checkout y en el desglose del boleto digital.

  * **Persistencia de reservas en PostgreSQL:** nuevas tablas `bookings` y `booking_items` con migración Prisma limpia, restricción `UNIQUE` sobre `booking_items.seat_id` (protección contra doble venta a nivel de base de datos) y `pnr_code` único de 6 caracteres.

  * **Procesamiento atómico e idempotente (`POST /api/bookings`):** verificación de propiedad de todos los bloqueos en Redis, transacción atómica en PostgreSQL (`SELECT ... FOR UPDATE` ordenado por `seat.id`), paso permanente de asientos a `BOOKED`, cálculo de total en servidor (asientos + equipaje adicional), soporte de `Idempotency-Key` y limpieza post-commit en Redis.

  * **Consulta de boleto (`GET /api/bookings/:pnrCode`):** recuperación de la reserva confirmada para soportar recarga (`F5`) validando propiedad mediante `x-session-id`.

  * **Eventos en tiempo real:** emisión de `seat.booked` hacia la sala `flight:{flightId}` para deshabilitar los asientos permanentemente en todos los clientes activos, actualización de `flight.availability_changed` en `flights:feed` y transición automática a `SOLD_OUT` (`flight.status_changed`) si el cupo disponible llega a `0`.

  * **Actualización de CORS:** agregar el header `idempotency-key` a `allowedHeaders` manteniendo el origen restringido al frontend.

  * **Vistas de Checkout y Boleto Digital en React:** alineadas al kit de marca de SkySworn (`docs/brand/`), con contador regresivo sincronizado (`LockCountdown`), formulario de pasajeros + equipaje adicional, formulario de pago ficticio y pantalla de boleto con PNR copiable.

* **Fuera del alcance de este objetivo:**

  * Integración con pasarelas de pago reales (Stripe, Mercado Pago, Wompi).

  * Envío real de correos electrónicos o generación de archivos PDF descargables.

  * Cancelación, reembolso o modificación de una reserva ya confirmada.

  * Autenticación de usuarios o cuentas registradas (se mantiene `x-session-id` como identidad de sesión).

  * Dashboard consolidado de métricas de ocupación en tiempo real (Objetivo 4).

## 2. Entidades y Estado Efímero Involucrados

* **`bookings` (PostgreSQL — fuente de verdad persistente):**

  * Almacena `id` (UUID), `pnr_code` (`VARCHAR(6) UNIQUE`), `flight_id` (FK -> `flights.id`), `idempotency_key` (`UUID UNIQUE`), `session_hash` (`VARCHAR(64)`, SHA-256 de `x-session-id`), `contact_email`, `status` (`CONFIRMED`), `seats_subtotal_cop` (entero), `baggage_total_cop` (entero), `total_amount_cop` (entero), `card_brand` (`VISA`, `MASTERCARD`, `AMEX`, `OTHER`), `card_last4` (`CHAR(4)`) y `created_at`.

  * Nunca se almacena el número completo de tarjeta ni el CVV.

* **`booking_items` (PostgreSQL — detalle por pasajero y asiento):**

  * Almacena `id` (UUID), `booking_id` (FK -> `bookings.id` con `ON DELETE CASCADE`), `seat_id` (FK -> `seats.id` con restricción `UNIQUE` para impedir doble reserva bajo cualquier condición de carrera), `passenger_full_name`, `passenger_document`, `seat_price_cop`, `extra_baggage_count` (`0..2`) y `baggage_fee_cop`.

* **`seats` y `flights` (PostgreSQL):**

  * En la misma transacción de compra, cada asiento involucrado pasa de `AVAILABLE` a `BOOKED` de forma permanente.

  * Si tras la compra todos los asientos del vuelo quedan en `BOOKED`, el vuelo pasa a estado `SOLD_OUT`.

* **Redis (estado efímero):**

  * Antes de abrir la transacción en PostgreSQL, se verifica que todos los `seatId` solicitados estén bloqueados actualmente en `lock:flight:{flightId}:seat:{seatId}` por el mismo `x-session-id`.

  * Después del `COMMIT` en PostgreSQL, se eliminan las llaves temporales del bloqueo junto con sus referencias en `session_locks:{flightId}:{sessionId}`, `locks:expirations` y `locks:holders`.

## 3. Reglas de Negocio y Concurrencia

* **Propiedad obligatoria del bloqueo:**

  * Solo se puede confirmar una reserva si **todos** los asientos enviados siguen bloqueados en Redis por el mismo `x-session-id`. Si uno o más vencieron o pertenecen a otra sesión, el backend rechaza la compra con `409 Conflict` indicando los asientos perdidos, sin mutar PostgreSQL.

* **Validación del estado del vuelo:**

  * Si el vuelo está en estado `CANCELLED` o `SOLD_OUT`, cualquier intento de compra se rechaza con `409 Conflict`.

* **Transacción atómica y prevención de doble venta:**

  * Dentro de una transacción en PostgreSQL, los asientos se bloquean con `SELECT ... FOR UPDATE` ordenados por `id` (previniendo *deadlocks*).

  * Si algún asiento ya figura como `BOOKED` en PostgreSQL, la transacción se revierte y responde `409 Conflict`. La restricción `UNIQUE` sobre `booking_items.seat_id` actúa como garantía final a nivel de motor de base de datos.

* **Idempotencia por `Idempotency-Key`:**

  * `POST /api/bookings` exige el header `idempotency-key` (UUID v4).

  * Si llega una segunda petición con la misma clave y el mismo `x-session-id`, el backend responde `200 OK` con la reserva ya creada sin duplicar registros.

  * Si la misma clave llega con un `x-session-id` diferente, responde `409 Conflict`.

* **Equipaje adicional y cálculo de precios en servidor:**

  * Cada pasajero puede agregar entre `0` y `2` maletas facturadas adicionales (23 kg). La tarifa unitaria se configura por entorno (`EXTRA_BAGGAGE_FEE_COP`, por defecto `120000` COP).

  * El servidor calcula siempre `seatsSubtotalCop` (redondeando cada asiento a pesos COP antes de sumar, consistente con HU2), `baggageTotalCop` y `totalAmountCop`. Nunca se confía en totales enviados por el cliente.

* **Código PNR único:**

  * Generado con 6 caracteres alfanuméricos en mayúsculas sin caracteres ambiguos (`A–Z`, `2–9`, excluyendo `0, O, 1, I`), con hasta 5 reintentos automáticos si ocurre una colisión de `UNIQUE`.

* **Limpieza post-commit y resiliencia:**

  * Si la limpieza de llaves en Redis falla *después* del `COMMIT` en PostgreSQL, se registra una advertencia (`warn`) sin revertir la compra (el TTL de Redis expirará la llave) y se emiten igualmente los eventos en tiempo real.

* **Expiración durante el checkout:**

  * Si el contador regresivo llega a `00:00` o llega un evento `seat.released` (`EXPIRED`) mientras el usuario completa el formulario, se deshabilita *"Confirmar y pagar"* y se muestra un aviso claro con enlace para volver al mapa de asientos.

## 4. Contratos de Interfaz y Eventos (`shared/`)

Todos los enums nuevos o reutilizados se mantienen como objetos `as const`.

* **Confirmar reserva (`POST /api/bookings`):**

  * **Headers obligatorios:** `x-session-id` (UUID v4) e `idempotency-key` (UUID v4).

  * **Entrada (`CreateBookingRequest`):** `flightId` (UUID v4), `contactEmail` (email válido), `passengers` (arreglo de 1 a 6 elementos sin `seatId` repetidos: `{ seatId, fullName, documentNumber, extraBaggageCount }`) y `payment` (`{ cardHolder, cardNumber, expiry, cvv }`).

  * **Salida (`201 Created`, o `200 OK` en reintento idempotente):** `BookingConfirmationDTO` con `id`, `pnrCode`, `status`, datos resumidos del vuelo, lista de `items` (pasajero, asiento, clase, precio y equipaje adicional), `seatsSubtotalCop`, `baggageTotalCop`, `totalAmountCop`, `cardBrand`, `cardLast4` y `createdAt`.

  * **Errores:** `400 Bad Request` (DTO/headers inválidos, 0 o > 6 pasajeros, asientos duplicados, tarjeta inválida o vencida), `404 Not Found` (vuelo o asiento inexistente), `409 Conflict` (bloqueo vencido/ajeno, asiento ya `BOOKED`, vuelo `CANCELLED`/`SOLD_OUT`, o colisión de `idempotency-key` con otra sesión), `429 Too Many Requests`, `503 Service Unavailable` (Redis no disponible antes de la transacción).

* **Consultar boleto digital (`GET /api/bookings/:pnrCode`):**

  * **Entrada:** `pnrCode` (6 caracteres alfanuméricos en ruta) y header `x-session-id` (UUID v4).

  * **Salida (`200 OK`):** `BookingConfirmationDTO`.

  * **Errores:** `400 Bad Request` (formato o header inválido), `404 Not Found` (PNR inexistente o perteneciente a otra sesión, evitando enumeración).

* **Eventos WebSocket (Socket.io):**

  * **Servidor a cliente en sala `flight:{flightId}`:** `seat.booked` con payload `{ flightId, seatIds: string[] }`.

  * **Servidor a cliente en sala `flights:feed`:** `flight.availability_changed` con `{ flightId, availableSeats }` (reutilizando el listener del módulo `flights`).

  * **Servidor a cliente en `flights:feed` y `flight:{flightId}`:** `flight.status_changed` con `{ flightId, status: 'SOLD_OUT' }` únicamente cuando el cupo disponible del vuelo llega a `0`.

## 5. Identidad Visual, Kit de Marca y Propuesta UX/UI (Frontend — SkySworn)

Todos los colores, tipografías e íconos provienen exclusivamente de los tokens de SkySworn y los activos en `docs/brand/`, sin hexadecimales quemados (`npm run check:hex` = 0).

* **Vista de Checkout (`/flights/:flightId/checkout`):**

  * Encabezado con resumen del vuelo y `LockCountdown` (reutilizando `serverClock` de HU2, resaltado en Rojo `#D92332` con `< 60 s`).

  * Si la sesión entra sin bloqueos activos en ese vuelo, muestra un estado vacío claro con enlace *"Volver al mapa de asientos"*.

  * **Formulario por pasajero:** una tarjeta por cada asiento bloqueado (`3A — Business`), con campos de nombre completo, número de documento y selector de **equipaje adicional (`0`, `1` o `2` maletas)** acompañado de `<BrandIcon name="luggage"/>` y la tarifa unitaria en COP.

  * **Formulario de pago ficticio:** titular, número de tarjeta (con formato visual agrupado), vencimiento `MM/YY` y `CVV`, junto a un aviso explícito *"Pago simulado — no se realizará ningún cargo real"*.

  * **Panel de resumen de compra:** desglose en vivo de subtotal de asientos + subtotal de equipaje adicional = total en COP, y botón principal en Coral (*"Confirmar y pagar"*) deshabilitado con `aria-busy` mientras la petición está en vuelo.

* **Vista de Boleto Digital (`/bookings/:pnrCode`):**

  * Tarjeta de confirmación con el **código PNR** destacado y botón *"Copiar código"* con confirmación accesible.

  * Resumen del vuelo, lista de pasajeros con asiento asignado y equipaje adicional (`<BrandIcon name="luggage"/>`), método de pago enmascarado (`VISA •••• 4242`), total pagado en COP y enlace *"Buscar otro vuelo"*.

* **Feedback en tiempo real en `SeatMapView`:**

  * Al recibir `seat.booked`, los asientos afectados pasan inmediatamente a estado `BOOKED` (tono neutro gris deshabilitado sin interacción) con una transición sutil para hacer evidente la confirmación en demos de dos pestañas.

## 6. Seguridad, Validación de Inputs y Resiliencia

* **Validación estricta de contratos:** `ValidationPipe` con `whitelist: true` y `forbidNonWhitelisted: true`; `contactEmail`, `fullName` y `documentNumber` sanitizados; `extraBaggageCount` acotado a entero `0..2`; `expiry` validado contra la fecha actual para rechazar tarjetas vencidas.

* **Cero persistencia ni exposición de datos sensibles de pago:** `cardNumber` y `cvv` se descartan inmediatamente tras validar formato y extraer `cardBrand` y `cardLast4`. Ningún log, excepción ni evento WebSocket puede incluir `cardNumber`, `cvv`, `documentNumber` ni `x-session-id` sin hash.

* **Prevención de enumeración de PNRs:** `GET /api/bookings/:pnrCode` compara el hash de `x-session-id` contra `bookings.session_hash` y responde siempre `404 Not Found` si no coincide.

* **CORS, *rate limiting* y *fail-closed*:**

  * Extender CORS para aceptar el header `idempotency-key` solo desde el origen autorizado del frontend.

  * Proteger `POST /api/bookings` con `@RouteThrottle('booking')` parametrizable vía `BOOKING_THROTTLE_*`.

  * Si Redis no está disponible al verificar los bloqueos previos a la transacción, responder `503 Service Unavailable` (*fail-closed*) sin *stack traces*.

## 7. Estructura de Carpetas del Proyecto (Sin Ambigüedades)

Todos los commits y comentarios de código nuevos continúan en inglés.

* **Backend (`backend/src/`):**

  * `bookings/ports/bookings-repository.port.ts`: interfaz `BookingsRepositoryPort` para persistencia transaccional y consulta por PNR.

  * `bookings/adapters/prisma-bookings.repository.ts`: implementación con Prisma (`$transaction`, `SELECT ... FOR UPDATE`, creación de `bookings` + `booking_items`, actualización de `seats` y `flights`).

  * `bookings/bookings.controller.ts`, `bookings/bookings.service.ts`, `bookings/pnr.generator.ts`, `bookings/payment.validator.ts` y `bookings/dto/`: endpoints REST, orquestación de negocio, generación de PNR, validación/enmascarado de pago y DTOs.

  * `realtime/realtime.gateway.ts`: listener `@OnEvent(SEAT_BOOKED)` que propaga `seat.booked` a `flight:{flightId}`.

  * `flights/`: reutilización del listener de disponibilidad para reaccionar también a `SEAT_BOOKED`.

* **Frontend (`frontend/src/`):**

  * `views/checkout/CheckoutView.tsx` y `views/checkout/components/`: `PassengerFormCard.tsx`, `PaymentForm.tsx` y `CheckoutSummaryPanel.tsx`.

  * `views/booking/BookingConfirmationView.tsx`: pantalla de boleto digital persistente ante `F5`.

  * `services/bookings.service.ts`: llamadas REST `createBooking` y `getBookingByPnr`.

  * `views/seats/SeatMapView.tsx` y `hooks/useSeatMapSocket.ts`: manejo del evento `seat.booked` en vivo y navegación desde *"Continuar al pago"*.

* **Paquete compartido (`shared/src/`):**

  * `types.ts`: `CreateBookingRequest`, `BookingPassengerInput`, `PaymentInput`, `BookingConfirmationDTO`, `BookingItemDTO` y `CardBrand`.

  * `events.ts`: constante `SEAT_BOOKED` y payload `SeatBookedPayload`.

## 8. Flujo entre Componentes

1. En `SeatMapView`, el usuario completa la selección de sus asientos (`N de N`) y hace clic en *"Continuar al pago"*, navegando a `/flights/:flightId/checkout`.

2. `CheckoutView` carga el estado del vuelo y los asientos bloqueados de la sesión, inicia `LockCountdown` y mantiene la suscripción a `flight:{flightId}` para detectar expiraciones o cancelaciones en vivo.

3. El usuario completa los datos de cada pasajero, elige su equipaje adicional (`0..2` maletas) e ingresa los datos ficticios de pago, generando un `idempotency-key` (UUID v4) para el envío.

4. `BookingsService` verifica en Redis que todos los asientos sigan bloqueados por `x-session-id`, ejecuta la transacción atómica en PostgreSQL (creando `bookings` + `booking_items`, pasando `seats` a `BOOKED` y actualizando el vuelo a `SOLD_OUT` si corresponde) y limpia las llaves de bloqueo en Redis post-commit.

5. `BookingsService` emite `seat.booked` en el Event Bus interno; `RealtimeGateway` lo difunde a `flight:{flightId}` y el módulo `flights` recalcula y emite `flight.availability_changed` a `flights:feed`.

6. El frontend navega a `/bookings/:pnrCode` mostrando el boleto digital, mientras todas las demás pestañas conectadas al vuelo ven los asientos pasar a `BOOKED` permanentemente sin recargar.

## 9. Casos Borde, Pruebas y Definition of Done (DoD)

* **Casos borde a cubrir:**

  * **Recarga en boleto (`F5`):** al recargar `/bookings/:pnrCode` en la misma pestaña, el boleto se reconstruye desde `GET /api/bookings/:pnrCode` sin perder datos.

  * **Doble clic o reintento de red:** enviar dos veces `POST /api/bookings` con el mismo `idempotency-key` devuelve la misma reserva y PNR sin duplicar registros.

  * **Bloqueo vencido justo antes de pagar:** si el TTL expira antes de confirmar, el backend responde `409 Conflict` y el frontend ofrece volver al mapa de asientos.

  * **Vuelo cancelado durante el checkout:** si llega `flight.status_changed` a `CANCELLED`, se bloquea el botón de pago y se muestra aviso con enlace a la búsqueda.

* **Pruebas mínimas requeridas (TDD rojo-verde desde el inicio, incluyendo e2e):**

  * **Transacción y tiempo real (e2e):** compra exitosa -> `201 Created`, asientos en `BOOKED` en PostgreSQL, llaves limpias en Redis, `seat.booked` recibido en `flight:{flightId}` y `flight.availability_changed` en `flights:feed`.

  * **Idempotencia y concurrencia (e2e):** 2 `POST /api/bookings` simultáneos con el mismo `idempotency-key` -> exactamente 1 registro en `bookings` y 1 PNR; compra con bloqueo expirado o ajeno -> `409 Conflict` sin alterar PostgreSQL.

  * **Seguridad y validación:** `400 Bad Request` ante tarjeta vencida, `extraBaggageCount > 2`, asientos duplicados o headers inválidos; `404 Not Found` al consultar un PNR ajeno; `503 Service Unavailable` si Redis cae; verificación explícita de que `cardNumber` y `cvv` no existen en BD ni en la respuesta.

  * **Frontend (RTL + `axe`):** suma en vivo de equipaje adicional, validaciones inline, expiración durante checkout, vista de boleto y `0` violaciones `axe` WCAG 2 A/AA en `1280 px` y `640 px`.

  * **Playwright (dos pestañas):** pestaña A busca vuelo -> bloquea 2 asientos -> completa checkout con equipaje adicional -> confirma pago -> obtiene PNR (sobrevive `F5`); pestaña B ve ambos asientos pasar a `BOOKED` en tiempo real sin recargar.

* **Definition of Done (DoD):**

  * Migraciones de `bookings` y `booking_items` aplicadas limpiamente desde `docker compose down -v && docker compose up --build -d --wait`.

  * `POST /api/bookings` y `GET /api/bookings/:pnrCode` verificados con todos sus códigos HTTP, idempotencia, control de propiedad y cálculo de precios en servidor.

  * `<BrandIcon name="luggage"/>` integrado en checkout y boleto digital; `npm run check:hex` = 0.

  * Transición permanente a `BOOKED` y sincronización en vivo (`seat.booked` + `flight.availability_changed`) verificadas en dos pestañas.

  * Cobertura $\ge 80\%$ en `backend/src/bookings`, `shared` y vistas nuevas; `typecheck`, `lint`, `format:check`, `build`, `test:cov`, `test:e2e`, `test:e2e:web` y `axe` en verde, con commits y comentarios en inglés.