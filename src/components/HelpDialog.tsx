import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./HelpDialog.module.css";

type HelpDialogProps = {
  title: string;
  children: ReactNode;
  buttonLabel?: string;
};

export function HelpDialog({
  title,
  children,
  buttonLabel,
}: HelpDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const bodyId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    // Keep the native dialog element in sync with React state.
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <>
      <button
        aria-label={buttonLabel ?? `Help for ${title}`}
        className={styles.trigger}
        onClick={() => setOpen(true)}
        type="button"
      >
        ?
      </button>
      <dialog
        aria-describedby={bodyId}
        aria-labelledby={titleId}
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            setOpen(false);
          }
        }}
        onClose={() => setOpen(false)}
        ref={dialogRef}
        className={styles.dialog}
      >
        <div className={styles.card}>
          <div className={styles.header}>
            <h3 id={titleId}>{title}</h3>
            <button
              className={`button secondary ${styles.closeButton}`}
              onClick={() => setOpen(false)}
              type="button"
            >
              Close
            </button>
          </div>
          <div className={styles.body} id={bodyId}>
            {children}
          </div>
        </div>
      </dialog>
    </>
  );
}
