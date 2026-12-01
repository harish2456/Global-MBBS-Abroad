/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    './*.html',
    './js/**/*.js',
    './api/gone.js'
  ],
  theme: {
    extend: {
      colors: {
        teal: {
          700: '#155a6c',
          800: '#0c4a5b',
          850: '#093c4a',
          900: '#062d38',
          950: '#041f27'
        },
        navy: {
          800: '#0f274a',
          900: '#0a1d37',
          950: '#051124'
        },
        sky: {
          400: '#38bdf8',
          500: '#0ea5e9',
          600: '#0284c7',
          700: '#0369a1'
        },
        amber: {
          400: '#fbbf24',
          500: '#f59e0b',
          600: '#d97706'
        },
        accent: {
          gold: '#f59e0b',
          amber: '#d97706',
          lightBlue: '#e6f4f8',
          badge: '#043440'
        }
      },
      fontFamily: {
        sans: ['Inter', 'sans-serif'],
        heading: ['Montserrat', 'sans-serif'],
        body: ['Inter', 'sans-serif']
      }
    }
  },
  plugins: []
};
