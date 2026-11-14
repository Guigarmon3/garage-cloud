import { useEffect, useRef, useState } from "react";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordProblem,
} from "@shared/password";
import type { SessionUser } from "@shared/types";
import { ApiError, login, register } from "../api";
import { Icon } from "./Icon";

interface LoginProps {
  onSuccess: (user: SessionUser) => void;
}

type Mode = "login" | "register";

export function Login({ onSuccess }: LoginProps) {
  const [mode, setMode] = useState<Mode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    emailRef.current?.focus();
  }, [mode]);

  function switchMode(next: Mode) {
    if (busy || next === mode) return;
    setMode(next);
    setError(null);
    setPassword("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!email.trim() || !password) {
      setError("Escribe tu correo y tu contraseña.");
      return;
    }
    if (mode === "register" && !name.trim()) {
      setError("Escribe tu nombre para crear la cuenta.");
      return;
    }
    if (mode === "register") {
      const issue = passwordProblem(password, { email, name });
      if (issue) {
        setError(issue);
        return;
      }
    }

    setBusy(true);
    setError(null);
    try {
      const response =
        mode === "login"
          ? await login(email.trim(), password)
          : await register({
              name: name.trim(),
              email: email.trim(),
              password,
            });
      if (!response.user) throw new ApiError("No se ha podido iniciar la sesión.");
      onSuccess(response.user);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "No se ha podido completar el acceso.",
      );
      setPassword("");
      emailRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <span className="login-card__mark">
          <Icon name="car" size={22} />
        </span>
        <span className="mono-label">Garage privado</span>
        <h1>
          Tus coches,
          <br />
          <em>en un solo sitio.</em>
        </h1>
        <p className="login-card__lead">
          Wallapop, coches.net, Milanuncios y AutoScout24. Guarda el anuncio, su historial de precio y
          todas sus fotos antes de que desaparezca.
        </p>

        <div className="login-tabs" role="tablist" aria-label="Acceso">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={mode === "login" ? "is-active" : ""}
            onClick={() => switchMode("login")}
          >
            Entrar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            className={mode === "register" ? "is-active" : ""}
            onClick={() => switchMode("register")}
          >
            Crear cuenta
          </button>
        </div>

        <form className="login-form" onSubmit={submit}>
          {mode === "register" ? (
            <label className="modal-field">
              <span>Nombre</span>
              <div className="modal-field__input">
                <Icon name="user" size={16} />
                <input
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Cómo quieres que te llamemos"
                  autoComplete="name"
                  maxLength={60}
                  spellCheck={false}
                />
              </div>
            </label>
          ) : null}

          <label className="modal-field">
            <span>Correo</span>
            <div className="modal-field__input">
              <Icon name="mail" size={16} />
              <input
                ref={emailRef}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="tu@correo.com"
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                spellCheck={false}
              />
            </div>
          </label>

          <label className="modal-field">
            <span>Contraseña</span>
            <div className="modal-field__input">
              <Icon name="key" size={16} />
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={
                  mode === "register"
                    ? `Mínimo ${PASSWORD_MIN_LENGTH} caracteres`
                    : "Tu contraseña"
                }
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                minLength={mode === "register" ? PASSWORD_MIN_LENGTH : undefined}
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

          <button
            type="submit"
            className="btn btn--primary btn--wide"
            disabled={busy || !email.trim() || !password}
          >
            {busy ? (
              <span className="spinner spinner--small" />
            ) : (
              <Icon name={mode === "login" ? "check" : "user"} size={17} />
            )}
            {mode === "login" ? "Entrar" : "Crear mi cuenta"}
          </button>
        </form>

        <p className="login-card__legal">
          <Icon name="shield" size={13} />
          {mode === "login"
            ? "Tu garaje es privado. La sesión se cierra tras 7 días sin uso (máximo 30)."
            : "Tu correo no se comparte. La sesión se cierra tras 7 días sin uso (máximo 30)."}
        </p>
      </div>

      <div className="login-aside" aria-hidden="true">
        <div className="login-aside__row">
          <span className="source-pill source-pill--wallapop">Wallapop</span>
          <span className="source-pill source-pill--cochesnet">coches.net</span>
          <span className="source-pill source-pill--milanuncios">Milanuncios</span>
          <span className="source-pill source-pill--autoscout24">AutoScout24</span>
        </div>
        <p>
          Cada cuenta tiene su propio garaje.
          <br />
          Nadie más puede ver tus coches, tus fotos ni tus datos.
        </p>
      </div>
    </div>
  );
}
