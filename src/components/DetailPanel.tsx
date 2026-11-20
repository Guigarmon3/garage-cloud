import { useEffect, useMemo, useRef, useState } from "react";
import type { Car, CarStatus } from "@shared/types";
import { STATUS_LABELS } from "@shared/types";
import type { CarPatch } from "../api";
import {
  formatDate,
  formatKm,
  formatNumber,
  formatPrice,
  relativeDate,
  sourceLabel,
} from "../lib/format";
import { EditCarModal } from "./EditCarModal";
import { Icon, type IconName } from "./Icon";
import { imageProgress, MediaImage } from "./MediaImage";
import { NegotiationModal } from "./NegotiationModal";
import { SourceBadge } from "./SourceBadge";

interface DetailPanelProps {
  car: Car | null;
  loading: boolean;
  onClose: () => void;
  onPatch: (patch: CarPatch) => Promise<string | null>;
  onDelete: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onRetryImages: () => Promise<void>;
}

const STATUS_ORDER: CarStatus[] = ["candidate", "shortlist", "discarded", "bought"];
const STATUS_ICONS: Record<CarStatus, IconName> = {
  candidate: "eye",
  shortlist: "heart",
  discarded: "close",
  bought: "check",
};

function Gallery({
  car,
  onRetryImages,
}: {
  car: Car;
  onRetryImages: () => Promise<void>;
}) {
  const [active, setActive] = useState(0);
  const images = car.images;
  const progress = imageProgress(images);
  const current = images[Math.min(active, Math.max(images.length - 1, 0))];

  useEffect(() => {
    setActive(0);
  }, [car.id]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && /input|textarea|select/i.test(target.tagName)) return;
      if (!images.length) return;
      if (event.key === "ArrowRight") {
        setActive((value) => (value + 1) % images.length);
      } else if (event.key === "ArrowLeft") {
        setActive((value) => (value - 1 + images.length) % images.length);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [images.length]);

  return (
    <div className="gallery">
      <div className="gallery__main">
        <MediaImage
          image={current}
          width={1800}
          sizes="(max-width: 900px) 100vw, 760px"
          alt={`${car.title} — foto ${active + 1}`}
          priority
          className="gallery__image"
        />
        <div className="gallery__scrim" />

        {car.topPick ? (
          <span className="top-pick-badge top-pick-badge--gallery">
            <span className="top-pick-badge__rank">#1</span>
            Mi elección
          </span>
        ) : null}

        {images.length > 1 ? (
          <>
            <button
              type="button"
              className="icon-btn icon-btn--glass gallery__nav gallery__nav--prev"
              onClick={() => setActive((value) => (value - 1 + images.length) % images.length)}
              aria-label="Foto anterior"
            >
              <Icon name="chevron-left" size={19} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn--glass gallery__nav gallery__nav--next"
              onClick={() => setActive((value) => (value + 1) % images.length)}
              aria-label="Foto siguiente"
            >
              <Icon name="chevron-right" size={19} />
            </button>
          </>
        ) : null}

        {images.length ? (
          <span className="gallery__counter">
            {active + 1} / {images.length}
          </span>
        ) : null}

        {car.archiving ? (
          <span className="gallery__archiving">
            <span className="spinner spinner--small" aria-hidden="true" />
            Archivando {progress.ready}/{progress.total}
          </span>
        ) : null}
      </div>

      {images.length > 1 ? (
        <div className="gallery__thumbs" role="tablist" aria-label="Fotos del anuncio">
          {images.map((image, index) => (
            <button
              key={image.id}
              type="button"
              role="tab"
              aria-selected={index === active}
              aria-label={`Ver foto ${index + 1}`}
              className={`gallery__thumb ${index === active ? "is-active" : ""}`}
              onClick={() => setActive(index)}
            >
              <MediaImage image={image} width={400} sizes="80px" alt="" />
              {image.status === "pending" ? <span className="gallery__thumb-pending" /> : null}
            </button>
          ))}
        </div>
      ) : null}

      {progress.failed > 0 && !car.archiving ? (
        <button type="button" className="gallery__retry" onClick={() => void onRetryImages()}>
          <Icon name="refresh" size={14} />
          Reintentar {progress.failed} {progress.failed === 1 ? "foto" : "fotos"}
        </button>
      ) : null}
    </div>
  );
}

