import test from "node:test";
import assert from "node:assert/strict";
import { createGoogleAutoSync } from "../src/data/google-auto-sync.js";

const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

test("automatic sync debounces changes and queues only the newest plan while writing", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const calls = [],
    releases = [];
  const engine = createGoogleAutoSync({
    connected: () => true,
    onChange: () => {},
    sync: async (value) => {
      calls.push(value);
      await new Promise((resolve) => releases.push(resolve));
    },
  });
  t.after(() => engine.dispose());
  engine.update({ tasks: ["first"] });
  engine.start();
  t.mock.timers.tick(0);
  await settle();
  engine.update({ tasks: ["second"] });
  engine.update({ tasks: ["latest"], events: ["meeting"] });
  t.mock.timers.tick(1000);
  assert.equal(calls.length, 1);
  releases.shift()();
  await settle();
  t.mock.timers.tick(800);
  await settle();
  assert.deepEqual(calls[1], { tasks: ["latest"], events: ["meeting"] });
  releases.shift()();
  await settle();
  engine.update({ tasks: ["latest"], events: ["meeting"] });
  t.mock.timers.tick(5000);
  await settle();
  assert.equal(calls.length, 2);
});

test("expired authorization waits for reconnect; pause and disposal prevent later writes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let connected = false,
    calls = 0;
  const states = [];
  const engine = createGoogleAutoSync({
    connected: () => connected,
    onChange: (s) => states.push(s),
    sync: async () => {
      calls++;
    },
  });
  engine.update({ tasks: ["a"] });
  engine.start();
  t.mock.timers.tick(0);
  await settle();
  assert.equal(states.at(-1).status, "reconnect");
  assert.equal(calls, 0);
  connected = true;
  engine.retry();
  t.mock.timers.tick(0);
  await settle();
  assert.equal(calls, 1);
  engine.pause();
  engine.update({ tasks: ["b"] });
  t.mock.timers.tick(2000);
  await settle();
  assert.equal(calls, 1);
  engine.start();
  engine.dispose();
  t.mock.timers.tick(2000);
  await settle();
  assert.equal(calls, 1);
});

test("temporary sync failure is retried without marking the failed plan saved", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let calls = 0;
  const states = [];
  const engine = createGoogleAutoSync({
    connected: () => true,
    onChange: (s) => states.push(s),
    sync: async () => {
      if (++calls === 1) throw Error("Network unavailable");
    },
  });
  t.after(() => engine.dispose());
  engine.update({ tasks: ["a"] });
  engine.start();
  t.mock.timers.tick(0);
  await settle();
  assert.equal(states.at(-1).status, "error");
  t.mock.timers.tick(30000);
  await settle();
  assert.equal(calls, 2);
  assert.equal(states.at(-1).status, "synced");
});
