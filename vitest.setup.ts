import { afterEach, vi } from "vitest";

// `server-only` throws outside a React Server Components build. Unit tests run server modules
// directly, so the marker is neutralised here.
vi.mock("server-only", () => ({}));

// Component tests (`*.test.tsx`, jsdom) unmount after each test. Loaded lazily so node-only tests
// never pull in React DOM.
afterEach(async () => {
  if (typeof document === "undefined") return;
  const { cleanup } = await import("@testing-library/react");
  cleanup();
  // Lists are remembered per history entry in sessionStorage (src/components/list): each test
  // starts on a fresh entry with nothing remembered.
  window.sessionStorage.clear();
  window.history.replaceState(null, "");
});
