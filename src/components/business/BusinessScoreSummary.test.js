import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

let server;
let Summary;
before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL("../../../", import.meta.url)), configFile: false, logLevel: "silent",
    appType: "custom", server: { middlewareMode: true, hmr: false, ws: false },
  });
  Summary = (await server.ssrLoadModule("/src/components/business/BusinessScoreSummary.jsx")).default;
});
after(async () => { await server?.close(); });

function indicator(value, loading = false) {
  const html = renderToStaticMarkup(React.createElement(Summary, {
    business: { company_name: "Barbería de prueba", score: value }, loading,
  }));
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(text, /BUSINESS SCORE — Evaluación pendiente Sin resultado verificado/);
  const [, crm] = text.split("Indicador histórico de la ficha CRM");
  assert.ok(crm);
  return crm.trim();
}

test("a positive CRM integer stays in the profile without a scale or certified receipt", () => {
  assert.equal(indicator(735), "735");
  assert.equal(indicator(-1), "-1");
});

test("stored zero remains visible with its default-value provenance", () => {
  assert.equal(indicator(0), "0 La ficha utiliza 0 como valor inicial.");
});

test("missing CRM data and a pending profile read have distinct states", () => {
  for (const value of [null, undefined]) assert.equal(indicator(value), "Sin dato");
  assert.equal(indicator(735, true), "Consultando…");
});

test("unexpected database representations cannot become an apparent score", () => {
  for (const value of ["", "0", "735", "20/100", false, {}, NaN, Infinity, 4.5, 2147483648]) {
    assert.equal(indicator(value), "Formato no reconocido");
  }
});
