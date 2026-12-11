// Seeds problems into MongoDB. Problems whose problemId already exists are skipped.
// Usage (from the backend folder): npm run seed -- --set sesi1 --level SMP --deadline 2026-10-04
// --set: which problem set to seed (default sesi1, see problems/index.js).
// --level (SMP/SMA) optional; defaults to the set's LEVEL if it has one, otherwise the problems are for every level.
// --deadline optional, Jakarta time: "YYYY-MM-DD HH:MM", or YYYY-MM-DD for the end of that day; without it there is no deadline.
// --publish optional, Jakarta time: students see the problems from then on (before it only admins do).
// --hidden optional: only admins see the problems until they are made visible (Edit problem > Visibility).
// To change the schedule of problems that are already in the database: scripts/schedule.js
import mongoose from "mongoose";
import Problem from "./src/models/Problems.js";
import { ENV } from "./src/lib/env.js";
import { SETS } from "./problems/index.js";
import { prepareProblem } from "./problems/prepare.js";
import { arg, parseJakarta } from "./problems/dates.js";

const seed = async () => {
  const setName = arg("set") || "sesi1";
  const set = SETS[setName];
  if (!set) {
    console.error(`--set must be one of: ${Object.keys(SETS).join(", ")}`);
    process.exit(1);
  }
  const level = arg("level") || set.LEVEL;
  if (level && !["SMP", "SMA"].includes(level)) {
    console.error("--level must be SMP or SMA");
    process.exit(1);
  }
  // a deadline date without a time means the end of that day (same as the web form); a release date, its start
  const deadline = parseJakarta(arg("deadline"), "deadline");
  const publishAt = parseJakarta(arg("publish"), "publish", "00:00:00");
  if (!ENV.DB_URL) {
    console.error("DB_URL is not set in backend/.env");
    process.exit(1);
  }

  try {
    await mongoose.connect(ENV.DB_URL);
    console.log("MongoDB connected");

    const hidden = process.argv.includes("--hidden");
    console.log(`Set: ${setName}, level: ${level || "all"}, publish: ${publishAt || "now"}, deadline: ${deadline || "-"}${hidden ? ", hidden" : ""}`);
    for (const p of set.PROBLEMS) {
      if (await Problem.exists({ problemId: p.problemId })) {
        console.log(`Skipped (already exists): ${p.title}`);
        continue;
      }
      await Problem.create({ ...prepareProblem(p), level: level ? [level] : [], deadline: deadline ? [deadline] : [], hidden, ...(publishAt ? { publishAt } : {}) });
      console.log(`Seeded: ${p.title}`);
    }

    console.log("All problems seeded");
  } catch (err) {
    console.error(err);
  } finally {
    await mongoose.disconnect();
  }
};

seed();
