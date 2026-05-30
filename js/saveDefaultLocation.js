"use strict";

// Decode HTML entities for proper display of default location
function decodeHtmlEntities(str) {
  if (!str) return str;
  const textarea = document.createElement("textarea");
  textarea.innerHTML = str;
  return textarea.value;
}

document.addEventListener("DOMContentLoaded", () => {
  const saveBtn = document.getElementById("saveDefaultLocationBtn");
  const input = document.getElementById("defaultLocation");
  const messageBox = document.getElementById("defaultLocationMessage");
  let messageTimer = null;

  if (!saveBtn || !input || !messageBox) return;

  // Decode any HTML entities in the default location value
  if (input.value) {
    input.value = decodeHtmlEntities(input.value);
  }

  // Helper to show the loading overlay
  const showLoading = () => {
    const overlay = document.getElementById("loading-overlay");
    if (overlay) {
      overlay.style.display = "block";
      // Ensure spinner is visible when showing overlay
      const spinner = overlay.querySelector(".spinner");
      if (spinner) {
        spinner.style.display = "";
      }
    }
  };

  // Helper to hide the loading overlay completely
  const hideLoading = () => {
    const overlay = document.getElementById("loading-overlay");
    if (overlay) {
      overlay.style.display = "none";
    }
  };

  // Helper to hide just the spinner but keep overlay active
  const hideSpinner = () => {
    const spinner = document.querySelector("#loading-overlay .spinner");
    if (spinner) {
      spinner.style.display = "none";
    }
  };

  async function saveDefaultLocation() {
    clearMessage();

    const location = input.value.trim();

    if (!location) {
      showMessage("Please enter a location to save.");
      return;
    }

    let locations = [];
    try {
      const response = await fetch("/locations.json");
      if (!response.ok)
        throw new Error(`HTTP error! Status: ${response.status}`);
      locations = await response.json();
    } catch (error) {
      console.error("Error loading atlas locations:", error);
      showMessage("Could not validate location. Please try again later.");
      return;
    }

    if (!isValidLocationInput(location, locations)) {
      showMessage("Please select a valid location.");
      return;
    }

    // Show loading overlay
    showLoading();

    try {
      const response = await fetch("/save-default-location", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ defaultLocation: location }),
        credentials: 'same-origin'
      });

      const data = await response.json();
      
            if (false && data.redirectUrl) {
        hideLoading();
        window.location.href = data.redirectUrl;
        return;
      }
      
      if (data.success) {
        // Hide spinner but keep overlay to prevent clicks
        hideSpinner();
        showMessage("Default location saved. Updating...");
        
        // Refresh page after message displays (similar to import charts)
        setTimeout(() => {
          window.location.reload();
        }, 4000);
      } else {
        hideLoading();
        showMessage(data.error || "Error saving location.");
      }
    } catch (error) {
      hideLoading();
      console.error(error);
      showMessage("Request failed.");
    }
  }

  saveBtn.addEventListener("click", saveDefaultLocation);

  input.addEventListener("keydown", (e) => {
    const suggestionsBox = input.nextElementSibling;
    const firstSuggestion = suggestionsBox.querySelector(".suggestion-item");

    if (e.key === "Enter") {
      if (suggestionsBox.style.display === "block" && firstSuggestion) {
        e.preventDefault(); // prevent accidental submit
        input.value = firstSuggestion.textContent;
        suggestionsBox.style.display = "none";
      } else {
        e.preventDefault();
        saveDefaultLocation();
      }
    }
  });

  input.addEventListener("focus", () => {
    input.select();
  });

  function showMessage(text) {
    messageBox.textContent = text;
    messageTimer = setTimeout(() => {
      messageBox.textContent = "";
    }, 4000);
  }

  function clearMessage() {
    messageBox.textContent = "";
    if (messageTimer) {
      clearTimeout(messageTimer);
      messageTimer = null;
    }
  }
});

// Validate helper
function isValidLocationInput(inputValue, locations) {
  const trimmed = inputValue.trim();
  if (locations.includes(trimmed)) {
    return true;
  }
  const latLongRegex = /^.+:\s*-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/;
  return latLongRegex.test(trimmed);
}
