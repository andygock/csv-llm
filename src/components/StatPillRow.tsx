import type { ReactNode } from "react";
import styles from "./StatPillRow.module.css";

type StatPillRowProps = {
  children: ReactNode;
  title?: string;
};

export function StatPillRow({ children, title }: StatPillRowProps) {
  return (
    <div className={styles.row} title={title}>
      {children}
    </div>
  );
}
