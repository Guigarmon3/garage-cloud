import { useEffect, useRef, useState } from "react";
import type { ChallengeInfo } from "@shared/types";
import { ApiError, cancelChallenge, checkChallenge, focusChallenge, getChallenge } from "../api";
import { sourceLabel } from "../lib/format";
import { Icon } from "./Icon";

interface ChallengeModalProps {
  challenge: ChallengeInfo;
  onSolved: (challenge: ChallengeInfo) => void;
  onClose: () => void;
  onRetry?: () => void;
  onManualFallback?: (challenge: ChallengeInfo) => void;
}

const TIMEOUT_MS = 5 * 60_000;
const POLL_MS = 2000;

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function ChallengeModal({
  challenge,
  onSolved,
  onClose,
  onRetry,
  onManualFallback,
}: ChallengeModalProps) {
  const [current, setCurrent] = useState<ChallengeInfo>(challenge);
  const [checking, setChecking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const solvedRef = useRef(false);
  const onSolvedRef = useRef(onSolved);

  useEffect(() => {
    onSolvedRef.current = onSolved;
  }, [onSolved]);

  useEffect(() => {
    setCurrent(challenge);
    solvedRef.current = false;
    setNote(null);
    setNow(Date.now());
  }, [challenge]);

  const status = current.status;

  useEffect(() => {
    if (status !== "pending") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [status]);

  useEffect(() => {
    if (status !== "pending") return;
    let cancelled = false;

    const timer = setInterval(async () => {
      try {
        const response = await getChallenge(current.id);
        if (!cancelled) setCurrent(response.challenge);
      } catch (caught) {
        if (cancelled) return;
        if (caught instanceof ApiError && caught.status === 404) {
          setCurrent((previous) => ({
            ...previous,
            status: "failed",
            message: "La verificación ya no está activa.",
            error: caught.message,
            updatedAt: new Date().toISOString(),
          }));
        }
      }
    }, POLL_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [current.id, status]);

  useEffect(() => {
    if (status !== "solved") return;
    if (solvedRef.current) return;
    solvedRef.current = true;
    const timer = setTimeout(() => onSolvedRef.current(current), 700);
    return () => clearTimeout(timer);
  }, [status, current]);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (status === "pending" && !cancelling) {
        event.preventDefault();
        void handleCancel();
      } else if (status !== "pending") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, cancelling, onClose]);

  const deadline = new Date(current.createdAt).getTime() + TIMEOUT_MS;
  const remainingMs = deadline - now;
  const remaining = formatRemaining(remainingMs);

  async function handleFocus() {
    setNote(null);
    if (current.liveViewUrl) {
      window.open(current.liveViewUrl, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      const { ok } = await focusChallenge(current.id);
      if (!ok) {
        setNote(
          "La ventana ya no está disponible. Si la has cerrado, cancela y vuelve a intentarlo.",
        );
      }
    } catch {
      setNote("No se ha podido abrir la ventana de verificación.");
    }
  }

  async function handleCheck() {
    setChecking(true);
    setNote(null);
    try {
      const response = await checkChallenge(current.id);
      setCurrent(response.challenge);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) {
        setCurrent((previous) => ({
          ...previous,
          status: "failed",
          message: "La verificación ya no está activa.",
          updatedAt: new Date().toISOString(),
        }));
      } else {
        setNote("No se ha podido comprobar la verificación. Espera unos segundos.");
      }
    } finally {
      setChecking(false);
    }
  }

  async function handleCancel() {
    setCancelling(true);
    try {
      await cancelChallenge(current.id);
    } catch {
      // Aunque falle la petición, cerramos la ventana y liberamos el modal.
    } finally {
      setCancelling(false);
      onClose();
    }
  }

  const isPending = status === "pending";
  const isSolved = status === "solved";
  const isFailed = status === "failed";
  const isHardBlock = isFailed && Boolean(current.hardBlock);

  function openListing() {
    window.open(current.url, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="modal-backdrop modal-backdrop--challenge" role="presentation">
      <div
        className={`modal challenge-modal ${isSolved ? "challenge-modal--ok" : ""} ${
          isFailed ? "challenge-modal--error" : ""
        }`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="challenge-title"
      >
        <div className="modal__head">
          <div>
            <span className="mono-label">
              {isSolved
                ? "Verificación superada"
                : isFailed
                  ? isHardBlock
                    ? "Bloqueo de la plataforma"
                    : "Verificación interrumpida"
                  : "Verificación anti-bot"}
            </span>
            <h2 id="challenge-title">
              {isSolved
                ? current.kind === "refresh"
                  ? "Anuncio actualizado"
                  : "Coche guardado"
                : isFailed
                  ? isHardBlock
                    ? "Esta ventana no puede resolverlo"
                    : "No se pudo completar"
                  : "Confirma que eres tú"}
            </h2>
          </div>
          {isPending ? (
            <button
              type="button"
              className="icon-btn"
              onClick={() => void handleCancel()}
              disabled={cancelling}
              aria-label="Cancelar verificación"
            >
              <Icon name="close" size={19} />
            </button>
          ) : (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
              <Icon name="close" size={19} />
            </button>
          )}
        </div>

        <div className="challenge-modal__source">
          <span className={`source-pill source-pill--${current.source}`}>
            {sourceLabel(current.source)}
          </span>
          <span className="challenge-modal__timer">
            <Icon name="clock" size={13} />
            {isPending
              ? remainingMs > 0
                ? `Quedan ${remaining}`
                : "Comprobando…"
              : "Ventana cerrada"}
          </span>
        </div>

        {isSolved ? (
          <div className="challenge-modal__state">
            <span className="challenge-modal__pulse challenge-modal__pulse--ok">
              <Icon name="check" size={26} />
            </span>
            <p>
              {current.kind === "refresh"
                ? "La ficha se ha actualizado con los datos del anuncio."
                : "El anuncio se ha guardado con su descripción y sus fotos."}
            </p>
            <p className="challenge-modal__muted">Abriendo la ficha…</p>
          </div>
        ) : null}

        {isFailed ? (
          <div className="challenge-modal__state">
            <span className="challenge-modal__pulse challenge-modal__pulse--error">
              <Icon name="alert" size={24} />
            </span>
            <p>{current.error ?? current.message}</p>
            <p className="challenge-modal__muted">
              {current.hint ??
                "Puedes reintentarlo o volver a pegar el enlace cuando quieras."}
            </p>
            <div className="challenge-modal__actions">
              {isHardBlock ? (
                <>
                  <button
                    type="button"
                    className="btn btn--primary btn--wide"
                    onClick={openListing}
                  >
                    <Icon name="external" size={16} />
                    Abrir el anuncio en mi navegador
                  </button>
                  {onManualFallback ? (
                    <button
                      type="button"
                      className="btn btn--ghost btn--wide"
                      onClick={() => onManualFallback(current)}
                    >
                      <Icon name="file" size={16} />
                      Importar con el HTML guardado
                    </button>
                  ) : null}
                  <button type="button" className="btn btn--ghost btn--wide" onClick={onClose}>
                    Cerrar
                  </button>
                </>
              ) : (
                <>
                  {onRetry ? (
                    <button type="button" className="btn btn--primary btn--wide" onClick={onRetry}>
                      <Icon name="refresh" size={16} />
                      Reintentar
                    </button>
                  ) : null}
                  <button type="button" className="btn btn--ghost btn--wide" onClick={onClose}>
                    Cerrar
                  </button>
                </>
              )}
            </div>
          </div>
        ) : null}

        {status === "cancelled" ? (
          <div className="challenge-modal__state">
            <p>Has cancelado la verificación. No se ha guardado ningún cambio.</p>
            <button type="button" className="btn btn--ghost btn--wide" onClick={onClose}>
              Cerrar
            </button>
          </div>
        ) : null}

        {isPending ? (
          <>
            {current.liveViewUrl ? (
              <div className="challenge-liveview">
                <iframe
                  src={current.liveViewUrl}
                  title="Verificación remota"
                  allow="clipboard-read; clipboard-write; fullscreen"
                  referrerPolicy="no-referrer"
                />
                <p className="challenge-liveview__note">
                  Si el panel no carga, abre la verificación en una pestaña nueva con el botón de
                  abajo.
                </p>
              </div>
            ) : (
              <div className="challenge-modal__window">
                <span className="challenge-modal__window-icon">
                  <Icon name="external" size={20} />
                </span>
                <div>
                  <strong>Se ha abierto una ventana de verificación.</strong>
                  <p>
                    El captcha aparece <em>ahí</em>, no dentro de esta web.
                  </p>
                </div>
              </div>
            )}

            <ol className="steps challenge-modal__steps">
              <li>Completa la verificación o el captcha que muestre la plataforma.</li>
              <li>No hace falta pulsar nada más: detectamos cuándo desaparece.</li>
              <li>El anuncio se guarda solo al terminar.</li>
            </ol>

            {note ? (
              <div className="import-error" role="alert">
                <Icon name="alert" size={16} />
                <div>
                  <strong>{note}</strong>
                </div>
              </div>
            ) : null}

            <div className="challenge-modal__status" aria-live="polite">
              <span className="spinner spinner--small" aria-hidden="true" />
              <span>Esperando a que desaparezca el captcha…</span>
            </div>

            <div className="challenge-modal__actions">
              <button type="button" className="btn btn--primary btn--wide" onClick={() => void handleFocus()}>
                <Icon name="external" size={16} />
                {current.liveViewUrl ? "Abrir en pestaña nueva" : "Mostrar ventana"}
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--wide"
                onClick={() => void handleCheck()}
                disabled={checking}
              >
                {checking ? <span className="spinner spinner--small" /> : <Icon name="refresh" size={16} />}
                Comprobar ahora
              </button>
            </div>

            <button
              type="button"
              className="link-btn challenge-modal__cancel"
              onClick={() => void handleCancel()}
              disabled={cancelling}
            >
              {cancelling ? "Cancelando…" : "Cancelar verificación"}
            </button>

            <p className="modal__legal">
              <Icon name="shield" size={13} />
              La ventana remota se cierra sola al terminar o a los 5 minutos. No compartimos tus
              datos.
            </p>
          </>
        ) : null}

        {isSolved ? (
          <div className="challenge-modal__actions">
            <button
              type="button"
              className="btn btn--primary btn--wide"
              onClick={() => onSolved(current)}
            >
              <Icon name="check" size={16} />
              Ver ficha
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
