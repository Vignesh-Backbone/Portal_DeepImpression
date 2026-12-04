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
          DEFAULT: '#8E51FF',
          hover: '#7F22FE',
          light: '#EDE9FE',
          muted: '#A684FF',
          50: '#F5F3FF',
          100: '#EDE9FE',
          200: '#DDD6FF',
          300: '#C4B4FF',
          400: '#A684FF',
          500: '#8E51FF',
          600: '#7F22FE',
          700: '#7008E7',
          800: '#5D0EC0',
          900: '#4D179A',
          950: '#2F0D68',
        },
        sidebar: {
          bg: '#170B33',
          text: '#C9BFE8',
          active: '#8E51FF',
          hover: '#2A1552',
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
