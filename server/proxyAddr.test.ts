import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const proxyaddr = require("proxy-addr");
const express = require("express");

test("IPv6 trust subnets do not accidentally trust unrelated IPv4 clients", () => {
  for (const subnet of ["::ffff:10.0.0.0/8", "::/1"]) {
    const trust = proxyaddr.compile([subnet]);
    assert.equal(trust("203.0.113.9"), false, subnet);
    assert.equal(
      proxyaddr({
        socket: { remoteAddress: "203.0.113.9" },
        headers: { "x-forwarded-for": "198.51.100.7" },
      }, trust),
      "203.0.113.9",
      "an untrusted client must not be able to spoof its address",
    );
  }
});

test("correctly mapped IPv6 trust subnets still match their IPv4 range", () => {
  const trust = proxyaddr.compile(["::ffff:10.0.0.0/104"]);
  assert.equal(trust("10.1.2.3"), true);
  assert.equal(trust("203.0.113.9"), false);
});

test("Express and raw WebSocket requests retain trusted internal proxy handling", () => {
  const app = express();
  const subnets = ["loopback", "linklocal", "uniquelocal"];
  app.set("trust proxy", subnets);
  const request = {
    socket: { remoteAddress: "127.0.0.1" },
    headers: { "x-forwarded-for": "198.51.100.7, 203.0.113.9, 10.1.2.3" },
  };
  assert.equal(proxyaddr(request, subnets), "203.0.113.9");
  assert.equal(proxyaddr(request, app.get("trust proxy fn")), "203.0.113.9");
});
