# Especificación Completa — Objetivo 1: Búsqueda, Filtro y Estado de Vuelos en Tiempo Real (HU1)
**Historia de Usuario cubierta:** Como usuario del sistema, quiero buscar vuelos por origen, destino y fecha para visualizar los vuelos disponibles con sus tarifas y horarios; si el estado de un vuelo cambia (retrasado, cancelado o agotado), la lista debe actualizarse en tiempo real sin recargar la página.

---

## 1. Contexto de Arquitectura y Stack

* **Patrón arquitectónico:** Monolito Modular en NestJS organizado por módulos de dominio, con comunicación interna basada en eventos (`@nestjs/event-emitter`) y bordes de Arquitectura Hexagonal ligera en infraestructura crítica (puertos y adaptadores para Redis).
* **Stack tecnológico:**
  * **Monorepo:** `npm workspaces` con TypeScript de punta a punta y paquete compartido `shared/`.
  * **Backend:** NestJS, Socket.io (`@nestjs/websockets`), PostgreSQL como fuente de verdad ACID y Redis para estado efímero de bloqueos.
  * **Frontend:** React, Vite, TypeScript, Tailwind CSS y `socket.io-client`.
  * **Infraestructura local:** Docker y `docker-compose.yml` para levantar PostgreSQL, Redis y la aplicación de forma reproducible.
* **Estrategia de comunicación:** Híbrida — REST para consultas y comandos de estado; WebSockets (Socket.io) para notificaciones en tiempo real.

---

## 2. Propósito y Alcance del Slice (Full Stack)

Construir de extremo a extremo la búsqueda obligatoria de vuelos en modalidad **solo ida** o **ida y vuelta**, mostrando tarifas, horarios, disponibilidad real y estado operativo actualizado en vivo en todas las pestañas conectadas.

* **Dentro del alcance:**
  * Configuración base del monorepo, `docker-compose.yml`, esquema inicial de PostgreSQL (`flights` y `seats`, dejando preparadas las migraciones base) y datos semilla (*seed*) con vuelos de ida y regreso en rutas reconocibles.
  * Contratos tipados iniciales en `shared/` consumidos por backend y frontend.
  * Endpoint de búsqueda con validaciones estrictas de entrada y cruce de disponibilidad con Redis.
  * Endpoint de actualización de estado del vuelo y control en interfaz para simular cambios operativos en vivo.
  * Gateway de Socket.io suscrito al Event Bus interno para propagar cambios de estado en tiempo real.
  * Vista completa de búsqueda y resultados en React aplicando el kit de marca de SkySworn y criterios sólidos de UX/UI.
* **Fuera del alcance de este objetivo:**
  * Mapa interactivo y bloqueo temporal de asientos con TTL (Objetivo 2).
  * Registro de pasajero (`passengers`), pago ficticio y confirmación de reserva (`bookings`) (Objetivo 3).
  * Dashboard consolidado de métricas de ocupación en vivo (Objetivo 4).

---

## 3. Entidades y Datos Involucrados

* **`flights` (PostgreSQL):** almacena `id` (UUID), `flight_number` (único), `origin` (código IATA de 3 letras), `destination` (código IATA de 3 letras), `departure_time` y `arrival_time` (en UTC), `base_price` (positivo), `status` (`SCHEDULED`, `DELAYED`, `CANCELLED`, `SOLD_OUT`) y marcas de auditoría (`created_at`, `updated_at`), con índice compuesto en `(origin, destination, departure_time)`.
* **`seats` (PostgreSQL):** almacena la estructura de asientos por vuelo (`id`, `flight_id`, `seat_number`, `row_number`, `column_letter`, `seat_class`, `price_modifier`, `status` únicamente `AVAILABLE` o `BOOKED`, `version`), usada en este objetivo para calcular la capacidad y asientos no reservados de cada vuelo.
* **Redis (estado efímero):** se consulta mediante puerto desacoplado (`SeatLockPort`) para descontar cualquier asiento con bloqueo temporal activo al calcular `availableSeats` en los resultados de búsqueda.
* **Datos semilla (*seed*):** precargar vuelos de ida y vuelta en rutas colombianas reconocibles (por ejemplo `BOG`, `MDE`, `CTG`, `CLO`) en fechas cercanas y con distintos horarios y tarifas, cada uno con su mapa base de asientos en estado `AVAILABLE`, para permitir pruebas inmediatas de ambos modos de viaje.

---

## 4. Reglas de Negocio

* **Modalidad de viaje obligatoria:**
  * **Solo ida (`ONE_WAY`):** exige obligatoriamente `origin`, `destination` y `departureDate`. No debe aceptar ni requerir `returnDate`.
  * **Ida y vuelta (`ROUND_TRIP`):** exige obligatoriamente `origin`, `destination`, `departureDate` y `returnDate`. Debe devolver dos grupos separados de resultados: vuelos de ida (`origin -> destination` en `departureDate`) y vuelos de vuelta (`destination -> origin` en `returnDate`).
