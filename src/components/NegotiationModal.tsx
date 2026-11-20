import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { Car } from "@shared/types";
import type { CarPatch } from "../api";
import { formatPrice } from "../lib/format";
import { Icon } from "./Icon";

interface NegotiationModalProps {
  car: Car;
  onClose: () => void;
  onSave: (patch: CarPatch) => Promise<string | null>;
}

interface Draft {
  value: string;
  check: string;
  note: string;
  floor: string;
  step: string;
  offer: string;
  max: string;
  ask: string;
  pitch: string;
  why: string;
}

function valueOf(value: number | undefined): string {
  return value === undefined ? "" : String(value);
}

function previewPrice(raw: string): string {
  const cleaned = raw.trim().replace(/\s/g, "");
  if (!cleaned) return "—";
  const normalized = cleaned.includes(",")
    ? cleaned.replace(/\./g, "").replace(",", ".")
    : cleaned;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? formatPrice(parsed) : "—";
}

function draftFromCar(car: Car): Draft {
  return {
    value: valueOf(car.valValue),
    check: valueOf(car.valCheck),
    note: car.valNote ?? "",
    floor: valueOf(car.valFloor),
    step: valueOf(car.negoStep),
    offer: valueOf(car.negoOffer),
    max: valueOf(car.negoMax),
    ask: valueOf(car.negoAsk),
    pitch: car.negoPitch ?? "",
    why: car.negoWhy ?? "",
  };
}

