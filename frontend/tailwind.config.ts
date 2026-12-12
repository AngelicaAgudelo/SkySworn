import type { Config } from 'tailwindcss';

/**
 * Los colores de Tailwind apuntan a las variables CSS de docs/brand/tokens.css:
 * la paleta vive en un único lugar y en los componentes no hay hexadecimales.
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        sw: {
          red: 'var(--sw-red)',
          coral: 'var(--sw-coral)',
          orange: 'var(--sw-orange)',
          peach: 'var(--sw-peach)',
          ivory: 'var(--sw-ivory)',
          charcoal: 'var(--sw-charcoal)',
          white: 'var(--sw-white)',
          muted: 'var(--sw-text-muted)',
          border: 'var(--sw-border-soft)',
        },
      },
      fontFamily: {
        heading: 'var(--sw-font-heading)',
        body: 'var(--sw-font-body)',
      },
      borderRadius: {
        'sw-sm': 'var(--sw-radius-sm)',
        'sw-md': 'var(--sw-radius-md)',
        'sw-lg': 'var(--sw-radius-lg)',
      },
      boxShadow: {
        'sw-card': 'var(--sw-shadow-card)',
        'sw-cta': 'var(--sw-shadow-cta)',
      },
      backgroundImage: {
        'sw-brand': 'var(--sw-gradient-brand)',
      },
    },
  },
  plugins: [],
} satisfies Config;
