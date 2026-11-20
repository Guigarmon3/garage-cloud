import type { CarListItem, CarStatus } from "@shared/types";
import { formatKm, formatPrice, relativeDate } from "../lib/format";
import { Icon } from "./Icon";
import { MediaImage } from "./MediaImage";
import { SourceBadge } from "./SourceBadge";

interface CarCardProps {
  car: CarListItem;
  index: number;
  priority?: boolean;
  onOpen: (id: string) => void;
  onToggleShortlist: (car: CarListItem) => void;
}

const STATUS_CHIP: Partial<Record<CarStatus, { label: string; className: string }>> = {
  discarded: { label: "Descartado", className: "card-status card-status--discarded" },
  bought: { label: "Comprado", className: "card-status card-status--bought" },
  shortlist: { label: "Favorito", className: "card-status card-status--shortlist" },
};

export function CarCard({ car, index, priority, onOpen, onToggleShortlist }: CarCardProps) {
  const composed = [car.brand, car.model].filter(Boolean).join(" ");
  const displayTitle = car.title.trim() || composed || "Coche sin título";
  const version = car.version?.trim();
  const subtitle =
    version && !displayTitle.toLowerCase().includes(version.toLowerCase())
      ? version
      : composed && composed !== displayTitle
        ? composed
        : undefined;
  const firstPrice = car.priceHistory?.[0]?.price;
  const drop = firstPrice && car.price && car.price < firstPrice ? firstPrice - car.price : 0;
  const chip = !car.isActive
    ? { label: "Retirado", className: "card-status card-status--retired" }
    : STATUS_CHIP[car.status];
  const isShortlist = car.status === "shortlist";

  return (
    <article
      className={`car-card ${car.isActive ? "" : "car-card--retired"} ${car.topPick ? "car-card--top" : ""}`}
      style={{ animationDelay: `${Math.min(index, 10) * 45}ms` }}
      tabIndex={0}
      role="button"
      aria-label={`Abrir ${displayTitle}`}
      onClick={() => onOpen(car.id)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen(car.id);
        }
      }}
    >
      <div className="car-card__media">
        <MediaImage
          image={car.images[0]}
          width={800}
          sizes="(max-width: 700px) 100vw, (max-width: 1200px) 50vw, 33vw"
          alt={displayTitle}
          priority={priority}
          className="car-card__image"
        />
        <div className="car-card__scrim" />
        <SourceBadge source={car.source} />
        {car.topPick ? (
          <span className="top-pick-badge" title="Mi elección: el mejor de la lista">
            <span className="top-pick-badge__rank">#1</span>
            Mi elección
          </span>
        ) : null}
        {chip ? <span className={chip.className}>{chip.label}</span> : null}
        <button
          type="button"
          className={`icon-btn icon-btn--glass car-card__heart ${isShortlist ? "is-active" : ""}`}
          aria-label={isShortlist ? "Quitar de favoritos" : "Añadir a favoritos"}
          aria-pressed={isShortlist}
          onClick={(event) => {
            event.stopPropagation();
            onToggleShortlist(car);
          }}
        >
          <Icon name={isShortlist ? "heart-filled" : "heart"} size={18} />
        </button>
        <div className="car-card__price">
          {car.price ? formatPrice(car.price) : "Precio a consultar"}
          {drop > 0 ? <span className="car-card__drop">−{formatPrice(drop)}</span> : null}
        </div>
      </div>

      <div className="car-card__body">
        <h3 className="car-card__title">{displayTitle}</h3>
        {subtitle ? <p className="car-card__subtitle">{subtitle}</p> : null}

        <div className="car-card__specs">
          {car.year ? <span>{car.year}</span> : null}
          {car.km !== undefined ? <span>{formatKm(car.km)}</span> : null}
          {car.fuel ? <span>{car.fuel}</span> : null}
          {car.power ? <span>{car.power} CV</span> : null}
        </div>

        {car.topPick && car.topPickWhy ? (
          <p className="car-card__why">{car.topPickWhy}</p>
        ) : null}

        <div className="car-card__footer">
          <span className="car-card__location">
            <Icon name="map-pin" size={13} />
            {car.location ?? "Sin ubicación"}
          </span>
          <span>{relativeDate(car.createdAt)}</span>
        </div>
      </div>
      <span className="car-card__arrow" aria-hidden="true">
        <Icon name="chevron-right" size={18} />
      </span>
    </article>
  );
}
