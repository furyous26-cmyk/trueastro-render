"use strict";

// Helper to clear error messages after a delay (default 5 seconds)
let clearNatalMessageTimeoutId;
const clearNatalMessage = (delay = 5000) => {
  if (clearNatalMessageTimeoutId) {
    clearTimeout(clearNatalMessageTimeoutId);
  }
  clearNatalMessageTimeoutId = setTimeout(() => {
    const errorElem = document.querySelector(".errorMessage");
    if (errorElem) {
      errorElem.textContent = "";
    }
  }, delay);
};

// Helper function to decode HTML entities (for compatibility with saved charts)
function decodeHtmlEntities(str) {
  if (!str) return str;
  const textarea = document.createElement("textarea");
  textarea.innerHTML = str;
  return textarea.value;
}

// Track delete confirmation state for natal charts
const deleteConfirmationStateNatal = new Map();

// Recent charts
// Fetch recent charts on page load
document.addEventListener("DOMContentLoaded", fetchRecentCharts);

// Update recent charts list
function updateRecentCharts(charts) {
  const recentChartsList = document.getElementById("recentChartsList");
  recentChartsList.innerHTML = "";
  // Clear confirmation state when updating list
  deleteConfirmationStateNatal.clear();

  charts.forEach((chart) => {
    const listItem = document.createElement("li");

    // Container for the chart text and the delete button
    const chartText = document.createElement("span");
    // Decode HTML entities for proper display in the list
    const displayName = decodeHtmlEntities(chart.name);
    const displayLocation = decodeHtmlEntities(chart.location);
    // Pad minute to 2 digits (e.g., 1 becomes 01)
    const paddedMinute = String(chart.minute).padStart(2, "0");
    chartText.textContent = `${displayName} ${chart.day} ${chart.month} ${chart.year} ${chart.hour}:${paddedMinute} ${displayLocation}`;
    chartText.style.cursor = "pointer";

    // Clicking on the chart text populates the form
    chartText.addEventListener("click", () => {
      // Show spinner immediately for visual feedback
      document.getElementById("loading-overlay").style.display = "block";

            fetch("/update-chart-timestamp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: chart.id }),
        credentials: "same-origin",
      })
        .then((response) => response.json())
        .then((data) => {
                    if (false && data.redirectUrl) {
            // Keep spinner showing during redirect
            window.location.href = data.redirectUrl;
            return;
          }

          if (data.success) {
                        // Decode HTML entities for proper display and geodata lookup
            document.getElementById("natalName").value = decodeHtmlEntities(
              chart.name
            );
            document.getElementById("natalDay").value = chart.day;
            document.getElementById("natalMonth").value = chart.month;
            document.getElementById("natalYear").value = chart.year;
            document.getElementById("natalHour").value = chart.hour;
            document.getElementById("natalMinute").value = String(
              chart.minute
            ).padStart(2, "0");
            document.getElementById("natalLocation").value = decodeHtmlEntities(
              chart.location
            );

            // Clear the search field
            document.getElementById("searchChartsInput").value = "";

            updateRecentCharts(data.recentCharts);
            document.dispatchEvent(
              new CustomEvent("chartsUpdated", {
                detail: { charts: data.recentCharts },
              })
            );

            // Trigger the calculation
            document.getElementById("natalCalculate").click();
          } else {
            // Hide spinner on error
            document.getElementById("loading-overlay").style.display = "none";
            // Display server's generic error message to user
            const errorContainer = document.querySelector(".errorMessage");
            if (errorContainer && data.error) {
              errorContainer.textContent = data.error;
              clearNatalMessage();
            }
            console.error(data.error);
          }
        })
        .catch((error) => {
          // Hide spinner on error
          document.getElementById("loading-overlay").style.display = "none";
          // Display generic message for network errors
          const errorContainer = document.querySelector(".errorMessage");
          if (errorContainer) {
            errorContainer.textContent =
              "Unexpected error. Please check your connection.";
            clearNatalMessage();
          }
          console.error("Error updating chart timestamp:", error);
        });
    });

    // Create the delete "x" button
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.textContent = "X";
    deleteButton.className = "deleteChartButton";
    deleteButton.addEventListener("mousedown", (event) => {
      event.preventDefault(); // Prevent search field from losing focus
    });
    deleteButton.addEventListener("click", (event) => {
      event.stopPropagation(); // Prevent triggering the chartText click event

      const isConfirming = deleteConfirmationStateNatal.get(chart.id);

      if (isConfirming) {
        // Second click - actually delete
        deleteChart(chart.id);
        deleteConfirmationStateNatal.delete(chart.id);
      } else {
        // First click - show confirmation
        deleteButton.textContent = "✓";
        deleteButton.style.height = "29px";
        deleteButton.style.width = "30px";
        deleteConfirmationStateNatal.set(chart.id, true);

        // Reset after 5 seconds
        setTimeout(() => {
          if (deleteConfirmationStateNatal.get(chart.id)) {
            deleteButton.textContent = "X";
            deleteButton.style.height = "";
            deleteButton.style.width = "";
            deleteConfirmationStateNatal.delete(chart.id);
          }
        }, 5000);
      }
    });

    listItem.appendChild(chartText);
    listItem.appendChild(deleteButton);

    recentChartsList.appendChild(listItem);
  });
}

