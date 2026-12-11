// Turns a problem from a set file into what is stored in the database.
// p5 sketch problems are written with real check functions; the database keeps their source as text,
// and the reference sketch is recorded once as the target animation students see.
import { recordDemo } from "../src/lib/p5Harness.js";

export function prepareProblem(problem) {
  if (problem.type !== "p5") return problem;
  const { referenceCode, scenarios = {}, demoScenario = "default", checks = [] } = problem.p5;
  if (!scenarios[demoScenario]) throw new Error(`${problem.problemId}: no "${demoScenario}" scenario for the demo`);
  return {
    ...problem,
    hiddenInputs: [],
    expectedOutput: {},
    p5: {
      referenceCode,
      scenarios,
      checks: checks.map((c) => ({ name: c.name, scenario: c.scenario || "default", fn: typeof c.fn === "function" ? c.fn.toString() : c.fn })),
      demo: recordDemo(referenceCode, scenarios[demoScenario]),
    },
  };
}
