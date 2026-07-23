/* ============================================================
   Steep Ravine Tide Watch
   Data: NOAA CO-OPS (tide predictions) + Open-Meteo (weather & marine)
   No API keys required — both are free, CORS-enabled public APIs.
   ============================================================ */

const NOAA_STATION = "9414958"; // Bolinas, Bolinas Lagoon — nearest NOAA harmonic station to Steep Ravine
const SITE_LAT = 37.884113;
const SITE_LON = -122.628116;
const FORECAST_DAYS = 14;
const MARGINAL_CEILING = 0.5; // ft — anything above this, vents are considered submerged

/* ---------------- Pacific-time helpers ----------------
   All tide + weather data is requested in America/Los_Angeles local time.
   We store every timestamp as a "naive" Date object whose local getters
   (getHours, getDay, toLocaleDateString, etc.) directly reflect the
   Pacific wall-clock value — regardless of the visitor's own timezone. */

function pacificNowParts() {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
  });
  const parts = {};
  fmt.formatToParts(new Date()).forEach(p => { if (p.type !== "literal") parts[p.type] = parseInt(p.value, 10); });
  return parts;
}

function pacificNow() {
  const p = pacificNowParts();
  const h = p.hour === 24 ? 0 : p.hour;
  return new Date(p.year, p.month - 1, p.day, h, p.minute, p.second);
}

function pacificDateStamp(dateObjPacific) {
  // dateObjPacific already a "naive Pacific" Date -> YYYYMMDD for NOAA API
  const y = dateObjPacific.getFullYear();
  const m = String(dateObjPacific.getMonth() + 1).padStart(2, "0");
  const d = String(dateObjPacific.getDate()).padStart(2, "0");
  return `${y}${m}${d}`;
}

function parseNoaaTime(t) {
  // "YYYY-MM-DD HH:MM"
  const [d, tm] = t.split(" ");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = tm.split(":").map(Number);
  return new Date(y, mo - 1, da, h, mi);
}

function parseIsoLocal(s) {
  // "YYYY-MM-DDTHH:MM"
  const [d, tm] = s.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = tm.split(":").map(Number);
  return new Date(y, mo - 1, da, h, mi || 0);
}

function fmtDateLong(d) { return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }); }
function fmtDateShort(d) { return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }); }
function fmtTime(d) { return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }); }

function fmtCountdown(ms) {
  if (ms <= 0) return "underway now";
  const mins = Math.round(ms / 60000);
  const days = Math.floor(mins / 1440);
  const hrs = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  const bits = [];
  if (days) bits.push(`${days}d`);
  if (hrs || days) bits.push(`${hrs}h`);
  bits.push(`${m}m`);
  return `in ${bits.join(" ")}`;
}

/* ---------------- NOAA tide fetch ---------------- */

async function fetchTideSeries(beginStamp, endStamp) {
  const url = `https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=predictions&application=SteepRavineTideWatch&begin_date=${beginStamp}&end_date=${endStamp}&datum=MLLW&station=${NOAA_STATION}&time_zone=lst_ldt&units=english&interval=6&format=json`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`NOAA responded ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "NOAA API error");
  if (!data.predictions || !data.predictions.length) throw new Error("No prediction data returned");
  return data.predictions.map(p => ({ t: parseNoaaTime(p.t), v: parseFloat(p.v) }));
}

/* ---------------- Window computation ---------------- */

function computeWindows(series) {
  const windows = [];
  let cur = null;
  for (const p of series) {
    if (p.v <= MARGINAL_CEILING) {
      if (!cur) cur = [];
      cur.push(p);
    } else if (cur) {
      windows.push(finalizeWindow(cur));
      cur = null;
    }
  }
  if (cur) windows.push(finalizeWindow(cur));
  return windows;
}

function finalizeWindow(pts) {
  let min = pts[0];
  for (const p of pts) if (p.v < min.v) min = p;
  const start = pts[0].t, end = pts[pts.length - 1].t;
  let tier = "marginal";
  if (min.v <= -1.0) tier = "prime";
  else if (min.v < 0) tier = "good";
  const corePts = pts.filter(p => p.v < 0);
  const core = corePts.length ? { start: corePts[0].t, end: corePts[corePts.length - 1].t } : null;
  return { start, end, min, tier, core, durationMin: Math.round((end - start) / 60000) + 6 };
}

/* ---------------- Weather + marine fetch ---------------- */

async function fetchWeather() {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${SITE_LAT}&longitude=${SITE_LON}` +
    `&current=temperature_2m,weather_code,wind_speed_10m,wind_direction_10m` +
    `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,sunrise,sunset` +
    `&temperature_unit=fahrenheit&wind_speed_unit=mph&precipitation_unit=inch` +
    `&timezone=America%2FLos_Angeles&forecast_days=${FORECAST_DAYS}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo weather responded ${res.status}`);
  return res.json();
}

