import "server-only"

export async function requestEsp32(path: string, method: "GET" | "POST" = "GET") {
  const base = process.env.ESP32_BASE_URL ?? "http://192.168.1.74"
  return fetch(new URL(path, base), {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  })
}
