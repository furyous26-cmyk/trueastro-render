function isMidpointZodiacSystem(zodiacSystem) {
  const value = String(zodiacSystem || "").trim().toLowerCase();
  return value === "midpoint" || value.includes("midpoint") || value.includes("true sidereal");
}

"use strict";

/**
 * AI Chat Module
 * Handles the #AI channel in the community chat section
 */

// State
let isAIChannel = false;
let remainingMessages = 10; // Will be updated from server
let dailyLimit = 10; // Will be updated from server
let resetTime = null; // Will be updated from server (ISO string)
let freeAccessRequired = false; // Free local version

// ============================================
// ASTROLOGICAL TERM HIGHLIGHTING
// ============================================

/**
 * Escape HTML special characters to prevent XSS
 * Must be called before any innerHTML assignment
 */
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Highlight astrological terms in text by wrapping them in <strong> tags
 * Processes escaped HTML text and returns HTML with highlights
 *
 * Terms highlighted:
 * - Planets: Sun, Moon, Mercury, Venus, Mars, Jupiter, Saturn, Uranus, Neptune, Pluto
 * - Points: North Node, South Node, Chiron, Ceres, Ascendant, Midheaven, Descendant, IC
 * - Signs: Aries, Taurus, Gemini, Cancer, Leo, Virgo, Libra, Scorpio, Sagittarius, Capricorn, Aquarius, Pisces
 * - Houses: 1st-12th (with or without "house" word)
 *
 * NOT highlighted (for readability):
 * - Aspects: conjunction, opposition, trine, square, etc.
 */
function highlightAstroTerms(escapedHtml) {
  // Highlight style: semi-bold (lighter than full bold for readability)
  const highlight = (text) => `<span style="font-weight:600">${text}</span>`;

  // Multi-word terms must come first (before single words get matched)
  const multiWordTerms = [
    "North Node",
    "South Node",
    "Imum Coeli",
    "Part of Fortune",
    "Part of Spirit",
    "Galactic Center",
    "Anti-Vertex",
    // Lunar phases
    "New Moon",
    "Full Moon",
    "First Quarter Moon",
    "Last Quarter Moon",
    "Third Quarter Moon",
    "Crescent Moon",
    "Gibbous Moon",
    "Balsamic Moon",
    "Disseminating Moon",
  ];

  // Single-word planets and points
  const planets = [
    "Sun",
    "Moon",
    "Mercury",
    "Venus",
    "Mars",
    "Jupiter",
    "Saturn",
    "Uranus",
    "Neptune",
    "Pluto",
    "Chiron",
    "Ceres",
    "Vesta",
    "Pallas",
    "Juno",
    "Lilith",
    "Priapus",
    "Vertex",
    "Ascendant",
    "Midheaven",
    "Descendant",
    "IC",
    "MC",
  ];

  // Zodiac signs (includes Ophiuchus for True Sidereal)
  const signs = [
    "Aries",
    "Taurus",
    "Gemini",
    "Cancer",
    "Leo",
    "Virgo",
    "Libra",
    "Scorpio",
    "Ophiuchus",
    "Sagittarius",
    "Capricorn",
    "Aquarius",
    "Pisces",
  ];

  let result = escapedHtml;

  // 1. Multi-word terms first (case-insensitive, preserves original case)
  for (const term of multiWordTerms) {
    const regex = new RegExp(`\\b(${term})\\b`, "gi");
    result = result.replace(regex, (match) => highlight(match));
  }

  // 2. Planets and points (case-sensitive to avoid false positives like "sun" in "sunny")
  for (const term of planets) {
    // Match the term with optional possessive 's
    const regex = new RegExp(`\\b(${term})('s)?\\b`, "g");
    result = result.replace(regex, (_, p1, p2) => highlight(p1) + (p2 || ""));
  }

  // 3. Signs (case-sensitive)
  for (const term of signs) {
    const regex = new RegExp(`\\b(${term})\\b`, "g");
    result = result.replace(regex, (match) => highlight(match));
  }

  // 4. House references: ordinals 1st-12th (with or without "house" word)
  // Matches "his 8th", "her 5th", "1st house", "4th and 10th houses", etc.
  // Only 1-12 since there are 12 houses - avoids false positives with other ordinals
  result = result.replace(
    /\b(1st|2nd|3rd|4th|5th|6th|7th|8th|9th|10th|11th|12th)\b/gi,
    (match) => highlight(match),
  );

  // 5. Post-process: highlight "and" when it appears between two highlighted terms
  // Handles both "Sun and Moon" and "Sun, Moon, and Mercury" patterns
  result = result.replace(
    /<\/span>(,?\s+)(and)(\s+)<span/gi,
    (_, space1, and, space2) =>
      `</span>${space1}${highlight(and)}${space2}<span`,
  );

  return result;
}

/**
 * Process message text for display: escape HTML then highlight astro terms
 * Use this for all AI message rendering
 */
function formatAIMessageText(text) {
  return highlightAstroTerms(escapeHtml(text));
}

// Shared aspect definitions (matches app)
const ASPECT_DEFINITIONS = [
  { name: "conjunction", angle: 0, orb: 10 },
  { name: "opposition", angle: 180, orb: 10 },
  { name: "trine", angle: 120, orb: 8 },
  { name: "square", angle: 90, orb: 8 },
  { name: "sextile", angle: 60, orb: 6 },
  { name: "semisextile", angle: 30, orb: 3 },
  { name: "quincunx", angle: 150, orb: 3 },
];

// Map planet names to settings keys (handles naming inconsistencies)
const PLANET_TO_SETTINGS_KEY = {
  "North Node": "True_Node",
  "Ascendant Symbol": "Ascendant_Symbol",
};

/**
 * Check if a planet has aspects enabled in settings
 * Returns true if settings not available (fallback to include all)
 */
const isPlanetAspectEnabled = (planetName, settings) => {
  if (!settings?.wheelSettings?.planets) return true;
  const key = PLANET_TO_SETTINGS_KEY[planetName] || planetName;
  const planetSettings = settings.wheelSettings.planets[key];
  // If planet not in settings, include it (custom points, etc.)
  if (!planetSettings) return true;
  return planetSettings.aspect === true;
};

/**
 * Filter planets to only those with aspects enabled in settings
 */
const filterPlanetsByAspectSettings = (planets, settings) => {
  if (!settings?.wheelSettings?.planets) return planets;
  return planets.filter((p) => isPlanetAspectEnabled(p.name, settings));
};

/**
 * Capitalize first letter of aspect name to match settings keys
 * e.g., "conjunction" -> "Conjunction"
 */
const capitalizeAspect = (name) => name.charAt(0).toUpperCase() + name.slice(1);

/**
 * Check if an aspect type is enabled in settings
 * Returns true if settings not available (fallback to include all)
 */
const isAspectTypeEnabled = (aspectName, settings) => {
  if (!settings?.aspectSettings?.enabled) return true;
  const key = capitalizeAspect(aspectName);
  const enabled = settings.aspectSettings.enabled[key];
  // If aspect not in settings, include it (fallback)
  if (enabled === undefined) return true;
  return enabled === true;
};

/**
 * Get aspect definitions with user-configured orbs
 * Falls back to default orbs if settings not available
 */
const getAspectDefinitions = (settings) => {
  if (!settings?.aspectSettings?.orbs) return ASPECT_DEFINITIONS;

  return ASPECT_DEFINITIONS.map((asp) => {
    const key = capitalizeAspect(asp.name);
    const userOrb = settings.aspectSettings.orbs[key];
    return {
      ...asp,
      orb: userOrb !== undefined ? userOrb : asp.orb,
    };
  });
};

// Shared helper functions
const normalizeAngle = (v) => ((v % 360) + 360) % 360;
const angleDelta = (a, b) => {
  const diff = Math.abs(normalizeAngle(a) - normalizeAngle(b));
  return diff > 180 ? 360 - diff : diff;
};

// Format orb as degrees°minutes to match app display (e.g., "2°27'")
const formatOrb = (orbDecimal) => {
  const deg = Math.floor(orbDecimal);
  const min = Math.round((orbDecimal - deg) * 60);
  return `${deg}°${String(min).padStart(2, "0")}'`;
};

/**
 * Calculate timing hint for transits based on orb and planet speed
 * @param {number} orbDegrees - Orb in decimal degrees
 * @param {number} speed - Planet speed in degrees/day (absolute value used)
 * @param {boolean} isProgressed - If true, speed represents degrees/year (secondary progressions)
 * @returns {string|null} Human-readable timing hint or null if can't calculate
 */
// Average speeds in degrees/day for each planet
const AVERAGE_PLANET_SPEEDS = {
  Moon: 13.2,
  Sun: 0.986,
  Mercury: 1.2,
  Venus: 1.0,
  Mars: 0.5,
  Jupiter: 0.083,
  Saturn: 0.034,
  Uranus: 0.012,
  Neptune: 0.006,
  Pluto: 0.004,
  "North Node": 0.053,
  "South Node": 0.053,
  Chiron: 0.02,
  Lilith: 0.11,
  Ceres: 0.2,
  Pallas: 0.2,
  Juno: 0.2,
  Vesta: 0.2,
};

// Fast movers where retrograde significantly affects timing - need station detection
const FAST_MOVERS = ["Mercury", "Venus", "Mars"];

