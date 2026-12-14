const { randomUUID } = require("node:crypto");
const { head, branch, snapshot, preview } = require("./gitService");
const { storage } = require("./store");

function begin(root, why, what) {
  if (!why.trim() || !what.trim())
    throw Error("이유와 목표를 모두 입력하세요.");
  const session = {
    id: randomUUID(),
    why: why.trim(),
    what: what.trim(),
    startedAt: new Date().toISOString(),
    baseCommit: head(root),
    branch: branch(root),
    snapshot: snapshot(root),
  };
  storage(root).start(session);
  return session;
}
function finish(root, session, selection) {
  const { id, why, what, startedAt, branch, baseCommit } = session;
  const record = {
    version: 1,
    id,
    why,
    what,
    startedAt,
    endedAt: new Date().toISOString(),
    branch,
    baseCommit,
    files: selection.files,
    commits: selection.commits,
  };
  storage(root).finish(record);
  return record;
}
function search(records, query) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  return [...records].reverse().filter((r) => {
    const haystack =
      r.version === 1
        ? [
            r.what,
            r.why,
            r.branch,
            r.baseCommit,
            ...r.commits,
            ...r.files.map((f) => f.path),
          ]
            .join(" ")
            .toLowerCase()
        : JSON.stringify(r).toLowerCase();
    return terms.every((t) => haystack.includes(t));
  });
}
module.exports = { begin, preview, finish, search };
