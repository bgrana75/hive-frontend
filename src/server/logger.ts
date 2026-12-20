import "server-only";

/**
 * The one logger for server processes that run outside a request (the ingest job). One line per
 * event: ISO time, level, scope, message; errors go to stderr. Never pass secrets, connection
 * strings or content bodies.
 */
export interface Logger {
  info(message: string): void;
  error(message: string): void;
}

export function createLogger(
  scope: string,
  { out = console.log, err = console.error }: { out?: (line: string) => void; err?: (line: string) => void } = {},
): Logger {
  const format = (level: string, message: string) =>
    `${new Date().toISOString()} ${level} [${scope}] ${message}`;
  return {
    info: (message) => out(format("info", message)),
    error: (message) => err(format("error", message)),
  };
}
