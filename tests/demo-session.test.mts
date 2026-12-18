import assert from "node:assert/strict";
import test from "node:test";
import {
  DEMO_SESSION_ID_PATTERN,
  demoCookieSecret,
  newDemoSessionId,
  signDemoSessionToken,
  verifyDemoSessionToken,
} from "../src/lib/demo-session.ts";

const env = {
  NODE_ENV: "test",
  DEMO_COOKIE_SECRET: "test-demo-cookie-password-0123456789",
};

test("mints ids that match the tenant id shape", () => {
  const id = newDemoSessionId();
  assert.match(id, DEMO_SESSION_ID_PATTERN);
  assert.notEqual(newDemoSessionId(), id);
});

test("a signed cookie round-trips to its session id", () => {
  const id = newDemoSessionId();
  const token = signDemoSessionToken(id, env);
  assert.ok(token);
  assert.notEqual(token, id);
  assert.equal(verifyDemoSessionToken(token, env), id);
});

test("rejects unsigned, tampered and malformed cookies", () => {
  const id = newDemoSessionId();
  const token = signDemoSessionToken(id, env);
  assert.ok(token);
  assert.equal(verifyDemoSessionToken(id, env), null, "a bare legacy id is not trusted");
  assert.equal(verifyDemoSessionToken(`${id}.forged`, env), null);
  const [sessionId, signature] = token.split(".");
  const flipped = `${signature.slice(0, -1)}${signature.endsWith("A") ? "B" : "A"}`;
  assert.equal(verifyDemoSessionToken(`${sessionId}.${flipped}`, env), null);
  assert.equal(verifyDemoSessionToken(`${token}.extra`, env), null);
  assert.equal(verifyDemoSessionToken("", env), null);
  assert.equal(verifyDemoSessionToken(null, env), null);
  assert.equal(verifyDemoSessionToken("s_short.signature", env), null);
});

test("a signature cannot be moved to another tenant", () => {
  const first = newDemoSessionId();
  const second = newDemoSessionId();
  const token = signDemoSessionToken(first, env);
  assert.ok(token);
  const signature = token.slice(token.lastIndexOf(".") + 1);
  assert.equal(verifyDemoSessionToken(`${second}.${signature}`, env), null);
});

test("production without a signing key fails closed", () => {
  const production = { NODE_ENV: "production" };
  assert.equal(demoCookieSecret(production), null);
  assert.equal(signDemoSessionToken(newDemoSessionId(), production), null);
  assert.equal(
    verifyDemoSessionToken("s_00000000000000000000000000000000.signature", production),
    null,
  );
  // The WorkOS cookie password already in the deployment is an acceptable key.
  const productionWithWorkos = {
    NODE_ENV: "production",
    WORKOS_COOKIE_PASSWORD: "workos-cookie-password",
  };
  assert.equal(demoCookieSecret(productionWithWorkos), "workos-cookie-password");
  const id = newDemoSessionId();
  const token = signDemoSessionToken(id, productionWithWorkos);
  assert.ok(token);
  assert.equal(verifyDemoSessionToken(token, productionWithWorkos), id);
});
