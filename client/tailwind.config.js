/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        online: '#22c55e',
        offline: '#ef4444',
        unknown: '#9ca3af',
      },
    },
  },
  plugins: [],
};
