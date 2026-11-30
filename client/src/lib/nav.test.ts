import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// Stub browser globals before importing the module under test.
class MemoryStorage {
  private store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  clear(): void {
    this.store.clear();
  }
}

const storage = new MemoryStorage();
(globalThis as any).sessionStorage = storage;
(globalThis as any).window = {
  location: { pathname: "/" },
};

const setPath = (path: string) => {
  (globalThis as any).window.location.pathname = path;
};

const {
  getUrlDepth,
  recordEntryPoint,
  pushNavPath,
  popNavPath,
  getLastNavPath,
  getEntryDepth,
  isDefaultHomePath,
  shouldAutoLand,
  markLanded,
  resetLanding,
} = await import("./nav");

beforeEach(() => {
  storage.clear();
  setPath("/");
});

// ---------- getUrlDepth ----------

test("getUrlDepth: root and /spoke are depth 0", () => {
  assert.equal(getUrlDepth("/"), 0);
  assert.equal(getUrlDepth("/spoke"), 0);
  assert.equal(getUrlDepth("/spoke/"), 0);
});

test("getUrlDepth: customer company root is depth 0", () => {
  assert.equal(getUrlDepth("/acme"), 0);
  assert.equal(getUrlDepth("/acme/"), 0);
});

test("getUrlDepth: /teams is depth 1", () => {
  assert.equal(getUrlDepth("/acme/teams"), 1);
  assert.equal(getUrlDepth("/acme/teams/"), 1);
});

test("getUrlDepth: group and team sub-wallboards are depth 2", () => {
  assert.equal(getUrlDepth("/acme/group/support"), 2);
  assert.equal(getUrlDepth("/acme/group/support/"), 2);
  assert.equal(getUrlDepth("/acme/team/sales"), 2);
  assert.equal(getUrlDepth("/acme/team/sales/"), 2);
});

test("getUrlDepth: a sub-wallboard's agent performance report is depth 3", () => {
  assert.equal(getUrlDepth("/acme/group/support/agents"), 3);
  assert.equal(getUrlDepth("/acme/group/support/agents/"), 3);
  assert.equal(getUrlDepth("/acme/team/sales/agents"), -1);
});

test("getUrlDepth: admin/login/reset paths are non-wallboard (-1)", () => {
  assert.equal(getUrlDepth("/admin"), -1);
  assert.equal(getUrlDepth("/admin/"), -1);
  assert.equal(getUrlDepth("/login"), -1);
  assert.equal(getUrlDepth("/reset-password"), -1);
});

test("getUrlDepth: unrecognized deep paths are -1", () => {
  assert.equal(getUrlDepth("/acme/group/support/extra"), -1);
  assert.equal(getUrlDepth("/acme/unknown/thing"), -1);
});

// ---------- recordEntryPoint ----------

test("recordEntryPoint: first load records the entry point", () => {
  setPath("/acme/group/support");
  recordEntryPoint();
  assert.equal(getEntryDepth(), 2);
  assert.equal(getLastNavPath(), "/acme/group/support");
});

test("recordEntryPoint: fresh load on shallower URL upgrades entry", () => {
  setPath("/acme/group/support");
  recordEntryPoint();
  assert.equal(getEntryDepth(), 2);

  setPath("/acme/teams");
  recordEntryPoint();
  assert.equal(getEntryDepth(), 1);

  setPath("/acme");
  recordEntryPoint();
  assert.equal(getEntryDepth(), 0);
});

test("recordEntryPoint: deeper load does not downgrade entry", () => {
  setPath("/acme");
  recordEntryPoint();
  assert.equal(getEntryDepth(), 0);

  setPath("/acme/group/support");
  recordEntryPoint();
  assert.equal(getEntryDepth(), 0);
});

test("recordEntryPoint: same-depth reload keeps existing entry", () => {
  setPath("/acme/team/sales");
  recordEntryPoint();
  setPath("/acme/group/support");
  recordEntryPoint();
  assert.equal(getEntryDepth(), 2);
  assert.equal(getLastNavPath(), "/acme/team/sales");
});

test("recordEntryPoint: non-wallboard paths are ignored", () => {
  setPath("/admin");
  recordEntryPoint();
  assert.equal(getEntryDepth(), -1);

  setPath("/acme/group/support");
  recordEntryPoint();
  setPath("/login");
  recordEntryPoint();
  assert.equal(getEntryDepth(), 2);
});

test("recordEntryPoint: in-app pushes do not affect entry depth", () => {
  setPath("/acme/group/support");
  recordEntryPoint();
  pushNavPath("/acme/team/sales");
  pushNavPath("/acme/group/other");
  assert.equal(getEntryDepth(), 2);
  assert.equal(getLastNavPath(), "/acme/group/other");
  // A reload on the deeper current URL still doesn't downgrade the entry.
  setPath("/acme/group/other");
  recordEntryPoint();
  assert.equal(getEntryDepth(), 2);
  assert.equal(getStackFirst(), "/acme/group/support");
});

function getStackFirst(): string {
  const raw = storage.getItem("nav_stack");
  return raw ? JSON.parse(raw)[0] : "";
}

// ---------- stack behavior ----------

test("push/pop: pop returns previous path, never empties the stack", () => {
  setPath("/acme");
  recordEntryPoint();
  pushNavPath("/acme/teams");
  pushNavPath("/acme/group/support");
  assert.equal(popNavPath(), "/acme/teams");
  assert.equal(popNavPath(), "/acme");
  assert.equal(popNavPath(), null);
  assert.equal(getLastNavPath(), "/acme");
});

test("pushNavPath: ignores non-wallboard paths and consecutive duplicates", () => {
  setPath("/acme");
  recordEntryPoint();
  pushNavPath("/admin");
  pushNavPath("/acme/teams");
  pushNavPath("/acme/teams");
  assert.equal(popNavPath(), "/acme");
  assert.equal(popNavPath(), null);
});

test("getEntryDepth: -1 when nothing recorded", () => {
  assert.equal(getEntryDepth(), -1);
});

// ---------- "My boards" landing ----------

test("getUrlDepth: /my-boards is a top-level hub (depth 0)", () => {
  assert.equal(getUrlDepth("/my-boards"), 0);
  assert.equal(getUrlDepth("/my-boards/"), 0);
});

test("isDefaultHomePath: only / and /spoke count as the default home", () => {
  assert.equal(isDefaultHomePath("/"), true);
  assert.equal(isDefaultHomePath("/spoke"), true);
  assert.equal(isDefaultHomePath("/spoke/"), true);
  assert.equal(isDefaultHomePath("/acme"), false);
  assert.equal(isDefaultHomePath("/acme/team/t1"), false);
  assert.equal(isDefaultHomePath("/my-boards"), false);
});

test("landing: fires once per tab session and re-arms on sign-in", () => {
  assert.equal(shouldAutoLand(), true);
  markLanded();
  assert.equal(shouldAutoLand(), false);
  resetLanding();
  assert.equal(shouldAutoLand(), true);
});