async function fetchMarine() {
  const url = `https://marine-api.open-meteo.com/v1/marine?latitude=${SITE_LAT}&longitude=${SITE_LON}` +
    `&hourly=wave_height,swell_wave_height,wind_wave_height` +
    `&daily=wave_height_max` +
    `&timezone=America%2FLos_Angeles&forecast_days=${FORECAST_DAYS}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo marine responded ${res.status}`);
  return res.json();
}

const WCODE = {
  0: ["Clear sky", "☀️"], 1: ["Mostly clear", "🌤️"], 2: ["Partly cloudy", "⛅"], 3: ["Overcast", "☁️"],
  45: ["Fog", "🌫️"], 48: ["Rime fog", "🌫️"],
  51: ["Light drizzle", "🌦️"], 53: ["Drizzle", "🌦️"], 55: ["Dense drizzle", "🌦️"],
  61: ["Light rain", "🌧️"], 63: ["Rain", "🌧️"], 65: ["Heavy rain", "🌧️"],
  71: ["Light snow", "🌨️"], 73: ["Snow", "🌨️"], 75: ["Heavy snow", "🌨️"],
  80: ["Rain showers", "🌦️"], 81: ["Showers", "🌦️"], 82: ["Violent showers", "🌦️"],
  95: ["Thunderstorm", "⛈️"], 96: ["Thunderstorm, hail", "⛈️"], 99: ["Thunderstorm, hail", "⛈️"]
};
function wcodeInfo(code) { return WCODE[code] || ["—", "🌊"]; }

function nearestHourlyWave(marine, targetDate) {
  if (!marine || !marine.hourly || !marine.hourly.time) return null;
  const times = marine.hourly.time;
  let bestIdx = -1, bestDiff = Infinity;
  for (let i = 0; i < times.length; i++) {
    const t = parseIsoLocal(times[i]);
    const diff = Math.abs(t - targetDate);
    if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
  }
  if (bestIdx === -1) return null;
  const h = marine.hourly.wave_height ? marine.hourly.wave_height[bestIdx] : null;
  return (h === null || h === undefined) ? null : h;
}

function surfLabel(ft) {
  if (ft === null || ft === undefined) return { text: "Swell data unavailable", cls: "" };
  if (ft < 2) return { text: `Calm — ~${ft.toFixed(1)} ft swell`, cls: "" };
  if (ft < 4) return { text: `Moderate — ~${ft.toFixed(1)} ft swell`, cls: "" };
  return { text: `Rough — ~${ft.toFixed(1)} ft swell, use caution`, cls: "rough" };
}

/* ---------------- Rendering: Hero ---------------- */

const TIER_LABEL = {
  prime: "Prime window — vents fully exposed",
  good: "Good window — minus tide",
  marginal: "Marginal window — may be partly submerged",
  none: "No qualifying window in the next 14 days"
};
const TIER_COLOR = {
  prime: "#e8823d", good: "#93b48b", marginal: "#d8b25c", none: "#c1553d"
};

