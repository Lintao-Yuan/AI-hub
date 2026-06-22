import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  darkMode: "class",
  theme: {
    extend: {
      fontFamily: {
        body: ["'Plus Jakarta Sans'", "system-ui", "sans-serif"],
        mono: ["'JetBrains Mono'", "'SF Mono'", "monospace"],
      },
      colors: {
        page: "var(--bg-page)",
        surface: "var(--bg-surface)",
        muted: "var(--bg-muted)",
        subtle: "var(--bg-subtle)",
        border: "var(--border)",
        "border-accent": "var(--border-accent)",
        "text-primary": "var(--text-0)",
        "text-secondary": "var(--text-1)",
        "text-tertiary": "var(--text-2)",
        "text-faint": "var(--text-3)",
        accent: "var(--accent)",
        "accent-soft": "var(--accent-soft)",
        "accent-hover": "var(--accent-hover)",
        "accent-text": "var(--accent-text)",
      },
      borderRadius: {
        inherit: "inherit",
      },
    },
  },
  plugins: [],
};

export default config;
