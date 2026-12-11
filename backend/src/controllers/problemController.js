import User from "../models/User.js";
import Problems from "../models/Problems.js";
import { runCode, runTests } from "../lib/codeRunner.js";
import { buildHarness, RESULTS_MARKER as P5_MARKER } from "../lib/p5Harness.js";

// Students only see problems for their own level (SMP/SMA); problems without a level are for everyone.
// level is stored as [] / [""] / ["SMP"], or as a plain string on some older problems.
const problemLevels = (problem) => [].concat(problem.level || []).filter(Boolean);

// a problem with publishAt in the future is scheduled: students see it from that moment on
const isPublished = (problem) => !problem.publishAt || new Date(problem.publishAt) <= new Date();

const canStudentSee = (problem, user) => {
  if (user.role === "Admin") return true;
  if (problem.hidden || !isPublished(problem)) return false;
  const levels = problemLevels(problem);
  return levels.length === 0 || levels.includes(user.level);
};

const publishedFilter = () => ({ $or: [{ publishAt: { $exists: false } }, { publishAt: null }, { publishAt: { $lte: new Date() } }] });

const studentProblemFilter = (user) => ({
  hidden: { $ne: true },
  $and: [
    publishedFilter(),
    {
      $or: [
        { level: { $exists: false } },
        { level: null },
        { level: { $size: 0 } },
        { level: "" },
        ...(user.level ? [{ level: user.level }] : []),
      ],
    },
  ],
});

