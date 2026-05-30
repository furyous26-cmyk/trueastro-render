"use strict";

// Main-page profile manager. Saves the birth form + current wheel/settings locally
// and exposes settings/profile saving without leaving MAIN.
(function () {
  const PROFILE_KEY = "astroMainUserProfiles.v1";

  function $(id) { return document.getElementById(id); }
  function now() { return new Date().toISOString(); }
  function safeJson(value, fallback) { try { return JSON.parse(value); } catch (_) { return fallback; } }
  function readProfiles() { return safeJson(localStorage.getItem(PROFILE_KEY), []); }
  function writeProfiles(list) { localStorage.setItem(PROFILE_KEY, JSON.stringify(list)); }
  function message(text, isSettings = false) {
    const el = document.querySelector(isSettings ? ".errorMessageSettings" : ".errorMessage");
    if (el) {
      el.textContent = text;
      setTimeout(() => { if (el.textContent === text) el.textContent = ""; }, 4000);
    }
  }
  function getFormSnapshot() {
    return {
      name: $("natalName")?.value || "",
      day: $("natalDay")?.value || "",
      month: $("natalMonth")?.value || "",
      year: $("natalYear")?.value || "",
      hour: $("natalHour")?.value || "",
      minute: $("natalMinute")?.value || "",
      location: $("natalLocation")?.value || "",
    };
  }
  function fillForm(snapshot) {
    if (!snapshot) return;
    if ($("natalName")) $("natalName").value = snapshot.name || "";
    if ($("natalDay")) $("natalDay").value = snapshot.day || "";
    if ($("natalMonth")) $("natalMonth").value = snapshot.month || "";
    if ($("natalYear")) $("natalYear").value = snapshot.year || "";
    if ($("natalHour")) $("natalHour").value = snapshot.hour || "";
    if ($("natalMinute")) $("natalMinute").value = String(snapshot.minute || "").padStart(2, "0");
    if ($("natalLocation")) $("natalLocation").value = snapshot.location || "";
  }
  function settingsSnapshot() {
    if (typeof getSettingsData === "function") return getSettingsData();
    return safeJson(localStorage.getItem("settingsData"), {});
  }
  function loadSettings(settings) {
    if (settings && typeof loadSettingsIntoForm === "function") loadSettingsIntoForm(settings);
  }
  function renderProfiles() {
    const list = $("mainProfilesList");
    if (!list) return;
    list.innerHTML = "";
    readProfiles()
      .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
      .forEach((profile) => {
        const li = document.createElement("li");
        const span = document.createElement("span");
        span.textContent = `${profile.profileName} — ${profile.chart?.name || "Untitled"} ${profile.chart?.day || ""} ${profile.chart?.month || ""} ${profile.chart?.year || ""}`;
        span.style.cursor = "pointer";
        span.addEventListener("click", () => {
          if ($("mainProfileName")) $("mainProfileName").value = profile.profileName || "";
          fillForm(profile.chart);
          loadSettings(profile.settings);
          $("natalCalculate")?.click();
          message("Profile loaded.");
        });
        const del = document.createElement("button");
        del.type = "button";
        del.textContent = "X";
        del.className = "deleteChartButton";
        del.addEventListener("click", (event) => {
          event.stopPropagation();
          writeProfiles(readProfiles().filter((p) => p.id !== profile.id));
          renderProfiles();
          message("Profile deleted.");
        });
        li.appendChild(span);
        li.appendChild(del);
        list.appendChild(li);
      });
  }
  function saveUserProfile() {
    const chart = getFormSnapshot();
    const profileName = ($("mainProfileName")?.value || chart.name || "Main Profile").trim() || "Main Profile";
    const profiles = readProfiles();
    const existing = profiles.find((p) => String(p.profileName || "").toLowerCase() === profileName.toLowerCase());
    const item = {
      id: existing?.id || `profile_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      profileName,
      chart,
      settings: settingsSnapshot(),
      natalData: safeJson(localStorage.getItem("natalData"), null),
      created_at: existing?.created_at || now(),
      updated_at: now(),
    };
    const next = [item, ...profiles.filter((p) => p.id !== item.id)].slice(0, 100);
    writeProfiles(next);
    renderProfiles();
    window.dispatchEvent(new CustomEvent("mainProfilesUpdated", { detail: { profiles: next } }));
    message("User profile saved.");
  }
  function saveSettingsProfileFromMain() {
    const field = $("settingsName");
    const mainName = ($("mainProfileName")?.value || $("natalName")?.value || "Main Settings").trim();
    if (field && !field.value.trim()) field.value = mainName;
    if (typeof getSettingsData !== "function") {
      message("Settings are not ready yet.");
      return;
    }
    const payload = { settingsName: field?.value || mainName, settings_json: JSON.stringify(getSettingsData()) };
    fetch("/save-settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      credentials: "same-origin",
    })
      .then((response) => response.json())
      .then((data) => {
        if (data.success) {
          if (typeof updateRecentSettings === "function") updateRecentSettings(data.recentSettings || []);
          message("Settings profile saved.");
        } else {
          message(data.error || "Error saving settings profile.");
        }
      })
      .catch(() => message("Unexpected error saving settings profile."));
  }
  document.addEventListener("DOMContentLoaded", () => {
    $("mainSaveUserProfile")?.addEventListener("click", saveUserProfile);
    $("mainSaveSettingsProfile")?.addEventListener("click", saveSettingsProfileFromMain);
    renderProfiles();
  });
})();
