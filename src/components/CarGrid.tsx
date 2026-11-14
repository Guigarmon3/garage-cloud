import type { CarListItem } from "@shared/types";
import { CarCard } from "./CarCard";
import { Icon } from "./Icon";

interface CarGridProps {
  cars: CarListItem[];
  loading: boolean;
  hasFilters: boolean;
  onOpen: (id: string) => void;
  onToggleShortlist: (car: CarListItem) => void;
  onImport: () => void;
  onResetFilters: () => void;
}

function SkeletonCard() {
  return (
    <div className="car-card car-card--skeleton" aria-hidden="true">
      <div className="skeleton car-card__skeleton-media" />
      <div className="car-card__body">
        <div className="skeleton skeleton-line skeleton-line--lg" />
        <div className="skeleton skeleton-line skeleton-line--sm" />
        <div className="skeleton skeleton-line skeleton-line--md" />
      </div>
    </div>
  );
}

export function CarGrid({
  cars,
  loading,
  hasFilters,
  onOpen,
  onToggleShortlist,
  onImport,
  onResetFilters,
}: CarGridProps) {
  if (loading) {
    return (
      <div className="car-grid" aria-busy="true" aria-label="Cargando garaje">
        {Array.from({ length: 6 }, (_, index) => (
          <SkeletonCard key={index} />
        ))}
      </div>
    );
  }

  if (!cars.length) {
    return (
      <div className="empty-state">
        <div className="empty-state__icon">
          <Icon name={hasFilters ? "search" : "car"} size={34} />
        </div>
        <h2>{hasFilters ? "Nada por aquí" : "Tu garaje está vacío"}</h2>
        <p>
          {hasFilters
            ? "No hay coches que encajen con estos filtros. Prueba a quitar alguno."
            : "Pega el enlace de un anuncio y guardaremos la ficha, la descripción y todas las fotos."}
        </p>
        <div className="empty-state__actions">
          {hasFilters ? (
            <button type="button" className="btn btn--ghost" onClick={onResetFilters}>
              Quitar filtros
            </button>
          ) : (
            <button type="button" className="btn btn--primary" onClick={onImport}>
              <Icon name="plus" size={17} />
              Guardar primer coche
            </button>
          )}
        </div>
        {!hasFilters ? (
          <div className="empty-state__sources">
            <span>Wallapop</span>
            <span>coches.net</span>
            <span>Milanuncios</span>
            <span>AutoScout24</span>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="car-grid">
      {cars.map((car, index) => (
        <CarCard
          key={car.id}
          car={car}
          index={index}
          priority={index < 3}
          onOpen={onOpen}
          onToggleShortlist={onToggleShortlist}
        />
      ))}
    </div>
  );
}