* **Coherencia de rutas y fechas:**
  * `origin` y `destination` deben ser distintos.
  * `departureDate` no puede ser anterior a la fecha actual.
  * En `ROUND_TRIP`, `returnDate` debe ser igual o posterior a `departureDate`.
  * Los resultados de cada tramo se ordenan por `departureTime` ascendente.
* **Cálculo de disponibilidad real:**
  * `availableSeats` corresponde al total de asientos del vuelo en PostgreSQL menos los asientos en estado `BOOKED` y menos los bloqueos temporales vigentes en Redis.
* **Comportamiento visual y operativo según estado:**
  * `SCHEDULED`: vuelo activo; permite continuar hacia la selección de asientos.
  * `DELAYED`: vuelo activo con alerta visual de retraso; mantiene habilitada la selección de asientos.
  * `SOLD_OUT`: permanece visible en los resultados con etiqueta de agotado y botón de selección deshabilitado.
  * `CANCELLED`: permanece visible en los resultados con etiqueta de cancelado y botón de selección deshabilitado.
* **Regla de Tiempo Real:**
  * Ante cualquier cambio de estado de un vuelo visible en `outbound` o `inbound`, la interfaz debe actualizar el estado y la habilitación de acciones en todas las pestañas abiertas al instante, conservando los filtros actuales y sin recargar la página.

---

## 5. Contratos de Interfaz y Eventos (`shared/`)

* **Consulta de vuelos (`GET /api/flights`):**
  * **Entrada (query params obligatorios según modo):** `tripType` (`ONE_WAY` o `ROUND_TRIP`), `origin`, `destination`, `departureDate` (`YYYY-MM-DD`) y `returnDate` (`YYYY-MM-DD`, obligatorio únicamente en `ROUND_TRIP`).
  * **Salida (`200 OK`):** objeto con `outbound` (lista de `FlightDTO`) e `inbound` (lista de `FlightDTO`, vacía en `ONE_WAY`). Cada `FlightDTO` expone `id`, `flightNumber`, `origin`, `destination`, `departureTime`, `arrivalTime`, `basePrice`, `status` y `availableSeats`.
  * **Errores:** `400 Bad Request` con detalle claro por campo ante parámetros faltantes, inválidos o incoherentes.
* **Actualización de estado (`PATCH /api/flights/:id/status`):**
  * **Entrada:** `id` (UUID en ruta) y `status` (`FlightStatus` en cuerpo JSON).
  * **Salida (`200 OK`):** `FlightDTO` actualizado tras persistir en PostgreSQL y disparar el evento interno.
  * **Errores:** `400 Bad Request` (UUID o estado fuera de enum) y `404 Not Found` (vuelo inexistente).
* **Evento WebSocket (`flight.status_changed`):**
  * **Sala:** canal global de catálogo `flights:feed` al que el cliente se suscribe al entrar a la vista de vuelos.
  * **Payload:** `flightId`, `status` y `updatedAt` (formato ISO 8601).
* **Tipos congelados en `shared/`:** `TripType`, `FlightStatus`, `FlightDTO`, `FlightSearchResponseDTO`, `UpdateFlightStatusRequest`, constante del evento `flight.status_changed` y su payload tipado.

---

## 6. Identidad Visual, Kit de Marca y Propuesta UX/UI (Frontend)

* **Fuente de verdad del kit de marca:** todos los lineamientos visuales, paleta, logotipos e íconos provienen exclusivamente de `docs/brand/` (consumidos directamente desde esa ruta mediante configuración de Vite, sin duplicar activos manualmente).
* **Paleta oficial de SkySworn (centralizada en tokens de Tailwind y variables CSS; prohibido quemar hexadecimales en componentes):**
  * **Fondo principal:** Marfil (`#FFF8F3`) para una interfaz cálida y limpia.
  * **Acciones primarias y CTAs:** Coral (`#FF572E`) para botones principales (*Buscar vuelos*, *Seleccionar*) y Naranja (`#FF782E`) para estados activos y acentos de navegación.
  * **Acentos suaves:** Durazno (`#FFB078`) para resaltados sutiles, *hover* y estados informativos.
  * **Estados críticos y alertas:** Rojo (`#D92332`) para errores de validación, vuelos cancelados o agotados.
  * **Tipografía:** texto en tono oscuro de alto contraste sobre Marfil.
* **Marca y tono:**
  * Encabezado con el logotipo oficial de SkySworn (ala / trayectoria de vuelo) y presencia sutil del lema *"Every journey, a promise."* en la cabecera o bloque de búsqueda.
  * Uso exclusivo de los íconos oficiales del kit de marca (vuelos, reservas y equipaje) en la barra de búsqueda y tarjetas.
