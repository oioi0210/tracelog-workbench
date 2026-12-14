const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
function storage(root) {
  const dir = path.join(root, ".tracelog");
  if (fs.existsSync(dir) && fs.lstatSync(dir).isSymbolicLink())
    throw Error("기록 디렉터리의 심볼릭 링크는 지원하지 않습니다.");
  function read(name, fallback) {
    const file = path.join(dir, name);
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return fallback;
      throw Error(file + " 읽기 실패. 백업으로 복구한 뒤 다시 시도하세요.");
    }
  }
  function write(name, value) {
    const temp = path.join(dir, randomUUID() + ".tmp");
    try {
      fs.writeFileSync(temp, JSON.stringify(value, null, 2), { flag: "wx" });
      fs.renameSync(temp, path.join(dir, name));
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
  function locked(fn) {
    fs.mkdirSync(dir, { recursive: true });
    try {
      fs.writeFileSync(path.join(dir, ".gitignore"), "*\n", { flag: "wx" });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    const lock = path.join(dir, "write.lock");
    try {
      fs.writeFileSync(lock, "", { flag: "wx" });
    } catch (e) {
      if (e.code === "EEXIST")
        throw Error(
          "다른 창의 저장을 기다리세요. 강제 종료 후라면 모든 창을 닫고 .tracelog/write.lock을 삭제하세요.",
        );
      throw e;
    }
    try {
      return fn();
    } finally {
      fs.unlinkSync(lock);
    }
  }
  const active = () => read("active-session.json", null);
  const records = () => {
    const rows = read("records.json", []);
    if (!Array.isArray(rows))
      throw Error("records.json 배열 형식을 확인하세요.");
    return rows;
  };
  function clear(id) {
    if (!id || active()?.id !== id)
      throw Error("진행 중인 기록이 변경되었습니다.");
    fs.unlinkSync(path.join(dir, "active-session.json"));
  }
  return {
    active,
    records,
    start: (s) =>
      locked(() => {
        if (active()) throw Error("이미 진행 중인 기록이 있습니다.");
        write("active-session.json", s);
      }),
    discard: (id) => locked(() => clear(id)),
    finish: (r) =>
      locked(() => {
        if (!r.id || active()?.id !== r.id)
          throw Error("진행 중인 기록이 변경되었습니다.");
        const rows = records();
        if (!rows.some((x) => x.id === r.id))
          write("records.json", [...rows, r]);
        clear(r.id);
      }),
  };
}
module.exports = { storage };
