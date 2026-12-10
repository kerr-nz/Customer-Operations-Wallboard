import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEnlightenCallUrl, buildEnlightenExploreUrl, normalizeEnlightenBaseUrl } from "./enlighten";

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

test("builds the call viewer link for a single call ID", () => {
  assert.equal(
    buildEnlightenCallUrl("https://artifact.youspoke.app", "c14b5769-e213-5487-9cbd-78b6b358db0d"),
    "https://artifact.youspoke.app/viewer?interaction_id=c14b5769-e213-5487-9cbd-78b6b358db0d",
  );
  assert.equal(
    buildEnlightenCallUrl("https://example.com/enlighten/?x=1#h", "a b&c=d"),
    "https://example.com/enlighten/viewer?interaction_id=a+b%26c%3Dd",
  );
  assert.equal(buildEnlightenCallUrl("https://artifact.youspoke.app", ""), null);
  assert.equal(buildEnlightenCallUrl("https://artifact.youspoke.app", "   "), null);
  assert.equal(buildEnlightenCallUrl("", "abc"), null);
  assert.equal(buildEnlightenCallUrl("javascript:alert(1)", "abc"), null);
});