// Fetch recent charts from db
function fetchRecentCharts() {
  fetch("/recent-charts", {
    credentials: "same-origin",
  })
    .then((response) => response.json())
    .then((data) => {
      if (data.success) {
        updateRecentCharts(data.recentCharts);
      } else {
        // Display server's generic error message to user
        const errorContainer = document.querySelector(".errorMessage");
        if (errorContainer && data.error) {
          errorContainer.textContent = data.error;
          clearNatalMessage();
        }
        console.error(data.error);
      }
    })
    .catch((error) => {
      // Display generic message for network errors
      if (!(error instanceof SyntaxError)) {
        const errorContainer = document.querySelector(".errorMessage");
        if (errorContainer) {
          errorContainer.textContent =
            "Unexpected error. Please check your connection.";
          clearNatalMessage();
        }
      }
      console.error("Error fetching recent charts:", error);
    });
}

// Save button
// public/js/saveLoadNatal.js
document.getElementById("natalSave").addEventListener("click", () => {
  const overlay = document.getElementById("loading-overlay");
  if (overlay) overlay.style.display = "block";

  const storedNatalData = localStorage.getItem("natalData");
  if (!storedNatalData) {
    const errorElem = document.querySelector(".errorMessage");
    if (overlay) overlay.style.display = "none";
    if (errorElem) {
      errorElem.textContent = "Calculate a natal chart before saving it.";
      clearNatalMessage();
    }
    return;
  }

  const natalData = JSON.parse(storedNatalData);
  if (!natalData || !natalData.name) {
    const errorElem = document.querySelector(".errorMessage");
    if (overlay) overlay.style.display = "none";
    if (errorElem) {
      errorElem.textContent = "O mapa natal não pode ser salvo porque os dados estão incompletos.";
      clearNatalMessage();
    }
    return;
  }

  const chartData = {
    name: natalData.name,
    year: natalData.year,
    month: natalData.month,
    day: natalData.day,
    hour: natalData.hour,
    minute: natalData.minute,
    lat: natalData.lat,
    long: natalData.long,
    utc: natalData.utcOffset ?? natalData.utc ?? 0,
    location: natalData.location,
  };

  fetch("/save-chart", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(chartData),
    credentials: "same-origin",
  })
    .then((response) => response.json())
    .then((data) => {
      // Hide the loading overlay
      document.getElementById("loading-overlay").style.display = "none";

            if (false && data.redirectUrl) {
        window.location.href = data.redirectUrl;
        return;
      }

      // Otherwise, if the chart was saved successfully, update recent charts.
      if (data.success) {
        updateRecentCharts(data.recentCharts);
        document.querySelector(".errorMessage").textContent = "";
        // Update synastry page recent charts
        document.dispatchEvent(
          new CustomEvent("chartsUpdated", {
            detail: { charts: data.recentCharts },
          })
        );
      } else if (data.error === "Chart already exists in database.") {
        document.querySelector(".errorMessage").textContent =
          "Chart already exists in database.";
        clearNatalMessage();
      } else if (
        data.error === "Chart limit reached. Maximum allowed charts is 5000."
      ) {
        document.querySelector(".errorMessage").textContent =
          "Chart limit reached. Maximum allowed charts is 5000.";
        clearNatalMessage();
      } else {
        document.querySelector(".errorMessage").textContent =
          "Error saving chart. Please check your connection.";
        clearNatalMessage();
      }
    })
    .catch((error) => {
      document.querySelector(".errorMessage").textContent =
        "Unexpected error. Please check your connection.";
      clearNatalMessage();
      console.error("Error saving chart:", error);
    });
});