// Slow movers where we use average speed for stable estimates
// (station doesn't meaningfully affect multi-month/year transits)
const SLOW_MOVERS = ["Jupiter", "Saturn", "Uranus", "Neptune", "Pluto", "Chiron"];

// Planets that never retrograde - use current speed
const NO_RETROGRADE = ["Moon", "Sun"];

/**
 * Get the effective speed to use for timing calculation
 * - Moon/Sun: use current speed (no retrograde)
 * - All other planets: use average speed for stable estimates
 *   (accounts for speed fluctuation and retrograde periods)
 */
const getEffectiveSpeed = (planetName, currentSpeed) => {
  if (NO_RETROGRADE.includes(planetName)) {
    return currentSpeed;
  }
  // Use average speed for all planets that can retrograde
  return AVERAGE_PLANET_SPEEDS[planetName] || currentSpeed;
};

/**
 * Check if a fast-moving planet is near station
 * Only applies to Mercury, Venus, Mars where station significantly affects timing
 * @returns {string|null} "retrograde" if approaching Rx station, "direct" if approaching D station, null if not near station
 */
const checkStationStatus = (planetName, speed) => {
  if (!FAST_MOVERS.includes(planetName)) return null;
  const avgSpeed = AVERAGE_PLANET_SPEEDS[planetName];
  if (!avgSpeed) return null;

  const absSpeed = Math.abs(speed);
  // If moving less than 25% of average speed, planet is near station
  if (absSpeed < avgSpeed * 0.25) {
    // Positive speed = direct motion, slowing toward retrograde station
    // Negative speed = retrograde motion, slowing toward direct station
    return speed > 0 ? "retrograde" : "direct";
  }
  return null;
};

const calculateTimingHint = (orbDegrees, speed, isProgressed = false, planetName = null) => {
  // Planet is stationary - can't estimate timing
  if (!speed || Math.abs(speed) < 0.0001) return "uncertain (stationary)";

  const absSpeed = Math.abs(speed);

  // For fast movers (Mercury, Venus, Mars), check if near station
  if (planetName) {
    const stationStatus = checkStationStatus(planetName, speed);
    if (stationStatus === "retrograde") {
      return "uncertain (stationing retrograde)";
    }
    if (stationStatus === "direct") {
      return "uncertain (stationing direct)";
    }
  }

  // Get effective speed: current for Moon/Sun, average for all others
  const effectiveSpeed = planetName ? getEffectiveSpeed(planetName, absSpeed) : absSpeed;
  const timeUnits = orbDegrees / effectiveSpeed;
  const isSlowMover = planetName && SLOW_MOVERS.includes(planetName);

  if (isProgressed) {
    // For progressions: timeUnits is "progressed days" = actual years
    // Convert to months for better precision (progressed Moon ~1°/month)
    const months = timeUnits * 12;

    if (months < 0.5) return "within weeks";
    if (months < 18) {
      const m = Math.round(months);
      return m === 1 ? "~1 month" : `~${m} months`;
    }
    const y = Math.round(months / 12);
    return y === 1 ? "~1 year" : `~${y} years`;
  } else {
    // For transits: speed is degrees/day, timeUnits is actual days
    const days = timeUnits;

    // For slow movers (Jupiter-Pluto), use conservative year-based language
    // since retrograde motion can significantly affect actual timing
    if (isSlowMover) {
      if (days < 30) return "in the coming weeks";
      if (days < 90) return "in the coming months";
      if (days < 180) return "within ~6 months";
      if (days < 365) return "within the year";
      const y = Math.round(days / 365);
      return y === 1 ? "~1 year" : `~${y} years`;
    }

    // For fast movers and Moon/Sun, use precise timing
    if (days < 1) return "within hours";
    if (days < 6.5) {
      const d = Math.round(days);
      return d === 1 ? "~1 day" : `~${d} days`;
    }
    if (days < 25) {
      const w = Math.round(days / 7);
      return w === 1 ? "~1 week" : `~${w} weeks`;
    }
    if (days < 365) {
      const m = Math.round(days / 30);
      return m === 1 ? "~1 month" : `~${m} months`;
    }
    const y = Math.round(days / 365);
    return y === 1 ? "~1 year" : `~${y} years`;
  }
};

// Calculate applying/separating for cross-chart aspects (transit/synastry)
// p1 = aspecting planet (transit/progressed/person2) - uses actual speed
// p2 = reference planet (natal/person1) - treated as stationary
const calculateApplying = (p1Pos, p2Pos, p1Speed, p2Speed, aspectAngle) => {
  // Compute signed difference in [-180, +180]
  let raw = p1Pos - p2Pos;
  if (raw > 180) raw -= 360;
  else if (raw < -180) raw += 360;

  // How far from exact aspect angle
  const sep = Math.abs(raw);
  const diff = sep - aspectAngle;

  // Derivative of separation: positive = separating, negative = applying
  // p2 (reference/natal) is treated as stationary (speed = 0)
  // Only p1's speed (transiting/aspecting planet) is used
  const deriv = Math.sign(raw) * (p1Speed || 0);

  // If diff * deriv < 0, we're closing in = applying
  return diff * deriv < 0;
};

/**
 * Calculate aspects between two sets of planets (synastry/transit)
 * Includes applying/separating status and human-readable description
 * Only includes aspects for planets with aspects enabled in settings
 * Uses user-configured orbs and respects enabled/disabled aspect types
 */
function calculateCrossChartAspects(
  planets1,
  planets2,
  label1,
  label2,
  settings,
) {
  if (!planets1?.length || !planets2?.length) return [];

  // Filter planets to only those with aspects enabled in settings
  const filtered1 = filterPlanetsByAspectSettings(planets1, settings);
  const filtered2 = filterPlanetsByAspectSettings(planets2, settings);

  // Get aspect definitions with user-configured orbs
  const aspectDefs = getAspectDefinitions(settings);

  // Derive prefix from label for human-readable description
  const prefix =
    label1 === "transitPlanet"
      ? "Transiting"
      : label1 === "progressedPlanet"
        ? "Progressed"
        : "";

  const aspects = [];
  for (const p1 of filtered1) {
    if (p1.position == null) continue;
    for (const p2 of filtered2) {
      if (p2.position == null) continue;
      const d = angleDelta(p1.position, p2.position);
      for (const asp of aspectDefs) {
        // Skip disabled aspect types
        if (!isAspectTypeEnabled(asp.name, settings)) continue;

        const orbDiff = Math.abs(d - asp.angle);
        if (orbDiff <= asp.orb) {
          const applying = calculateApplying(
            p1.position,
            p2.position,
            p1.speed,
            p2.speed,
            asp.angle,
          );
          const result = {
            description: `${prefix} ${p1.name} ${asp.name} natal ${p2.name}`,
            aspect: asp.name,
            orb: formatOrb(orbDiff),
            status: applying ? "applying" : "separating",
          };
          // Add timing hint for applying aspects (transit/progressed only)
          if (applying && p1.speed && (label1 === "transitPlanet" || label1 === "progressedPlanet")) {
            const isProgressed = label1 === "progressedPlanet";
            const hint = calculateTimingHint(orbDiff, p1.speed, isProgressed, p1.name);
            if (hint) result.timingHint = hint;
          }
          result[label1] = p1.name;
          result[label2] = p2.name;
          aspects.push(result);
          break;
        }
      }
    }
  }
  return aspects;
}

/**
 * Calculate synastry aspects between two people's planets
 * Uses actual names for clarity (e.g., "Athen's Venus" instead of "person1Planet: Venus")
 * Only includes aspects for planets with aspects enabled in settings
 * Uses user-configured orbs and respects enabled/disabled aspect types
 */
function calculateSynastryAspects(
  person1Planets,
  person2Planets,
  person1Name,
  person2Name,
  settings,
) {
  if (!person1Planets?.length || !person2Planets?.length) return [];

  // Filter planets to only those with aspects enabled in settings
  const filtered1 = filterPlanetsByAspectSettings(person1Planets, settings);
  const filtered2 = filterPlanetsByAspectSettings(person2Planets, settings);

  // Get aspect definitions with user-configured orbs
  const aspectDefs = getAspectDefinitions(settings);

  const aspects = [];
  for (const p1 of filtered1) {
    if (p1.position == null) continue;
    for (const p2 of filtered2) {
      if (p2.position == null) continue;
      const d = angleDelta(p1.position, p2.position);
      for (const asp of aspectDefs) {
        // Skip disabled aspect types
        if (!isAspectTypeEnabled(asp.name, settings)) continue;

        const orbDiff = Math.abs(d - asp.angle);
        if (orbDiff <= asp.orb) {
          const applying = calculateApplying(
            p1.position,
            p2.position,
            p1.speed,
            p2.speed,
            asp.angle,
          );
          const p1Label = person1Name ? `${person1Name}'s ${p1.name}` : p1.name;
          const p2Label = person2Name ? `${person2Name}'s ${p2.name}` : p2.name;
          aspects.push({
            description: `${p1Label} ${asp.name} ${p2Label}`,
            planet1: p1Label,
            planet2: p2Label,
            aspect: asp.name,
            orb: formatOrb(orbDiff),
            status: applying ? "applying" : "separating",
          });
          break;
        }
      }
    }
  }
  return aspects;
}

/**
 * Calculate transit-to-natal aspects
 * Only includes aspects for planets with aspects enabled in settings
 */
