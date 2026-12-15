/* AUDIT TRAIL v0.2 脚本プレイ検証
   実行: node test/verify.mjs （audit-trail/ から）
   (1)〜(5) は v0.1 の13件を v0.2 の仕様に合わせて引き継いだもの:
   - 「賢明な方針」は v0.2 では着眼点を読んで手口を回す適応方針を指す
     （v0.1 の固定シーケンスは固定パターンとして (10) で劣化を測る）。
   - 「監査を放置する方針」の脚本は v0.2 の学習（精査）で意見不表明が
     先行するため、信任が先に尽きるラインに組み替えた（BUILD-NOTES 参照）。 */
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const E = require("../engine.js");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log("PASS  " + name + (detail ? "  [" + detail + "]" : "")); }
  else { fail++; console.log("FAIL  " + name + (detail ? "  [" + detail + "]" : "")); }
}

/* ---------- ハーネス ---------- */
function playMoves(moves, seed) {
  const eng = E.createGame(seed);
  for (const mv of moves) {
    if (eng.state.status !== "running") break;
    E.stepQuarter(eng, mv[0], mv[1]);
  }
  return eng.state;
}
function tallyMoves(moves, n) {
  const c = {};
  for (let s = 1; s <= n; s++) {
    const st = playMoves(moves, s);
    const key = st.outcome === "victory" ? "VICTORY" : st.endReason;
    c[key] = (c[key] || 0) + 1;
  }
  return c;
}
function playPolicy(policy, seed, withEvents) {
  const eng = E.createGame(seed);
  let guard = 0;
  while (eng.state.status === "running" && guard++ < 60) {
    if (withEvents) {
      const ev = E.maybeStartEvent(eng);
      if (ev) { E.applyEventChoice(eng, policy.eventChoice(eng.state, ev)); continue; }
    }
    const mv = policy.move(eng.state);
    E.stepQuarter(eng, mv.card, mv.target);
  }
  return eng.state;
}
function tallyPolicy(policy, n, withEvents) {
  const c = {};
  for (let s = 1; s <= n; s++) {
    const st = playPolicy(policy, s, withEvents);
    const key = st.outcome === "victory" ? "VICTORY" : st.endReason;
    c[key] = (c[key] || 0) + 1;
  }
  return c;
}

/* 純粋な連打方針（v0.1 から引き継ぎ） */
const SEQ = {
  credit:  ["credit_shift", "credit_shift", "credit_shift", "credit_shift", "credit_shift", "hearing_exec", "hearing_exec", "hearing_exec"],
  capex:   ["capex_approve", "capex_approve", "capex_approve", "capex_approve", "capex_approve", "hearing_exec", "hearing_exec", "hearing_exec"]
};
function play(seq, seed) { return playMoves(seq.map((k) => [k, undefined]), seed); }
function stats(seq, n) {
  const c = {};
  for (let s = 1; s <= n; s++) {
    const st = play(seq, s);
    const key = st.outcome === "victory" ? "VICTORY" : st.endReason;
    c[key] = (c[key] || 0) + 1;
  }
  return c;
}

/* v0.1 の「賢明な方針」固定シーケンス（(10) の固定パターンとして使用） */
const SEQ_WISE_V01 = ["audit_brief", "hearing_exec", "capex_approve", "hearing_exec", "audit_brief", "hearing_exec", "capex_approve", "audit_brief"];
const fixedPolicy = {
  move(state) {
    const card = SEQ_WISE_V01[state.turn];
    let target;
    if (card === "capex_approve") target = "div_mfg";
    else if (card === "hearing_exec") target = E.hearingTarget(state);
    else if (card === "credit_shift") target = "div_sales";
    return { card, target };
  },
  eventChoice(state, ev) { return ev.choices[0].id; } // 説明会 / 受け入れる / 攻めの説明 で固定
};

/* 適応方針: 着眼点を読み、手口と対象を回す（前期間に使った種別と
   期間内の再使用を避け、着眼点を踏まない。終盤はサマリが無いので緩める） */
