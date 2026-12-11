import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { KO_TEXT, POI_NAME_TEXT, SHOP_TEXT } from "./mapLabelText";

const require = createRequire(import.meta.url);
const { expression } = require("@maplibre/maplibre-gl-style-spec") as {
  expression: {
    createExpression: (
      expr: unknown,
      spec: { type: string; "property-type": string; expression: { interpolated: boolean; parameters: string[] } },
    ) => {
      result: string;
      value: {
        evaluate: (ctx: { zoom: number }, feature: { type: number; properties: Record<string, unknown> }) => string;
      };
    };
  };
};

function evalText(expr: unknown, zoom: number, properties: Record<string, unknown>): string {
  const compiled = expression.createExpression(expr, {
    type: "string",
    "property-type": "data-driven",
    expression: { interpolated: false, parameters: ["zoom", "feature"] },
  });
  assert.equal(compiled.result, "success");
  return compiled.value.evaluate({ zoom }, { type: 1, properties });
}

describe("mapLabelText expressions", () => {
  it("hides Latin-only names below z17 and shows them at z17+", () => {
    assert.equal(evalText(KO_TEXT, 16, { name: "Starbucks" }), "");
    assert.equal(evalText(KO_TEXT, 17, { name: "Starbucks" }), "Starbucks");
    assert.equal(evalText(KO_TEXT, 16, { name: "Starbucks", "name:ko": "스타벅스" }), "스타벅스");
  });

  it("keeps mixed Hangul + digit/Latin names below z17", () => {
    assert.equal(evalText(KO_TEXT, 16, { name: "24시국밥" }), "24시국밥");
    assert.equal(evalText(KO_TEXT, 16, { name: "63빌딩" }), "63빌딩");
  });

  it("hides long descriptive names at ALL zooms", () => {
    const blurb = "Cool street of trendy brand stores and eats";
    assert.equal(evalText(KO_TEXT, 16, { name: blurb }), "");
    assert.equal(evalText(KO_TEXT, 17, { name: blurb }), "");
    assert.equal(evalText(POI_NAME_TEXT, 18, { name: blurb }), "");
  });

  it("hides convenience store text below z17 (icon-only) and shows at z17+", () => {
    assert.equal(evalText(SHOP_TEXT, 16, { name: "GS25 성수이로점", subclass: "convenience" }), "");
    assert.equal(evalText(SHOP_TEXT, 16, { name: "세븐일레븐" }), "");
    assert.equal(evalText(SHOP_TEXT, 16, { name: "이마트24 역삼점" }), "");
    assert.equal(evalText(SHOP_TEXT, 16, { name: "CU" }), "");
    assert.equal(evalText(SHOP_TEXT, 17, { name: "세븐일레븐" }), "세븐일레븐");
    assert.equal(evalText(SHOP_TEXT, 17, { name: "GS25 성수이로점", subclass: "convenience" }), "GS25 성수이로점");
  });
});