function renderHero(best, now, marine) {
  const heroEl = document.getElementById("hero");
  if (!best) {
    heroEl.innerHTML = `<div class="error-box">Couldn't find any tide data to evaluate. Try reloading.</div>`;
    return;
  }
  const tier = best.tier || "none";
  const color = TIER_COLOR[tier];
  const wave = nearestHourlyWave(marine, best.min.t);
  const surf = surfLabel(wave);

  const timeRange = `${fmtTime(best.start)} – ${fmtTime(best.end)}`;
  const coreLine = best.core
    ? `Clearest exposure roughly ${fmtTime(best.core.start)}–${fmtTime(best.core.end)}, peaking at ${fmtTime(best.min.t)}.`
    : `Peak low around ${fmtTime(best.min.t)}.`;

  const countdown = best.start - now;
  const countdownLabel = best.end < now ? "already past — showing most recent" :
    (best.start <= now && now <= best.end) ? "happening right now" : fmtCountdown(countdown);

  const noWindowNote = tier === "none"
    ? `<p class="hero__note">No stretch in the next ${FORECAST_DAYS} days drops to ${MARGINAL_CEILING} ft or lower. Showing the closest, lowest predicted tide instead — the vents likely stay submerged.</p>`
    : "";

  heroEl.style.setProperty("--tier-color", color);
  heroEl.style.setProperty("--tier-glow", color + "33");

  heroEl.innerHTML = `
    <div class="hero__card">
      <p class="hero__eyebrow"><span class="pip"></span>${TIER_LABEL[tier]}</p>
      <h1 class="hero__date">${fmtDateLong(best.min.t)}</h1>
      <p class="hero__time">${timeRange} · ${coreLine}</p>
      <div class="hero__grid">
        <div class="hero__stat"><span class="k">Low tide</span><span class="v">${best.min.v.toFixed(2)} ft</span></div>
        <div class="hero__stat"><span class="k">Window</span><span class="v">${best.durationMin} min</span></div>
        <div class="hero__stat"><span class="k">Surf</span><span class="v">${wave !== null ? wave.toFixed(1) + " ft" : "—"}<br><small>${surf.text.split("—")[0].trim()}</small></span></div>
      </div>
      ${noWindowNote}
      <p class="hero__countdown">${countdownLabel}</p>
    </div>`;
}

/* ---------------- Rendering: windows list ---------------- */

function renderWindowsList(windows, now, marine) {
  const panel = document.getElementById("windowsPanel");
  const list = document.getElementById("windowsList");
  const upcoming = windows.filter(w => w.end >= now);
  if (!upcoming.length) {
    list.innerHTML = `<div class="error-box">No windows at or below ${MARGINAL_CEILING} ft in the next ${FORECAST_DAYS} days.</div>`;
    panel.hidden = false;
    return;
  }
  let bestIdx = 0;
  upcoming.forEach((w, i) => { if (w.min.v < upcoming[bestIdx].min.v) bestIdx = i; });

  list.innerHTML = upcoming.map((w, i) => {
    const wave = nearestHourlyWave(marine, w.min.t);
    const surf = surfLabel(wave);
    return `
    <div class="window-card ${i === bestIdx ? "is-best" : ""}">
      <span class="wc__badge wc__badge--${w.tier}">${w.tier}</span>
      <div class="wc__main">
        <div class="wc__date">${fmtDateShort(w.min.t)}${i === bestIdx ? " · best" : ""}</div>
        <div class="wc__time">${fmtTime(w.start)} – ${fmtTime(w.end)} · peak ${fmtTime(w.min.t)}</div>
        <div class="wc__surf ${surf.cls}">${surf.text}</div>
      </div>
      <div class="wc__val">
        <span class="num">${w.min.v.toFixed(2)}</span>
        <span class="lbl">ft · ${w.durationMin}min</span>
      </div>
    </div>`;
  }).join("");
  panel.hidden = false;
}

/* ---------------- Rendering: chart ---------------- */

