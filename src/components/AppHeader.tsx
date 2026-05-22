import type { ProcessingState, ProcessingStats } from "../types";
import styles from "./AppHeader.module.css";

type AppHeaderProps = {
  processingState: ProcessingState;
  stats: ProcessingStats;
  remaining: number;
  theme: "dark" | "light";
  onToggleTheme: () => void;
};

const stateClassNames: Partial<Record<ProcessingState, string>> = {
  running: styles.stateRunning,
  error: styles.stateError,
  paused: styles.statePaused,
  cancelled: styles.stateCancelled,
};

export function AppHeader({
  processingState,
  stats,
  remaining,
  theme,
  onToggleTheme,
}: AppHeaderProps) {
  const stateClassName = stateClassNames[processingState] ?? "";

  return (
    <header className={styles.root}>
      <div className={styles.titleBlock}>
        <h1 className={styles.title}>Spreadsheet and CSV LLM Processor</h1>
        <p className={styles.description}>
          Local desktop workflow for row-by-row spreadsheet inference through
          any LLM API.
        </p>
      </div>
      <div className={styles.statusStrip}>
        <span className={`pill ${stateClassName}`}>{processingState}</span>
        <span className="pill">total rows {stats.total}</span>
        <span className="pill">processed {stats.processed}</span>
        <span className="pill">remaining {remaining}</span>
        <span className="pill">succeeded {stats.success}</span>
        <span className="pill">failed {stats.failed}</span>
      </div>
      <button
        className={styles.themeToggle}
        type="button"
        aria-label="Toggle theme"
        title="Toggle theme"
        onClick={onToggleTheme}
        aria-pressed={theme === "light"}
      >
        {theme === "dark" ? "Light" : "Dark"}
      </button>
    </header>
  );
}
