/**
 * Shared MapLibre text-field helpers for place labels.
 */

/** Prefer Korean name fields from OpenMapTiles. */
export const KO_TEXT_RAW: unknown = [
  "coalesce",
  ["get", "name:ko"],
  ["get", "name:nonlatin"],
  ["get", "name"],
];

/** Prefer Korean (name:ko / nonlatin) so Latin-only name is last resort. */
export const SHOP_TEXT_RAW: unknown = [
  "coalesce",
  ["get", "name:ko"],
  ["get", "name:nonlatin"],
  ["get", "name"],
];

/**
 * Strip parenthetical bilingual / branch suffixes: "이름 (English)", "타워(타워2)".
 * Always strip when a paren is present (not only for long names).
 */
export function stripParenName(rawExpr: unknown): unknown {
  return [
    "let",
    "raw",
    ["to-string", ["coalesce", rawExpr, ""]],
    [
      "case",
      [">=", ["index-of", "(", ["var", "raw"]], 0],
      ["slice", ["var", "raw"], 0, ["index-of", "(", ["var", "raw"]]],
      [">=", ["index-of", "（", ["var", "raw"]], 0],
      ["slice", ["var", "raw"], 0, ["index-of", "（", ["var", "raw"]]],
      ["var", "raw"],
    ],
  ];
}

/** @deprecated alias — use stripParenName */
export function stripLongParenName(rawExpr: unknown): unknown {
  return stripParenName(rawExpr);
}

/**
 * Truncate very long labels for 2-line wrap + ellipsis.
 * Korean short names pass through; MapLibre text-max-width handles soft wrap.
 */
export function truncateLongLabel(rawExpr: unknown, maxLen = 20): unknown {
  return [
    "let",
    "s",
    ["to-string", ["coalesce", rawExpr, ""]],
    [
      "case",
      [">", ["length", ["var", "s"]], maxLen],
      ["concat", ["slice", ["var", "s"], 0, maxLen - 1], "…"],
      ["var", "s"],
    ],
  ];
}

/**
 * Convenience store match (OSM subclass or Korean convenience brand prefix).
 * Used to suppress text below z17 (icon-only) and deprioritize in sort-key.
 */
export const IS_CONVENIENCE_EXPR: unknown = [
  "let",
  "cn",
  ["to-string", ["coalesce", ["get", "name:ko"], ["get", "name"], ""]],
  [
    "any",
    ["==", ["get", "subclass"], "convenience"],
    ["==", ["slice", ["var", "cn"], 0, 4], "GS25"],
    ["==", ["slice", ["var", "cn"], 0, 2], "CU"],
    ["==", ["slice", ["var", "cn"], 0, 5], "세븐일레븐"],
    ["==", ["slice", ["var", "cn"], 0, 5], "이마트24"],
    ["==", ["slice", ["var", "cn"], 0, 4], "미니스톱"],
    ["==", ["slice", ["var", "cn"], 0, 2], "씨유"],
    ["==", ["slice", ["var", "cn"], 0, 8], "7-Eleven"],
    ["==", ["slice", ["var", "cn"], 0, 8], "7-ELEVEN"],
  ],
];

/**
 * True when a feature has no name:ko / name:nonlatin and its string appears
 * Latin/ASCII-only (first, middle, and last code units below U+1100 Hangul Jamo).
 */
function isLatinOnlyExpr(varName: string): unknown {
  return [
    "all",
    ["==", ["length", ["to-string", ["coalesce", ["get", "name:ko"], ""]]], 0],
    ["==", ["length", ["to-string", ["coalesce", ["get", "name:nonlatin"], ""]]], 0],
    [">", ["length", ["var", varName]], 0],
    ["<", ["slice", ["var", varName], 0, 1], "\u1100"],
    ["<", ["slice", ["var", varName], -1], "\u1100"],
    [
      "<",
      [
        "slice",
        ["var", varName],
        ["floor", ["/", ["length", ["var", varName]], 2]],
        ["+", ["floor", ["/", ["length", ["var", varName]], 2]], 1],
      ],
      "\u1100",
    ],
  ];
}

/**
 * True for long descriptive strings (e.g. "Cool street of trendy brand stores and eats"):
 * Latin-only with spaces and length > 20, or any sentence-like name > 26 chars with a space.
 */
function isLongDescriptionExpr(varName: string): unknown {
  return [
    "any",
    [
      "all",
      isLatinOnlyExpr(varName),
      [">", ["length", ["var", varName]], 20],
      [">=", ["index-of", " ", ["var", varName]], 0],
    ],
    [
      "all",
      [">", ["length", ["var", varName]], 26],
      [">=", ["index-of", " ", ["var", varName]], 0],
    ],
  ];
}

