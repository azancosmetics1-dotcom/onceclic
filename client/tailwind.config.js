/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        oc: {
          midnight: '#080D1B',
          navy: '#111A2D',
          indigo: '#6657F5',
          'indigo-hover': '#5546E8',
          lavender: '#A5B4FC',
          cyan: '#22D3EE',
          cloud: '#F8FAFC',
          muted: '#64748B',
        },
        brand: {
          50: '#EEF2FF',
          100: '#E0E7FF',
          200: '#C7D2FE',
          300: '#A5B4FC',
          400: '#818CF8',
          500: '#6657F5',
          600: '#5546E8',
          700: '#4338CA',
          800: '#3730A3',
          900: '#312E81',
          950: '#080D1B',
        },
        slate: {
          850: '#151f32',
          900: '#111A2D',
          950: '#080D1B',
        },
      },
      boxShadow: {
        'oc-sm': '0 1px 2px 0 rgba(8, 13, 27, 0.05)',
        'oc-card': '0 4px 20px -2px rgba(8, 13, 27, 0.06), 0 1px 3px 0 rgba(8, 13, 27, 0.04)',
        'oc-elevated': '0 20px 45px -12px rgba(8, 13, 27, 0.16)',
        'oc-indigo': '0 10px 25px -5px rgba(102, 87, 245, 0.32)',
      },
    },
  },
  plugins: [],
}