* **Criterios de UX/UI en la vista de búsqueda:**
  * Selector segmentado (*segmented control*) en la parte superior para alternar entre **Solo ida** e **Ida y vuelta**, mostrando u ocultando dinámicamente la fecha de regreso para evitar ruido visual.
  * Selectores de origen y destino con código IATA y ciudad (ej. `BOG — Bogotá`), acompañados de un botón rápido de intercambio (*swap*) para invertir ambos campos en un clic.
  * Selectores de fecha que bloqueen días anteriores a hoy y, en el campo de regreso, bloqueen fechas anteriores a la de ida.
  * Validación *inline* inmediata por campo y deshabilitación del botón de búsqueda mientras falten campos obligatorios o el origen coincida con el destino.
  * Tarjetas de resultados enfocadas en decisión rápida: horario de salida y llegada destacados, duración estimada, número de vuelo, badge semántico de estado, cupos disponibles y precio prominente junto a la acción principal.
  * En **Ida y vuelta**, separación visual clara en dos secciones ("Vuelos de ida" y "Vuelos de vuelta") para facilitar la comparación.
  * Estados de interfaz completos: *skeletons* durante la carga, estado vacío amigable con sugerencia de ajuste si no hay resultados, diseño *responsive* cómodo para demostraciones con dos ventanas lado a lado, y feedback sutil en tiempo real (resaltado breve sobre la tarjeta afectada + notificación tipo *toast* discreta) al recibir `flight.status_changed`.
  * Panel o control discreto de simulación de estado operativo (accesible desde la interfaz) para cambiar el estado de un vuelo durante la sustentación sin depender de herramientas externas.

---

## 7. Seguridad y Validación de Inputs (Prioridad Alta)

* **Defensa en profundidad en el backend (nunca confiar en el cliente):**
  * Activar validación global de DTOs con `whitelist` y `forbidNonWhitelisted` para rechazar cualquier campo extra no contemplado en el contrato.
  * Sanitizar y validar todos los parámetros contra formatos estrictos: `origin` y `destination` con *trim*, conversión a mayúsculas y coincidencia exacta de 3 letras (`A-Z`); `tripType` y `status` restringidos a sus enums; `id` validado estrictamente como UUID v4.
  * Validar fechas reales de calendario en formato estricto `YYYY-MM-DD` (rechazando fechas inexistentes o texto arbitrario) y ejecutar en servidor todas las reglas de coherencia (`origin !== destination`, `departureDate >= hoy`, `returnDate >= departureDate`).
* **Protección contra inyección y abuso:**
  * Ejecutar todas las consultas a PostgreSQL únicamente mediante consultas parametrizadas del ORM; prohibida cualquier concatenación manual de SQL.
  * Configurar límites de tamaño de payload HTTP y *rate limiting* básico en los endpoints de búsqueda y cambio de estado.
  * Restringir CORS explícitamente al origen autorizado del frontend.
  * Evitar cualquier inserción de HTML sin escapar en React para prevenir XSS.
* **Manejo seguro de errores y privacidad:**
  * Centralizar excepciones en un filtro global que devuelva mensajes limpios y códigos HTTP semánticos, sin exponer *stack traces*, consultas SQL ni errores internos de PostgreSQL o Redis.
  * Exponer en `FlightDTO` únicamente atributos públicos del vuelo y el conteo agregado de cupos.

---

## 8. Estructura de Carpetas del Proyecto (Sin Ambigüedades)

* **Raíz del monorepo:**
  * `backend/`: aplicación NestJS.
  * `frontend/`: aplicación React + Vite + TypeScript.
  * `shared/`: paquete compartido de tipos, DTOs y eventos.
  * `docs/`: documentación obligatoria (`architecture.md`, `ia.md`) y subcarpeta `docs/brand/` con el kit de marca de SkySworn.
  * `docker-compose.yml` y `README.md`.
* **Backend (`backend/src/`) — Organizado por módulos de dominio:**
  * `common/`: configuración de variables de entorno, conexión a PostgreSQL, cliente Redis, filtro global de excepciones, pipes de validación estricta y middlewares de seguridad (CORS, rate limiting).
  * `database/`: migraciones y script de *seed* inicial (vuelos de ida/vuelta y asientos).
  * `flights/`: módulo del Objetivo 1 (`flights.controller.ts`, `flights.service.ts`, `flights.repository.ts` y carpeta `dto/`).
  * `seats/`: reservado para Objetivo 2 (incluye `ports/` para `SeatLockPort` y `adapters/` para `RedisSeatLockAdapter`).
  * `bookings/`: reservado para Objetivo 3 (transacción ACID, idempotencia y gestión de `passengers`).
  * `realtime/`: `realtime.gateway.ts` (Socket.io) y listeners del Event Bus interno.
