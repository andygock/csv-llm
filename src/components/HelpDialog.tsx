import { useEffect, useId, useRef, useState, type ReactNode } from "react";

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
        className="help-trigger"
        onClick={() => setOpen(true)}
        type="button"
      >
        ?
      </button>
      <dialog
        aria-describedby={bodyId}
        aria-labelledby={titleId}
        className="help-dialog"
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
      >
        <div className="help-dialog-card">
          <div className="help-dialog-header">
            <h3 id={titleId}>{title}</h3>
            <button
              className="button secondary help-dialog-close"
              onClick={() => setOpen(false)}
              type="button"
            >
              Close
            </button>
          </div>
          <div className="help-dialog-body" id={bodyId}>
            {children}
          </div>
        </div>
      </dialog>
    </>
  );
}
