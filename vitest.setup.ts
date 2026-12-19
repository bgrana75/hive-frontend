import { vi } from "vitest";

// `server-only` throws outside a React Server Components build. Unit tests run server modules
// directly, so the marker is neutralised here.
vi.mock("server-only", () => ({}));
