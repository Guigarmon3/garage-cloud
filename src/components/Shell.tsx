import type { CarStatus, SessionUser } from "@shared/types";
import { Icon, type IconName } from "./Icon";

interface NavItem {
  status: CarStatus | "all";
  label: string;
  shortLabel: string;
  icon: IconName;
}

const NAV_ITEMS: NavItem[] = [
  { status: "all", label: "Garaje", shortLabel: "Garaje", icon: "grid" },
  { status: "shortlist", label: "Favoritos", shortLabel: "Favoritos", icon: "heart" },
  { status: "bought", label: "Comprados", shortLabel: "Comprados", icon: "check" },
  { status: "discarded", label: "Descartados", shortLabel: "Archivo", icon: "archive" },
];

const TITLES: Record<CarStatus | "all", string> = {
  all: "Garaje",
  candidate: "Candidatos",
  shortlist: "Favoritos",
  discarded: "Descartados",
  bought: "Comprados",
};

function ExportMenu() {
  function close(event: React.MouseEvent<HTMLAnchorElement>) {
    const details = event.currentTarget.closest("details");
    if (details) details.open = false;
  }

  return (
    <details className="menu">
      <summary className="icon-btn" aria-label="Exportar garaje">
        <Icon name="download" size={18} />
      </summary>
      <div className="menu__panel">
        <span className="menu__label">Exportar garaje</span>
        <a href="/coches/api/export?format=csv" onClick={close}>
          <Icon name="file" size={15} />
          CSV para Excel
        </a>
        <a href="/coches/api/export?format=json" onClick={close}>
          <Icon name="download" size={15} />
          JSON completo
        </a>
        <p>Incluye datos, notas y descripciones. Las fotos quedan en la carpeta del proyecto.</p>
      </div>
    </details>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const value = parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return value || "?";
}

function UserMenu({
  user,
  onLogout,
  onSecurity,
}: {
  user: SessionUser;
  onLogout: () => void;
  onSecurity: () => void;
}) {
  function close(event: React.MouseEvent<HTMLButtonElement>) {
    const details = event.currentTarget.closest("details");
    if (details) details.open = false;
    onLogout();
  }

  function openSecurity(event: React.MouseEvent<HTMLButtonElement>) {
    const details = event.currentTarget.closest("details");
    if (details) details.open = false;
    onSecurity();
  }

  return (
    <details className="menu user-menu">
      <summary className="user-chip" aria-label={`Cuenta de ${user.name}`}>
        <span className="user-chip__avatar">{initials(user.name)}</span>
        <span className="user-chip__text">
          <b>{user.name}</b>
          <small>{user.email}</small>
        </span>
        <Icon name="chevron-down" size={13} />
      </summary>
      <div className="menu__panel user-menu__panel">
        <span className="menu__label">Tu cuenta</span>
        <div className="user-menu__identity">
          <span className="user-chip__avatar user-chip__avatar--large">
            {initials(user.name)}
          </span>
          <div>
            <b>{user.name}</b>
            <span>{user.email}</span>
          </div>
        </div>
        <p>Solo tú puedes ver este garaje. La sesión caduca a los 30 días y se cierra tras 7 sin uso.</p>
        <button type="button" className="user-menu__action" onClick={openSecurity}>
          <Icon name="shield" size={16} />
          Seguridad y contraseña
        </button>
        <button type="button" className="user-menu__logout" onClick={close}>
          <Icon name="logout" size={16} />
          Cerrar sesión
        </button>
      </div>
    </details>
  );
}

export function Rail({
  status,
  onStatus,
}: {
  status: CarStatus | "all";
  onStatus: (status: CarStatus | "all") => void;
}) {
  return (
    <nav className="rail" aria-label="Navegación principal">
      <a className="rail__logo" href="#/" aria-label="Garage">
        <Icon name="car" size={22} />
      </a>

      <div className="rail__nav">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.status}
            type="button"
            className={`rail__btn ${status === item.status ? "is-active" : ""}`}
            onClick={() => onStatus(item.status)}
            aria-label={item.label}
            aria-current={status === item.status ? "page" : undefined}
          >
            <Icon name={item.icon} size={19} />
            <span className="rail__tooltip">{item.label}</span>
          </button>
        ))}
      </div>

      <div className="rail__bottom">
        <a className="rail__btn" href="/coches/api/export?format=json" aria-label="Descargar copia de seguridad">
          <Icon name="download" size={18} />
          <span className="rail__tooltip">Copia de seguridad</span>
        </a>
        <span className="rail__dot" title="Datos guardados en Cloudflare" />
      </div>
    </nav>
  );
}

export function Topbar({
  status,
  total,
  user,
  onLogout,
  onSecurity,
  onImport,
}: {
  status: CarStatus | "all";
  total: number;
  user: SessionUser;
  onLogout: () => void;
  onSecurity: () => void;
  onImport: () => void;
}) {
  return (
    <header className="topbar">
      <div className="topbar__brand">
        <span className="topbar__mark">
          <Icon name="car" size={18} />
        </span>
        <div>
          <h1>{TITLES[status]}</h1>
          <p>
            {total} {total === 1 ? "coche guardado" : "coches guardados"}
          </p>
        </div>
      </div>

      <div className="topbar__actions">
        <ExportMenu />
        <UserMenu user={user} onLogout={onLogout} onSecurity={onSecurity} />
        <button type="button" className="btn btn--primary topbar__add" onClick={onImport}>
          <Icon name="plus" size={17} />
          <span>Añadir coche</span>
        </button>
      </div>
    </header>
  );
}

export function BottomNav({
  status,
  onStatus,
  onImport,
}: {
  status: CarStatus | "all";
  onStatus: (status: CarStatus | "all") => void;
  onImport: () => void;
}) {
  return (
    <nav className="bottom-nav" aria-label="Navegación móvil">
      {NAV_ITEMS.slice(0, 2).map((item) => (
        <button
          key={item.status}
          type="button"
          className={`bottom-nav__btn ${status === item.status ? "is-active" : ""}`}
          onClick={() => onStatus(item.status)}
        >
          <Icon name={item.icon} size={20} />
          <span>{item.shortLabel}</span>
        </button>
      ))}

      <button type="button" className="bottom-nav__add" onClick={onImport} aria-label="Añadir coche">
        <Icon name="plus" size={22} />
      </button>

      {NAV_ITEMS.slice(2).map((item) => (
        <button
          key={item.status}
          type="button"
          className={`bottom-nav__btn ${status === item.status ? "is-active" : ""}`}
          onClick={() => onStatus(item.status)}
        >
          <Icon name={item.icon} size={20} />
          <span>{item.shortLabel}</span>
        </button>
      ))}
    </nav>
  );
}
