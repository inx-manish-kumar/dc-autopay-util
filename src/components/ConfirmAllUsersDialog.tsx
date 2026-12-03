"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";

interface ConfirmAllUsersDialogProps {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmAllUsersDialog({
  open,
  onConfirm,
  onCancel,
}: ConfirmAllUsersDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.returnValue = "";
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function handleClose() {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const choice = dialog.returnValue;
    dialog.returnValue = "";
    if (choice === "confirm") {
      onConfirm();
    } else {
      onCancel();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="confirm-clear-all-title"
      onClose={handleClose}
      className="m-auto w-[min(92vw,28rem)] rounded-xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl"
    >
      <form method="dialog" className="p-6">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2
              id="confirm-clear-all-title"
              className="text-base font-semibold text-slate-900"
            >
              Clear AUTO_RECHARGE logs for all users?
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              This sends an empty filter <code>{"{}"}</code> to{" "}
              <code>/api/v3/taskRunner/clearAutoRechargeLogs</code> and deletes{" "}
              <code>AUTO_RECHARGE</code> records across every user in the
              target non-production database.
            </p>
            <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <code>MANDATE_SETUP</code>, <code>MANDATE_UPDATE</code>, and{" "}
              <code>MANDATE_CANCELLED</code> records will be preserved.
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          <button
            type="submit"
            value="cancel"
            autoFocus
            className="min-h-10 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            value="confirm"
            className="min-h-10 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700"
          >
            Yes, Clear All Users
          </button>
        </div>
      </form>
    </dialog>
  );
}