* **Frontend (`frontend/src/`) — Organizado por vistas:**
  * `styles/`: variables CSS con los tokens de SkySworn y configuración base de Tailwind.
  * `components/ui/`: componentes atómicos reutilizables con el kit de marca (botones, inputs con error inline, badges de estado, skeletons y toasts).
  * `components/layout/`: encabezado con logo desde `docs/brand/`, lema, navegación y contenedor principal.
  * `views/flights/`: `FlightsView.tsx` y subcarpeta `components/` (barra de búsqueda con modo de viaje y swap, `FlightCard` y simulador de estado de vuelo).
  * `views/seats/`: reservado para Objetivo 2.
  * `views/dashboard/`: reservado para Objetivo 4.
  * `hooks/`: hooks compartidos (`useFlightSocket.ts`, `useSessionId.ts`).
  * `services/`: cliente HTTP base (`api.client.ts`) y servicios por dominio (`flights.service.ts`).
* **Paquete compartido (`shared/src/`):**
  * `types.ts`: enums y DTOs compartidos.
  * `events.ts`: nombres de eventos Socket.io y sus payloads tipados.
  * `index.ts`: exportaciones centralizadas.

---

## 9. Flujo entre Componentes

1. El usuario elige **Solo ida** o **Ida y vuelta**, diligencia los campos obligatorios en `FlightsView` y dispara `GET /api/flights`.
2. El controlador de `flights` valida y sanitiza los parámetros; el servicio consulta PostgreSQL mediante el índice de búsqueda y cruza con Redis (vía `SeatLockPort`) para calcular `availableSeats`, devolviendo `outbound` e `inbound`.
3. Al producirse un cambio de estado mediante `PATCH /api/flights/:id/status`, el módulo `flights` persiste el cambio en PostgreSQL y emite el evento interno `flight.status_changed` en `@nestjs/event-emitter`.
4. El módulo `realtime` escucha el evento del bus interno y lo difunde por Socket.io a todos los clientes conectados a la sala `flights:feed`.
5. El hook `useFlightSocket` en React recibe el evento, actualiza in-place el vuelo correspondiente dentro de `outbound` o `inbound` y muestra el resaltado visual y el *toast* informativo.

---

## 10. Casos Borde, Pruebas y Definition of Done (DoD)

* **Casos borde a cubrir:**
  * **Reconexión de WebSocket:** al recuperarse de una desconexión breve, el frontend re-consulta automáticamente `GET /api/flights` con los filtros actuales para reconciliar cambios ocurridos durante la caída.
  * **Zona horaria consistente:** evaluar `departureDate` y `returnDate` contra el rango completo de 24 horas en UTC (alineado con el *seed*) para evitar que vuelos nocturnos desaparezcan por desfase horario.
  * **Evento sobre vuelo fuera de pantalla:** ignorar silenciosamente cualquier `flight.status_changed` cuyo `flightId` no exista en los resultados cargados actualmente.
  * **Cambio de modo en formulario:** al cambiar de `ROUND_TRIP` a `ONE_WAY`, limpiar el valor y cualquier error previo de `returnDate`.
* **Pruebas mínimas requeridas:**
  * **Seguridad y validación de inputs:** comprobar rechazo con `400 Bad Request` ante parámetros faltantes, `origin === destination`, códigos IATA inválidos o con caracteres especiales, fechas pasadas o inexistentes, `returnDate < departureDate`, `tripType` o `status` fuera de enum, UUID malformado y propiedades extra no declaradas.
  * **Lógica funcional:** búsqueda exitosa en modo `ONE_WAY` y `ROUND_TRIP` con conteo correcto de `availableSeats`; actualización de estado persistida en PostgreSQL con emisión verificada de `flight.status_changed` y respuesta `404` ante vuelos inexistentes.
  * **Validación en tiempo real:** con dos pestañas abiertas en `FlightsView`, cambiar un vuelo a `DELAYED`, `CANCELLED` y `SOLD_OUT` y verificar actualización instantánea del badge y habilitación/deshabilitación de selección sin recargar la página.
* **Definition of Done (DoD):**
  * Entorno local levantado con Docker (PostgreSQL + Redis) y *seed* cargado sin errores.
  * Estructura de carpetas respetada en `backend/`, `frontend/`, `shared/` y `docs/brand/`.
  * Contratos tipados en `shared/` compartidos sin errores de compilación.
  * Interfaz alineada al kit de marca de SkySworn con búsqueda obligatoria (`ONE_WAY` y `ROUND_TRIP`), UX/UI limpia y sincronización en tiempo real verificada en dos pestañas.
  * Controles de seguridad en inputs implementados y pruebas automatizadas del módulo `flights` pasando en verde.