function renderChart(series, windows, now) {
  const svg = document.getElementById("tideChart");
  const W = 1200, H = 360, padL = 34, padR = 14, padT = 14, padB = 34;
  const plotW = W - padL - padR, plotH = H - padT - padB;

  const t0 = series[0].t.getTime(), t1 = series[series.length - 1].t.getTime();
  const values = series.map(p => p.v);
  let yMin = Math.min(...values, -1.0) - 0.35;
  let yMax = Math.max(...values) + 0.35;

  const x = t => padL + ((t - t0) / (t1 - t0)) * plotW;
  const y = v => padT + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  // downsample for a light, smooth path
  const step = Math.max(1, Math.floor(series.length / 700));
  const sampled = series.filter((_, i) => i % step === 0);
  if (sampled[sampled.length - 1] !== series[series.length - 1]) sampled.push(series[series.length - 1]);

  const pathD = sampled.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.t.getTime()).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
  const areaD = `${pathD} L${x(t1).toFixed(1)},${(padT + plotH).toFixed(1)} L${x(t0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

  // day gridlines
  const dayLines = [];
  const first = new Date(series[0].t.getFullYear(), series[0].t.getMonth(), series[0].t.getDate());
  for (let d = new Date(first); d.getTime() <= t1; d.setDate(d.getDate() + 1)) {
    if (d.getTime() < t0) continue;
    const xx = x(d.getTime());
    dayLines.push(`<line x1="${xx.toFixed(1)}" y1="${padT}" x2="${xx.toFixed(1)}" y2="${padT + plotH}" stroke="rgba(241,236,224,0.08)" stroke-width="1"/>`);
    dayLines.push(`<text x="${xx.toFixed(1)}" y="${H - 12}" fill="#a9c0c4" font-family="IBM Plex Mono, monospace" font-size="11" text-anchor="start">${d.toLocaleDateString("en-US", { month: "numeric", day: "numeric" })}</text>`);
  }

  const bandTop = y(MARGINAL_CEILING);
  const bandBottom = padT + plotH;
  const zeroY = y(0);

  const nowX = (now.getTime() >= t0 && now.getTime() <= t1) ? x(now.getTime()) : null;

  const tierColor = { prime: "#e8823d", good: "#93b48b", marginal: "#d8b25c" };
  const dots = windows.map(w => {
    const cx = x(w.min.t.getTime()), cy = y(w.min.v);
    const c = tierColor[w.tier];
    return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="${c}" stroke="#0a1f26" stroke-width="1.5"><title>${fmtDateShort(w.min.t)} ${fmtTime(w.min.t)} — ${w.min.v.toFixed(2)} ft (${w.tier})</title></circle>`;
  }).join("");

  svg.innerHTML = `
    <defs>
      <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#93b48b" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#93b48b" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect x="${padL}" y="${bandTop.toFixed(1)}" width="${plotW}" height="${(bandBottom - bandTop).toFixed(1)}" fill="#e8823d" opacity="0.08"/>
    <line x1="${padL}" y1="${bandTop.toFixed(1)}" x2="${W - padR}" y2="${bandTop.toFixed(1)}" stroke="#d8b25c" stroke-width="1" stroke-dasharray="3,3"/>
    <text x="${padL + 4}" y="${bandTop.toFixed(1) - 5}" fill="#d8b25c" font-family="IBM Plex Mono, monospace" font-size="10.5">0.5 ft exposure ceiling</text>
    <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="rgba(241,236,224,0.25)" stroke-width="1"/>
    <text x="${padL + 4}" y="${zeroY.toFixed(1) - 5}" fill="#a9c0c4" font-family="IBM Plex Mono, monospace" font-size="10.5">0 ft</text>
    ${dayLines.join("")}
    <path d="${areaD}" fill="url(#areaFill)"/>
    <path d="${pathD}" fill="none" stroke="#f2ece0" stroke-width="1.6" stroke-linejoin="round"/>
    ${nowX !== null ? `<line x1="${nowX.toFixed(1)}" y1="${padT}" x2="${nowX.toFixed(1)}" y2="${padT + plotH}" stroke="#e8823d" stroke-width="1.5"/><text x="${nowX.toFixed(1) + 4}" y="${padT + 12}" fill="#e8823d" font-family="IBM Plex Mono, monospace" font-size="10.5">now</text>` : ""}
    ${dots}
  `;
  document.getElementById("chartPanel").hidden = false;
}

