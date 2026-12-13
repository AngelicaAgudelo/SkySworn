# SkySworn — Manual de Identidad de Marca (Brand Guidelines)

> **«Every journey, a promise.»**  
> Versión en español: *Tu próximo destino, más cerca.*

---

## 1. Concepto y Personalidad de Marca

**Concepto central:**  
Cada viaje representa una promesa. **SkySworn** conecta a las personas con sus destinos a través de una experiencia de reserva sencilla, ágil y confiable.

### Pilares de Personalidad

| Atributo | Definición |
| :--- | :--- |
| **Cercana** | Trato humano, claro y sin fricciones. |
| **Optimista** | Inspira entusiasmo por cada destino. |
| **Ágil** | Procesos rápidos desde la búsqueda hasta el vuelo. |
| **Confiable** | Transparencia y respaldo en cada reserva. |

---

## 2. Taglines y Mensajes Clave

- **Tagline principal (EN):** *Every journey, a promise.*
- **Versión en español (tablero visual):** *Tu próximo destino, más cerca.*
- **Opciones alternativas:**
  - *Your journey starts here.*
  - *Committed to every destination.*
  - *Beyond the ordinary.*

### Mensajes de Producto (Acciones Principales)

| Acción | Etiqueta | Propósito |
| :--- | :--- | :--- |
| Consultar vuelos | **Busca vuelos** | Búsqueda rápida de rutas, horarios y tarifas. |
| Reservar vuelos | **Reserva fácil** | Flujo de reserva claro, directo y sin fricciones. |
| Gestionar reservas | **Viaja tranquilo** | Seguimiento, cambios y respaldo en cada viaje. |

---

## 3. Paleta de Colores

La paleta de **SkySworn** evoca la calidez y el optimismo de un atardecer sobre las nubes, equilibrada por una superficie marfil luminosa y texto en carbón de alto contraste.

