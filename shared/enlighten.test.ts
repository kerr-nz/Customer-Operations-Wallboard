import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEnlightenExploreUrl, normalizeEnlightenBaseUrl } from "./enlighten";

test("builds today's sentiment explore links from the base address", () => {
  assert.equal(
    buildEnlightenExploreUrl("https://artifact.youspoke.app", "negative"),
    "https://artifact.youspoke.app/explore?time_range=today&sentiment=negative",
  );
  assert.equal(
    buildEnlightenExploreUrl("https://artifact.youspoke.app/", "positive"),
    "https://artifact.youspoke.app/explore?time_range=today&sentiment=positive",
  );
  assert.equal(
    buildEnlightenExploreUrl("https://example.com/enlighten/?x=1#h", "positive"),
    "https://example.com/enlighten/explore?time_range=today&sentiment=positive",
  );
});

test("rejects empty and non-http(s) base addresses", () => {
  for (const bad of ["", "   ", "javascript:alert(1)", "ftp://example.com", "not a url", "data:text/html,hi"]) {
    assert.equal(normalizeEnlightenBaseUrl(bad), null, bad);
    assert.equal(buildEnlightenExploreUrl(bad, "negative"), null, bad);
  }
  assert.equal(normalizeEnlightenBaseUrl(" http://localhost:3000/ "), "http://localhost:3000");
});
