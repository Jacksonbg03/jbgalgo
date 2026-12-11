// Sets when the problems of a set are released and due, for problems already in the database.
// Usage (from the backend folder):
//   node scripts/schedule.js --set smp-holiday-w2 --publish "2026-12-19 12:00" --deadline "2026-12-26 12:00" [--show] [--confirm]
// --publish / --deadline: Jakarta time ("none" removes it). --show: also make hidden problems visible (hidden = false).
// Without --confirm it only lists what would change.
import mongoose from "mongoose";
import { ENV } from "../src/lib/env.js";
import Problems from "../src/models/Problems.js";
import { SETS } from "../problems/index.js";
import { arg, parseJakarta } from "../problems/dates.js";

const set = SETS[arg("set")];
if (!set) {
  console.error(`--set must be one of: ${Object.keys(SETS).join(", ")}`);
  process.exit(1);
}

const $set = {};
const $unset = {};
const publish = arg("publish");
const deadline = arg("deadline");
if (publish === "none") $unset.publishAt = "";
else if (publish) $set.publishAt = new Date(parseJakarta(publish, "publish", "00:00:00"));
if (deadline === "none") $set.deadline = [];
else if (deadline) $set.deadline = [new Date(parseJakarta(deadline, "deadline"))];
if (process.argv.includes("--show")) $set.hidden = false;
if (!Object.keys($set).length && !Object.keys($unset).length) {
  console.error("Nothing to change: pass --publish, --deadline and/or --show");
  process.exit(1);
}

const fmt = (d) => (d ? new Date(d).toLocaleString("en-GB", { timeZone: "Asia/Jakarta", dateStyle: "medium", timeStyle: "short" }) : "-");
await mongoose.connect(ENV.DB_URL);
const ids = set.PROBLEMS.map((p) => p.problemId);
const found = await Problems.find({ problemId: { $in: ids } }, "problemId title hidden publishAt deadline").lean();
for (const p of found) {
  console.log(`${p.problemId}: publish ${fmt(p.publishAt)} → ${fmt($set.publishAt ?? ($unset.publishAt !== undefined ? null : p.publishAt))}, ` +
    `deadline ${fmt(p.deadline?.[0])} → ${fmt($set.deadline ? $set.deadline[0] : p.deadline?.[0])}${p.hidden ? `, hidden → ${$set.hidden === false ? "visible" : "hidden"}` : ""}`);
}
const missing = ids.filter((id) => !found.some((p) => p.problemId === id));
if (missing.length) console.log(`Not in the database (seed them first): ${missing.join(", ")}`);

if (!process.argv.includes("--confirm")) {
  console.log("\nDry run. Run again with --confirm to apply.");
} else {
  const update = { ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) };
  const r = await Problems.updateMany({ problemId: { $in: ids } }, update);
  console.log(`${r.modifiedCount} problem(s) updated.`);
}
await mongoose.disconnect();
