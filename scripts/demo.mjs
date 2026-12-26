import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function run(args) {
  const result = spawnSync(process.execPath, ["dist/cli.js", ...args], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout);
    process.exit(result.status ?? 2);
  }
  return result.stdout;
}

function readSummary(dir) {
  return JSON.parse(fs.readFileSync(path.join(root, dir, "report.json"), "utf8")).summary;
}

run(["check", "--config", "examples/demo/config.json", "--base", "examples/demo/base", "--head", "examples/demo/head", "--out", "report/broken"]);
const broken = readSummary("report/broken");
run(["check", "--config", "examples/demo/config.json", "--base", "examples/demo/base", "--head", "examples/demo/head-fixed", "--out", "report/fixed"]);
const fixed = readSummary("report/fixed");

const failures = [];
if (broken.references !== 7) failures.push(`expected 7 references, got ${broken.references}`);
if (broken.uniqueTargets !== 6) failures.push(`expected 6 unique targets, got ${broken.uniqueTargets}`);
if (broken.newFailures !== 3) failures.push(`expected 3 new failures, got ${broken.newFailures}`);
if (broken.newFailureTargets !== 2) failures.push(`expected 2 new failure targets, got ${broken.newFailureTargets}`);
if (broken.historical !== 1 || broken.fixed !== 1 || broken.compatible !== 1 || broken.unknown !== 1) {
  failures.push("expected one historical, fixed, compatible, and unknown finding");
}
if (fixed.newFailures !== 0) failures.push(`fixed demo still has ${fixed.newFailures} new failures`);
if (fixed.unknown !== 1) failures.push("fixed demo should keep the cross-site redirect unverified");

console.log("Example data only. These counts come from the offline fixture.");
console.log(`Before compatibility fixes: ${broken.newFailures} new failures.`);
console.log(`After compatibility fixes: ${fixed.newFailures} new failures.`);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