function divAvgWrath(state, id) {
  const ms = state.actors.filter((a) => a.factionId === id);
  return ms.reduce((s, a) => s + a.stats.wrath, 0) / ms.length;
}
function worstDivision(state) {
  let best = null, bestAvg = -1;
  for (const id of E.BUSINESS_DIVISIONS) {
    const avg = divAvgWrath(state, id);
    if (avg > bestAvg) { bestAvg = avg; best = id; }
  }
  return { id: best, avg: bestAvg };
}
function capexTarget(state) {
  if (state.accounts.inventory > 380) return "div_logistics";
  if (state.accounts.ar >= 520) return "div_sales";
  return "div_mfg";
}
const adaptivePolicy = {
  move(state) {
    const L = state.learning, focus = L.focus;
    const prev = L.summary ? L.summary.counts : {};
    const used = L.experience.cards;
    const late = state.turn >= 6;
    const left = (k) => state.cards[k] > 0;
    const banned = (k) => !left(k) || k === focus || (!late && ((prev[k] > 0) || (used[k] > 0)));
    const acc = state.accounts, worst = worstDivision(state);
    if (state.auditRisk >= 75 && left("audit_brief") && focus !== "audit_brief") return { card: "audit_brief" };
    if (acc.cash < 120 && left("credit_shift") && focus !== "credit_shift") return { card: "credit_shift", target: "div_mfg" };
    if (state.auditRisk >= 38 && !banned("audit_brief")) return { card: "audit_brief" };
    if (worst.avg >= 42 && !banned("hearing_exec")) return { card: "hearing_exec", target: worst.id };
    if (acc.cash >= 460 && !banned("capex_approve")) return { card: "capex_approve", target: capexTarget(state) };
    if (acc.operatingProfit < 150 && acc.cash >= 340 && !banned("capex_approve")) return { card: "capex_approve", target: capexTarget(state) };
    if (!banned("hearing_exec")) return { card: "hearing_exec", target: worst.id };
    if (!banned("audit_brief")) return { card: "audit_brief" };
    if (!banned("credit_shift")) return { card: "credit_shift", target: state.auditRisk >= 45 ? "div_mfg" : "div_sales" };
    if (!banned("capex_approve")) return { card: "capex_approve", target: capexTarget(state) };
    for (const k of E.CARD_ORDER) if (!banned(k)) return { card: k, target: k === "hearing_exec" ? worst.id : k === "capex_approve" ? capexTarget(state) : k === "credit_shift" ? "div_mfg" : undefined };
    for (const k of E.CARD_ORDER) if (left(k) && k !== focus) return { card: k, target: k === "hearing_exec" ? worst.id : k === "capex_approve" ? capexTarget(state) : k === "credit_shift" ? "div_mfg" : undefined };
    for (const k of E.CARD_ORDER) if (left(k)) return { card: k };
    return { card: "audit_brief" };
  },
  eventChoice(state, ev) {
    if (ev.turn === 3) return (state.auditRisk >= 40 || state.accounts.cash >= 350) ? "briefing" : "observe";
    if (ev.turn === 5) { const w = worstDivision(state); return (state.accounts.cash >= 420 || (w.avg >= 48 && state.accounts.cash >= 160)) ? "accept" : "pushthrough"; }
    if (ev.turn === 7) return state.accounts.operatingProfit >= 160 ? "aggressive" : "defensive";
    return ev.choices[0].id;
  }
};

/* (1) 賢明な方針（適応方針）で完走できる */
{
  const st = playPolicy(adaptivePolicy, 42, false);
  check("(1) 賢明な方針で完走", st.status === "finished" && st.outcome === "victory" && st.turn === 8,
    "turn=" + st.turn + " cash=" + st.accounts.cash + " audit=" + st.auditRisk + " trust=" + st.boardTrust);
  const c = tallyPolicy(adaptivePolicy, 200, false);
  console.log("  adaptive(no events) x200:", JSON.stringify(c));
  check("(1) 賢明な方針の勝率が高い（>=90%）", (c.VICTORY || 0) >= 180, "victory=" + (c.VICTORY || 0) + "/200");
}

