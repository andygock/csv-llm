import type { ReactNode } from "react";
import styles from "./StatPill.module.css";

type StatPillProps = {
  label: string;
  value: ReactNode;
  title?: string;
};

export function StatPill({ label, value, title }: StatPillProps) {
  return (
    <span className={styles.pill} title={title}>
      <span className={styles.label}>{label}</span>
      <span className={styles.value}>{value}</span>
    </span>
  );
}