function StatusControl({
  car,
  onPatch,
}: {
  car: Car;
  onPatch: (patch: CarPatch) => Promise<string | null>;
}) {
  const [busy, setBusy] = useState<CarStatus | null>(null);

  return (
    <div className="status-choice" role="group" aria-label="Estado del coche">
      {STATUS_ORDER.map((status) => (
        <button
          key={status}
          type="button"
          className={`status-choice__btn ${car.status === status ? "is-active" : ""} ${busy === status ? "is-busy" : ""}`}
          data-status={status}
          aria-pressed={car.status === status}
          disabled={busy !== null}
          onClick={async () => {
            if (car.status === status) return;
            setBusy(status);
            try {
              await onPatch({ status });
            } finally {
              setBusy(null);
            }
          }}
        >
          <Icon name={STATUS_ICONS[status]} size={15} />
          {STATUS_LABELS[status]}
        </button>
      ))}
    </div>
  );
}

function PriceHistory({ car }: { car: Car }) {
  const history = car.priceHistory;
  if (history.length === 0) return null;

  return (
    <div className="price-history">
      {history
        .slice(-4)
        .reverse()
        .map((point, index) => (
          <div className="price-history__row" key={`${point.at}-${index}`}>
            <span>{formatDate(point.at)}</span>
            <b>{formatPrice(point.price)}</b>
          </div>
        ))}
    </div>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function NegotiationStep({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value?: number;
  hint: string;
  tone: "ask" | "offer" | "max";
}) {
  if (value === undefined) return null;
  return (
    <div className={`nego__step nego__step--${tone}`}>
      <span>{label}</span>
      <b>{formatPrice(value)}</b>
      <small>{hint}</small>
    </div>
  );
}

function NegotiationStrip({
  car,
  onEdit,
}: {
  car: Car;
  onEdit: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const floor = car.valFloor;
  const offer = car.negoOffer;
  const max = car.negoMax;
  const pitch = car.negoPitch ?? "";
  const why = car.negoWhy ?? "";
  const hasAnything = Boolean(
    floor || offer || max || car.negoStep || pitch || why || car.valValue || car.valCheck || car.valNote,
  );

  return (
    <section className={`nego ${hasAnything ? "" : "nego--empty"}`} aria-label="Mi precio">
      <div className="nego__head">
        <span className="nego__label">Mi precio</span>
        <button type="button" className="btn btn--ghost nego__edit" onClick={onEdit}>
          <Icon name="pencil" size={14} />
          {hasAnything ? "Editar" : "Añadir precios"}
        </button>
      </div>

      {hasAnything ? (
        <div className="nego__body">
          <div className="nego__chain-wrap">
            <div className="nego__chain">
              <NegotiationStep label="Suelo" value={floor} hint="con lo que abro" tone="ask" />
              {floor && offer ? <span className="nego__arrow">→</span> : null}
              <NegotiationStep label="Pagaría" value={offer} hint="mi objetivo" tone="offer" />
              {offer && max ? <span className="nego__arrow">→</span> : null}
              {!offer && floor && max ? <span className="nego__arrow">→</span> : null}
              <NegotiationStep label="Techo" value={max} hint="mi máximo" tone="max" />
            </div>
            {car.negoStep ? (
              <p className="nego__plan">
                <span aria-hidden="true">↳</span>
                Si dice no, subo a <b>{formatPrice(car.negoStep)}</b> una sola vez
                {floor && car.negoStep > floor
                  ? ` (+${formatPrice(car.negoStep - floor)})`
                  : ""}
                .
              </p>
            ) : null}
          </div>

          <div className="nego__quote">
            {pitch ? (
              <>
                <div className="nego__quote-head">
                  <span>Lo que le diría</span>
                  <button
                    type="button"
                    className="btn btn--ghost nego__copy"
                    onClick={async () => {
                      if (await copyText(pitch)) {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 1500);
                      }
                    }}
                  >
                    {copied ? "Copiado" : "Copiar frase"}
                  </button>
                </div>
                <p className="nego__pitch">{pitch}</p>
              </>
            ) : (
              <p className="muted">Sin frase preparada.</p>
            )}
            {why ? <div className="nego__why">Por qué: {why}</div> : null}
          </div>
        </div>
      ) : (
        <p className="nego__empty-text">
          Todavía no has puesto precio a este coche. Añade tu suelo, lo que pagarías, tu techo y la frase que le
          dirías.
        </p>
      )}
    </section>
  );
}

function ValuationCard({ car, onEdit }: { car: Car; onEdit: () => void }) {
  const value = car.valValue;
  const floor = car.valFloor;
  const target = car.negoOffer;
  const ceiling = car.negoMax;
  const check = car.valCheck;
  const ask = car.price;
  const points = [value, floor, target, ceiling, ask].filter(
    (item): item is number => typeof item === "number",
  );
  const total = target !== undefined && check !== undefined ? target + check : undefined;
  const hasCells = value !== undefined || check !== undefined || total !== undefined;

  if (!hasCells && !car.valNote) return null;

  const lo = points.length ? Math.min(...points) : 0;
  const hi = points.length ? Math.max(...points) : 0;
  const span = hi - lo || 1;
  const pct = (amount?: number) =>
    amount === undefined ? null : Math.min(100, Math.max(0, ((amount - lo) / span) * 100));

  const floorPos = pct(floor);
  const ceilingPos = pct(ceiling);
  const valuePos = pct(value);
  const askPos = pct(ask);
  const over = ask !== undefined && ceiling !== undefined ? ask - ceiling : null;

  return (
    <section className="val" aria-label="Valoración del coche">
      <div className="val__head">
        <span className="val__label">Valoración</span>
        <button type="button" className="btn btn--ghost val__edit" onClick={onEdit}>
          <Icon name="pencil" size={13} />
          Editar
        </button>
      </div>

      {hasCells ? (
        <div className="val__cells">
          {value !== undefined ? (
            <div className="val__cell val__cell--value">
              <span>Valor de mercado</span>
              <b>{formatPrice(value)}</b>
            </div>
          ) : null}
          {check !== undefined ? (
            <div className="val__cell val__cell--check">
              <span>Comprobación</span>
              <b>{formatPrice(check)}</b>
            </div>
          ) : null}
          {total !== undefined ? (
            <div className="val__cell val__cell--total">
              <span>Coste real</span>
              <b>{formatPrice(total)}</b>
              <small>pagaría + chequeo</small>
            </div>
          ) : null}
        </div>
      ) : null}

      {points.length > 1 ? (
        <div className="val__bar" aria-hidden="true">
          {floorPos !== null && ceilingPos !== null ? (
            <span
              className="val__band"
              style={{
                left: `${Math.min(floorPos, ceilingPos)}%`,
                width: `${Math.abs(ceilingPos - floorPos)}%`,
              }}
            />
          ) : null}
          {valuePos !== null ? (
            <span className="val__mark val__mark--value" style={{ left: `${valuePos}%` }} />
          ) : null}
          {askPos !== null ? (
            <span className="val__mark val__mark--ask" style={{ left: `${askPos}%` }} />
          ) : null}
        </div>
      ) : null}

      {points.length > 1 ? (
        <div className="val__legend" aria-hidden="true">
          {floor !== undefined && ceiling !== undefined ? (
            <span>
              <i className="val__key val__key--range" />
              Mi franja
            </span>
          ) : null}
          {value !== undefined ? (
            <span>
              <i className="val__key val__key--value" />
              Valor
            </span>
          ) : null}
          {ask !== undefined ? (
            <span>
              <i className="val__key val__key--ask" />
              Pide
            </span>
          ) : null}
        </div>
      ) : null}

      {over !== null ? (
        <p className={`val__ask ${over > 0 ? "is-over" : "is-under"}`}>
          Pide <b>{formatPrice(ask)}</b>
          {over > 0
            ? ` · ${formatPrice(over)} por encima de tu techo`
            : over === 0
              ? " · justo en tu techo"
              : ` · ${formatPrice(-over)} por debajo de tu techo`}
        </p>
      ) : null}

      {car.valNote ? <p className="val__note">{car.valNote}</p> : null}
    </section>
  );
}

function DetailSkeleton({ onClose }: { onClose: () => void }) {
  return (
    <aside className="detail-modal" aria-busy="true" aria-label="Cargando coche">
      <button type="button" className="icon-btn icon-btn--glass detail-modal__close" onClick={onClose} aria-label="Cerrar">
        <Icon name="close" size={19} />
      </button>
      <div className="dm-media">
        <div className="skeleton dm-skeleton__hero" />
      </div>
      <div className="dm-info">
        <div className="skeleton skeleton-line skeleton-line--sm" />
        <div className="skeleton skeleton-line skeleton-line--xl" />
        <div className="skeleton skeleton-line skeleton-line--md" />
        <div className="skeleton dm-skeleton__grid" />
      </div>
      <div className="nego">
        <div className="skeleton skeleton-line skeleton-line--md" />
      </div>
    </aside>
  );
}

export function DetailPanel({
  car,
  loading,
  onClose,
  onPatch,
  onDelete,
  onRefresh,
  onRetryImages,
}: DetailPanelProps) {
  const [notes, setNotes] = useState("");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [negoEditing, setNegoEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const patchRef = useRef(onPatch);
  const notesDirty = useRef(false);
  patchRef.current = onPatch;

  useEffect(() => {
    notesDirty.current = false;
    setNotes(car?.notes ?? "");
    setSaveState("idle");
    setDescriptionOpen(false);
    setEditing(false);
    setNegoEditing(false);
    setConfirmDelete(false);
  }, [car?.id]);

  useEffect(() => {
    if (!car || !notesDirty.current) return;
    if (notes === (car.notes ?? "")) {
      // El usuario volvió al texto original antes de que saltara el guardado.
      notesDirty.current = false;
      setSaveState("idle");
      return;
    }
    setSaveState("saving");
    const timeout = setTimeout(async () => {
      try {
        const failure = await patchRef.current({ notes });
        notesDirty.current = false;
        setSaveState(failure ? "idle" : "saved");
      } catch {
        setSaveState("idle");
      }
    }, 850);
    return () => clearTimeout(timeout);
  }, [notes, car?.id, car?.notes]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !editing && !negoEditing) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, negoEditing, onClose]);

  const specs = useMemo(() => {
    if (!car) return [];
    const items: Array<{ icon: IconName; label: string; value: string }> = [];
    if (car.year) items.push({ icon: "calendar", label: "Año", value: String(car.year) });
    if (car.km !== undefined) items.push({ icon: "gauge", label: "Kilómetros", value: formatKm(car.km) });
    if (car.transmission) items.push({ icon: "gear", label: "Cambio", value: car.transmission });
    if (car.power) items.push({ icon: "bolt", label: "Potencia", value: `${car.power} CV` });
    if (car.fuel) items.push({ icon: "fuel", label: "Combustible", value: car.fuel });
    if (car.doors) items.push({ icon: "door", label: "Puertas", value: String(car.doors) });
    if (car.seats) items.push({ icon: "seat", label: "Plazas", value: String(car.seats) });
    if (car.bodyType) items.push({ icon: "car", label: "Carrocería", value: car.bodyType });
    return items.slice(0, 8);
  }, [car]);

  if (loading || !car) return <DetailSkeleton onClose={onClose} />;

  const extraAttributes = Object.entries(car.attributes ?? {}).filter(
    ([key, value]) =>
      value !== "" &&
      !["Combustible", "Cambio", "Puertas", "Plazas", "Carrocería", "Color"].includes(key),
  );
  const description = car.description ?? "";
  const isLong = description.length > 650 || description.split("\n").length > 5;
  const isShortlist = car.status === "shortlist";
  const sellerType =
    car.sellerType === "dealer" ? "Profesional" : car.sellerType === "private" ? "Particular" : "Sin especificar";
  const subtitle = [car.brand, car.model, car.version].filter(Boolean).join(" · ") || "Ficha guardada";

  const priceDiff = car.price !== undefined && car.negoMax !== undefined ? car.price - car.negoMax : null;
  const historyDelta = car.priceHistory.length > 1 ? car.price! - car.priceHistory[0].price : null;

  return (
    <aside className="detail-modal" aria-label={`Ficha de ${car.title}`}>
      <button
        type="button"
        className="icon-btn icon-btn--glass detail-modal__close"
        onClick={onClose}
        aria-label="Cerrar ficha"
      >
        <Icon name="close" size={19} />
      </button>

      <div className="dm-media">
        <Gallery car={car} onRetryImages={onRetryImages} />
      </div>

      <div className="dm-info">
        {!car.isActive ? (
          <div className="banner banner--warning">
            <Icon name="alert" size={16} />
            <span>Este anuncio ya no está activo en {sourceLabel(car.source)}. Tus datos y fotos siguen guardados.</span>
          </div>
        ) : null}
        {car.lastError ? (
          <div className="banner banner--error">
            <Icon name="alert" size={16} />
            <span>No se pudo actualizar: {car.lastError}</span>
          </div>
        ) : null}

        <header className="dm-head">
          <div className="dm-meta">
            <SourceBadge source={car.source} />
            <span className="dm-meta__sep">·</span>
            <span>{sellerType}</span>
            <span className="dm-meta__sep">·</span>
            <span>{car.location ?? "Ubicación no indicada"}</span>
            <span className="dm-meta__sep">·</span>
            <span>{relativeDate(car.createdAt)}</span>
            {car.lastCheckedAt ? (
              <>
                <span className="dm-meta__sep">·</span>
                <span>Comprobado {relativeDate(car.lastCheckedAt)}</span>
              </>
            ) : null}
          </div>

          <div className="dm-head__row">
            <div className="dm-head__id">
              <h2>{car.title}</h2>
              <p className="dm-sub">{subtitle}</p>
            </div>
            <div className="dm-price">
              <strong>{formatPrice(car.price)}</strong>
              {priceDiff !== null ? (
                <span className={`dm-price__note ${priceDiff > 0 ? "is-over" : "is-under"}`}>
                  {priceDiff > 0
                    ? `${formatPrice(priceDiff)} sobre tu techo`
                    : priceDiff === 0
                      ? "En tu techo"
                      : `${formatPrice(-priceDiff)} por debajo de tu techo`}
                </span>
              ) : historyDelta !== null ? (
                <span className={historyDelta < 0 ? "price-down" : "price-up"}>
                  {historyDelta < 0 ? "Bajó" : "Subió"} {formatPrice(Math.abs(historyDelta))}
                </span>
              ) : null}
            </div>
          </div>
        </header>

        {confirmDelete ? (
          <div className="dm-confirm">
            <span>¿Eliminar este coche y sus fotos?</span>
            <button type="button" className="btn btn--danger" onClick={() => void onDelete()}>
              Sí, eliminar
            </button>
            <button type="button" className="btn btn--ghost" onClick={() => setConfirmDelete(false)}>
              Cancelar
            </button>
          </div>
        ) : (
          <div className="dm-actions">
            <button type="button" className="btn btn--ghost" onClick={() => setEditing(true)}>
              <Icon name="pencil" size={16} />
              Editar
            </button>
            <button
              type="button"
              className={`btn ${isShortlist ? "btn--accent" : "btn--ghost"}`}
              onClick={() => void onPatch({ status: isShortlist ? "candidate" : "shortlist" })}
            >
              <Icon name={isShortlist ? "heart-filled" : "heart"} size={16} />
              {isShortlist ? "En favoritos" : "Guardar en favoritos"}
            </button>
            <button
              type="button"
              className={`btn ${car.topPick ? "btn--accent" : "btn--ghost"}`}
              onClick={() => void onPatch({ topPick: !car.topPick })}
            >
              <Icon name="sparkles" size={16} />
              {car.topPick ? "Es el #1" : "Marcar como #1"}
            </button>
            <a className="btn btn--ghost" href={car.url} target="_blank" rel="noreferrer noopener">
              <Icon name="external" size={16} />
              Ver anuncio
            </a>
            <button
              type="button"
              className="icon-btn"
              aria-label="Actualizar datos del anuncio"
              disabled={refreshing}
              onClick={async () => {
                setRefreshing(true);
                try {
                  await onRefresh();
                } finally {
                  setRefreshing(false);
                }
              }}
            >
              {refreshing ? <span className="spinner spinner--small" /> : <Icon name="refresh" size={17} />}
            </button>
            <button
              type="button"
              className="icon-btn dm-actions__danger"
              aria-label="Eliminar del garaje"
              onClick={() => setConfirmDelete(true)}
            >
              <Icon name="trash" size={16} />
            </button>
          </div>
        )}

        <StatusControl car={car} onPatch={onPatch} />

        {car.topPick ? (
          <section className="top-pick-why" aria-label="Por qué es el número 1">
            <div className="top-pick-why__head">
              <span className="top-pick-why__rank">#1</span>
              <h3>Por qué es el #1</h3>
              <button
                type="button"
                className="btn btn--ghost top-pick-why__edit"
                onClick={() => setEditing(true)}
              >
                <Icon name="pencil" size={13} />
                Editar motivo
              </button>
            </div>
            {car.topPickWhy ? (
              <p>{car.topPickWhy}</p>
            ) : (
              <p className="muted">
                Todavía no has explicado por qué. Edita el coche y rellena «Por qué es el #1».
              </p>
            )}
          </section>
        ) : null}

        <ValuationCard car={car} onEdit={() => setNegoEditing(true)} />

        {specs.length ? (
          <div className="dm-specs">
            {specs.map((spec) => (
              <div className="dm-spec" key={spec.label}>
                <Icon name={spec.icon} size={15} />
                <div>
                  <span>{spec.label}</span>
                  <b>{spec.value}</b>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        <section className="dm-section">
          <div className="dm-section__head">
            <h3>Descripción del vendedor</h3>
            <span className="mono-tag">Tal cual la publicó</span>
          </div>
          {description ? (
            <>
              <p className={`description ${isLong && !descriptionOpen ? "is-clamped" : ""}`}>{description}</p>
              {isLong ? (
                <button type="button" className="link-btn" onClick={() => setDescriptionOpen((value) => !value)}>
                  {descriptionOpen ? "Leer menos" : "Leer descripción completa →"}
                </button>
              ) : null}
            </>
          ) : (
            <p className="muted">El anuncio no incluye descripción.</p>
          )}
        </section>

        <section className="dm-section dm-section--notes">
          <div className="dm-section__head">
            <h3>Tus notas</h3>
            <span className={`save-state ${saveState}`}>
              {saveState === "saving" ? "Guardando…" : saveState === "saved" ? "Guardado" : "Solo para ti"}
            </span>
          </div>
          <textarea
            className="notes"
            value={notes}
            onChange={(event) => {
              notesDirty.current = true;
              setNotes(event.target.value);
            }}
            placeholder="Ej.: pedir historial de mantenimiento, revisar correa, negociar precio…"
            rows={3}
          />
        </section>

        <details className="dm-more">
          <summary>
            <span>Más datos, vendedor e historial</span>
            <span className="dm-more__hint">
              {extraAttributes.length + (car.priceHistory.length ? 1 : 0) + 2} datos
            </span>
          </summary>
          <div className="dm-more__body">
            <div className="dm-more__seller">
              <div className="seller-card">
                <div className="seller-card__avatar">
                  <Icon name="shield" size={18} />
                </div>
                <div>
                  <b>{car.seller ?? "Anunciante sin nombre público"}</b>
                  <span>
                    <Icon name="map-pin" size={13} />
                    {car.location ?? "Ubicación no indicada"}
                  </span>
                </div>
              </div>
              <div className="seller-meta">
                {car.publishedAt ? (
                  <span>
                    <Icon name="clock" size={13} />
                    Publicado el {formatDate(car.publishedAt)}
                  </span>
                ) : null}
                <span>
                  <Icon name="refresh" size={13} />
                  {car.lastSyncedAt ? `Actualizado ${relativeDate(car.lastSyncedAt)}` : "Sin actualizar"}
                </span>
              </div>
            </div>

            {car.displacement || car.color ? (
              <div className="dm-more__grid">
                {car.displacement ? (
                  <div>
                    <span>Cilindrada</span>
                    <b>{formatNumber(car.displacement)} cc</b>
                  </div>
                ) : null}
                {car.color ? (
                  <div>
                    <span>Color</span>
                    <b>{car.color}</b>
                  </div>
                ) : null}
              </div>
            ) : null}

            {extraAttributes.length ? (
              <div className="dm-more__grid">
                {extraAttributes.map(([key, value]) => (
                  <div key={key}>
                    <span>{key}</span>
                    <b>{String(value)}</b>
                  </div>
                ))}
              </div>
            ) : null}

            <PriceHistory car={car} />
          </div>
        </details>
      </div>

      <NegotiationStrip car={car} onEdit={() => setNegoEditing(true)} />

      {editing ? <EditCarModal car={car} onClose={() => setEditing(false)} onSave={onPatch} /> : null}
      {negoEditing ? (
        <NegotiationModal car={car} onClose={() => setNegoEditing(false)} onSave={onPatch} />
      ) : null}
    </aside>
  );
}
