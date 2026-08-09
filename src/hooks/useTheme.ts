import { useCallback, useEffect, useState } from "react";

export type AppTheme = "dark" | "light";

const loadTheme = (): AppTheme => {
  try {
    const saved = localStorage.getItem("theme");
    return saved === "light" || saved === "dark" ? saved : "dark";
  } catch {
    return "dark";
  }
};

/** Own browser theme persistence independently from inference execution. */
export function useTheme() {
  const [theme, setTheme] = useState<AppTheme>(loadTheme);

  useEffect(() => {
    try {
      document.documentElement.setAttribute("data-theme", theme);
      localStorage.setItem("theme", theme);
    } catch {
      // Restricted storage should not prevent theme changes in this page.
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((current) => (current === "dark" ? "light" : "dark"));
  }, []);

  return { theme, toggleTheme };
}