/* ---------------- Rendering: weather ---------------- */

function renderWeather(weather, marine) {
  const panel = document.getElementById("weatherPanel");
  const nowEl = document.getElementById("weatherNow");
  const daysEl = document.getElementById("weatherDays");

  if (weather && weather.current) {
    const [desc, icon] = wcodeInfo(weather.current.weather_code);
    nowEl.innerHTML = `
      <span class="temp">${icon} ${Math.round(weather.current.temperature_2m)}°F</span>
      <span class="desc">${desc}</span>
      <span class="stat">Wind <b>${Math.round(weather.current.wind_speed_10m)} mph</b></span>
    `;
  } else {
    nowEl.innerHTML = `<div class="error-box">Live weather unavailable right now.</div>`;
  }

  if (weather && weather.daily) {
    const d = weather.daily;
    const waveDaily = marine && marine.daily ? marine.daily : null;
    daysEl.innerHTML = d.time.map((dateStr, i) => {
      const date = parseIsoLocal(dateStr + "T00:00");
      const [desc, icon] = wcodeInfo(d.weather_code[i]);
      const wave = waveDaily ? waveDaily.wave_height_max[i] : null;
      const surf = surfLabel(wave);
      return `
      <div class="wday">
        <div class="d">${date.toLocaleDateString("en-US", { weekday: "short" })}</div>
        <div class="t">${icon}</div>
        <div class="t" style="font-size:16px">${Math.round(d.temperature_2m_max[i])}°<span class="lo">/${Math.round(d.temperature_2m_min[i])}°</span></div>
        <div class="row"><span>Wind</span><span>${Math.round(d.wind_speed_10m_max[i])}mph</span></div>
        <div class="row"><span>Wave</span><span class="wave ${surf.cls}">${wave !== null && wave !== undefined ? wave.toFixed(1) + "ft" : "—"}</span></div>
      </div>`;
    }).join("");
  } else {
    daysEl.innerHTML = `<div class="error-box">14-day forecast unavailable right now.</div>`;
  }

  panel.hidden = false;
}

/* ---------------- Boot ---------------- */

async function init() {
  const now = pacificNow();
  document.getElementById("asOf").textContent = `Updated ${fmtTime(now)} · ${fmtDateShort(now)}`;

  const beginStamp = pacificDateStamp(now);
  const endDate = new Date(now); endDate.setDate(endDate.getDate() + FORECAST_DAYS);
  const endStamp = pacificDateStamp(endDate);

  // Fetch tide + weather + marine in parallel; each degrades independently.
  const [tideResult, weatherResult, marineResult] = await Promise.allSettled([
    fetchTideSeries(beginStamp, endStamp),
    fetchWeather(),
    fetchMarine()
  ]);

  const weather = weatherResult.status === "fulfilled" ? weatherResult.value : null;
  const marine = marineResult.status === "fulfilled" ? marineResult.value : null;

  if (tideResult.status !== "fulfilled") {
    document.getElementById("hero").innerHTML = `<div class="error-box">Couldn't load NOAA tide predictions (${tideResult.reason.message}). NOAA's API may be temporarily down — try reloading in a bit.</div>`;
  } else {
    const series = tideResult.value;
    let windows = computeWindows(series);
    windows = windows.filter(w => w.end >= now);

    let best;
    if (windows.length) {
      best = windows.slice().sort((a, b) => a.min.v - b.min.v || a.start - b.start)[0];
    } else {
      // fallback: global lowest predicted tide in range, regardless of threshold
      let lowest = series[0];
      for (const p of series) if (p.v < lowest.v) lowest = p;
      best = { start: lowest.t, end: lowest.t, min: lowest, tier: "none", core: null, durationMin: 0 };
    }

    renderHero(best, now, marine);
    renderChart(series, windows, now);
    renderWindowsList(windows, now, marine);
  }

  renderWeather(weather, marine);
}

init().catch(err => {
  console.error(err);
  document.getElementById("hero").innerHTML = `<div class="error-box">Something went wrong loading the page: ${err.message}. Try reloading.</div>`;
});
