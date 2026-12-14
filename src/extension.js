const vscode = require("vscode");
const path = require("node:path");
const { git } = require("./gitService");
const { storage } = require("./store");
const { begin, preview, finish, search } = require("./traceService");
const { report, kinds } = require("./report");

function root() {
  const folders = vscode.workspace.workspaceFolders;
  if (
    folders?.length !== 1 ||
    folders[0].uri.scheme !== "file" ||
    vscode.env.remoteName
  )
    throw Error("단일 로컬 Git 저장소 폴더를 여세요.");
  const dir = folders[0].uri.fsPath;
  try {
    const top = git(dir, ["rev-parse", "--show-toplevel"]).trim();
    if (path.relative(dir, top) !== "") throw Error();
    git(dir, ["rev-parse", "--verify", "HEAD"]);
  } catch {
    throw Error("커밋이 하나 이상 있는 Git 저장소의 최상위 폴더를 여세요.");
  }
  return dir;
}
function chooseRecord(records) {
  const picker = vscode.window.createQuickPick();
  picker.title = "TraceLog · 기록 검색";
  picker.placeholder = "목표, 이유, 파일명 또는 커밋 앞자리로 검색";
  function update(query) {
    picker.items = search(records, query).map((r) => ({
      label: r.what || "이전 기록",
      description: r.endedAt?.slice(0, 10),
      detail: r.why,
      record: r,
      alwaysShow: true,
    }));
  }
  return new Promise((resolve) => {
    picker.onDidChangeValue(update);
    picker.onDidAccept(() => {
      resolve(picker.selectedItems[0]?.record);
      picker.hide();
    });
    picker.onDidHide(() => {
      resolve(undefined);
      picker.dispose();
    });
    update("");
    picker.show();
  });
}
function activate(context) {
  const ui = vscode.window;
  const status = ui.createStatusBarItem(vscode.StatusBarAlignment.Left, 10);
  context.subscriptions.push(status);
  function refresh() {
    try {
      const active = storage(root()).active();
      status.text = active
        ? "$(record) TraceLog · 기록 중"
        : "$(history) TraceLog";
      status.tooltip = active?.what || "작업 기록 시작";
      status.command = active ? "tracelog.endSession" : "tracelog.startSession";
      status.show();
    } catch {
      status.hide();
    }
  }
  function command(name, fn) {
    context.subscriptions.push(
      vscode.commands.registerCommand("tracelog." + name, async () => {
        try {
          await fn(root());
        } catch (e) {
          ui.showErrorMessage("TraceLog · " + e.message);
        } finally {
          refresh();
        }
      }),
    );
  }
  command("startSession", async (dir) => {
    if (storage(dir).active())
      throw Error("진행 중인 기록을 먼저 종료하거나 폐기하세요.");
    const input = (prompt) =>
      ui.showInputBox({
        prompt,
        ignoreFocusOut: true,
        validateInput: (s) => (s.trim() ? undefined : "내용을 입력하세요."),
      });
    const why = await input("왜 이 작업을 하나요?");
    if (!why) return;
    const what = await input("이번 작업의 목표는 무엇인가요?");
    if (!what) return;
    begin(dir, why, what);
  });
  command("endSession", async (dir) => {
    const s = storage(dir).active();
    if (!s) throw Error("진행 중인 기록이 없습니다.");
    if (!s.snapshot || !s.id)
      throw Error(
        "이전 버전의 진행 기록입니다. 원본을 백업한 뒤 이전 버전에서 종료하세요.",
      );
    const p = preview(dir, s);
    const options = [
      ...p.files.map((f) => ({
        label: f.path,
        description: kinds[f.kind],
        picked: f.kind === "new_task",
        file: f,
      })),
      ...p.commits.map((hash) => ({
        label: hash,
        description: "커밋",
        picked: true,
        hash,
      })),
    ];
    let items = [];
    if (options.length) {
      items = await ui.showQuickPick(options, {
        title: "현재 작업에 귀속할 파일과 커밋 선택",
        canPickMany: true,
        ignoreFocusOut: true,
      });
      if (!items) return;
    } else if (
      (await ui.showInformationMessage(
        "변경 사항 없이 작업 이유와 목표를 저장할까요?",
        { modal: true },
        "저장",
      )) !== "저장"
    )
      return;
    finish(dir, s, {
      files: items.filter((i) => i.file).map((i) => i.file),
      commits: items.filter((i) => i.hash).map((i) => i.hash),
    });
    ui.showInformationMessage("TraceLog · 기록을 저장했습니다.");
  });
  command("discardSession", async (dir) => {
    const s = storage(dir).active();
    if (!s) throw Error("진행 중인 기록이 없습니다.");
    if (
      (await ui.showWarningMessage(
        "진행 중인 작업 메모를 폐기할까요?",
        { modal: true },
        "폐기",
      )) === "폐기"
    )
      storage(dir).discard(s.id);
  });
  command("viewLogs", async (dir) => {
    const rows = storage(dir).records();
    if (!rows.length) {
      ui.showInformationMessage("저장된 작업 기록이 없습니다.");
      return;
    }
    const r = await chooseRecord(rows);
    if (!r) return;
    const panel = ui.createWebviewPanel(
      "tracelog.record",
      "TraceLog · " + (r.what || "기록"),
      vscode.ViewColumn.Active,
      { enableScripts: false, localResourceRoots: [] },
    );
    panel.webview.html = report(r);
  });
  context.subscriptions.push(
    vscode.window.onDidChangeWindowState(refresh),
    vscode.workspace.onDidChangeWorkspaceFolders(refresh),
  );
  refresh();
}
module.exports = { activate };