function calculateTransitAspects(transitPlanets, natalPlanets, settings) {
  return calculateCrossChartAspects(
    transitPlanets,
    natalPlanets,
    "transitPlanet",
    "natalPlanet",
    settings,
  );
}

/**
 * Calculate progressed-to-natal aspects
 * Only includes aspects for planets with aspects enabled in settings
 */
function calculateProgressedAspects(progressedPlanets, natalPlanets, settings) {
  return calculateCrossChartAspects(
    progressedPlanets,
    natalPlanets,
    "progressedPlanet",
    "natalPlanet",
    settings,
  );
}

/**
 * Extract and format aspects from planet objects (for natal/composite)
 * Converts embedded planet.aspects with decimal orbs to formatted output
 */
function formatPlanetAspects(planets) {
  if (!planets?.length) return [];

  const aspects = [];
  const processedKeys = new Set();

  for (const planet of planets) {
    if (!planet.aspects?.length) continue;

    for (const asp of planet.aspects) {
      // Create unique key to avoid duplicates (Sun-Moon same as Moon-Sun)
      const key = [planet.name, asp.planet].sort().join("-") + "-" + asp.type;
      if (processedKeys.has(key)) continue;
      processedKeys.add(key);

      aspects.push({
        description: `${planet.name} ${asp.type.toLowerCase()} ${asp.planet}`,
        planet1: planet.name,
        planet2: asp.planet,
        aspect: asp.type.toLowerCase(),
        orb: formatOrb(parseFloat(asp.orb)),
        status: asp.status || "unknown",
      });
    }
  }
  return aspects;
}

/**
 * Ensure all planets have degree/minute calculated (for synastry/transit which only set on click)
 * Renames 'hour' to 'degree' for AI clarity (hour sounds like time, degree is the sign position)
 * Must be called BEFORE stripForAI since it needs position
 */
const ensureDegrees = (planets, zodiacSystem) => {
  if (!window.calculatePlanetDegrees) return planets;
  return planets.map((planet) => {
    // If already has degree, keep as-is
    if (planet.degree !== undefined) return planet;
    // If has hour (from click handler), rename to degree
    if (planet.hour !== undefined) {
      const { hour, ...rest } = planet;
      return { ...rest, degree: hour };
    }
    // Calculate from position
    const { hour, minute } = window.calculatePlanetDegrees(
      planet.position,
      zodiacSystem,
    );
    return { ...planet, degree: hour, minute };
  });
};

/**
 * Normalize retrograde values for AI clarity
 * sr/sd are cryptic - expand to full descriptions
 */
const normalizeRetrograde = (retrograde) => {
  if (retrograde === "sr") return "stationary retrograde";
  if (retrograde === "sd") return "stationary direct";
  if (retrograde === "Rx" || retrograde === true) return true;
  return false;
};

/**
 * Strip fields the user doesn't see and reorder for AI clarity
 * Groups positional info: name → sign → degree → minute → house → retrograde
 * Normalizes minute to number (sometimes comes as string like "07")
 * Normalizes retrograde values (sr → "stationary retrograde", sd → "stationary direct")
 */
const stripForAI = (planets) =>
  planets.map(
    ({ speed, houseNatal, declination, tropical, position, ...rest }) => {
      const {
        name,
        sign,
        degree,
        minute,
        house,
        retrograde,
        aspects,
        ...other
      } = rest;
      return {
        name,
        sign,
        degree,
        minute: typeof minute === "string" ? parseInt(minute, 10) : minute,
        house,
        retrograde: normalizeRetrograde(retrograde),
        ...(aspects && { aspects }),
        ...other,
      };
    },
  );

/**
 * For transit/progressed planets, use houseNatal as house (where they fall in natal houses)
 * This must happen BEFORE stripForAI removes houseNatal
 */
const useNatalHouse = (planets) =>
  planets.map((planet) => ({
    ...planet,
    house: planet.houseNatal ?? planet.house,
  }));

/**
 * Strip embedded aspects from planets
 * Used for person1Planets in synastry - users don't see Person 1's natal aspects in synastry view
 */
const stripEmbeddedAspects = (planets) =>
  planets.map(({ aspects, ...rest }) => rest);

/**
 * Calculate the lunar phase based on Moon's angular distance from Sun
 * Works for any chart type (natal, progressed, transit, composite, return)
 * @param {Array} planets - Array of planet objects with 'position' field (before stripForAI)
 * @returns {Object|null} - { phase: "Balsamic", degreesFromSun: 343 } or null if Sun/Moon not found
 */
function calculateLunarPhase(planets) {
  if (!planets || planets.length === 0) return null;

  const sun = planets.find((p) => p.name === "Sun");
  const moon = planets.find((p) => p.name === "Moon");

  if (!sun || !moon || sun.position == null || moon.position == null)
    return null;

  // Calculate Moon's position relative to Sun (0-360°)
  let angle = moon.position - sun.position;
  if (angle < 0) angle += 360;

  // Round for display
  const roundedAngle = Math.round(angle);

  // Determine phase based on angle ranges (45° segments centered on each phase)
  let phase;
  if (angle < 22.5 || angle >= 337.5) {
    phase = "New Moon";
  } else if (angle < 67.5) {
    phase = "Crescent";
  } else if (angle < 112.5) {
    phase = "First Quarter";
  } else if (angle < 157.5) {
    phase = "Gibbous";
  } else if (angle < 202.5) {
    phase = "Full Moon";
  } else if (angle < 247.5) {
    phase = "Disseminating";
  } else if (angle < 292.5) {
    phase = "Last Quarter";
  } else {
    phase = "Balsamic";
  }

  return { phase, degreesFromSun: roundedAngle };
}

/**
 * Strip house field from planets
 * Used for person1Planets in synastry - synastry focuses on overlays and aspects, not Person 1's natal houses
 */
const stripHouse = (planets) => planets.map(({ house, ...rest }) => rest);

/**
 * Rename house to inPerson1House for synastry planets
 * Makes it unambiguous that Person 2's planets fall in Person 1's houses (not the reverse)
 * Maintains field ordering: name, sign, degree, minute, inPerson1House, retrograde
 */
const useOverlayHouse = (planets) =>
  planets.map(({ name, sign, degree, minute, house, retrograde, ...rest }) => ({
    name,
    sign,
    degree,
    minute,
    inPerson1House: house,
    retrograde,
    ...rest,
  }));

/**
 * Extract and format fixed stars for AI
 * Keeps only: name, sign, degree, minute, house, magnitude
 * Removes: tropical, position, eclipticLatitude, houseNatal, retrograde, isFixedStar
 */
const extractFixedStarsForAI = (data, zodiacSystem) => {
  if (!data || !Array.isArray(data)) return [];

  const fixedStars = data.filter((item) => item.isFixedStar === true);
  if (fixedStars.length === 0) return [];

  return fixedStars.map((star) => {
    // Calculate degree/minute within sign from position
    const pos = ((star.position % 360) + 360) % 360;
    let degreeInSign;

    if (isMidpointZodiacSystem(zodiacSystem)) {
      // Find sign boundary for True Sidereal
      const boundaries = [
        { sign: "Aries", start: 0 },
        { sign: "Taurus", start: 19.7286 },
        { sign: "Gemini", start: 56.5875 },
        { sign: "Cancer", start: 86.0412 },
        { sign: "Leo", start: 103.19 },
        { sign: "Virgo", start: 141.6065 },
        { sign: "Libra", start: 191.32 },
        { sign: "Scorpio", start: 210.1972 },
        { sign: "Ophiuchus", start: 223.4245 },
        { sign: "Sagittarius", start: 235.7818 },
        { sign: "Capricorn", start: 269.2677 },
        { sign: "Aquarius", start: 294.8435 },
        { sign: "Pisces", start: 318.0103 },
      ];
      const signData = boundaries.find((b) => b.sign === star.sign);
      degreeInSign = signData ? pos - signData.start : pos % 30;
      if (degreeInSign < 0) degreeInSign += 360;
    } else {
      // Tropical - standard 30° signs
      degreeInSign = pos % 30;
    }

    const degree = Math.floor(degreeInSign);
    const minute = Math.floor((degreeInSign - degree) * 60);

    return {
      name: star.name,
      sign: star.sign,
      degree,
      minute,
      house: star.house,
      magnitude: star.magnitude,
    };
  });
};

/**
 * Strip fixed stars from raw data arrays before sending to AI
 * Fixed stars are now extracted separately via extractFixedStarsForAI
 * This prevents sending redundant data and exceeding payload limits
 */
const stripFixedStarsFromRawData = (data) => {
  if (!data || !Array.isArray(data)) return data;
  return data.filter((item) => !item.isFixedStar);
};

// Tropical sign order (standard 30° each)
const TROPICAL_SIGNS = [
  "Aries",
  "Taurus",
  "Gemini",
  "Cancer",
  "Leo",
  "Virgo",
  "Libra",
  "Scorpio",
  "Sagittarius",
  "Capricorn",
  "Aquarius",
  "Pisces",
];

