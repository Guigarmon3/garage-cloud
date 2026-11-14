import { useEffect, useRef, useState } from "react";
import type { ChallengeInfo, ImportResponse, Stats } from "@shared/types";
import { ApiError } from "../api";
import { importUrl } from "../lib/importer";
import { formatPrice, looksLikeListingUrl, sourceLabel } from "../lib/format";
import { Icon } from "./Icon";

interface HeroProps {
  compact: boolean;
  prefill: { url: string; id: number } | null;
  stats: Stats | null;
  onImported: (result: ImportResponse) => void;
  onAdvanced: (url: string) => void;
  onChallenge: (challenge: ChallengeInfo, retry: () => void) => void;
}

function detectSourceLabel(url: string): string | null {
  if (/wallapop\.com\//i.test(url)) return sourceLabel("wallapop");
  if (/coches\.net\//i.test(url)) return sourceLabel("cochesnet");
  if (/milanuncios\.com\//i.test(url)) return sourceLabel("milanuncios");
  if (/autoscout24\.es\//i.test(url)) return sourceLabel("autoscout24");
  return null;
}

export function Hero({ compact, prefill, stats, onImported, onAdvanced, onChallenge }: HeroProps) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; hint?: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const detected = detectSourceLabel(url);

  useEffect(() => {
    if (!prefill) return;
    setUrl(prefill.url);
    setError(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  }, [prefill]);

  async function attempt(value: string) {
    setBusy(true);
    setError(null);
    try {
      const result = await importUrl(value);
      setUrl("");
      onImported(result);
    } catch (caught) {
      if (caught instanceof ApiError && caught.challenge) {
        onChallenge(caught.challenge, () => void attempt(value));
        return;
      }
      if (caught instanceof ApiError) {
        setError({ message: caught.message, hint: caught.hint });
      } else {
        setError({ message: "No se ha podido importar el anuncio." });
      }
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = url.trim();
    if (!value) {
      inputRef.current?.focus();
      return;
    }
    if (!looksLikeListingUrl(value)) {
      setError({
        message: "Ese enlace no es de Wallapop, coches.net, Milanuncios o AutoScout24.",
        hint: "Copia la URL completa del anuncio desde la barra del navegador.",
      });
      return;
    }

    await attempt(value);
  }

  const statItems = [
    { label: "Coches guardados", value: stats ? String(stats.total) : "—", icon: "car" as const },
    { label: "Favoritos", value: stats ? String(stats.shortlist) : "—", icon: "heart" as const },
    {
      label: "Precio medio",
      value: stats?.averagePrice ? formatPrice(stats.averagePrice) : "—",
      icon: "wallet" as const,
    },
    {
      label: "Fotos archivadas",
      value: stats ? String(stats.archivedPhotos) : "—",
      icon: "camera" as const,
    },
  ];

  return (
    <section className={`hero ${compact ? "hero--compact" : ""}`}>
      <div className="hero__intro">
        <p className="eyebrow">
          <span className="eyebrow__dot" />
          Garaje personal · 4 fuentes
        </p>
        <h1>
          Tus coches.
          <br />
          <em>Sin ruido.</em>
        </h1>
        <p className="hero__lead">
          Un enlace de Wallapop, coches.net, Milanuncios o AutoScout24. Nosotros sacamos la ficha, la
          descripción y <strong>todas las fotos</strong>.
        </p>

        <div className="hero__stats">
          {statItems.map((item) => (
            <div className="hero-stat" key={item.label}>
              <Icon name={item.icon} size={15} />
              <b>{item.value}</b>
              <span>{item.label}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="import-card">
        <div className="import-card__glow" aria-hidden="true" />
        <div className="import-card__head">
          <span className="mono-label">Guardar un anuncio</span>
          <span className={`import-card__detect ${detected ? "is-ready" : ""}`}>
            <Icon name="link" size={12} />
            {detected ?? "Esperando enlace"}
          </span>
        </div>

        <form className="import-form" onSubmit={submit}>
          <label className="import-form__field">
            <Icon name="search" size={17} />
            <input
              ref={inputRef}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://www.wallapop.com/item/..."
              aria-label="Enlace del anuncio"
              disabled={busy}
            />
          </label>
          <button type="submit" className="btn btn--primary import-form__submit" disabled={busy}>
            {busy ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Analizando
              </>
            ) : (
              <>
                Analizar
                <Icon name="chevron-right" size={16} />
              </>
            )}
          </button>
        </form>

        {error ? (
          <div className="import-error" role="alert">
            <Icon name="alert" size={16} />
            <div>
              <strong>{error.message}</strong>
              {error.hint ? <p>{error.hint}</p> : null}
              <button type="button" className="link-btn" onClick={() => onAdvanced(url)}>
                Tengo problemas · subir la página
              </button>
            </div>
          </div>
        ) : null}

        <div className="import-card__foot">
          <div className="source-pills">
            <span className="source-pill source-pill--wallapop">Wallapop</span>
            <span className="source-pill source-pill--cochesnet">coches.net</span>
            <span className="source-pill source-pill--milanuncios">Milanuncios</span>
            <span className="source-pill source-pill--autoscout24">AutoScout24</span>
          </div>
          <span className="import-card__note">Uso personal · sin spam de peticiones</span>
        </div>
      </div>
    </section>
  );
}
