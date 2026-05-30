(function () {
  "use strict";

  const CITY_DB_URL = "./data/cities.json";
  let cityCache = null;

  const debounce = (fn, delay = 250) => {
    let timer;
    return (...args) => {
      clearTimeout(timer);
      timer = setTimeout(() => fn(...args), delay);
    };
  };

  const normalizeText = (value) => String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  const toUtcOffsetHours = (timezoneId, date = new Date()) => {
    if (!timezoneId) return 0;
    try {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: timezoneId, timeZoneName: "shortOffset" }).formatToParts(date);
      const tz = parts.find((p) => p.type === "timeZoneName")?.value || "GMT+0";
      const m = tz.match(/GMT([+-]?)(\d{1,2})?(?::?(\d{2}))?/i);
      if (!m) return 0;
      const sign = m[1] === "-" ? -1 : 1;
      const hours = Number(m[2] || 0);
      const minutes = Number(m[3] || 0);
      return sign * (hours + minutes / 60);
    } catch (_) {
      return 0;
    }
  };

  const formatOffset = (offset) => {
    const n = Number(offset);
    const safe = Number.isFinite(n) ? n : 0;
    const sign = safe >= 0 ? "+" : "-";
    const abs = Math.abs(safe);
    const h = String(Math.floor(abs)).padStart(2, "0");
    const m = String(Math.round((abs % 1) * 60)).padStart(2, "0");
    return `UTC${sign}${h}:${m}`;
  };

  const canonicalKey = (item) => [item.name, item.region, item.country].map(normalizeText).join("|");

  const loadCityDb = async () => {
    if (cityCache) return cityCache;
    try {
      const res = await fetch(CITY_DB_URL, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("local city db failed");
      const raw = await res.json();
      const map = new Map();
      raw.forEach((city) => {
        const item = {
          name: city.name,
          region: city.region || "",
          country: city.country || "",
          lat: Number(city.lat),
          lon: Number(city.lon),
          timezone: city.timezone || "UTC",
          utcOffset: Number(city.utcOffset ?? toUtcOffsetHours(city.timezone || "UTC")),
          source: "local",
        };
        if (Number.isFinite(item.lat) && Number.isFinite(item.lon)) map.set(canonicalKey(item), item);
      });
      cityCache = [...map.values()].sort((a, b) => `${a.country} ${a.name}`.localeCompare(`${b.country} ${b.name}`));
    } catch (_) {
      cityCache = [];
    }
    return cityCache;
  };

  const buildDisplayName = (item) => [item.name, item.region, item.country].filter(Boolean).join(", ") || item.display_name || "Localização";

  const ensureHidden = (form, name) => {
    let el = form.querySelector(`input[name="${name}"]`);
    if (!el) {
      el = document.createElement("input");
      el.type = "hidden";
      el.name = name;
      form.appendChild(el);
    }
    return el;
  };

  const setFormLocation = (form, locationInput, data) => {
    const lat = Number(data.lat ?? data.latitude);
    const lon = Number(data.lon ?? data.long ?? data.lng ?? data.longitude);
    const timezone = data.timezone || "UTC";
    const utcOffset = Number.isFinite(Number(data.utcOffset ?? data.utc)) ? Number(data.utcOffset ?? data.utc) : toUtcOffsetHours(timezone);
    const latValue = Number.isFinite(lat) ? lat.toFixed(6) : "0";
    const lonValue = Number.isFinite(lon) ? lon.toFixed(6) : "0";
    const utcValue = Number.isFinite(utcOffset) ? String(utcOffset) : "0";

    ensureHidden(form, "lat").value = latValue;
    ensureHidden(form, "long").value = lonValue;
    ensureHidden(form, "latitude").value = latValue;
    ensureHidden(form, "longitude").value = lonValue;
    ensureHidden(form, "utcOffset").value = utcValue;
    ensureHidden(form, "utc").value = utcValue;
    ensureHidden(form, "timezone").value = timezone;
    ensureHidden(form, "timezoneName").value = timezone;

    const panel = form.querySelector(`[data-location-panel-for="${locationInput.dataset.locationControlId}"]`);
    if (panel) {
      panel.querySelector(".manual-lat").value = latValue;
      panel.querySelector(".manual-lon").value = lonValue;
      panel.querySelector(".manual-tz").value = timezone;
      panel.querySelector(".manual-utc").value = utcValue;
    }
  };

  const getTimezoneByCoordinate = async (lat, lon) => {
    const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    try {
      const url = `https://timeapi.io/api/TimeZone/coordinate?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`;
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("timezone lookup failed");
      const data = await res.json();
      const timezone = data.timeZone || data.id || browserTimezone;
      const offset = Number.isFinite(Number(data.currentUtcOffset?.seconds)) ? Number(data.currentUtcOffset.seconds) / 3600 : toUtcOffsetHours(timezone);
      return { timezone, offset };
    } catch (_) {
      return { timezone: browserTimezone, offset: toUtcOffsetHours(browserTimezone) };
    }
  };

  const makeSuggestion = (item, form, locationInput, box, status) => {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "location-suggestion-option";
    option.innerHTML = `<strong>${buildDisplayName(item)}</strong><small>${Number(item.lat).toFixed(4)}, ${Number(item.lon).toFixed(4)} · ${formatOffset(item.utcOffset)} · ${item.timezone || "UTC"}</small>`;
    option.addEventListener("click", () => {
      locationInput.value = buildDisplayName(item);
      setFormLocation(form, locationInput, item);
      box.innerHTML = "";
      box.style.display = "none";
      status.textContent = `Localização aplicada: ${formatOffset(item.utcOffset)} ${item.timezone || ""}`.trim();
    });
    return option;
  };

  const localSearch = async (query) => {
    const db = await loadCityDb();
    const q = normalizeText(query);
    if (!q) return [];
    return db
      .map((city) => {
        const hay = normalizeText(`${city.name} ${city.region} ${city.country}`);
        let score = hay === q ? 100 : hay.startsWith(q) ? 80 : hay.includes(q) ? 50 : 0;
        if (normalizeText(city.name).startsWith(q)) score += 20;
        return { city, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || buildDisplayName(a.city).localeCompare(buildDisplayName(b.city)))
      .slice(0, 10)
      .map((x) => x.city);
  };

  const searchOnline = async (query) => {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=12&q=${encodeURIComponent(query)}`;
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("city lookup failed");
      const data = await res.json();
      const map = new Map();
      data.forEach((item) => {
        const address = item.address || {};
        const city = {
          name: address.city || address.town || address.village || address.municipality || item.name || "Localização",
          region: address.state || address.region || "",
          country: address.country || "",
          lat: Number(item.lat),
          lon: Number(item.lon),
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
          utcOffset: toUtcOffsetHours(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"),
          source: "online",
        };
        if (Number.isFinite(city.lat) && Number.isFinite(city.lon)) map.set(canonicalKey(city), city);
      });
      return [...map.values()];
    } catch (_) {
      return [];
    }
  };

  const attachLocationControl = (locationInput, index) => {
    const form = locationInput.closest("form");
    if (!form || locationInput.dataset.enhancedLocation === "true") return;
    locationInput.dataset.enhancedLocation = "true";
    locationInput.dataset.locationControlId = locationInput.id || `location-control-${index}`;
    if (!locationInput.id) locationInput.id = locationInput.dataset.locationControlId;
    locationInput.autocomplete = "off";

    ["lat", "long", "latitude", "longitude", "utcOffset", "utc", "timezone", "timezoneName"].forEach((name) => ensureHidden(form, name));

    let box = locationInput.parentElement.querySelector(".suggestions-box");
    if (!box) {
      box = document.createElement("div");
      box.className = "suggestions-box";
      locationInput.insertAdjacentElement("afterend", box);
    }
    box.classList.add("online-location-suggestions");

    const panel = document.createElement("div");
    panel.className = "location-options-panel";
    panel.dataset.locationPanelFor = locationInput.dataset.locationControlId;
    panel.innerHTML = `
      <button type="button" class="use-current-location">Usar minha localização atual</button>
      <details class="manual-location-details" open>
        <summary>Coordenadas manuais</summary>
        <label>Latitude <input class="manual-lat" inputmode="decimal" placeholder="-23.5505"></label>
        <label>Longitude <input class="manual-lon" inputmode="decimal" placeholder="-46.6333"></label>
        <label>Timezone <input class="manual-tz" placeholder="America/Sao_Paulo"></label>
        <label>UTC offset <input class="manual-utc" inputmode="decimal" placeholder="-3"></label>
        <button type="button" class="apply-manual-location">Aplicar coordenadas</button>
      </details>
      <small class="location-status">Digite uma cidade para escolher da lista sem duplicadas, ou use coordenadas manuais.</small>
    `;
    box.insertAdjacentElement("afterend", panel);
    const status = panel.querySelector(".location-status");

    const renderResults = (results) => {
      const map = new Map();
      results.forEach((item) => map.set(canonicalKey(item), item));
      const unique = [...map.values()].slice(0, 10);
      box.innerHTML = "";
      unique.forEach((item) => box.appendChild(makeSuggestion(item, form, locationInput, box, status)));
      box.style.display = unique.length ? "block" : "none";
      status.textContent = unique.length ? "Escolha uma cidade da lista ou aplique coordenadas manuais." : "Nenhuma cidade encontrada. Use coordenadas manuais.";
    };

    const doSearch = debounce(async () => {
      const q = locationInput.value.trim();
      if (q.length < 2) {
        box.innerHTML = "";
        box.style.display = "none";
        status.textContent = "Digite uma cidade para buscar.";
        return;
      }
      status.textContent = "Buscando cidades...";
      const local = await localSearch(q);
      renderResults(local);
      if (local.length < 5) {
        const online = await searchOnline(q);
        renderResults([...local, ...online]);
      }
    }, 250);

    locationInput.addEventListener("input", doSearch);

    panel.querySelector(".use-current-location").addEventListener("click", () => {
      if (!navigator.geolocation) {
        status.textContent = "Geolocalização não disponível neste navegador.";
        return;
      }
      status.textContent = "Obtendo sua localização...";
      navigator.geolocation.getCurrentPosition(async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const tz = await getTimezoneByCoordinate(lat, lon);
        locationInput.value = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
        setFormLocation(form, locationInput, { lat, lon, timezone: tz.timezone, utcOffset: tz.offset });
        status.textContent = `Localização aplicada: ${formatOffset(tz.offset)} ${tz.timezone || ""}`.trim();
      }, (err) => {
        status.textContent = err.message || "Não foi possível obter a localização.";
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 300000 });
    });

    panel.querySelector(".apply-manual-location").addEventListener("click", () => {
      const lat = Number(panel.querySelector(".manual-lat").value.replace(",", "."));
      const lon = Number(panel.querySelector(".manual-lon").value.replace(",", "."));
      const timezone = panel.querySelector(".manual-tz").value.trim() || "UTC";
      const manualOffset = panel.querySelector(".manual-utc").value.trim().replace(",", ".");
      const utcOffset = manualOffset === "" ? toUtcOffsetHours(timezone) : Number(manualOffset);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
        status.textContent = "Digite latitude e longitude válidas.";
        return;
      }
      if (!Number.isFinite(utcOffset)) {
        status.textContent = "Digite UTC offset válido ou um timezone IANA válido.";
        return;
      }
      setFormLocation(form, locationInput, { lat, lon, timezone, utcOffset });
      locationInput.value = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
      status.textContent = `Coordenadas aplicadas: ${formatOffset(utcOffset)} ${timezone}`;
    });
  };

  const addStyles = () => {
    if (document.getElementById("enhanced-location-styles")) return;
    const style = document.createElement("style");
    style.id = "enhanced-location-styles";
    style.textContent = `
      .online-location-suggestions { display:none; max-height:260px; overflow-y:auto; border:1px solid rgba(255,255,255,.18); border-radius:10px; background:#111b25; color:#f5f7fb; z-index:9999; box-shadow:0 10px 24px rgba(0,0,0,.35); }
      .location-suggestion-option { display:grid; gap:3px; width:100%; padding:9px 11px; border:0; background:transparent; color:inherit; text-align:left; cursor:pointer; }
      .location-suggestion-option small { color:#b6c3d2; }
      .location-suggestion-option:hover { background:rgba(255,255,255,.09); }
      .location-options-panel { margin:8px 0 12px; display:grid; gap:8px; }
      .use-current-location, .apply-manual-location { width:fit-content; padding:6px 10px; cursor:pointer; border-radius:8px; border:1px solid rgba(255,255,255,.18); background:#162233; color:#fff; }
      .manual-location-details label { display:grid; gap:3px; margin:6px 0; }
      .manual-location-details input { max-width:260px; }
      .location-status { color:#aeb8c5; font-size:.9em; }
    `;
    document.head.appendChild(style);
  };

  document.addEventListener("DOMContentLoaded", () => {
    addStyles();
    loadCityDb();
    document.querySelectorAll("form input.location").forEach(attachLocationControl);
  });
})();