// Delete chart
function deleteChart(chartId) {
  // Show spinner during delete operation
  document.getElementById("loading-overlay").style.display = "block";

  fetch("/delete-chart", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ id: chartId }),
    credentials: "same-origin",
  })
    .then((response) => response.json())
    .then((data) => {
      // Hide spinner after operation completes
      document.getElementById("loading-overlay").style.display = "none";

      if (data.success) {
        const searchInput = document.getElementById("searchChartsInput");

        // If search field is focused, ONLY re-run the search (skip updating with recent charts)
        if (document.activeElement === searchInput) {
          const query = searchInput.value.trim();
          fetch(`/search-charts?query=${encodeURIComponent(query)}`, {
            credentials: "same-origin",
          })
            .then((response) => response.json())
            .then((searchData) => {
              if (searchData.success) {
                updateRecentCharts(searchData.recentCharts);
                document.dispatchEvent(
                  new CustomEvent("chartsUpdated", {
                    detail: { charts: searchData.recentCharts },
                  })
                );
              }
            })
            .catch((error) => {
              console.error("Error re-running search after deletion:", error);
            });
        } else {
          // Not in search mode - update with recent charts
          updateRecentCharts(data.recentCharts);
          document.dispatchEvent(
            new CustomEvent("chartsUpdated", {
              detail: { charts: data.recentCharts },
            })
          );
        }
        document.querySelector(".errorMessage").textContent = "";
      } else {
        document.querySelector(".errorMessage").textContent =
          "Error deleting chart. Please try again.";
        clearNatalMessage();
      }
    })
    .catch((error) => {
      // Hide spinner on error
      document.getElementById("loading-overlay").style.display = "none";

      document.querySelector(".errorMessage").textContent =
        "An unexpected error occurred while deleting the chart.";
      clearNatalMessage();
      console.error(error);
    });
}

// Search charts
document
  .getElementById("searchChartsInput")
  .addEventListener("input", (event) => {
    const query = event.target.value.trim().toLowerCase();

    // If the search input is empty, check if field is focused
    if (query === "") {
      if (document.activeElement === event.target) {
        // Field is focused and empty - show all charts
        fetch(`/search-charts?query=`, {
          credentials: "same-origin",
        })
          .then((response) => response.json())
          .then((data) => {
            if (data.success) {
              updateRecentCharts(data.recentCharts);
            }
          })
          .catch((error) => {
            console.error("Error fetching all charts:", error);
          });
      } else {
        // Field is not focused - show recent charts
        fetchRecentCharts();
      }
      return;
    }

    // Fetch filtered charts from the server
    fetch(`/search-charts?query=${encodeURIComponent(query)}`, {
      credentials: "same-origin",
    })
      .then((response) => response.json())
      .then((data) => {
        if (data.success) {
          updateRecentCharts(data.recentCharts);
        } else {
          // Display server's generic error message to user
          const errorContainer = document.querySelector(".errorMessage");
          if (errorContainer && data.error) {
            errorContainer.textContent = data.error;
            clearNatalMessage();
          }
          console.error(data.error);
        }
      })
      .catch((error) => {
        // Display generic message for network errors
        const errorContainer = document.querySelector(".errorMessage");
        if (errorContainer) {
          errorContainer.textContent =
            "Unexpected error. Please check your connection.";
          clearNatalMessage();
        }
        console.error("Error searching charts:", error);
      });
  });

// Show all charts when clicking into empty search field
document
  .getElementById("searchChartsInput")
  .addEventListener("focus", (event) => {
    const query = event.target.value.trim();

    if (query === "") {
      fetch(`/search-charts?query=`, {
        credentials: "same-origin",
      })
        .then((response) => response.json())
        .then((data) => {
          if (data.success) {
            updateRecentCharts(data.recentCharts);
          }
        })
        .catch((error) => {
          console.error("Error fetching all charts:", error);
        });
    }
  });

// Show recent charts when clicking away from empty search field
document
  .getElementById("searchChartsInput")
  .addEventListener("blur", (event) => {
    const query = event.target.value.trim();

    if (query === "") {
      setTimeout(() => {
        fetchRecentCharts();
      }, 100);
    }
  });

// Get recent charts updates from synastry page
document.addEventListener("chartsUpdated", (event) => {
  updateRecentCharts(event.detail.charts);
});
