import { useState } from "react";
import type { CarStatus, Source } from "@shared/types";
import { Icon } from "./Icon";

export interface AdvancedFilters {
  priceMin: string;
  priceMax: string;
  yearMin: string;
  kmMax: string;
  fuel: string;
}

export const EMPTY_FILTERS: AdvancedFilters = {
  priceMin: "",
  priceMax: "",
  yearMin: "",
  kmMax: "",
  fuel: "",
};

interface FiltersProps {
  query: string;
  onQuery: (value: string) => void;
  status: CarStatus | "all";
  onStatus: (value: CarStatus | "all") => void;
  source: Source | "all";
  onSource: (value: Source | "all") => void;
  sort: string;
  onSort: (value: string) => void;
  advanced: AdvancedFilters;
  onAdvanced: (value: AdvancedFilters) => void;
  counts: Record<CarStatus | "all", number>;
  visible: number;
  hasFilters: boolean;
  onReset: () => void;
  searchRef: React.RefObject<HTMLInputElement | null>;
  checking: { done: number; total: number } | null;
  availabilityNote: string | null;
  onCheckAvailability: () => void;
}

const STATUS_TABS: Array<{ value: CarStatus | "all"; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "candidate", label: "Candidatos" },
  { value: "shortlist", label: "Favoritos" },
  { value: "discarded", label: "Descartados" },
  { value: "bought", label: "Comprados" },
];

export function Filters({
  query,
  onQuery,
  status,
  onStatus,
  source,
  onSource,
  sort,
  onSort,
  advanced,
  onAdvanced,
  counts,
  visible,
  hasFilters,
  onReset,
  searchRef,
  checking,
  availabilityNote,
  onCheckAvailability,
}: FiltersProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const advancedActive = Object.values(advanced).some(Boolean);

  return (
    <section className="toolbar" aria-label="Filtros del garaje">
      <div className="toolbar__top">
        <div className="status-tabs" role="tablist" aria-label="Estado">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={status === tab.value}
              className={`status-tab ${status === tab.value ? "is-active" : ""}`}
              onClick={() => onStatus(tab.value)}
            >
              {tab.label}
              <span>{counts[tab.value]}</span>
            </button>
          ))}
        </div>
        <div className="toolbar__aside">
          {availabilityNote ? (
            <span className="toolbar__note" role="status">
              {availabilityNote}
            </span>
          ) : null}
          <button
            type="button"
            className="btn btn--ghost toolbar__check"
            onClick={onCheckAvailability}
            disabled={Boolean(checking)}
            title="Comprueba en cada plataforma si el anuncio sigue a la venta"
          >
            {checking ? <span className="spinner spinner--small" /> : <Icon name="refresh" size={15} />}
            {checking ? `Comprobando ${checking.done}/${checking.total}` : "Comprobar anuncios"}
          </button>
          <span className="toolbar__count">
            {visible} {visible === 1 ? "coche" : "coches"}
          </span>
        </div>
      </div>

      <div className="toolbar__controls">
        <label className="search-field">
          <Icon name="search" size={16} />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            placeholder="Buscar marca, modelo, versión, ciudad…"
            aria-label="Buscar en el garaje"
          />
          {query ? (
            <button type="button" className="search-field__clear" onClick={() => onQuery("")} aria-label="Borrar búsqueda">
              <Icon name="close" size={14} />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
        </label>

        <div className="select-wrap">
          <Icon name="grid" size={14} />
          <select
            value={source}
            onChange={(event) => onSource(event.target.value as Source | "all")}
            aria-label="Filtrar por plataforma"
          >
            <option value="all">Todas las fuentes</option>
            <option value="wallapop">Wallapop</option>
            <option value="cochesnet">coches.net</option>
            <option value="milanuncios">Milanuncios</option>
            <option value="autoscout24">AutoScout24</option>
          </select>
          <Icon name="chevron-down" size={14} />
        </div>

        <div className="select-wrap">
          <Icon name="sliders" size={14} />
          <select value={sort} onChange={(event) => onSort(event.target.value)} aria-label="Ordenar">
            <option value="recent">Más recientes</option>
            <option value="price-asc">Precio: menor primero</option>
            <option value="price-desc">Precio: mayor primero</option>
            <option value="km-asc">Menos kilómetros</option>
            <option value="year-desc">Más nuevos</option>
          </select>
          <Icon name="chevron-down" size={14} />
        </div>

        <button
          type="button"
          className={`btn btn--ghost toolbar__filter ${advancedActive ? "is-active" : ""}`}
          onClick={() => setAdvancedOpen((value) => !value)}
          aria-controls="advanced-filters"
          aria-expanded={advancedOpen}
        >
          <Icon name="sliders" size={15} />
          Filtros
          {advancedActive ? <span className="toolbar__filter-dot" /> : null}
        </button>

        {hasFilters ? (
          <button type="button" className="link-btn toolbar__reset" onClick={onReset}>
            Limpiar
          </button>
        ) : null}
      </div>

      <div className={`advanced-filters ${advancedOpen || advancedActive ? "is-open" : ""}`} id="advanced-filters">
        <label>
          <span>Precio mínimo</span>
          <input
            type="number"
            inputMode="numeric"
            placeholder="0 €"
            value={advanced.priceMin}
            onChange={(event) => onAdvanced({ ...advanced, priceMin: event.target.value })}
          />
        </label>
        <label>
          <span>Precio máximo</span>
          <input
            type="number"
            inputMode="numeric"
            placeholder="Sin límite"
            value={advanced.priceMax}
            onChange={(event) => onAdvanced({ ...advanced, priceMax: event.target.value })}
          />
        </label>
        <label>
          <span>Año desde</span>
          <input
            type="number"
            inputMode="numeric"
            placeholder="2015"
            value={advanced.yearMin}
            onChange={(event) => onAdvanced({ ...advanced, yearMin: event.target.value })}
          />
        </label>
        <label>
          <span>Km máximos</span>
          <input
            type="number"
            inputMode="numeric"
            placeholder="150000"
            value={advanced.kmMax}
            onChange={(event) => onAdvanced({ ...advanced, kmMax: event.target.value })}
          />
        </label>
        <label>
          <span>Combustible</span>
          <select
            value={advanced.fuel}
            onChange={(event) => onAdvanced({ ...advanced, fuel: event.target.value })}
          >
            <option value="">Cualquiera</option>
            <option value="Gasolina">Gasolina</option>
            <option value="Diésel">Diésel</option>
            <option value="Híbrido">Híbrido</option>
            <option value="Eléctrico">Eléctrico</option>
            <option value="GLP">GLP</option>
          </select>
        </label>
        <button type="button" className="link-btn" onClick={() => onAdvanced(EMPTY_FILTERS)}>
          Quitar filtros avanzados
        </button>
      </div>
    </section>
  );
}
