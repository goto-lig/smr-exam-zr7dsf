/* 繁殖検診入力 — 依存ライブラリなし・ビルド不要
 *
 * 画面: 一覧（耳標番号の1列リスト） → 1頭ずつ [妊鑑] → [卵巣所見] → [処置] → [疾病・メモ] → 次の牛
 * 記録: ボタンを押した瞬間・メモを1文字打った瞬間に端末(localStorage)へ保存。保存ボタンは無い。
 *       画面の位置（どの日・どの牛・どの画面）も保存し、閉じても電源が落ちてもその場所から再開する。
 * 送信: 保存先があれば、変更の数秒後・20秒ごと・電波復帰時・画面を閉じる時に自動送信。
 * 保存先: BACKEND "github"（推奨。非公開データリポジトリを GitHub API で読み書き） / "gas"（Apps Script） / 未設定＝デモ
 */
(() => {
  "use strict";
  const CFG = window.EXAM_CONFIG || {};
  const API = (CFG.API_URL || "").trim();
  const GH = {
    owner: (CFG.GH_OWNER || "").trim(), repo: (CFG.GH_REPO || "").trim(),
    branch: (CFG.GH_BRANCH || "main").trim(), root: (CFG.GH_ROOT || "exams").trim(),
  };
  const BACKEND = CFG.BACKEND || (GH.owner && GH.repo ? "github" : API ? "gas" : "demo");
  const DEMO = BACKEND === "demo" || (BACKEND === "github" && !(GH.owner && GH.repo)) || (BACKEND === "gas" && !API);
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  const STEP_LABEL = { preg: "妊鑑", ovary: "卵巣", treat: "処置", memo: "メモ" };
  const STEPS = (CFG.STEPS || ["preg", "ovary", "treat", "memo"]).filter((s) => STEP_LABEL[s]);
  const OVARY = (CFG.OVARY_OPTIONS || []).filter((o) => o !== "F・CL"); // F・CLは複数選択で作る（専用ボタンなし）
  const OVARY_ORDER = ["F", "Fc", "CL"]; // 組み合わせ表記の並び（F・CL、Fc・CL）
  const PREG = CFG.PREG_OPTIONS || [];
  const TREAT_PROGRAM = (CFG.TREATMENT_PROGRAM || ["SS", "SS1日後", "SS2日後", "SS3日後", "SS4日後", "シダー9日", "LH", "DO"]).filter((o) => o !== "なし"); // 未選択＝処置なし（「なし」ボタンなし）
  const TREAT_THERAPY = CFG.TREATMENT_THERAPY || ["PG", "PG×2", "薬注"];
  const DISEASE = CFG.DISEASE_OPTIONS || [];
  const BCS = (CFG.BCS_OPTIONS || [2.5, 2.75, 3.0, 3.25, 3.5, 3.75, 4.0]).map(Number);
  const PRESETS = CFG.MEMO_PRESETS || [];
  const RANGES = CFG.ALERT_RANGES || {};

  // ---------- 合言葉（URLの #k=... で受け取り、端末に保存して URL からは消す） ----------
  // #以降はサーバーに送られないため、GitHub Pages のアクセスログにも残らない。
  (function takeKeyFromHash() {
    const m = location.hash.match(/[#&]k=([^&]+)/);
    const w = location.hash.match(/[#&]who=([^&]+)/);
    if (m || w) {
      try {
        if (m) localStorage.setItem("exam:key", decodeURIComponent(m[1]));
        if (w) localStorage.setItem("exam:who", decodeURIComponent(w[1]));
      } catch { /* 下の保存警告で通知 */ }
      history.replaceState(history.state, "", location.pathname + location.search);
    }
  })();
  const getKey = () => localStorage.getItem("exam:key") || "";
  const getWho = () => localStorage.getItem("exam:who") || "";

  // ---------- 端末内保存 ----------
  let storageWarned = false;
  const LS = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) {
        if (!storageWarned) {
          storageWarned = true;
          alert("この端末に保存できません（プライベートブラウズ・容量不足など）。通常モードで開き直してください。\n" + e.message);
        }
        return false;
      }
    },
  };
  // ブラウザに「この保存領域を勝手に消さないで」と依頼（対応ブラウザのみ）
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch { /* 非対応 */ }

  const dataKey = (d) => "exam:data:" + d;
  const UI_KEY = "exam:ui";

  const state = { date: "", cows: [], rec: {}, ear: null, step: null };

  const blankRec = () => ({
    preg: "", ovL: "", ovR: "", treat: [], disease: [], bcs: null, memo: "",
    done: false, step: "", updatedAt: "", dirty: false,
  });
  const toArr = (t) => (Array.isArray(t) ? t : String(t || "").split(/[・＋+]/).filter(Boolean));
  // BCSは数値（2.5〜4.0、0.25刻み）で保存し、未選択・既存データ（BCSなし）は null
  const normBcs = (v) => { const n = Number(v); return v !== null && v !== "" && v !== undefined && BCS.includes(n) ? n : null; };
  const normRec = (r) => ({ ...blankRec(), ...(r || {}), treat: toArr(r && r.treat), disease: toArr(r && r.disease), bcs: normBcs(r && r.bcs) });
  const recOf = (ear) => (state.rec[ear] ||= blankRec());
  const isFilled = (r) => !!(r && (r.preg || r.ovL || r.ovR || r.treat.length || r.disease.length || r.bcs != null || (r.memo || "").trim()));
  const statusOf = (r) => (r && r.done ? "done" : isFilled(r) ? "part" : "");
  const cowOf = (ear) => state.cows.find((c) => c.ear === ear);
  // 個体番号（耳標）は常に昇順で表示する（データ側の並びに依存しない）
  const earCmp = (a, b) => {
    const x = String(a ?? ""), y = String(b ?? "");
    return x.length - y.length || x.localeCompare(y, "ja", { numeric: true });
  };
  const sortCows = (cows) => [...(cows || [])].sort((a, b) => earCmp(a.ear, b.ear));
  const cur = () => recOf(state.ear);

  function persistUi() {
    LS.set(UI_KEY, { date: state.date, ear: state.ear, step: state.step, at: Date.now() });
  }
  function persist() {
    if (!state.date) return;
    LS.set(dataKey(state.date), { cows: state.cows, rec: state.rec, savedAt: new Date().toISOString() });
    persistUi();
  }

  /** 入力を1つ変更するたびに呼ぶ：即保存 → 送信予約 */
  function edit(mut) {
    const r = recOf(state.ear);
    mut(r);
    r.updatedAt = new Date().toISOString();
    r.dirty = true;
    persist();
    scheduleSend(BACKEND === "github" ? 4000 : 1500); // GitHub は1回の送信＝1コミットなので少し長めにまとめる
    paintTabs();
    paintSaved();
    renderSync();
  }

  // ---------- 共通部品 ----------
  function btn(label, cls, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = cls || "";
    b.textContent = label;
    if (onClick) b.addEventListener("click", onClick);
    return b;
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  const fmt = (v) => (v === null || v === undefined || v === "" ? "－" : v);
  /** 処置・プログラムの略称を表示時だけ正式名にする（保存値は変えない。かい決定 2026-12-23）。
      ダッシュボード検診表の常時表示記号 S・C・L・D・P・薬 に対応。正式表記（SS・シダー・LH・DO・PG・薬注等）はそのまま。 */
  function treatLabel(v) {
    return String(v ?? "")
      .replace(/(?<![A-Za-z])C9(?![A-Za-z0-9])/g, "シダー9日")
      .replace(/(?<![A-Za-z])S([1-4])(?![A-Za-z0-9])/g, "SS$1日後")
      .replace(/(?<![A-Za-z])S(?![A-Za-z0-9])/g, "SS")
      .replace(/(?<![A-Za-z])C(?![A-Za-z0-9])/g, "シダー")
      .replace(/(?<![A-Za-z])L(?![A-Za-z0-9])/g, "LH")
      .replace(/(?<![A-Za-z])D(?![A-Za-z0-9])/g, "DO")
      .replace(/(?<![A-Za-z])P(?![A-Za-z0-9])/g, "PG")
      .replace(/(?<![A-Za-z])O(?![A-Za-z0-9])/g, "OS")
      .replace(/薬(?!注)/g, "薬注");
  }
  /** AI/前回 表記から「受精後◯日」を作る。日付が読める場合だけ計算し、略称（D・P・C等）は正式名で出す。
      表記の例: "11/9"（ダッシュボード検診表）/ "AI1回 11/22"（検診表作成ツール）/ "P" / "D" / "未授精" / "" */
  /** 前回記録のPGに併記する疾病（子宮内膜炎→内膜炎、子宮蓄膿症→蓄膿。かい決定 2026-12-23）。
      前回疾病は disease / prevDisease / cat / ai 表記の中から拾う。無ければ空（PGのみ表示）。 */
  function prevPgDisease(cow) {
    const src = [cow && cow.disease, cow && cow.prevDisease, cow && cow.cat, cow && cow.ai]
      .flatMap((v) => (Array.isArray(v) ? v : [v])).filter(Boolean).join("・");
    return [["子宮内膜炎", "内膜炎"], ["子宮蓄膿症", "蓄膿"]]
      .filter(([d, s]) => src.includes(d) || src.includes(s)).map(([, s]) => s);
  }
  /** 前回記録にPGがあるとき、区分表示から併記済みの疾病名を除く（重複表示しない）。 */
  /** 前回記録にFc（卵胞嚢腫）があるか。LH併記用（かい決定 2026-12-23）。 */
  function prevHasFc(cow) {
    const src = [cow && cow.ovL, cow && cow.ovR, cow && cow.prevOvary, cow && cow.cat, cow && cow.ai]
      .flatMap((v) => (Array.isArray(v) ? v : [v])).filter(Boolean).join("・");
    return /Fc|卵胞嚢腫/.test(src);
  }
  function catLabel(cow) {
    let cat = String((cow && cow.cat) || "").trim();
    if (!cat) return "";
    const t = String((cow && cow.ai) || "");
    if (/(?<![A-Za-z])P(?![A-Za-z0-9])|PG/.test(t) && prevPgDisease(cow).length) {
      cat = cat.replace(/子宮内膜炎|子宮蓄膿症|内膜炎|蓄膿/g, "")
        .replace(/[・\s]+/g, "・").replace(/^・|・$/g, "").trim();
    }
    return cat;
  }
  function aiInfo(cow) {
    const t = String((cow && cow.ai) || "").trim();
    if (!t || /^(未授精|[-－ー・])$/.test(t)) return ""; // AIが無い牛は「AI」の文字自体を出さない
    // 前回記録のPGも処置要約と同じルールで疾病を併記する（かい決定 2026-12-23）
    const pg = prevPgDisease(cow);
    const fc = prevHasFc(cow);
    const withPg = (s) => {
      let out = pg.length
        ? s.replace(/PG(×2)?(?![A-Za-z0-9（])/g, (m0) => `${m0}（${pg.join("・")}）`) : s;
      if (fc && /LH/.test(out)) out = out.replace(/LH(?![A-Za-z0-9（])/g, "LH（Fc）")
        .replace(/・Fc(?![A-Za-z])|(?<![A-Za-z])Fc・/g, ""); // 併記済みのFcは重複表示しない
      return out;
    };
    const m = t.match(/(\d{1,2})\/(\d{1,2})/);
    const exam = /^\d{4}-\d{2}-\d{2}$/.test(state.date || "") ? new Date(state.date + "T00:00:00") : null;
    if (!m || !exam) return withPg(treatLabel(t)); // D・P・C等の略称は正式名（DO・PG・シダー）で出す
    let ai = new Date(exam.getFullYear(), Number(m[1]) - 1, Number(m[2]));
    if (ai > exam) ai = new Date(exam.getFullYear() - 1, Number(m[1]) - 1, Number(m[2])); // 年をまたいだ授精
    const days = Math.round((exam - ai) / 86400000);
    const n = t.match(/AI\s*(\d+)\s*回/);
    // 受精日は書かない（1行増えるため。かい決定 2026-12-22）。受精後日数だけ出す。
    // 日付と併記された処置記号（P等）があれば落とさず、正式名＋疾病併記で続ける。
    const rest = treatLabel(t.replace(/AI\s*\d+\s*回/g, "").replace(/\d{1,2}\/\d{1,2}/g, "")
      .replace(/子宮内膜炎|子宮蓄膿症|内膜炎|蓄膿/g, "").trim());
    return `受精後${days}日${n ? `（AI${n[1]}回）` : ""}${rest ? `・${withPg(rest)}` : ""}`;
  }
  const numOf = (v) => {
    const n = Number(String(v ?? "").replace(/,/g, ""));
    return Number.isFinite(n) && String(v ?? "").trim() !== "" ? n : null;
  };
  const outOfRange = (v, range) => {
    const n = numOf(v);
    return n !== null && Array.isArray(range) && (n < range[0] || n > range[1]);
  };
  /** 「・」区切りの1行を作る。parts は文字列か [文字列, 赤文字にするか]。 */
  function dottedLine(cls, parts) {
    const line = el("span", cls);
    parts.filter((p) => p && (Array.isArray(p) ? p[0] : p)).forEach((p, i) => {
      if (i) line.append(document.createTextNode("・"));
      const [text, alert] = Array.isArray(p) ? p : [p, false];
      line.append(el("span", alert ? "alert" : "", text));
    });
    return line;
  }
  const dimPart = (c) => [`分娩後${fmt(c.dim)}日`, numOf(c.dim) !== null && RANGES.dimOver != null && numOf(c.dim) > RANGES.dimOver];
  const milkParts = (c) => [
    [`乳量${fmt(c.milk)}`, outOfRange(c.milk, RANGES.milk)],
    [`乳脂${fmt(c.fat)}`, outOfRange(c.fat, RANGES.fat)],
    [`MUN${fmt(c.mun)}`, outOfRange(c.mun, RANGES.mun)],
  ];
  let toastTimer = null;
  function toast(msg) {
    let t = $("#toast");
    if (!t) { t = el("div", "toast"); t.id = "toast"; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  function summaryParts(r) {
    const p = [];
    if (r.preg) p.push("妊鑑" + r.preg);
    if (r.ovL || r.ovR) p.push(`左${r.ovL || "・"}右${r.ovR || "・"}`);
    // PGとLHのセットは「PG・LH」の順で出す（既存の LH・PG 表記も同じ。かい決定 2026-12-23）
    const treatShown = r.treat.filter((t) => t !== "なし");
    if (treatShown.includes("PG") && treatShown.includes("LH")) {
      treatShown.splice(treatShown.indexOf("PG"), 1);
      treatShown.splice(treatShown.indexOf("LH"), 0, "PG");
    }
    // PGは疾病を併記する（子宮内膜炎→PG（内膜炎）、子宮蓄膿症→PG（蓄膿）。かい決定 2026-12-23）
    const pgDisease = [["子宮内膜炎", "内膜炎"], ["子宮蓄膿症", "蓄膿"]]
      .filter(([d]) => r.disease.includes(d)).map(([, s]) => s);
    const hasPg = treatShown.some((t) => ["PG", "PG×2", "P"].includes(t));
    const hasFc = /Fc/.test(`${r.ovL || ""}・${r.ovR || ""}`);
    if (treatShown.length) p.push(treatShown.map((t) =>
      treatLabel(t)
      + (hasPg && pgDisease.length && ["PG", "PG×2", "P"].includes(t) ? `（${pgDisease.join("・")}）` : "")
      + (hasFc && ["LH", "L"].includes(t) ? "（Fc）" : "")
    ).join("・"));
    const diseaseShown = hasPg && pgDisease.length
      ? r.disease.filter((d) => !["子宮内膜炎", "子宮蓄膿症"].includes(d)) : r.disease;
    if (diseaseShown.length) p.push(diseaseShown.join("・"));
    // 繁殖中止は赤字で出す（かい決定 2026-12-23）
    if ((r.memo || "").split(/\s+/).includes("繁殖中止")) p.push(["繁殖中止", true]);
    return p; // AI（妊鑑）・卵巣・処置・疾病の間にも「・」を入れる（かい決定 2026-12-22）
  }

  // ---------- 1画面目：一覧 ----------
  const scrList = $("#scrList");
  const scrCow = $("#scrCow");

  function showList() {
    clearTimeout(advTimer);
    const last = state.ear;
    state.ear = null;
    state.step = null;
    scrCow.hidden = true;
    scrList.hidden = false;
    persistUi();
    renderGrid();
    if (last) {
      const t = $(`.tile[data-ear="${CSS.escape(last)}"]`);
      if (t) t.scrollIntoView({ block: "center" });
    } else window.scrollTo(0, 0);
  }

  function renderGrid() {
    const grid = $("#grid");
    grid.replaceChildren();
    const onlyTodo = $("#onlyTodo").checked;
    if (!state.cows.length) {
      grid.appendChild(el("div", "empty",
        DEMO ? "ダミーデータを読み込めませんでした。" : !getKey() ? "配布リンク（キー付きURL）から開いてください。" : "この日の検診対象牛がありません。"));
    }
    state.cows.forEach((c) => {
      const r = state.rec[c.ear];
      const st = statusOf(r);
      if (onlyTodo && st === "done") return;
      const t = btn("", "tile " + st, () => openCow(c.ear));
      t.dataset.ear = c.ear;
      const info = el("span", "info");
      info.append(
        dottedLine("sub", [`${fmt(c.parity)}産`, dimPart(c), aiInfo(c),
          catLabel(c) ? [catLabel(c), catLabel(c).includes("繁殖中止")] : ""]),
        dottedLine("sub", milkParts(c)),
        dottedLine("sum", r ? summaryParts(r) : []));
      t.append(el("span", "ear", c.ear), info);
      grid.appendChild(t);
    });
    const done = state.cows.filter((c) => statusOf(state.rec[c.ear]) === "done").length;
    $("#progress").textContent = `${done}/${state.cows.length} 済`;
    renderSync();
  }

  // ---------- 2画面目以降：1頭の入力 ----------
  const isAiCow = (cow) => {
    const t = String((cow && cow.ai) || "").trim();
    return !!t && !/未授精|^[-－ー・]$/.test(t);
  };
  /** この牛で順に進む画面（妊鑑は授精済みの牛だけ。設定で全頭にもできる） */
  const flowOf = (cow) => STEPS.filter((s) => s !== "preg" || CFG.PREG_FOR === "all" || isAiCow(cow));
  const nextStepOf = (cow, s) => STEPS.slice(STEPS.indexOf(s) + 1).find((x) => flowOf(cow).includes(x));
  const prevStepOf = (cow, s) => STEPS.slice(0, STEPS.indexOf(s)).reverse().find((x) => flowOf(cow).includes(x));
  const stepHasValue = (r, s) =>
    s === "preg" ? !!r.preg : s === "ovary" ? !!(r.ovL || r.ovR) : s === "treat" ? r.treat.length > 0
      : r.disease.length > 0 || !!(r.memo || "").trim();

  function openCow(ear, step) {
    const cow = cowOf(ear);
    if (!cow) return showList();
    const r = recOf(ear);
    state.ear = ear;
    if (!step || !STEPS.includes(step)) step = STEPS.includes(r.step) ? r.step : flowOf(cow)[0];
    scrList.hidden = true;
    scrCow.hidden = false;
    if (!(history.state && history.state.cow)) history.pushState({ cow: 1 }, "");
    go(step);
  }

  function go(step) {
    clearTimeout(advTimer);
    state.step = step;
    const r = recOf(state.ear);
    r.step = step; // どの画面まで進んだか（送信対象ではない）
    persist();
    renderCow();
    window.scrollTo(0, 0);
  }

  function renderCow() {
    const cow = cowOf(state.ear);
    const r = recOf(state.ear);
    $("#cowEar").textContent = cow.ear;
    $("#cowMeta").replaceChildren(dottedLine("", [
      catLabel(cow) ? [`【${catLabel(cow)}】`, catLabel(cow).includes("繁殖中止")] : "",
      `${fmt(cow.parity)}産`, dimPart(cow), aiInfo(cow), ...milkParts(cow),
    ]));
    const i = state.cows.indexOf(cow);
    $("#prevCow").disabled = i <= 0;
    $("#nextCow").disabled = i >= state.cows.length - 1;

    const tabs = $("#tabs");
    tabs.replaceChildren();
    const flow = flowOf(cow);
    STEPS.forEach((s) => {
      const t = btn(STEP_LABEL[s], "tab", () => go(s));
      t.dataset.step = s;
      if (!flow.includes(s)) t.classList.add("off");
      tabs.appendChild(t);
    });
    paintTabs();

    const box = $("#step");
    box.dataset.step = state.step;
    box.replaceChildren();
    ({ preg: viewPreg, ovary: viewOvary, treat: viewTreat, memo: viewMemo })[state.step](box, r, cow);

    const prev = prevStepOf(cow, state.step);
    $("#back").textContent = prev ? `◀ ${STEP_LABEL[prev]}へ` : "◀ 一覧へ";
    const next = nextStepOf(cow, state.step);
    $("#fwd").textContent = next ? `${STEP_LABEL[next]}へ ▶` : "完了・次の牛 ▶";
    $("#fwd").classList.toggle("finish", !next);
    paintSaved();
    renderSync();
  }

  function paintTabs() {
    if (!state.ear) return;
    const r = recOf(state.ear);
    $$("#tabs .tab").forEach((t) => {
      t.classList.toggle("cur", t.dataset.step === state.step);
      t.classList.toggle("has", stepHasValue(r, t.dataset.step));
    });
  }

  function paintSaved() {
    const r = state.ear && state.rec[state.ear];
    $("#savedAt").textContent = r && r.updatedAt
      ? "端末に記録済 " + new Date(r.updatedAt).toLocaleTimeString("ja-JP", { hour12: false })
      : "まだ入力なし";
  }

  // --- 画面ごとの中身 ---
  let advTimer = null;
  /** 選んだ直後に少し間をおいて次の画面へ（押した色を一瞬見せる） */
  function autoAdvance() {
    clearTimeout(advTimer);
    const ear = state.ear, step = state.step;
    advTimer = setTimeout(() => { if (state.ear === ear && state.step === step) forward(); }, 300);
  }

  function viewPreg(box, r, cow) {
    box.appendChild(el("h2", "", "妊鑑"));
    const g = el("div", "opts two tall");
    PREG.forEach((o) => {
      const b = btn(o, "opt " + (o === "＋" ? "plus" : "minus") + (r.preg === o ? " on" : ""), () => {
        edit((x) => { x.preg = o; });
        $$(".opt", g).forEach((n) => n.classList.toggle("on", n === b));
        autoAdvance();
      });
      g.appendChild(b);
    });
    box.appendChild(g);
    box.appendChild(btn("妊鑑しない ▶", "opt wide skip", () => {
      if (cur().preg) edit((x) => { x.preg = ""; });
      forward();
    }));
  }

  function viewOvary(box, r) {
    box.appendChild(el("h2", "", "卵巣所見"));
    // 複数選択トグル：FとCLを両方押せば「F・CL」。「－」は他の所見と排他。
    const tokensOf = (v) => String(v || "").split("・").filter(Boolean);
    const joinTokens = (tokens) => [...tokens]
      .sort((a, b) => (OVARY_ORDER.indexOf(a) + 1 || 99) - (OVARY_ORDER.indexOf(b) + 1 || 99))
      .join("・");
    [["ovL", "左"], ["ovR", "右"]].forEach(([f, label]) => {
      const sec = el("div", "side");
      sec.appendChild(el("div", "sidelbl", label));
      const g = el("div", "opts four");
      const paint = () => {
        const tokens = tokensOf(cur()[f]);
        $$(".opt", g).forEach((n) => n.classList.toggle("on", tokens.includes(n.dataset.value)));
      };
      OVARY.forEach((o) => {
        const b = btn(o, "opt", () => {
          edit((x) => {
            if (o === "－") { x[f] = x[f] === "－" ? "" : "－"; return; }
            const tokens = tokensOf(x[f]).filter((t) => t !== "－");
            x[f] = joinTokens(tokens.includes(o) ? tokens.filter((t) => t !== o) : [...tokens, o]);
          });
          paint();
        });
        b.dataset.value = o;
        g.appendChild(b);
      });
      paint();
      sec.appendChild(g);
      box.appendChild(sec);
    });
  }

  function viewTreat(box, r) {
    // ダッシュボード検診表と同じ形：プログラムはどれか1つ、治療は併用できる。
    // PG・LH はセットボタン（かい決定 2026-12-23）。保存値は従来どおり PG と LH の2項目で、
    // ダッシュボード取り込みではセット扱い（LHプログラム＋PG治療）になる。
    box.appendChild(el("h2", "", "処置"));
    const grids = [];
    const isSetOn = (t) => t.includes("PG") && t.includes("LH");
    const paint = () => grids.forEach((g) =>
      $$(".opt", g).forEach((n) => n.classList.toggle("on",
        n.dataset.value === "PG・LH" ? isSetOn(cur().treat) : cur().treat.includes(n.dataset.value))));
    // 並びは「プログラム・治療」の順。ただしPG・LHセットは「PG・LH」の順にそろえる
    const ordered = (list) => {
      const out = [
        ...TREAT_PROGRAM.filter((o) => list.includes(o)),
        ...TREAT_THERAPY.filter((o) => list.includes(o)),
        ...list.filter((o) => o !== "なし" && !TREAT_PROGRAM.includes(o) && !TREAT_THERAPY.includes(o)),
      ];
      if (out.includes("PG") && out.includes("LH")) {
        out.splice(out.indexOf("PG"), 1);
        out.splice(out.indexOf("LH"), 0, "PG");
      }
      return out;
    };
    const section = (label, options, onTap) => {
      box.appendChild(el("div", "sublbl", label));
      const g = el("div", "opts three");
      options.forEach((o) => {
        const b = btn(o, "opt mid", () => { onTap(o); paint(); });
        b.dataset.value = o;
        g.appendChild(b);
      });
      grids.push(g);
      box.appendChild(g);
    };
    const programOptions = [...TREAT_PROGRAM];
    programOptions.splice(programOptions.indexOf("LH") + 1, 0, "PG・LH"); // LHの隣にセットボタン
    section("プログラム", programOptions, (o) => {
      edit((x) => {
        if (o === "PG・LH") {
          // セット選択：LHプログラム＋PG治療。もう一度押すと両方取消（薬注は残す）
          const rest = x.treat.filter((t) => !["LH", "PG", "PG×2"].includes(t) && TREAT_THERAPY.includes(t));
          x.treat = isSetOn(x.treat) ? ordered(rest) : ordered(["PG", "LH", ...rest]);
          return;
        }
        const therapy = x.treat.filter((t) => TREAT_THERAPY.includes(t));
        if (x.treat.includes(o)) x.treat = ordered(therapy); // 同じボタンをもう一度で取消
        else x.treat = ordered([o, ...therapy]);
      });
    });
    section("治療", TREAT_THERAPY, (o) => {
      edit((x) => {
        const rest = x.treat.filter((t) => t !== "なし");
        x.treat = ordered(rest.includes(o) ? rest.filter((t) => t !== o) : [...rest, o]);
      });
    });
    paint();
  }

  function viewMemo(box, r) {
    box.appendChild(el("h2", "", "疾病・メモ"));
    if (DISEASE.length) {
      box.appendChild(el("div", "sublbl", "疾病"));
      const g = el("div", "opts two");
      DISEASE.forEach((o) => {
        const b = btn(o, "opt mid" + (r.disease.includes(o) ? " on" : ""), () => {
          edit((x) => { x.disease = x.disease.includes(o) ? x.disease.filter((d) => d !== o) : [...x.disease, o]; });
          b.classList.toggle("on", cur().disease.includes(o));
        });
        g.appendChild(b);
      });
      box.appendChild(g);
    }

    // BCS（裏の記録。一覧には表示しない。かい決定 2026-12-23）
    box.appendChild(el("div", "sublbl", "BCS"));
    const bg = el("div", "opts seven");
    BCS.forEach((o) => {
      const b = btn(o.toFixed(2).replace(/0$/, ""), "opt small" + (r.bcs === o ? " on" : ""), () => {
        edit((x) => { x.bcs = x.bcs === o ? null : o; }); // 同じボタンをもう一度で取消
        $$(".opt", bg).forEach((n, i) => n.classList.toggle("on", cur().bcs === BCS[i]));
      });
      bg.appendChild(b);
    });
    box.appendChild(bg);

    const ta = el("textarea", "memo");
    ta.rows = 2;
    ta.value = r.memo;

    if (PRESETS.length) {
      box.appendChild(el("div", "sublbl", "定型メモ"));
      const g = el("div", "opts three");
      const tokens = () => (cur().memo || "").split(/\s+/).filter(Boolean);
      PRESETS.forEach((o) => {
        const b = btn(o, "opt small" + (o === "繁殖中止" ? " stop" : "") + (tokens().includes(o) ? " on" : ""), () => {
          edit((x) => {
            const t = tokens();
            x.memo = t.includes(o) ? t.filter((w) => w !== o).join(" ") : [...t, o].join(" ");
          });
          ta.value = cur().memo;
          $$(".opt", g).forEach((n) => n.classList.toggle("on", tokens().includes(n.textContent)));
        });
        g.appendChild(b);
      });
      box.appendChild(g);
    }

    box.appendChild(el("div", "sublbl", "メモ"));
    ta.addEventListener("input", () => edit((x) => { x.memo = ta.value; })); // 1文字ごとに端末へ記録
    box.appendChild(ta);
  }

  // --- 進む・戻る・牛の切替 ---
  function forward() {
    const cow = cowOf(state.ear);
    const next = nextStepOf(cow, state.step);
    if (next) return go(next);
    finishCow();
  }

  function backward() {
    const cow = cowOf(state.ear);
    const prev = prevStepOf(cow, state.step);
    if (prev) go(prev); else leaveToList();
  }

  function finishCow() {
    const ear = state.ear;
    const r = recOf(ear);
    if (!r.done) edit((x) => { x.done = true; });
    r.step = ""; // 次に開いたときは最初の画面から
    persist();
    const i = state.cows.findIndex((c) => c.ear === ear);
    const order = [...state.cows.slice(i + 1), ...state.cows.slice(0, i)];
    const nxt = order.find((c) => statusOf(state.rec[c.ear]) !== "done");
    if (nxt) {
      toast(`${ear} 完了 → ${nxt.ear}`);
      state.ear = nxt.ear;
      const nr = recOf(nxt.ear);
      go(STEPS.includes(nr.step) ? nr.step : flowOf(nxt)[0]);
    } else {
      toast("全頭入力しました");
      leaveToList();
    }
  }

  function switchCow(delta) {
    const i = state.cows.findIndex((c) => c.ear === state.ear);
    const c = state.cows[i + delta];
    if (!c) return;
    state.ear = c.ear;
    const r = recOf(c.ear);
    go(STEPS.includes(r.step) ? r.step : flowOf(c)[0]);
  }

  function leaveToList() {
    if (history.state && history.state.cow) history.back(); // popstate で一覧へ
    else showList();
  }
  // スマホの「戻る」ボタン・スワイプで一覧に戻る（サイトから出てしまわない）
  window.addEventListener("popstate", () => { if (!scrCow.hidden) showList(); });

  // ---------- 送信（Google Apps Script） ----------
  async function api(params, body) {
    const url = new URL(API);
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    const opt = body
      ? { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }
      : {};
    const res = await fetch(url, opt); // text/plain にして CORS プリフライトを回避
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || "サーバーエラー");
    return j;
  }

  const toWire = (ear, r) => ({
    ear, preg: r.preg, ovL: r.ovL, ovR: r.ovR, treat: r.treat.join("・"), disease: r.disease.join("・"),
    bcs: normBcs(r.bcs), memo: r.memo, done: r.done ? "1" : "", updatedAt: r.updatedAt,
  });

  // ---------- 送信（GitHub：非公開データリポジトリ） ----------
  // アクセスキー＝そのデータリポジトリ1つだけに Contents 読み書き権限を持つ fine-grained トークン。
  // ページ（公開）には書かず、配布リンクの #k=… で端末にだけ保存する（合言葉と同じ扱い）。
  // 1頭1ファイル（exams/日付/results/耳標.json）。同じ牛は上書き。git の履歴に全版が残る。
  const shaOf = {}; // "日付|耳標" → ファイルの sha（上書きに必要）
  const enc = encodeURIComponent;
  const ghPath = (...p) => [GH.root, ...p].map(enc).join("/");
  const b64enc = (s) => { let b = ""; new TextEncoder().encode(s).forEach((x) => { b += String.fromCharCode(x); }); return btoa(b); };
  const b64dec = (s) => new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/\s/g, "")), (c) => c.charCodeAt(0)));

  async function gh(path, { method = "GET", body, keepalive = false, allow404 = false } = {}) {
    const url = `https://api.github.com/repos/${enc(GH.owner)}/${enc(GH.repo)}/contents/${path}`
      + (method === "GET" ? `?ref=${enc(GH.branch)}` : "");
    const res = await fetch(url, {
      method, keepalive, cache: "no-store",
      headers: {
        Authorization: "Bearer " + getKey(), Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 404 && allow404) return null;
    if (!res.ok) {
      const e = new Error(res.status === 401 ? "アクセスキーが無効です（期限切れ・取り消し）"
        : res.status === 403 ? "アクセスキーに権限がありません／回数制限" : res.status === 404 ? "データリポジトリが見つかりません（キーの対象を確認）"
          : `GitHub ${res.status}`);
      e.status = res.status;
      throw e;
    }
    return res.json();
  }

  /** キーでデータリポジトリ自体に届くか先に確認する。
      対象外リポジトリのキーだと Private リポジトリは 404 になり、
      「その日の対象牛なし」と区別が付かないため、ここで明示的に止める。 */
  async function ghCheckRepo() {
    const res = await fetch(`https://api.github.com/repos/${enc(GH.owner)}/${enc(GH.repo)}`, {
      cache: "no-store",
      headers: { Authorization: "Bearer " + getKey(), Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    });
    if (res.ok) return;
    const e = new Error(res.status === 401 ? "アクセスキーが無効です（期限切れ・取り消し・コピー漏れを確認）"
      : res.status === 404 ? `アクセスキーでデータリポジトリ ${GH.repo} にアクセスできません（キーの対象リポジトリが ${GH.repo} になっているか確認）`
        : res.status === 403 ? "アクセスキーに権限がありません（Contents: Read and write を確認）／回数制限"
          : `GitHub ${res.status}`);
    e.status = res.status;
    throw e;
  }

  async function ghLoad(d) {
    await ghCheckRepo();
    const t = await gh(ghPath(d, "targets.json"), { allow404: true });
    const cows = t ? (JSON.parse(b64dec(t.content)).cows || []) : [];
    const list = (await gh(ghPath(d, "results"), { allow404: true })) || [];
    const records = {};
    await Promise.all(list.filter((f) => f.type === "file" && f.name.endsWith(".json")).map(async (f) => {
      const ear = f.name.slice(0, -5);
      try {
        const x = await gh(ghPath(d, "results", f.name));
        shaOf[d + "|" + ear] = x.sha;
        records[ear] = JSON.parse(b64dec(x.content));
      } catch { /* 1頭読めなくても続ける */ }
    }));
    return { cows, records };
  }

  /** 1頭分を書く。sha が古い・無い場合は取り直し、相手の方が新しければ上書きしない */
  async function ghSaveOne(d, w, who) {
    const path = ghPath(d, "results", w.ear + ".json");
    const content = b64enc(JSON.stringify({ date: d, ...w, who, savedAt: new Date().toISOString() }, null, 1) + "\n");
    const put = (sha) => gh(path, { method: "PUT", body: { message: `検診入力 ${d} ${w.ear}`, content, branch: GH.branch, ...(sha ? { sha } : {}) } });
    for (let i = 0; i < 3; i++) {
      try {
        const r = await put(shaOf[d + "|" + w.ear]);
        shaOf[d + "|" + w.ear] = r.content.sha;
        return;
      } catch (e) {
        if (![409, 422].includes(e.status)) throw e;
        const cur = await gh(path, { allow404: true });
        shaOf[d + "|" + w.ear] = cur ? cur.sha : undefined;
        if (cur && String(JSON.parse(b64dec(cur.content)).updatedAt || "") >= String(w.updatedAt || "")) return; // 既に同じか新しい
      }
    }
    throw new Error("書き込みが競合しました（再試行します）");
  }

  async function saveRecords(d, records) {
    if (BACKEND === "github") {
      for (const w of records) await ghSaveOne(d, w, getWho());
    } else {
      await api({ action: "save" }, { action: "save", key: getKey(), date: d, who: getWho(), records });
    }
  }

  /** 未送信がある日付（今開いている日以外も。前日の送り残しも拾う） */
  function pendingDates() {
    const out = new Set();
    if (Object.values(state.rec).some((r) => r.dirty)) out.add(state.date);
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith("exam:data:")) continue;
      const d = k.slice(10);
      if (d === state.date) continue;
      const v = LS.get(k);
      if (v && v.rec && Object.values(v.rec).some((r) => r.dirty)) out.add(d);
    }
    return [...out];
  }
  const dirtyCount = () => Object.values(state.rec).filter((r) => r.dirty).length;

  let sendTimer = null;
  let sending = false;
  let lastError = "";
  function scheduleSend(ms) {
    if (DEMO) return;
    clearTimeout(sendTimer);
    sendTimer = setTimeout(() => sendAll(true), ms);
  }

  async function sendAll(silent) {
    if (DEMO) { if (!silent) alert("デモモードです（保存先未設定）。入力は端末内にだけ保存されています。"); return; }
    if (sending) return;
    const dates = pendingDates();
    if (!dates.length) { if (!silent) alert("未送信のデータはありません。"); return; }
    if (!navigator.onLine) { if (!silent) alert("圏外です。電波が戻ったら自動で送信します。"); return; }
    if (!getKey()) { if (!silent) alert("配布リンク（キー付きURL）から開いてください。"); return; }
    sending = true;
    renderSync();
    let n = 0;
    try {
      for (const d of dates) {
        const src = d === state.date ? state.rec : ((LS.get(dataKey(d)) || {}).rec || {});
        const records = Object.entries(src).filter(([, r]) => r.dirty).map(([ear, r]) => toWire(ear, normRec(r)));
        if (!records.length) continue;
        await saveRecords(d, records);
        const sent = Object.fromEntries(records.map((x) => [x.ear, x.updatedAt]));
        // 送信中に書き換えられた牛は未送信のまま残す
        if (d === state.date) {
          Object.entries(state.rec).forEach(([ear, r]) => { if (r.dirty && sent[ear] === r.updatedAt) r.dirty = false; });
          persist();
        } else {
          const v = LS.get(dataKey(d)) || {};
          Object.entries(v.rec || {}).forEach(([ear, r]) => { if (r.dirty && sent[ear] === r.updatedAt) r.dirty = false; });
          LS.set(dataKey(d), v);
        }
        n += records.length;
      }
      lastError = "";
      if (!silent) alert(`${n}頭分を送信しました。`);
    } catch (e) {
      lastError = e.message;
      if (!silent) alert("送信できませんでした。端末には保存されています。\n" + e.message);
    } finally {
      sending = false;
      renderSync();
    }
  }

  /** 画面を閉じる・アプリを切り替える瞬間の最後の送信（届いたかは確認できないので未送信印は残し、次回また送る） */
  function beaconFlush() {
    persist();
    if (DEMO || !getKey() || (BACKEND !== "github" && !navigator.sendBeacon)) return;
    const records = Object.entries(state.rec).filter(([, r]) => r.dirty).map(([ear, r]) => toWire(ear, r));
    if (!records.length) return;
    if (BACKEND === "github") {
      // keepalive 付き fetch は画面を閉じた後も送信が続く（sha が古ければ失敗するが、次回起動時に再送される）
      records.forEach((w) => {
        const content = b64enc(JSON.stringify({ date: state.date, ...w, who: getWho(), savedAt: new Date().toISOString() }, null, 1) + "\n");
        const sha = shaOf[state.date + "|" + w.ear];
        gh(ghPath(state.date, "results", w.ear + ".json"), {
          method: "PUT", keepalive: true,
          body: { message: `検診入力 ${state.date} ${w.ear}`, content, branch: GH.branch, ...(sha ? { sha } : {}) },
        }).then((r) => { shaOf[state.date + "|" + w.ear] = r.content.sha; }).catch(() => { /* 次回送信 */ });
      });
      return;
    }
    const body = JSON.stringify({ action: "save", key: getKey(), date: state.date, who: getWho(), records });
    try { navigator.sendBeacon(API + (API.includes("?") ? "&" : "?") + "action=save", new Blob([body], { type: "text/plain;charset=utf-8" })); } catch { /* 次回送信 */ }
  }

  function renderSync() {
    const n = dirtyCount();
    $$(".js-sync").forEach((s) => {
      s.classList.toggle("dirty", !DEMO && (n > 0 || !!lastError));
      s.textContent = DEMO ? "端末に保存（デモ）"
        : sending ? "送信中…"
          : n ? `未送信 ${n}頭${lastError ? "（再試行します）" : ""}` : "";
    });
  }

  // ---------- 検診日の選択肢（データが存在する検診日だけ。カレンダー入力・読込ボタンは無い） ----------
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  /** 端末に残っている検診日（圏外・キー無しでも選べる）。
      対象牛リストを実際に読み込んだ日だけ。旧カレンダーで開いただけの日は
      空の exam:data: が残るため、牛が1頭も無い日は実在しない検診日として出さない。 */
  function localDates() {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith("exam:data:") || !DATE_RE.test(k.slice(10))) continue;
      const v = LS.get(k);
      if (v && Array.isArray(v.cows) && v.cows.length) out.push(k.slice(10));
    }
    return out;
  }
  /** 保存先にある検診日一覧。github は exams/ 配下の日付フォルダ、gas は action=dates（未対応なら端末分だけ） */
  async function fetchExamDates() {
    if (DEMO) return ["2026-12-20"];
    if (!getKey()) return [];
    if (BACKEND === "github") {
      await ghCheckRepo();
      const list = (await gh(ghPath(), { allow404: true })) || [];
      const dirs = list.filter((f) => f.type === "dir" && DATE_RE.test(f.name)).map((f) => f.name);
      // 対象牛リスト（targets.json）がある日だけ。空フォルダ等の残骸は出さない。
      const checked = await Promise.all(dirs.map(async (d) =>
        (await gh(ghPath(d, "targets.json"), { allow404: true })) ? d : null));
      return checked.filter(Boolean);
    }
    try {
      const j = await api({ action: "dates", key: getKey() });
      return (j.dates || []).filter((d) => DATE_RE.test(d));
    } catch { return []; }
  }
  function paintDateOptions(dates) {
    const sel = $("#date");
    const all = [...new Set([...(dates || []), ...localDates()])]
      .filter((d) => DATE_RE.test(d)).sort().reverse(); // 新しい順
    sel.replaceChildren();
    if (!all.length) {
      const o = el("option", "", getKey() ? "検診日なし" : "キー付きURLで開いてください");
      o.value = "";
      sel.appendChild(o);
      return all;
    }
    all.forEach((d) => {
      const o = el("option", "", d.replaceAll("-", "/"));
      o.value = d;
      sel.appendChild(o);
    });
    if (state.date) sel.value = state.date;
    return all;
  }

  // ---------- 対象牛の読込 ----------
  async function loadDate(d) {
    if (!d) return;
    if (state.date && state.date !== d) persist();
    state.date = d;
    const local = LS.get(dataKey(d));
    state.cows = sortCows((local && local.cows) || []);
    state.rec = {};
    Object.entries((local && local.rec) || {}).forEach(([ear, r]) => { state.rec[ear] = normRec(r); });
    persistUi();
    refreshView();

    try {
      if (DEMO) {
        if (!state.cows.length) {
          const j = await (await fetch("sample/dummy_2026-12-20.json", { cache: "no-store" })).json();
          if (state.date !== d) return;
          state.cows = sortCows(j.cows || []);
        }
      } else {
        if (!getKey()) { refreshView(); return; } // キー付きURLで開くまで対象牛は出ない
        const j = BACKEND === "github" ? await ghLoad(d) : await api({ action: "targets", date: d, key: getKey() });
        if (state.date !== d) return; // 読込中に日付が変わった
        if ((j.cows || []).length) state.cows = sortCows(j.cows);
        // サーバーの入力結果を取り込む（この端末で未送信の牛は端末側を優先）
        Object.entries(j.records || {}).forEach(([ear, sr]) => {
          const lr = state.rec[ear];
          if (lr && lr.dirty) return;
          const nr = normRec({ ...sr, dirty: false });
          nr.done = sr.done === "1" || sr.done === true || !!(lr && lr.done);
          nr.step = lr ? lr.step : "";
          state.rec[ear] = nr;
        });
      }
      persist();
    } catch (e) {
      alert("対象牛を読み込めませんでした（電波・合言葉／アクセスキーを確認）。端末に残っている内容で続けます。\n" + e.message);
    }
    refreshView();
    scheduleSend(500);
  }

  function refreshView() {
    if (state.date && ![...$("#date").options].some((o) => o.value === state.date)) paintDateOptions([]);
    $("#date").value = state.date;
    if (scrCow.hidden) renderGrid();
    else if (!cowOf(state.ear)) showList();
    else if (document.activeElement && document.activeElement.tagName === "TEXTAREA") renderSync(); // 入力中は描き直さない
    else renderCow();
  }

  // ---------- 起動 ----------
  $("#date").addEventListener("change", () => loadDate($("#date").value)); // 選んだら自動で読み込む
  $("#onlyTodo").addEventListener("change", renderGrid);
  $("#toList").addEventListener("click", leaveToList);
  $("#prevCow").addEventListener("click", () => switchCow(-1));
  $("#nextCow").addEventListener("click", () => switchCow(1));
  $("#back").addEventListener("click", backward);
  $("#fwd").addEventListener("click", forward);

  window.addEventListener("online", () => sendAll(true));
  setInterval(() => { if (!DEMO && pendingDates().length) sendAll(true); }, 20000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") beaconFlush(); });
  window.addEventListener("pagehide", beaconFlush);

  (async () => {
    // 前回の続きから再開（16時間以内に触っていれば、同じ日・同じ牛・同じ画面へ）。
    // それ以外は、データが存在する最新の検診日を自動で読み込む。
    const ui = LS.get(UI_KEY);
    const resume = ui && ui.date && Date.now() - (ui.at || 0) < 16 * 3600 * 1000;
    let dates = [];
    try { dates = await fetchExamDates(); } catch (e) { lastError = e.message; }
    const all = paintDateOptions(dates);
    const d = resume && all.includes(ui.date) ? ui.date : all[0] || "";
    history.replaceState(null, "");
    if (d) await loadDate(d); else { refreshView(); renderSync(); }
    if (resume && d === ui.date && ui.ear && cowOf(ui.ear)) {
      openCow(ui.ear, ui.step);
      toast(`前回の続き：${ui.ear}`);
    } else showList();
  })();
})();
