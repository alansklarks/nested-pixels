#!/usr/bin/env node
/**
 * Lightweight WebSocket/HTTP load generator for Pixel Canvas.
 *
 * Usage:
 *   npm run loadtest
 *   npm run loadtest -- --url=http://localhost:3000 --clients=100 --duration=15
 *
 * Authenticated players are optional because registration is rate-limited:
 *   npm run loadtest -- --clients=50 --players=5 --place=true
 */
import { io } from 'socket.io-client';
import { performance } from 'node:perf_hooks';

function args() {
  const result = {};
  for (const arg of process.argv.slice(2)) {
    const match = /^--([^=]+)(?:=(.*))?$/.exec(arg);
    if (match) {
      result[match[1]] = match[2] ?? 'true';
    }
  }
  return result;
}

const options = args();
const target = (options.url ?? process.env.LOAD_TEST_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const clients = Number(options.clients ?? 50);
const players = Math.min(Number(options.players ?? 0), clients);
const durationSec = Number(options.duration ?? 10);
const place = (options.place ?? 'true') === 'true';
const syncEveryMs = Number(options.sync ?? 0);

const stats = {
  events: 0,
  errors: [],
  initLatency: [],
  placeLatency: [],
  placeOk: 0,
  placeFailed: 0,
  syncLatency: [],
  pixelsReceived: 0,
};

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

async function registerPlayer(index) {
  const suffix = `${Date.now()}-${index}`;
  const response = await fetch(`${target}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: `load-${suffix}@example.com`,
      username: `load_${suffix.replaceAll('-', '_')}`.slice(0, 20),
      password: 'password123',
    }),
  });
  if (!response.ok) {
    throw new Error(`register failed (${response.status}): ${await response.text()}`);
  }
  const body = await response.json();
  return body.accessToken;
}

const tokens = [];
for (let i = 0; i < players; i += 1) {
  try {
    tokens.push(await registerPlayer(i));
  } catch (error) {
    console.warn(`Player ${i} registration skipped: ${error.message}`);
  }
}

const sockets = [];
const startedAt = performance.now();

for (let i = 0; i < clients; i += 1) {
  const token = tokens[i];
  const initStartedAt = performance.now();
  const socket = io(`${target}/canvas`, {
    auth: token ? { token } : {},
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
  });
  sockets.push(socket);

  socket.on('connect', () => {
    stats.events += 1;
  });
  socket.on('connect_error', (error) => {
    stats.events += 1;
    stats.errors.push(error.message);
  });
  socket.on('canvas:init', (state) => {
    stats.events += 1;
    stats.initLatency.push(performance.now() - initStartedAt);
    if (token && place) {
      const placeStartedAt = performance.now();
      const pixel = {
        x: Math.floor(Math.random() * 1000),
        y: Math.floor(Math.random() * 1000),
        color: Math.floor(Math.random() * 16),
      };
      socket.emit('pixel:place', pixel, (ack) => {
        stats.placeLatency.push(performance.now() - placeStartedAt);
        if (ack?.ok) stats.placeOk += 1;
        else stats.placeFailed += 1;
      });
    }
    if (syncEveryMs > 0) {
      const timer = setInterval(() => {
        if (!socket.connected) return;
        const syncStartedAt = performance.now();
        socket.emit('canvas:sync', (ack) => {
          stats.syncLatency.push(performance.now() - syncStartedAt);
          if (ack?.pixels) stats.pixelsReceived += 1;
        });
      }, syncEveryMs);
      socket.once('disconnect', () => clearInterval(timer));
    }
    void state;
  });
  socket.on('pixel:placed', () => {
    stats.events += 1;
  });
}

await new Promise((resolve) => setTimeout(resolve, durationSec * 1000));

const elapsedSec = (performance.now() - startedAt) / 1000;
const connected = sockets.filter((socket) => socket.connected).length;
for (const socket of sockets) {
  socket.disconnect();
}
console.log(
  JSON.stringify(
    {
      target,
      clients,
      players: tokens.length,
      durationSec: Number(elapsedSec.toFixed(2)),
      eventsPerSecond: Number((stats.events / elapsedSec).toFixed(1)),
      init: {
        samples: stats.initLatency.length,
        p50Ms: Number(percentile(stats.initLatency, 50).toFixed(1)),
        p95Ms: Number(percentile(stats.initLatency, 95).toFixed(1)),
      },
      place: {
        ok: stats.placeOk,
        failed: stats.placeFailed,
        p50Ms: Number(percentile(stats.placeLatency, 50).toFixed(1)),
        p95Ms: Number(percentile(stats.placeLatency, 95).toFixed(1)),
      },
      sync: {
        samples: stats.syncLatency.length,
        p50Ms: Number(percentile(stats.syncLatency, 50).toFixed(1)),
        p95Ms: Number(percentile(stats.syncLatency, 95).toFixed(1)),
      },
      pixelsReceived: stats.pixelsReceived,
      errors: stats.errors.slice(0, 5),
      errorCount: stats.errors.length,
      connectedAtEnd: connected,
    },
    null,
    2,
  ),
);
