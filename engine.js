/* AUDIT TRAIL ― SYNDICATE LEDGER: engine.js (v0.2)
方式B（独自計算、ユーザー決定 2026-12-14・3本共通）：socialCore.js は使わない。
感情5軸は 0〜100 整数のまま、本作専用モジュールで計算する。
数値の出典と「実装側の調整」は BUILD-NOTES.md を参照。
- 人物・部門・勘定・初期指標・勝敗条件: 企画書 six-titles-design-data-2026-12-14.md 第2節
- カード効果・四半期締めの基本式: 試作 syndicate_ledger_prototype.js
（土台として coalition_prototype.js の clampStat / applyFactionDelta /
computeRebellionRisk / createTurnEngine の数値を含む）
v0.2 の追加（2026-12-15、ユーザー採択の改善案4件）:
1. 学習システム（外部監査側がプレイヤーの手口を学習し「着眼点」を持つ）
2. 部門長ヒアリングの対象部門選択（部門で最も不満な人物を鎮静）
3. 設備投資承認／融資枠付け替えの対象部門選択（部門別効果）
4. 四半期イベント（Q3/Q5/Q7 開始時、2択モーダル）
ブラウザ (window.SyndicateEngine) と Node (module.exports) の両対応。 */
(function (global) {
  "use strict";

  var SAVE_KEY = "syndicate_ledger_save_v1";
  var VERSION = "0.2";

  /* ---------- 試作 (coalition_prototype.js) 由来の基本関数 ---------- */
  function clampStat(v, min, max) {
    min = min === undefined? 0: min;
    max = max === undefined? 100: max;
    return Math.max(min, Math.min(max, Math.round(Number.isFinite(v)? v: min)));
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
    { id: "div_mfg", name: "第一製造子会社"},
    { id: "div_sales", name: "広域商事部門"},
    { id: "div_logistics", name: "物流・在庫会社"},
    { id: "ext_audit", name: "外部監査・労組連絡"}
  ];
  var BUSINESS_DIVISIONS = ["div_mfg", "div_sales", "div_logistics"];

  var ACTORS = [
    { id: "takanashi", name: "高梨 勝", role: "社長", factionId: "div_mfg", stats: { wrath: 35, fear: 30, respect: 50, loyalty: 60, ambition: 70}},
    { id: "ogawa", name: "小川 智子", role: "工場長", factionId: "div_mfg", stats: { wrath: 50, fear: 45, respect: 55, loyalty: 65, ambition: 30}},
    { id: "hirai", name: "平井 駿", role: "原価管理", factionId: "div_mfg", stats: { wrath: 30, fear: 50, respect: 60, loyalty: 55, ambition: 45}},
    { id: "morimoto", name: "森本 圭介", role: "本部長", factionId: "div_sales", stats: { wrath: 25, fear: 25, respect: 55, loyalty: 50, ambition: 80}},
    { id: "iida", name: "飯田 奈々", role: "大口営業", factionId: "div_sales", stats: { wrath: 40, fear: 35, respect: 50, loyalty: 55, ambition: 65}},
    { id: "sudo", name: "須藤 亮", role: "与信担当", factionId: "div_sales", stats: { wrath: 30, fear: 60, respect: 65, loyalty: 60, ambition: 35}},
    { id: "nishimura", name: "西村 浩", role: "社長", factionId: "div_logistics", stats: { wrath: 45, fear: 40, respect: 50, loyalty: 65, ambition: 50}},
    { id: "kataoka", name: "片岡 美穂", role: "倉庫統括", factionId: "div_logistics", stats: { wrath: 55, fear: 50, respect: 50, loyalty: 60, ambition: 30}},
    { id: "yoshioka", name: "吉岡 達也", role: "配車責任", factionId: "div_logistics", stats: { wrath: 40, fear: 45, respect: 45, loyalty: 55, ambition: 40}},
    { id: "enomoto", name: "榎本 誠", role: "主任会計士", factionId: "ext_audit", stats: { wrath: 20, fear: 20, respect: 75, loyalty: 40, ambition: 30}},
    { id: "harada", name: "原田 栞", role: "監査補佐", factionId: "ext_audit", stats: { wrath: 25, fear: 35, respect: 70, loyalty: 45, ambition: 40}},
    { id: "matsuo", name: "松尾 健一", role: "労組書記長", factionId: "ext_audit", stats: { wrath: 55, fear: 30, respect: 55, loyalty: 35, ambition: 50}}
  ];

  /* 稟議カード4種×5枚＝20枚。iconIndex はアイコンシート（4種横並び）の位置。
  v0.2: capex_approve / credit_shift / hearing_exec は対象部門（事業3部門）を選択する。 */
  var CARDS = {
    capex_approve: { id: "capex_approve", label: "設備投資承認", iconIndex: 0, count: 5, targeted: true,
      desc: "現預金-280／対象部門を選ぶ"},
    credit_shift: { id: "credit_shift", label: "融資枠付け替え", iconIndex: 1, count: 5, targeted: true,
      desc: "対象部門を選ぶ"},
    hearing_exec: { id: "hearing_exec", label: "部門長ヒアリング", iconIndex: 2, count: 5, targeted: true,
      desc: "対象部門の売掛回収＋最も不満な人物を鎮静"},
    audit_brief: { id: "audit_brief", label: "監査事前説明", iconIndex: 3, count: 5, targeted: false,
      desc: "監査リスク-12／信任+4"}
  };
  var CARD_ORDER = ["capex_approve", "credit_shift", "hearing_exec", "audit_brief"];

  /* 実装側の調整値（試作との差分。理由は BUILD-NOTES.md「実装側の調整」） */
  var ADJUST = {
    capexCashCost: 280, // 試作 160
    creditAuditRisk: 10, // 試作 +4（v0.2 では div_sales の値として存置。他部門は CREDIT_BY_DIV）
    fixedQuarterCost: 120, // 試作 0（四半期固定費として新規）
    lowProfitTrust: -5, // 試作 -2（営業利益150未満の四半期）
    riskTrustThreshold: 45, // 試作 60
    riskTrustPenalty: -7 // 試作 -5
  };

  /* ---------- v0.2: 部門別カード効果 ---------- */
  /* 設備投資承認：現預金コストは全部門共通 -280（ADJUST.capexCashCost）。
  profitBlunted は監査の着眼点が設備投資のときの営業利益増（減衰値）。 */
  var CAPEX_BY_DIV = {
    div_mfg: { profit: 35, profitBlunted: 18, inventoryDelta: -25},
    div_sales: { profit: 12, profitBlunted: 6, arConvert: 140, arRate: 0.9},
    div_logistics: { profit: 20, profitBlunted: 10, inventoryDelta: -90}
  };
  /* 融資枠付け替え：部門別の付け替え条件。div_sales が従来値。 */
  var CREDIT_BY_DIV = {
    div_sales: { cash: 220, debt: 200, auditRisk: 10, trust: -2},
    div_mfg: { cash: 200, debt: 180, auditRisk: 6, trust: -2},
    div_logistics: { cash: 180, debt: 160, auditRisk: 8, trust: 0}
  };
  /* ヒアリングの売掛回収上限：従来の「全体で最大45」を部門の売掛シェアで按分。
  シェア 製造30%／商事50%／物流20% → 上限 14／23／9（合計46、端数は商事に寄せた丸め）。 */
  var HEARING_COLLECT = { div_mfg: 14, div_sales: 23, div_logistics: 9};
  /* ヒアリングの鎮静量（対象部門で最も不満な人物1名に適用。従来値は試作どおり） */
  var HEARING_CALM = { wrath: -7, respect: 5, ambition: -4};
  var HEARING_CALM_BLUNTED = { wrath: -3, respect: 3, ambition: -2};

  /* ---------- v0.2: 学習システム（外部監査の着眼点） ---------- */
  /* 着眼点の効果は2段構え。(1) 下記の減衰。(2) 精査: 着眼点がある間、監査は
  精査体制に入り、四半期締めの監査リスク増加分（正の分のみ）が BLUNT.scrutiny
  倍になる（level1=×3）。同じ種別が2回連続で着眼点になると深化して level2=×5。
  着眼点が「なし」になれば精査は解ける。固定パターンは (1) だけでは崩れない
  （v0.1 の余裕が大きい）ため、精査を併せて初めて固定 cadence が割に合わなく
  なる。数値の根拠は BUILD-NOTES.md の実測表を参照。
  着眼点になったカード種別の減衰量。
  audit_brief: 監査リスク低減 -12 → -6（半減）。信任+4 は不変。
  credit_shift: 監査リスク増に +4 を追加（部門別基本値に上乗せ）。
  capex_approve: 営業利益増を CAPEX_BY_DIV.profitBlunted に減衰（他効果は不変）。
  hearing_exec: 鎮静量を HEARING_CALM_BLUNTED に減衰（売掛回収は不変）。 */
  var BLUNT = {
    auditRiskCut: 6, // audit_brief 着眼点時
    creditExtraRisk: 4, // credit_shift 着眼点時
    scrutiny: [1, 3, 5], // focusLevel 0/1/2 → 四半期締めの監査リスク増加分（正の分のみ）の倍率
    digRisk: 6, // 着眼点の手口を使ったときの深掘りによる監査リスク増
    note: {
      audit_brief: "監査リスクの低減が半減",
      credit_shift: "監査リスクの増加が拡大",
      capex_approve: "営業利益の伸びが減衰",
      hearing_exec: "鎮静効果が減衰"
    }
  };

  function emptyExperience() {
    return { cards: {}, targets: {}, profitBands: {}, riskBands: {}, order: []};
  }
  function freshLearning() {
    return { experience: emptyExperience(), summary: null, focus: null, focusLevel: 0};
  }

  function profitBand(op) { return op < 150? "low": op < 200? "mid": "high";}
  function riskBand(r) { return r < 45? "low": r < 70? "mid": "high";}

  function bump(obj, key) { obj[key] = (obj[key] || 0) + 1;}

  /* 経験サマリ（Q2/Q4/Q6 の締め後、決定的・乱数なし）。
  着眼点の決定規則:
  (a) 集中使用: 期間内に対象期間の2四半期とも同じ種別を使った（count=2）→ その種別。
  (b) 固定 cadence: 前期間のサマリにも今期間にも現れた種別 → その種別
  （「毎期使われ続ける手口」を監査が注視する。固定パターンは2四半期の
  ウィンドウ内では重複しないため、(a) だけでは捉えられない）。
  複数候補がある場合は 合計使用回数→今期間の直近使用→CARD_ORDER の順で決定的に選ぶ。
  (c) どちらもなければ着眼点なし（手口を散らしたプレイへの報酬）。
  サマリ後は生の経験を消去し、サマリ（着眼点＋期間内カウント）だけを保持する。 */
  function summarizeLearning(state) {
    var L = state.learning;
    var counts = L.experience.cards;
    var prev = L.summary? L.summary.counts: null;
    var focus = null, reason = "";
    var k, i;
    for (i = 0; i < CARD_ORDER.length; i++) {
      k = CARD_ORDER[i];
      if ((counts[k] || 0) >= 2) { focus = k; reason = "集中使用"; break;}
    }
    if (!focus && prev) {
      var cands = [];
      for (i = 0; i < CARD_ORDER.length; i++) {
        k = CARD_ORDER[i];
        if ((counts[k] || 0) >= 1 && (prev[k] || 0) >= 1) {
          cands.push({ key: k, total: (counts[k] || 0) + (prev[k] || 0), lastIdx: L.experience.order.lastIndexOf(k), ord: i});
        }
      }
      if (cands.length) {
        cands.sort(function (a, b) {
            if (b.total!== a.total) return b.total - a.total;
            if (b.lastIdx!== a.lastIdx) return b.lastIdx - a.lastIdx;
            return a.ord - b.ord;
          });
        focus = cands[0].key; reason = "固定 cadence";
      }
    }
    var kept = {};
    for (i = 0; i < CARD_ORDER.length; i++) if (counts[CARD_ORDER[i]]) kept[CARD_ORDER[i]] = counts[CARD_ORDER[i]];
    var level = 0;
    if (focus) level = (L.focus === focus) ? Math.min(2, (L.focusLevel || 1) + 1) : 1;
    L.summary = { turn: state.turn, focus: focus, counts: kept, level: level};
    L.focus = focus;
    L.focusLevel = level;
    L.experience = emptyExperience();
    if (focus) {
      state.logs.push("　監査サマリ: 直近2四半期の経験を集約。着眼点は「" + CARDS[focus].label + "」（" + reason + "）。次回サマリまで、その効果が鈍る（" + BLUNT.note[focus] + "）。監査は精査体制に入る（リスク増加分×" + BLUNT.scrutiny[level] + (level >= 2 ? "、深化" : "") + "）。");
    } else {
      state.logs.push("　監査サマリ: 直近2四半期の経験を集約。着眼点なし（手口に偏りなし）。");
    }
    return focus;
  }

  function focusInfo(state) {
    if (!state.learning ||!state.learning.focus) return null;
    var key = state.learning.focus;
    var level = state.learning.focusLevel || 1;
    return { key: key, label: CARDS[key].label, note: BLUNT.note[key], level: level, scrutiny: BLUNT.scrutiny[level]};
  }

  /* ---------- v0.2: 四半期イベント ---------- */
  /* turn は「その四半期の開始時」に発火する四半期番号。選択は applyEventChoice で適用。
  wrathAll は事業3部門の全員に wrath（不満）増減を適用する。 */
  var EVENTS = {
    3: { turn: 3, id: "partner_change", title: "監査法人の担当交代", image: "event-audit.jpg",
      text: "監査法人の担当パートナーが交代した。新任は姿勢が厳しいことで知られている。",
      choices: [
        { id: "briefing", label: "説明会を開く", desc: "現預金-40／信任+3", cash: -40, boardTrust: 3},
        { id: "observe", label: "静観する", desc: "監査リスク+8", auditRisk: 8}
      ]},
    5: { turn: 5, id: "union_negotiation", title: "労組の団体交渉", image: "event-union.jpg",
      text: "労働組合が賃上げと労働環境の改善を求め、団体交渉が始まった。",
      choices: [
        { id: "accept", label: "要求を受け入れる", desc: "現預金-120／事業部門の不満-12／信任+2", cash: -120, boardTrust: 2, wrathAll: -12},
        { id: "pushthrough", label: "押し切る", desc: "事業部門の不満+10／監査リスク+6", wrathAll: 10, auditRisk: 6}
      ]},
    7: { turn: 7, id: "results_briefing", title: "決算説明会", image: "event-board.jpg",
      text: "取締役会への決算説明会。説明の姿勢が信任を左右する。",
      choices: [
        { id: "aggressive", label: "攻めの説明", desc: "営業利益160以上なら信任+6、未満なら信任-4", conditional: "profit160"},
        { id: "defensive", label: "守りの説明", desc: "信任+2／監査リスク+4", boardTrust: 2, auditRisk: 4}
      ]}
  };

  function deepClone(o) { return JSON.parse(JSON.stringify(o));}

  function divisionName(id) {
    for (var i = 0; i < DIVISIONS.length; i++) if (DIVISIONS[i].id === id) return DIVISIONS[i].name;
    return id;
  }

  function isBusiness(id) { return BUSINESS_DIVISIONS.indexOf(id) >= 0;}

  /* 部門で最も不満（wrath 最大）な人物。同点は人物順の先勝ち。 */
  function mostDiscontented(state, divisionId) {
    var best = null;
    for (var i = 0; i < state.actors.length; i++) {
      var a = state.actors[i];
      if (a.factionId!== divisionId) continue;
      if (!best || a.stats.wrath > best.stats.wrath) best = a;
    }
    return best;
  }

  /* ヒアリングの既定対象（対象未指定時のフォールバック）：事業部門のうち wrath 平均が最も高い部門 */
  function hearingTarget(state) {
    var best = null, bestAvg = -1;
    for (var d = 0; d < BUSINESS_DIVISIONS.length; d++) {
      var id = BUSINESS_DIVISIONS[d];
      var sum = 0, n = 0;
      for (var i = 0; i < state.actors.length; i++) {
        if (state.actors[i].factionId === id) { sum += state.actors[i].stats.wrath; n++;}
      }
      var avg = n? sum / n: 0;
      if (avg > bestAvg) { bestAvg = avg; best = id;}
    }
    return best;
  }

  /* v0.1 セーブ（learning / events / pendingEvent を欠く状態）に既定値を補う。
  既に過ぎた四半期のイベントは発火済みとして扱い、遡って発火させない。 */
  function normalizeState(state) {
    if (!state.learning) state.learning = freshLearning();
    if (!state.learning.experience) state.learning.experience = emptyExperience();
    if (state.learning.summary === undefined) state.learning.summary = null;
    if (state.learning.focus === undefined) state.learning.focus = null;
    if (state.learning.focusLevel === undefined) state.learning.focusLevel = state.learning.focus ? 1 : 0;
    if (!state.events) {
      var fired = [];
      [3, 5, 7].forEach(function (t) { if (t <= state.turn) fired.push(t);});
      state.events = { fired: fired};
    }
    if (!Array.isArray(state.events.fired)) state.events.fired = [];
    if (state.pendingEvent === undefined) state.pendingEvent = null;
    state.version = VERSION;
    return state;
  }

  function createGame(seedOrRng) {
    var rng;
    if (typeof seedOrRng === "function") rng = seedOrRng;
    else if (typeof seedOrRng === "number") rng = createSeededRng(seedOrRng);
    else rng = Math.random;

    var cards = {};
    CARD_ORDER.forEach(function (k) { cards[k] = CARDS[k].count;});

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
      accounts: { cash: 1200, ar: 420, inventory: 360, ap: 280, debt: 800, operatingProfit: 140},
      auditRisk: 15,
      boardTrust: 65,
      cards: cards,
      learning: freshLearning(),
      events: { fired: []},
      pendingEvent: null, // 選択待ちイベントの四半期番号（3/5/7）または null
      logs: ["第1期が始まった。8四半期、帳簿と監査を乗り切る。"]
    };
    return { state: state, rng: rng};
  }

  function quarterLabel(turn) { // turn は 1始まりの四半期番号
    var year = Math.ceil(turn / 4);
    var q = ((turn - 1) % 4) + 1;
    return "第" + year + "期 Q" + q + (turn % 4 === 0? "・本決算": "");
  }

  /* 勝敗判定（企画書どおり。判定順は試作どおり） */
  function checkEnd(state) {
    var acc = state.accounts;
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

  /* カード効果のみを適用する（四半期締めは含まない）。経験（種別・対象）もここで記録する。
  着眼点による減衰はここで効く。対象部門の解決:
  - capex_approve: 既定 div_mfg / credit_shift: 既定 div_sales / hearing_exec: 既定 hearingTarget()
  - audit_brief は対象なし（全体）。 */
  function applyCardEffect(state, cardKey, factionId) {
    normalizeState(state);
    var card = CARDS[cardKey];
    if (!card) return state;
    var acc = state.accounts;
    var focused = state.learning.focus === cardKey;
    var bluntNote = focused? "（監査の着眼点のため効果減衰）": "";
    var targetId = null;

    if (cardKey === "capex_approve") {
      var t1 = isBusiness(factionId)? factionId: "div_mfg";
      targetId = t1;
      var cx = CAPEX_BY_DIV[t1];
      var profit = focused? cx.profitBlunted: cx.profit;
      acc.cash -= ADJUST.capexCashCost;
      var parts = ["現預金-" + ADJUST.capexCashCost, "営業利益+" + profit];
      if (typeof cx.inventoryDelta === "number") {
        acc.inventory = Math.max(0, acc.inventory + cx.inventoryDelta);
        parts.push("棚卸" + cx.inventoryDelta);
      }
      if (typeof cx.arConvert === "number") {
        var conv = Math.min(acc.ar, cx.arConvert);
        var gained = Math.round(conv * cx.arRate);
        acc.ar -= conv;
        acc.cash += gained;
        parts.push("売掛" + conv + "を現金化+" + gained);
      }
      acc.operatingProfit += profit;
      applyFactionDelta(state.actors, t1, { loyalty: 6, wrath: -4});
      state.logs.push("　稟議[設備投資承認] → " + divisionName(t1) + "（" + parts.join(" / ") + "）" + bluntNote);
    } else if (cardKey === "credit_shift") {
      var t2 = isBusiness(factionId)? factionId: "div_sales";
      targetId = t2;
      var cr = CREDIT_BY_DIV[t2];
      var riskAdd = cr.auditRisk + (focused? BLUNT.creditExtraRisk: 0);
      acc.cash += cr.cash;
      acc.debt += cr.debt;
      state.auditRisk = clampStat(state.auditRisk + riskAdd);
      state.boardTrust = clampStat(state.boardTrust + cr.trust);
      applyFactionDelta(state.actors, t2, { fear: -5});
      state.logs.push("　稟議[融資枠付け替え] → " + divisionName(t2) + "（現預金+" + cr.cash + " / 負債+" + cr.debt + " / 監査リスク+" + riskAdd + " / 信任" + cr.trust + "）" + bluntNote);
    } else if (cardKey === "hearing_exec") {
      var t3 = isBusiness(factionId)? factionId: hearingTarget(state);
      targetId = t3;
      var cap = HEARING_COLLECT[t3];
      var collected = Math.min(acc.ar, cap);
      acc.ar -= collected;
      acc.cash += collected;
      var person = mostDiscontented(state, t3);
      var calm = focused? HEARING_CALM_BLUNTED: HEARING_CALM;
      if (person) applyActorDelta(person, calm);
      state.logs.push("　稟議[部門長ヒアリング] → " + divisionName(t3) + "（売掛回収+" + collected + " / " + (person? person.name: "") + "の反発" + calm.wrath + "）" + bluntNote);
    } else if (cardKey === "audit_brief") {
      targetId = "ext_audit";
      var cut = focused? BLUNT.auditRiskCut: 12;
      state.auditRisk = clampStat(state.auditRisk - cut);
      state.boardTrust = clampStat(state.boardTrust + 4);
      applyFactionDelta(state.actors, "ext_audit", { respect: 6, fear: -3});
      state.logs.push("　稟議[監査事前説明] → 監査リスク-" + cut + " / 取締役会信任+4" + bluntNote);
    }

    if (focused) {
      state.auditRisk = clampStat(state.auditRisk + BLUNT.digRisk);
      state.logs.push("　監査の深掘り: 着眼点の手口を使ったため、監査リスク+" + BLUNT.digRisk);
    }
    bump(state.learning.experience.cards, cardKey);
    if (targetId) bump(state.learning.experience.targets, targetId);
    state.learning.experience.order.push(cardKey);
    return state;
  }

  /* 次四半期開始時のイベントがあれば pending にする（冪等）。
  戻り値: 選択待ちのイベント定義（無ければ null）。 */
  function maybeStartEvent(engine) {
    var state = engine.state;
    normalizeState(state);
    if (state.status!== "running") return null;
    if (state.pendingEvent!= null) return EVENTS[state.pendingEvent] || null;
    var nextTurn = state.turn + 1;
    var def = EVENTS[nextTurn];
    if (def && state.events.fired.indexOf(nextTurn) < 0) {
      state.pendingEvent = nextTurn;
      state.logs.push("" + def.title + "（" + quarterLabel(nextTurn) + "）");
      return def;
    }
    return null;
  }

  /* イベントの選択を適用する。pending が無ければ何もしない。 */
  function applyEventChoice(engine, choiceId) {
    var state = engine.state;
    normalizeState(state);
    if (state.pendingEvent == null) return state;
    var def = EVENTS[state.pendingEvent];
    if (!def) { state.pendingEvent = null; return state;}
    var choice = null;
    for (var i = 0; i < def.choices.length; i++) if (def.choices[i].id === choiceId) choice = def.choices[i];
    if (!choice) return state; // 不正な選択肢は適用しない（pending は維持）

    var acc = state.accounts;
    var effects = [];
    if (choice.conditional === "profit160") {
      var delta = acc.operatingProfit >= 160? 6: -4;
      state.boardTrust = clampStat(state.boardTrust + delta);
      effects.push("営業利益" + acc.operatingProfit + " → 信任" + (delta >= 0? "+": "") + delta);
    }
    if (typeof choice.cash === "number") { acc.cash += choice.cash; effects.push("現預金" + (choice.cash >= 0? "+": "") + choice.cash);}
    if (typeof choice.auditRisk === "number") { state.auditRisk = clampStat(state.auditRisk + choice.auditRisk); effects.push("監査リスク+" + choice.auditRisk);}
    if (typeof choice.boardTrust === "number") { state.boardTrust = clampStat(state.boardTrust + choice.boardTrust); effects.push("信任+" + choice.boardTrust);}
    if (typeof choice.wrathAll === "number") {
      for (var d = 0; d < BUSINESS_DIVISIONS.length; d++) applyFactionDelta(state.actors, BUSINESS_DIVISIONS[d], { wrath: choice.wrathAll});
      effects.push("事業部門の不満" + (choice.wrathAll >= 0? "+": "") + choice.wrathAll);
    }
    if (state.events.fired.indexOf(def.turn) < 0) state.events.fired.push(def.turn);
    state.pendingEvent = null;
    state.logs.push("　転機[" + def.title + "] → " + choice.label + "（" + effects.join(" / ") + "）");
    checkEnd(state);
    return state;
  }

  /* 対象ピッカー表示用の情報（現在の着眼点による減衰を反映した数値）。 */
  function cardTargetInfo(state, cardKey) {
    normalizeState(state);
    var focused = state.learning.focus === cardKey;
    if (cardKey === "capex_approve") {
      return BUSINESS_DIVISIONS.map(function (id) {
          var cx = CAPEX_BY_DIV[id];
          var profit = focused? cx.profitBlunted: cx.profit;
          var extra = typeof cx.arConvert === "number"
          ? "売掛" + cx.arConvert + "を9割で現金化"
          : "棚卸" + cx.inventoryDelta;
          return { divisionId: id, name: divisionName(id), main: "営業利益+" + profit + "／" + extra, sub: "現預金-280" + (focused? "／監査注視中：利益増は減衰": "")};
        });
    }
    if (cardKey === "credit_shift") {
      return BUSINESS_DIVISIONS.map(function (id) {
          var cr = CREDIT_BY_DIV[id];
          var risk = cr.auditRisk + (focused? BLUNT.creditExtraRisk: 0);
          return { divisionId: id, name: divisionName(id), main: "現預金+" + cr.cash + "／負債+" + cr.debt, sub: "監査リスク+" + risk + "／信任" + cr.trust + (focused? "／監査注視中：リスク増が拡大": "")};
        });
    }
    if (cardKey === "hearing_exec") {
      return BUSINESS_DIVISIONS.map(function (id) {
          var p = mostDiscontented(state, id);
          var calm = focused? HEARING_CALM_BLUNTED: HEARING_CALM;
          return { divisionId: id, name: divisionName(id),
            main: (p? p.name + "（" + p.role + "）反発 " + p.stats.wrath: "") + " → 鎮静（反発" + calm.wrath + "）",
            sub: "売掛回収 最大" + HEARING_COLLECT[id] + (focused? "／監査注視中：鎮静効果は減衰": "")};
        });
    }
    return [];
  }

  /* 1四半期進める。cardKey は CARDS のキー、factionId は対象部門（対象カードのみ）。
  イベント選択待ち（pendingEvent）の間は進まない。 */
  function stepQuarter(engine, cardKey, factionId) {
    var state = engine.state;
    normalizeState(state);
    if (state.status!== "running") return state;
    if (state.pendingEvent!= null) return state; // イベントの選択が先
    var card = CARDS[cardKey];
    if (!card ||!(state.cards[cardKey] > 0)) return state; // 使い切った種・不正な種は実行しない
    var rng = engine.rng || Math.random;
    var acc = state.accounts;

    state.turn += 1;
    state.cards[cardKey] -= 1;
    var isYearEnd = state.turn % 4 === 0;
    state.logs.push("[" + quarterLabel(state.turn) + "] 試算表確定フェーズ開始");

    /* --- 稟議カードの実行 --- */
    applyCardEffect(state, cardKey, factionId);

    /* --- 四半期締め（試作 onTurnEnd ＋ 調整） --- */
    var interest = Math.round(acc.debt * 0.03);
    var cashIn = Math.round(acc.operatingProfit * 0.65);
    acc.ar += acc.operatingProfit - cashIn;
    acc.cash += cashIn - interest - ADJUST.fixedQuarterCost;
    acc.ap = Math.max(120, acc.ap + Math.round((rng() - 0.5) * 30));

    var opActors = state.actors.filter(function (a) { return a.factionId!== "ext_audit";});
    var avgRisk = opActors.reduce(function (sum, a) { return sum + computeRebellionRisk(a);}, 0) / Math.max(1, opActors.length);
    var rawAuditDelta = avgRisk * 18 + (acc.inventory > 380? 4: 0) + (rng() - 0.35) * 4;
    var auditDelta = Math.round(rawAuditDelta * (isYearEnd? 1.4: 1.0));
    var scrutinyMult = state.learning.focus ? BLUNT.scrutiny[state.learning.focusLevel || 1] : 1;
    if (auditDelta > 0 && scrutinyMult > 1) {
      auditDelta = Math.round(auditDelta * scrutinyMult);
      state.logs.push("　監査は精査体制（着眼点: " + CARDS[state.learning.focus].label + "）: リスク増加分×" + scrutinyMult);
    }
    state.auditRisk = clampStat(state.auditRisk + auditDelta);

    var trustDelta = acc.operatingProfit >= 150? 2: ADJUST.lowProfitTrust;
    var riskPenalty = state.auditRisk >= ADJUST.riskTrustThreshold? ADJUST.riskTrustPenalty: 0;
    state.boardTrust = clampStat(state.boardTrust + trustDelta + riskPenalty);

    state.logs.push("　四半期締め: 現預金=" + acc.cash + " / 負債=" + acc.debt + " / 監査リスク=" + state.auditRisk + " / 信任=" + state.boardTrust);

    /* --- 経験の記録（四半期の結果帯） --- */
    bump(state.learning.experience.profitBands, profitBand(acc.operatingProfit));
    bump(state.learning.experience.riskBands, riskBand(state.auditRisk));

    /* --- 勝敗判定 --- */
    checkEnd(state);

    /* --- 学習サマリ（Q2/Q4/Q6 の締め後、完走中のみ） --- */
    if (state.status === "running" && (state.turn === 2 || state.turn === 4 || state.turn === 6)) {
      summarizeLearning(state);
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
    BUSINESS_DIVISIONS: BUSINESS_DIVISIONS,
    ACTORS: ACTORS,
    CARDS: CARDS,
    CARD_ORDER: CARD_ORDER,
    ADJUST: ADJUST,
    CAPEX_BY_DIV: CAPEX_BY_DIV,
    CREDIT_BY_DIV: CREDIT_BY_DIV,
    HEARING_COLLECT: HEARING_COLLECT,
    HEARING_CALM: HEARING_CALM,
    HEARING_CALM_BLUNTED: HEARING_CALM_BLUNTED,
    BLUNT: BLUNT,
    EVENTS: EVENTS,
    clampStat: clampStat,
    applyActorDelta: applyActorDelta,
    applyFactionDelta: applyFactionDelta,
    computeRebellionRisk: computeRebellionRisk,
    createSeededRng: createSeededRng,
    createGame: createGame,
    normalizeState: normalizeState,
    stepQuarter: stepQuarter,
    applyCardEffect: applyCardEffect,
    maybeStartEvent: maybeStartEvent,
    applyEventChoice: applyEventChoice,
    summarizeLearning: summarizeLearning,
    focusInfo: focusInfo,
    cardTargetInfo: cardTargetInfo,
    mostDiscontented: mostDiscontented,
    hearingTarget: hearingTarget,
    quarterLabel: quarterLabel,
    outcomeLabel: outcomeLabel,
    outcomeDetail: outcomeDetail
  };

  if (typeof module!== "undefined" && module.exports) module.exports = api;
  global.SyndicateEngine = api;
})(typeof window!== "undefined"? window: globalThis);
