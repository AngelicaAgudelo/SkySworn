# SkySworn — Brand Kit

![SkySworn Logo](./logo/logo-horizontal.png)

> **«Every journey, a promise.»** — *Tu próximo destino, más cerca.*

Este directorio reúne el **Brand Kit oficial de SkySworn**: lineamientos de identidad, design tokens listos para desarrollo, guía visual interactiva y todos los activos gráficos.

---

## Estructura del Brand Kit

```text
docs/brand/
├── README.md                        # Índice y acceso rápido al Brand Kit
├── BRAND_GUIDELINES.md              # Manual completo de identidad de marca
├── brand-kit.html                   # Guía visual interactiva (abrir en navegador)
├── tokens.css                       # Variables CSS (:root) y utilidades listas para UI
├── tokens.json                      # Design tokens estructurados en formato JSON
├── logo/
│   ├── logo-horizontal.png          # Logotipo completo a color (isotipo + wordmark)
│   ├── logo-mark.png                # Emblema / isotipo a color
│   └── app-icon.png                 # Ícono de aplicación a color (cuadrado redondeado)
├── icons/
│   ├── search-flights.png           # Ícono: Busca vuelos
│   ├── easy-booking.png             # Ícono: Reserva fácil
│   ├── travel-calm.png              # Ícono: Viaja tranquilo
│   ├── seat.svg                     # Ícono lineal (currentColor): Asiento
│   ├── lock.svg                     # Ícono lineal (currentColor): Candado / asiento bloqueado
│   ├── passenger.svg                # Ícono lineal (currentColor): Pasajero
│   ├── luggage.svg                  # Ícono lineal (currentColor): Equipaje
│   └── swap.svg                     # Ícono lineal (currentColor): Intercambio / invertir ruta
├── photography/
│   └── hero-sunset-wing.jpg         # Fotografía hero oficial (atardecer sobre nubes)
└── reference/
    ├── brand-direction-p1.jpg       # Documento original de dirección de marca (Pág. 1)
    └── brand-direction-p2.jpg       # Documento original de dirección de marca (Pág. 2)
```

---

## Resumen Rápido

### Paleta Oficial

| Color | HEX | Rol |
| :--- | :--- | :--- |
| **Rojo** | `#D92332` | Primario — logotipo y encabezados |
| **Coral** | `#FF572E` | Primario / CTA — botones principales y estados activos |
| **Naranja** | `#FF782E` | Secundario — degradados, hover y botones secundarios |
| **Durazno** | `#FFB078` | Acento suave — bordes, tarjetas destacadas y badges |
| **Marfil** | `#FFF8F3` | Fondo principal del frontend y superficies limpias |
| **Carbón** | `#1F1F24` | Texto de alta legibilidad sobre marfil |

### Tipografía (Google Fonts)

- **Encabezados y títulos:** `Poppins` (`Bold 700`)
- **Cuerpo e interfaz:** `DM Sans` (`Regular 400`)

### Uso Rápido en Frontend

Importa [`tokens.css`](./tokens.css) en tu hoja de estilos principal o consume [`tokens.json`](./tokens.json) en Tailwind, Style Dictionary o tu sistema de diseño. Para explorar visualmente la paleta, tipografías, logotipos e íconos, abre [`brand-kit.html`](./brand-kit.html) en tu navegador.
