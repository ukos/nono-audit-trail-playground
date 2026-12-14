/* AUDIT TRAIL ― SYNDICATE LEDGER: engine.js (v0.1)
方式B（独自計算、ユーザー決定 2026-12-14・3本共通）：socialCore.js は使わない。
感情5軸は 0〜100 整数のまま、本作専用モジュールで計算する。
数値の出典と「実装側の調整」は BUILD-NOTES.md を参照。
- 人物・部門・勘定・初期指標・勝敗条件: 企画書 six-titles-design-data-2026-12-14.md 第2節
- カード効果・四半期締めの基本式: 試作 syndicate_ledger_prototype.js
  （土台として coalition_prototype.js の clampStat / applyFactionDelta /
    computeRebellionRisk / createTurnEngine の数値を含む）
ブラウザ (window.SyndicateEngine) と Node (module.exports) の両対応。 */
(function (global) {
"use strict";

var SAVE_KEY = "syndicate_ledger_save_v1";
var VERSION = "0.1";

/* ---------- 試作 (coalition_prototype.js) 由来の基本関数 ---------- */
function clampStat(v, min, max) {
  min = min === undefined ? 0 : min;
  max = max === undefined ? 100 : max;
  return Math.max(min, Math.min(max, Math.round(Number.isFinite(v) ? v : min)));
}

var STAT_KEYS = ["wrath", "fear", "respect", "loyalty", "ambition"];

function applyActorDelta(actor, delta) {
  delta = delta || {};
  for (var i = 0; i < STAT_KEYS.length; i++) {
    var key = STAT_KEYS[i];
    if (typeof delta[key] === "number") actor.stats[key] = clampStat(actor.stats[key] + delta[key]);
  }
}

function applyFactionDelta(actors, factionId, delta) {
  for (var i = 0; i < actors.length; i++) {
    if (actors[i].factionId === factionId) applyActorDelta(actors[i], delta);
  }
}

function computeRebellionRisk(actor, extraWeight) {
  extraWeight = extraWeight || 0;
  var s = actor.stats;
  var raw =
    0.25 +
    (s.ambition / 100) * 0.28 +
    (s.wrath / 100) * 0.25 -
    (s.loyalty / 100) * 0.22 -
    (s.respect / 100) * 0.12 +
    (s.fear / 100) * 0.04 +
    extraWeight;
  return Math.max(0.05, Math.min(0.9, Number(raw.toFixed(3))));
}

/* ---------- シード付き乱数（mulberry32） ---------- */
function createSeededRng(seed) {
  var a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- データ（企画書第2節） ---------- */
var DIVISIONS = [
  { id: "div_mfg", name: "第一製造子会社" },
  { id: "div_sales", name: "広域商事部門" },
  { id: "div_logistics", name: "物流・在庫会社" },
  { id: "ext_audit", name: "外部監査・労組連絡" }
];

var ACTORS = [
  { id: "takanashi", name: "高梨 勝", role: "社長", factionId: "div_mfg", stats: { wrath: 35, fear: 30, respect: 50, loyalty: 60, ambition: 70 } },
  { id: "ogawa", name: "小川 智子", role: "工場長", factionId: "div_mfg", stats: { wrath: 50, fear: 45, respect: 55, loyalty: 65, ambition: 30 } },
  { id: "hirai", name: "平井 駿", role: "原価管理", factionId: "div_mfg", stats: { wrath: 30, fear: 50, respect: 60, loyalty: 55, ambition: 45 } },
  { id: "morimoto", name: "森本 圭介", role: "本部長", factionId: "div_sales", stats: { wrath: 25, fear: 25, respect: 55, loyalty: 50, ambition: 80 } },
  { id: "iida", name: "飯田 奈々", role: "大口営業", factionId: "div_sales", stats: { wrath: 40, fear: 35, respect: 50, loyalty: 55, ambition: 65 } },
  { id: "sudo", name: "須藤 亮", role: "与信担当", factionId: "div_sales", stats: { wrath: 30, fear: 60, respect: 65, loyalty: 60, ambition: 35 } },
  { id: "nishimura", name: "西村 浩", role: "社長", factionId: "div_logistics", stats: { wrath: 45, fear: 40, respect: 50, loyalty: 65, ambition: 50 } },
  { id: "kataoka", name: "片岡 美穂", role: "倉庫統括", factionId: "div_logistics", stats: { wrath: 55, fear: 50, respect: 50, loyalty: 60, ambition: 30 } },
  { id: "yoshioka", name: "吉岡 達也", role: "配車責任", factionId: "div_logistics", stats: { wrath: 40, fear: 45, respect: 45, loyalty: 55, ambition: 40 } },
  { id: "enomoto", name: "榎本 誠", role: "主任会計士", factionId: "ext_audit", stats: { wrath: 20, fear: 20, respect: 75, loyalty: 40, ambition: 30 } },
  { id: "harada", name: "原田 栞", role: "監査補佐", factionId: "ext_audit", stats: { wrath: 25, fear: 35, respect: 70, loyalty: 45, ambition: 40 } },
  { id: "matsuo", name: "松尾 健一", role: "労組書記長", factionId: "ext_audit", stats: { wrath: 55, fear: 30, respect: 55, loyalty: 35, ambition: 50 } }
];

/* 稟議カード4種×5枚＝20枚。iconIndex はアイコンシート（4種横並び）の位置。
   数値は試作どおりを基本とし、調整分は ADJUST のコメントと BUILD-NOTES に明記。 */
var CARDS = {
  capex_approve: { id: "capex_approve", label: "設備投資承認", iconIndex: 0, count: 5, target: "div_mfg",
    desc: "現預金-280／営業利益+35／製造の協調+6・反発-4" },
  credit_shift: { id: "credit_shift", label: "融資枠付け替え", iconIndex: 1, count: 5, target: "div_sales",
    desc: "現預金+220／負債+200／監査リスク+10・信任-2" },
  hearing_exec: { id: "hearing_exec", label: "部門長ヒアリング", iconIndex: 2, count: 5, target: null,
    desc: "売掛金を最大45回収／対象部門の反発-7・納得+5・野心-4" },
  audit_brief: { id: "audit_brief", label: "監査事前説明", iconIndex: 3, count: 5, target: "ext_audit",
    desc: "監査リスク-12／信任+4／監査側の納得+6・警戒-3" }
};
var CARD_ORDER = ["capex_approve", "credit_shift", "hearing_exec", "audit_brief"];

/* 実装側の調整値（試作との差分。理由は BUILD-NOTES.md「実装側の調整」） */
var ADJUST = {
  capexCashCost: 280,   // 試作 160
  creditAuditRisk: 10,  // 試作 +4
  fixedQuarterCost: 120, // 試作 0（四半期固定費として新規）
  lowProfitTrust: -5,   // 試作 -2（営業利益150未満の四半期）
  riskTrustThreshold: 45, // 試作 60
  riskTrustPenalty: -7  // 試作 -5
};

function deepClone(o) { return JSON.parse(JSON.stringify(o)); }

function divisionName(id) {
  for (var i = 0; i < DIVISIONS.length; i++) if (DIVISIONS[i].id === id) return DIVISIONS[i].name;
  return id;
}

/* ヒアリングの自動対象：外部監査を除く部門のうち wrath 平均が最も高い部門 */
function hearingTarget(state) {
  var best = null, bestAvg = -1;
  for (var d = 0; d < DIVISIONS.length; d++) {
    var id = DIVISIONS[d].id;
    if (id === "ext_audit") continue;
    var sum = 0, n = 0;
    for (var i = 0; i < state.actors.length; i++) {
      if (state.actors[i].factionId === id) { sum += state.actors[i].stats.wrath; n++; }
    }
    var avg = n ? sum / n : 0;
    if (avg > bestAvg) { bestAvg = avg; best = id; }
  }
  return best;
}

function createGame(seedOrRng) {
  var rng;
  if (typeof seedOrRng === "function") rng = seedOrRng;
  else if (typeof seedOrRng === "number") rng = createSeededRng(seedOrRng);
  else rng = Math.random;

  var cards = {};
  CARD_ORDER.forEach(function (k) { cards[k] = CARDS[k].count; });

  var state = {
    appId: "syndicate_ledger",
    saveKey: SAVE_KEY,
    version: VERSION,
    turn: 0, // 完了した四半期数
    maxTurns: 8,
    status: "running", // running | finished
    outcome: null, // victory | defeat
    endReason: null, // FISCAL_TWO_YEARS_COMPLETED | INSOLVENCY | AUDIT_DISCLAIMER | BOARD_DISMISSAL
    actors: deepClone(ACTORS),
    accounts: { cash: 1200, ar: 420, inventory: 360, ap: 280, debt: 800, operatingProfit: 140 },
    auditRisk: 15,
    boardTrust: 65,
    cards: cards,
    logs: ["第1期が始まった。8四半期、帳簿と監査を乗り切る。"]
  };
  return { state: state, rng: rng };
}

function quarterLabel(turn) { // turn は 1始まりの四半期番号
  var year = Math.ceil(turn / 4);
  var q = ((turn - 1) % 4) + 1;
  return "第" + year + "期 Q" + q + (turn % 4 === 0 ? "・本決算" : "");
}

/* 1四半期進める。cardKey は CARDS のキー、factionId は対象部門の上書き（任意）。 */
function stepQuarter(engine, cardKey, factionId) {
  var state = engine.state;
  if (state.status !== "running") return state;
  var card = CARDS[cardKey];
  if (!card || !(state.cards[cardKey] > 0)) return state; // 使い切った種・不正な種は実行しない
  var rng = engine.rng || Math.random;
  var acc = state.accounts;

  state.turn += 1;
  state.cards[cardKey] -= 1;
  var isYearEnd = state.turn % 4 === 0;
  state.logs.push("[" + quarterLabel(state.turn) + "] 試算表確定フェーズ開始");

  /* --- 稟議カードの実行（試作 onAction） --- */
  if (cardKey === "capex_approve") {
    var t1 = factionId || card.target;
    acc.cash -= ADJUST.capexCashCost;
    acc.inventory = Math.max(0, acc.inventory - 25);
    acc.operatingProfit += 35;
    applyFactionDelta(state.actors, t1, { loyalty: 6, wrath: -4 });
    state.logs.push("　稟議[設備投資承認] → " + divisionName(t1) + "（現預金-" + ADJUST.capexCashCost + " / 営業利益+35）");
  } else if (cardKey === "credit_shift") {
    var t2 = factionId || card.target;
    acc.cash += 220;
    acc.debt += 200;
    state.auditRisk = clampStat(state.auditRisk + ADJUST.creditAuditRisk);
    state.boardTrust = clampStat(state.boardTrust - 2);
    applyFactionDelta(state.actors, t2, { fear: -5 });
    state.logs.push("　稟議[融資枠付け替え] → 現預金+220 / 負債+200 / 監査リスク+" + ADJUST.creditAuditRisk + " / 信任-2");
  } else if (cardKey === "hearing_exec") {
    var t3 = factionId || hearingTarget(state);
    var collected = Math.min(acc.ar, 45);
    acc.ar -= collected;
    acc.cash += collected;
    applyFactionDelta(state.actors, t3, { wrath: -7, respect: 5, ambition: -4 });
    state.logs.push("　稟議[部門長ヒアリング] → " + divisionName(t3) + "（売掛回収+" + collected + " / 反発-7）");
  } else if (cardKey === "audit_brief") {
    state.auditRisk = clampStat(state.auditRisk - 12);
    state.boardTrust = clampStat(state.boardTrust + 4);
    applyFactionDelta(state.actors, "ext_audit", { respect: 6, fear: -3 });
    state.logs.push("　稟議[監査事前説明] → 監査リスク-12 / 取締役会信任+4");
  }

  /* --- 四半期締め（試作 onTurnEnd ＋ 調整） --- */
  var interest = Math.round(acc.debt * 0.03);
  var cashIn = Math.round(acc.operatingProfit * 0.65);
  acc.ar += acc.operatingProfit - cashIn;
  acc.cash += cashIn - interest - ADJUST.fixedQuarterCost;
  acc.ap = Math.max(120, acc.ap + Math.round((rng() - 0.5) * 30));

  var opActors = state.actors.filter(function (a) { return a.factionId !== "ext_audit"; });
  var avgRisk = opActors.reduce(function (sum, a) { return sum + computeRebellionRisk(a); }, 0) / Math.max(1, opActors.length);
  var rawAuditDelta = avgRisk * 18 + (acc.inventory > 380 ? 4 : 0) + (rng() - 0.35) * 4;
  var auditDelta = Math.round(rawAuditDelta * (isYearEnd ? 1.4 : 1.0));
  state.auditRisk = clampStat(state.auditRisk + auditDelta);

  var trustDelta = acc.operatingProfit >= 150 ? 2 : ADJUST.lowProfitTrust;
  var riskPenalty = state.auditRisk >= ADJUST.riskTrustThreshold ? ADJUST.riskTrustPenalty : 0;
  state.boardTrust = clampStat(state.boardTrust + trustDelta + riskPenalty);

  state.logs.push("　四半期締め: 現預金=" + acc.cash + " / 負債=" + acc.debt + " / 監査リスク=" + state.auditRisk + " / 信任=" + state.boardTrust);

  /* --- 勝敗判定（企画書どおり。判定順は試作どおり） --- */
  if (acc.cash < 0) {
    state.status = "finished"; state.outcome = "defeat"; state.endReason = "INSOLVENCY";
    state.logs.push("資金ショート。現預金が底を突いた。");
  } else if (state.auditRisk >= 100) {
    state.status = "finished"; state.outcome = "defeat"; state.endReason = "AUDIT_DISCLAIMER";
    state.logs.push("監査人が意見不表明を出した。");
  } else if (state.boardTrust <= 0) {
    state.status = "finished"; state.outcome = "defeat"; state.endReason = "BOARD_DISMISSAL";
    state.logs.push("取締役会の信任を失い、解任された。");
  } else if (state.turn >= state.maxTurns) {
    state.status = "finished"; state.outcome = "victory"; state.endReason = "FISCAL_TWO_YEARS_COMPLETED";
    state.logs.push("8四半期を完走した。2期分の帳簿が閉じた。");
  }
  return state;
}

function outcomeLabel(state) {
  if (state.outcome === "victory") return "8四半期完走";
  switch (state.endReason) {
    case "INSOLVENCY": return "資金ショート";
    case "AUDIT_DISCLAIMER": return "意見不表明";
    case "BOARD_DISMISSAL": return "取締役解任";
    default: return "";
  }
}

function outcomeDetail(state) {
  var a = state.accounts;
  var base = "最終四半期 " + state.turn + "/8、現預金 " + a.cash + "、監査リスク " + state.auditRisk + "、取締役会信任 " + state.boardTrust + "。";
  if (state.outcome === "victory") return base + "資金・監査・信任のいずれも破綻せず、2期分を完走しました。";
  switch (state.endReason) {
    case "INSOLVENCY": return base + "現預金がマイナスとなり、資金ショートで敗北しました。";
    case "AUDIT_DISCLAIMER": return base + "監査リスクが100に達し、意見不表明で敗北しました。";
    case "BOARD_DISMISSAL": return base + "取締役会信任が0となり、解任で敗北しました。";
    default: return base;
  }
}

var api = {
  SAVE_KEY: SAVE_KEY,
  VERSION: VERSION,
  DIVISIONS: DIVISIONS,
  ACTORS: ACTORS,
  CARDS: CARDS,
  CARD_ORDER: CARD_ORDER,
  ADJUST: ADJUST,
  clampStat: clampStat,
  applyActorDelta: applyActorDelta,
  applyFactionDelta: applyFactionDelta,
  computeRebellionRisk: computeRebellionRisk,
  createSeededRng: createSeededRng,
  createGame: createGame,
  stepQuarter: stepQuarter,
  hearingTarget: hearingTarget,
  quarterLabel: quarterLabel,
  outcomeLabel: outcomeLabel,
  outcomeDetail: outcomeDetail
};

if (typeof module !== "undefined" && module.exports) module.exports = api;
global.SyndicateEngine = api;
})(typeof window !== "undefined" ? window : globalThis);
