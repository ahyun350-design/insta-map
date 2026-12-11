/**
 * Browser-side viewport measurement (string-eval safe for tsx + Playwright).
 * Reports BOTH legacy metrics (all named Point symbols) and corrected metrics
 * (only MapLibre-placed text via placement.opacities + collisionArrays + variableOffsets,
 * plus visible HTML marker DOM text boxes).
 */
export const MEASURE_VIEWPORT_JS = `(async () => {
  const map = window.__PINDMAP_PREVIEW_MAP__;
  if (!map) {
    return {
      label_count: 0,
      overlap_or_clip: 0,
      text_text_overlap: 0,
      label_count_placed: 0,
      text_text_overlap_placed: 0,
      icon_only_count: 0,
      html_marker_text_count: 0,
      place_icons: 0,
      buildings: false,
      road_name_count: 0,
      subway_station_count: 0,
      render_ms: 0,
    };
  }
  const t0 = performance.now();
  await new Promise((resolve) => {
    map.once("idle", resolve);
    setTimeout(resolve, 4000);
  });
  const render_ms = Math.round(performance.now() - t0);
  const layers = (map.getStyle && map.getStyle().layers || [])
    .filter((l) => l.type === "symbol")
    .map((l) => l.id)
    .filter((id) => {
      try { return map.getLayoutProperty(id, "visibility") !== "none" && !!map.getLayer(id); }
      catch (e) { return false; }
    });
  const feats = layers.length ? map.queryRenderedFeatures({ layers }) : [];
  const canvas = map.getCanvas && map.getCanvas();
  const dpr = window.devicePixelRatio || 1;
  const W = canvas && canvas.width ? canvas.width / dpr : 390;
  const H = canvas && canvas.height ? canvas.height / dpr : 844;

  // --- Legacy: all named Point symbols (unchanged formula) ---
  const legacyBoxes = [];
  let place_icons = 0;
  let road_name_count = 0;
  for (const f of feats) {
    const p = f.properties || {};
    const name = String(p["name:ko"] || p.name || p.ref || "").trim();
    const layer = String((f.layer && f.layer.id) || "");
    const g = f.geometry;
    if (!g || g.type !== "Point") continue;
    const pt = map.project(g.coordinates);
    const w = Math.max(16, Math.min(120, (name.length || 2) * 7));
    const h = 16;
    const x0 = pt.x - w / 2, y0 = pt.y - h / 2, x1 = pt.x + w / 2, y1 = pt.y + h / 2;
    const clipped = x0 < 0 || y0 < 0 || x1 > W || y1 > H;
    if (name) legacyBoxes.push({ name, layer, x0, y0, x1, y1, clipped });
    if (/shop|poi|sangga|place|landmark|icon/i.test(layer)) place_icons += 1;
    if (/road_name|highway.*name|street_name/i.test(layer)) road_name_count += 1;
  }
  const roadLayers = layers.filter((id) => /road.*name|highway.*name|street.*name|road_label/i.test(id));
  if (roadLayers.length) {
    try {
      road_name_count = map.queryRenderedFeatures({ layers: roadLayers }).filter((f) => {
        const n = String((f.properties && (f.properties["name:ko"] || f.properties.name)) || "").trim();
        return !!n;
      }).length;
    } catch (e) {}
  }
  let overlap_or_clip = legacyBoxes.filter((b) => b.clipped).length;
  let text_text_overlap = 0;
  for (let i = 0; i < legacyBoxes.length; i++) {
    for (let j = i + 1; j < legacyBoxes.length; j++) {
      const A = legacyBoxes[i], B = legacyBoxes[j];
      const ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
      const oy = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
      if (ox > 2 && oy > 2) {
        text_text_overlap += 1;
        if (A.layer !== B.layer && A.name.replace(/\\s+/g, "") === B.name.replace(/\\s+/g, "")) {
          overlap_or_clip += 1;
        }
      }
    }
  }

  // --- Corrected: MapLibre-placed text only + HTML marker DOM text boxes ---
  function anchorAlign(anchor) {
    let h = 0.5, v = 0.5;
    if (anchor === "left" || anchor === "top-left" || anchor === "bottom-left") h = 0;
    else if (anchor === "right" || anchor === "top-right" || anchor === "bottom-right") h = 1;
    if (anchor === "top" || anchor === "top-left" || anchor === "top-right") v = 0;
    else if (anchor === "bottom" || anchor === "bottom-left" || anchor === "bottom-right") v = 1;
    return { h, v };
  }

  const placedBoxes = [];
  let icon_only_count = 0;
  let html_marker_text_count = 0;
  try {
    const style = map.style;
    const placement = style && style.placement;
    const opacities = (placement && placement.opacities) || {};
    const variableOffsets = (placement && placement.variableOffsets) || {};
    const caches = (style && style.sourceCaches) || {};
    const seen = new Set();
    for (const sid of Object.keys(caches)) {
      const sc = caches[sid];
      const ids = sc.getRenderableIds ? sc.getRenderableIds() : Object.keys(sc._tiles || {});
      for (const tid of ids) {
        const tile = sc.getTileByID ? sc.getTileByID(tid) : (sc._tiles || {})[tid];
        if (!tile || !tile.buckets) continue;
        const canon = tile.tileID && (tile.tileID.canonical || tile.tileID);
        if (!canon) continue;
        const tileZoom = canon.z;
        const tileSize = tile.tileSize || 512;
        const overscaledZ = tile.tileID.overscaledZ != null ? tile.tileID.overscaledZ : tileZoom;
        const textPixelRatio = (tileSize / 8192) * Math.pow(2, map.getZoom() - overscaledZ);
        for (const lid of Object.keys(tile.buckets)) {
          const b = tile.buckets[lid];
          if (!b || !b.symbolInstances || !b.symbolInstances.get) continue;
          const ca = b.collisionArrays;
          for (let i = 0; i < b.symbolInstances.length; i++) {
            const inst = b.symbolInstances.get(i);
            const cid = inst.crossTileID;
            if (seen.has(cid)) continue;
            const op = opacities[cid];
            if (!op) continue;
            const tp = op.text && op.text.placed && op.text.opacity > 0.05;
            const ip = op.icon && op.icon.placed && op.icon.opacity > 0.05;
            if (!tp) {
              if (ip) icon_only_count += 1;
              continue;
            }
            seen.add(cid);
            const ax = inst.anchorX, ay = inst.anchorY;
            if (typeof ax !== "number") continue;
            const EXTENT = 8192;
            const lng = (canon.x + ax / EXTENT) / Math.pow(2, tileZoom) * 360 - 180;
            const n = Math.PI - 2 * Math.PI * (canon.y + ay / EXTENT) / Math.pow(2, tileZoom);
            const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
            const pt = map.project([lng, lat]);
            const tb = ca && ca[i] && ca[i].textBox;
            const vo = variableOffsets[cid];
            let x0, y0, x1, y1;
            if (tb) {
              let sx = 0, sy = 0;
              if (vo) {
                const al = anchorAlign(vo.anchor);
                const off = vo.textOffset || [0, 0];
                sx = -(al.h - 0.5) * vo.width + off[0] * (vo.textBoxScale || 1);
                sy = -(al.v - 0.5) * vo.height + off[1] * (vo.textBoxScale || 1);
              }
              const px = pt.x + sx * textPixelRatio;
              const py = pt.y + sy * textPixelRatio;
              x0 = px + tb.x1 * textPixelRatio;
              y0 = py + tb.y1 * textPixelRatio;
              x1 = px + tb.x2 * textPixelRatio;
              y1 = py + tb.y2 * textPixelRatio;
            } else {
              x0 = pt.x - 16; y0 = pt.y - 6; x1 = pt.x + 16; y1 = pt.y + 6;
            }
            if (x1 < 0 || y1 < 0 || x0 > W || y0 > H) continue;
            placedBoxes.push({ layer: lid, x0, y0, x1, y1 });
          }
        }
      }
    }
  } catch (e) {}

  try {
    const canvasRect = canvas && canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { left: 0, top: 0 };
    document.querySelectorAll(".maplibregl-marker").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const text = (el.innerText || "").replace(/\\s+/g, " ").trim();
      if (!text || !/[\\uAC00-\\uD7A3A-Za-z]/.test(text)) return;
      const x0 = r.left - canvasRect.left;
      const y0 = r.top - canvasRect.top;
      if (x0 + r.width < 0 || y0 + r.height < 0 || x0 > W || y0 > H) return;
      html_marker_text_count += 1;
      placedBoxes.push({ layer: "html-marker", x0, y0, x1: x0 + r.width, y1: y0 + r.height });
    });
  } catch (e) {}

  let text_text_overlap_placed = 0;
  for (let i = 0; i < placedBoxes.length; i++) {
    for (let j = i + 1; j < placedBoxes.length; j++) {
      const A = placedBoxes[i], B = placedBoxes[j];
      const ox = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0);
      const oy = Math.min(A.y1, B.y1) - Math.max(A.y0, B.y0);
      if (ox > 2 && oy > 2) text_text_overlap_placed += 1;
    }
  }

  const buildingKr = map.getLayer("building_kr_fill") ? map.queryRenderedFeatures({ layers: ["building_kr_fill"] }).length : 0;
  const buildingOmt = map.getLayer("building") ? map.queryRenderedFeatures({ layers: ["building"] }).length : 0;
  const subwayLayers = ["subway_overlay_station", "subway_overlay_station_transfer"].filter((id) => map.getLayer(id));
  const subway_station_count = subwayLayers.length ? map.queryRenderedFeatures({ layers: subwayLayers }).length : 0;
  return {
    label_count: legacyBoxes.length,
    overlap_or_clip,
    text_text_overlap,
    label_count_placed: placedBoxes.length,
    text_text_overlap_placed,
    icon_only_count,
    html_marker_text_count,
    place_icons,
    buildings: buildingKr + buildingOmt > 0,
    road_name_count,
    subway_station_count,
    render_ms,
  };
})()`;