// Midpoint (True Sidereal) sign boundaries - absolute start positions
// Used internally to calculate sign and degree from position
const MIDPOINT_BOUNDARIES = [
  { sign: "Aries", start: 0 },
  { sign: "Taurus", start: 19.7286 },
  { sign: "Gemini", start: 56.5875 },
  { sign: "Cancer", start: 86.0412 },
  { sign: "Leo", start: 103.19 },
  { sign: "Virgo", start: 141.6065 },
  { sign: "Libra", start: 191.32 },
  { sign: "Scorpio", start: 210.1972 },
  { sign: "Ophiuchus", start: 223.4245 },
  { sign: "Sagittarius", start: 235.7818 },
  { sign: "Capricorn", start: 269.2677 },
  { sign: "Aquarius", start: 294.8435 },
  { sign: "Pisces", start: 318.0103 },
];

// Midpoint sign widths - used internally to calculate degreesToNextSign
const MIDPOINT_SIGN_WIDTHS = {
  Aries: 19.73,
  Taurus: 36.86,
  Gemini: 29.45,
  Cancer: 17.15,
  Leo: 38.42,
  Virgo: 49.71,
  Libra: 18.88,
  Scorpio: 13.23,
  Ophiuchus: 12.36,
  Sagittarius: 33.49,
  Capricorn: 25.58,
  Aquarius: 23.17,
  Pisces: 41.99,
};

// Midpoint (True Sidereal) sign order - includes Ophiuchus
const MIDPOINT_SIGNS = [
  "Aries",
  "Taurus",
  "Gemini",
  "Cancer",
  "Leo",
  "Virgo",
  "Libra",
  "Scorpio",
  "Ophiuchus",
  "Sagittarius",
  "Capricorn",
  "Aquarius",
  "Pisces",
];

/**
 * Get the next sign in the zodiac order
 */
function getNextSign(sign, zodiacSystem) {
  const signs = isMidpointZodiacSystem(zodiacSystem) ? MIDPOINT_SIGNS : TROPICAL_SIGNS;
  const index = signs.indexOf(sign);
  if (index === -1) return null;
  return signs[(index + 1) % signs.length];
}

/**
 * Get the previous sign in the zodiac order
 */
function getPreviousSign(sign, zodiacSystem) {
  const signs = isMidpointZodiacSystem(zodiacSystem) ? MIDPOINT_SIGNS : TROPICAL_SIGNS;
  const index = signs.indexOf(sign);
  if (index === -1) return null;
  return signs[(index - 1 + signs.length) % signs.length];
}

/**
 * Get the width of a sign in degrees
 */
function getSignWidth(sign, zodiacSystem) {
  if (isMidpointZodiacSystem(zodiacSystem)) {
    return MIDPOINT_SIGN_WIDTHS[sign] || 30;
  }
  return 30; // Tropical - all signs are 30°
}

/**
 * Get threshold label for distance
 */
function getDistanceThreshold(degrees) {
  if (degrees <= 3) return "very close";
  if (degrees <= 5) return "close";
  if (degrees <= 10) return "somewhat close";
  return "not close";
}

/**
 * Format distance with threshold so AI quotes it directly
 */
function formatDistance(degrees) {
  return `${degrees}° (${getDistanceThreshold(degrees)})`;
}

/**
 * Format house distance with correct cusp terminology
 * The cusp of house X is where house X STARTS, so distance from house 9
 * when in house 10 = distance from the 10th house cusp
 */
function formatHouseDistance(degrees, currentHouse) {
  return `${degrees}° from ${currentHouse}${getOrdinalSuffix(currentHouse)} house cusp (${getDistanceThreshold(degrees)})`;
}

/**
 * Get ordinal suffix for a number (1st, 2nd, 3rd, 4th, etc.)
 */
function getOrdinalSuffix(n) {
  if (n === 1) return "st";
  if (n === 2) return "nd";
  if (n === 3) return "rd";
  return "th";
}

/**
 * Add houseDegree field to planets (how far into the house)
 * Proximity data is now extracted separately via extractProximityData() for token savings
 * Must be called BEFORE stripForAI (needs position field)
 */
function addHouseDegree(planets, houseCusps) {
  return planets.map((planet) => {
    const { position, house } = planet;

    // Calculate houseDegree (like degree for signs)
    let houseDegree = null;
    if (position != null && house && houseCusps?.length) {
      const currentCusp = houseCusps.find((c) => c.name === `House ${house}`);
      if (currentCusp) {
        const pos = ((position % 360) + 360) % 360;
        const currentPos = ((currentCusp.position % 360) + 360) % 360;

        let degreesPast = pos - currentPos;
        if (degreesPast < 0) degreesPast += 360;

        houseDegree = Math.round(degreesPast);
      }
    }

    // Build result with houseDegree positioned right after house
    const { houseDegree: existingHouseDegree, ...rest } = planet;
    const result = {};
    for (const key of Object.keys(rest)) {
      result[key] = rest[key];
      if (key === "house" && houseDegree != null) {
        result.houseDegree = houseDegree;
      }
    }
    return result;
  });
}

/**
 * Extract proximity data from planets into a separate object keyed by planet name
 * Returns { "Sun": { signs: {...}, houses: {...} }, "Moon": {...}, ... }
 * This is sent separately in chartContext and only returned when get_proximity_data tool is called
 * @param {Array} planets - Array of planet objects
 * @param {string} zodiacSystem - Zodiac system for sign width calculation
 * @param {Array} houseCusps - House cusp data
 * @param {string|null} timingMode - 'transit' or 'progressed' to add timing hints, null otherwise
 */
function extractProximityData(planets, zodiacSystem, houseCusps, timingMode = null) {
  const proximityData = {};
  const isProgressed = timingMode === "progressed";

  for (const planet of planets) {
    const { name, sign, degree, position, house, speed } = planet;
    if (!name) continue;

    const proximity = {};

    // Add sign proximity
    if (sign && degree != null) {
      const signWidth = getSignWidth(sign, zodiacSystem);
      const nextSign = getNextSign(sign, zodiacSystem);
      const previousSign = getPreviousSign(sign, zodiacSystem);
      const nextDegrees = Math.round(signWidth - degree);
      const prevDegrees = Math.round(degree);
      proximity.signs = {
        [`to${nextSign}`]: formatDistance(nextDegrees),
        [`from${previousSign}`]: formatDistance(prevDegrees),
      };
      // Add timing hint for sign entry if this is transit/progressed and planet has speed
      if (timingMode && speed && nextDegrees > 0) {
        const hint = calculateTimingHint(nextDegrees, speed, isProgressed, name);
        if (hint) proximity.signs[`to${nextSign}Timing`] = hint;
      }
    }

    // Add house proximity
    if (position != null && house && houseCusps?.length) {
      const currentCusp = houseCusps.find((c) => c.name === `House ${house}`);
      if (currentCusp) {
        const prevHouseNum = house === 1 ? 12 : house - 1;
        const nextHouseNum = house === 12 ? 1 : house + 1;
        const nextCusp = houseCusps.find(
          (c) => c.name === `House ${nextHouseNum}`,
        );
        if (nextCusp) {
          const pos = ((position % 360) + 360) % 360;
          const currentPos = ((currentCusp.position % 360) + 360) % 360;
          const nextPos = ((nextCusp.position % 360) + 360) % 360;

          let degreesToNext = nextPos - pos;
          if (degreesToNext < 0) degreesToNext += 360;
          if (degreesToNext > 180) degreesToNext = 360 - degreesToNext;

          let degreesPast = pos - currentPos;
          if (degreesPast < 0) degreesPast += 360;

          proximity.houses = {
            [`toHouse${nextHouseNum}`]: formatDistance(
              Math.round(degreesToNext),
            ),
            [`fromHouse${prevHouseNum}`]: formatHouseDistance(
              Math.round(degreesPast),
              house,
            ),
          };
          // Add timing hint for house entry if this is transit/progressed and planet has speed
          if (timingMode && speed && degreesToNext > 0) {
            const hint = calculateTimingHint(degreesToNext, speed, isProgressed, name);
            if (hint) proximity.houses[`toHouse${nextHouseNum}Timing`] = hint;
          }
        }
      }
    }

    if (Object.keys(proximity).length > 0) {
      proximityData[name] = proximity;
    }
  }

  return proximityData;
}

/**
 * Convert absolute position (0-360°) to sign/degree/minute
 * Works for both Tropical (30° signs) and Midpoint (unequal signs)
 */
function positionToSignDegree(position, zodiacSystem) {
  // Normalize position to 0-360
  const pos = ((position % 360) + 360) % 360;

  let sign, degreeInSign;

  if (isMidpointZodiacSystem(zodiacSystem)) {
    // Midpoint/True Sidereal - find which sign contains this position
    let signIndex = MIDPOINT_BOUNDARIES.length - 1; // Default to last sign (Pisces)
    for (let i = 0; i < MIDPOINT_BOUNDARIES.length; i++) {
      const current = MIDPOINT_BOUNDARIES[i];
      const next = MIDPOINT_BOUNDARIES[i + 1];
      if (!next || (pos >= current.start && pos < next.start)) {
        signIndex = i;
        break;
      }
    }
    sign = MIDPOINT_BOUNDARIES[signIndex].sign;
    degreeInSign = pos - MIDPOINT_BOUNDARIES[signIndex].start;
  } else {
    // Tropical - standard 30° signs
    const signIndex = Math.floor(pos / 30);
    sign = TROPICAL_SIGNS[signIndex];
    degreeInSign = pos % 30;
  }

  const degree = Math.floor(degreeInSign);
  const minute = Math.floor((degreeInSign - degree) * 60);

  return { sign, degree, minute };
}

/**
 * Gather all available chart context from window.* variables
 */
