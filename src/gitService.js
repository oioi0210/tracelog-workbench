const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

function git(root, args) {
  return execFileSync(
    "git",
    ["--no-optional-locks", "-c", "core.quotepath=false", ...args],
    {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
}
const fields = (text) => text.split("\0").filter(Boolean);
const visible = (name) =>
  name !== ".tracelog" && !name.startsWith(".tracelog/");
function head(root) {
  return git(root, ["rev-parse", "--verify", "HEAD"]).trim();
}
function branch(root) {
  return git(root, ["rev-parse", "--abbrev-ref", "HEAD"]).trim();
}
function content(root, file) {
  const full = path.join(root, file);
  try {
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) return Buffer.from(fs.readlinkSync(full));
    if (stat.isFile()) return fs.readFileSync(full);
    throw Error("일반 파일과 심볼릭 링크만 지원합니다: " + file);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
function snapshot(root) {
  const entries = fields(
    git(root, ["status", "--porcelain=v1", "--no-renames", "-z", "-uall"]),
  );
  const index = new Map();
  for (const entry of fields(git(root, ["ls-files", "--stage", "-z"]))) {
    const tab = entry.indexOf("\t");
    const name = entry.slice(tab + 1);
    index.set(name, (index.get(name) || "") + entry.slice(0, tab));
  }
  return Object.fromEntries(
    entries
      .map((line) => [line.slice(3), line.slice(0, 2)])
      .filter(([file]) => visible(file))
      .map(([file, status]) => {
        const buf = content(root, file);
        return [
          file,
          {
            status,
            index: index.get(file) || null,
            hash: buf && createHash("sha256").update(buf).digest("hex"),
          },
        ];
      }),
  );
}
function preview(root, session) {
  const tip = head(root);
  if (
    branch(root) !== session.branch ||
    git(root, ["merge-base", session.baseCommit, tip]).trim() !==
      session.baseCommit
  )
    throw Error(
      "시작 브랜치와 이력을 확인하세요. 원래 브랜치로 돌아가거나 진행 중인 기록을 폐기하세요.",
    );
  const after = snapshot(root);
  const hashes = git(root, [
    "rev-list",
    "--reverse",
    session.baseCommit + ".." + tip,
  ])
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const touched = new Set(
    fields(
      git(root, [
        "log",
        "--format=",
        "--name-only",
        "--no-renames",
        "--diff-merges=first-parent",
        "-z",
        session.baseCommit + ".." + tip,
      ]),
    ).filter(visible),
  );
  const nums = new Map();
  for (const row of fields(
    git(root, [
      "diff",
      "--no-ext-diff",
      "--no-renames",
      "--numstat",
      "-z",
      session.baseCommit,
      "--",
    ]),
  )) {
    const [, a, d, file] = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row);
    nums.set(file, {
      added: Number(a) || 0,
      deleted: Number(d) || 0,
      binary: a === "-",
    });
  }
  const files = [
    ...new Set([
      ...Object.keys(session.snapshot),
      ...Object.keys(after),
      ...touched,
    ]),
  ]
    .sort()
    .map((file) => {
      const before = Object.hasOwn(session.snapshot, file)
        ? session.snapshot[file]
        : undefined;
      const now = Object.hasOwn(after, file) ? after[file] : undefined;
      const kind = !before
        ? "new_task"
        : touched.has(file) || JSON.stringify(before) !== JSON.stringify(now)
          ? "modified_during_task"
          : "pre_existing";
      let stat = nums.get(file) || { added: 0, deleted: 0, binary: false };
      if (now?.status === "??" && !nums.has(file)) {
        const buf = content(root, file);
        if (!buf)
          throw Error("작업 트리가 바뀌었습니다. 종료를 다시 시도하세요.");
        const binary = buf.subarray(0, 8192).includes(0);
        stat = {
          binary,
          added:
            binary || !buf.length
              ? 0
              : buf.toString().split("\n").length - Number(buf.at(-1) === 10),
          deleted: 0,
        };
      }
      return { path: file, kind, ...stat };
    });
  return { files, commits: hashes };
}
module.exports = { git, head, branch, snapshot, preview };