function NumberField({
  name,
  label,
  hint,
  value,
  onChange,
  placeholder,
}: {
  name: keyof Draft;
  label: string;
  hint: string;
  value: string;
  onChange: (name: keyof Draft, value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="modal-field nego-form__money">
      <span>{label}</span>
      <div className="modal-field__input">
        <Icon name="wallet" size={16} />
        <input
          name={name}
          type="number"
          inputMode="numeric"
          min={0}
          max={100_000_000}
          step={50}
          value={value}
          onChange={(event) => onChange(name, event.target.value)}
          placeholder={placeholder}
          autoComplete="off"
        />
        <span className="nego-form__unit">€</span>
      </div>
      <small className="nego-form__hint">{hint}</small>
    </label>
  );
}

function TextAreaField({
  name,
  label,
  hint,
  value,
  onChange,
  placeholder,
  maxLength,
  rows,
}: {
  name: keyof Draft;
  label: string;
  hint: string;
  value: string;
  onChange: (name: keyof Draft, value: string) => void;
  placeholder: string;
  maxLength: number;
  rows: number;
}) {
  return (
    <label className="modal-field edit-form__wide">
      <span>
        {label} <em className="nego-form__optional">{hint}</em>
      </span>
      <div className="modal-field__area">
        <textarea
          name={name}
          value={value}
          onChange={(event) => onChange(name, event.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          rows={rows}
        />
      </div>
    </label>
  );
}

export function NegotiationModal({ car, onClose, onSave }: NegotiationModalProps) {
  const [draft, setDraft] = useState<Draft>(() => draftFromCar(car));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  function parseMoney(raw: string, label: string, problems: string[]): number | null {
    const cleaned = raw.trim().replace(/\s/g, "");
    if (!cleaned) return null;
    const value = cleaned.includes(",") ? cleaned.replace(/\./g, "").replace(",", ".") : cleaned;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100_000_000) {
      problems.push(`${label} no es un importe válido.`);
      return null;
    }
    return Math.round(parsed);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);

    const problems: string[] = [];
    const value = parseMoney(draft.value, "El valor de mercado", problems);
    const check = parseMoney(draft.check, "La comprobación", problems);
    const ask = parseMoney(draft.ask, "El precio que pide", problems);
    const floor = parseMoney(draft.floor, "El suelo", problems);
    const step = parseMoney(draft.step, "La segunda oferta", problems);
    const offer = parseMoney(draft.offer, "Tu oferta", problems);
    const max = parseMoney(draft.max, "Tu precio máximo", problems);
    if (problems.length) {
      setError(problems[0]);
      return;
    }
    if (offer !== null && max !== null && offer > max) {
      setError("La oferta no puede ser mayor que tu precio máximo.");
      return;
    }
    if (floor !== null && max !== null && floor > max) {
      setError("El suelo no puede ser mayor que tu precio máximo.");
      return;
    }
    if (step !== null && max !== null && step > max) {
      setError("La segunda oferta no puede superar tu techo.");
      return;
    }
    if (step !== null && floor !== null && step < floor) {
      setError("La segunda oferta no puede ser menor que el suelo.");
      return;
    }

    const patch: CarPatch = {
      valValue: value,
      valCheck: check,
      valNote: draft.note.trim() ? draft.note.trim() : null,
      valFloor: floor,
      negoStep: step,
      negoOffer: offer,
      negoMax: max,
      negoAsk: ask,
      negoPitch: draft.pitch.trim() ? draft.pitch.trim() : null,
      negoWhy: draft.why.trim() ? draft.why.trim() : null,
    };

    setBusy(true);
    try {
      const failure = await onSave(patch);
      if (failure) {
        setError(failure);
        return;
      }
      onClose();
    } catch {
      setError("No se ha podido guardar la negociación.");
    } finally {
      setBusy(false);
    }
  }

  async function clear() {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const failure = await onSave({
        valValue: null,
        valFloor: null,
        valCheck: null,
        valNote: null,
        negoAsk: null,
        negoStep: null,
        negoOffer: null,
        negoMax: null,
        negoPitch: null,
        negoWhy: null,
      });
      if (failure) {
        setError(failure);
        return;
      }
      onClose();
    } catch {
      setError("No se han podido quitar los precios.");
    } finally {
      setBusy(false);
    }
  }

  const hasData = Boolean(
    car.valValue ||
      car.valFloor ||
      car.valCheck ||
      car.valNote ||
      car.negoAsk ||
      car.negoStep ||
      car.negoOffer ||
      car.negoMax ||
      car.negoPitch ||
      car.negoWhy,
  );

  return createPortal(
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="modal nego-modal" role="dialog" aria-modal="true" aria-labelledby="nego-title">
        <div className="modal__head">
          <div>
            <span className="mono-label">Mis números</span>
            <h2 id="nego-title">Precio y negociación</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar" disabled={busy}>
            <Icon name="close" size={18} />
          </button>
        </div>

        <p className="modal__lead">
          Lo que vale, con cuánto abres y hasta dónde subes si dice que no. La ficha resume la escalera:
          suelo → si no acepta → pagaría → techo.
        </p>

        <form className="modal__form edit-form" onSubmit={submit} noValidate>
          <div className="edit-form__section">Valoración</div>

          <div className="nego-form__chain edit-form__wide">
            <NumberField
              name="value"
              label="Valor de mercado"
              hint="Lo que vale de verdad"
              value={draft.value}
              onChange={setField}
              placeholder="Ej.: 2700"
            />
            <NumberField
              name="check"
              label="Comprobación"
              hint="Chequeo antes de comprar"
              value={draft.check}
              onChange={setField}
              placeholder="Ej.: 70"
            />
            <NumberField
              name="ask"
              label="Pide"
              hint="Precio del anuncio"
              value={draft.ask}
              onChange={setField}
              placeholder={car.price !== undefined ? String(car.price) : "Ej.: 2990"}
            />
          </div>

          <TextAreaField
            name="note"
            label="Por qué esos números"
            hint="opcional"
            value={draft.note}
            onChange={setField}
            placeholder="Ej.: 298.000 km, un dueño y cuero. El mercado está en 2.600-2.800. Por encima de 2.750 ya hay coches con menos kilómetros."
            maxLength={2000}
            rows={3}
          />

          <div className="edit-form__section">La escalera</div>

          <div className="nego-form__chain nego-form__chain--four edit-form__wide">
            <NumberField
              name="floor"
              label="Suelo"
              hint="Con lo que abro"
              value={draft.floor}
              onChange={setField}
              placeholder="Ej.: 2450"
            />
            <NumberField
              name="step"
              label="Si no acepta"
              hint="Segunda y última"
              value={draft.step}
              onChange={setField}
              placeholder="Ej.: 2550"
            />
            <NumberField
              name="offer"
              label="Pagaría"
              hint="Mi objetivo"
              value={draft.offer}
              onChange={setField}
              placeholder="Ej.: 2600"
            />
            <NumberField
              name="max"
              label="Techo"
              hint="Mi máximo absoluto"
              value={draft.max}
              onChange={setField}
              placeholder="Ej.: 2750"
            />
          </div>

          <div className="edit-form__section">La conversación</div>

          <TextAreaField
            name="pitch"
            label="La frase que le dirías"
            hint="opcional"
            value={draft.pitch}
            onChange={setField}
            placeholder="Ej.: «Es un 1998 y en Valencia están a 2.000-2.400. Te doy 2.300 € con las facturas del mantenimiento.»"
            maxLength={1200}
            rows={4}
          />

          <TextAreaField
            name="why"
            label="Por qué ofreces eso"
            hint="opcional"
            value={draft.why}
            onChange={setField}
            placeholder="Ej.: 253.000 km, 24 años y 2h30 de viaje. Con facturas y palomillas hechas, 2.450 € sigue siendo justo."
            maxLength={1200}
            rows={3}
          />

          {error ? (
            <div className="banner banner--error edit-form__wide" role="alert">
              <Icon name="alert" size={16} />
              <span>{error}</span>
            </div>
          ) : null}

          <p className="nego-form__preview edit-form__wide">
            <Icon name="info" size={14} />
            Tal como se verá: valor <b>{previewPrice(draft.value)}</b>, suelo{" "}
            <b>{previewPrice(draft.floor)}</b>, si dice no <b>{previewPrice(draft.step)}</b>, pagaría{" "}
            <b>{previewPrice(draft.offer)}</b> y techo <b>{previewPrice(draft.max)}</b>.
          </p>

          <div className="edit-form__actions nego-form__actions">
            {hasData ? (
              <button type="button" className="btn btn--ghost nego-form__clear" onClick={() => void clear()} disabled={busy}>
                <Icon name="trash" size={15} />
                Quitar precios
              </button>
            ) : null}
            <span className="nego-form__spacer" />
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? <span className="spinner spinner--small" /> : <Icon name="check" size={17} />}
              Guardar precios
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
