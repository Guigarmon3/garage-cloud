import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Car,
  CarListItem,
  CarStatus,
  ChallengeInfo,
  ImportResponse,
  SessionUser,
  Source,
  Stats,
} from "@shared/types";
import {
  ApiError,
  getCar,
  getCars,
  getSession,
  getStats,
  logout,
  patchCar,
  removeCar,
  type CarPatch,
} from "./api";
import { CarGrid } from "./components/CarGrid";
import { ChallengeModal } from "./components/ChallengeModal";
import { DetailPanel } from "./components/DetailPanel";
import { EMPTY_FILTERS, Filters, type AdvancedFilters } from "./components/Filters";
import { Hero } from "./components/Hero";
import { Icon } from "./components/Icon";
import { ImportModal } from "./components/ImportModal";
import { Login } from "./components/Login";
import { SecurityModal } from "./components/SecurityModal";
import { BottomNav, Rail, Topbar } from "./components/Shell";
import { Toast, type ToastState, type ToastTone } from "./components/Toast";
import { getChallengeHtml } from "./api";
import {
  checkCarAvailability,
  importFromHtml,
  refreshCar,
  refreshFromHtml,
  retryImages,
} from "./lib/importer";
import { looksLikeListingUrl, normaliseSearch, relativeDate } from "./lib/format";

function toListItem(car: Car): CarListItem {
  const item = { ...car } as Partial<Car>;
  delete item.description;
  delete item.attributes;
  delete item.notes;
  return item as CarListItem;
}

