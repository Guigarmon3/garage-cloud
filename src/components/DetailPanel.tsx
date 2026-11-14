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
          sizes="(max-width: 900px) 100vw, 620px"
          alt={`${car.title} — foto ${active + 1}`}
          priority
          className="gallery__image"
        />
        <div className="gallery__scrim" />
        <SourceBadge source={car.source} />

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

  const points = history.slice(-14);
  const prices = points.map((point) => point.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = Math.max(max - min, 1);
  const coords = points
    .map((point, index) => {
      const x = points.length === 1 ? 50 : (index / (points.length - 1)) * 100;
      const y = 36 - ((point.price - min) / span) * 28;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const first = history[0].price;
  const last = history.at(-1)!.price;
  const delta = last - first;

  return (
    <section className="detail-section">
      <div className="detail-section__head">
        <h3>Historial de precio</h3>
        <span className={`price-delta ${delta < 0 ? "is-down" : delta > 0 ? "is-up" : ""}`}>
          {delta < 0 ? (
            <>
              <Icon name="trend-down" size={13} /> {formatPrice(Math.abs(delta))} menos
            </>
          ) : delta > 0 ? (
            <>
              <Icon name="trend-up" size={13} /> {formatPrice(delta)} más
            </>
          ) : (
            "Sin cambios"
          )}
        </span>
      </div>
      <div className="price-chart">
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={coords} fill="none" stroke="var(--accent)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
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
    </section>
  );
}

function DetailSkeleton({ onClose }: { onClose: () => void }) {
  return (
    <aside className="detail-panel" aria-busy="true" aria-label="Cargando coche">
      <button type="button" className="icon-btn icon-btn--glass detail-panel__close" onClick={onClose} aria-label="Cerrar">
        <Icon name="close" size={19} />
      </button>
      <div className="skeleton detail-skeleton__hero" />
      <div className="detail-panel__body">
        <div className="skeleton skeleton-line skeleton-line--sm" />
        <div className="skeleton skeleton-line skeleton-line--xl" />
        <div className="skeleton skeleton-line skeleton-line--md" />
        <div className="skeleton detail-skeleton__grid" />
        <div className="skeleton skeleton-line skeleton-line--lg" />
        <div className="skeleton skeleton-line skeleton-line--lg" />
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
      if (event.key === "Escape" && !editing) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing, onClose]);

  const specs = useMemo(() => {
    if (!car) return [];
    const items: Array<{ icon: IconName; label: string; value: string }> = [];
    if (car.year) items.push({ icon: "calendar", label: "Año", value: String(car.year) });
    if (car.km !== undefined) items.push({ icon: "gauge", label: "Kilómetros", value: formatKm(car.km) });
    if (car.fuel) items.push({ icon: "fuel", label: "Combustible", value: car.fuel });
    if (car.transmission) items.push({ icon: "gear", label: "Cambio", value: car.transmission });
    if (car.power) items.push({ icon: "bolt", label: "Potencia", value: `${car.power} CV` });
    if (car.displacement) items.push({ icon: "gear", label: "Cilindrada", value: `${formatNumber(car.displacement)} cc` });
    if (car.doors) items.push({ icon: "door", label: "Puertas", value: String(car.doors) });
    if (car.seats) items.push({ icon: "seat", label: "Plazas", value: String(car.seats) });
    if (car.bodyType) items.push({ icon: "car", label: "Carrocería", value: car.bodyType });
    if (car.color) items.push({ icon: "palette", label: "Color", value: car.color });
    return items;
  }, [car]);

  if (loading || !car) return <DetailSkeleton onClose={onClose} />;

  const extraAttributes = Object.entries(car.attributes ?? {}).filter(
    ([key, value]) =>
      value !== "" &&
      !["Combustible", "Cambio", "Puertas", "Plazas", "Carrocería", "Color"].includes(key),
  );
  const description = car.description ?? "";
  const isLong = description.length > 650;
  const isShortlist = car.status === "shortlist";
  const sellerType =
    car.sellerType === "dealer" ? "Profesional" : car.sellerType === "private" ? "Particular" : "Sin especificar";

  return (
    <aside className="detail-panel" aria-label={`Ficha de ${car.title}`}>
      <button type="button" className="icon-btn icon-btn--glass detail-panel__close" onClick={onClose} aria-label="Cerrar ficha">
        <Icon name="close" size={19} />
      </button>

      <Gallery car={car} onRetryImages={onRetryImages} />

      <div className="detail-panel__body">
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

        <div className="detail-head">
          <div>
            <div className="detail-head__meta">
              <SourceBadge source={car.source} />
              <span>·</span>
              <span>{relativeDate(car.createdAt)}</span>
            </div>
            <h2>{car.title}</h2>
            <p className="detail-head__sub">
              {[car.brand, car.model, car.version].filter(Boolean).join(" · ") || "Ficha guardada"}
            </p>
          </div>
          <div className="detail-head__price">
            <strong>{formatPrice(car.price)}</strong>
            {car.priceHistory && car.priceHistory.length > 1 ? (
              <span className={car.price! < car.priceHistory[0].price ? "price-down" : "price-up"}>
                {car.price! < car.priceHistory[0].price ? "Bajó" : "Subió"}{" "}
                {formatPrice(Math.abs(car.price! - car.priceHistory[0].price))}
              </span>
            ) : null}
          </div>
        </div>

        <div className="detail-actions">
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
        </div>

        <StatusControl car={car} onPatch={onPatch} />

        {specs.length ? (
          <section className="detail-section">
            <div className="detail-section__head">
              <h3>Datos del coche</h3>
              <span className="mono-tag">Extraído del anuncio</span>
            </div>
            <div className="spec-grid">
              {specs.map((spec) => (
                <div className="spec" key={spec.label}>
                  <Icon name={spec.icon} size={17} />
                  <div>
                    <span>{spec.label}</span>
                    <b>{spec.value}</b>
                  </div>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        <section className="detail-section">
          <div className="detail-section__head">
            <h3>Descripción</h3>
            <span className="mono-tag">Tal cual la publicó el vendedor</span>
          </div>
          {description ? (
            <>
              <p className={`description ${isLong && !descriptionOpen ? "is-clamped" : ""}`}>{description}</p>
              {isLong ? (
                <button type="button" className="link-btn" onClick={() => setDescriptionOpen((value) => !value)}>
                  {descriptionOpen ? "Leer menos" : "Leer descripción completa"}
                </button>
              ) : null}
            </>
          ) : (
            <p className="muted">El anuncio no incluye descripción.</p>
          )}
        </section>

        <section className="detail-section">
          <div className="detail-section__head">
            <h3>Vendedor</h3>
            <span className={`seller-type seller-type--${car.sellerType ?? "unknown"}`}>{sellerType}</span>
          </div>
          <div className="seller-card">
            <div className="seller-card__avatar">
              <Icon name="shield" size={20} />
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
        </section>

        <PriceHistory car={car} />

        {extraAttributes.length ? (
          <details className="extra-data">
            <summary>
              <span>Más datos del anuncio</span>
              <span>{extraAttributes.length}</span>
            </summary>
            <div className="extra-data__grid">
              {extraAttributes.map(([key, value]) => (
                <div key={key}>
                  <span>{key}</span>
                  <b>{String(value)}</b>
                </div>
              ))}
            </div>
          </details>
        ) : null}

        <section className="detail-section">
          <div className="detail-section__head">
            <h3>Notas personales</h3>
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
            rows={4}
          />
        </section>

        <div className="detail-delete">
          {confirmDelete ? (
            <div className="detail-delete__confirm">
              <span>¿Eliminar este coche y sus fotos?</span>
              <button type="button" className="btn btn--danger" onClick={() => void onDelete()}>
                Sí, eliminar
              </button>
              <button type="button" className="btn btn--ghost" onClick={() => setConfirmDelete(false)}>
                Cancelar
              </button>
            </div>
          ) : (
            <button type="button" className="link-btn link-btn--danger" onClick={() => setConfirmDelete(true)}>
              <Icon name="trash" size={14} />
              Eliminar del garaje
            </button>
          )}
        </div>
      </div>

      {editing ? (
        <EditCarModal car={car} onClose={() => setEditing(false)} onSave={onPatch} />
      ) : null}
    </aside>
  );
}
