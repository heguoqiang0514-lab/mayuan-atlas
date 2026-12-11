/* 马原刷题页：按知识点 / 章节练习，客观题自动判分 */
(() => {
  "use strict";

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const STORE = "mayuan-quiz-records-v1";
  const params = new URLSearchParams(location.search);

  const state = {
    all: [],
    list: [],
    idx: 0,
    selected: new Set(),
    submitted: false,
    filter: "all",
    order: "seq",
    wrongOnly: false,
    records: loadRecords(),
    scope: { type: "all", code: null, name: "全部题目" },
    finished: false,
  };

  function loadRecords() {
    try {
      return JSON.parse(localStorage.getItem(STORE) || "{}") || {};
    } catch {
      return {};
    }
  }
  function saveRecords() {
    try {
      localStorage.setItem(STORE, JSON.stringify(state.records));
    } catch {}
  }

  function hexA(hex, a) {
    const h = (hex || "#64748b").replace("#", "");
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${a})`;
  }

  function typeBadge(t) {
    return `<span class="badge" style="color:#7a5c2e;background:rgba(122,92,46,.08);border-color:rgba(122,92,46,.25)">${esc(t)}</span>`;
  }

  async function fetchJson(url, tries = 4) {
    let lastErr;
    for (let i = 0; i < tries; i++) {
      try {
        const r = await fetch(i === 0 ? url : `${url}${url.includes("?") ? "&" : "?"}r=${Date.now()}`, i === 0 ? undefined : { cache: "no-store" });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return await r.json();
      } catch (e) {
        lastErr = e;
        await new Promise((res) => setTimeout(res, 450 * (i + 1)));
      }
    }
    throw lastErr;
  }

  async function boot() {
    const point = params.get("point");
    const chapter = (params.get("chapter") || "").toUpperCase() || (point ? point.slice(0, 3).toUpperCase() : "");
    setLoading(chapter ? "题目加载中…" : "题库加载中…");
    let questions = [];
    if (chapter) {
      questions = await loadChapter(chapter);
    } else {
      questions = await loadAllChapters();
    }
    state.all = questions;
    buildScope();
    buildList();
    render();
  }

  function setLoading(msg) {
    const view = $("#quizView");
    if (view) view.innerHTML = `<div class="empty">${esc(msg)}</div>`;
  }

  async function loadChapter(chapter) {
    const data = await fetchJson(`../data/quiz/${chapter}.json`, 4);
    return data.questions || [];
  }

  async function loadAllChapters() {
    const manifest = await fetchJson("../data/quiz/manifest.json", 3);
    const chapters = (manifest.chapters || []).map((c) => c.code);
    const out = [];
    for (let i = 0; i < chapters.length; i++) {
      setLoading(`加载题库 ${i + 1} / ${chapters.length}：${chapters[i]}`);
      out.push(...(await loadChapter(chapters[i])));
    }
    return out;
  }

  function buildScope() {
    const point = params.get("point");
    const chapter = params.get("chapter");
    if (point) {
      const q = state.all.find((x) => x.point === point);
      state.scope = { type: "point", code: point, name: q ? `${point} ${q.pointName}` : point };
    } else if (chapter) {
      const q = state.all.find((x) => x.chapter === chapter);
      state.scope = { type: "chapter", code: chapter, name: q ? `${chapter} ${q.chapterName}` : chapter };
    } else {
      state.scope = { type: "all", code: null, name: "全部题目" };
    }
  }

  function scopeQuestions() {
    if (state.scope.type === "point") return state.all.filter((q) => q.point === state.scope.code);
    if (state.scope.type === "chapter") return state.all.filter((q) => q.chapter === state.scope.code);
    return state.all.slice();
  }

  function buildList() {
    let arr = scopeQuestions().filter((q) => !q.dupOf);
    if (state.wrongOnly) arr = arr.filter((q) => state.records[q.id] && !state.records[q.id].ok);
    if (state.filter !== "all") arr = arr.filter((q) => q.type === state.filter);
    if (state.order === "random") {
      arr = arr.slice();
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
    }
    state.list = arr;
    state.idx = 0;
    state.finished = false;
    state.submitted = false;
    state.selected.clear();
  }

  function current() {
    return state.list[state.idx];
  }

  function isCorrect(q, sel) {
    if (q.type === "multiple") {
      const a = q.answer.split("").sort().join("");
      const b = Array.from(sel).sort().join("");
      return a === b;
    }
    return Array.from(sel)[0] === q.answer;
  }

  function render() {
    if (!state.list.length) {
      $("#quizView").innerHTML = `
        <div class="quiz-top"><h1>${esc(state.scope.name)}</h1><span class="spacer"></span><a class="small-btn" href="../index.html#/home">返回地图</a></div>
        <div class="empty">这组筛选条件下没有题目。<br/><br/>
          <button class="small-btn" id="resetFilters">清空筛选</button>
        </div>`;
      $("#resetFilters")?.addEventListener("click", () => {
        state.filter = "all";
        state.wrongOnly = false;
        buildList();
        render();
      });
      return;
    }
    if (state.finished) return renderDone();

    const q = current();
    const rec = state.records[q.id];
    const answeredCount = state.list.filter((x) => state.records[x.id]).length;
    const correctCount = state.list.filter((x) => state.records[x.id]?.ok).length;
    const pct = Math.round((state.idx / state.list.length) * 100);

    $("#quizView").innerHTML = `
      <div class="quiz-app">
        <div class="quiz-mobilebar">
          <div class="qmb-main">
            <b>第 ${state.idx + 1} / ${state.list.length} 题</b>
            <span>${esc(state.scope.name)}</span>
          </div>
          <button class="small-btn" id="openSide">范围 / 筛选</button>
        </div>

        <div class="quiz-layout">
          <aside class="quiz-side" id="quizSide">
            <button class="side-close small-btn" id="closeSide">收起面板 ↑</button>
            <div class="side-card">
              <h4>当前范围</h4>
              <div style="font-weight:600;font-size:14px">${esc(state.scope.name)}</div>
              <div class="muted" style="margin-top:6px">${state.list.length} 题 · 已完成 ${answeredCount} · 正确 ${correctCount}</div>
              <div style="height:6px;border-radius:3px;background:var(--line-2);margin-top:12px;overflow:hidden">
                <div style="height:100%;width:${pct}%;background:var(--red);border-radius:3px"></div>
              </div>
            </div>
            <div class="side-card">
              <h4>题型</h4>
              <div class="quiz-filters" id="typeFilters">
                ${[["all", "全部"], ["single", "单选"], ["multiple", "多选"], ["judge", "判断"]]
                  .map(([k, v]) => `<button class="filter-btn ${state.filter === k ? "active" : ""}" data-filter="${k}">${v}</button>`)
                  .join("")}
              </div>
              <h4 style="margin-top:14px">顺序</h4>
              <div class="quiz-filters" id="orderFilters">
                <button class="filter-btn ${state.order === "seq" ? "active" : ""}" data-order="seq">顺序</button>
                <button class="filter-btn ${state.order === "random" ? "active" : ""}" data-order="random">随机</button>
              </div>
              <h4 style="margin-top:14px">复习</h4>
              <div class="quiz-filters">
                <button class="filter-btn ${state.wrongOnly ? "active" : ""}" id="wrongOnly">只看错题</button>
                <button class="filter-btn" id="clearRecords">清空记录</button>
              </div>
            </div>
            <div class="side-card">
              <h4>跳题</h4>
              <div class="side-list">
                ${state.list
                  .map((x, i) => {
                    const r = state.records[x.id];
                    const mark = r ? (r.ok ? "✓" : "✕") : "";
                    return `<div class="side-item ${i === state.idx ? "active" : ""}" data-jump="${i}">
                      <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${i + 1}. ${esc(x.prompt.slice(0, 18))}…</span>
                      <span class="n" style="color:${r ? (r.ok ? "#15803d" : "#b91c1c") : "inherit"}">${mark}</span>
                    </div>`;
                  })
                  .join("")}
              </div>
            </div>
          </aside>
          <div class="side-backdrop" id="sideBackdrop"></div>

          <div class="quiz-main" id="quizMain">
            <div class="quiz-top">
              <h1 style="font-size:20px">第 ${state.idx + 1} / ${state.list.length} 题</h1>
              <span class="spacer"></span>
              <a class="small-btn" href="../index.html#/point/${q.point}">↗ 知识点</a>
            </div>
            <div class="q-card">
              <div class="q-type-row">
                ${typeBadge(q.typeLabel)}
                <span class="badge" style="color:${q.form === "definition" ? "#3b82f6" : "var(--ink-2)"};background:rgba(185,28,28,.05);border-color:var(--line)">${esc(q.formLabel)}</span>
                <a class="chip" href="../index.html#/point/${q.point}"><span class="chip-code">${q.point}</span>${esc(q.pointName)}</a>
                ${q.dupOf ? `<span class="muted">重复题（原题 ${q.dupOf}）</span>` : ""}
              </div>
              <div class="q-prompt">${esc(q.prompt)}</div>
              <div class="q-opts" id="opts">
                ${q.options
                  .map((o) => {
                    const sel = state.selected.has(o.key);
                    let cls = "opt";
                    if (state.submitted) {
                      cls += " disabled";
                      if (o.key === q.answer) cls += " correct";
                      else if (sel) cls += " wrong";
                    } else if (sel) cls += " selected";
                    return `<div class="${cls}" data-key="${esc(o.key)}"><span class="opt-key">${esc(o.key)}</span><span>${esc(o.text)}</span></div>`;
                  })
                  .join("")}
              </div>
              <div class="feedback ${state.submitted ? "show" : ""} ${state.submitted ? (rec && rec.ok ? "ok" : "bad") : ""}" id="feedback">
                ${feedbackHtml(q, rec)}
              </div>
              <div class="quiz-actions" id="quizActions">
                <button class="btn" id="prev" ${state.idx === 0 ? "disabled" : ""}>← 上一题</button>
                ${!state.submitted
                  ? `<button class="btn primary" id="submit" ${state.selected.size ? "" : "disabled"}>提交答案</button>`
                  : `<button class="btn primary" id="next">${state.idx + 1 >= state.list.length ? "完成练习" : "下一题 →"}</button>`}
                <span class="muted" style="margin-left:auto">${state.records[q.id] ? "本题已作答，可重做" : ""}</span>
              </div>
            </div>
          </div>
        </div>
      </div>`;

    /* ---------- 手机端范围面板 ---------- */
    const side = $("#quizSide");
    const backdrop = $("#sideBackdrop");
    const openSide = () => {
      side.classList.add("open");
      backdrop.classList.add("show");
      document.body.style.overflow = "hidden";
    };
    const closeSide = () => {
      side.classList.remove("open");
      backdrop.classList.remove("show");
      document.body.style.overflow = "";
    };
    $("#openSide")?.addEventListener("click", openSide);
    $("#closeSide")?.addEventListener("click", closeSide);
    backdrop?.addEventListener("click", closeSide);

    /* ---------- 局部更新，避免整页重绘/跳动 ---------- */
    function paintSelection() {
      $$("#opts .opt").forEach((el) => el.classList.toggle("selected", !state.submitted && state.selected.has(el.dataset.key)));
      const submit = $("#submit");
      if (submit) submit.disabled = state.selected.size === 0;
    }

    function renderActions() {
      const box = $("#quizActions");
      if (!box) return;
      box.innerHTML = `
        <button class="btn" id="prev" ${state.idx === 0 ? "disabled" : ""}>← 上一题</button>
        ${!state.submitted
          ? `<button class="btn primary" id="submit" ${state.selected.size ? "" : "disabled"}>提交答案</button>`
          : `<button class="btn primary" id="next">${state.idx + 1 >= state.list.length ? "完成练习" : "下一题 →"}</button>`}
        <span class="muted" style="margin-left:auto">${state.records[q.id] ? "本题已作答，可重做" : ""}</span>`;
    }

    function paintResult() {
      const r = state.records[q.id];
      $$("#opts .opt").forEach((el) => {
        const key = el.dataset.key;
        el.classList.add("disabled");
        el.classList.remove("selected");
        if (key === q.answer) el.classList.add("correct");
        else if (state.selected.has(key)) el.classList.add("wrong");
      });
      const fb = $("#feedback");
      fb.className = `feedback show ${r && r.ok ? "ok" : "bad"}`;
      fb.innerHTML = feedbackHtml(q, r);
      renderActions();
    }

    function scrollQuestion() {
      const el = $("#quizMain");
      if (!el) return;
      const y = el.getBoundingClientRect().top + window.scrollY - 74;
      window.scrollTo({ top: Math.max(0, y), behavior: "smooth" });
    }

    /* ---------- 选项 / 作答 ---------- */
    $("#opts").addEventListener("click", (e) => {
      const opt = e.target.closest(".opt");
      if (!opt || state.submitted) return;
      const key = opt.dataset.key;
      if (q.type === "multiple") {
        if (state.selected.has(key)) state.selected.delete(key);
        else state.selected.add(key);
      } else {
        state.selected = new Set([key]);
      }
      paintSelection();
    });

    $("#quizActions").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.id === "submit") {
        const ok = isCorrect(q, state.selected);
        state.records[q.id] = { ok, ans: Array.from(state.selected).sort().join(""), at: Date.now() };
        saveRecords();
        state.submitted = true;
        paintResult();
      } else if (b.id === "next") {
        if (state.idx + 1 >= state.list.length) {
          state.finished = true;
          render();
          window.scrollTo({ top: 0, behavior: "instant" });
        } else {
          state.idx++;
          state.submitted = false;
          state.selected.clear();
          render();
          scrollQuestion();
        }
      } else if (b.id === "prev") {
        if (state.idx === 0) return;
        state.idx--;
        state.submitted = false;
        state.selected.clear();
        const r = state.records[current().id];
        if (r) {
          state.submitted = true;
          state.selected = new Set(r.ans.split(""));
        }
        render();
        scrollQuestion();
      }
    });

    /* ---------- 筛选 / 跳题 ---------- */
    $$("#typeFilters .filter-btn").forEach((b) =>
      b.addEventListener("click", () => {
        state.filter = b.dataset.filter;
        buildList();
        render();
        closeSide();
        window.scrollTo({ top: 0, behavior: "instant" });
      })
    );
    $$("#orderFilters .filter-btn").forEach((b) =>
      b.addEventListener("click", () => {
        state.order = b.dataset.order;
        buildList();
        render();
        closeSide();
        window.scrollTo({ top: 0, behavior: "instant" });
      })
    );
    $("#wrongOnly").addEventListener("click", () => {
      state.wrongOnly = !state.wrongOnly;
      buildList();
      render();
      closeSide();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    $("#clearRecords").addEventListener("click", () => {
      if (!confirm("清空本机保存的作答记录？")) return;
      state.records = {};
      saveRecords();
      buildList();
      render();
      closeSide();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    $$("[data-jump]").forEach((el) =>
      el.addEventListener("click", () => {
        state.idx = Number(el.dataset.jump);
        state.submitted = false;
        state.selected.clear();
        const r = state.records[current().id];
        if (r) {
          state.submitted = true;
          state.selected = new Set(r.ans.split(""));
        }
        render();
        closeSide();
        scrollQuestion();
      })
    );

  }

  function feedbackHtml(q, rec) {
    if (!state.submitted) return "";
    const ok = rec ? rec.ok : false;
    const ans = q.type === "multiple" ? q.answer.split("").join("、") : q.answer;
    return `<div><b>${ok ? "回答正确" : "回答错误"}</b> · 正确答案：<span class="ans">${esc(ans)}</span></div>
      ${q.alt ? `<div style="margin-top:6px">也可对照：<a href="../index.html#/point/${q.alt}" style="color:var(--red)">${esc(q.alt)}</a></div>` : ""}
      <div class="kp-row" style="margin-top:8px"><a class="chip" href="../index.html#/point/${q.point}"><span class="chip-code">${q.point}</span>${esc(q.pointName)}</a></div>`;
  }

  function renderDone() {
    const done = state.list.filter((q) => state.records[q.id]).length;
    const ok = state.list.filter((q) => state.records[q.id]?.ok).length;
    const pct = done ? Math.round((ok / done) * 100) : 0;
    const wrong = state.list.filter((q) => state.records[q.id] && !state.records[q.id].ok);
    $("#quizView").innerHTML = `
      <div class="quiz-done">
        <h2>这一组做完了</h2>
        <div class="score">${pct}<span style="font-size:22px">%</span></div>
        <p>完成 ${done} / ${state.list.length} 题 · 答对 ${ok} 题 · 错题 ${wrong.length} 题</p>
        <div class="quiz-actions" style="justify-content:center">
          <button class="btn primary" id="again">再做一遍</button>
          ${wrong.length ? `<button class="btn" id="practiceWrong">只练错题（${wrong.length}）</button>` : ""}
          <a class="btn" href="../index.html#/home">返回知识地图</a>
        </div>
        ${wrong.length ? `<div class="q-list" style="text-align:left;margin-top:30px">
          <div class="section-head"><h2 style="font-size:18px">错题回顾</h2><span class="line"></span></div>
          ${wrong
            .map(
              (q) => `<div class="q-item"><div>
                <div class="q-stem">${esc(q.prompt)}</div>
                <div class="q-meta"><span>${q.id}</span><span>${esc(q.typeLabel)}</span><a class="chip" href="../index.html#/point/${q.point}">${esc(q.pointName)}</a></div>
                <div class="q-answer" style="color:#7f1d1d">你的答案：<b>${esc(state.records[q.id].ans || "—")}</b>　正确答案：<b>${esc(q.answer)}</b></div>
              </div><div class="q-act"><a class="small-btn" href="?point=${q.point}">练这个点</a></div></div>`
            )
            .join("")}
        </div>` : ""}
      </div>`;
    $("#again").addEventListener("click", () => {
      state.records = {};
      saveRecords();
      buildList();
      render();
    });
    $("#practiceWrong")?.addEventListener("click", () => {
      state.wrongOnly = true;
      buildList();
      render();
    });
  }

  boot().catch((e) => {
    console.error(e);
    $("#quizView").innerHTML = `<div class="empty">题库加载失败：${esc(e.message)}<br/>请检查网络后重试（GitHub Pages 在部分网络下会间歇性重置）。<br/><br/><button class="small-btn" onclick="location.reload()">重新加载</button></div>`;
  });
})();

