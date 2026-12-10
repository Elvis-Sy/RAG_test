import { getExchangeRate, getForecast } from "../app/mcp-server/tools/web.js";

async function check(label: string, fn: () => Promise<unknown>): Promise<void> {
  const start = Date.now();
  try {
    const result = await fn();
    console.log(`OK   ${label} (${Date.now() - start} ms)\n${JSON.stringify(result, null, 1)}\n`);
  } catch (error) {
    console.log(`ERR  ${label} (${Date.now() - start} ms) -> ${(error as Error).message}\n`);
  }
}

await check("105 € en ariary", () => getExchangeRate("EUR", "MGA", 105));
await check("météo Antsirabe sur 2 jours", () => getForecast("Antsirabe", 2));

await check("devise inconnue (erreur attendue)", () => getExchangeRate("EUR", "XYZ"));
await check("site inconnu (erreur attendue)", () => getForecast("Paris"));
await check("trop de jours (erreur attendue)", () => getForecast("Antsirabe", 40));