/* (2) 敗北3条件がそれぞれ発火する */
{
  const cc = stats(SEQ.credit, 200);
  console.log("  credit x200:", JSON.stringify(cc));
  check("(2) 融資付け替え連打 → 意見不表明が発火", (cc.AUDIT_DISCLAIMER || 0) >= 1, "disclaimer=" + (cc.AUDIT_DISCLAIMER || 0) + "/200");

  const cx = stats(SEQ.capex, 200);
  console.log("  capex x200:", JSON.stringify(cx));
  check("(2) 無謀な設備投資連打 → 資金ショートが発火", (cx.INSOLVENCY || 0) >= 1, "insolvency=" + (cx.INSOLVENCY || 0) + "/200");

  /* 監査対応を後手に回し続け、信任が先に尽きるライン（v0.2 で組み替え） */
  const NEGLECT = [
    ["hearing_exec", "div_logistics"], ["credit_shift", "div_sales"],
    ["hearing_exec", "div_mfg"], ["credit_shift", "div_mfg"],
    ["hearing_exec", "div_logistics"], ["audit_brief", null],
    ["audit_brief", null], ["hearing_exec", "div_logistics"]
  ];
  const ng = tallyMoves(NEGLECT, 200);
  console.log("  neglect x200:", JSON.stringify(ng));
  check("(2) 監査を放置する方針 → 取締役解任が発火", (ng.BOARD_DISMISSAL || 0) >= 1, "dismissal=" + (ng.BOARD_DISMISSAL || 0) + "/200");
}

/* (3) シード再現性 */
{
  const a = playPolicy(adaptivePolicy, 123, false), b = playPolicy(adaptivePolicy, 123, false);
  check("(3) 同一シードで同一結果", JSON.stringify(a) === JSON.stringify(b),
    "cash=" + a.accounts.cash + " audit=" + a.auditRisk + " trust=" + a.boardTrust);
  const d = playPolicy(adaptivePolicy, 124, false);
  check("(3) 別シードでは乱数経路が変わりうる（ログ一致は要求しない）", d && d.turn >= 1);
}

/* (4) セーブ往復（保存→復元で状態一致、復元後も続行できる） */
{
  const eng = E.createGame(7);
  E.stepQuarter(eng, "hearing_exec");
  E.stepQuarter(eng, "capex_approve");
  E.stepQuarter(eng, "audit_brief");
  const saved = JSON.stringify(eng.state);
  const restored = JSON.parse(saved);
  check("(4) 保存→復元で状態一致", JSON.stringify(restored) === saved, "turn=" + restored.turn);
  const eng2 = { state: restored, rng: () => 0.5 };
  eng.rng = () => 0.5;
  E.stepQuarter(eng, "hearing_exec");
  E.stepQuarter(eng2, "hearing_exec");
  check("(4) 復元後に四半期を進められる", restored.turn === 4 && restored.status === "running", "turn=" + restored.turn);
  check("(4) 復元後の進行が元と一致する", JSON.stringify(restored) === JSON.stringify(eng.state),
    "cash=" + restored.accounts.cash + " audit=" + restored.auditRisk);
}

/* カード残数管理：使い切った種は実行できない */
{
  const eng = E.createGame(() => 0.5);
  for (let i = 0; i < 5; i++) E.stepQuarter(eng, "audit_brief");
  const turnAfter5 = eng.state.turn;
  E.stepQuarter(eng, "audit_brief"); // 6枚目は無い
  check("カード残数: 使い切った種は実行できない", eng.state.turn === turnAfter5 && eng.state.cards.audit_brief === 0,
    "turn=" + eng.state.turn);
}

