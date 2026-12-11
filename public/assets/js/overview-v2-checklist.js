(function () {
  "use strict";

  const checklist = document.getElementById("market-checklist");
  if (!checklist) return;

  const storageKey = "market-command.market-checklist";
  const dayMs = 86400000;
  const inputs = [...checklist.querySelectorAll('input[type="checkbox"]')];
  const cadence = checklist.querySelector("#market-checklist-cadence");
  const count = checklist.querySelector("#market-checklist-count");
  const next = checklist.querySelector("#market-checklist-next");
  const intervals = new Set([...cadence.options].map((option) => Number(option.value)));
  const resetDate = new Intl.DateTimeFormat(undefined, {
    month: "short", day: "numeric", timeZone: "UTC",
  });
  let state;
  let timer;

  // Represent local calendar dates as whole days so daylight saving does not shift the reset.
  function localDay(date = new Date()) {
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs;
  }

  function loadState() {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey));
      if (intervals.has(saved?.days) && Number.isInteger(saved.start) && Array.isArray(saved.checked)) {
        return saved;
      }
    } catch {
      // The checklist also works for the current visit when storage is unavailable.
    }
    return { days: 1, start: localDay(), checked: [] };
  }

  function saveState() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Keep the in-memory state usable.
    }
  }

  function resetIfDue(today) {
    const elapsed = today - state.start;
    if (elapsed < state.days) return;
    state.start += Math.floor(elapsed / state.days) * state.days;
    state.checked = [];
    saveState();
  }

  function render() {
    cadence.value = String(state.days);
    let reviewed = 0;
    for (const input of inputs) {
      input.checked = state.checked.includes(input.value);
      if (input.checked) reviewed++;
    }
    const progress = `${reviewed} of ${inputs.length} reviewed`;
    if (count.textContent !== progress) count.textContent = progress;
    next.textContent = `Next reset ${resetDate.format((state.start + state.days) * dayMs)} at local midnight`;
  }

  function refresh() {
    const now = new Date();
    resetIfDue(localDay(now));
    render();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    clearTimeout(timer);
    timer = setTimeout(refresh, midnight - now);
  }

  state = loadState();
  for (const input of inputs) {
    input.addEventListener("change", () => {
      const checked = input.checked;
      resetIfDue(localDay());
      const selected = new Set(state.checked);
      if (checked) selected.add(input.value);
      else selected.delete(input.value);
      state.checked = [...selected];
      saveState();
      render();
    });
  }
  cadence.addEventListener("change", () => {
    const today = localDay();
    resetIfDue(today);
    state.days = Number(cadence.value);
    state.start = today;
    saveState();
    render();
  });
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    state = loadState();
    refresh();
  });
  window.addEventListener("pageshow", refresh);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  refresh();
})();
