import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "1rem",
      screens: {
        "2xl": "1280px",
      },
    },
    extend: {
      colors: {
        // Wallick Global Consulting palette. Maroon-led, cream surface.
        // `accent` keeps the previous token alias so existing markup keeps working.
        brand: {
          DEFAULT: "#A52933",
          deep: "#7A1F25",
          soft: "#F2D9DB",
          accent: "#A52933",
        },
        surface: {
          DEFAULT: "#FFFFFF",
          soft: "#FAF7F1",
        },
      },
      fontFamily: {
        sans: [
          "var(--font-inter)",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
        display: [
          "var(--font-playfair)",
          "ui-serif",
          "Georgia",
          "Cambria",
          "serif",
        ],
        serif: [
          "var(--font-playfair)",
          "ui-serif",
          "Georgia",
          "Cambria",
          "serif",
        ],
      },
    },
  },
  plugins: [],
};

export default config;