function readCarFromHash(): string | null {
  const match = window.location.hash.match(/^#\/coche\/([a-zA-Z0-9-]+)/);
  return match?.[1] ?? null;
}

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getSession()
      .then((response) => {
        if (!cancelled) setUser(response.authenticated ? (response.user ?? null) : null);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setCheckingSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (checkingSession) {
    return (
      <div className="login-page">
        <span className="spinner" aria-label="Cargando" />
      </div>
    );
  }

  if (!user) {
    return <Login onSuccess={setUser} />;
  }

  return <GarageApp user={user} onLogout={() => setUser(null)} />;
}

function GarageApp({ user, onLogout }: { user: SessionUser; onLogout: () => void }) {
  const [cars, setCars] = useState<CarListItem[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<CarStatus | "all">("all");
  const [sourceFilter, setSourceFilter] = useState<Source | "all">("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("recent");
  const [advanced, setAdvanced] = useState<AdvancedFilters>(EMPTY_FILTERS);

  const [selectedId, setSelectedId] = useState<string | null>(() => readCarFromHash());
  const [selectedCar, setSelectedCar] = useState<Car | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importPrefill, setImportPrefill] = useState("");
  const [importManualOpen, setImportManualOpen] = useState(false);
  const [importRefreshId, setImportRefreshId] = useState<string | undefined>(undefined);
  const [paste, setPaste] = useState<{ url: string; id: number } | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [challenge, setChallenge] = useState<ChallengeInfo | null>(null);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [availabilityCheck, setAvailabilityCheck] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [availabilityNote, setAvailabilityNote] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const challengeRetry = useRef<(() => void) | null>(null);
  const refreshByIdRef = useRef<(id: string) => Promise<void>>(async () => undefined);

  const notify = useCallback((message: string, tone: ToastTone = "info") => {
    setToast({ id: Date.now(), message, tone });
  }, []);
  const closeToast = useCallback(() => setToast(null), []);

  const handleLogout = useCallback(() => {
    void logout().finally(onLogout);
  }, [onLogout]);

  const refreshStats = useCallback(async () => {
    try {
      setStats(await getStats());
    } catch {
      // El listado sigue siendo válido aunque falle el resumen.
    }
  }, []);

  const loadCars = useCallback(
    async (showLoading = false) => {
      if (showLoading) setLoading(true);
      try {
        const [carsResponse, statsResponse] = await Promise.all([getCars(), getStats()]);
        setCars(carsResponse.items);
        setStats(statsResponse);
        setLoadError(null);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) {
          onLogout();
          return;
        }
        setLoadError(
          caught instanceof ApiError ? caught.message : "No se ha podido cargar el garaje.",
        );
      } finally {
        if (showLoading) setLoading(false);
      }
    },
    [onLogout],
  );

  useEffect(() => {
    void loadCars(true);
  }, [loadCars]);

  const closeCar = useCallback(() => {
    setSelectedId(null);
    setSelectedCar(null);
    setDetailLoading(false);
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, []);

  const openCar = useCallback((id: string) => {
    setSelectedId(id);
    window.history.replaceState(null, "", `#/coche/${id}`);
  }, []);

  const selectStatus = useCallback(
    (status: CarStatus | "all") => {
      setStatusFilter(status);
      closeCar();
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [closeCar],
  );

  useEffect(() => {
    function onHashChange() {
      setSelectedId(readCarFromHash());
    }
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    document.body.classList.toggle("has-detail", Boolean(selectedId));
    return () => document.body.classList.remove("has-detail");
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) {
      setSelectedCar(null);
      setDetailLoading(false);
      return;
    }

    let cancelled = false;
    setDetailLoading(true);
    setSelectedCar(null);

    (async () => {
      try {
        const car = await getCar(selectedId);
        if (cancelled) return;
        setSelectedCar(car);
        setCars((previous) =>
          previous.map((item) => (item.id === car.id ? toListItem(car) : item)),
        );
      } catch (caught) {
        if (cancelled) return;
        notify(
          caught instanceof ApiError ? caught.message : "No se ha podido abrir el coche.",
          "error",
        );
        closeCar();
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [selectedId, notify, closeCar]);

  useEffect(() => {
    if (!selectedCar?.archiving) return;
    const id = selectedCar.id;
    let cancelled = false;
    let attempts = 0;

    const timer = setInterval(async () => {
      attempts += 1;
      if (attempts > 120) {
        clearInterval(timer);
        return;
      }
      try {
        const fresh = await getCar(id);
        if (cancelled) return;
        setSelectedCar(fresh);
        setCars((previous) =>
          previous.map((item) => (item.id === fresh.id ? toListItem(fresh) : item)),
        );
        if (!fresh.archiving) {
          clearInterval(timer);
          void refreshStats();
        }
      } catch {
        clearInterval(timer);
      }
    }, 2500);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selectedCar?.archiving, selectedCar?.id, refreshStats]);

  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      if (importOpen) return;
      const target = event.target as HTMLElement | null;
      if (target && /input|textarea|select/i.test(target.tagName)) return;
      const text = event.clipboardData?.getData("text")?.trim() ?? "";
      if (!looksLikeListingUrl(text)) return;
      event.preventDefault();
      closeCar();
      setPaste({ url: text, id: Date.now() });
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [importOpen, closeCar]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target && (/input|textarea|select/i.test(target.tagName) || target.isContentEditable)) {
        return;
      }
      if (event.key === "/" && !selectedId) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key.toLowerCase() === "n" && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        setImportPrefill("");
        setImportOpen(true);
      }
      if (event.key === "Escape" && selectedId) {
        closeCar();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, closeCar]);

  const counts = useMemo(() => {
    const result: Record<CarStatus | "all", number> = {
      all: cars.length,
      candidate: 0,
      shortlist: 0,
      discarded: 0,
      bought: 0,
    };
    for (const car of cars) result[car.status] += 1;
    return result;
  }, [cars]);

  const visibleCars = useMemo(() => {
    const needle = normaliseSearch(query.trim());
    const priceMin = advanced.priceMin ? Number(advanced.priceMin) : null;
    const priceMax = advanced.priceMax ? Number(advanced.priceMax) : null;
    const yearMin = advanced.yearMin ? Number(advanced.yearMin) : null;
    const kmMax = advanced.kmMax ? Number(advanced.kmMax) : null;
    const fuel = advanced.fuel ? normaliseSearch(advanced.fuel) : null;

    const filtered = cars.filter((car) => {
      if (statusFilter !== "all" && car.status !== statusFilter) return false;
      if (sourceFilter !== "all" && car.source !== sourceFilter) return false;
      if (priceMin !== null && (car.price ?? 0) < priceMin) return false;
      if (priceMax !== null && (car.price ?? Number.POSITIVE_INFINITY) > priceMax) return false;
      if (yearMin !== null && (car.year ?? 0) < yearMin) return false;
      if (kmMax !== null && (car.km ?? Number.POSITIVE_INFINITY) > kmMax) return false;
      if (fuel && !normaliseSearch(car.fuel ?? "").includes(fuel)) return false;
      if (needle) {
        const haystack = normaliseSearch(
          [car.title, car.brand, car.model, car.version, car.location, car.fuel, car.bodyType]
            .filter(Boolean)
            .join(" "),
        );
        if (!haystack.includes(needle)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      // El #1 siempre arriba en la vista por defecto.
      if (sort === "recent" && Boolean(a.topPick) !== Boolean(b.topPick)) {
        return a.topPick ? -1 : 1;
      }
      if (sort === "price-asc") {
        return (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY);
      }
      if (sort === "price-desc") {
        return (b.price ?? -1) - (a.price ?? -1);
      }
      if (sort === "km-asc") {
        return (a.km ?? Number.POSITIVE_INFINITY) - (b.km ?? Number.POSITIVE_INFINITY);
      }
      if (sort === "year-desc") {
        return (b.year ?? 0) - (a.year ?? 0);
      }
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [cars, statusFilter, sourceFilter, query, advanced, sort]);

  const hasFilters =
    statusFilter !== "all" ||
    sourceFilter !== "all" ||
    query.trim().length > 0 ||
    Object.values(advanced).some(Boolean);

  const resetFilters = useCallback(() => {
    setStatusFilter("all");
    setSourceFilter("all");
    setQuery("");
    setAdvanced(EMPTY_FILTERS);
  }, []);

  const openImport = useCallback((url = "", manual = false, refreshCarId?: string) => {
    setImportPrefill(url);
    setImportManualOpen(manual);
    setImportRefreshId(refreshCarId);
    setImportOpen(true);
  }, []);

  const showChallenge = useCallback((next: ChallengeInfo, retry: () => void) => {
    challengeRetry.current = retry;
    setChallenge(next);
  }, []);

  const closeChallenge = useCallback(() => {
    challengeRetry.current = null;
    setChallenge(null);
  }, []);

  const retryChallenge = useCallback(() => {
    const retry = challengeRetry.current;
    challengeRetry.current = null;
    setChallenge(null);
    retry?.();
  }, []);

  const handleManualFallback = useCallback(
    (failed: ChallengeInfo) => {
      challengeRetry.current = null;
      setChallenge(null);
      openImport(failed.url, true, failed.kind === "refresh" ? failed.carId : undefined);
      notify(
        failed.kind === "refresh"
          ? "Abre el anuncio, guarda el HTML y actualiza la ficha desde aquí."
          : "Abre el anuncio, guarda la página con Ctrl+S y súbela aquí.",
        "info",
      );
    },
    [openImport, notify],
  );

  const applyCar = useCallback((updated: Car) => {
    setCars((previous) =>
      previous.map((item) => (item.id === updated.id ? toListItem(updated) : item)),
    );
    setSelectedCar((current) => (current?.id === updated.id ? updated : current));
  }, []);

  const handleManualRefresh = useCallback(
    (updated: Car) => {
      applyCar(updated);
      void loadCars(false);
      notify("Anuncio actualizado desde el HTML guardado", "success");
    },
    [applyCar, loadCars, notify],
  );

  const handleImported = useCallback(
    (result: ImportResponse) => {
      const item = toListItem(result.car);
      setCars((previous) => {
        const exists = previous.some((car) => car.id === item.id);
        return exists ? previous.map((car) => (car.id === item.id ? item : car)) : [item, ...previous];
      });
      setSelectedId(result.car.id);
      window.history.replaceState(null, "", `#/coche/${result.car.id}`);
      setPaste(null);
      setStatusFilter("all");
      setSourceFilter("all");
      setQuery("");
      setAdvanced(EMPTY_FILTERS);
      void loadCars(false);
      notify(
        result.duplicate
          ? "Ese coche ya estaba en tu garaje"
          : "Coche guardado. Archivando sus fotos…",
        result.duplicate ? "info" : "success",
      );
    },
    [loadCars, notify],
  );

  const handleChallengeSolved = useCallback(
    async (solved: ChallengeInfo) => {
      challengeRetry.current = null;
      setChallenge(null);
      if (solved.status !== "solved") return;

      notify("Verificación superada. Guardando el anuncio…", "success");
      try {
        const html = await getChallengeHtml(solved.id);
        if (solved.kind === "refresh" && solved.carId) {
          const updated = await refreshFromHtml(solved.carId, solved.url, html);
          applyCar(updated);
          void loadCars(false);
          notify("Anuncio actualizado", "success");
          return;
        }
        const result = await importFromHtml(solved.url, html);
        setImportOpen(false);
        handleImported(result);
      } catch (caught) {
        notify(
          caught instanceof ApiError
            ? caught.message
            : "No se ha podido guardar el anuncio verificado.",
          "error",
        );
      }
    },
    [applyCar, handleImported, loadCars, notify],
  );

  const refreshById = useCallback(
    async (carId: string) => {
      try {
        const updated = await refreshCar(carId);
        applyCar(updated);
        void refreshStats();
        notify("Anuncio actualizado", "success");
      } catch (caught) {
        if (caught instanceof ApiError && caught.code === "listing_unavailable") {
          try {
            const updated = await patchCar(carId, {
              isActive: false,
              lastCheckedAt: new Date().toISOString(),
            });
            applyCar(updated);
            notify("El anuncio ya no está a la venta. Lo he marcado como retirado.", "info");
            return;
          } catch {
            // Si tampoco se puede guardar, se muestra el error original.
          }
        }
        if (caught instanceof ApiError && caught.challenge) {
          challengeRetry.current = () => {
            void refreshByIdRef.current(carId);
          };
          setChallenge(caught.challenge);
          return;
        }
        notify(
          caught instanceof ApiError ? caught.message : "No se ha podido actualizar el anuncio.",
          "error",
        );
      }
    },
    [applyCar, refreshStats, notify],
  );

  useEffect(() => {
    refreshByIdRef.current = refreshById;
  }, [refreshById]);

  const handlePatch = useCallback(
    async (patch: CarPatch): Promise<string | null> => {
      const car = selectedCar;
      if (!car) return "No hay ningún coche seleccionado.";
      try {
        const updated = await patchCar(car.id, patch);
        setSelectedCar(updated);
        setCars((previous) =>
          previous.map((item) =>
            item.id === updated.id
              ? toListItem(updated)
              : patch.topPick === true
                ? { ...item, topPick: false }
                : item,
          ),
        );
        if (patch.status || patch.price !== undefined) void refreshStats();
        return null;
      } catch (caught) {
        const message =
          caught instanceof ApiError ? caught.message : "No se ha podido guardar el cambio.";
        notify(message, "error");
        return message;
      }
    },
    [selectedCar, notify, refreshStats],
  );

  const handleCheckAvailability = useCallback(async () => {
    if (availabilityCheck) return;
    if (!cars.length) {
      notify("Todavía no hay anuncios que comprobar.", "info");
      return;
    }

    const targets = [...cars];
    const retry: CarListItem[] = [];
    let cursor = 0;
    let done = 0;
    let active = 0;
    let inactive = 0;
    let limited = false;

    setAvailabilityNote(null);
    setAvailabilityCheck({ done: 0, total: targets.length });

    const applyResult = async (car: CarListItem, result: Awaited<ReturnType<typeof checkCarAvailability>>) => {
      if (result.kind === "unknown") return false;
      try {
        const updated = await patchCar(car.id, {
          isActive: result.kind === "active",
          lastCheckedAt: result.checkedAt,
        });
        applyCar(updated);
        if (result.kind === "active") active += 1;
        else inactive += 1;
        return true;
      } catch {
        return false;
      }
    };

    const worker = async () => {
      while (!limited && cursor < targets.length) {
        const car = targets[cursor];
        cursor += 1;
        const result = await checkCarAvailability(car.url);

        if (result.kind === "unknown") {
          if (result.reason === "limit") limited = true;
          else if (result.reason !== "blocked") retry.push(car);
        } else {
          await applyResult(car, result);
        }

        done += 1;
        setAvailabilityCheck({ done, total: targets.length });
      }
    };

    await Promise.all([worker(), worker(), worker()]);

    // Segunda pasada de una en una: los fallos de red o de lectura suelen ser
    // puntuales y no queremos dejar el anuncio «sin comprobar» por eso.
    if (!limited) {
      for (const car of retry) {
        if (limited) break;
        const result = await checkCarAvailability(car.url);
        if (result.kind === "unknown") {
          if (result.reason === "limit") limited = true;
        } else {
          await applyResult(car, result);
        }
      }
    }

    setAvailabilityCheck(null);
    const unknown = targets.length - active - inactive;
    const summary = `${active} a la venta · ${inactive} retirado${inactive === 1 ? "" : "s"} · ${unknown} sin comprobar`;
    setAvailabilityNote(limited ? `${summary} · espera unos minutos` : summary);
    notify(
      limited
        ? `Límite de comprobaciones alcanzado. ${summary}. Espera unos minutos y reinténtalo.`
        : `Comprobación terminada: ${summary}`,
      inactive > 0 ? "info" : "success",
    );
  }, [availabilityCheck, applyCar, cars, notify]);

  const handleDelete = useCallback(async () => {
    const car = selectedCar;
    if (!car) return;
    try {
      await removeCar(car.id);
      setCars((previous) => previous.filter((item) => item.id !== car.id));
      closeCar();
      void refreshStats();
      notify("Coche eliminado del garaje", "info");
    } catch (caught) {
      notify(
        caught instanceof ApiError ? caught.message : "No se ha podido eliminar el coche.",
        "error",
      );
    }
  }, [selectedCar, closeCar, refreshStats, notify]);

  const handleRefresh = useCallback(async () => {
    const car = selectedCar;
    if (!car) return;
    await refreshById(car.id);
  }, [selectedCar, refreshById]);

  const handleRetryImages = useCallback(async () => {
    const car = selectedCar;
    if (!car) return;
    try {
      const updated = await retryImages(car.id);
      setSelectedCar(updated);
      setCars((previous) =>
        previous.map((item) => (item.id === updated.id ? toListItem(updated) : item)),
      );
      notify("Reintentando las fotos que fallaron", "info");
    } catch (caught) {
      notify(
        caught instanceof ApiError ? caught.message : "No se han podido reintentar las fotos.",
        "error",
      );
    }
  }, [selectedCar, notify]);

  const handleToggleShortlist = useCallback(
    async (car: CarListItem) => {
      const next: CarStatus = car.status === "shortlist" ? "candidate" : "shortlist";
      setCars((previous) =>
        previous.map((item) => (item.id === car.id ? { ...item, status: next } : item)),
      );
      try {
        const updated = await patchCar(car.id, { status: next });
        setCars((previous) =>
          previous.map((item) => (item.id === updated.id ? toListItem(updated) : item)),
        );
        if (selectedCar?.id === updated.id) setSelectedCar(updated);
        void refreshStats();
      } catch (caught) {
        setCars((previous) =>
          previous.map((item) => (item.id === car.id ? { ...item, status: car.status } : item)),
        );
        notify(
          caught instanceof ApiError ? caught.message : "No se ha podido cambiar el favorito.",
          "error",
        );
      }
    },
    [notify, refreshStats, selectedCar],
  );

  return (
    <div className="app-shell">
      <Rail status={statusFilter} onStatus={selectStatus} />

      <div className="app-main">
        <Topbar
          status={statusFilter}
          total={stats?.total ?? cars.length}
          user={user}
          onLogout={handleLogout}
          onSecurity={() => setSecurityOpen(true)}
          onImport={() => openImport()}
        />

        <main className="page">
          <Hero
            compact={cars.length > 0}
            prefill={paste}
            stats={stats}
            onImported={handleImported}
            onAdvanced={openImport}
            onChallenge={showChallenge}
          />

          <Filters
            query={query}
            onQuery={setQuery}
            status={statusFilter}
            onStatus={setStatusFilter}
            source={sourceFilter}
            onSource={setSourceFilter}
            sort={sort}
            onSort={setSort}
            advanced={advanced}
            onAdvanced={setAdvanced}
            counts={counts}
            visible={visibleCars.length}
            hasFilters={hasFilters}
            onReset={resetFilters}
            searchRef={searchRef}
            checking={availabilityCheck}
            availabilityNote={availabilityNote}
            onCheckAvailability={() => void handleCheckAvailability()}
          />

          {loadError ? (
            <div className="banner banner--error page-banner">
              <Icon name="alert" size={16} />
              <span>{loadError}</span>
              <button type="button" className="link-btn" onClick={() => void loadCars(true)}>
                Reintentar
              </button>
            </div>
          ) : null}

          <CarGrid
            cars={visibleCars}
            loading={loading}
            hasFilters={hasFilters}
            onOpen={openCar}
            onToggleShortlist={handleToggleShortlist}
            onImport={() => openImport()}
            onResetFilters={resetFilters}
          />

          <footer className="page-footer">
            <div>
              <span className="page-footer__mark">
                <Icon name="car" size={15} />
              </span>
              <b>Garage</b>
              <span>Tus datos viven en Cloudflare. Solo tú puedes ver este garaje.</span>
            </div>
            <div className="page-footer__meta">
              <span>{user.name}</span>
              <span>{user.email}</span>
              {stats?.lastImportAt ? <span>Última entrada {relativeDate(stats.lastImportAt)}</span> : null}
              <button type="button" className="link-btn" onClick={handleLogout}>
                Cerrar sesión
              </button>
            </div>
          </footer>
        </main>
      </div>

      {selectedId ? (
        <>
          <div className="detail-backdrop" onClick={closeCar} aria-hidden="true" />
          <DetailPanel
            car={selectedCar}
            loading={detailLoading}
            onClose={closeCar}
            onPatch={handlePatch}
            onDelete={handleDelete}
            onRefresh={handleRefresh}
            onRetryImages={handleRetryImages}
          />
        </>
      ) : null}

      {!selectedId ? (
        <BottomNav status={statusFilter} onStatus={selectStatus} onImport={() => openImport()} />
      ) : null}

      <ImportModal
        open={importOpen}
        initialUrl={importPrefill}
        initialManualOpen={importManualOpen}
        refreshCarId={importRefreshId}
        onRefreshed={handleManualRefresh}
        onClose={() => setImportOpen(false)}
        onImported={handleImported}
        onChallenge={showChallenge}
      />

      {challenge ? (
        <ChallengeModal
          key={challenge.id}
          challenge={challenge}
          onSolved={handleChallengeSolved}
          onClose={closeChallenge}
          onRetry={challengeRetry.current ? retryChallenge : undefined}
          onManualFallback={handleManualFallback}
        />
      ) : null}

      <SecurityModal
        open={securityOpen}
        onClose={() => setSecurityOpen(false)}
        onLoggedOut={onLogout}
      />

      <Toast toast={toast} onClose={closeToast} />
    </div>
  );
}
