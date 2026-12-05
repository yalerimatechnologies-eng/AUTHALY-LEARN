/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        silver: {
          50: '#F9FAFC',
          100: 'rgb(var(--au-surface) / <alpha-value>)',
          200: '#E4E8F0',
          300: '#CFD6E3',
          400: '#9AA6B8',
        },
        charcoal: {
          800: '#1A1E26',
          900: '#0D1017',
          950: '#06080C',
        },
        electric: {
          blue: 'rgb(var(--au-accent) / <alpha-value>)',
          cyan: 'rgb(var(--au-highlight) / <alpha-value>)',
        },
      },
      borderRadius: {
        '2xl': 'calc(var(--au-radius) * 2 / 3)',
        '3xl': 'var(--au-radius)',
      },
      boxShadow: {
        'glass-3d':
          '0 28px 60px -15px rgba(13, 16, 23, 0.14), 0 12px 24px -8px rgba(13, 16, 23, 0.08), inset 0 1px 1px 0 rgba(255, 255, 255, 0.95), inset 0 -1px 1px 0 rgba(207, 214, 227, 0.5)',
        'btn-black':
          '0 10px 22px -6px rgba(6, 8, 12, 0.45), inset 0 1px 0 0 rgba(255, 255, 255, 0.22)',
      },
    },
  },
  plugins: [],
};
