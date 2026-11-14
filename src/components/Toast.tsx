import { useEffect } from "react";
import { Icon, type IconName } from "./Icon";

export type ToastTone = "success" | "error" | "info";

export interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}

const ICONS: Record<ToastTone, IconName> = {
  success: "check",
  error: "alert",
  info: "info",
};

export function Toast({ toast, onClose }: { toast: ToastState | null; onClose: () => void }) {
  useEffect(() => {
    if (!toast) return;
    const timeout = setTimeout(onClose, 4200);
    return () => clearTimeout(timeout);
  }, [toast, onClose]);

  if (!toast) return null;

  return (
    <div className={`toast toast--${toast.tone}`} role="status" aria-live="polite">
      <span className="toast__icon">
        <Icon name={ICONS[toast.tone]} size={16} />
      </span>
      <span>{toast.message}</span>
      <button type="button" onClick={onClose} aria-label="Cerrar aviso">
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
