/**
 * MapLibre basemap attribution (OpenFreeMap / OpenMapTiles / OpenStreetMap).
 * Corner text follows OpenMapTiles LICENSE example + OSM ODbL link practice.
 */

export const MAP_ATTRIB_OPENFREEMAP_URL = "https://openfreemap.org/";
export const MAP_ATTRIB_OPENMAPTILES_URL = "https://openmaptiles.org/";
export const MAP_ATTRIB_OSM_COPYRIGHT_URL =
  "https://www.openstreetmap.org/copyright";

/** Shortest corner credit matching OpenMapTiles browsable-map example. */
export const MAP_CORNER_ATTRIBUTION =
  "© OpenMapTiles © OpenStreetMap contributors";

/** Self-tiles admin credit including 상가·TourAPI·행정안전부(건물도형). */
export const MAP_CORNER_ATTRIBUTION_SELF =
  "© OpenMapTiles © OpenStreetMap · 소상공인시장진흥공단 · 한국관광공사 · 행정안전부";

export type InstallMapLibreAttributionOptions = {
  className: string;
  /**
   * Capacitor: whole credit opens the in-app data-attribution modal.
   * Web: omit — names become official links (new tab).
   */
  onClick?: () => void;
  /** When true (admin self-tiles), include 상가·한국관광공사 in the credit. */
  includeSangga?: boolean;
  /**
   * Compact ⓘ toggle; license stays available when expanded.
   * Used on expanded admin search so the credit sits small above the sheet.
   */
  collapsible?: boolean;
};

/** Appends / removes " · 카카오" on the corner credit while Kakao results are on screen. */
export function setCornerAttributionKakao(container: HTMLElement | null, on: boolean): void {
  const credit = container?.querySelector<HTMLElement>('[data-testid="maplibre-corner-attribution"]');
  if (!credit) return;
  let tag = credit.querySelector<HTMLElement>('[data-testid="maplibre-attrib-kakao"]');
  if (on && !tag) {
    tag = document.createElement("span");
    tag.setAttribute("data-testid", "maplibre-attrib-kakao");
    tag.textContent = " · 카카오";
    credit.appendChild(tag);
  } else if (!on && tag) {
    tag.remove();
  }
}

function fillLinkedCredit(el: HTMLElement, includeSangga: boolean): void {
  const omt = document.createElement("a");
  omt.href = MAP_ATTRIB_OPENMAPTILES_URL;
  omt.target = "_blank";
  omt.rel = "noopener noreferrer";
  omt.textContent = "OpenMapTiles";

  const osm = document.createElement("a");
  osm.href = MAP_ATTRIB_OSM_COPYRIGHT_URL;
  osm.target = "_blank";
  osm.rel = "noopener noreferrer";
  osm.textContent = "OpenStreetMap contributors";

  if (includeSangga) {
    el.append(
      "© ",
      omt,
      " © ",
      osm,
      " · 소상공인시장진흥공단 · 한국관광공사 · 행정안전부",
    );
  } else {
    el.append("© ", omt, " © ", osm);
  }
}

/** Imperative corner credit for MapLibreMapAdapter. Returns cleanup. */
export function installMapLibreCornerAttribution(
  container: HTMLElement,
  options: InstallMapLibreAttributionOptions,
): () => void {
  const stopMap = (e: Event) => {
    e.stopPropagation();
  };
  const includeSangga = options.includeSangga === true;
  const creditText = includeSangga ? MAP_CORNER_ATTRIBUTION_SELF : MAP_CORNER_ATTRIBUTION;

  if (options.collapsible) {
    const wrap = document.createElement("div");
    wrap.className = `${options.className} is-collapsible is-collapsed`;
    wrap.setAttribute("data-testid", "maplibre-attrib-wrap");

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "mapLibreAttribToggle";
    toggle.setAttribute("data-testid", "maplibre-attrib-toggle");
    toggle.setAttribute("aria-label", "지도 출처");
    toggle.setAttribute("aria-expanded", "false");
    toggle.textContent = "ⓘ";

    const credit = document.createElement(
      options.onClick ? "button" : "div",
    ) as HTMLButtonElement | HTMLDivElement;
    if (options.onClick) {
      (credit as HTMLButtonElement).type = "button";
      credit.setAttribute("aria-label", "데이터 출처");
      credit.textContent = creditText;
    } else {
      fillLinkedCredit(credit, includeSangga);
    }
    credit.className = "mapLibreAttribBody";
    credit.setAttribute("data-testid", "maplibre-corner-attribution");
    credit.hidden = true;

    const onToggle = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      wrap.classList.toggle("is-collapsed");
      const expanded = !wrap.classList.contains("is-collapsed");
      credit.hidden = !expanded;
      toggle.setAttribute("aria-expanded", expanded ? "true" : "false");
    };
    const onCreditClick = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      options.onClick?.();
    };

    toggle.addEventListener("click", onToggle);
    toggle.addEventListener("pointerdown", stopMap);
    if (options.onClick) {
      credit.addEventListener("click", onCreditClick);
    }
    credit.addEventListener("click", stopMap);
    credit.addEventListener("pointerdown", stopMap);

    wrap.append(toggle, credit);
    container.appendChild(wrap);
    return () => {
      toggle.removeEventListener("click", onToggle);
      toggle.removeEventListener("pointerdown", stopMap);
      if (options.onClick) credit.removeEventListener("click", onCreditClick);
      credit.removeEventListener("click", stopMap);
      credit.removeEventListener("pointerdown", stopMap);
      wrap.remove();
    };
  }

  if (options.onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = options.className;
    btn.setAttribute("data-testid", "maplibre-corner-attribution");
    btn.setAttribute("aria-label", "데이터 출처");
    btn.textContent = creditText;
    const onClick = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      options.onClick?.();
    };
    btn.addEventListener("click", onClick);
    btn.addEventListener("pointerdown", stopMap);
    container.appendChild(btn);
    return () => {
      btn.removeEventListener("click", onClick);
      btn.removeEventListener("pointerdown", stopMap);
      btn.remove();
    };
  }

  const el = document.createElement("div");
  el.className = options.className;
  el.setAttribute("data-testid", "maplibre-corner-attribution");
  fillLinkedCredit(el, includeSangga);
  el.addEventListener("click", stopMap);
  el.addEventListener("pointerdown", stopMap);
  container.appendChild(el);
  return () => {
    el.removeEventListener("click", stopMap);
    el.removeEventListener("pointerdown", stopMap);
    el.remove();
  };
}
