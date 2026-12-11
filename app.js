/* 马原知识图谱 · 前端（章节地图 / 知识点 / 逻辑网络 / 形式矩阵 / 搜索） */
(() => {
  "use strict";

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const state = {
    meta: null,
    forms: {},
    chapters: [],
    pointNames: {},
    atlas: null,
    atlasPromise: null,
    points: [],
    pointMap: new Map(),
    questionIndex: null,
    indexPromise: null,
    quizChapters: new Map(),
    formFilter: new Set(),
    searchTimer: 0,
  };

  const TYPE_LABEL = { single: "单选", multiple: "多选", judge: "判断" };

  function formMeta(key) {
    return state.forms[key] || { key, label: key, color: "#64748b" };
  }

  function badge(point) {
    const f = formMeta(point.form);
    return `<span class="badge" style="color:${f.color};background:${hexA(f.color, 0.09)};border-color:${hexA(f.color, 0.28)}"><span class="dot"></span>${esc(f.label)}</span>`;
  }

  function hexA(hex, a) {
    const h = hex.replace("#", "");
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r},${g},${b},${a})`;
  }

  function chapterByCode(code) {
    return state.chapters.find((c) => c.code === code);
  }

  async function fetchJson(url, tries = 3) {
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
    await ensureMeta();
    fetch("build-info.json")
      .then((r) => r.json())
      .then((build) => {
        if (build) $("#buildInfo").textContent = `构建 ${build.builtAt || ""} · ${state.meta.stats.points} 点 / ${state.meta.stats.questions} 题`;
      })
      .catch(() => {});
    bindGlobal();
    route();
    const hash = location.hash.replace(/^#\/?/, "") || "home";
    if (hash === "home") ensureAtlas().catch(() => {});
  }

  function ensureMeta() {
    if (state.meta) return Promise.resolve(state.meta);
    return fetchJson("data/meta.json", 4).then((doc) => {
      state.meta = doc.meta;
      state.chapters = doc.chapters || [];
      state.pointNames = doc.pointNames || {};
      for (const f of state.meta.forms) state.forms[f.key] = f;
      return state.meta;
    });
  }

  function ensureAtlas() {
    if (state.atlas) return Promise.resolve(state.atlas);
    if (!state.atlasPromise) {
      state.atlasPromise = fetchJson("data/atlas.json", 4)
        .then((atlas) => {
          state.atlas = atlas;
          state.points = atlas.points || [];
          for (const p of state.points) state.pointMap.set(p.code, p);
          return atlas;
        })
        .catch((err) => {
          state.atlasPromise = null;
          throw err;
        });
    }
    return state.atlasPromise;
  }

  function ensureIndex() {
    if (state.questionIndex) return Promise.resolve(state.questionIndex);
    if (!state.indexPromise) {
      state.indexPromise = fetchJson("data/index.json", 4)
        .then((d) => (state.questionIndex = d.questions || []))
        .finally(() => { state.indexPromise = null; });
    }
    return state.indexPromise;
  }

  function ensureQuizChapter(chapter) {
    if (!state.quizChapters.has(chapter)) {
      const promise = fetchJson(`data/quiz/${chapter}.json`, 4)
        .then((d) => d.questions || [])
        .catch((err) => {
          state.quizChapters.delete(chapter);
          throw err;
        });
      state.quizChapters.set(chapter, promise);
    }
    return state.quizChapters.get(chapter);
  }

  function bindGlobal() {
    window.addEventListener("hashchange", () => {
      route();
      window.scrollTo({ top: 0, behavior: "instant" });
    });
    const input = $("#search");
    input.addEventListener("input", () => {
      clearTimeout(state.searchTimer);
      state.searchTimer = setTimeout(() => doSearch(input.value), 120);
    });
    input.addEventListener("focus", () => {
      if (input.value.trim()) doSearch(input.value);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        input.value = "";
        $("#searchResults").hidden = true;
        input.blur();
      }
      if (e.key === "Enter") {
        const first = $("#searchResults .sr-item");
        if (first) location.hash = first.getAttribute("href");
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && document.activeElement !== input) {
        e.preventDefault();
        input.focus();
      }
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".search-wrap")) $("#searchResults").hidden = true;
    });
    $("#nav").addEventListener("click", (e) => {
      const a = e.target.closest("a");
      if (!a) return;
      state.formFilter.clear();
    });
  }

  /* ---------------- router ---------------- */
  async function route() {
    const expected = location.hash;
    const hash = location.hash.replace(/^#\/?/, "") || "home";
    const [routeName, arg] = hash.split("/");
    $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.nav === (routeName === "quiz" ? "quiz" : routeName)));
    if (!state.meta) {
      try {
        await ensureMeta();
      } catch (err) {
        $("#view").innerHTML = `<div class="empty">页面数据加载失败：${esc(err.message)}<br/><br/><button class="small-btn" onclick="location.reload()">重新加载</button></div>`;
        return;
      }
    }
    if (routeName === "home") return renderHome();
    if (!state.atlas) $("#view").innerHTML = `<div class="empty">知识点加载中…</div>`;
    try {
      await ensureAtlas();
    } catch (err) {
      if (location.hash !== expected) return;
      $("#view").innerHTML = `<div class="empty">知识点数据加载失败：${esc(err.message)}<br/><br/><button class="small-btn" onclick="location.reload()">重新加载</button></div>`;
      return;
    }
    if (location.hash !== expected) return;
    if (routeName === "chapter") return renderChapter(arg);
    if (routeName === "point") return renderPoint(arg);
    if (routeName === "network") return renderNetwork();
    if (routeName === "matrix") return renderMatrix();
    if (routeName === "search") return renderSearch(decodeURIComponent(arg || ""));
    renderHome();
  }

  /* ---------------- search ---------------- */
  async function doSearch(q) {
    q = q.trim();
    const box = $("#searchResults");
    if (!q) {
      box.hidden = true;
      return;
    }
    const norm = q.toLowerCase();
    box.innerHTML = `<div class="sr-empty">搜索中…</div>`;
    box.hidden = false;
    let pts = state.points;
    if (!pts.length) {
      try { pts = (await ensureAtlas()).points || []; } catch { pts = []; }
    }
    const ptHits = pts
      .filter((p) => (p.code + " " + p.name + " " + p.gist + " " + (p.keywords || []).join(" ")).toLowerCase().includes(norm))
      .slice(0, 6);
    let idx = [];
    try {
      idx = await ensureIndex();
    } catch {
      idx = [];
    }
    if ($("#search").value.trim() !== q) return;
    const qHits = idx
      .filter((x) => x.stem.toLowerCase().includes(norm))
      .slice(0, 6);
    if (!ptHits.length && !qHits.length) {
      box.innerHTML = `<div class="sr-empty">没有找到「${esc(q)}」${idx.length ? "" : "（题目索引暂不可用）"}</div>`;
      box.hidden = false;
      return;
    }
    box.innerHTML = [
      ...ptHits.map(
        (p) => `<a class="sr-item" href="#/point/${p.code}">
          <div class="sr-code">${p.code} · ${esc(chapterByCode(p.chapter)?.short || "")}</div>
          <div class="sr-name">${esc(p.name)}</div>
          <div class="sr-sub">${esc((p.gist || "").slice(0, 52))}…</div>
        </a>`
      ),
      ...qHits.map(
        (x) => `<a class="sr-item" href="#/point/${x.point}">
          <div class="sr-code">题目 ${x.id} · ${esc(state.pointMap.get(x.point)?.name || "")}</div>
          <div class="sr-sub">${esc(x.stem.slice(0, 60))}…</div>
        </a>`
      ),
    ].join("");
    box.hidden = false;
  }

  async function renderSearch(q) {
    const norm = q.toLowerCase();
    const ptHits = state.points.filter((p) => (p.code + " " + p.name + " " + p.gist).toLowerCase().includes(norm));
    let idx = [];
    try {
      idx = await ensureIndex();
    } catch {
      idx = [];
    }
    const qHits = idx.filter((x) => x.stem.toLowerCase().includes(norm)).slice(0, 100);
    $("#view").innerHTML = `
      <div class="crumbs"><a href="#/home">章节地图</a> / 搜索</div>
      <div class="section-head"><h2>“${esc(q)}” 的结果</h2><span class="sub">${ptHits.length} 个知识点 · ${qHits.length} 道题${idx.length ? "" : " · 题目索引暂不可用"}</span><span class="line"></span></div>
      <div class="chapter-grid">
        ${ptHits
          .map(
            (p) => `<div class="chapter-card" style="--ch-accent:${chapterByCode(p.chapter)?.accent || "#b91c1c"}" onclick="location.hash='#/point/${p.code}'">
              <div class="ch-code">${p.code} · ${esc(chapterByCode(p.chapter)?.short || "")}</div>
              <h3>${esc(p.name)}</h3>
              <div class="ch-blurb">${esc(p.gist || "")}</div>
              <div class="ch-foot"><span>${badge(p)}</span><span>题目 <b>${p.questionCount || 0}</b></span></div>
            </div>`
          )
          .join("")}
      </div>
      ${qHits.length ? `<div class="section-head"><h2>相关题目</h2><span class="line"></span></div>
      <div class="q-list">${qHits
        .map(
          (x) => `<div class="q-item"><div>
            <div class="q-stem">${esc(x.stem)}</div>
            <div class="q-meta"><span>${x.id}</span><a class="chip" href="#/point/${x.point}">${esc(state.pointMap.get(x.point)?.name || x.point)}</a></div>
          </div><div class="q-act"><a class="small-btn" href="quiz/?point=${x.point}">刷这题所在知识点</a></div></div>`
        )
        .join("")}</div>` : ""}
    `;
  }

  /* ---------------- home ---------------- */
  function renderHome() {
    const m = state.meta;
    const s = m.stats;
    const forms = m.forms;
    $("#view").innerHTML = `
      <section class="hero">
        <div>
          <h1>把 1555 道马原题<br/>整理成一张<em>概念逻辑地图</em></h1>
          <p>${esc(m.subtitle)}。每个知识点标注一种逻辑形式（定义 / 原理 / 规律 / 关系 / 性质 / 方法 / 判断），并挂上题库中的对应题目；点开任意知识点即可看「核心—限制—性质」三段阐述、前置/后继，以及刷题入口。</p>
          <div class="hero-actions">
            <a class="btn primary" href="#/chapter/M01">从第一章开始</a>
            <a class="btn" href="#/network">看全局逻辑网络</a>
            <a class="btn ghost" href="quiz/">直接刷题 →</a>
            <button class="btn ghost" id="shareBtn">分享给同学</button>
          </div>
        </div>
        <div class="stats">
          <div class="stat"><b>${s.chapters}</b><span>章</span></div>
          <div class="stat"><b>${s.points}</b><span>原子知识点</span></div>
          <div class="stat accent"><b>${s.questions}</b><span>题库原始题</span></div>
          <div class="stat"><b>${s.uniqueQuestions}</b><span>去重后题目</span></div>
        </div>
      </section>

      <div class="section-head"><h2>逻辑形式</h2><span class="sub">七种形式，决定这个点是“背定义”“记原理”还是“练方法”</span><span class="line"></span></div>
      <div class="form-legend" id="formLegend">
        ${forms
          .map(
            (f) => `<button class="form-chip" data-form="${f.key}" title="${esc(f.desc)}"><span class="dot" style="background:${f.color}"></span>${esc(f.label)}</button>`
          )
          .join("")}
      </div>
      <div id="formIndex"></div>

      <div class="section-head"><h2>章节地图</h2><span class="sub">导论 + 四章核心 + 三章扩展</span><span class="line"></span></div>
      <div class="chapter-grid">
        ${state.chapters
          .map((c) => {
            const formBars = forms
              .map((f) => `<span class="ch-form-bar" title="${esc(f.label)} ${c.formCounts?.[f.key] || 0}" style="background:${f.color};opacity:${c.formCounts?.[f.key] ? 0.9 : 0.15}"></span>`)
              .join("");
            return `<div class="chapter-card" style="--ch-accent:${c.accent}" onclick="location.hash='#/chapter/${c.code}'">
              <div class="ch-code">${c.code}${c.extension ? " · 扩展" : ""}</div>
              <h3>${esc(c.name)}</h3>
              <div class="ch-blurb">${esc(c.blurb)}</div>
              <div class="ch-forms">${formBars}</div>
              <div class="ch-foot"><span>知识点 <b>${c.pointCount}</b></span><span>题目 <b>${c.questionCount}</b></span></div>
            </div>`;
          })
          .join("")}
      </div>

      <div class="section-head"><h2>这本书怎么用</h2><span class="line"></span></div>
      <div class="detail-grid">
        <div class="panel">
          <h3>三层结构</h3>
          <p class="muted">章（8）→ 原子知识点（${s.points}）→ 题目（${s.questions}）。每个知识点只有一个逻辑形式，题目沿“知识点”聚合，而不是按题号顺序堆在一起。</p>
          <p class="muted">前置/后继边表示“先懂 A 才能懂 B”，跨章边也保留；逻辑网络里可以直观看出一条条概念链。</p>
        </div>
        <div class="panel">
          <h3>数据口径</h3>
          <p class="muted">PDF 标题写 1455，实际解析出 ${s.questions} 道；其中重复 ${s.duplicateQuestions} 道，去重后 ${s.uniqueQuestions} 道独立题。扩展章（M05–M07）题目很少，已如实标注。</p>
          <p class="muted">归类是“关键词 + 人工校订”的本地结果，不是官方答案；知识点讲解为本项目整理，不替代教材。</p>
        </div>
      </div>
    `;
    $("#formLegend").addEventListener("click", async (e) => {
      const b = e.target.closest(".form-chip");
      if (!b) return;
      const key = b.dataset.form;
      if (state.formFilter.has(key)) state.formFilter.delete(key);
      else state.formFilter.add(key);
      $$("#formLegend .form-chip").forEach((x) => x.classList.toggle("active", state.formFilter.has(x.dataset.form)));
      if (!state.formFilter.size) return renderFormIndex();
      const box = $("#formIndex");
      if (box) box.innerHTML = `<div class="empty">知识点加载中…</div>`;
      try {
        await ensureAtlas();
      } catch (err) {
        if (box) box.innerHTML = `<div class="empty">知识点加载失败：${esc(err.message)}</div>`;
        return;
      }
      renderFormIndex();
    });
    $("#shareBtn")?.addEventListener("click", shareSite);
    renderFormIndex();
  }

  async function shareSite() {
    const url = location.origin + location.pathname;
    const data = {
      title: "马原知识图谱",
      text: "137 个知识点 / 1441 道题，按知识点刷题",
      url,
    };
    if (navigator.share) {
      try {
        await navigator.share(data);
        return;
      } catch (e) {
        if (e && e.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast("链接已复制，去 QQ 粘贴给同学");
    } catch {
      window.prompt("复制下面的链接，粘贴到 QQ", url);
    }
  }

  function toast(msg) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2200);
  }

  function renderFormIndex() {
    const box = $("#formIndex");
    if (!box) return;
    if (!state.formFilter.size) {
      box.innerHTML = "";
      return;
    }
    const pts = state.points.filter((p) => state.formFilter.has(p.form));
    box.innerHTML = `
      <div class="section-head" style="margin-top:24px"><h2 style="font-size:19px">形式索引</h2><span class="sub">${pts.length} 个知识点</span><span class="line"></span></div>
      <div class="chapter-grid">
        ${pts
          .slice(0, 40)
          .map(
            (p) => `<div class="chapter-card" style="--ch-accent:${chapterByCode(p.chapter)?.accent}" onclick="location.hash='#/point/${p.code}'">
              <div class="ch-code">${p.code} · ${esc(chapterByCode(p.chapter)?.short)}</div>
              <h3 style="font-size:18px">${esc(p.name)}</h3>
              <div class="ch-blurb">${esc((p.gist || "").slice(0, 70))}</div>
              <div class="ch-foot"><span>${badge(p)}</span><span>题目 <b>${p.questionCount}</b></span></div>
            </div>`
          )
          .join("")}
      </div>`;
  }

  /* ---------------- chapter ---------------- */
  function renderChapter(code) {
    const ch = chapterByCode(code);
    if (!ch) return renderHome();
    const pts = state.points.filter((p) => p.chapter === code);
    const sections = [];
    for (const p of pts) {
      let sec = sections.find((s) => s.name === p.section);
      if (!sec) sections.push((sec = { name: p.section, points: [] }));
      sec.points.push(p);
    }
    const filtered = (arr) => (state.formFilter.size ? arr.filter((p) => state.formFilter.has(p.form)) : arr);
    $("#view").innerHTML = `
      <div class="crumbs"><a href="#/home">章节地图</a> / ${esc(ch.name)}</div>
      <section class="chapter-head" style="--ch-accent:${ch.accent}">
        <div class="ch-code" style="color:${ch.accent};font-size:11px;letter-spacing:.14em">${ch.code}${ch.extension ? " · 扩展章" : ""}</div>
        <h1>${esc(ch.name)}</h1>
        <div class="muted">${esc(ch.blurb)}</div>
        <div class="ch-meta">
          <span>知识点 <b>${ch.pointCount}</b></span>
          <span>题目 <b>${ch.questionCount}</b></span>
          <span>教材 ${esc(ch.textbook)}</span>
          <span style="margin-left:auto"><a class="btn" href="quiz/?chapter=${ch.code}">刷本章题 →</a></span>
        </div>
      </section>
      <div class="form-legend" id="chForms" style="margin-bottom:18px">
        ${state.meta.forms
          .map(
            (f) => `<button class="form-chip ${state.formFilter.has(f.key) ? "active" : ""}" data-form="${f.key}"><span class="dot" style="background:${f.color}"></span>${f.label} <span style="opacity:.55">${ch.formCounts?.[f.key] || 0}</span></button>`
          )
          .join("")}
      </div>
      ${sections
        .map(
          (sec) => `<div class="section-block"><div class="section-title">${esc(sec.name)}</div>
            ${filtered(sec.points)
              .map(
                (p) => `<div class="point-row" onclick="location.hash='#/point/${p.code}'">
                  <div class="p-code">${p.code}</div>
                  <div><div class="p-name">${esc(p.name)}</div><div class="p-gist">${esc(p.gist)}</div></div>
                  <div class="p-right">${badge(p)}<span class="p-count">${p.questionCount} 题</span><span class="p-arrow">→</span></div>
                </div>`
              )
              .join("") || `<div class="empty">该形式下暂无知识点</div>`}
          </div>`
        )
        .join("")}
    `;
    $("#chForms").addEventListener("click", (e) => {
      const b = e.target.closest(".form-chip");
      if (!b) return;
      const key = b.dataset.form;
      if (state.formFilter.has(key)) state.formFilter.delete(key);
      else state.formFilter.add(key);
      renderChapter(code);
    });
  }

  /* ---------------- point ---------------- */
  function renderPoint(code) {
    const p = state.pointMap.get(code);
    if (!p) return renderHome();
    const ch = chapterByCode(p.chapter);
    const total = p.questionCount || 0;
    const uniq = p.uniqueQuestionCount || 0;
    const typeCounts = p.types || {};
    $("#view").innerHTML = `
      <div class="crumbs"><a href="#/home">章节地图</a> / <a href="#/chapter/${p.chapter}">${esc(ch?.name || p.chapter)}</a> / ${p.code}</div>
      <section class="point-hero" style="--ch-accent:${ch?.accent || "#b91c1c"}">
        <div class="p-meta">
          <span class="ch-code" style="color:${ch?.accent}">${p.code}</span>
          ${badge(p)}
          <span class="muted">${esc(p.section || "")}</span>
        </div>
        <h1>${esc(p.name)}</h1>
        <div class="p-gist">${esc(p.gist)}</div>
        <div class="p-links">
          <a class="btn primary" href="quiz/?point=${p.code}">刷本知识点 ${uniq || total} 题</a>
          <a class="btn" href="#/network">在逻辑网络中查看</a>
          <span class="muted" style="align-self:center">教材：${esc(p.textbook || "")}</span>
        </div>
      </section>

      <div class="expo-grid">
        <div class="expo-card core"><h4><span>核心</span>是什么</h4><p>${esc(p.exposition?.["核心"] || "")}</p></div>
        <div class="expo-card limit"><h4><span>限制</span>边界与前提</h4><p>${esc(p.exposition?.["限制"] || "")}</p></div>
        <div class="expo-card nature"><h4><span>性质</span>地位与作用</h4><p>${esc(p.exposition?.["性质"] || "")}</p></div>
      </div>

      <div class="detail-grid">
        <div class="panel">
          <h3>直接前置</h3>
          <div class="chip-row">${
            (p.prereq || []).length
              ? p.prereq.map((c) => `<a class="chip" href="#/point/${c}"><span class="chip-code">${c}</span>${esc(state.pointMap.get(c)?.name || c)}</a>`).join("")
              : `<span class="muted">本章起点，没有前置点</span>`
          }</div>
          <h3 style="margin-top:18px">直接后继</h3>
          <div class="chip-row">${
            (p.dependents || []).length
              ? p.dependents.map((c) => `<a class="chip" href="#/point/${c}"><span class="chip-code">${c}</span>${esc(state.pointMap.get(c)?.name || c)}</a>`).join("")
              : `<span class="muted">暂无后继点</span>`
          }</div>
        </div>
        <div class="panel">
          <h3>题目分布</h3>
          <p class="muted">共 ${total} 道题${uniq && uniq !== total ? `（去重后 ${uniq} 道）` : ""}：${Object.entries(typeCounts).map(([k, v]) => `${TYPE_LABEL[k] || k} ${v}`).join(" · ") || "暂无"}</p>
          <p class="muted">逻辑形式为「${esc(formMeta(p.form).label)}」：${esc(formMeta(p.form).desc || "")}。题目归到本点后，选项顺序保持原卷，答案以下方题库为准。</p>
          ${total === 0 ? `<p class="muted" style="color:#b45309">本题库没有收录到这一点的直接题目；可对照前后知识点练习。</p>` : ""}
        </div>
      </div>

      <div class="section-head"><h2>关联题目</h2><span class="sub">${uniq} 道 · 先自己做，再展开答案</span><span class="line"></span></div>
      <div class="q-list" id="qList">
        <div class="empty">题目加载中…</div>
      </div>
      ${uniq > 12 ? `<p class="muted" style="margin-top:10px">仅显示前 12 道，完整题目请进入 <a href="quiz/?point=${p.code}" style="color:var(--red)">刷题页</a>。</p>` : ""}
    `;
    $("#qList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-toggle-answer]");
      if (btn) {
        const box = btn.closest(".q-item").querySelector(".q-answer");
        box.classList.toggle("hidden");
        btn.textContent = box.classList.contains("hidden") ? "显示答案" : "收起答案";
      }
    });
    loadPointQuestions(p);
  }

  async function loadPointQuestions(p) {
    const list = $("#qList");
    if (!list) return;
    try {
      const questions = await ensureQuizChapter(p.chapter);
      if (!list.isConnected) return;
      const qs = questions.filter((q) => q.point === p.code && !q.dupOf);
      if (!qs.length) {
        list.innerHTML = `<div class="empty">暂无关联题目</div>`;
        return;
      }
      list.innerHTML = qs.slice(0, 12).map((q) => questionItem(q)).join("");
    } catch (e) {
      if (!list.isConnected) return;
      list.innerHTML = `<div class="empty">题目加载失败：${esc(e.message)}<br/><br/><button class="small-btn" id="retryPointQs">重试</button></div>`;
      $("#retryPointQs")?.addEventListener("click", () => loadPointQuestions(p));
    }
  }

  function questionItem(q) {
    const form = formMeta(state.pointMap.get(q.point)?.form);
    const opts = (q.options || []).map((o) => `<div style="font-size:13px;color:var(--ink-2)">${esc(o.key)}. ${esc(o.text)}</div>`).join("");
    return `<div class="q-item">
      <div>
        <div class="q-stem">${esc(q.prompt || q.stem)}</div>
        ${opts ? `<div style="margin-top:6px;display:flex;flex-direction:column;gap:2px">${opts}</div>` : ""}
        <div class="q-meta">
          <span class="badge" style="color:${form.color};background:${hexA(form.color, 0.09)}">${esc(form.label)}</span>
          <span>${TYPE_LABEL[q.type] || q.typeLabel || q.type}</span>
          <span>${q.id}</span>
          <span>第 ${q.page} 页</span>
        </div>
        <div class="q-answer hidden">答案：<b>${esc(q.answer)}</b></div>
      </div>
      <div class="q-act"><button class="small-btn" data-toggle-answer>显示答案</button></div>
    </div>`;
  }

  /* ---------------- network ---------------- */
  function renderNetwork() {
    $("#view").innerHTML = `
      <div class="section-head"><h2>全局逻辑网络</h2><span class="sub">${state.points.length} 个知识点 · 前置依赖边 · 颜色=逻辑形式，大小=题量</span><span class="line"></span></div>
      <div class="network-wrap">
        <canvas id="network"></canvas>
        <div class="network-tools" id="netForms">
          ${state.meta.forms
            .map((f) => `<button class="form-chip active" data-form="${f.key}"><span class="dot" style="background:${f.color}"></span>${f.label}</button>`)
            .join("")}
        </div>
        <div class="map-controls" id="mapControls">
          <button data-act="in" title="放大">＋</button>
          <button data-act="out" title="缩小">－</button>
          <button data-act="fit" title="回到全图">⛶</button>
          <span class="zoom-pct" id="zoomPct">100%</span>
        </div>
        <div class="network-tip" id="netTip"></div>
        <div class="network-hint">拖动平移 · 滚轮/双指缩放 · 双击放大 · 点击节点进入知识点</div>
      </div>`;

    const canvas = $("#network");
    const ctx = canvas.getContext("2d");
    const wrap = canvas.parentElement;
    const tip = $("#netTip");
    const zoomPct = $("#zoomPct");
    let W = 0, H = 0;
    const DPR = Math.min(2, window.devicePixelRatio || 1);

    const nodes = state.points.map((p) => ({
      p, x: 0, y: 0, vx: 0, vy: 0,
      r: 5 + Math.sqrt(p.questionCount || 0) * 0.9,
      ch: p.chapter,
    }));
    const nodeMap = new Map(nodes.map((n) => [n.p.code, n]));
    const edges = [];
    for (const n of nodes) for (const pre of n.p.prereq || []) if (nodeMap.has(pre)) edges.push([nodeMap.get(pre), n]);

    /* ---------- 力学布局（先跑完，再显示，避免打开时乱动） ---------- */
    const chIndex = new Map(state.chapters.map((c, i) => [c.code, i]));
    const chCount = state.chapters.length;
    for (const n of nodes) {
      const ci = chIndex.get(n.ch) || 0;
      const angle = (ci / chCount) * Math.PI * 2;
      n.x = Math.cos(angle) * 260 + (Math.random() - 0.5) * 80;
      n.y = Math.sin(angle) * 260 + (Math.random() - 0.5) * 80;
    }
    function tick() {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          const d2 = dx * dx + dy * dy || 1;
          const d = Math.sqrt(d2);
          if (d > 320) continue;
          const f = 1400 / d2;
          dx /= d; dy /= d;
          a.vx -= dx * f; a.vy -= dy * f;
          b.vx += dx * f; b.vy += dy * f;
        }
      }
      for (const [a, b] of edges) {
        let dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const f = (d - 96) * 0.012;
        dx /= d; dy /= d;
        a.vx += dx * f; a.vy += dy * f;
        b.vx -= dx * f; b.vy -= dy * f;
      }
      for (const n of nodes) {
        n.vx -= n.x * 0.0022;
        n.vy -= n.y * 0.0022;
        n.vx *= 0.82; n.vy *= 0.82;
        n.x += n.vx; n.y += n.vy;
      }
    }
    for (let i = 0; i < 240; i++) tick();
    // 横向展开一点，适配宽屏画布（纯视觉，不改变拓扑）
    for (const n of nodes) n.x *= 1.7;

    // 章节“区域”标签：放在各章节点包围盒左上角
    const chapterMeta = state.chapters.map((c) => {
      const arr = nodes.filter((n) => n.ch === c.code);
      if (!arr.length) return null;
      return {
        code: c.code,
        accent: c.accent,
        x: Math.min(...arr.map((n) => n.x)),
        y: Math.min(...arr.map((n) => n.y)),
        n: arr.length,
      };
    }).filter((c) => c && c.n >= 3);

    /* ---------- 视图：缩放 + 平移（像地图一样） ---------- */
    const view = { x: 0, y: 0, s: 1 };   // 目标
    const cur = { x: 0, y: 0, s: 1 };    // 渲染值
    let rafId = 0;
    const MIN_S = 0.25, MAX_S = 4.5;
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

    function resizeCanvas() {
      W = wrap.clientWidth; H = wrap.clientHeight;
      canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
      canvas.style.width = W + "px"; canvas.style.height = H + "px";
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    }

    function fit(pad = 70) {
      if (!nodes.length) return;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const n of nodes) {
        minX = Math.min(minX, n.x); maxX = Math.max(maxX, n.x);
        minY = Math.min(minY, n.y); maxY = Math.max(maxY, n.y);
      }
      const bw = Math.max(1, maxX - minX), bh = Math.max(1, maxY - minY);
      view.s = clamp(Math.min((W - pad * 2) / bw, (H - pad * 2) / bh), 0.32, 1.6);
      view.x = W / 2 - ((minX + maxX) / 2) * view.s;
      view.y = H / 2 - ((minY + maxY) / 2) * view.s;
      cur.x = view.x; cur.y = view.y; cur.s = view.s;
      draw();
    }

    function zoomAt(mx, my, factor) {
      const ns = clamp(view.s * factor, MIN_S, MAX_S);
      const wx = (mx - view.x) / view.s, wy = (my - view.y) / view.s;
      view.s = ns;
      view.x = mx - wx * ns;
      view.y = my - wy * ns;
      requestAnim();
    }

    function animate() {
      const k = 0.24;
      cur.x += (view.x - cur.x) * k;
      cur.y += (view.y - cur.y) * k;
      cur.s += (view.s - cur.s) * k;
      const done = Math.abs(view.x - cur.x) < 0.35 && Math.abs(view.y - cur.y) < 0.35 && Math.abs(view.s - cur.s) < 0.0008;
      if (done) { cur.x = view.x; cur.y = view.y; cur.s = view.s; }
      draw();
      rafId = done ? 0 : requestAnimationFrame(animate);
    }
    function requestAnim() {
      if (!rafId) rafId = requestAnimationFrame(animate);
    }

    const activeForms = new Set(state.meta.forms.map((f) => f.key));
    const showForm = (k) => activeForms.has(k);
    let hover = null;

    function draw() {
      ctx.clearRect(0, 0, W, H);
      const s = cur.s;

      // 背景点阵（跟随平移/缩放）
      const step = 26 * s;
      if (step > 7) {
        const ox = ((cur.x % step) + step) % step;
        const oy = ((cur.y % step) + step) % step;
        ctx.fillStyle = "rgba(120,95,60,0.06)";
        for (let x = ox; x < W; x += step) {
          for (let y = oy; y < H; y += step) {
            ctx.beginPath();
            ctx.arc(x, y, 1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      ctx.save();
      ctx.translate(cur.x, cur.y);
      ctx.scale(s, s);

      // 章节“区域”标签（很淡，给地图一点区域感）
      if (s < 1.0) {
        ctx.textAlign = "left";
        for (const c of chapterMeta) {
          ctx.font = `700 ${15 / s}px "Songti SC", "STSong", serif`;
          ctx.fillStyle = hexA(c.accent || "#b91c1c", 0.13);
          ctx.fillText(c.code, c.x, c.y - 12 / s);
        }
        ctx.textAlign = "center";
      }

      // 边
      for (const [a, b] of edges) {
        const vis = showForm(a.p.form) && showForm(b.p.form);
        const hot = hover && (a === hover || b === hover);
        ctx.strokeStyle = hot ? "rgba(185,28,28,0.5)" : vis ? "rgba(120,100,70,0.22)" : "rgba(160,150,135,0.06)";
        ctx.lineWidth = (hot ? 1.8 : 1) / s;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // 节点
      ctx.textAlign = "center";
      for (const n of nodes) {
        const f = formMeta(n.p.form);
        const vis = showForm(n.p.form);
        const isHover = n === hover;
        const r = n.r * (isHover ? 1.3 : 1) / s;
        ctx.globalAlpha = vis ? 1 : 0.1;
        if (isHover) {
          ctx.beginPath();
          ctx.arc(n.x, n.y, r + 5 / s, 0, Math.PI * 2);
          ctx.fillStyle = hexA(f.color, 0.16);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fillStyle = f.color;
        ctx.fill();
        ctx.lineWidth = 2 / s;
        ctx.strokeStyle = "rgba(255,253,247,0.95)";
        ctx.stroke();

        if (s > 1.05 || n.r > 10) {
          ctx.font = `${10.5 / s}px "PingFang SC", sans-serif`;
          ctx.fillStyle = "rgba(40,32,22,0.78)";
          ctx.fillText(n.p.code, n.x, n.y + r + 12 / s);
        }
        if (s > 1.75 || isHover) {
          ctx.font = `${11 / s}px "PingFang SC", sans-serif`;
          ctx.fillStyle = "rgba(40,32,22,0.86)";
          ctx.fillText(n.p.name, n.x, n.y + r + 25 / s);
        }
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      zoomPct.textContent = Math.round(s * 100) + "%";
    }

    /* ---------- 命中 / 提示 ---------- */
    function pick(mx, my) {
      let best = null, bd = Infinity;
      for (const n of nodes) {
        const sx = n.x * cur.s + cur.x;
        const sy = n.y * cur.s + cur.y;
        const d = Math.hypot(sx - mx, sy - my);
        const rr = Math.max(6, n.r) + 4;
        if (d < rr && d < bd) { bd = d; best = n; }
      }
      return best;
    }

    function showTip(n, mx, my) {
      if (!n) { tip.style.opacity = 0; canvas.style.cursor = "grab"; return; }
      tip.style.opacity = 1;
      tip.style.left = mx + "px";
      tip.style.top = my + "px";
      tip.innerHTML = `<b>${n.p.code} ${n.p.name}</b><br/><span style="opacity:.75">${formMeta(n.p.form).label} · ${n.p.questionCount} 题</span><br/><span style="opacity:.7">${(n.p.gist || "").slice(0, 60)}…</span>`;
      canvas.style.cursor = "pointer";
    }

    /* ---------- 指针：拖动 / 点击 / 双指缩放 ---------- */
    const pointers = new Map();
    let pinch = null;
    let dragMoved = false;
    let lastDrag = null;
    let velocity = { x: 0, y: 0, t: 0 };

    function local(e) {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture?.(e.pointerId);
      canvas.style.cursor = "grabbing";
      const p = local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 1) {
        dragMoved = false;
        lastDrag = { ...p, time: performance.now() };
        velocity = { x: 0, y: 0, t: performance.now() };
        tip.style.opacity = 0;
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        pinch = {
          dist, mid,
          s: view.s,
          wx: (mid.x - view.x) / view.s,
          wy: (mid.y - view.y) / view.s,
        };
      }
      e.preventDefault();
    });

    canvas.addEventListener("pointermove", (e) => {
      const p = local(e);
      if (!pointers.has(e.pointerId)) {
        const n = pick(p.x, p.y);
        hover = n;
        showTip(n, p.x, p.y);
        return;
      }
      pointers.set(e.pointerId, p);

      if (pointers.size >= 2 && pinch) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const ns = clamp(pinch.s * (dist / pinch.dist), MIN_S, MAX_S);
        view.s = ns;
        view.x = mid.x - pinch.wx * ns;
        view.y = mid.y - pinch.wy * ns;
        cur.x = view.x; cur.y = view.y; cur.s = view.s;
        draw();
        e.preventDefault();
        return;
      }

      if (pointers.size === 1 && lastDrag) {
        const dx = p.x - lastDrag.x, dy = p.y - lastDrag.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) dragMoved = true;
        view.x += dx; view.y += dy;
        cur.x = view.x; cur.y = view.y;
        const now = performance.now();
        const dt = Math.max(1, now - lastDrag.time);
        velocity = { x: (dx / dt) * 16, y: (dy / dt) * 16, t: now };
        lastDrag = { ...p, time: now };
        draw();
        e.preventDefault();
      }
    });

    function endPointer(e) {
      const p = local(e);
      const wasSingle = pointers.size === 1;
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      if (pointers.size === 0) {
        if (wasSingle && !dragMoved) {
          const n = pick(p.x, p.y);
          if (n) location.hash = `#/point/${n.p.code}`;
        } else if (wasSingle && dragMoved) {
          // 拖动后的轻微惯性
          const now = performance.now();
          if (now - velocity.t < 90 && (Math.abs(velocity.x) > 0.3 || Math.abs(velocity.y) > 0.3)) {
            view.x += velocity.x * 6;
            view.y += velocity.y * 6;
            requestAnim();
          }
        }
        lastDrag = null;
        dragMoved = false;
        canvas.style.cursor = "grab";
      } else {
        const remaining = [...pointers.values()][0];
        lastDrag = remaining ? { ...remaining, time: performance.now() } : null;
        dragMoved = true;
      }
    }
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    canvas.addEventListener("pointerleave", () => {
      if (!pointers.size) { hover = null; showTip(null); }
    });

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      const p = local(e);
      const factor = Math.exp(-e.deltaY * 0.0016);
      zoomAt(p.x, p.y, factor);
    }, { passive: false });

    canvas.addEventListener("dblclick", (e) => {
      const p = local(e);
      zoomAt(p.x, p.y, 1.6);
    });

    /* ---------- 工具条 ---------- */
    $("#netForms").addEventListener("click", (e) => {
      const b = e.target.closest(".form-chip");
      if (!b) return;
      const key = b.dataset.form;
      if (activeForms.has(key)) activeForms.delete(key);
      else activeForms.add(key);
      b.classList.toggle("active", activeForms.has(key));
      draw();
    });

    $("#mapControls").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.act === "in") zoomAt(W / 2, H / 2, 1.3);
      if (b.dataset.act === "out") zoomAt(W / 2, H / 2, 1 / 1.3);
      if (b.dataset.act === "fit") { fit(); requestAnim(); }
    });

    /* ---------- 尺寸 ---------- */
    resizeCanvas();
    fit();
    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeCanvas();
        fit();
      }, 120);
    });
  }


  /* ---------------- matrix ---------------- */
  function renderMatrix() {
    const forms = state.meta.forms;
    const rows = state.chapters;
    const maxVal = Math.max(1, ...rows.flatMap((c) => forms.map((f) => c.formCounts?.[f.key] || 0)));
    $("#view").innerHTML = `
      <div class="section-head"><h2>逻辑形式矩阵</h2><span class="sub">章 × 形式：每个格子里是该章该形式的知识点数量</span><span class="line"></span></div>
      <div class="matrix-wrap">
        <table class="matrix">
          <thead><tr><th class="ch">章节</th>${forms.map((f) => `<th><span style="color:${f.color}">●</span> ${esc(f.label)}</th>`).join("")}<th>合计</th></tr></thead>
          <tbody>
            ${rows
              .map((c) => {
                const total = forms.reduce((a, f) => a + (c.formCounts?.[f.key] || 0), 0);
                return `<tr>
                  <td class="ch"><a href="#/chapter/${c.code}">${esc(c.short)}</a><small>${c.code} · ${c.pointCount} 点</small></td>
                  ${forms
                    .map((f) => {
                      const v = c.formCounts?.[f.key] || 0;
                      const heat = v ? `background:${hexA(f.color, 0.06 + (v / maxVal) * 0.18)}` : "";
                      return `<td class="${v ? "heat" : "zero"}" style="${heat}" title="${esc(c.name)} · ${f.label}：${v} 个点" data-ch="${c.code}" data-form="${f.key}">${v || "·"}</td>`;
                    })
                    .join("")}
                  <td>${total || "·"}</td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>
      <p class="matrix-note">点击格子可进入该章并按形式筛选；空章（如 M05–M07 扩展章）题目很少，不代表没有考点。</p>
    `;
    $$("td[data-ch]").forEach((td) =>
      td.addEventListener("click", () => {
        const { ch, form } = td.dataset;
        if (!td.textContent.trim() || td.textContent.trim() === "·") return;
        state.formFilter.clear();
        state.formFilter.add(form);
        location.hash = `#/chapter/${ch}`;
      })
    );
  }

  boot().catch((err) => {
    console.error(err);
    $("#view").innerHTML = `<div class="empty">数据加载失败：${esc(err.message)}<br/>请检查网络后重试（GitHub Pages 在部分网络下会间歇性重置）。<br/><br/><button class="small-btn" onclick="location.reload()">重新加载</button></div>`;
  });
})();


