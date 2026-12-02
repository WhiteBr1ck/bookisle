function radixScale(name) {
  const scale = {};
  for (let i = 1; i <= 12; i += 1) {
    scale[i] = `var(--${name}-${i})`;
  }
  return scale;
}

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      overlay: 'var(--overlay-scrim)',
      canvas: 'var(--surface-canvas)',
      card: 'var(--surface-card)',
      rail: 'var(--surface-rail)',
      well: 'var(--surface-well)',
      gray: radixScale('gray'),
      jade: radixScale('jade'),
      crimson: radixScale('crimson'),
      amber: radixScale('amber'),
    },
    fontSize: {
      xs: ['12px', { lineHeight: '16px' }],
      base: ['14px', { lineHeight: '20px' }],
      title: ['20px', { lineHeight: '28px' }],
    },
    borderWidth: {
      DEFAULT: '0.5px',
      0: '0px',
      '0.5': '0.5px',
      1: '1px',
      2: '2px',
    },
    extend: {
      fontFamily: {
        sans: [
          'Inter',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei UI"',
          '"Microsoft YaHei"',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'sans-serif',
        ],
      },
      boxShadow: {
        none: 'none',
        card: 'var(--shadow-card)',
        floating: 'var(--shadow-floating)',
      },
    },
  },
  plugins: [],
};