function gatherChartContext() {
  // Get current settings for filtering aspects (must be retrieved early)
  const currentSettings =
    typeof getSettingsData === "function" ? getSettingsData() : null;

  // Get zodiac system for degree calculation (needed for True Sidereal unequal signs)
  const zodiacSystem = window.natalData?.[0]?.zodiacSystem;
  // Normalize zodiacSystem: metadata stores "Midpoint (True Sidereal)" but calculatePlanetDegrees expects "Midpoint"
  const zodiacSystemNormalized = isMidpointZodiacSystem(zodiacSystem)
    ? "Midpoint"
    : zodiacSystem;

  // For synastry, replace house with the overlay position (where Person 2's planets fall in Person 1's houses)
  // Uses the same calculateHousePosition function as the click handler in sharedNatal.js
  let synastryPlanets = window.synastryPlanets || [];
  if (
    synastryPlanets.length > 0 &&
    window.chart1HouseCusps &&
    window.calculateHousePosition
  ) {
    // Calculate overlay house positions (where Person 2's planets fall in Person 1's houses)
    // Don't include houseInOwnChart to avoid AI confusion - it was reading natal house instead of overlay
    synastryPlanets = synastryPlanets.map((planet) => ({
      ...planet,
      house: window.calculateHousePosition(
        planet.position,
        window.chart1HouseCusps,
      ),
    }));
  }

  const natalPlanets = window.natalPlanets || [];
  const transitPlanets = window.transitPlanets || [];
  const returnPlanets = window.returnPlanets || [];

  // For composite, recalculate house positions using composite house cusps
  // (buildComposite incorrectly copies person 1's houses instead of calculating composite houses)
  let compositePlanets = window.compositePlanets || [];
  if (
    compositePlanets.length > 0 &&
    window.compositeHouseCusps &&
    window.calculateHousePosition
  ) {
    compositePlanets = compositePlanets.map((planet) => ({
      ...planet,
      house: window.calculateHousePosition(
        planet.position,
        window.compositeHouseCusps,
      ),
    }));
  }
  const progressedPlanets = window.progressedPlanets || [];

  // Extract raw house cusps with positions (for internal calculations)
  const rawNatalHouseCusps = (window.natalData || [])
    .filter((item) => item.name?.startsWith("House"))
    .map((h) => ({ name: h.name, position: h.position }));

  // Extract composite house cusps (for composite planets)
  const rawCompositeHouseCusps = (window.compositeHouseCusps || []).map(
    (h) => ({ name: h.name, position: h.position }),
  );

  // Extract return house cusps (for return planets)
  const rawReturnHouseCusps = (window.returnHouseCusps || []).map((h) => ({
    name: h.name,
    position: h.position,
  }));

  // Convert natal house cusps to sign/degree/minute format for AI output
  const natalHouseCusps = rawNatalHouseCusps.map((h) => {
    const { sign, degree, minute } = positionToSignDegree(
      h.position,
      zodiacSystemNormalized,
    );
    return { name: h.name, sign, degree, minute };
  });

  // Convert composite house cusps to sign/degree/minute format for AI output
  const compositeHouseCusps = rawCompositeHouseCusps.map((h) => {
    const { sign, degree, minute } = positionToSignDegree(
      h.position,
      zodiacSystemNormalized,
    );
    return { name: h.name, sign, degree, minute };
  });

  // Convert return house cusps to sign/degree/minute format for AI output
  const returnHouseCusps = rawReturnHouseCusps.map((h) => {
    const { sign, degree, minute } = positionToSignDegree(
      h.position,
      zodiacSystemNormalized,
    );
    return { name: h.name, sign, degree, minute };
  });

  // Get names from metadata for synastry aspects
  const person1Name = window.natalData?.[0]?.name || null;
  const person2Name = window.synastryData?.[0]?.name || null;

  // Calculate synastry aspects between the two charts (with actual names for clarity)
  // Only includes aspects for planets with aspects enabled in settings
  const synastryAspects = calculateSynastryAspects(
    natalPlanets,
    synastryPlanets,
    person1Name,
    person2Name,
    currentSettings,
  );

  // Calculate transit-to-natal aspects
  // Only includes aspects for planets with aspects enabled in settings
  const transitAspects = calculateTransitAspects(
    transitPlanets,
    natalPlanets,
    currentSettings,
  );

  // Calculate progressed-to-natal aspects
  // Only includes aspects for planets with aspects enabled in settings
  const progressedAspects = calculateProgressedAspects(
    progressedPlanets,
    natalPlanets,
    currentSettings,
  );

  // Extract and format natal aspects (from embedded planet.aspects)
  const natalAspects = formatPlanetAspects(natalPlanets);

  // Extract and format composite aspects (from embedded planet.aspects)
  const compositeAspects = formatPlanetAspects(compositePlanets);

  // Extract and format return aspects (from embedded planet.aspects)
  const returnAspects = formatPlanetAspects(returnPlanets);

  // Process graph aspects - extract only description and exact dates (same as backend)
  // This dramatically reduces size vs sending raw graphGroupedAspects
  const graphAspects = (window.graphGroupedAspects || []).map(
    ([description, aspects]) => {
      const exactDates = [];
      aspects.forEach(({ aspect }) => {
        if (aspect.transits) {
          aspect.transits.forEach((transit) => {
            const d = transit.date;
            // Just push date string - graph transits don't have status field
            exactDates.push(
              `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`
            );
          });
        }
      });
      return { description, exactDates };
    },
  );

  // Prepare planets with degrees calculated (needed before extracting proximity or stripping)
  const natalPlanetsWithDegrees = ensureDegrees(
    natalPlanets,
    zodiacSystemNormalized,
  );
  const synastryPlanetsWithDegrees = ensureDegrees(
    synastryPlanets,
    zodiacSystemNormalized,
  );
  const compositePlanetsWithDegrees = ensureDegrees(
    compositePlanets,
    zodiacSystemNormalized,
  );
  const returnPlanetsWithDegrees = ensureDegrees(
    returnPlanets,
    zodiacSystemNormalized,
  );
  const transitPlanetsWithDegrees = useNatalHouse(
    ensureDegrees(transitPlanets, zodiacSystemNormalized),
  );
  const progressedPlanetsWithDegrees = useNatalHouse(
    ensureDegrees(progressedPlanets, zodiacSystemNormalized),
  );

  // Extract proximity data BEFORE stripping position (proximity calculation needs position)
  // Proximity is sent separately and only returned when get_proximity_data tool is called
  const natalProximity =
    natalPlanetsWithDegrees.length > 0
      ? extractProximityData(
          natalPlanetsWithDegrees,
          zodiacSystemNormalized,
          rawNatalHouseCusps,
        )
      : null;
  const synastryProximity =
    synastryPlanetsWithDegrees.length > 0
      ? extractProximityData(
          synastryPlanetsWithDegrees,
          zodiacSystemNormalized,
          rawNatalHouseCusps,
        )
      : null;
  const compositeProximity =
    compositePlanetsWithDegrees.length > 0
      ? extractProximityData(
          compositePlanetsWithDegrees,
          zodiacSystemNormalized,
          rawCompositeHouseCusps,
        )
      : null;
  const returnProximity =
    returnPlanetsWithDegrees.length > 0
      ? extractProximityData(
          returnPlanetsWithDegrees,
          zodiacSystemNormalized,
          rawReturnHouseCusps,
        )
      : null;
  const transitProximity =
    transitPlanetsWithDegrees.length > 0
      ? extractProximityData(
          transitPlanetsWithDegrees,
          zodiacSystemNormalized,
          rawNatalHouseCusps,
          "transit",
        )
      : null;
  const progressedProximity =
    progressedPlanetsWithDegrees.length > 0
      ? extractProximityData(
          progressedPlanetsWithDegrees,
          zodiacSystemNormalized,
          rawNatalHouseCusps,
          "progressed",
        )
      : null;

  // Calculate lunar phases BEFORE stripForAI removes the position field
  // These show the Moon's phase relative to the Sun in each chart context
  const natalLunarPhase = calculateLunarPhase(natalPlanetsWithDegrees);
  const synastryLunarPhase = calculateLunarPhase(synastryPlanetsWithDegrees);
  const compositeLunarPhase = calculateLunarPhase(compositePlanetsWithDegrees);
  const returnLunarPhase = calculateLunarPhase(returnPlanetsWithDegrees);
  const transitLunarPhase = calculateLunarPhase(transitPlanetsWithDegrees);
  const progressedLunarPhase = calculateLunarPhase(
    progressedPlanetsWithDegrees,
  );

  // Apply addHouseDegree BEFORE stripForAI (addHouseDegree needs position, stripForAI removes it)
  // Strip embedded aspects from planets when sending formatted aspects separately (avoids duplication)
  // Only send metadata (first element) from raw data arrays - planets/houses are already extracted separately
  // This reduces payload size significantly and avoids redundant data
  return {
    natalPlanets: stripEmbeddedAspects(
      stripForAI(addHouseDegree(natalPlanetsWithDegrees, rawNatalHouseCusps)),
    ),
    natalData: window.natalData?.[0] ? [window.natalData[0]] : null,
    natalAspects: natalAspects,
    synastryPlanets: useOverlayHouse(
      stripEmbeddedAspects(
        stripForAI(
          addHouseDegree(synastryPlanetsWithDegrees, rawNatalHouseCusps),
        ),
      ),
    ),
    synastryData: window.synastryData?.[0] ? [window.synastryData[0]] : null,
    synastryAspects: synastryAspects,
    compositePlanets: stripEmbeddedAspects(
      stripForAI(
        addHouseDegree(compositePlanetsWithDegrees, rawCompositeHouseCusps),
      ),
    ),
    compositeAspects: compositeAspects,
    // person1Planets removed - backend derives from natalPlanets to avoid duplication
    returnPlanets: stripEmbeddedAspects(
      stripForAI(addHouseDegree(returnPlanetsWithDegrees, rawReturnHouseCusps)),
    ),
    returnAspects: returnAspects,
    returnType: document.getElementById("adjustType")?.value || null,
    returnDate: {
      day: document.getElementById("returnDay")?.value || null,
      month: document.getElementById("returnMonth")?.value || null,
      year: document.getElementById("returnYear")?.value || null,
    },
    transitPlanets: stripForAI(
      addHouseDegree(transitPlanetsWithDegrees, rawNatalHouseCusps),
    ),
    transitAspects: transitAspects,
    progressedPlanets: stripForAI(
      addHouseDegree(progressedPlanetsWithDegrees, rawNatalHouseCusps),
    ),
    progressedAspects: progressedAspects,
    natalHouseCusps: natalHouseCusps,
    compositeHouseCusps:
      compositeHouseCusps.length > 0 ? compositeHouseCusps : null,
    returnHouseCusps: returnHouseCusps.length > 0 ? returnHouseCusps : null,
    natalFixedStars: extractFixedStarsForAI(
      window.natalData,
      zodiacSystemNormalized,
    ),
    // Proximity data extracted separately - only returned when get_proximity_data tool is called
    natalProximity,
    synastryProximity,
    compositeProximity,
    returnProximity,
    transitProximity,
    progressedProximity,
    // Lunar phases - Moon's position relative to Sun in each chart context
    natalLunarPhase,
    synastryLunarPhase,
    compositeLunarPhase,
    returnLunarPhase,
    transitLunarPhase,
    progressedLunarPhase,
    // Note: synastryFixedStars removed - fixed stars are a natal concept, not synastry.
    // Fixed star positions are identical for all charts (they're fixed in the sky).
    // For Person 2's fixed stars, user should swap charts to make Person 2 the main chart.
    // Remove natalData from graphFormData - backend uses chartContext.natalData instead (avoids duplication)
    graphFormData: window.graphFormData
      ? (() => {
          const { natalData, ...rest } = window.graphFormData;
          return rest;
        })()
      : null,
    graphAspects: graphAspects.length > 0 ? graphAspects : null,
    // Current settings from SETTINGS form (reuse settings retrieved at top of function)
    currentSettings: currentSettings,
  };
}

