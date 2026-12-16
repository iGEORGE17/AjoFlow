import type { ReactNode } from "react";
import styles from "./empty-state.module.css";

type EmptyStateProps = {
  icon: ReactNode;
  title: string;
  description: string;
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
  note?: ReactNode;
  compact?: boolean;
};

export default function EmptyState({
  icon,
  title,
  description,
  primaryAction,
  secondaryAction,
  note,
  compact = false,
}: EmptyStateProps) {
  const card = (
    <section className={`${styles.emptyState} ${compact ? styles.compact : ""}`}>
      <span className={styles.icon}>{icon}</span>
      <div className={styles.copy}>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {(primaryAction || secondaryAction) && (
        <div className={styles.actions}>
          {primaryAction}
          {secondaryAction}
        </div>
      )}
      {note && <p className={styles.note}>{note}</p>}
    </section>
  );

  return compact ? card : <EmptyStateStage>{card}</EmptyStateStage>;
}

export function EmptyStateStage({ children }: { children: ReactNode }) {
  return <div className={styles.stage}>{children}</div>;
}
