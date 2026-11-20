import { useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { Car } from "@shared/types";
import type { CarPatch } from "../api";
import { Icon, type IconName } from "./Icon";

interface EditCarModalProps {
  car: Car;
  onClose: () => void;
  onSave: (patch: CarPatch) => Promise<string | null>;
}

type SellerType = "unknown" | "private" | "dealer";

interface Draft {
  title: string;
  brand: string;
  model: string;
  version: string;
  year: string;
  price: string;
  km: string;
  fuel: string;
  transmission: string;
  power: string;
  displacement: string;
  doors: string;
  seats: string;
  bodyType: string;
  color: string;
  location: string;
  seller: string;
  sellerType: SellerType;
  description: string;
  topPick: boolean;
  topPickWhy: string;
}

function valueOf(value: string | number | undefined): string {
  return value === undefined || value === null ? "" : String(value);
}

function draftFromCar(car: Car): Draft {
  return {
    title: car.title,
    brand: valueOf(car.brand),
    model: valueOf(car.model),
    version: valueOf(car.version),
    year: valueOf(car.year),
    price: valueOf(car.price),
    km: valueOf(car.km),
    fuel: valueOf(car.fuel),
    transmission: valueOf(car.transmission),
    power: valueOf(car.power),
    displacement: valueOf(car.displacement),
    doors: valueOf(car.doors),
    seats: valueOf(car.seats),
    bodyType: valueOf(car.bodyType),
    color: valueOf(car.color),
    location: valueOf(car.location),
    seller: valueOf(car.seller),
    sellerType: car.sellerType ?? "unknown",
    description: valueOf(car.description),
    topPick: Boolean(car.topPick),
    topPickWhy: valueOf(car.topPickWhy),
  };
}

function clean(value: string, max: number): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

interface FieldProps {
  name: keyof Draft;
  label: string;
  icon: IconName;
  value: string;
  onChange: (name: keyof Draft, value: string) => void;
  wide?: boolean;
  type?: "text" | "number";
  placeholder?: string;
  maxLength?: number;
  min?: number;
  max?: number;
  step?: number;
}

function Field({
  name,
  label,
  icon,
  value,
  onChange,
  wide,
  type = "text",
  placeholder,
  maxLength,
  min,
  max,
  step,
}: FieldProps) {
  return (
    <label className={`modal-field${wide ? " edit-form__wide" : ""}`}>
      <span>{label}</span>
      <div className="modal-field__input">
        <Icon name={icon} size={16} />
        <input
          name={name}
          type={type}
          value={value}
          onChange={(event) => onChange(name, event.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          min={min}
          max={max}
          step={step}
          inputMode={type === "number" ? "numeric" : undefined}
          autoComplete="off"
        />
      </div>
    </label>
  );
}

export function EditCarModal({ car, onClose, onSave }: EditCarModalProps) {
  const [draft, setDraft] = useState<Draft>(() => draftFromCar(car));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    requestAnimationFrame(() => titleRef.current?.focus());
  }, []);

  useEffect(() => {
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
  }, [busy, onClose]);

  function setField(name: keyof Draft, value: string) {
    setDraft((previous) => ({ ...previous, [name]: value }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);

    const problems: string[] = [];
    const title = draft.title.trim();
    if (title.length < 3) {
      problems.push("El título debe tener al menos 3 caracteres.");
    }

    function numeric(
      raw: string,
      label: string,
      min: number,
      max: number,
    ): number | null {
      const value = raw.trim().replace(/\s/g, "").replace(",", ".");
      if (!value) return null;
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
        problems.push(`${label} debe estar entre ${min} y ${max}.`);
        return null;
      }
      return Math.round(parsed);
    }

    const patch: CarPatch = {
      title,
      brand: clean(draft.brand, 80),
      model: clean(draft.model, 80),
      version: clean(draft.version, 160),
      year: numeric(draft.year, "El año", 1900, 2100),
      price: numeric(draft.price, "El precio", 0, 100_000_000),
      km: numeric(draft.km, "Los kilómetros", 0, 3_000_000),
      fuel: clean(draft.fuel, 40),
      transmission: clean(draft.transmission, 40),
      power: numeric(draft.power, "La potencia", 0, 3000),
      displacement: numeric(draft.displacement, "La cilindrada", 0, 20_000),
      doors: numeric(draft.doors, "Las puertas", 0, 9),
      seats: numeric(draft.seats, "Las plazas", 0, 99),
      bodyType: clean(draft.bodyType, 60),
      color: clean(draft.color, 60),
      location: clean(draft.location, 120),
      seller: clean(draft.seller, 120),
      sellerType: draft.sellerType,
      description: clean(draft.description, 8000),
      topPick: draft.topPick,
      topPickWhy: clean(draft.topPickWhy, 4000),
    };

    if (problems.length) {
      setError(problems[0]);
      return;
    }

    setBusy(true);
    try {
      const failure = await onSave(patch);
      if (failure) {
        setError(failure);
        return;
      }
      onClose();
    } catch {
      setError("No se han podido guardar los cambios.");
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="modal edit-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-car-title"
      >
        <div className="modal__head">
          <div>
            <span className="mono-label">Datos del coche</span>
            <h2 id="edit-car-title">Editar coche</h2>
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
          Corrige o completa la ficha a tu gusto. Los cambios se guardan solo en tu garaje y no
          modifican el anuncio original.
        </p>

        <form className="modal__form edit-form" onSubmit={submit} noValidate>
          <div className="edit-form__section">Identificación</div>

          <label className="modal-field edit-form__wide">
            <span>Título</span>
            <div className="modal-field__input">
              <Icon name="tag" size={16} />
              <input
                ref={titleRef}
                name="title"
                value={draft.title}
                onChange={(event) => setField("title", event.target.value)}
                placeholder="Ej.: BMW Serie 3 320d Touring"
                maxLength={300}
                autoComplete="off"
                required
              />
            </div>
          </label>

          <Field
            name="brand"
            label="Marca"
            icon="car"
            value={draft.brand}
            onChange={setField}
            placeholder="Ej.: BMW"
            maxLength={80}
          />
          <Field
            name="model"
            label="Modelo"
            icon="car"
            value={draft.model}
            onChange={setField}
            placeholder="Ej.: Serie 3"
            maxLength={80}
          />
          <Field
            name="version"
            label="Versión"
            icon="sparkles"
            value={draft.version}
            onChange={setField}
            placeholder="Ej.: 320d Touring"
            maxLength={160}
            wide
          />

          <div className="edit-form__section">Precio y uso</div>

          <Field
            name="year"
            label="Año"
            icon="calendar"
            value={draft.year}
            onChange={setField}
            type="number"
            placeholder="Ej.: 2019"
            min={1900}
            max={2100}
            step={1}
          />
          <Field
            name="price"
            label="Precio (€)"
            icon="wallet"
            value={draft.price}
            onChange={setField}
            type="number"
            placeholder="Ej.: 18900"
            min={0}
            max={100_000_000}
            step={1}
          />
          <Field
            name="km"
            label="Kilómetros"
            icon="gauge"
            value={draft.km}
            onChange={setField}
            type="number"
            placeholder="Ej.: 96000"
            min={0}
            max={3_000_000}
            step={1}
          />

          <div className="edit-form__section">Ficha técnica</div>

          <Field
            name="fuel"
            label="Combustible"
            icon="fuel"
            value={draft.fuel}
            onChange={setField}
            placeholder="Ej.: Diésel"
            maxLength={40}
          />
          <Field
            name="transmission"
            label="Cambio"
            icon="gear"
            value={draft.transmission}
            onChange={setField}
            placeholder="Ej.: Manual"
            maxLength={40}
          />
          <Field
            name="power"
            label="Potencia (CV)"
            icon="bolt"
            value={draft.power}
            onChange={setField}
            type="number"
            placeholder="Ej.: 190"
            min={0}
            max={3000}
            step={1}
          />
          <Field
            name="displacement"
            label="Cilindrada (cc)"
            icon="gear"
            value={draft.displacement}
            onChange={setField}
            type="number"
            placeholder="Ej.: 1995"
            min={0}
            max={20_000}
            step={1}
          />
          <Field
            name="doors"
            label="Puertas"
            icon="door"
            value={draft.doors}
            onChange={setField}
            type="number"
            placeholder="Ej.: 5"
            min={0}
            max={9}
            step={1}
          />
          <Field
            name="seats"
            label="Plazas"
            icon="seat"
            value={draft.seats}
            onChange={setField}
            type="number"
            placeholder="Ej.: 5"
            min={0}
            max={99}
            step={1}
          />
          <Field
            name="bodyType"
            label="Carrocería"
            icon="car"
            value={draft.bodyType}
            onChange={setField}
            placeholder="Ej.: Familiar"
            maxLength={60}
          />
          <Field
            name="color"
            label="Color"
            icon="palette"
            value={draft.color}
            onChange={setField}
            placeholder="Ej.: Gris"
            maxLength={60}
          />

          <div className="edit-form__section">Vendedor</div>

          <Field
            name="seller"
            label="Vendedor"
            icon="user"
            value={draft.seller}
            onChange={setField}
            placeholder="Ej.: Automoción Madrid"
            maxLength={120}
          />
          <Field
            name="location"
            label="Ubicación"
            icon="map-pin"
            value={draft.location}
            onChange={setField}
            placeholder="Ej.: Madrid"
            maxLength={120}
          />
          <label className="modal-field edit-form__wide">
            <span>Tipo de vendedor</span>
            <div className="modal-field__input">
              <Icon name="shield" size={16} />
              <select
                name="sellerType"
                value={draft.sellerType}
                onChange={(event) => setField("sellerType", event.target.value)}
              >
                <option value="unknown">Sin especificar</option>
                <option value="private">Particular</option>
                <option value="dealer">Profesional</option>
              </select>
              <Icon name="chevron-down" size={15} />
            </div>
          </label>

          <div className="edit-form__section">Descripción</div>

          <label className="modal-field edit-form__wide">
            <span>Texto de la descripción</span>
            <div className="modal-field__area">
              <textarea
                name="description"
                value={draft.description}
                onChange={(event) => setField("description", event.target.value)}
                placeholder="Equipamiento, estado, mantenimiento, extras…"
                maxLength={8000}
                rows={6}
              />
            </div>
          </label>

          <div className="edit-form__section">Mi elección</div>

          <label className="top-pick-field edit-form__wide">
            <input
              type="checkbox"
              checked={draft.topPick}
              onChange={(event) =>
                setDraft((previous) => ({ ...previous, topPick: event.target.checked }))
              }
            />
            <span>
              <b>Marcar como #1</b>
              <small>Solo hay uno por garaje. Al marcarlo, se quita del resto.</small>
            </span>
          </label>

          <label className="modal-field edit-form__wide">
            <span>Por qué es el #1</span>
            <div className="modal-field__area">
              <textarea
                name="topPickWhy"
                value={draft.topPickWhy}
                onChange={(event) => setField("topPickWhy", event.target.value)}
                placeholder="Ej.: es el que mejor combina precio, kilómetros, interior y distancia."
                maxLength={4000}
                rows={4}
              />
            </div>
          </label>

          {error ? (
            <div className="import-error edit-form__wide" role="alert">
              <Icon name="alert" size={16} />
              <div>
                <strong>{error}</strong>
              </div>
            </div>
          ) : null}

          <div className="edit-form__actions">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={onClose}
              disabled={busy}
            >
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? <span className="spinner spinner--small" /> : <Icon name="check" size={17} />}
              Guardar cambios
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