/**
 * Format timestamp for display
 * NOTE: Matches the formatting in community.js for consistency
 */
function formatAITimestamp(timestamp) {
  const date = new Date(timestamp);
  const now = new Date();

  const hours = date.getHours().toString().padStart(2, "0");
  const minutes = date.getMinutes().toString().padStart(2, "0");

  // Today
  if (date.toDateString() === now.toDateString()) {
    return `today ${hours}:${minutes}`;
  }

  // Yesterday
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) {
    return `yesterday ${hours}:${minutes}`;
  }

  // Check if message is older than 7 days
  const msPerDay = 24 * 60 * 60 * 1000;
  const daysDiff = Math.floor((now - date) / msPerDay);

  if (daysDiff > 7) {
    // Show month and day for messages older than a week
    const month = date
      .toLocaleString("en-US", { month: "short" })
      .toLowerCase();
    const day = date.getDate();
    return `${month} ${day} ${hours}:${minutes}`;
  } else {
    // Show weekday for messages within the past week
    const weekday = date
      .toLocaleString("en-US", { weekday: "long" })
      .toLowerCase();
    return `${weekday} ${hours}:${minutes}`;
  }
}

/**
 * Format reset time in user's local timezone
 * @param {string} isoString - ISO timestamp for reset (midnight UTC)
 * @returns {string} Formatted local time string
 */
function formatResetTimeLocal(isoString) {
  if (!isoString) return "midnight UTC";
  const resetDate = new Date(isoString);
  // Format: "5:00 PM" or "17:00" depending on locale
  return resetDate.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Create a message element for the AI chat
 */
function createAIMessageElement(message, isUser, timestamp) {
  const msgDiv = document.createElement("div");
  msgDiv.style.display = "flex";
  msgDiv.style.alignItems = "flex-start";
  msgDiv.style.marginBottom = "10px";

  let avatar;
  if (isUser) {
    avatar = document.createElement("img");
    avatar.src = window.user?.profile_image || "images/misc/anonymouse.png";
    avatar.alt = "User";
    avatar.style.width = "26px";
    avatar.style.height = "26px";
    avatar.style.borderRadius = "50%";
    avatar.style.marginRight = "10px";
    avatar.style.objectFit = "cover";
  } else {
    // AI avatar uses div with CSS mask for color-synced gradient
    avatar = document.createElement("div");
    avatar.className = "ai-avatar";
  }

  const messageContainer = document.createElement("div");
  messageContainer.style.wordWrap = "break-word";
  messageContainer.style.whiteSpace = "pre-wrap";
  messageContainer.style.maxWidth = "90%";
  messageContainer.style.fontSize = "18px";

  const usernameSpan = document.createElement("span");
  usernameSpan.textContent = isUser
    ? window.user?.display_name || "You"
    : "Sky";
  usernameSpan.style.fontWeight = "bold";
  messageContainer.appendChild(usernameSpan);

  const timeSpan = document.createElement("span");
  timeSpan.textContent =
    "  " + formatAITimestamp(timestamp || new Date().toISOString());
  timeSpan.style.fontSize = "12px";
  timeSpan.style.color = "#777";
  timeSpan.style.fontFamily = "Geneva, sans-serif";
  timeSpan.style.position = "relative";
  timeSpan.style.top = "-1px";
  messageContainer.appendChild(timeSpan);

  const messageText = document.createElement("div");
  // Only highlight astro terms in AI messages (not user messages) for safety
  if (isUser) {
    messageText.textContent = message;
  } else {
    messageText.innerHTML = formatAIMessageText(message);
  }
  messageText.style.marginTop = "2px";
  messageContainer.appendChild(messageText);

  msgDiv.appendChild(avatar);
  msgDiv.appendChild(messageContainer);

  return msgDiv;
}

/**
 * Create a typing indicator element
 */
function createTypingIndicator() {
  const indicator = document.createElement("div");
  indicator.id = "ai-typing-indicator";
  indicator.style.display = "flex";
  indicator.style.alignItems = "flex-start";
  indicator.style.marginBottom = "10px";

  // AI avatar uses div with CSS mask for color-synced gradient
  const avatar = document.createElement("div");
  avatar.className = "ai-avatar";

  const dotsContainer = document.createElement("div");
  dotsContainer.innerHTML =
    '<span class="typing-dot">.</span><span class="typing-dot">.</span><span class="typing-dot">.</span>';
  dotsContainer.style.fontSize = "24px";
  dotsContainer.style.color = "#cccccc ";

  indicator.appendChild(avatar);
  indicator.appendChild(dotsContainer);

  return indicator;
}

/**
 * Save suggestions to the server (persists with the AI message)
 * @param {string[]} questions - Array of suggested questions
 */
async function saveSuggestions(questions) {
  try {
    await fetch("/api/ai-chat/save-suggestions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ questions }),
    });
  } catch (error) {
    // Non-critical - suggestions will still display, just won't persist
    console.error("Failed to save suggestions:", error);
  }
}

/**
 * Fetch suggested follow-up questions from the server
 * @param {string} lastUserMessage - The user's last message
 * @param {string} lastAIResponse - The AI's response
 * @returns {Promise<string[]>} Array of suggested questions
 */
async function fetchSuggestions(lastUserMessage, lastAIResponse) {
  try {
    const response = await fetch("/api/ai-chat/suggestions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ lastUserMessage, lastAIResponse }),
    });

    if (!response.ok) return [];

    const data = await response.json();
    const questions = data.questions || [];

    // Save suggestions to persist them with the AI message
    if (questions.length > 0) {
      saveSuggestions(questions);
    }

    return questions;
  } catch (error) {
    console.error("Failed to fetch suggestions:", error);
    return [];
  }
}

/**
 * Create suggestion buttons container
 * @param {string[]} questions - Array of suggested questions
 * @param {function} onClickHandler - Function to call when a suggestion is clicked
 * @returns {HTMLElement} Container with suggestion buttons
 */
function createSuggestionButtons(questions, onClickHandler) {
  const container = document.createElement("div");
  container.className = "ai-suggestions-row";
  container.id = "ai-suggestions";

  for (const question of questions) {
    const btn = document.createElement("button");
    btn.className = "ai-suggestion-btn";
    btn.textContent = question;
    btn.addEventListener("click", () => {
      // Remove suggestions when one is clicked
      container.remove();
      onClickHandler(question);
    });
    container.appendChild(btn);
  }

  return container;
}

/**
 * Remove any existing suggestion buttons
 */
function removeSuggestions() {
  const existing = document.getElementById("ai-suggestions");
  if (existing) existing.remove();
}

/**
 * Create a loading indicator for suggestions
 * Uses the same typing-dot animation as the main AI typing indicator
 */
