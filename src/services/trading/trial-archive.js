"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { PROFILES, profileFor } = require("./profiles");
const { resolveDataDir } = require("../../utils/data-dir");

class TrialArchive {
  constructor(dataDir, defaults = []) {
    this.file = path.join(dataDir || resolveDataDir(), "trading-lab", "trial-archive.json");
    this.ids = new Set(fs.existsSync(this.file) ? JSON.parse(fs.readFileSync(this.file, "utf8")) : defaults);
  }
  has(strategy) {
    return this.ids.has(profileFor(strategy)?.id);
  }
  list() {
    return PROFILES.map(p => ({ ...p, archived: this.ids.has(p.id) }));
  }
  set(id, archived) {
    if (!PROFILES.some(p => p.id === id) || typeof archived !== "boolean") {
      throw Object.assign(new Error("Expected a known trial and a boolean archived flag"), { statusCode: 400, expose: true });
    }
    const next = new Set(this.ids);
    if (archived) next.add(id);
    else next.delete(id);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + ".tmp", JSON.stringify([...next]));
    fs.renameSync(this.file + ".tmp", this.file);
    this.ids = next;
    return this.list();
  }
  guard(strategy) {
    if (this.has(strategy)) throw Object.assign(new Error("Archived trial. New entries and resets are disabled."), {
      statusCode: 409, expose: true,
    });
  }
}
module.exports = { TrialArchive };
