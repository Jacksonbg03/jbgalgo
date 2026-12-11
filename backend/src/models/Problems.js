import mongoose from "mongoose";

const problemsSchema = new mongoose.Schema(
  {
    problemId: { type: String, required: true, unique: true }, // ex: "two-sum"
    title: { type: String, required: true },
    difficulty: { type: String, enum: ["Easy", "Medium", "Hard"], required: true },
    difficultyLevel: { type: Number, enum: [1, 2, 3], required: true },
    category: { type: [String], default: [] },
    description: {
      text: String,
      notes: [String],
    },
    examples: [
      {
        input: String,
        output: String,
        explanation: String,
      },
    ],
    constraints: [String],
    starterCode: {
      javascript: String,
      python: String,
      java: String,
    },
    hiddenInputs: [String],
    expectedOutput: {
      javascript: String,
      python: String,
      java: String,
    },
    // optional, one entry per hidden input and the same for every language; an entry may span several lines.
    // When set it is used instead of expectedOutput (which holds exactly one line per hidden input).
    expectedOutputs: { type: [String], default: undefined },
    deadline: [Date],
    level: [String],
    // hidden problems are only listed for admins
    hidden: { type: Boolean, default: false },
    // optional release time: before it, the problem is only listed for admins (like hidden)
    publishAt: Date,
    // "io": graded by comparing printed output with expectedOutput per hidden input
    // "p5": a p5.js sketch, graded by checks that compare its drawing with a reference sketch
    type: { type: String, enum: ["io", "p5"], default: "io" },
    p5: {
      referenceCode: String, // answer key, never sent to students
      scenarios: { type: mongoose.Schema.Types.Mixed }, // name -> { frames, seed, events }
      checks: [{ _id: false, name: String, scenario: String, fn: String }], // fn is never sent to students
      demo: { type: mongoose.Schema.Types.Mixed }, // recorded reference drawing, shown as the target animation
    },
  },
  { timestamps: true }
);

const Problems = mongoose.model("Problem", problemsSchema);

export default Problems;
