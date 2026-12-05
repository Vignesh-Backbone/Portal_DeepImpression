import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: '#2B246D',
          hover: '#221C57',
          light: '#E6E4F5',
          muted: '#7F77C6',
          50: '#F3F2FA',
          100: '#E6E4F5',
          200: '#CCC8EB',
          300: '#A9A3DC',
          400: '#7F77C6',
          500: '#5A51AE',
          600: '#423A93',
          700: '#352E7E',
          800: '#2B246D',
          900: '#221C57',
          950: '#16123A',
        },
        sidebar: {
          bg: '#16123A',
          text: '#C9C6E6',
          active: '#FAA41A',
          hover: '#2B246D',
        },
        status: {
          present: '#16A34A',
          absent: '#DC2626',
          wfh: '#D97706',
          leave: '#DB2777',
          holiday: '#0891B2',
        },
        priority: {
          p0: '#DC2626',
          p1: '#D97706',
          p2: '#2563EB',
          p3: '#6B7280',
        },
      },
      fontFamily: {
        sans: ['var(--font-geist-sans)'],
      },
    },
  },
  plugins: [],
};

export default config;
