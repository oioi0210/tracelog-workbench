const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { git } = require("../src/gitService");
const { begin, preview, finish, search } = require("../src/traceService");
const { storage } = require("../src/store");
const { report } = require("../src/report");

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tracelog-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, value) => fs.writeFileSync(path.join(root, file), value);
  const run = (...args) => git(root, args);
  run("init", "-b", "main");
  run("config", "user.name", "Fixture");
  run("config", "user.email", "fixture@example.invalid");
  run("config", "commit.gpgSign", "false");
  write("기존.txt", "base\n");
  run("add", ".");
  run("commit", "-m", "baseline");
  return { root, write, run, db: storage(root) };
}
test("기존 변경, 새 커밋 두 개, 귀속 선택, 복구 및 검색", (t) => {
  const { root, write, run, db } = fixture(t);
  write("기존.txt", "base\nbefore\n");
  const s = begin(root, "입력 오류 원인 추적", "폼 검증");
  assert.deepEqual(storage(root).active(), s);
  for (const name of ["form.js", "validate.js"]) {
    write(name, "sensitive line contents\n");
    run("add", name);
    run("commit", "-m", name);
  }
  const p = preview(root, s);
  assert.equal(p.commits.length, 2);
  assert.deepEqual(
    p.files.map((f) => [f.path, f.kind, f.added]),
    [
      ["form.js", "new_task", 1],
      ["validate.js", "new_task", 1],
      ["기존.txt", "pre_existing", 1],
    ],
  );
  const r = finish(root, s, {
    files: p.files.slice(0, 1),
    commits: p.commits.slice(1),
  });
  assert.equal(db.active(), null);
  assert.deepEqual(db.records(), [r]);
  assert.equal(JSON.stringify(r).includes("sensitive line"), false);
  for (const term of ["FORM.js 추적", "검증", r.commits[0].slice(0, 8)])
    assert.deepEqual(search([r], term), [r]);
  assert.deepEqual(search([r], "validate.js"), []);
  assert.equal(run("status", "--porcelain").includes("tracelog"), false);
});
test("한글 재수정, rename, 바이너리, 마지막 개행 없는 파일", (t) => {
  const { root, write, run } = fixture(t);
  write("기존.txt", "before");
  const s = begin(root, "why", "what");
  write("기존.txt", "after");
  write("새 파일.png", Buffer.from([0, 1, 10]));
  write("note", "a\nb");
  let rows = preview(root, s).files;
  assert.equal(
    rows.find((f) => f.path === "기존.txt").kind,
    "modified_during_task",
  );
  assert.deepEqual(
    rows.find((f) => f.path === "새 파일.png"),
    {
      path: "새 파일.png",
      kind: "new_task",
      added: 0,
      deleted: 0,
      binary: true,
    },
  );
  assert.equal(rows.find((f) => f.path === "note").added, 2);
  run("mv", "기존.txt", "후속.txt");
  rows = preview(root, s).files;
  assert.ok(rows.some((f) => f.path === "후속.txt"));
  assert.ok(rows.some((f) => f.path === "기존.txt"));
});
test("폐기, 중복 시작, 손상 기록 보존과 재시도", (t) => {
  const { root, db } = fixture(t);
  const first = begin(root, "a", "b");
  assert.throws(() => begin(root, "dup", "dup"));
  db.discard(first.id);
  const s = begin(root, "c", "d");
  assert.throws(() => db.discard(first.id));
  const file = path.join(root, ".tracelog", "records.json");
  fs.writeFileSync(file, "{");
  assert.throws(() => finish(root, s, preview(root, s)), /복구/);
  assert.equal(db.active().id, s.id);
  assert.equal(fs.readFileSync(file, "utf8"), "{");
  fs.writeFileSync(file, "[]");
  finish(root, s, preview(root, s));
  assert.equal(db.records().length, 1);
});
test("브랜치 전환과 이력 재작성 시 귀속 중단", (t) => {
  const { root, run, db, write } = fixture(t);
  write("other", "new");
  run("add", ".");
  run("commit", "-m", "second");
  const s = begin(root, "reason", "goal");
  run("switch", "-c", "other");
  assert.throws(() => preview(root, s), /브랜치/);
  run("switch", "main");
  run("reset", "--hard", "HEAD~1");
  assert.throws(() => preview(root, s), /이력/);
  assert.equal(db.active().id, s.id);
});
test("최신순 복합 검색과 상세 화면의 HTML 이스케이프", () => {
  const r = {
    version: 1,
    what: "<alert>",
    why: "회귀 점검",
    endedAt: "2026-01-01",
    files: [],
    commits: [],
    branch: "main",
  };
  const next = { ...r, what: "후속 점검" };
  assert.deepEqual(search([r, next], "점검"), [next, r]);
  assert.deepEqual(search([r, next], "후속 회귀"), [next]);
  const html = report(r);
  assert.ok(html.includes("&lt;alert&gt;"));
  assert.ok(!html.includes("<alert>"));
  assert.ok(report({ oldField: "<abc>" }).includes("&lt;abc&gt;"));
});