| Muestra | Nombre | HEX | RGB | Rol | Uso recomendado |
| :---: | :--- | :--- | :--- | :--- | :--- |
| ![#D92332](https://via.placeholder.com/24/D92332/D92332.png) | **Rojo** | `#D92332` | `217, 35, 50` | Primario | Logotipo, encabezados principales y énfasis de marca. |
| ![#FF572E](https://via.placeholder.com/24/FF572E/FF572E.png) | **Coral** | `#FF572E` | `255, 87, 46` | Primario / CTA | Botones principales, estados activos y llamados a la acción. |
| ![#FF782E](https://via.placeholder.com/24/FF782E/FF782E.png) | **Naranja** | `#FF782E` | `255, 120, 46` | Secundario | Degradados de marca, botones secundarios y acentos cálidos. |
| ![#FFB078](https://via.placeholder.com/24/FFB078/FFB078.png) | **Durazno** | `#FFB078` | `255, 176, 120` | Acento suave | Bordes, tarjetas destacadas, badges y detalles visuales. |
| ![#FFF8F3](https://via.placeholder.com/24/FFF8F3/FFF8F3.png) | **Marfil** | `#FFF8F3` | `255, 248, 243` | Fondo | Fondo principal del frontend y superficies editoriales limpias. |
| ![#1F1F24](https://via.placeholder.com/24/1F1F24/1F1F24.png) | **Carbón (soporte)** | `#1F1F24` | `31, 31, 36` | Texto | Textos oscuros de alta legibilidad sobre fondo marfil. |

### Degradado Oficial de Marca

```css
background: linear-gradient(45deg, #D92332 0%, #FF572E 50%, #FF782E 100%);
```

---

## 4. Logotipo y Sistema de Marca

El logotipo de **SkySworn** combina un símbolo de ala / trayectoria ascendente de avión en degradado rojo–coral–naranja junto al nombre tipográfico **SkySworn** (*Sky* en rojo `#D92332` y *Sworn* en coral `#FF572E` / naranja `#FF782E`).

### Variantes Disponibles

| Variante | Archivo | Uso recomendado |
| :--- | :--- | :--- |
| **Logotipo horizontal (color)** | [`logo/logo-horizontal.png`](./logo/logo-horizontal.png) | Cabeceras web, documentos y fondos claros (`#FFF8F3` o `#FFFFFF`). |
| **Isotipo / Emblema (color)** | [`logo/logo-mark.png`](./logo/logo-mark.png) | Espacios reducidos, sellos de marca, marcas de agua y loaders. Sobre fotografía o degradados cálidos se aplica en versión monocromática blanca. |
| **Ícono de aplicación** | [`logo/app-icon.png`](./logo/app-icon.png) | Favicons, PWA, apps móviles y avatares en redes sociales. |

---

## 5. Sistema Tipográfico

Tipografías oficiales disponibles en **Google Fonts**:

```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Poppins:wght@600;700&display=swap" rel="stylesheet">
```

| Nivel | Familia | Peso | Características y uso |
| :--- | :--- | :--- | :--- |
| **Títulos y encabezados** | **Poppins** | `Bold (700)` | Geométrica, moderna y amigable; aporta presencia al nombre de marca y titulares. |
| **Cuerpo de texto e interfaz** | **DM Sans** | `Regular (400)` | Alta legibilidad en pantallas, tablas de horarios, tarifas y formularios de reserva. |

---

## 6. Iconografía y Fotografía

### Iconografía
Íconos lineales minimalistas con trazos limpios en **rojo (`#D92332`)** y detalles en **coral (`#FF572E`)**:

- [`icons/search-flights.png`](./icons/search-flights.png) — **Busca vuelos**
- [`icons/easy-booking.png`](./icons/easy-booking.png) — **Reserva fácil**
- [`icons/travel-calm.png`](./icons/travel-calm.png) — **Viaja tranquilo**

Íconos lineales de interfaz en SVG (viewBox 24 × 24, trazo de 1,75 px con extremos y uniones redondeados, sin relleno). Usan `currentColor`, así que toman el color del texto o del token que se les aplique:

- [`icons/seat.svg`](./icons/seat.svg) — **Asiento** (mapa de cabina)
- [`icons/lock.svg`](./icons/lock.svg) — **Candado** (asiento bloqueado por otro pasajero)
- [`icons/passenger.svg`](./icons/passenger.svg) — **Pasajero** (selector de cantidad de pasajeros)
- [`icons/luggage.svg`](./icons/luggage.svg) — **Equipaje** (uso en la UI diferido a HU3, cuando el equipaje se modele en la reserva)
- [`icons/swap.svg`](./icons/swap.svg) — **Intercambio** (invertir origen y destino)

### Fotografía
Fotografía luminosa de cielos cálidos y atardeceres sobre las nubes desde la ventana o el ala de un avión:

- [`photography/hero-sunset-wing.jpg`](./photography/hero-sunset-wing.jpg) — Imagen hero oficial.

---

## 7. Aplicación al Proyecto Digital

- **Frontend y superficies:** Utilizar **marfil (`#FFF8F3`)** como fondo principal para mantener una experiencia visual limpia, cálida y descansada.
- **Botones y acciones:** Botones principales en **coral (`#FF572E`)** y secundarios o estados `hover` en **naranja (`#FF782E`)**, asegurando jerarquía visual clara.
- **Contraste y lectura:** Textos en **carbón (`#1F1F24`)** sobre marfil (`#FFF8F3`) para garantizar accesibilidad y máxima claridad en precios, fechas y rutas.
- **Acciones principales del producto:** Destacar *Busca vuelos*, *Reserva fácil* y *Viaja tranquilo* con su iconografía lineal oficial.

---

## 8. Lineamientos de Uso (Do / Don't)

| Sí hacer (Do) | Evitar (Don't) |
| :--- | :--- |
| Ubicar el emblema del avión con estela de ala en la cabecera o en una esquina limpia. | Redibujar, distorsionar o cambiar los colores oficiales del logotipo. |
| Mantener superficies amplias en marfil (`#FFF8F3`) y reservar coral/naranja para CTA y acentos. | Saturar las pantallas con paletas frías apagadas o exceso de bloques de texto. |
| Usar fotografía luminosa de cielos cálidos y atardeceres sobre las nubes. | Usar imágenes genéricas de banco que rompan el tono cálido y optimista. |
| Redactar mensajes directos y cercanos centrados en buscar, reservar y gestionar. | Sobrecargar botones o formularios con colores que compitan con el coral principal. |