/* (6) 学習システム */
{
  // 経験の蓄積（種別・対象・結果帯が四半期ごとに記録される）
  const eng = E.createGame(() => 0.5);
  E.stepQuarter(eng, "audit_brief");
  const exp1 = eng.state.learning.experience;
  check("(6) 経験が四半期ごとに蓄積される",
    exp1.cards.audit_brief === 1 && exp1.targets.ext_audit === 1 && exp1.order.length === 1 &&
    Object.values(exp1.profitBands).reduce((a, b) => a + b, 0) === 1 &&
    Object.values(exp1.riskBands).reduce((a, b) => a + b, 0) === 1,
    JSON.stringify(exp1.cards));

  // 集中使用 → Q2 サマリで着眼点、経験はローテート（消去）されサマリだけ残る
  E.stepQuarter(eng, "audit_brief");
  const L2 = eng.state.learning;
  check("(6) Q2 終了時にサマリが作られ集中使用が着眼点になる",
    L2.summary && L2.summary.turn === 2 && L2.focus === "audit_brief" && L2.summary.counts.audit_brief === 2,
    "focus=" + L2.focus);
  check("(6) ローテートで生の経験が消え、サマリだけが残る",
    Object.keys(L2.experience.cards).length === 0 && L2.experience.order.length === 0 && !!L2.summary);

  // 着眼点の減衰（監査説明: リスク低減 -12 → -6、深掘り +6 が相殺分として別途入る）
  const gA = E.createGame(() => 0.5); gA.state.auditRisk = 50;
  E.applyCardEffect(gA.state, "audit_brief", null);
  const gB = E.createGame(() => 0.5); gB.state.auditRisk = 50; gB.state.learning.focus = "audit_brief"; gB.state.learning.focusLevel = 1;
  E.applyCardEffect(gB.state, "audit_brief", null);
  check("(6) 着眼点の種別は減衰する（監査説明 -12 → -6＋深掘り+6）",
    gA.state.auditRisk === 38 && gB.state.auditRisk === 50,
    "plain=" + gA.state.auditRisk + " focused=" + gB.state.auditRisk);

  // 次回サマリで着眼点が外れる（解除）
  E.stepQuarter(eng, "hearing_exec", "div_mfg");
  E.stepQuarter(eng, "capex_approve", "div_mfg");
  check("(6) 手口を変えれば次回サマリで着眼点が外れる",
    eng.state.learning.focus === null && eng.state.learning.summary.turn === 4,
    "focus=" + eng.state.learning.focus);

  // 均等な使用 → 着眼点なし
  const gE = E.createGame(() => 0.5);
  E.stepQuarter(gE, "audit_brief");
  E.stepQuarter(gE, "hearing_exec", "div_mfg");
  check("(6) 均等な使用では着眼点なし", gE.state.learning.focus === null && gE.state.learning.summary.focus === null);

  // 固定 cadence（前期間と今期間の両方に現れた種別）→ 着眼点
  E.stepQuarter(gE, "hearing_exec", "div_sales");
  E.stepQuarter(gE, "capex_approve", "div_mfg");
  check("(6) 固定 cadence が着眼点になる",
    gE.state.learning.focus === "hearing_exec" && gE.state.learning.summary.turn === 4,
    "focus=" + gE.state.learning.focus);

  // サマリは Q2/Q4/Q6 の各終了時に作られる
  const gR = E.createGame(() => 0.5);
  const rot = [["audit_brief", null], ["capex_approve", "div_mfg"], ["hearing_exec", "div_mfg"], ["credit_shift", "div_mfg"], ["capex_approve", "div_mfg"], ["audit_brief", null]];
  const summaryTurns = [];
  for (const mv of rot) { E.stepQuarter(gR, mv[0], mv[1]); if (gR.state.learning.summary) summaryTurns.push(gR.state.learning.summary.turn); }
  check("(6) サマリは Q2/Q4/Q6 終了時に作られる",
    summaryTurns.join(",") === "2,2,4,4,6", summaryTurns.join(","));
}

