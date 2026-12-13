import type { Config } from 'tailwindcss';

/** Colors point to the CSS variables in docs/brand/tokens.css, so components hold no hex values. */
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
          // Soft hover tint for available seats, derived from brand tokens to stay distinct from solid peach locks.
          'peach-soft': 'color-mix(in srgb, var(--sw-peach) 28%, var(--sw-ivory))',
          ivory: 'var(--sw-ivory)',
          charcoal: 'var(--sw-charcoal)',
          white: 'var(--sw-white)',
          muted: 'var(--sw-text-muted)',
          border: 'var(--sw-border-soft)',
          // Disabled neutral for BOOKED seats, derived from the muted text token.
          neutral: 'color-mix(in srgb, var(--sw-text-muted) 22%, var(--sw-white))',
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
        'sw-pill': 'var(--sw-radius-pill)',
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
