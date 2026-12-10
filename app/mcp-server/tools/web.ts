const HTTP_TIMEOUT_MS = 8_000;
const EXCHANGE_URL = "https://open.er-api.com/v6/latest";
const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";

const WEATHER_CODES: Record<number, string> = {
  0: "ciel dégagé", 1: "plutôt dégagé", 2: "partiellement nuageux", 3: "couvert",
  45: "brouillard", 48: "brouillard givrant", 51: "bruine légère", 53: "bruine",
  55: "bruine dense", 61: "pluie faible", 63: "pluie", 65: "forte pluie",
  71: "neige faible", 73: "neige", 75: "forte neige", 80: "averses faibles",
  81: "averses", 82: "fortes averses", 95: "orage", 96: "orage avec grêle", 99: "orage violent",
};

async function getJson(url: string, params: Record<string, string | number>): Promise<any> {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  let response: Response;
  try {
    response = await fetch(`${url}?${query}`, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
  } catch (error) {
    const reason = (error as Error).name === "TimeoutError" ? "n'a pas répondu à temps" : `injoignable (${error})`;
    throw new Error(`Le service ${url} ${reason}.`);
  }
  if (!response.ok) {
    throw new Error(`Le service ${url} a répondu ${response.status} : ${(await response.text()).slice(0, 200)}`);
  }
  return response.json();
}

export async function getExchangeRate(base: string, target: string, amount = 1) {
  const from = base.trim().toUpperCase();
  const to = target.trim().toUpperCase();
  if (from === to) return { base: from, target: to, rate: 1, amount, converted: amount };
  const data = await getJson(`${EXCHANGE_URL}/${encodeURIComponent(from)}`, {});
  const rate: number | undefined = data?.rates?.[to];
  if (data?.result !== "success" || rate === undefined) throw new Error(`Devise inconnue ou non supportée : ${from} -> ${to}`);
  return {
    base: from,
    target: to,
    rate,
    date: data.time_last_update_utc,
    amount,
    converted: Math.round(amount * rate * 100) / 100,
    source: "open.er-api.com",
  };
}

const SITES: Record<string, { name: string; latitude: number; longitude: number }> = {
  toamasina: { name: "Toamasina", latitude: -18.149, longitude: 49.402 },
  antananarivo: { name: "Antananarivo", latitude: -18.879, longitude: 47.508 },
  ambatolampy: { name: "Ambatolampy", latitude: -19.383, longitude: 47.433 },
  antsirabe: { name: "Antsirabe", latitude: -19.866, longitude: 47.033 },
};

function locate(city: string) {
  const key = city.trim().toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const site = SITES[key];
  if (!site) {
    const names = Object.values(SITES).map((s) => s.name).join(", ");
    throw new Error(`Site inconnu : ${city}. Sites de l'exploitation : ${names}.`);
  }
  return site;
}

export async function getForecast(city: string, days = 3) {
  if (!Number.isInteger(days) || days < 1 || days > 16) throw new Error("days doit être un entier entre 1 et 16");
  const place = locate(city);
  const forecast = await getJson(FORECAST_URL, {
    latitude: place.latitude,
    longitude: place.longitude,
    daily: "precipitation_sum,precipitation_probability_max,temperature_2m_min,temperature_2m_max,weather_code",
    forecast_days: days,
    timezone: "auto",
  });
  const daily = forecast?.daily ?? {};
  return {
    city: place.name,
    days: (daily.time ?? []).map((date: string, i: number) => ({
      date,
      pluie_mm: daily.precipitation_sum[i],
      probabilite_pluie_pct: daily.precipitation_probability_max[i],
      temp_min_c: daily.temperature_2m_min[i],
      temp_max_c: daily.temperature_2m_max[i],
      conditions: WEATHER_CODES[daily.weather_code[i]] ?? "inconnu",
    })),
    source: "Open-Meteo",
  };
}