/* (7) 対象部門選択：カード×部門の効果が文書どおりの数値で適用される */
{
  function fresh() { return E.createGame(() => 0.5).state; }
  function actor(st, id) { return st.actors.find((a) => a.id === id); }

  let st = fresh(); E.applyCardEffect(st, "capex_approve", "div_mfg");
  check("(7) 設備投資→製造: 現預金-280/営業利益+35/棚卸-25",
    st.accounts.cash === 920 && st.accounts.operatingProfit === 175 && st.accounts.inventory === 335,
    "cash=" + st.accounts.cash + " op=" + st.accounts.operatingProfit + " inv=" + st.accounts.inventory);

  st = fresh(); E.applyCardEffect(st, "capex_approve", "div_sales");
  check("(7) 設備投資→商事: 売掛140を9割現金化/営業利益+12",
    st.accounts.ar === 280 && st.accounts.cash === 1046 && st.accounts.operatingProfit === 152,
    "ar=" + st.accounts.ar + " cash=" + st.accounts.cash + " op=" + st.accounts.operatingProfit);

  st = fresh(); E.applyCardEffect(st, "capex_approve", "div_logistics");
  check("(7) 設備投資→物流: 棚卸-90/営業利益+20",
    st.accounts.inventory === 270 && st.accounts.operatingProfit === 160 && st.accounts.cash === 920,
    "inv=" + st.accounts.inventory + " op=" + st.accounts.operatingProfit);

  st = fresh(); st.learning.focus = "capex_approve"; st.learning.focusLevel = 1;
  E.applyCardEffect(st, "capex_approve", "div_mfg");
  check("(7) 設備投資（着眼点）→製造: 営業利益+18に減衰",
    st.accounts.operatingProfit === 158, "op=" + st.accounts.operatingProfit);

  st = fresh(); E.applyCardEffect(st, "credit_shift", "div_sales");
  check("(7) 融資→商事: 現預金+220/負債+200/リスク+10/信任-2",
    st.accounts.cash === 1420 && st.accounts.debt === 1000 && st.auditRisk === 25 && st.boardTrust === 63,
    "cash=" + st.accounts.cash + " debt=" + st.accounts.debt + " risk=" + st.auditRisk + " trust=" + st.boardTrust);

  st = fresh(); E.applyCardEffect(st, "credit_shift", "div_mfg");
  check("(7) 融資→製造: 現預金+200/負債+180/リスク+6/信任-2",
    st.accounts.cash === 1400 && st.accounts.debt === 980 && st.auditRisk === 21 && st.boardTrust === 63,
    "cash=" + st.accounts.cash + " debt=" + st.accounts.debt + " risk=" + st.auditRisk);

  st = fresh(); E.applyCardEffect(st, "credit_shift", "div_logistics");
  check("(7) 融資→物流: 現預金+180/負債+160/リスク+8/信任不変",
    st.accounts.cash === 1380 && st.accounts.debt === 960 && st.auditRisk === 23 && st.boardTrust === 65,
    "cash=" + st.accounts.cash + " debt=" + st.accounts.debt + " risk=" + st.auditRisk + " trust=" + st.boardTrust);

  st = fresh(); st.learning.focus = "credit_shift"; st.learning.focusLevel = 1;
  E.applyCardEffect(st, "credit_shift", "div_sales");
  check("(7) 融資（着眼点）→商事: リスク+10+4（減衰）+6（深掘り）",
    st.auditRisk === 35, "risk=" + st.auditRisk);

  st = fresh(); E.applyCardEffect(st, "hearing_exec", "div_sales");
  check("(7) ヒアリング→商事: 売掛回収23/飯田の反発-7",
    st.accounts.ar === 397 && st.accounts.cash === 1223 &&
    actor(st, "iida").stats.wrath === 33 && actor(st, "iida").stats.respect === 55 && actor(st, "iida").stats.ambition === 61 &&
    actor(st, "morimoto").stats.wrath === 25,
    "ar=" + st.accounts.ar + " iida wrath=" + actor(st, "iida").stats.wrath);

  st = fresh(); E.applyCardEffect(st, "hearing_exec", "div_mfg");
  check("(7) ヒアリング→製造: 売掛回収14/小川の反発-7",
    st.accounts.ar === 406 && actor(st, "ogawa").stats.wrath === 43,
    "ar=" + st.accounts.ar + " ogawa wrath=" + actor(st, "ogawa").stats.wrath);

  st = fresh(); E.applyCardEffect(st, "hearing_exec", "div_logistics");
  check("(7) ヒアリング→物流: 売掛回収9/片岡の反発-7",
    st.accounts.ar === 411 && actor(st, "kataoka").stats.wrath === 48,
    "ar=" + st.accounts.ar + " kataoka wrath=" + actor(st, "kataoka").stats.wrath);

  st = fresh(); st.learning.focus = "hearing_exec"; st.learning.focusLevel = 1;
  E.applyCardEffect(st, "hearing_exec", "div_sales");
  check("(7) ヒアリング（着眼点）: 鎮静が反発-3に減衰し深掘り+6",
    actor(st, "iida").stats.wrath === 37 && st.auditRisk === 21,
    "iida wrath=" + actor(st, "iida").stats.wrath + " risk=" + st.auditRisk);
}

