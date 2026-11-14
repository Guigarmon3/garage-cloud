import { useEffect, useRef, useState } from "react";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordProblem,
} from "@shared/password";
import { ApiError, changePassword, logoutAll } from "../api";
import { Icon } from "./Icon";

interface SecurityModalProps {
  open: boolean;
  onClose: () => void;
  onLoggedOut: () => void;
}

export function SecurityModal({ open, onClose, onLoggedOut }: SecurityModalProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const currentRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
    setSuccess(null);
    setBusy(false);
    requestAnimationFrame(() => currentRef.current?.focus());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, busy, onClose]);

  if (!open) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setSuccess(null);

    if (!currentPassword) {
      setError("Escribe tu contraseña actual.");
      return;
    }
    const issue = passwordProblem(newPassword);
    if (issue) {
      setError(issue);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Las dos contraseñas nuevas no coinciden.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("La nueva contraseña debe ser distinta de la actual.");
      return;
    }

    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSuccess("Contraseña actualizada. Se han cerrado las demás sesiones.");
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(caught.message);
        if (caught.status === 401) {
          onLoggedOut();
          onClose();
        }
      } else {
        setError("No se ha podido cambiar la contraseña.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function closeEverything() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await logoutAll();
      onLoggedOut();
      onClose();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : "No se han podido cerrar las sesiones.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="modal security-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="security-title"
      >
        <div className="modal__head">
          <div>
            <span className="mono-label">Tu cuenta</span>
            <h2 id="security-title">Seguridad</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Cerrar"
            disabled={busy}
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <p className="modal__lead">
          Cambia la contraseña cuando quieras. Se guarda con PBKDF2 y nunca en texto plano.
          Al cambiarla se cierran las sesiones de los demás dispositivos.
        </p>

        <form className="modal__form" onSubmit={submit}>
          <label className="modal-field">
            <span>Contraseña actual</span>
            <div className="modal-field__input">
              <Icon name="key" size={16} />
              <input
                ref={currentRef}
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                placeholder="Tu contraseña actual"
                autoComplete="current-password"
                maxLength={PASSWORD_MAX_LENGTH}
              />
            </div>
          </label>

          <label className="modal-field">
            <span>Nueva contraseña</span>
            <div className="modal-field__input">
              <Icon name="shield" size={16} />
              <input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres`}
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                maxLength={PASSWORD_MAX_LENGTH}
              />
            </div>
          </label>

          <label className="modal-field">
            <span>Repite la nueva contraseña</span>
            <div className="modal-field__input">
              <Icon name="check" size={16} />
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Otra vez"
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                maxLength={PASSWORD_MAX_LENGTH}
              />
            </div>
          </label>

          {error ? (
            <div className="import-error" role="alert">
              <Icon name="alert" size={16} />
              <div>
                <strong>{error}</strong>
              </div>
            </div>
          ) : null}

          {success ? (
            <div className="security-modal__success" role="status">
              <Icon name="check" size={16} />
              <span>{success}</span>
            </div>
          ) : null}

          <button
            type="submit"
            className="btn btn--primary btn--wide"
            disabled={busy || !currentPassword || !newPassword || !confirmPassword}
          >
            {busy ? <span className="spinner spinner--small" /> : <Icon name="shield" size={17} />}
            Guardar contraseña
          </button>
        </form>

        <div className="modal__divider">Sesiones</div>
        <div className="security-modal__sessions">
          <p>
            Si crees que alguien ha entrado en tu cuenta, cierra todas las sesiones. Tendrás que
            volver a iniciar sesión en este y en cualquier otro dispositivo.
          </p>
          <button
            type="button"
            className="btn btn--ghost btn--wide security-modal__danger"
            onClick={closeEverything}
            disabled={busy}
          >
            <Icon name="logout" size={16} />
            Cerrar todas las sesiones
          </button>
        </div>
      </div>
    </div>
  );
}
