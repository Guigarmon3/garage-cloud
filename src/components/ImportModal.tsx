import { useEffect, useRef, useState } from "react";
import type { Car, ChallengeInfo, ImportResponse } from "@shared/types";
import { ApiError } from "../api";
import { importHtml, importUrl, refreshFromHtml } from "../lib/importer";
import { looksLikeListingUrl } from "../lib/format";
import { Icon } from "./Icon";

interface ImportModalProps {
  open: boolean;
  initialUrl: string;
  initialManualOpen?: boolean;
  refreshCarId?: string;
  onRefreshed?: (car: Car) => void;
  onClose: () => void;
  onImported: (result: ImportResponse) => void;
  onChallenge: (challenge: ChallengeInfo, retry: () => void) => void;
}

export function ImportModal({
  open,
  initialUrl,
  initialManualOpen = false,
  refreshCarId,
  onRefreshed,
  onClose,
  onImported,
  onChallenge,
}: ImportModalProps) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileHtml, setFileHtml] = useState<string | null>(null);
  const [manualHtml, setManualHtml] = useState("");
  const [manualOpen, setManualOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const detailsRef = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!open) return;
    setUrl(initialUrl);
    setError(null);
    setFileName(null);
    setFileHtml(null);
    setManualHtml("");
    setManualOpen(initialManualOpen);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, initialUrl, initialManualOpen]);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const htmlToImport = fileHtml ?? (manualOpen && manualHtml.trim().length > 500 ? manualHtml : null);

  async function attemptUrl(value: string) {
    setBusy(true);
    setError(null);
    try {
      const result = await importUrl(value);
      onImported(result);
      onClose();
    } catch (caught) {
      if (caught instanceof ApiError && caught.challenge) {
        onChallenge(caught.challenge, () => void attemptUrl(value));
        return;
      }
      if (caught instanceof ApiError) {
        setError({ message: caught.message, hint: caught.hint });
        if (caught.code === "hard_block" || caught.code === "blocked") {
          setManualOpen(true);
          if (detailsRef.current) detailsRef.current.open = true;
        }
      } else setError({ message: "No se ha podido importar el anuncio." });
    } finally {
      setBusy(false);
    }
  }

  async function submitUrl(event: React.FormEvent) {
    event.preventDefault();
    const value = url.trim();
    if (!looksLikeListingUrl(value)) {
      setError({
        message: "Pega el enlace completo del anuncio.",
        hint: "Debe ser de Wallapop, coches.net, Milanuncios o AutoScout24.",
      });
      return;
    }
    await attemptUrl(value);
  }

  async function submitFile(event: React.FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!htmlToImport) {
      setError({ message: "Selecciona primero el archivo HTML guardado." });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (refreshCarId) {
        if (!url.trim()) {
          setError({
            message: "Pega el enlace del anuncio para actualizar la ficha.",
            hint: "Lo tienes en el campo de arriba; se ha rellenado al abrir esta ventana.",
          });
          return;
        }
        const updated = await refreshFromHtml(refreshCarId, url.trim(), htmlToImport);
        onRefreshed?.(updated);
        onClose();
        return;
      }
      const result = await importHtml(url.trim(), htmlToImport);
      onImported(result);
      onClose();
    } catch (caught) {
      if (caught instanceof ApiError) setError({ message: caught.message, hint: caught.hint });
      else setError({ message: "No se ha podido leer el archivo HTML." });
    } finally {
      setBusy(false);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setError({ message: "El archivo es demasiado grande (máximo 20 MB)." });
      return;
    }
    try {
      const text = await file.text();
      setFileName(file.name);
      setFileHtml(text);
      setError(null);
    } catch {
      setError({ message: "No se ha podido leer el archivo." });
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="import-title">
        <div className="modal__head">
          <div>
            <span className="mono-label">Nuevo coche</span>
            <h2 id="import-title">Guardar un anuncio</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
            <Icon name="close" size={19} />
          </button>
        </div>

        <p className="modal__lead">
          Pega el enlace del anuncio. Extraemos los datos, la descripción y descargamos todas las fotos
          para que no se pierdan.
        </p>

        <form className="modal__form" onSubmit={submitUrl}>
          <label className="modal-field">
            <span>Enlace del anuncio</span>
            <div className="modal-field__input">
              <Icon name="link" size={16} />
              <input
                ref={inputRef}
                type="url"
                inputMode="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://www.coches.net/… o https://www.wallapop.com/item/…"
                spellCheck={false}
                autoComplete="off"
              />
            </div>
          </label>

          <div className="modal__sources">
            <span className="source-pill source-pill--wallapop">Wallapop</span>
            <span className="source-pill source-pill--cochesnet">coches.net</span>
            <span className="source-pill source-pill--milanuncios">Milanuncios</span>
            <span className="source-pill source-pill--autoscout24">AutoScout24</span>
          </div>

          {error ? (
            <div className="import-error" role="alert">
              <Icon name="alert" size={16} />
              <div>
                <strong>{error.message}</strong>
                {error.hint ? <p>{error.hint}</p> : null}
              </div>
            </div>
          ) : null}

          <button type="submit" className="btn btn--primary btn--wide" disabled={busy}>
            {busy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Analizando anuncio…
              </>
            ) : (
              <>
                <Icon name="sparkles" size={17} />
                Analizar y guardar
              </>
            )}
          </button>
        </form>

        <div className="modal__divider">
          <span>¿La plataforma bloquea la descarga?</span>
        </div>

        <details
          ref={(element) => {
            detailsRef.current = element;
            if (element && initialManualOpen) element.open = true;
          }}
          className="modal__advanced"
        >
          <summary>
            <Icon name="info" size={15} />
            Tengo problemas · importar desde la página guardada
          </summary>
          <div className="modal__advanced-body">
            <ol className="steps">
              <li>Abre el anuncio en Chrome.</li>
              <li>
                Pulsa <kbd>Ctrl</kbd> + <kbd>S</kbd> y guarda como «Página web, solo HTML».
              </li>
              <li>Sube aquí el archivo. La URL se detecta sola si la dejas vacía.</li>
            </ol>

            <form onSubmit={submitFile}>
              <button
                type="button"
                className={`dropzone ${fileName ? "has-file" : ""}`}
                onClick={() => fileRef.current?.click()}
              >
                <Icon name={fileName ? "check" : "file"} size={22} />
                <span>{fileName ?? "Seleccionar archivo .html"}</span>
                <small>{fileName ? "Archivo listo para importar" : "También puedes arrastrarlo aquí"}</small>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".html,.htm,text/html"
                  hidden
                  onChange={(event) => void onFile(event.target.files?.[0])}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    void onFile(event.dataTransfer.files?.[0]);
                  }}
                />
              </button>

              {!fileName ? (
                <button type="button" className="link-btn" onClick={() => setManualOpen((value) => !value)}>
                  {manualOpen ? "Ocultar pegado manual" : "O pegar el HTML manualmente"}
                </button>
              ) : null}

              {manualOpen && !fileName ? (
                <textarea
                  className="modal__html"
                  value={manualHtml}
                  onChange={(event) => setManualHtml(event.target.value)}
                  placeholder="Pega aquí el código HTML de la página (Ctrl+U → Ctrl+A → Ctrl+C)…"
                  rows={6}
                />
              ) : null}

              <button type="submit" className="btn btn--ghost btn--wide" disabled={busy || !htmlToImport}>
                {busy ? <span className="spinner spinner--small" /> : <Icon name="download" size={16} />}
                {refreshCarId ? "Actualizar desde archivo" : "Importar desde archivo"}
              </button>
            </form>

            {looksLikeListingUrl(url.trim()) ? (
              <a className="link-btn" href={url.trim()} target="_blank" rel="noreferrer noopener">
                <Icon name="external" size={14} />
                Abrir el anuncio para guardarlo
              </a>
            ) : null}
          </div>
        </details>

        <p className="modal__legal">
          <Icon name="shield" size={13} />
          Uso personal. El contenido pertenece a sus plataformas y anunciantes.
        </p>
      </div>
    </div>
  );
}
