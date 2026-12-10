import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEnlightenCallUrl, enlightenCallHref, buildEnlightenExploreUrl, enlightenTimeRangeParam, normalizeEnlightenBaseUrl } from "./enlighten";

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

test("builds per-user sentiment links with the email safely encoded", () => {
  assert.equal(
    buildEnlightenExploreUrl("https://artifact.youspoke.app", "negative", { userEmail: "kristina.labayen+abc@spokephone.com" }),
    "https://artifact.youspoke.app/explore?user_email=kristina.labayen%2Babc%40spokephone.com&time_range=today&sentiment=negative",
  );
  assert.equal(
    buildEnlightenExploreUrl("https://artifact.youspoke.app", "positive", { userEmail: " a&b=c@x.io " }),
    "https://artifact.youspoke.app/explore?user_email=a%26b%3Dc%40x.io&time_range=today&sentiment=positive",
  );
  // A user without a known email gets no link (never a company-wide one).
  assert.equal(buildEnlightenExploreUrl("https://artifact.youspoke.app", "positive", { userEmail: "" }), null);
  assert.equal(buildEnlightenExploreUrl("https://artifact.youspoke.app", "positive", { userEmail: null }), null);
  assert.equal(buildEnlightenExploreUrl("", "positive", { userEmail: "a@b.c" }), null);
});

test("uses Enlighten's custom range for exact report dates", () => {
  assert.equal(
    buildEnlightenExploreUrl("https://artifact.youspoke.app", "positive", {
      userEmail: "a@b.co",
      timeRange: { from: "2026-12-01", to: "2026-12-07" },
    }),
    "https://artifact.youspoke.app/explore?user_email=a%40b.co&time_range=custom%3A2026-12-01%3A2026-12-07&sentiment=positive",
  );
  assert.equal(enlightenTimeRangeParam("today"), "today");
  assert.equal(enlightenTimeRangeParam({ from: "2026-12-09", to: "2026-12-09" }), "custom:2026-12-09:2026-12-09");
  assert.equal(enlightenTimeRangeParam({ from: "2026-12-09", to: "2026-12-01" }), null);
  assert.equal(enlightenTimeRangeParam({ from: "12/01/2026", to: "2026-12-01" }), null);
  assert.equal(buildEnlightenExploreUrl("https://artifact.youspoke.app", "positive", { timeRange: { from: "x", to: "y" } }), null);
});

test("enlightenCallHref only links finished calls that have a sentiment", () => {
  const base = "https://artifact.youspoke.app";
  const done = { id: "abc", status: "ended" as const, duration: 42, sentiment: "Positive" as const };
  assert.equal(enlightenCallHref(base, done), "https://artifact.youspoke.app/viewer?interaction_id=abc");
  assert.ok(enlightenCallHref(base, { ...done, sentiment: "Neutral" }));
  assert.ok(enlightenCallHref(base, { ...done, sentiment: "Negative" }));
  // No sentiment → no link.
  assert.equal(enlightenCallHref(base, { ...done, sentiment: null }), null);
  assert.equal(enlightenCallHref(base, { ...done, status: "missed", sentiment: null }), null);
  // Live calls never link, even with a sentiment.
  assert.equal(enlightenCallHref(base, { ...done, status: "active", duration: null }), null);
  assert.equal(enlightenCallHref(base, { ...done, status: "answered", duration: null }), null);
  // Cleared setting or missing ID → no link.
  assert.equal(enlightenCallHref(null, done), null);
  assert.equal(enlightenCallHref("", done), null);
  assert.equal(enlightenCallHref(base, { ...done, id: "" }), null);
});
