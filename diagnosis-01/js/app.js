/*
 * 診断01｜採用・定着課題チェック — 画面の動き
 * 設問・判定は logic.js（window.DX01）が持つ。ここは「見せる」「集める」だけ。
 */
(function () {
  'use strict';

  /* 相談ボタンの行き先（フォーム・LINE など）。空の間は「準備中」と表示する */
  var CONTACT_URL = '';

  var D = window.DX01;
  var STORE = 'dx01-v1';
  var PAGE_SIZE = 5;
  var SEC_PER_Q = 13;       // 残り時間の目安（1問あたりの秒数）
  var GROUP_ORDER = ['recruit', 'org', 'mgmt', 'ops'];

  var params = new URLSearchParams(location.search);
  var capture = params.get('capture') === '1';
  if (capture) document.documentElement.classList.add('no-anim');
  var reduce = capture || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var noSave = false;       // デモ・画面ジャンプのときは保存しない
  var lastResult = null;
  var resumeStep = null;

  var state = fresh();
  function fresh() { return { step: 'intro', page: 0, profile: {}, items: {}, pattern: null, reasons: [] }; }

  /* ---------- 小道具 ---------- */
  function $(s, root) { return (root || document).querySelector(s); }
  function $$(s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pages() { return Math.ceil(D.ITEMS.length / PAGE_SIZE); }
  function pageItems(p) { return D.ITEMS.slice(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE); }
  function itemDone(id) { return state.items[id] !== undefined && state.items[id] !== null; }

  /* ---------- 保存 ---------- */
  function save() {
    if (noSave) return;
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* 保存できなくても続行 */ }
  }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(STORE) || 'null');
      if (s && typeof s === 'object') {
        var f = fresh();
        f.step = s.step || 'intro'; f.page = s.page || 0;
        f.profile = s.profile || {}; f.items = s.items || {};
        f.pattern = s.pattern || null; f.reasons = s.reasons || [];
        return f;
      }
    } catch (e) { /* 読めなければ新規 */ }
    return null;
  }
  function clearSaved() { try { localStorage.removeItem(STORE); } catch (e) { /* noop */ } }

  /* ---------- 進み具合 ---------- */
  function requiredCount() { return D.PROFILE.length + D.ITEMS.length + 1; }
  function answeredCount() {
    var n = 0;
    D.PROFILE.forEach(function (q) { if (state.profile[q.id]) n++; });
    D.ITEMS.forEach(function (q) { if (itemDone(q.id)) n++; });
    if (state.pattern) n++;
    return n;
  }
  function updateProgress() {
    var total = requiredCount(), done = answeredCount();
    var pct = Math.round(done / total * 100), rest = total - done;
    $('#progress-pct').textContent = pct + '%';
    $('#progress-rest').textContent = rest === 0 ? 'まもなく完了です' : '残り約' + Math.max(1, Math.ceil(rest * SEC_PER_Q / 60)) + '分';
    $('#progress-fill').style.width = pct + '%';
    $('#progress-bar').setAttribute('aria-valuenow', String(pct));
  }

  /* ---------- 画面の切り替え ---------- */
  function show(step) {
    state.step = step;
    ['intro', 'profile', 'items', 'pattern', 'result'].forEach(function (s) {
      var e = $('#s-' + s);
      e.hidden = (s !== step);
    });
    document.body.setAttribute('data-step', step);
    $('#progress').hidden = !(step === 'profile' || step === 'items' || step === 'pattern');
    updateProgress();
    window.scrollTo(0, 0);
    var h = $('#s-' + step + ' [data-focus]');
    if (h) h.focus({ preventScroll: true });
    if (step !== 'intro') save();   // イントロでは、保存した「途中の位置」を上書きしない
  }

  function go(step, page) {
    if (typeof page === 'number') state.page = page;
    if (step === 'intro') renderIntro();
    if (step === 'profile') renderProfile();
    if (step === 'items') renderItems();
    if (step === 'pattern') renderPattern();
    if (step === 'result') { renderResult(); }
    show(step);
    if (step === 'result') drawChart();
  }

  /* 4グループのアイコン（images/icon-*.png） */
  function icon(g) { return '<img src="images/icon-' + g + '.png" alt="" width="320" height="320">'; }

  /* ---------- 選択肢の部品 ---------- */
  function opt(type, name, value, label, checked, data) {
    return '<label class="opt' + (type === 'checkbox' ? ' check' : '') + '">' +
      '<input type="' + type + '" name="' + esc(name) + '" value="' + esc(value) + '"' + data + (checked ? ' checked' : '') + '>' +
      '<span class="box"><span class="mark" aria-hidden="true"></span><span class="txt">' + esc(label) + '</span></span></label>';
  }
  function navHtml(nextLabel) {
    return '<div class="nav no-print"><button type="button" class="btn btn-ghost" data-act="back">戻る</button>' +
      '<button type="button" class="btn btn-primary" data-act="next" aria-disabled="true">' + nextLabel + '</button></div>' +
      '<p class="nav-msg" role="status" aria-live="polite"></p>';
  }

  /* ---------- 1. イントロ ---------- */
  function renderIntro() {
    var html = '';
    GROUP_ORDER.forEach(function (g) {
      var chips = D.DOMAINS.filter(function (d) { return d.group === g; })
        .map(function (d) { return '<li>' + esc(d.name) + '</li>'; }).join('');
      html += '<div class="area">' + icon(g) + '<span class="area-name">' + esc(D.GROUPS[g].name) + '</span><ul>' + chips + '</ul></div>';
    });
    $('#areas').innerHTML = html;

    var saved = noSave ? null : load();
    var box = $('#resume');
    if (saved && hasProgress(saved)) {
      state = saved;
      resumeStep = saved.step;
      var a = answeredCount(), t = requiredCount();
      var isRes = saved.step === 'result';
      box.innerHTML = '<div class="card resume"><p><strong>前回の続きがあります。</strong>' +
        (isRes ? '前回の結果を表示できます。' : '（' + a + ' / ' + t + ' 問に回答済み）') + '</p>' +
        '<div class="resume-btns"><button type="button" class="btn btn-primary" data-act="resume">' + (isRes ? '前回の結果を見る' : '続きから再開する') + '</button>' +
        '<button type="button" class="btn btn-ghost" data-act="restart">最初からやり直す</button></div></div>';
    } else {
      box.innerHTML = '';
    }
  }
  function hasProgress(s) {
    return Object.keys(s.profile).length > 0 || Object.keys(s.items).length > 0 || !!s.pattern || s.step === 'result';
  }

  /* ---------- 2. 基本情報 ---------- */
  function renderProfile() {
    var html = '<p class="step-label">基本情報</p><h1 class="screen-title" tabindex="-1" data-focus>はじめに、事業所について教えてください</h1>' +
      '<p class="hint">結果の見方の参考にするもので、点数には入りません。</p>';
    D.PROFILE.forEach(function (q) {
      html += '<fieldset class="q" data-q="' + q.id + '"><legend class="q-label">' + esc(q.label) + '</legend><div class="opts">' +
        q.options.map(function (o) {
          return opt('radio', 'profile-' + q.id, o.v, o.label, state.profile[q.id] === o.v, ' data-kind="profile" data-key="' + q.id + '"');
        }).join('') + '</div><p class="q-msg">こちらを選んでください。</p></fieldset>';
    });
    html += navHtml('次へ');
    $('#s-profile').innerHTML = html;
    refreshNav(); markDone();
  }

  /* ---------- 3. 症状チェック ---------- */
  function renderItems() {
    var p = state.page, list = pageItems(p);
    var html = '<p class="step-label">症状チェック　' + (p + 1) + ' / ' + pages() + '</p>' +
      '<h1 class="screen-title" tabindex="-1" data-focus>いまの事業所の状態に、どのくらいあてはまりますか。</h1>' +
      '<p class="instruction">それぞれの文について、いちばん近いものを1つ選んでください。迷ったときは、直感で大丈夫です。</p>';
    list.forEach(function (q) {
      var no = D.ITEMS.indexOf(q) + 1;
      html += '<fieldset class="q" data-q="' + q.id + '"><legend><span class="qno">' + no + '<small> / ' + D.ITEMS.length + '</small></span><span class="qtext">' + esc(q.text) + '</span></legend>' +
        '<div class="scale">' + D.SCALE.map(function (s) {
          var on = state.items[q.id] !== undefined && Number(state.items[q.id]) === s.v;
          return '<label class="opt"><input type="radio" name="item-' + q.id + '" value="' + s.v + '"' + (on ? ' checked' : '') + ' data-kind="item" data-key="' + q.id + '">' +
            '<span class="box"><span class="txt">' + esc(s.label).replace('あまり', 'あまり<br>') + '</span></span></label>';
        }).join('') + '</div><p class="q-msg">こちらを選んでください。</p></fieldset>';
    });
    html += navHtml(p < pages() - 1 ? '次へ' : '次へ');
    $('#s-items').innerHTML = html;
    refreshNav(); markDone();
  }

  /* ---------- 4. 傾向・離職理由 ---------- */
  function renderPattern() {
    var P = D.PATTERN, R = D.REASONS;
    var html = '<p class="step-label">最後の質問</p><h1 class="screen-title" tabindex="-1" data-focus>辞めた職員の傾向を教えてください</h1>' +
      '<p class="hint">見極めの課題か、環境の課題かを分ける手がかりにします。</p>' +
      '<fieldset class="q" data-q="pattern"><legend class="q-label">' + esc(P.label) + '</legend><div class="opts">' +
      P.options.map(function (o) { return opt('radio', 'pattern', o.v, o.label, state.pattern === o.v, ' data-kind="pattern" data-key="pattern"'); }).join('') +
      '</div><p class="q-msg">こちらを選んでください。</p></fieldset>' +
      '<fieldset class="q" data-q="reasons"><legend class="q-label">' + esc(R.label) + '<span class="muted small">（任意）</span></legend>' +
      '<p class="counter" id="reason-counter" aria-live="polite"></p><div class="opts">' +
      R.options.map(function (o) { return opt('checkbox', 'reasons', o.v, o.label, state.reasons.indexOf(o.v) !== -1, ' data-kind="reason" data-key="' + o.v + '"'); }).join('') +
      '</div></fieldset>' + navHtml('結果を見る');
    $('#s-pattern').innerHTML = html;
    updateReasons(); refreshNav(); markDone();
  }
  function updateReasons() {
    var n = state.reasons.length, max = D.REASONS.max;
    var c = $('#reason-counter');
    if (!c) return;
    c.textContent = n + ' / ' + max + ' 選択中' + (n >= max ? '（上限です。変えるときは、ほかの選択を外してください）' : '');
    c.classList.toggle('is-max', n >= max);
    $$('input[data-kind="reason"]').forEach(function (i) { i.disabled = (n >= max && !i.checked); });
  }

  /* ---------- 入力の反映 ---------- */
  function currentComplete() {
    return missingList().length === 0;
  }
  function missingList() {
    var s = state.step, m = [];
    if (s === 'profile') D.PROFILE.forEach(function (q) { if (!state.profile[q.id]) m.push(q.id); });
    else if (s === 'items') pageItems(state.page).forEach(function (q) { if (!itemDone(q.id)) m.push(q.id); });
    else if (s === 'pattern') { if (!state.pattern) m.push('pattern'); }
    return m;
  }
  function refreshNav() {
    var b = $('#s-' + state.step + ' [data-act="next"]');
    if (b) b.setAttribute('aria-disabled', currentComplete() ? 'false' : 'true');
  }
  function markDone() {
    $$('#s-' + state.step + ' .q').forEach(function (f) {
      var id = f.getAttribute('data-q');
      var done = !!f.querySelector('input:checked');
      f.classList.toggle('is-done', done && id !== 'reasons');
      if (done) f.classList.remove('missing');
    });
  }
  function scrollToEl(el, block) {
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: block || 'center' });
  }

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var kind = t.getAttribute('data-kind'), key = t.getAttribute('data-key');
    if (!kind) return;
    var again = false;
    if (kind === 'profile') state.profile[key] = t.value;
    else if (kind === 'item') { again = itemDone(key); state.items[key] = Number(t.value); }
    else if (kind === 'pattern') state.pattern = t.value;
    else if (kind === 'reason') {
      var i = state.reasons.indexOf(key);
      if (t.checked && i === -1 && state.reasons.length < D.REASONS.max) state.reasons.push(key);
      if (!t.checked && i !== -1) state.reasons.splice(i, 1);
      updateReasons();
    }
    save(); updateProgress(); refreshNav(); markDone();
    var msg = $('#s-' + state.step + ' .nav-msg');
    if (msg && currentComplete()) msg.textContent = '';
    if (kind === 'item' && !again) autoAdvance(key);
  });

  /* 答えたら、次の未回答へ自動でスクロール */
  function autoAdvance(id) {
    setTimeout(function () {
      var next = null, found = false;
      pageItems(state.page).forEach(function (q) {
        if (q.id === id) { found = true; return; }
        if (found && !next && !itemDone(q.id)) next = q;
      });
      if (!next) pageItems(state.page).forEach(function (q) { if (!next && !itemDone(q.id)) next = q; });
      var target = next ? $('#s-items [data-q="' + next.id + '"]') : $('#s-items .nav');
      if (target) scrollToEl(target, 'center');
    }, 160);
  }

  /* ---------- ボタン ---------- */
  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!b) return;
    var act = b.getAttribute('data-act');
    if (act === 'start') go('profile');
    else if (act === 'resume') {
      var st = (!resumeStep || resumeStep === 'intro') ? 'profile' : resumeStep;
      if (st === 'result' && answeredCount() < requiredCount()) st = 'pattern';
      go(st);
    }
    else if (act === 'restart') restart();
    else if (act === 'back') back();
    else if (act === 'next') next(b);
    else if (act === 'print') window.print();
    else if (act === 'copy') copyResult();
  });

  function restart() {
    if (!window.confirm('これまでの回答を消して、最初からやり直しますか。')) return;
    clearSaved();
    if (params.has('demo') || params.has('step')) { location.href = location.pathname; return; }
    state = fresh(); lastResult = null;
    go('intro');
  }
  function back() {
    var s = state.step;
    if (s === 'profile') go('intro');
    else if (s === 'items') { if (state.page > 0) go('items', state.page - 1); else go('profile'); }
    else if (s === 'pattern') go('items', pages() - 1);
  }
  function next(btn) {
    var s = state.step;
    if (!currentComplete()) {
      var miss = missingList();
      var first = $('#s-' + s + ' [data-q="' + miss[0] + '"]');
      $$('#s-' + s + ' .q.missing').forEach(function (f) { f.classList.remove('missing'); });
      miss.forEach(function (id) { var f = $('#s-' + s + ' [data-q="' + id + '"]'); if (f) f.classList.add('missing'); });
      $('#s-' + s + ' .nav-msg').textContent = '答えていない項目が ' + miss.length + ' 件あります。';
      if (first) { scrollToEl(first, 'center'); var inp = $('input', first); if (inp) inp.focus({ preventScroll: true }); }
      return;
    }
    if (s === 'profile') go('items', 0);
    else if (s === 'items') { if (state.page < pages() - 1) go('items', state.page + 1); else go('pattern'); }
    else if (s === 'pattern') go('result');
  }

  /* ---------- 5. 結果 ---------- */
  function answersFromState() {
    return { items: state.items, pattern: state.pattern, reasons: state.reasons, profile: state.profile };
  }
  function bandChip(b) { return '<span class="band-chip band-' + b.id + '">' + esc(b.label) + '</span>'; }
  function dom(res, id) { return res.domains.filter(function (d) { return d.id === id; })[0]; }
  function todayJa() { var d = new Date(); return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'; }

  function routeOf(res) {
    var r = res.typeData.route;
    if (r === 'lead') r = (res.leadDomain.group === 'recruit') ? 'self' : 'partner';
    return r;
  }

  function routeDiagram(res) {
    var t = res.type;
    var f = { app: t === 'apply', sel: t === 'select' || t === 'both', env: t === 'env' || t === 'both' };
    var envDom = D.domainById(res.env.id);
    function box(key, title, score, sub) {
      var b = D.band(score);
      return '<div class="rbox' + (f[key] ? ' is-focus' : '') + '"><span class="rbox-title">' + title + '</span>' +
        '<span class="rbox-score">' + score + '</span>' + bandChip(b) +
        '<span class="rbox-sub">' + (sub || '') + '</span>' +
        '<span class="rbox-flag">' + (f[key] ? '課題の中心' : '') + '</span></div>';
    }
    var caps = {
      select: '点数が高いのは、採用の入口（人の見極め）の側です。',
      env: '点数が高いのは、入職後の職場の環境の側です。',
      both: '人の見極めと職場の環境の、両方が高めです。',
      apply: '応募の確保が、ほかの領域より高くなっています。',
      watch: 'どちらか一方に偏った課題は、まだ見られません。',
      stable: 'どちらにも、大きな課題は見られません。'
    };
    var three = t === 'apply';
    return '<div class="card"><h2 class="h2">課題は、どちら側にありそうか</h2>' +
      '<div class="route-diagram' + (three ? ' three' : '') + '">' +
      (three ? box('app', '応募の確保', res.apply, '') : '') +
      box('sel', '人の見極め', res.select, '') +
      box('env', '職場の環境', res.env.score, '最も高い領域：' + esc(envDom.name)) +
      '</div><p class="route-caption">' + caps[t] + '</p></div>';
  }

  function chartSVG(res, W) {
    W = Math.max(300, Math.min(640, Math.round(W)));
    var x0 = 2, x1 = W - 94, bw = x1 - x0, y = 28, body = '', gx;
    GROUP_ORDER.forEach(function (g) {
      body += '<line class="c-rule" x1="0" y1="' + y + '" x2="' + W + '" y2="' + y + '"></line>' +
        '<text class="c-ghead" x="' + x0 + '" y="' + (y + 18) + '">' + esc(D.GROUPS[g].name) + '</text>';
      y += 28;
      D.DOMAINS.filter(function (d) { return d.group === g; }).forEach(function (d) {
        var r = dom(res, d.id), w = Math.max(r.score > 0 ? 3 : 0, bw * r.score / 100);
        body += '<text class="c-text" x="' + x0 + '" y="' + (y + 14) + '">' + esc(d.name) + '</text>' +
          '<rect class="c-track" x="' + x0 + '" y="' + (y + 20) + '" width="' + bw + '" height="10"></rect>' +
          '<rect class="bar-' + r.band.id + '" x="' + x0 + '" y="' + (y + 20) + '" width="' + w.toFixed(1) + '" height="10"></rect>' +
          '<text x="' + (x1 + 10) + '" y="' + (y + 33) + '"><tspan class="c-score">' + r.score + '</tspan><tspan class="c-band t-' + r.band.id + '" dx="5">' + esc(r.band.label) + '</tspan></text>';
        y += 48;
      });
      y += 6;
    });
    var H = y;
    var guides = '';
    [[D.TH.good, '注意'], [D.TH.alert, '要対策']].forEach(function (g) {
      gx = (x0 + bw * g[0] / 100).toFixed(1);
      guides += '<line class="c-guide" x1="' + gx + '" y1="18" x2="' + gx + '" y2="' + (H - 6) + '"></line>' +
        '<text class="c-tiny" x="' + gx + '" y="11" text-anchor="middle">' + g[1] + '</text>';
    });
    var label = '6つの領域の点数（0〜100）。' + res.domains.map(function (d) { return d.name + ' ' + d.score + '点（' + d.band.label + '）'; }).join('、');
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(label) + '">' + guides + body + '</svg>';
  }
  function drawChart() {
    var host = $('#chart');
    if (!host || !lastResult || state.step !== 'result') return;
    host.innerHTML = chartSVG(lastResult, host.clientWidth || 320);
  }
  var rz;
  window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(drawChart, 120); });

  function selfCard() {
    return '<section class="card route-card"><h2 class="h2">採用の見直しは、私たちがお手伝いします</h2>' +
      '<p>採用の入口で「この職場に合う人」を見極め、長く働いてもらうための土台づくりをお手伝いします。進め方は、次の3段階です。</p>' +
      '<ol class="flow"><li><b>個別相談</b><span>いまの状況をうかがい、課題を一緒に整理します。</span></li>' +
      '<li><b>診断02　企業の採用基盤・採用準備診断</b><span>自社の価値と、求める人物像を明確にします。</span></li>' +
      '<li><b>診断03　企業・応募者マッチング診断</b><span>応募者との相性を確かめます。</span></li></ol>' +
      '<p>まずはご相談ください。</p></section>';
  }
  function partnerCard(res) {
    return '<section class="card route-card partner"><h2 class="h2">この課題は、専門家へおつなぎします</h2>' +
      '<p>職場の環境に関わる課題は、その分野に詳しい提携先の専門家と進めるのが近道です。該当する領域と、おつなぎできる専門家は次のとおりです。</p>' +
      '<ul class="partner-list">' + res.partners.map(function (p) {
        return '<li>' + icon(D.domainById(p.domain).group) + '<div><span class="pn">' + esc(p.name) + '</span><span class="pp">' + esc(p.partner) + '</span></div></li>';
      }).join('') + '</ul><p>まずはご相談ください。</p></section>';
  }

  function renderResult() {
    var res = D.score(answersFromState());
    lastResult = res;
    var td = res.typeData;
    var route = routeOf(res);
    var html = '<p class="print-only">採用・定着課題チェック　結果　' + todayJa() + '</p>' +
      '<span class="badge">タイプ' + td.code + '｜' + esc(td.name) + '</span>' +
      '<h1 class="result-title" tabindex="-1" data-focus>' + esc(td.title) + '</h1>' +
      '<p class="result-lead">' + esc(td.lead) + '</p>' +
      routeDiagram(res) +
      '<div class="card"><h2 class="h2">6つの領域の点数</h2><p class="muted small">点数が高いほど、課題が大きい可能性があります（0〜100）。</p>' +
      '<div id="chart"></div>' +
      '<p class="chart-note">破線は、点数の目安（35以上が「注意」、60以上が「要対策」）です。</p></div>';

    var top = res.ranking.filter(function (id) { return dom(res, id).score >= D.TH.good; }).slice(0, 3);
    if (top.length) {
      html += '<div class="issues"><h2 class="sec-title">特に気をつけたい領域</h2>';
      top.forEach(function (id) {
        var d = D.domainById(id), r = dom(res, id);
        html += '<article class="issue"><div>' + icon(d.group) + '</div><div><div class="issue-head"><span class="issue-name">' + esc(d.name) + '</span>' +
          bandChip(r.band) + '<span class="issue-score">' + r.score + '点</span></div>' +
          '<p class="issue-summary">' + esc(d.summary) + '</p><p class="issue-detail">' + esc(d.detail) + '</p></div></article>';
      });
      var rest = res.also.filter(function (id) { return top.indexOf(id) === -1; });
      if (rest.length) html += '<p class="also">あわせて気になる領域：' + rest.map(function (id) { return esc(D.domainById(id).name); }).join('、') + '</p>';
      html += '</div>';
    }
    if (res.patternNote) {
      html += '<div class="card"><h2 class="h2">辞めた人の傾向から</h2><p style="margin:0">' + esc(res.patternNote) + '</p></div>';
    }
    html += '<div class="card"><h2 class="h2">次の一歩</h2><ol class="next-list">' +
      td.next.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ol></div>';

    if (route === 'self' || route === 'both') html += selfCard();
    if (route === 'partner' || route === 'both') html += partnerCard(res);

    html += '<div class="card industry"><h2 class="h2">医療・介護の調査から見える離職の理由</h2>' +
      '<h3>介護</h3><ul><li>介護の仕事を辞めた理由では、「職場の人間関係」が毎年上位に挙がっています（介護労働安定センター「介護労働実態調査」）。理念や運営のあり方への不満、収入、将来の見通しも上位です。</li></ul>' +
      '<h3>看護</h3><ul><li>新卒看護師の離職理由として、看護管理者の半数以上が「精神的な不調」を挙げ、「適性への不安」「看護実践能力への不安」が続きます（日本看護協会「2025年 病院看護実態調査」）。</li></ul>' +
      '<ul class="sources"><li>出典：<a href="https://www.kaigo-center.or.jp/content/files/report/2023_jittai_chousagaiyou.pdf" target="_blank" rel="noopener">介護労働安定センター「介護労働実態調査」結果の概要（令和5年度）</a></li>' +
      '<li>出典：<a href="https://www.jil.go.jp/kokunai/topics/mm/20260408b.html" target="_blank" rel="noopener">労働政策研究・研修機構（JILPT）による「2025年 病院看護実態調査」の紹介記事</a></li></ul></div>';

    html += '<div class="card cta-block no-print"><p class="cta-label">' + esc(td.cta) + '</p>' +
      (CONTACT_URL
        ? '<a class="btn btn-primary btn-wide" href="' + esc(CONTACT_URL) + '" target="_blank" rel="noopener">' + esc(td.cta) + '</a>'
        : '<span class="btn btn-primary btn-wide" role="button" aria-disabled="true">お申し込み窓口は準備中です</span><p class="cta-note">受付の準備ができ次第、こちらからご案内します。</p>') +
      '</div>';

    html += '<div class="actions no-print"><button type="button" class="btn btn-ghost" data-act="print">結果を印刷・PDFで保存</button>' +
      '<button type="button" class="btn btn-ghost" data-act="copy">結果をコピー</button>' +
      '<button type="button" class="btn btn-ghost" data-act="restart">最初からやり直す</button></div>';

    $('#s-result').innerHTML = html;
  }

  /* ---------- コピー ---------- */
  function summaryText() {
    var res = lastResult, td = res.typeData;
    var L = ['採用・定着課題チェック　結果（' + todayJa() + '）', '', 'タイプ：タイプ' + td.code + '｜' + td.name, td.title, '', '【6つの領域の点数（0〜100）】'];
    res.domains.forEach(function (d) { L.push(d.name + '：' + d.score + '点（' + d.band.label + '）'); });
    var top = res.ranking.filter(function (id) { return dom(res, id).score >= D.TH.good; }).slice(0, 3);
    if (top.length) {
      L.push('', '【特に気をつけたい領域】');
      top.forEach(function (id) { L.push('・' + D.domainById(id).name + '（' + dom(res, id).score + '点）'); });
      var rest = res.also.filter(function (id) { return top.indexOf(id) === -1; });
      if (rest.length) html += '<p class="also">あわせて気になる領域：' + rest.map(function (id) { return esc(D.domainById(id).name); }).join('、') + '</p>';
      html += '</div>';
    }
    L.push('', '【次の一歩】');
    td.next.forEach(function (n, i) { L.push((i + 1) + '. ' + n); });
    L.push('', '※傾向をつかむための簡易チェックの結果です。事業所の状況を断定するものではありません。');
    return L.join('\n');
  }
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  function copyResult() {
    var text = summaryText();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-999px;top:0';
      document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      toast(ok ? '結果をコピーしました' : 'コピーできませんでした。印刷・保存をご利用ください');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast('結果をコピーしました'); }, fallback);
    } else fallback();
  }

  /* ---------- デモ・画面ジャンプ（確認用） ---------- */
  function demoAnswers(kind) {
    function items(base, over) {
      var o = {}; D.ITEMS.forEach(function (q) { o[q.id] = base; });
      for (var k in over) o[k] = over[k];
      return o;
    }
    var prof = { industry: 'care_facility', size: 's3', role: 'manager' };
    var m = {
      select: { items: items(1, { q04: 3, q05: 3, q06: 3, q07: 3 }), pattern: 'early', reasons: ['gap', 'values'] },
      env:    { items: items(1, { q08: 3, q09: 3, q10: 3, q17: 2, q18: 2, q19: 2 }), pattern: 'middle', reasons: ['rel_boss', 'pay'] },
      both:   { items: items(1, { q04: 3, q05: 3, q06: 2, q07: 2, q08: 3, q09: 3, q10: 2 }), pattern: 'any', reasons: ['rel_boss', 'values'] },
      apply:  { items: items(1, { q01: 3, q02: 3, q03: 3 }), pattern: 'few', reasons: [] },
      watch:  { items: items(1, { q08: 2 }), pattern: 'few', reasons: [] },
      stable: { items: items(1, {}), pattern: 'few', reasons: [] }
    };
    var a = m[kind]; if (!a) return null;
    a.profile = prof; return a;
  }

  /* ---------- 起動 ---------- */
  function init() {
    var demo = params.get('demo'), stepParam = params.get('step');
    var a = demo ? demoAnswers(demo) : null;
    if (a) {
      noSave = true;
      state.profile = a.profile; state.items = a.items; state.pattern = a.pattern; state.reasons = a.reasons;
      go('result');
      return;
    }
    if (stepParam && ['intro', 'profile', 'items', 'pattern'].indexOf(stepParam) !== -1) {
      noSave = true;
      go(stepParam, 0);
      return;
    }
    go('intro');
  }
  init();
})();