/* (8) 四半期イベント */
{
  function atTurn(turn) { // イベント直前の状態を作る（イベントは介在させない）
    const eng = E.createGame(() => 0.5);
    const fillers = [["hearing_exec", "div_mfg"], ["capex_approve", "div_mfg"], ["audit_brief", null], ["hearing_exec", "div_sales"], ["capex_approve", "div_mfg"], ["hearing_exec", "div_mfg"]];
    while (eng.state.turn < turn - 1 && eng.state.status === "running") {
      const mv = fillers[eng.state.turn];
      E.stepQuarter(eng, mv[0], mv[1]);
    }
    return eng;
  }
  function actor(st, id) { return st.actors.find((a) => a.id === id); }

  // Q3: 発火は1回だけ、選択待ちの間は四半期が進まない
  let eng = atTurn(3);
  const def3 = E.maybeStartEvent(eng);
  check("(8) Q3 開始時にイベントが発火する", !!def3 && def3.turn === 3 && eng.state.pendingEvent === 3);
  const again = E.maybeStartEvent(eng);
  E.stepQuarter(eng, "audit_brief");
  check("(8) 選択待ちの間は四半期が進まず、再発火もしない",
    again === def3 && eng.state.turn === 2 && eng.state.pendingEvent === 3);
  let before = JSON.parse(JSON.stringify(eng.state));
  E.applyEventChoice(eng, "briefing");
  check("(8) Q3「説明会を開く」: 現預金-40/信任+3",
    eng.state.accounts.cash === before.accounts.cash - 40 && eng.state.boardTrust === before.boardTrust + 3 &&
    eng.state.pendingEvent === null && eng.state.events.fired.join(",") === "3",
    "cash " + before.accounts.cash + "->" + eng.state.accounts.cash);
  check("(8) 解決後は同じイベントが再発火しない", E.maybeStartEvent(eng) === null);

  eng = atTurn(3); E.maybeStartEvent(eng);
  before = JSON.parse(JSON.stringify(eng.state));
  E.applyEventChoice(eng, "observe");
  check("(8) Q3「静観する」: 監査リスク+8", eng.state.auditRisk === before.auditRisk + 8, "risk=" + eng.state.auditRisk);

  // Q5: 団体交渉
  eng = atTurn(5); E.maybeStartEvent(eng);
  before = JSON.parse(JSON.stringify(eng.state));
  E.applyEventChoice(eng, "accept");
  check("(8) Q5「要求を受け入れる」: 現預金-120/事業部門の不満-12/信任+2、外部監査は不変",
    eng.state.accounts.cash === before.accounts.cash - 120 && eng.state.boardTrust === before.boardTrust + 2 &&
    actor(eng.state, "takanashi").stats.wrath === actor(before, "takanashi").stats.wrath - 12 &&
    actor(eng.state, "enomoto").stats.wrath === actor(before, "enomoto").stats.wrath,
    "cash " + before.accounts.cash + "->" + eng.state.accounts.cash);
  eng = atTurn(5); E.maybeStartEvent(eng);
  before = JSON.parse(JSON.stringify(eng.state));
  E.applyEventChoice(eng, "pushthrough");
  check("(8) Q5「押し切る」: 事業部門の不満+10/監査リスク+6",
    actor(eng.state, "kataoka").stats.wrath === actor(before, "kataoka").stats.wrath + 10 &&
    eng.state.auditRisk === before.auditRisk + 6, "risk=" + eng.state.auditRisk);

  // Q7: 決算説明会（条件分岐）
  eng = atTurn(7); E.maybeStartEvent(eng);
  eng.state.accounts.operatingProfit = 160;
  before = JSON.parse(JSON.stringify(eng.state));
  E.applyEventChoice(eng, "aggressive");
  check("(8) Q7「攻めの説明」営業利益160以上: 信任+6", eng.state.boardTrust === before.boardTrust + 6, "trust=" + eng.state.boardTrust);
  eng = atTurn(7); E.maybeStartEvent(eng);
  eng.state.accounts.operatingProfit = 150;
  before = JSON.parse(JSON.stringify(eng.state));
  E.applyEventChoice(eng, "aggressive");
  check("(8) Q7「攻めの説明」営業利益160未満: 信任-4", eng.state.boardTrust === before.boardTrust - 4, "trust=" + eng.state.boardTrust);
  eng = atTurn(7); E.maybeStartEvent(eng);
  before = JSON.parse(JSON.stringify(eng.state));
  E.applyEventChoice(eng, "defensive");
  check("(8) Q7「守りの説明」: 信任+2/監査リスク+4",
    eng.state.boardTrust === before.boardTrust + 2 && eng.state.auditRisk === before.auditRisk + 4);

  // セーブ→復元（イベント選択待ちのまま）でも再発火しない
  eng = atTurn(3); E.maybeStartEvent(eng);
  const restored = E.normalizeState(JSON.parse(JSON.stringify(eng.state)));
  const engR = { state: restored, rng: () => 0.5 };
  const defR = E.maybeStartEvent(engR);
  check("(8) 選択待ちのまま復元してもイベントは継続し二重発火しない",
    !!defR && defR.turn === 3 && restored.pendingEvent === 3 && restored.events.fired.length === 0);
  E.applyEventChoice(engR, "observe");
  check("(8) 復元後に選択を適用できる", restored.pendingEvent === null && restored.events.fired.join(",") === "3");

  // フルゲームでイベントは Q3/Q5/Q7 に各1回だけ発火する
  {
    const engF = E.createGame(11);
    const firedAt = [];
    let guard = 0;
    while (engF.state.status === "running" && guard++ < 60) {
      const ev = E.maybeStartEvent(engF);
      if (ev) { firedAt.push(ev.turn); E.applyEventChoice(engF, ev.choices[0].id); continue; }
      const mv = adaptivePolicy.move(engF.state);
      E.stepQuarter(engF, mv.card, mv.target);
    }
    check("(8) フルゲームでイベントは Q3/Q5/Q7 に各1回だけ発火する",
      firedAt.join(",") === "3,5,7", firedAt.join(","));
  }
}