export const addProblem = async (req, res) => {
  try {
    if (req.user.role !== "Admin") return res.status(403).json({ message: "Forbidden" });

    const data = req.body;
    const existing = await Problems.findOne({ problemId: data.problemId });
    if (existing) return res.status(400).json({ message: "Problem already exists" });

    const problem = await Problems.create(data);
    return res.status(201).json({ message: "Problem added", problem });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
};

const EDITABLE_FIELDS = [
  "title",
  "difficulty",
  "difficultyLevel",
  "category",
  "description",
  "examples",
  "constraints",
  "starterCode",
  "hiddenInputs",
  "expectedOutput",
  "deadline",
  "level",
  "hidden",
];

export const updateProblem = async (req, res) => {
  try {
    if (req.user.role !== "Admin") return res.status(403).json({ message: "Forbidden" });

    // problemId stays the same so problem URLs and users' solved records keep working
    const updates = {};
    for (const field of EDITABLE_FIELDS) {
      if (req.body[field] !== undefined) updates[field] = req.body[field];
    }

    const problem = await Problems.findOneAndUpdate({ problemId: req.params.problemId }, updates, {
      new: true,
      runValidators: true,
    });
    if (!problem) return res.status(404).json({ message: "Problem not found" });

    return res.json({ message: "Problem updated", problem });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
};

// Test cases, reference sketches and check code are the answer key: never send them to students.
const HIDE_ANSWERS = "-hiddenInputs -expectedOutput -expectedOutputs -p5.referenceCode -p5.checks.fn";
// the recorded target animation is only needed on the problem's own page, not in lists
const HIDE_FOR_LIST = `${HIDE_ANSWERS} -p5.demo`;

const LANGUAGES = ["javascript", "python", "java"];

// same normalization the frontend used before grading moved to the server
const normalizeOutput = (output) =>
  output
    .trim()
    .split("\n")
    .map((line) =>
      line
        .trim()
        .replace(/\[\s+/g, "[")
        .replace(/\s+\]/g, "]")
        .replace(/\s*,\s*/g, ",")
    )
    .filter((line) => line.length > 0)
    .join("\n");

// Per-user submission limits: one run at a time, at most SUBMIT_LIMIT runs per window
const SUBMIT_LIMIT = 15;
const SUBMIT_WINDOW_MS = 60 * 1000;
const running = new Set();
const recentSubmits = new Map();

function checkSubmitLimit(userId) {
  if (running.has(userId)) return "Your previous run is still in progress.";
  const now = Date.now();
  const recent = (recentSubmits.get(userId) || []).filter((t) => now - t < SUBMIT_WINDOW_MS);
  if (recent.length >= SUBMIT_LIMIT) return "Too many runs. Please wait a minute and try again.";
  recent.push(now);
  recentSubmits.set(userId, recent);
  return null;
}

// Input/output problems: run the code on every hidden input and compare what it prints.
export async function gradeIo(problem, code, language) {
  const inputs = problem.hiddenInputs || [];
  // per-test answers (may be several lines each) or the older one-line-per-test format
  const expected = problem.expectedOutputs?.length
    ? problem.expectedOutputs
    : (problem.expectedOutput?.[language] || "").trim().split("\n");
  if (inputs.length === 0) return { notGradable: "This problem has no test cases yet." };

  const results = await runTests(language, code, inputs.map((input) => input.replace(/\\n/g, "\n")));

  const outputs = [];
  // pass/fail per test case, so students see which ones are wrong (inputs and expected outputs stay hidden)
  const tests = [];
  let error = "";
  // fewer results than test cases only happens when a run failed
  let passed = results.length === inputs.length;
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    if (result.error && result.error.trim() !== "") {
      error = result.error;
      passed = false;
      break;
    }
    const actual = (result.output || "").trim();
    outputs.push(actual);
    const ok = normalizeOutput(actual) === normalizeOutput(expected[i] || "");
    tests.push(ok);
    if (!ok) passed = false;
  }
  return { passed, outputs, tests, total: inputs.length, error };
}

// p5 sketch problems: run the student's and the reference sketch headless and evaluate the checks.
export async function gradeSketch(problem, code, language) {
  if (language !== "javascript") return { notGradable: "This problem is a p5.js sketch: write it in JavaScript." };
  const checks = problem.p5?.checks || [];
  if (!problem.p5?.referenceCode || checks.length === 0) return { notGradable: "This problem has no checks yet." };

  const harness = buildHarness({
    studentCode: code,
    referenceCode: problem.p5.referenceCode,
    scenarios: problem.p5.scenarios || {},
    checks: checks.map((c) => ({ name: c.name, scenario: c.scenario, fn: c.fn })),
  });
  const run = await runCode("javascript", harness, "");
  const at = (run.output || "").lastIndexOf(P5_MARKER);
  if (at === -1) {
    // the runner failed, or the sketch hung the whole run
    return { passed: false, outputs: [], tests: [], total: checks.length, checks: [], error: run.error || "Your sketch produced no result." };
  }

  const { error, checks: results } = JSON.parse(run.output.slice(at + P5_MARKER.length));
  const passed = !error && results.length > 0 && results.every((c) => c.passed);
  return {
    passed,
    outputs: [],
    tests: error ? [] : results.map((c) => c.passed),
    total: results.length,
    checks: results,
    error: error || "",
  };
}

// Runs the code against the hidden test cases on the server and records the result.
export const submitProblem = async (req, res) => {
  const user = req.user;
  const userKey = user._id.toString();

  const { code, language } = req.body || {};
  if (!LANGUAGES.includes(language) || typeof code !== "string" || !code.trim()) {
    return res.status(400).json({ message: "Invalid code or language" });
  }

  const limitMessage = checkSubmitLimit(userKey);
  if (limitMessage) return res.status(429).json({ message: limitMessage });

  running.add(userKey);
  try {
    const problem = await Problems.findOne({ problemId: req.params.problemId });
    if (!problem || !canStudentSee(problem, user)) {
      return res.status(404).json({ message: "Problem not found" });
    }

    const graded = problem.type === "p5" ? await gradeSketch(problem, code, language) : await gradeIo(problem, code, language);
    if (graded.notGradable) return res.json({ passed: false, outputs: [], error: graded.notGradable });
    const { passed, error } = graded;

    // A failure of the code runner itself (rate limit, network) is not the student's attempt
    const runnerFailed = /^(Code runner|Failed to execute code)/.test(error);
    if (!runnerFailed) {
      // Keep every student's latest code so the teacher can review it (and the student keeps their work).
      // Once solved, the passing code is kept: later failing runs only count as attempts.
      const existing = user.solvedProblems.find((p) => p.problem?.toString() === problem._id.toString());
      if (!existing) {
        user.solvedProblems.push({ problem: problem._id, solved: passed, sourceCode: code, language, submittedAt: new Date(), attempts: 1 });
      } else {
        existing.attempts = (existing.attempts || 0) + 1;
        if (passed || !existing.solved) {
          existing.sourceCode = code;
          existing.language = language;
          existing.submittedAt = new Date();
          if (passed) existing.solved = true;
        }
      }
      await user.save();
    }

    const { notGradable: _unused, ...response } = graded;
    return res.json(response);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  } finally {
    running.delete(userKey);
  }
};

// Full problem including test cases, for the admin edit form
const MAX_DRAFT_LENGTH = 50000;

// Autosave of the code a student is writing, so nothing is lost before (or without) a run.
export const saveDraft = async (req, res) => {
  try {
    const { code, language } = req.body || {};
    if (!LANGUAGES.includes(language) || typeof code !== "string" || code.length > MAX_DRAFT_LENGTH) {
      return res.status(400).json({ message: "Invalid code or language" });
    }

    const problem = await Problems.findOne({ problemId: req.params.problemId }).select("_id level hidden");
    if (!problem || !canStudentSee(problem, req.user)) return res.status(404).json({ message: "Problem not found" });

    const updatedAt = new Date();
    // update this problem + language's draft in place, or add it
    const updated = await User.updateOne(
      { _id: req.user._id, drafts: { $elemMatch: { problem: problem._id, language } } },
      { $set: { "drafts.$.code": code, "drafts.$.updatedAt": updatedAt } }
    );
    if (updated.matchedCount === 0) {
      await User.updateOne({ _id: req.user._id }, { $push: { drafts: { problem: problem._id, language, code, updatedAt } } });
    }
    return res.json({ savedAt: updatedAt });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
};

export const getProblemForEdit = async (req, res) => {
  try {
    if (req.user.role !== "Admin") return res.status(403).json({ message: "Forbidden" });
    const problem = await Problems.findOne({ problemId: req.params.problemId });
    if (!problem) return res.status(404).json({ message: "Problem not found" });
    return res.json(problem);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
};

export const getSolvedProblem = async (req, res) => {
  try {
    const user = req.user;
    const solvedProblems = user.solvedProblems || [];

    const visibility = user.role === "Admin" ? {} : studentProblemFilter(user);
    const problems = await Problems.find(visibility).select(HIDE_FOR_LIST).sort({ difficultyLevel: 1, problemId: 1});
    const drafts = user.drafts || [];
    const results = problems.map((p) => {
      const status = solvedProblems.find(
          (up) => up.problem?.toString() === p._id.toString()
      );
      // autosaved code per language: { python: { code, updatedAt }, ... }
      const problemDrafts = {};
      for (const d of drafts) {
        if (d.problem?.toString() === p._id.toString()) problemDrafts[d.language] = { code: d.code, updatedAt: d.updatedAt };
      }
      return {
        ...p._doc,
        solved: status ? status.solved : false,
        // once solved, submittedAt is no longer updated, so it is the time of the passing run
        solvedAt: status?.solved ? status.submittedAt : null,
        attempts: status?.attempts || 0,
        saveLanguageUser: status && status?.language ? status.language : "",
        saveSourceCode: status && status?.sourceCode ? status.sourceCode : "",
        savedAt: status?.submittedAt || null,
        drafts: problemDrafts,
      };
    });

    return res.json({ problems: results });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: "Server error" });
  }
};

export const getProblemById = async (req, res) => {
  try {
    const { problemId } = req.params;
    if (!problemId) return res.status(400).json({ 
      error: `ProblemId is required: ${problemId}`
    });

    const problem = await Problems.findOne({ problemId }).select(HIDE_ANSWERS);

    if (!problem) return res.status(404).json({ error: "Problem not found" });

    // hidden and not-yet-published problems are only visible to admins (this route is public, so check the optional Clerk session)
    if (problem.hidden || !isPublished(problem)) {
      const clerkId = req.auth?.()?.userId;
      const isAdmin = clerkId && (await User.exists({ clerkId, role: "Admin" }));
      if (!isAdmin) return res.status(404).json({ error: "Problem not found" });
    }

    return res.json(problem);
  } catch (err) {
    return res.status(500).json({ message: "Server error" });
  }
};

export const getProblems = async (req, res) =>{
  try {
    const problems = await Problems.find({ hidden: { $ne: true }, ...publishedFilter() }).select(HIDE_FOR_LIST).sort({ difficultyLevel: 1, problemId: 1});
    return res.json(problems);
  } catch (error) {
    return res.status(500).json({message: "Server error"})
  }
}