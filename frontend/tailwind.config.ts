import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/features/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        somar: ["var(--font-somar)", "sans-serif"],
      },
      colors: {
        rased: {
          teal: "#4FBBBD",
          amber: "#FABB33",
          red: "#E84A41",
          blue: "#0996D4",
          navy: "#0a1224",
          panel: "#0f1b35",
        },
      },
    },
  },
  plugins: [],
};

export default config;
