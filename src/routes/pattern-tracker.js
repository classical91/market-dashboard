const { Router } = require("express");

function createPatternTrackerRouter({ patternTrackerService, signalBotService }) {
  const router = Router();

  // Read-only, unauthenticated — same as the scanners themselves.
  router.get("/stats", (req, res) => {
    res.json(patternTrackerService.stats());
  });

  router.get("/log", (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 500);
    res.json({ entries: patternTrackerService.recent(limit) });
  });

  // Health of the Signal Bot loop that feeds this log: whether it is
  // scanning, when the last scan finished, and the latest stretch without a
  // scan. Read-only and holds no secrets; scanner error text is kept short.
  router.get("/bot-health", (req, res) => {
    if (!signalBotService) {
      res.json({ state: "disabled", enabled: false, reason: "Signal bot is not configured" });
      return;
    }
    const health = signalBotService.status();
    res.json({ ...health, lastErrors: health.lastErrors.map((error) => String(error).slice(0, 200)) });
  });

  return router;
}

module.exports = { createPatternTrackerRouter };