function createSuggestionsLoading() {
  const container = document.createElement("div");
  container.className = "ai-suggestions-loading";
  container.id = "ai-suggestions-loading";
  container.innerHTML =
    '<span class="typing-dot">.</span><span class="typing-dot">.</span><span class="typing-dot">.</span>';
  return container;
}

/**
 * Adjust scroll spacer height to keep user message at top
 * If content below user message fills the viewport, remove spacer
 * Otherwise, set spacer height to the remaining space needed
 */
function adjustScrollSpacer(chatBox, userMsgElement) {
  const spacer = document.getElementById("ai-scroll-spacer");
  if (!spacer || !userMsgElement) return;

  // Calculate content height below user message (excluding spacer)
  const userMsgBottom = userMsgElement.offsetTop + userMsgElement.offsetHeight;
  const spacerTop = spacer.offsetTop;
  const contentBelowUser = spacerTop - userMsgBottom;

  // Calculate how much space we need to keep user message at top
  const chatBoxHeight = chatBox.clientHeight;
  const neededSpacerHeight =
    chatBoxHeight - userMsgElement.offsetHeight - contentBelowUser;

  if (neededSpacerHeight > 0) {
    // Need spacer to keep user message scrollable to top
    spacer.style.height = neededSpacerHeight + "px";
  } else {
    // Content is tall enough, remove spacer
    spacer.remove();
  }

  // Re-scroll user message to top
  setTimeout(() => {
    chatBox.scrollTop = userMsgElement.offsetTop - chatBox.offsetTop;
  }, 50);
}

/**
 * Update remaining messages count and UI display
 */
function updateRemainingMessages(remaining, limit = null, reset = null) {
  remainingMessages = remaining;
  if (limit !== null) dailyLimit = limit;
  if (reset !== null) resetTime = reset;
  // Update UI if status row exists
  const remainingSpan = document.getElementById("ai-remaining-count");
  if (remainingSpan) {
    remainingSpan.textContent = `${remaining} of ${dailyLimit} remaining today`;
  }
}

/**
 * Create the AI status row (remaining messages + clear history)
 */
function createAIStatusRow() {
  // Don't create if already exists
  if (document.getElementById("ai-status-row")) return;

  const statusRow = document.createElement("div");
  statusRow.id = "ai-status-row";
  statusRow.style.textAlign = "right";
  statusRow.style.fontSize = "12px";
  statusRow.style.color = "#888";
  statusRow.style.marginTop = "4px";
  // Match chatInputRow's width constraints
  statusRow.style.maxWidth = "625px";
  statusRow.style.marginLeft = "auto";
  statusRow.style.marginRight = "auto";
  statusRow.style.paddingRight = "10px";

  const remainingSpan = document.createElement("span");
  remainingSpan.id = "ai-remaining-count";
  remainingSpan.textContent = `${remainingMessages} of ${dailyLimit} remaining today`;
  statusRow.appendChild(remainingSpan);

  const separator = document.createElement("span");
  separator.textContent = " · ";
  statusRow.appendChild(separator);

  const clearLink = document.createElement("span");
  clearLink.textContent = "Clear history";
  clearLink.style.cursor = "pointer";
  clearLink.style.textDecoration = "underline";
  clearLink.addEventListener("click", clearAIChatHistory);
  statusRow.appendChild(clearLink);

  // Insert after chatInputRow as sibling
  const chatInputRow = document.getElementById("chatInputRow");
  if (chatInputRow && chatInputRow.parentNode) {
    chatInputRow.parentNode.insertBefore(statusRow, chatInputRow.nextSibling);
  }
}

/**
 * Remove the AI status row
 */
function removeAIStatusRow() {
  const statusRow = document.getElementById("ai-status-row");
  if (statusRow) {
    statusRow.remove();
  }
}

/**
 * Clear AI chat history
 */
async function clearAIChatHistory() {
  try {
    const response = await fetch("/api/ai-chat/clear", {
      method: "POST",
      credentials: "same-origin",
    });

    if (!response.ok) {
      throw new Error("Failed to clear history");
    }

    // Reload history to show welcome message
    await loadAIChatHistory();
  } catch (error) {
    console.error("Error clearing AI chat history:", error);
  }
}

/**
 * Load AI chat history from server
 */
async function loadAIChatHistory() {
  const chatBox = document.getElementById("chatBox");
  if (!chatBox) return;

  try {
    const response = await fetch("/api/ai-chat/history", {
      credentials: "same-origin",
    });

            const contentType = response.headers.get("content-type");
    if (!contentType || !contentType.includes("application/json")) {
      // Reload to trigger proper redirect flow
      window.location.reload();
      return;
    }

    if (!response.ok) {
      // Handle JSON error responses
      const errorData = await response.json();
      if (errorData.redirectUrl) {
        window.location.href = errorData.redirectUrl;
        return;
      }
      throw new Error(errorData.error || "Failed to load history");
    }

    const data = await response.json();
    const history = data.messages || data; // Support both formats

        freeAccessRequired = false;

        if (data.rateLimit && !freeAccessRequired) {
      updateRemainingMessages(
        data.rateLimit.remaining,
        data.rateLimit.limit,
        data.rateLimit.resetTime,
      );
    }

        if (freeAccessRequired) {
      removeAIStatusRow();
    }

    chatBox.innerHTML = "";

    if (!history || history.length === 0) {
      // Show welcome message
      const welcomeDiv = document.createElement("div");
      welcomeDiv.id = "ai-welcome-message";
      welcomeDiv.style.textAlign = "center";
      welcomeDiv.style.padding = "20px";
      welcomeDiv.style.color = "#666";

      const welcomeTitle = document.createElement("p");
      welcomeTitle.style.fontSize = "18px";
      welcomeTitle.style.marginBottom = "4px";
      welcomeTitle.textContent = "Welcome to AI Chat";
      welcomeDiv.appendChild(welcomeTitle);

      const welcomeSubtitle = document.createElement("p");
      welcomeSubtitle.style.fontSize = "16px";
      welcomeSubtitle.style.color = "#999";
      welcomeSubtitle.textContent = "Ask Sky anything about your charts!";
      welcomeDiv.appendChild(welcomeSubtitle);

            if (freeAccessRequired) {
        const freeMsg = document.createElement("p");
        freeMsg.style.fontSize = "16px";
        freeMsg.style.marginTop = "20px";
        freeMsg.style.color = "#666"; // Match welcome div text color
        freeMsg.innerHTML =
          'AI Chat está livre nesta versão local.';
        welcomeDiv.appendChild(freeMsg);
      }

      // Add starter question buttons
      const starterContainer = document.createElement("div");
      starterContainer.className = "ai-suggestions-row ai-starters";

      const starterQuestions = [
        "Give me a reading",
        "What is my horoscope this week?",
        "What can you help me with?",
      ];

      starterQuestions.forEach((question) => {
        const btn = document.createElement("button");
        btn.className = "ai-suggestion-btn";
        btn.textContent = question;
        btn.addEventListener("click", () => {
          sendAIMessage(question);
        });
        starterContainer.appendChild(btn);
      });

      welcomeDiv.appendChild(starterContainer);

      chatBox.appendChild(welcomeDiv);
      return;
    }

    history.forEach((msg) => {
      const isUser = msg.username !== "Sky";
      const msgElement = createAIMessageElement(
        msg.message,
        isUser,
        msg.timestamp,
      );
      chatBox.appendChild(msgElement);
    });

    // Display saved suggestions from the last AI message if available
    if (history.length > 0) {
      const lastMsg = history[history.length - 1];
      if (lastMsg.username === "Sky" && lastMsg.extra_data) {
        try {
          const extraData = JSON.parse(lastMsg.extra_data);
          if (extraData.suggestions && extraData.suggestions.length > 0) {
            const suggestionsContainer = createSuggestionButtons(
              extraData.suggestions,
              sendAIMessage,
            );
            chatBox.appendChild(suggestionsContainer);
          }
        } catch (e) {
          // Ignore parse errors - extra_data might be in different format
        }
      }
    }

    // Scroll to bottom (smooth, matching community chat)
    setTimeout(() => {
      chatBox.scrollTo({
        top: chatBox.scrollHeight,
        behavior: "smooth",
      });
    }, 100);
  } catch (error) {
    console.error("Error loading AI chat history:", error);
  }
}

/**
 * Send message to AI
 */