/* (9) セーブ往復（新フィールド込み）と v0.1 セーブの移行 */
{
  const eng = E.createGame(21);
  let guard = 0;
  while (eng.state.turn < 4 && eng.state.status === "running" && guard++ < 20) {
    const ev = E.maybeStartEvent(eng);
    if (ev) { E.applyEventChoice(eng, ev.choices[0].id); continue; }
    const mv = adaptivePolicy.move(eng.state);
    E.stepQuarter(eng, mv.card, mv.target);
  }
  const saved = JSON.stringify(eng.state);
  const restored = JSON.parse(saved);
  check("(9) 新フィールド込みで保存→復元が一致する",
    JSON.stringify(restored) === saved && !!restored.learning && !!restored.events && restored.pendingEvent === null,
    "turn=" + restored.turn + " focus=" + restored.learning.focus);
  const eng2 = { state: restored, rng: () => 0.5 };
  eng.rng = () => 0.5;
  const mvA = adaptivePolicy.move(eng.state), mvB = adaptivePolicy.move(restored);
  E.stepQuarter(eng, mvA.card, mvA.target);
  E.stepQuarter(eng2, mvB.card, mvB.target);
  check("(9) 復元後の進行が元と一致する", JSON.stringify(restored) === JSON.stringify(eng.state), "turn=" + restored.turn);

  // v0.1 形状（learning / events / pendingEvent 欠落）→ 既定値で補って読み込める
  const old = JSON.parse(saved);
  delete old.learning; delete old.events; delete old.pendingEvent; old.version = "0.1";
  old.turn = 5;
  const mig = E.normalizeState(JSON.parse(JSON.stringify(old)));
  check("(9) v0.1 セーブは既定値で補われ、過ぎたイベントは発火済み扱いになる",
    !!mig.learning && mig.learning.focus === null && mig.events.fired.join(",") === "3,5" && mig.pendingEvent === null,
    "fired=" + mig.events.fired.join(","));
  const engM = { state: mig, rng: () => 0.5 };
  E.stepQuarter(engM, "hearing_exec", "div_mfg");
  check("(9) 移行したセーブで四半期を進められる", mig.turn === 6 && mig.status === "running", "turn=" + mig.turn);
}

