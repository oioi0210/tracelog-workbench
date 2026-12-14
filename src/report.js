const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const kinds = {
  new_task: "새 작업",
  modified_during_task: "기존 파일 재수정",
  pre_existing: "기존 변경",
};
function report(r) {
  const h = escape;
  let body;
  if (r.version !== 1) {
    body =
      "<h1>이전 형식 기록</h1><pre>" + h(JSON.stringify(r, null, 2)) + "</pre>";
  } else {
    const rows = r.files
      .map(
        (f) =>
          "<tr><td>" +
          h(f.path) +
          "</td><td>" +
          h(kinds[f.kind]) +
          "</td><td>" +
          (f.binary ? "바이너리" : "+" + h(f.added) + " / −" + h(f.deleted)) +
          "</td></tr>",
      )
      .join("");
    body = `<header>TRACELOG <span> / </span> 작업 기록</header><main><p class="date">${h(r.endedAt.slice(0, 10))}　·　${h(r.branch)}</p>
      <h1>${h(r.what)}</h1><section class="why"><h2>작업 이유</h2><p>${h(r.why)}</p></section>
      <h2>귀속한 파일 <b>${r.files.length}</b></h2><table><thead><tr><th>경로</th><th>구분</th><th>줄 수 (+ / −)</th></tr></thead><tbody>${rows}</tbody></table>
      ${rows ? "" : "<p>선택한 파일이 없습니다.</p>"}<p class="note">줄 수는 기준 커밋과 종료 작업 트리의 차이입니다. 기존 수정분을 포함할 수 있습니다.</p>
      <h2>관련 커밋 <b>${r.commits.length}</b></h2>${r.commits.map((c) => "<code>" + h(c) + "</code>").join("") || "<p>선택한 커밋이 없습니다.</p>"}
      <footer>기준 커밋 <code>${h(r.baseCommit)}</code></footer></main>`;
  }
  return `<!doctype html><html lang="ko"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>TraceLog · 작업 기록</title>
<style>*{box-sizing:border-box}body{margin:0;background:#f5f6f2;color:#193530;font:16px/1.55 'Malgun Gothic',system-ui,sans-serif;overflow-wrap:anywhere}header{padding:20px 7%;background:#153d36;color:white;font-weight:700;letter-spacing:2px}header span{color:#83d5ab}main,pre{max-width:900px;margin:auto;padding:24px 5%}h1{font-size:clamp(24px,4vw,38px);margin:8px 0 24px;line-height:1.3}.date,.note,footer{font-size:13px;color:#46665e}.why{background:#e0eee5;border-left:4px solid #28865f;padding:15px 20px}.why h2,.why p{margin:0}.why p{margin-top:6px;white-space:pre-wrap}h2{font-size:17px;margin:25px 0 10px}b{color:#327556;margin-left:5px}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:9px;border-bottom:1px solid #cad7cf}th{color:#40675a;font-size:13px}td:first-child,code{font-family:Consolas,monospace}code{display:block;font-size:14px}footer{margin-top:22px;border-top:1px solid #cad7cf;padding-top:12px}footer code{display:inline}pre{white-space:pre-wrap}</style></head><body>${body}</body></html>`;
}
module.exports = { report, kinds };