function buildFilteredText(
  rawExpr: unknown,
  opts: { hideLatin: boolean; hideConvenience?: boolean; maxLen?: number },
): unknown {
  const truncated: unknown = opts.maxLen
    ? [
        "case",
        [">", ["length", ["var", "s"]], opts.maxLen],
        ["concat", ["slice", ["var", "s"], 0, opts.maxLen - 1], "…"],
        ["var", "s"],
      ]
    : ["var", "s"];

  const hideConditions: unknown[] = [isLongDescriptionExpr("s")];
  if (opts.hideLatin) hideConditions.push(isLatinOnlyExpr("s"));
  if (opts.hideConvenience) hideConditions.push(IS_CONVENIENCE_EXPR);

  return [
    "let",
    "s",
    stripParenName(rawExpr),
    ["case", ["any", ...hideConditions], "", truncated],
  ];
}

/**
 * Zoom-aware text-field expression:
 * - Always hides long descriptive names (e.g. English tour blurbs) at all zooms.
 * - Below z17: hides Latin-only names (when no name:ko) and optional convenience text (icon-only).
 * - At z17+: shows Latin-only and convenience store names.
 */
export function buildPlaceTextExpr(
  rawExpr: unknown,
  opts?: { maxLen?: number; hideConvenienceBelowZ17?: boolean },
): unknown {
  return [
    "step",
    ["zoom"],
    buildFilteredText(rawExpr, {
      hideLatin: true,
      hideConvenience: opts?.hideConvenienceBelowZ17,
      maxLen: opts?.maxLen,
    }),
    17,
    buildFilteredText(rawExpr, {
      hideLatin: false,
      hideConvenience: false,
      maxLen: opts?.maxLen,
    }),
  ];
}

export const KO_TEXT_PLAIN: unknown = stripParenName(KO_TEXT_RAW);
export const KO_TEXT: unknown = buildPlaceTextExpr(KO_TEXT_RAW);
/** Prefer KO; icon-only for Latin-only & convenience below z17; cap ~10 chars. */
export const SHOP_TEXT: unknown = buildPlaceTextExpr(SHOP_TEXT_RAW, {
  maxLen: 10,
  hideConvenienceBelowZ17: true,
});
export const GEOJSON_NAME_TEXT: unknown = buildPlaceTextExpr(["get", "name"]);
/** Sangga/tour names with same short cap & Latin/convenience rules as shops. */
export const POI_NAME_TEXT: unknown = buildPlaceTextExpr(["get", "name"], {
  maxLen: 10,
  hideConvenienceBelowZ17: true,
});

/**
 * Dong / neighbourhood labels: ensure a 동/가/리 suffix so they don't share
 * the exact string with a station name (공덕 vs 공덕동). Keep exceptions like 여의도.
 */
export const DONG_TEXT: unknown = [
  "let",
  "base",
  stripParenName(KO_TEXT_RAW),
  [
    "case",
    ["==", ["var", "base"], ""],
    "",
    [
      "match",
      ["var", "base"],
      ["종로", "을지로", "세종로", "테헤란로"],
      true,
      false,
    ],
    ["var", "base"],
    [
      "match",
      ["slice", ["var", "base"], ["-", ["length", ["var", "base"]], 1]],
      ["동", "가", "리", "로"],
      true,
      false,
    ],
    ["var", "base"],
    // 공덕→공덕동, 여의도→여의도동 so station short names stay unique
    ["concat", ["var", "base"], "동"],
  ],
];

/** Shared collision padding: denser placement without allow-overlap. */
export const PLACE_TEXT_PADDING: unknown = [
  "interpolate",
  ["linear"],
  ["zoom"],
  11,
  2.5,
  13,
  2,
  14,
  1.8,
  15,
  1.6,
  16,
  1.2,
];

export const PLACE_VARIABLE_ANCHOR = ["right", "left", "top", "bottom"] as const;
/** POI icon+name: left/right only (Kakao — no top/bottom drift). Prefer name right of icon. */
export const POI_VARIABLE_ANCHOR = ["left", "right"] as const;
export const ADMIN_VARIABLE_ANCHOR = ["center", "top", "bottom"] as const;
/** 23px badge → ~11.5px radius + gap; keep tight so z17 shop density holds. */
export const ICON_TEXT_RADIAL_OFFSET = 1.05;
/** Shop/POI name wrap ≈ 8–10 Hangul chars. */
export const POI_TEXT_MAX_WIDTH = 5;