async function sendAIMessage(message) {
  const chatBox = document.getElementById("chatBox");
  const chatInput = document.getElementById("chatInput");
  const sendButton = document.getElementById("sendMessage");

  if (!chatBox || !message.trim()) return;

    if (false) { return; }

  // Check if we have messages remaining
  if (remainingMessages <= 0) {
    const localResetTime = formatResetTimeLocal(resetTime);
    const errorElement = createAIMessageElement(
      `You've reached your daily message limit (${dailyLimit} messages). Your limit resets at ${localResetTime}.`,
      false,
      new Date().toISOString(),
    );
    const textDiv = errorElement.querySelector("div > div:last-child");
    if (textDiv) {
      textDiv.style.color = "#c0392b";
    }
    chatBox.appendChild(errorElement);
    chatBox.scrollTop = chatBox.scrollHeight;
    return;
  }

  // Clear welcome message if present
  const welcomeDiv = document.getElementById("ai-welcome-message");
  if (welcomeDiv) {
    welcomeDiv.remove();
  }

  // Remove old suggestions
  removeSuggestions();

  // Remove any existing spacer from previous message
  const existingSpacer = document.getElementById("ai-scroll-spacer");
  if (existingSpacer) existingSpacer.remove();

  // Add user message to chat
  const userMsgElement = createAIMessageElement(
    message.trim(),
    true,
    new Date().toISOString(),
  );
  chatBox.appendChild(userMsgElement);

  // Create spacer element to enable scrolling user message to top
  // Height = chatBox height so there's enough room to scroll
  const scrollSpacer = document.createElement("div");
  scrollSpacer.id = "ai-scroll-spacer";
  scrollSpacer.style.height = chatBox.clientHeight + "px";
  scrollSpacer.style.flexShrink = "0";
  chatBox.appendChild(scrollSpacer);

  // Clear input
  if (chatInput) {
    chatInput.value = "";
    chatInput.style.height = "auto";
  }

  // Disable input while processing
  if (chatInput) chatInput.disabled = true;
  if (sendButton) sendButton.disabled = true;

  // Add typing indicator (before spacer so it's visible)
  const typingIndicator = createTypingIndicator();
  chatBox.insertBefore(typingIndicator, scrollSpacer);

  // Scroll user message to top of chat box
  setTimeout(() => {
    chatBox.scrollTop = userMsgElement.offsetTop - chatBox.offsetTop;
  }, 50);

  // Track current request for potential cancellation
  let abortController = new AbortController();

  // Declare outside try so finally block can access it for reload check
  let messageTextDiv = null;

  try {
    // Gather chart context
    const chartContext = gatherChartContext();

    // Send request
    const response = await fetch("/api/ai-chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      credentials: "same-origin",
      body: JSON.stringify({
        message: message.trim(),
        chartContext: chartContext,
      }),
      signal: abortController.signal,
    });

    // Handle non-OK responses
    if (!response.ok) {
      // Try to parse as JSON for error details
      let errorMessage = "Request failed";
      try {
        const errorData = await response.json();
        if (errorData.redirectUrl) {
          window.location.href = errorData.redirectUrl;
          return;
        }
        errorMessage = errorData.error || errorMessage;
      } catch (e) {
        // Response wasn't JSON
      }
      throw new Error(errorMessage);
    }

    // Remove typing indicator (only if still on AI channel)
    if (isAIChannel) {
      const indicator = document.getElementById("ai-typing-indicator");
      if (indicator) indicator.remove();
    }

    // Create AI message element for streaming response (only if still on AI channel)
    // If user navigated away, we still process the stream (so server saves message)
    // but skip DOM manipulation
    if (isAIChannel) {
      const aiMsgElement = createAIMessageElement(
        "",
        false,
        new Date().toISOString(),
      );
      messageTextDiv = aiMsgElement.querySelector(
        "div > div > div:last-child",
      );
      const spacer = document.getElementById("ai-scroll-spacer");
      if (spacer) {
        chatBox.insertBefore(aiMsgElement, spacer);
      } else {
        chatBox.appendChild(aiMsgElement);
      }
    }

    // Process SSE stream
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let fullText = "";
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");

      // Keep the last potentially incomplete line in the buffer
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (line.startsWith("data: ")) {
          try {
            const data = JSON.parse(line.slice(6));

            if (data.type === "text") {
              fullText += data.content;
              // Only update DOM if still on AI channel
              if (messageTextDiv && isAIChannel) {
                // Apply astro term highlighting as text streams in
                messageTextDiv.innerHTML = formatAIMessageText(fullText);
                // No auto-scroll during streaming - let user's message stay at top
              }
            } else if (data.type === "error") {
              // Only update DOM if still on AI channel
              if (messageTextDiv && isAIChannel) {
                // Error messages don't need highlighting
                messageTextDiv.textContent =
                  data.message || "Sorry, an error occurred. Please try again.";
                messageTextDiv.style.color = "#c0392b";
              }
            } else if (data.type === "done") {
              // Update remaining messages
              if (typeof data.remaining === "number") {
                updateRemainingMessages(data.remaining);
              }
            }
          } catch (e) {
            // Ignore JSON parse errors for incomplete chunks
          }
        }
      }
    }

    // Fetch and save suggested follow-up questions
    // Always fetch (so they're saved for when user returns), but only show DOM updates if on AI channel
    if (fullText && !fullText.includes("error occurred")) {
      // Show loading indicator only if on AI channel
      let loadingIndicator = null;
      if (isAIChannel) {
        loadingIndicator = createSuggestionsLoading();
        const spacerForLoading = document.getElementById("ai-scroll-spacer");
        if (spacerForLoading) {
          chatBox.insertBefore(loadingIndicator, spacerForLoading);
        } else {
          chatBox.appendChild(loadingIndicator);
        }
      }

      fetchSuggestions(message.trim(), fullText).then((questions) => {
        // Remove loading indicator if it exists
        if (loadingIndicator) {
          loadingIndicator.remove();
        }

        // Skip DOM updates if user navigated away from AI channel
        if (!isAIChannel) {
          return;
        }

        if (questions.length > 0) {
          const suggestionsContainer = createSuggestionButtons(
            questions,
            sendAIMessage,
          );
          // Insert before spacer
          const spacerForSuggestions =
            document.getElementById("ai-scroll-spacer");
          if (spacerForSuggestions) {
            chatBox.insertBefore(suggestionsContainer, spacerForSuggestions);
          } else {
            chatBox.appendChild(suggestionsContainer);
          }
        }

        // Adjust spacer height to keep user message at top
        adjustScrollSpacer(chatBox, userMsgElement);
      });
    } else if (isAIChannel) {
      // No suggestions - still need to adjust spacer (only if on AI channel)
      adjustScrollSpacer(chatBox, userMsgElement);
    }
  } catch (error) {
    if (error.name === "AbortError") {
      console.log("AI chat request aborted");
      return;
    }

    console.error("AI chat error:", error);

    // Skip DOM updates if user navigated away from AI channel
    if (!isAIChannel) {
      return;
    }

    // Remove typing indicator
    const indicator = document.getElementById("ai-typing-indicator");
    if (indicator) indicator.remove();

    // Determine user-friendly error message based on error type
    let userMessage;
    const errorMsg = error.message?.toLowerCase() || "";

    if (
      error.name === "TypeError" ||
      errorMsg.includes("fetch") ||
      errorMsg.includes("network") ||
      errorMsg.includes("connection") ||
      errorMsg.includes("internet") ||
      errorMsg.includes("offline")
    ) {
      // Network/connection errors
      userMessage =
        "Connection lost. Please check your internet and try again.";
    } else if (errorMsg.includes("timeout") || error.name === "TimeoutError") {
      // Timeout errors
      userMessage = "The request timed out. Please try again.";
    } else {
      // Generic fallback
      userMessage = "Something went wrong. Please try again.";
    }

    // Show error message
    const errorElement = createAIMessageElement(
      userMessage,
      false,
      new Date().toISOString(),
    );
    const textDiv = errorElement.querySelector("div > div:last-child");
    if (textDiv) {
      textDiv.style.color = "#c0392b";
    }
    chatBox.appendChild(errorElement);

    // Clean up spacer on error
    const errorSpacer = document.getElementById("ai-scroll-spacer");
    if (errorSpacer) errorSpacer.remove();
  } finally {
    // Re-enable input (always, since input is shared across channels)
    if (chatInput) chatInput.disabled = false;
    if (sendButton) sendButton.disabled = false;

    // Auto-focus for desktop users (mobile keyboard popup is intrusive)
    const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
    if (chatInput && isAIChannel && !isMobile) chatInput.focus();

    // If on AI channel but message element is missing/detached (user navigated away and back),
    // reload history to show the newly saved message
    if (isAIChannel && (!messageTextDiv || !document.body.contains(messageTextDiv))) {
      loadAIChatHistory();
    }
  }
}

let freeAccessClickHandler = null;

/**
 * Switch to AI channel mode
 */
function activateAIChannel() {
  // If already active, just scroll to bottom (don't reload and lose suggestions)
  if (isAIChannel) {
    const chatBox = document.getElementById("chatBox");
    if (chatBox) {
      setTimeout(() => {
        chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: "smooth" });
      }, 100);
    }
    return;
  }

  isAIChannel = true;

  // Create status row (remaining messages + clear history)
  createAIStatusRow();
  

  // Update UI to show AI chat
  loadAIChatHistory();
}

/**
 * Deactivate AI channel mode
 */
function deactivateAIChannel() {
  isAIChannel = false;

    const sendButton = document.getElementById("sendMessage");
  if (sendButton && freeAccessClickHandler) {
    sendButton.removeEventListener("click", freeAccessClickHandler, true);
    freeAccessClickHandler = null;
  }

  // Remove status row when leaving AI channel
  removeAIStatusRow();

  // Reset chatBox scroll position to prevent interference with next channel
  const chatBox = document.getElementById("chatBox");
  if (chatBox) {
    chatBox.scrollTop = 0;
  }
}

/**
 * Check if AI channel is active
 */
function isAIChannelActive() {
  return isAIChannel;
}

// Export functions for use in community.js
window.aiChat = {
  activate: activateAIChannel,
  deactivate: deactivateAIChannel,
  isActive: isAIChannelActive,
  sendMessage: sendAIMessage,
  loadHistory: loadAIChatHistory,
  clearHistory: clearAIChatHistory,
};
