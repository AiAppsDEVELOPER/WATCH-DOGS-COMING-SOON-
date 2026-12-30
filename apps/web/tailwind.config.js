/** Apex Watch Dogs HUD theme: near-black panels, Apex red, silver. */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#0E1217', 900: '#14191F', 800: '#1B222A', 700: '#26303A', 600: '#34414D' },
        apex: { DEFAULT: '#C8102E', dark: '#9E0C24', light: '#E63950' },
        silver: { DEFAULT: '#C0C0C0', dim: '#8A9199' },
        ok: '#22C55E',
        warn: '#F59E0B'
      },
      fontFamily: {
        hud: ['"Chakra Petch"', 'system-ui', 'sans-serif'],
        body: ['Barlow', 'system-ui', 'sans-serif']
      }
    }
  },
  plugins: []
};