/* (10) 固定パターンの劣化 vs 適応方針（イベント込みのフルゲーム、200プレイ） */
{
  const cf = tallyPolicy(fixedPolicy, 200, true);
  console.log("  fixed(v0.1 wise, events) x200:", JSON.stringify(cf));
  check("(10) 固定パターンは劣化する（勝率 <= 70%）", (cf.VICTORY || 0) <= 140, "victory=" + (cf.VICTORY || 0) + "/200");
  const ca = tallyPolicy(adaptivePolicy, 200, true);
  console.log("  adaptive(events) x200:", JSON.stringify(ca));
  check("(10) 適応方針は勝率 >= 80% を保つ", (ca.VICTORY || 0) >= 160, "victory=" + (ca.VICTORY || 0) + "/200");
}

/* (5) 構文チェックと参照ファイル存在確認 */
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "audit-verify-"));
  let syntaxOk = true, syntaxDetail = "";
  try {
    execFileSync(process.execPath, ["--check", path.join(ROOT, "engine.js")], { stdio: "pipe" });
    execFileSync(process.execPath, ["--check", path.join(ROOT, "nono-sfx.js")], { stdio: "pipe" });
    const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    inline.forEach((code, i) => {
      const f = path.join(tmp, "inline" + i + ".js");
      fs.writeFileSync(f, code);
      execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
    });
    syntaxDetail = "engine.js / nono-sfx.js / inline x" + inline.length;
  } catch (e) { syntaxOk = false; syntaxDetail = String(e.stderr || e.message); }
  check("(5) 構文チェック合格", syntaxOk, syntaxDetail);

  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const refs = new Set();
  for (const m of html.matchAll(/(?:src|href)="([^"#]+)"/g)) refs.add(m[1]);
  for (const m of html.matchAll(/url\("([^"]+)"\)/g)) refs.add(m[1]);
  refs.add("engine.js"); refs.add("nono-sfx.js");
  const sfx = [...html.matchAll(/"([a-z_0-9]+\.mp3)"/g)].map((m) => "assets/sfx/" + m[1]);
  sfx.forEach((r) => refs.add(r));
  for (const t of [3, 5, 7]) refs.add("assets/" + E.EVENTS[t].image); // イベント画像は JS から動的に参照される
  const missing = [...refs].filter((r) => !/^https?:/.test(r) && !fs.existsSync(path.join(ROOT, r)));
  check("(5) 参照ファイル全件存在", missing.length === 0,
    missing.length ? "missing=" + missing.join(",") : "refs=" + refs.size);
}

// --- UI wiring regression: picker must capture the card key before closePicker() nulls it ---
{
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const iCapture = html.indexOf("const key = pickerCard;");
  const iClose = html.indexOf("closePicker();", iCapture);
  const iPlay = html.indexOf("playCard(key, div);", iCapture);
  check("UI配線: ピッカーは閉じる前にカードキーを保持し、そのキーで実行する", iCapture >= 0 && iClose > iCapture && iPlay > iClose);
}

console.log("\n=== " + pass + " passed, " + fail + " failed ===");
process.exit(fail ? 1 : 0);
