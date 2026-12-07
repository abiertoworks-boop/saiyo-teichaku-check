/*
 * 診断01｜採用・定着課題チェック — 設問データと判定ロジック
 * ------------------------------------------------------------
 * このファイルは「中身」だけを持つ。画面（app.js）はここを読むだけにする。
 * 設問の文言・配点・しきい値を変えるときは、このファイルだけを直す。
 *
 *   DX01.PROFILE   回答者の基本情報（業種・規模・立場）※点数にしない
 *   DX01.SCALE     5段階ではなく4段階（どちらでもない、を置かない）
 *   DX01.DOMAINS   6つの課題領域と、4つの振り分けグループ
 *   DX01.ITEMS     症状チェック19問（あてはまるほど課題が大きい）
 *   DX01.PATTERN   辞めた人の傾向（単一選択）→ 領域に加点
 *   DX01.REASONS   離職理由（最大3つ）→ 領域に加点。業界調査の上位項目から作成
 *   DX01.TYPES     6つの結果タイプの文章と、次の一歩
 *   DX01.score(answers) → 結果オブジェクト（下の score の説明を参照）
 */
(function (global) {
  'use strict';

  var VERSION = '0.1.0'; // 2026-12-07 初版

  /* ---- しきい値（ここを変えると判定が変わる。変えたら simulate() で分布を確認） ---- */
  var TH = {
    good: 35,   // これ未満＝良好
    high: 50,   // これ以上＝課題として扱う（帯は 35–59 注意 / 60+ 要対策）
    alert: 60,  // 表示上の「要対策」
    gap: 20,    // 見極め と 環境 のどちらが主因かを分ける差（この差未満で両方50以上なら複合型）
    bonusUnit: 6, // 選択式の加点1点あたりの上乗せ（%ポイント）
    bonusCap: 3,  // 1領域あたりの加点の上限（点）
    envMode: 'max',  // 環境の代表値の取り方。'max'＝4領域の最大（検証で正答率が高かった）/ 'top2'
    envW: 0.6        // top2 のときの最大側の重み（0.6＝最大60%＋2番目40%）
  };

  /* ---- 回答者の基本情報（点数にしない。結果の文脈表示と、のちの集計用） ---- */
  var PROFILE = [
    { id: 'industry', label: '事業の種類', options: [
      { v: 'hospital', label: '病院' },
      { v: 'clinic', label: '診療所・クリニック' },
      { v: 'care_facility', label: '介護（施設・居住系）' },
      { v: 'care_home', label: '介護（訪問・通所系）' },
      { v: 'disability', label: '障害福祉' },
      { v: 'child', label: '保育・児童福祉' },
      { v: 'other', label: 'その他' }
    ]},
    { id: 'size', label: '職員数（法人全体ではなく、この事業所）', options: [
      { v: 's1', label: '10人以下' },
      { v: 's2', label: '11〜30人' },
      { v: 's3', label: '31〜100人' },
      { v: 's4', label: '101〜300人' },
      { v: 's5', label: '301人以上' }
    ]},
    { id: 'role', label: 'あなたの立場', options: [
      { v: 'owner', label: '経営者・理事長・院長' },
      { v: 'manager', label: '施設長・管理者' },
      { v: 'hr', label: '人事・採用担当' },
      { v: 'leader', label: '現場のリーダー・主任' },
      { v: 'staff', label: '職員' }
    ]}
  ];

  /* ---- 回答の物差し（あてはまるほど課題が大きい） ---- */
  var SCALE = [
    { v: 3, label: 'あてはまる' },
    { v: 2, label: 'ややあてはまる' },
    { v: 1, label: 'あまりあてはまらない' },
    { v: 0, label: 'あてはまらない' }
  ];

  /* ---- 4つの振り分けグループ（route: self=自社の採用支援 / partner=提携先の専門家） ---- */
  var GROUPS = {
    recruit: { name: '採用に関する課題', route: 'self' },
    org:     { name: '組織に関する課題', route: 'partner' },
    mgmt:    { name: '経営に関する課題', route: 'partner' },
    ops:     { name: '業務に関する課題', route: 'partner' }
  };

  /* ---- 6つの課題領域 ---- */
  var DOMAINS = [
    { id: 'R1', group: 'recruit', name: '応募者の確保', short: '応募',
      summary: '求人を出しても応募が集まりにくい状態です。',
      detail: '自社の魅力が求職者に届く言葉になっていない、または届け方が限られている可能性があります。',
      partner: null },
    { id: 'R2', group: 'recruit', name: '人材の見極め', short: '見極め',
      summary: '採用の段階で、職場に合う人を見極めきれていない可能性があります。',
      detail: '面接が経歴や条件の確認にとどまり、価値観や考え方の相性まで確かめられていないと、入職後のギャップが離職につながります。',
      partner: null },
    { id: 'O1', group: 'org', name: '人間関係・管理職', short: '人間関係',
      summary: '職場の人間関係や、上司・管理者との関係に離職のきっかけがありそうです。',
      detail: '介護・医療の公的調査でも、人間関係は離職理由の上位に挙がり続けています。管理職の関わり方と、相談しやすい場づくりが鍵になります。',
      partner: '組織改善の専門家（人間関係・管理職育成）' },
    { id: 'O2', group: 'org', name: '教育・評価・キャリア', short: '育成・評価',
      summary: '育て方や評価、将来の見通しに不安を感じる職員がいそうです。',
      detail: '新人の育て方のばらつきや、頑張りが評価・処遇に結びつかない状態は、特に入職1〜3年目の離職につながりやすくなります。',
      partner: '組織改善の専門家（教育体制・評価制度）' },
    { id: 'M', group: 'mgmt', name: '理念・経営方針', short: '理念・方針',
      summary: '法人の理念や方針が、現場にうまく伝わっていない可能性があります。',
      detail: '「法人の理念や運営のあり方への不満」も、介護分野の離職理由の上位です。経営と現場の「大事にしたいこと」をそろえることが土台になります。',
      partner: '経営・組織づくりの専門家' },
    { id: 'W', group: 'ops', name: '業務負担・働き方', short: '業務負担',
      summary: '業務量や勤務の組み方が、職員の負担になっている可能性があります。',
      detail: '残業・急なシフト変更・記録業務の多さ、家庭との両立のしにくさは、心身の不調や離職の引き金になります。業務の見直しやICTの活用が選択肢になります。',
      partner: '業務改善・労務の専門家' }
  ];

  /* ---- 症状チェック（あてはまるほど課題が大きい） ---- */
  var ITEMS = [
    // R1 応募者の確保
    { id: 'q01', d: 'R1', text: '求人を出しても、応募がほとんど来ない職種がある' },
    { id: 'q02', d: 'R1', text: '求人票や採用ページで、自社ならではの魅力を伝えきれていない' },
    { id: 'q03', d: 'R1', text: '紹介会社や求人広告に頼る割合が大きく、採用費用が負担になっている' },
    // R2 人材の見極め（本サービスの中心なので4問）
    { id: 'q04', d: 'R2', text: '面接では、経歴・資格・勤務条件の確認が中心になっている' },
    { id: 'q05', d: 'R2', text: '人手が足りないため、迷いがあっても採用を決めたことがある' },
    { id: 'q06', d: 'R2', text: '入職後に「面接のときの印象と違った」と感じる職員がいる' },
    { id: 'q07', d: 'R2', text: '自社で長く活躍している職員に共通する考え方や価値観を、採用の基準として言葉にできていない' },
    // O1 人間関係・管理職
    { id: 'q08', d: 'O1', text: '職員同士の対立や、特定の人への不満の声が聞こえてくる' },
    { id: 'q09', d: 'O1', text: '現場の管理者・リーダーに、部下の相談に乗る余裕がない' },
    { id: 'q10', d: 'O1', text: '職員が、困っていることや意見を上の立場の人に伝えにくい雰囲気がある' },
    // O2 教育・評価・キャリア
    { id: 'q11', d: 'O2', text: '新しく入った職員の育て方が、教える人によってばらばらになっている' },
    { id: 'q12', d: 'O2', text: '頑張りや成長が、評価や給与にどう反映されるのかが職員に伝わっていない' },
    { id: 'q13', d: 'O2', text: '職員が、この職場で働く数年後の自分の姿を描きにくい' },
    // M 理念・経営方針
    { id: 'q14', d: 'M', text: '法人の理念や大切にしていることが、日々の現場の判断で使われていない' },
    { id: 'q15', d: 'M', text: '経営の方針や決まったことが、現場に届くまでに伝わり方が変わってしまう' },
    { id: 'q16', d: 'M', text: '経営者と現場で「大事にしたいこと」がずれていると感じる' },
    // W 業務負担・働き方
    { id: 'q17', d: 'W', text: '人手不足のため、残業や休日出勤、急なシフト変更が続いている' },
    { id: 'q18', d: 'W', text: '記録や事務作業に時間がかかり、本来のケアや業務に集中しにくい' },
    { id: 'q19', d: 'W', text: '育児や家族の介護と両立しながら働ける勤務の選択肢が少ない' }
  ];

  /* ---- 辞めた人の傾向（単一選択）: 見極め か 環境 かを分ける手がかり ---- */
  var PATTERN = {
    id: 'pattern',
    label: 'ここ2〜3年で辞めた職員には、どんな傾向がありますか？',
    options: [
      { v: 'early', label: '入職して1年以内に辞める人が多い', bonus: { R2: 2, O2: 1 },
        note: '入職直後の離職は、採用時のミスマッチか、受け入れ・育成の体制に原因があることが多い傾向です。' },
      { v: 'middle', label: '仕事に慣れた2〜5年目の人が辞めていく', bonus: { O2: 2, O1: 1 },
        note: '仕事に慣れた人の離職は、評価や将来の見通し、人間関係など、職場環境に原因があることが多い傾向です。' },
      { v: 'any', label: '勤続年数に関係なく、辞める人が続いている', bonus: { M: 2, O1: 1, W: 1 },
        note: '年数を問わない離職は、組織全体の方針や働き方に原因があることが多い傾向です。' },
      { v: 'few', label: 'ほとんど辞めていない', bonus: {},
        note: '' },
      { v: 'unknown', label: 'わからない', bonus: {},
        note: '' }
    ]
  };

  /* ---- 離職理由（最大3つ）: 業界調査で上位に挙がる項目から作成 ----
   * 介護: 介護労働実態調査（介護労働安定センター）の「直前の介護の仕事を辞めた理由」上位
   * 看護: 病院看護実態調査（日本看護協会）の「新卒看護師の主な離職理由」上位
   * src は設計書の出典番号。画面では表示しない。                                 */
  var REASONS = {
    id: 'reasons',
    max: 3,
    label: '辞めた職員から聞いた（または考えられる）理由を、最大3つまで選んでください',
    options: [
      { v: 'rel_peer',   label: '同僚との人間関係', bonus: { O1: 2 }, src: [1] },
      { v: 'rel_boss',   label: '上司・管理者の言動やハラスメント', bonus: { O1: 2 }, src: [1, 2] },
      { v: 'policy',     label: '法人・事業所の理念や運営のあり方への不満', bonus: { M: 2 }, src: [1] },
      { v: 'better',     label: '条件のよい職場が他に見つかった', bonus: { O2: 1, R1: 1 }, src: [1, 3] },
      { v: 'pay',        label: '給与や評価への不満', bonus: { O2: 2 }, src: [1] },
      { v: 'future',     label: '将来の見通しやキャリアが描けない', bonus: { O2: 2 }, src: [1] },
      { v: 'health',     label: '心身の不調（精神的な不調を含む）', bonus: { W: 2, O1: 1 }, src: [3] },
      { v: 'workload',   label: '業務量・夜勤・残業の負担', bonus: { W: 2 }, src: [3] },
      { v: 'family',     label: '結婚・出産・育児・家族の介護との両立', bonus: { W: 2 }, src: [1] },
      { v: 'aptitude',   label: '仕事への適性や自分の力への不安', bonus: { R2: 1, O2: 1 }, src: [3] },
      { v: 'gap',        label: '「思っていた仕事・職場と違った」というギャップ', bonus: { R2: 2 }, src: [] },
      { v: 'values',     label: '職場の考え方や価値観が本人に合わなかった', bonus: { R2: 2 }, src: [] },
      { v: 'unknown',    label: '理由はよくわからない・聞けていない', bonus: { O1: 1 }, src: [] }
    ]
  };

  /* ---- 結果タイプ ----
   * route: self（自社の採用支援へ）/ partner（提携先の専門家へ）/ both（両方）
   * 文章の方針: 断定しない・不安をあおらない・効果を約束しない。                  */
  var TYPES = {
    select: {
      code: 'A', name: '見極め型', route: 'self',
      title: '採用の入口で、「合う人」を見極めきれていない可能性があります',
      lead: '職場環境よりも、採用の段階に課題が集まっています。人を増やすことより先に、「この職場で長く活躍できる人はどんな人か」をはっきりさせ、その人を選べる仕組みをつくることが近道です。',
      next: [
        '長く活躍している職員の考え方・価値観を言葉にする（診断02）',
        'その人物像をもとに、応募者との相性を確かめる（診断03）',
        '面接では、経歴だけでなく考え方や価値観の一致を確かめる'
      ],
      cta: '採用の見直しについて相談する'
    },
    env: {
      code: 'B', name: '環境型', route: 'partner',
      title: '入職後の職場環境に、離職のきっかけがある可能性があります',
      lead: '採用の段階よりも、入職してからの環境に課題が集まっています。このまま採用を増やしても、同じ理由で離職が続くおそれがあります。まずは職場の土台を整えることをおすすめします。',
      next: [
        'いちばん大きな課題の領域から、専門家と一緒に手を打つ',
        '職員の本音を匿名で集め、離職のきっかけを確かめる',
        '土台が整ってきたら、採用の見直しに進む'
      ],
      cta: '専門家の紹介について相談する'
    },
    both: {
      code: 'C', name: '複合型', route: 'both',
      title: '人の見極めと職場環境の、両方に課題が見られます',
      lead: '採用の段階と、入職後の環境の両方に課題が集まっています。どちらか一方だけでは離職が止まりにくい状態です。どこから手をつけるか、優先順位を一緒に整理することから始めましょう。',
      next: [
        '個別相談で、課題の優先順位と順番を整理する',
        '職場環境は専門家と、採用の見極めは採用支援で、並行して進める',
        '職員の声を集め、経営者の見立てとのずれを確かめる'
      ],
      cta: '優先順位を整理する相談をする'
    },
    apply: {
      code: 'D', name: '応募確保型', route: 'self',
      title: 'そもそも応募が集まりにくい状態です',
      lead: '定着よりも手前の、応募の段階に課題が集まっています。求人の条件を見直す前に、「この職場ならでは」の魅力が言葉になっているかを確かめることをおすすめします。働く職員が感じている魅力は、求職者に届く強い言葉になります。',
      next: [
        '職員が感じている職場の魅力を集めて言葉にする（診断02）',
        '求人票や採用ページの伝え方を見直す',
        '応募が増えたときに備え、見極めの基準もそろえておく'
      ],
      cta: '採用の伝え方について相談する'
    },
    watch: {
      code: 'E', name: '予兆型', route: 'lead',
      title: '大きな課題はまだ表に出ていませんが、気をつけたい兆しがあります',
      lead: '今すぐ大きな手を打つ段階ではありませんが、いくつかの領域に注意したい兆しが見られます。小さいうちに手を打つほど、少ない負担で済みます。',
      next: [
        'いちばん点数が高い領域から、早めに確認する',
        '職員の声を匿名で集め、見立てが合っているか確かめる',
        '半年後にもう一度チェックし、変化を比べる'
      ],
      cta: '気になる点を相談する'
    },
    stable: {
      code: 'F', name: '安定型', route: 'self',
      title: '採用・定着の土台が、比較的整っています',
      lead: '大きな課題は見られませんでした。この状態を支えている「職場の強み」は、採用でいちばん伝えるべき魅力でもあります。強みを言葉にして、合う人に選ばれる採用につなげましょう。',
      next: [
        '長く働く職員が感じている魅力を言葉にする（診断02）',
        'その魅力を、求人票や面接で伝えられるようにする',
        '半年後にもう一度チェックし、状態を確かめる'
      ],
      cta: '強みを採用に活かす相談をする'
    }
  };

  /* ---- 帯 ---- */
  function band(score) {
    if (score >= TH.alert) return { id: 'alert', label: '要対策' };
    if (score >= TH.good) return { id: 'caution', label: '注意' };
    return { id: 'good', label: '良好' };
  }

  function domainById(id) {
    for (var i = 0; i < DOMAINS.length; i++) if (DOMAINS[i].id === id) return DOMAINS[i];
    return null;
  }

  /*
   * score(answers)
   *   answers = {
   *     items:   { q01: 0..3, ... }        // 未回答は 0 扱い（画面側で全問必須にする）
   *     pattern: 'early' | 'middle' | 'any' | 'few' | 'unknown'
   *     reasons: ['rel_boss', ...]          // 最大3つ。4つ以上は先頭3つだけ使う
   *     profile: { industry, size, role }   // 点数には使わない
   *   }
   *   返り値 = {
   *     domains: [{ id, name, group, itemPct, bonus, score, band }],  // DOMAINS の順
   *     groups:  { recruit:{score,top}, org:{...}, mgmt:{...}, ops:{...} } // グループ内の最大
   *     select:  見極め(R2)の点, env: 環境4領域の最大 { id, score }, apply: 応募(R1)の点
   *     ranking: 点数の高い順の領域 id
   *     type:    TYPES のキー,  typeData: TYPES[type]
   *     lead:    結果の中心になる領域 id（watch のときの案内先などに使う）
   *     partners:[{ domain, name, partner }]   // 提携先を案内する領域（50点以上の環境領域。なければ環境の最大）
   *     also:    主たる領域以外で 50 点以上の領域 id（「あわせて気になる点」用）
   *     patternNote: 傾向の解説文（空のこともある）
   *   }
   */
  function score(answers) {
    answers = answers || {};
    var items = answers.items || {};
    var bonus = {};
    DOMAINS.forEach(function (d) { bonus[d.id] = 0; });

    // 傾向の加点
    var pat = null;
    PATTERN.options.forEach(function (o) { if (o.v === answers.pattern) pat = o; });
    if (pat) for (var k in pat.bonus) bonus[k] += pat.bonus[k];

    // 離職理由の加点（最大3つ）
    var picked = (answers.reasons || []).slice(0, REASONS.max);
    REASONS.options.forEach(function (o) {
      if (picked.indexOf(o.v) === -1) return;
      for (var k in o.bonus) bonus[k] += o.bonus[k];
    });

    // 領域ごとの点数（0〜100）
    var domains = DOMAINS.map(function (d) {
      var qs = ITEMS.filter(function (q) { return q.d === d.id; });
      var sum = 0;
      qs.forEach(function (q) {
        var v = Number(items[q.id]);
        sum += (v >= 0 && v <= 3) ? v : 0;
      });
      var itemPct = (sum / (3 * qs.length)) * 100;
      var b = Math.min(bonus[d.id], TH.bonusCap);
      var s = Math.min(100, Math.round(itemPct + b * TH.bonusUnit));
      return { id: d.id, name: d.name, short: d.short, group: d.group,
               itemPct: Math.round(itemPct), bonus: b, score: s, band: band(s) };
    });
    var by = {};
    domains.forEach(function (d) { by[d.id] = d; });

    // グループ（内側の最大）
    var groups = {};
    Object.keys(GROUPS).forEach(function (g) {
      var top = null;
      domains.forEach(function (d) { if (d.group === g && (!top || d.score > top.score)) top = d; });
      groups[g] = { name: GROUPS[g].name, route: GROUPS[g].route, score: top.score, top: top.id, band: top.band };
    });

    // 見極め・環境・応募
    var R2 = by.R2.score, R1 = by.R1.score;
    var envList = ['O1', 'O2', 'M', 'W'].map(function (id) { return by[id]; })
      .sort(function (a, b) { return b.score - a.score; });
    // 環境の代表値: 4領域の最大をそのまま使うと「4つのうちどれか」が有利になり、
    // 見極め（1領域）と公平に比べられない面がある。ただし top2 にすると「環境の1領域だけ深刻」を
    // 見落とすため、検証（設計書 5章）の結果 'max' を採用。
    var E = TH.envMode === 'max' ? envList[0].score
      : Math.round((envList[0].score * TH.envW + envList[1].score * (1 - TH.envW)));
    var ranking = domains.slice().sort(function (a, b) {
      return b.score - a.score || DOMAINS.indexOf(domainById(a.id)) - DOMAINS.indexOf(domainById(b.id));
    }).map(function (d) { return d.id; });
    var top = by[ranking[0]].score;

    // ---- 判定（上から順に見る） ----
    var type, lead;
    if (top < TH.good) {
      type = 'stable'; lead = ranking[0];
    } else if (top < TH.high) {
      type = 'watch'; lead = ranking[0];
    } else if (R1 >= TH.high && R1 === top &&
               (R1 - Math.max(R2, E) >= TH.gap || (R2 < TH.high && E < TH.high))) {
      type = 'apply'; lead = 'R1';
    } else if (R2 >= TH.high && E >= TH.high && Math.abs(R2 - E) < TH.gap) {
      type = 'both'; lead = R2 >= E ? 'R2' : envList[0].id;
    } else if (R2 >= TH.high && R2 > E) {
      type = 'select'; lead = 'R2';
    } else if (E >= TH.high) {
      type = 'env'; lead = envList[0].id;
    } else {
      // ここに来るのは R1 だけが 50 以上で、最大ではない場合など（理論上ほぼない）
      type = 'apply'; lead = 'R1';
    }

    // 提携先の案内（環境領域で 50 以上のもの。なければ環境の最大1つ）
    var partners = envList.filter(function (d) { return d.score >= TH.high; });
    if (!partners.length) partners = [envList[0]];
    partners = partners.map(function (d) {
      return { domain: d.id, name: d.name, partner: domainById(d.id).partner };
    });

    var also = ranking.filter(function (id) { return id !== lead && by[id].score >= TH.high; });

    return {
      version: VERSION,
      domains: domains,
      groups: groups,
      select: R2,
      env: { id: envList[0].id, score: E },
      apply: R1,
      ranking: ranking,
      type: type,
      typeData: TYPES[type],
      lead: lead,
      leadDomain: domainById(lead),
      partners: partners,
      also: also,
      patternNote: pat ? pat.note : '',
      reasons: picked,
      profile: answers.profile || {}
    };
  }

  /*
   * simulate(n) — 回答をランダムに n 通り作り、タイプの出かたを数える（配点の検証用）
   * ブラウザのコンソールで DX01.simulate(100000) と打つ。
   */
  function simulate(n, seed) {
    n = n || 100000;
    var s = seed || 12345;
    function rnd() { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }
    var count = {}; Object.keys(TYPES).forEach(function (t) { count[t] = 0; });
    var leadCount = {};
    for (var i = 0; i < n; i++) {
      var items = {};
      // 事業所ごとの「全体の厳しさ」を少し持たせる（全問ばらばらだと平均に寄りすぎるため）
      var base = rnd() * 3;
      ITEMS.forEach(function (q) {
        var v = Math.round(base + (rnd() - 0.5) * 2.4);
        items[q.id] = Math.max(0, Math.min(3, v));
      });
      var pat = PATTERN.options[Math.floor(rnd() * PATTERN.options.length)].v;
      var rs = [];
      var k = Math.floor(rnd() * 4);
      while (rs.length < k) {
        var r = REASONS.options[Math.floor(rnd() * REASONS.options.length)].v;
        if (rs.indexOf(r) === -1) rs.push(r);
      }
      var res = score({ items: items, pattern: pat, reasons: rs });
      count[res.type]++;
      leadCount[res.lead] = (leadCount[res.lead] || 0) + 1;
    }
    var pct = {};
    Object.keys(count).forEach(function (t) { pct[t] = (count[t] / n * 100).toFixed(1) + '%'; });
    var lp = {};
    Object.keys(leadCount).forEach(function (t) { lp[t] = (leadCount[t] / n * 100).toFixed(1) + '%'; });
    return { n: n, types: pct, lead: lp };
  }

  global.DX01 = {
    VERSION: VERSION, TH: TH,
    PROFILE: PROFILE, SCALE: SCALE, GROUPS: GROUPS, DOMAINS: DOMAINS, ITEMS: ITEMS,
    PATTERN: PATTERN, REASONS: REASONS, TYPES: TYPES,
    score: score, band: band, domainById: domainById, simulate: simulate
  };
})(typeof window !== 'undefined' ? window : this);
