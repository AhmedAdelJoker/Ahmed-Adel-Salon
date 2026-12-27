'use strict';

// Pure Content-Security-Policy builder for the Electron shell. Kept free of
// Electron/Node dependencies so it can be checked with plain `node -e`.

const DEFAULT_BACKEND_PORT = '8000';

// Vite dev server (HTTP page + HMR websocket) on both loopback spellings.
const DEV_SERVER_ORIGINS = [
  'http://localhost:5173',
  'ws://localhost:5173',
  'http://127.0.0.1:5173',
  'ws://127.0.0.1:5173',
];

// Anything that is not a valid TCP port falls back to the backend default.
function normalizePort(rawPort) {
  const port = String(rawPort == null ? '' : rawPort).trim();
  const numeric = Number(port);
  if (!/^\d{1,5}$/.test(port) || numeric < 1 || numeric > 65535) return DEFAULT_BACKEND_PORT;
  return String(numeric);
}

function buildApiOrigins(rawPort) {
  const port = normalizePort(rawPort);
  return [
    `http://127.0.0.1:${port}`,
    `ws://127.0.0.1:${port}`,
    `http://localhost:${port}`,
    `ws://localhost:${port}`,
  ];
}

function buildDevOrigins() {
  return DEV_SERVER_ORIGINS.slice();
}

// connect-src is the only directive that varies: the backend (REST + websocket
// notifications) and, in development, the Vite server with its HMR socket.
function buildCsp({ apiOrigins = [], devOrigins = [] } = {}) {
  const connectSrc = ["'self'", ...apiOrigins, ...devOrigins].join(' ');
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: http: https:",
    `connect-src ${connectSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-src 'none'",
    "form-action 'self'",
  ].join('; ');
}

module.exports = { buildCsp, buildApiOrigins, buildDevOrigins, normalizePort, DEFAULT_BACKEND_PORT };
