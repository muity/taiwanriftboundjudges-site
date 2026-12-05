(function () {
  const R = window.RULES;
  const { lang, t } = window.I18N;
  const index = Checker.buildIndex(window.CARDS);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VERDICT = Object.fromEntries(['legal', 'illegal', 'unverified', 'nodeck', 'readfail'].map((k) => [k, t('v_' + k)]));
  const SEC_LABEL = Object.fromEntries(['Legend', 'Champion', 'Main Deck', 'Runes', 'Battlefields', 'Sideboard'].map((k) => [k, t('s_' + k)]));
  const SRC_LABEL = { rgn: t('src_rgn'), topcut: t('src_topcut') };
  const inArtifact = !!window.claude;
  const state = { data: null, topcut: {}, source: 'rgn', results: [], deadline: '', mainFilter: 'all', sel: new Set(), edits: new Map(), open: new Set(), notice: '', merged: false, banList: R.defaultBanList[lang] || R.defaultBanList.zh };
  try { const b = localStorage.getItem('rb-banlist-' + lang); if (R.banLists[b]) state.banList = b; } catch (e) {}
  try { state.deadline = localStorage.getItem('rb-deadline') || ''; } catch (e) {}

  // 收合的區塊（記在這台瀏覽器）
  state.folded = new Set();
  try { state.folded = new Set(JSON.parse(localStorage.getItem('rb-folded') || '[]')); } catch (e) {}

  const fmtTime = (v) => {
    const d = Checker.parseSavedAt(v);
    return d ? d.toLocaleString(lang === 'ko' ? 'ko-KR' : 'zh-TW', { hour12: false }) : (v || '');
  };
  // 最後修改時間晚於設定的截止時間即為遲交（含已交後又修改）
  function isLate(r) {
    if (!state.deadline || !r.lastSavedAt) return false;
    const saved = Checker.parseSavedAt(r.lastSavedAt);
    return !!saved && saved.getTime() > new Date(state.deadline).getTime();
  }
  const timeInfo = (r) => (isLate(r) ? `<span class="pill late">${t('late')}</span>` : '') +
    (r.lastSavedAt ? `<span class="tag"> ${esc(t('savedAt', { time: fmtTime(r.lastSavedAt) }))}</span>` : '') +
    (r.updatedAt ? `<span class="pill legal">${t('updated')}</span><span class="tag"> ${esc(t('updatedAt', { time: fmtTime(r.updatedAt) }))}</span>` : '');
  const keyOf = (p) => p.player + '\u0001' + p.tag;
  const pickBox = (r) => `<label class="pick"><input type="checkbox" data-sel="${r.i}"${state.sel.has(keyOf(r)) ? ' checked' : ''}> ${t('pickOne')}</label>`;
  const openAttr = (id) => (state.open.has(id) ? ' open' : '');

  // 靜態文字
  document.documentElement.lang = lang === 'ko' ? 'ko' : 'zh-TW';
  document.title = t('title');
  document.querySelectorAll('[data-i18n]').forEach((el) => (el.innerHTML = t(el.dataset.i18n)));
  document.querySelectorAll('[data-lang]').forEach((el) => el.setAttribute('aria-current', String(el.dataset.lang === lang)));

  // 規則說明與目前採用的禁卡表
  function showRules() {
    const list = R.banLists[state.banList];
    const zhName = (n) => {
      const c = window.CARDS.find((x) => Checker.fullName(x) === n);
      return (c && localName(c)) || n;
    };
    $('rules').innerHTML = esc(t('rules', {
      main: R.mainDeckMin === R.mainDeckMax ? t('exactly', { n: R.mainDeckMin }) : t('atLeast', { n: R.mainDeckMin }),
      runes: R.runeCount, bf: R.battlefieldCount, side: R.sideboardMax, copies: R.maxCopies, sig: R.signatureMax, date: R.bannedAsOf,
    })) + `<p><b>${esc(t('banNow', { name: list.label }))}</b><br>${esc(t('banCards'))}${esc(list.cards.map(zhName).join(t('listSep')))}` +
      `<br>${esc(t('banBfs'))}${esc(list.battlefields.map(zhName).join(t('listSep')))}</p>`;
  }

  // 卡牌的在地名稱（韓文版顯示韓文名，中文版顯示中文名）
  function localName(c) {
    const [n, sub] = lang === 'ko' ? [c.nk, c.sk] : [c.nz, c.sz];
    return n && n !== c.n ? (sub && sub !== c.s ? `${n}, ${sub}` : n) : '';
  }

  showRules();

  function who(r) {
    return `<span class="name">${esc(r.player)}<span class="tag">${esc(r.tag)}</span></span>` +
      (r.dropped ? `<span class="pill">${t('dropped')}</span>` : '') +
      (r.overdue ? `<span class="pill late">${t('overdue')}</span>` : '');
  }

  function tcPill(r) {
    if (r.verdict === 'nodeck' || r.verdict === 'readfail') return '';
    if (r.mismatch) return `<span class="pill unverified">${t('p_mismatch')}</span>`;
    if (r.tcStatus === 'ok') return `<span class="pill legal">${t('p_same')}</span>`;
    if (r.tcStatus === 'pending') return `<span class="pill">${t('p_pending')}</span>`;
    if (r.tcStatus === 'error') return `<span class="pill illegal">${t('p_error')}</span>`;
    return `<span class="pill">${t('p_none')}</span>`;
  }

  const tcAnchor = (r) => (r.link ? ` <a href="${esc(r.link.url)}" target="_blank" rel="noopener noreferrer">${t('tcLink')}</a>` : '');

  function deckTable(r) {
    let html = '<table>';
    let last = null;
    for (const row of r.rows) {
      if (row.section !== last) {
        last = row.section;
        html += `<tr class="sec"><td colspan="3">${SEC_LABEL[row.section] || esc(row.section)}</td></tr>`;
      }
      if (row.status === 'matched') {
        const c = row.card;
        html += `<tr><td class="q">${row.qty}</td><td class="thumb">${esc(Checker.fullName(c))}` +
          `<img loading="lazy" src="${esc(c.img)}" alt="" onerror="this.remove()"></td><td>${esc(c.code)}` +
          `${localName(c) ? ' · ' + esc(localName(c)) : ''}</td></tr>`;
      } else {
        const why = esc(row.status === 'ambiguous' ? t('multi', { list: row.candidates.join(' / ') }) : t('notFound'));
        html += `<tr class="miss"><td class="q">${row.qty}</td><td>${esc(row.query)}</td><td>${why}</td></tr>`;
      }
    }
    if (r.unparsed.length) html += `<tr class="miss"><td></td><td colspan="2">${esc(t('unparsed', { text: r.unparsed.join(' ｜ ') }))}</td></tr>`;
    return html + '</table>';
  }

  function diffTable(r) {
    const mark = (side) => (state.source === side ? ' ★' : '');
    return `<table><tr><th>${t('colSection')}</th><th>${t('colCard')}</th><th class="n">RGN${mark('rgn')}</th><th class="n">TopCut${mark('topcut')}</th></tr>` +
      r.compare.diffs.map((d) => `<tr class="diff"><td>${SEC_LABEL[d.section] || esc(d.section)}</td><td>${esc(d.name)}</td><td class="n">${d.rgn}</td><td class="n">${d.tc}</td></tr>`).join('') +
      '</table>';
  }

  // 試改牌表：只在網頁上重新判定，不會寫回 RGN
  function editor(r) {
    const p = state.data.decks[r.i];
    const text = state.edits.get(keyOf(r)) ?? p.deckText ?? '';
    return `<div class="editor"><p class="sub">${esc(t('editNote'))}${r.used === 'topcut' ? ' ' + esc(t('editTopcut')) : ''}</p>
      <textarea class="deckedit" data-text="${r.i}" spellcheck="false" aria-label="${t('editDeck')}">${esc(text)}</textarea>
      <p><button type="button" data-apply="${r.i}">${t('recheck')}</button>
      <button type="button" data-copyedit="${r.i}">${t('copyDeck')}</button>
      ${r.trial ? `<button type="button" data-revert="${r.i}">${t('revert')}</button>` : ''}</p></div>`;
  }

  function playerRow(r) {
    const msgs = [
      ...r.errors.map((m) => `<li class="err">${esc(m)}</li>`),
      ...r.warnings.map((m) => `<li class="warn">${esc(m)}</li>`),
      ...(r.unparsed.length ? [`<li class="warn">${esc(t('ignored', { text: r.unparsed.join(' ｜ ') }))}</li>`] : []),
      ...r.unmatched.map((u) => `<li class="warn">${esc(t(u.status === 'ambiguous' ? 'um_ambiguous' : 'um_notfound', { qty: u.qty, name: u.query }))}</li>`),
      ...(r.tcError ? [`<li class="warn">TopCut：${esc(r.tcError)}</li>`] : []),
      ...(state.source === 'topcut' && r.used !== 'topcut' ? [`<li class="warn">${t('fallbackRgn')}</li>`] : []),
    ].join('');
    return `<div class="row" data-row="${r.i}">${pickBox(r)}${who(r)}<span class="pill ${r.verdict}">${VERDICT[r.verdict]}</span>` +
      `${r.trial ? `<span class="pill unverified">${t('trial')}</span>` : ''}${tcPill(r)}${timeInfo(r)}` +
      (r.legend ? `<span class="tag"> ${esc(t('legendIs', { name: Checker.fullName(r.legend) }))}</span>` : '') +
      `<span class="tag"> ${esc(t('mainCount', { n: r.mainCount }))}</span>` + tcAnchor(r) +
      (msgs ? `<ul class="msgs">${msgs}</ul>` : '') +
      `<details data-open="deck:${r.i}"${openAttr('deck:' + r.i)}><summary>${t('viewDeck', { src: SRC_LABEL[r.used] })}</summary>${deckTable(r)}</details>` +
      `<details data-open="edit:${r.i}" data-editor="${r.i}"${openAttr('edit:' + r.i)}><summary>${t('editDeck')}</summary>` +
      `${state.open.has('edit:' + r.i) ? editor(r) : ''}</details></div>`;
  }

  const mismatchRow = (r) => `<div class="row">${who(r)}<span class="pill ${r.verdict}">${VERDICT[r.verdict]}</span>${tcAnchor(r)}${diffTable(r)}</div>`;

  // 可收合區塊：標題列捲動時固定在上方快捷列下面
  function box(id, title, body) {
    return `<section class="panel" data-panel="${id}"${id === 'sync' ? ' id="sync"' : ''}><h2><button type="button" class="fold" data-fold="${id}" aria-expanded="true"><span>${title}</span></button></h2>` +
      `<div class="body">${body}</div></section>`;
  }
  function panel(id, title, list, render, extra = '') {
    return box(id, `${title} (${list.length})`, extra + (list.length ? list.map(render).join('') : `<div class="empty">${t('none')}</div>`));
  }

  function applyFolds() {
    document.querySelectorAll('section[data-panel]').forEach((s) => {
      const folded = state.folded.has(s.dataset.panel);
      s.classList.toggle('folded', folded);
      s.querySelector('.body').hidden = folded;
      s.querySelector('.fold').setAttribute('aria-expanded', String(!folded));
    });
  }

  // 頁面最上方的快捷列：每個區塊一顆按鈕，收起來的區塊也能隨時點開
  function updateJump() {
    const nav = $('jump');
    nav.hidden = !state.data;
    if (state.data) {
      const left = nav.querySelector('.chips')?.scrollLeft || 0;
      const sections = [...document.querySelectorAll('section[data-panel]')];
      nav.innerHTML = `<button type="button" data-foldall="1">${t('foldAll')}</button><button type="button" data-foldall="">${t('openAll')}</button>` +
        `<div class="chips">` + sections.map((s) => `<button type="button" class="chip${state.folded.has(s.dataset.panel) ? ' off' : ''}" data-jump="${s.dataset.panel}">` +
          `${state.folded.has(s.dataset.panel) ? '▸ ' : ''}${esc(s.querySelector('.fold span').textContent)}</button>`).join('') + '</div>';
      nav.querySelector('.chips').scrollLeft = left;
    }
    document.documentElement.style.setProperty('--jump', (nav.hidden ? 0 : nav.offsetHeight) + 'px');
  }

  function setFolded(ids, folded) {
    ids.forEach((id) => (folded ? state.folded.add(id) : state.folded.delete(id)));
    try { localStorage.setItem('rb-folded', JSON.stringify([...state.folded])); } catch (e) {}
    applyFolds();
    updateJump();
  }

  const sectionOf = (id) => document.querySelector(`section[data-panel="${id}"]`);
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-fold], [data-jump], [data-foldall]');
    if (!btn) return;
    if (btn.dataset.fold !== undefined) {
      const id = btn.dataset.fold;
      const stuck = sectionOf(id).getBoundingClientRect().top < $('jump').offsetHeight;
      setFolded([id], !state.folded.has(id));
      if (stuck) sectionOf(id).scrollIntoView(); // 在長清單中途收合時，停在該區塊標題
    } else if (btn.dataset.jump !== undefined) {
      const id = btn.dataset.jump;
      setFolded([id], false);
      sectionOf(id).scrollIntoView();
    } else {
      setFolded([...document.querySelectorAll('section[data-panel]')].map((s) => s.dataset.panel), !!btn.dataset.foldall);
    }
  });
  window.addEventListener('resize', updateJump);

  // ---- 匯出：只含 RGN 與 TopCut 不一致的牌表 ----
  function csvCell(v) {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // 避免試算表把玩家輸入當公式
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function buildCsv() {
    const head = [...t('csvHead'), t('csvSaved'), t('late'), t('overdue'), t('banLabel'), t('csvMain'), t('updated')];
    const lines = [head];
    for (const r of state.results.filter((x) => x.mismatch)) {
      for (const d of r.compare.all) {
        lines.push([r.player, r.tag, SEC_LABEL[d.section] || d.section, d.name, d.code, d.rgn, d.tc,
          state.source === 'topcut' ? d.tc : d.rgn, d.rgn !== d.tc ? t('csvDiff') : '', SRC_LABEL[state.source], VERDICT[r.verdict], fmtTime(r.lastSavedAt), isLate(r) ? t('late') : '', r.overdue ? t('overdue') : '', R.banLists[state.banList].label, r.mainCount, r.updatedAt ? fmtTime(r.updatedAt) : '']);
      }
    }
    return lines.map((l) => l.map(csvCell).join(',')).join('\r\n');
  }

  async function copyText(text, button, fallbackEl) {
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = t('copied');
    } catch (e) {
      fallbackEl.hidden = false;
      fallbackEl.value = text;
      fallbackEl.select();
      button.textContent = t('copyManual');
    }
  }

  function topcutScript(pids) {
    return window.EXTRACT_TOPCUT_SRC.replace('const PIDS = []; /*PIDS*/', `const PIDS = ${JSON.stringify(pids)}; /*PIDS*/`);
  }

  function render() {
    const data = state.data;
    if (!data) return;
    const results = state.results = data.decks.map((p, i) => {
      const edit = state.edits.get(keyOf(p));
      const r = Checker.analyzePlayer(edit === undefined ? p : { ...p, deckText: edit }, index, R, { source: state.source, topcut: state.topcut, banList: state.banList });
      return { ...r, i, trial: edit !== undefined };
    });
    const overdue = results.filter((r) => r.overdue);
    const g = (v) => results.filter((r) => r.verdict === v);
    const readfail = g('readfail'), late = results.filter(isLate);
    const noTime = results.filter((r) => r.verdict !== 'nodeck' && r.verdict !== 'readfail' && !Checker.parseSavedAt(r.lastSavedAt));
    const nodeck = g('nodeck'), illegal = g('illegal'), unverified = g('unverified'), legal = g('legal');
    const mismatch = results.filter((r) => r.mismatch);
    const linked = results.filter((r) => r.link);
    const pending = [...new Set(results.filter((r) => r.tcStatus === 'pending' || r.tcStatus === 'error').map((r) => r.link.pid).filter(Boolean))];
    const noLink = results.filter((r) => r.verdict !== 'nodeck' && r.verdict !== 'readfail' && !r.link);

    $('meta').textContent = `${data.eventUrl || ''}　${t('exportedAt', { time: data.exportedAt ? new Date(data.exportedAt).toLocaleString(lang === 'ko' ? 'ko-KR' : 'zh-TW') : '—' })}`;
    const tcInfo = `<div class="howto">${esc(t('tcInfo', {
        linked: linked.length, ok: linked.filter((r) => r.tcStatus === 'ok').length,
        noLink: noLink.length ? noLink.map((r) => r.player).join(t('listSep')) : t('none'),
      }))}` +
      (linked.length ? `<ul class="links">${linked.map((r) => `<li>${esc(r.player)}: <a href="${esc(r.link.url)}" target="_blank" rel="noopener noreferrer">${esc(r.link.url)}</a></li>`).join('')}</ul>` : '') +
      (pending.length ? `<p>${t('tcPending', { n: pending.length })}</p>
        <button type="button" id="copyTc">${t('copyTc')}</button><textarea id="tcFallback" class="fallback" hidden readonly></textarea>` : '') + '</div>';

    const exportBar = mismatch.length ? `<div class="howto">${t('exportInfo', { src: SRC_LABEL[state.source] })}
      <p><button type="button" id="copyCsv">${t('copyCsv')}</button> ${inArtifact ? '' : `<button type="button" id="dlCsv">${t('dlCsv')}</button>`}</p>
      <textarea id="csvFallback" class="fallback" hidden readonly></textarea></div>` : '';

    const countWarn = data.registered > results.length
      ? `<section class="panel"><div class="empty warnline">${esc(t('countWarn', { registered: data.registered, found: results.length }))}` +
        `${data.missing?.length ? ' ' + esc(t('countMissing', { list: data.missing.join(t('listSep')) })) : ''}</div></section>` : '';
    const banBar = `<div class="switchbar" role="radiogroup" aria-label="${t('banLabel')}"><span>${t('banLabel')}</span>` +
      Object.entries(R.banLists).map(([k, v]) => `<button type="button" role="radio" data-ban="${k}" aria-checked="${state.banList === k}">${v.label}</button>`).join('') + '</div>';
    // 套牌篩選：合法＝沒有問題；不合法＝可能有問題（違規＋待人工確認）。再按一次取消篩選。未交牌表的人兩邊都不算
    const FILTERS = {
      all: () => true,
      ok: (r) => r.verdict === 'legal',
      bad: (r) => r.verdict === 'illegal' || r.verdict === 'unverified',
    };
    const mainBar = `<div class="switchbar" role="group" aria-label="${t('mainFilter')}"><span>${t('mainFilter')}</span>` +
      ['ok', 'bad'].map((k) => `<button type="button" data-main="${k}" aria-checked="${state.mainFilter === k}" aria-pressed="${state.mainFilter === k}">` +
        `${esc(t('f_' + k, { n: results.filter(FILTERS[k]).length }))}</button>`).join('') + '</div>' +
      (state.mainFilter === 'all' ? '' : `<p class="sub">${esc(t('f_note_' + state.mainFilter))}</p>`);
    const trials = results.filter((r) => r.trial).length;
    const syncPanel = box('sync', t('sec_sync'), `<div class="howto">
      <p>${t('syncHow')}</p>
      <p><b id="selCount">${esc(t('selCount', { n: state.sel.size }))}</b></p>
      <p><button type="button" data-pickall="illegal">${t('pickIllegal')}</button>
      <button type="button" data-pickall="unverified">${t('pickUnverified')}</button>
      <button type="button" data-pickall="">${t('pickClear')}</button>
      <button type="button" id="copyRefetch"${state.sel.size ? '' : ' disabled'}>${t('copyRefetch')}</button>
      <button type="button" id="bulkRefetch" class="primary"></button></p>
      <p id="bulkMsg" hidden></p>
      <textarea id="refetchFallback" class="fallback" hidden readonly></textarea>
      ${state.notice ? `<p class="warnline">${esc(state.notice)}</p>` : ''}
      ${state.merged ? `<p>${esc(t('saveHint'))}</p><p><button type="button" id="copyData">${t('copyData')}</button>
        ${inArtifact ? '' : `<button type="button" id="dlData">${t('dlData')}</button>`}</p><textarea id="dataFallback" class="fallback" hidden readonly></textarea>` : ''}
      ${trials ? `<p class="warnline">${esc(t('trialCount', { n: trials }))}</p>` : ''}
    </div>`);
    const deadlineBar = `<div class="switchbar deadline"><label for="deadline">${t('deadline')}</label>
      <input type="datetime-local" id="deadline" value="${esc(state.deadline)}">
      <button type="button" id="clearDeadline">${t('clear')}</button></div>` +
      (state.deadline && noTime.length ? `<p class="sub warnline">${esc(t('noTime', { n: noTime.length }))}</p>` : '');
    // 篩選只影響下方清單，上方統計維持全部參賽者
    const shown = (list) => list.filter(FILTERS[state.mainFilter]);
    // 判定清單：篩選時整個沒有符合的就不顯示
    const verdictPanel = (id, list, rowFn) => (state.mainFilter === 'all' || shown(list).length ? panel(id, t('sec_' + id), shown(list), rowFn) : '');
    $('out').innerHTML = countWarn + banBar + mainBar + deadlineBar +
      `<div class="switchbar" role="radiogroup" aria-label="${t('sourceLabel')}"><span>${t('sourceLabel')}</span>
        <button type="button" role="radio" data-src="rgn" aria-checked="${state.source === 'rgn'}">${SRC_LABEL.rgn}</button>
        <button type="button" role="radio" data-src="topcut" aria-checked="${state.source === 'topcut'}">${SRC_LABEL.topcut}</button></div>
      <div class="stats">
        <div class="stat"><b>${results.length}</b><span>${t('st_players')}</span></div>
        <div class="stat bad"><b>${nodeck.length}</b><span>${t('st_nodeck')}</span></div>
        <div class="stat bad"><b>${illegal.length}</b><span>${t('st_illegal')}</span></div>
        <div class="stat warn"><b>${unverified.length}</b><span>${t('st_unverified')}</span></div>
        <div class="stat ok"><b>${legal.length}</b><span>${t('st_legal')}</span></div>
        <div class="stat warn"><b>${mismatch.length}</b><span>${t('st_mismatch')}</span></div>
        ${overdue.length ? `<div class="stat bad"><b>${overdue.length}</b><span>${t('overdue')}</span></div>` : ''}
        ${state.deadline ? `<div class="stat bad"><b>${late.length}</b><span>${t('st_late')}</span></div>` : ''}
        ${readfail.length ? `<div class="stat warn"><b>${readfail.length}</b><span>${t('v_readfail')}</span></div>` : ''}
      </div>` +
      syncPanel +
      box('tc', t('sec_tc'), tcInfo) +
      panel('mismatch', t('sec_mismatch'), shown(mismatch), mismatchRow, exportBar) +
      (overdue.length ? panel('overdue', t('sec_overdue'), shown(overdue), (r) => `<div class="row">${who(r)}<span class="pill ${r.verdict}">${VERDICT[r.verdict]}</span>${timeInfo(r)}</div>`) : '') +
      (state.deadline ? panel('late', t('sec_late'), shown(late), (r) => `<div class="row">${who(r)}<span class="pill ${r.verdict}">${VERDICT[r.verdict]}</span>${timeInfo(r)}</div>`) : '') +
      (readfail.length ? verdictPanel('readfail', readfail, (r) => `<div class="row">${pickBox(r)}${who(r)}${r.no ? `<span class="tag"> #${r.no}</span>` : ''}</div>`) : '') +
      verdictPanel('nodeck', nodeck, (r) => `<div class="row">${pickBox(r)}${who(r)}${timeInfo(r)}</div>`) +
      verdictPanel('illegal', illegal, playerRow) +
      verdictPanel('unverified', unverified, playerRow) +
      verdictPanel('legal', legal, playerRow);

    const setDeadline = (v) => {
      state.deadline = v;
      try { localStorage.setItem('rb-deadline', v); } catch (e) {}
      render();
    };
    $('deadline').onchange = (e) => setDeadline(e.target.value);
    $('clearDeadline').onclick = () => setDeadline('');
    showRules();
    $('out').querySelectorAll('[data-ban]').forEach((btn) => (btn.onclick = () => {
      state.banList = btn.dataset.ban;
      try { localStorage.setItem('rb-banlist-' + lang, state.banList); } catch (e) {}
      render();
    }));
    $('out').querySelectorAll('[data-main]').forEach((btn) => (btn.onclick = () => {
      state.mainFilter = state.mainFilter === btn.dataset.main ? 'all' : btn.dataset.main;
      render();
    }));
    bindSync(results);
    $('out').querySelectorAll('[data-src]').forEach((b) => (b.onclick = () => { state.source = b.dataset.src; render(); }));
    if ($('copyTc')) $('copyTc').onclick = () => copyText(topcutScript(pending), $('copyTc'), $('tcFallback'));
    if ($('copyCsv')) $('copyCsv').onclick = () => copyText(buildCsv(), $('copyCsv'), $('csvFallback'));
    if ($('dlCsv')) $('dlCsv').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + buildCsv()], { type: 'text/csv' }));
      a.download = `deck-diff-${state.source}.csv`;
      a.click();
    };
    applyFolds();
    updateJump();
  }

  function refetchScript() {
    const targets = state.data.decks.filter((p) => state.sel.has(keyOf(p))).map(({ player, tag }) => ({ player, tag }));
    // 用函式取代，避免玩家名稱裡的 $ 被當成取代語法
    return window.EXTRACT_SRC.replace('const TARGETS = []; /*TARGETS*/', () => `const TARGETS = ${JSON.stringify(targets)}; /*TARGETS*/`);
  }

  function updateSelCount() {
    $('selCount').textContent = t('selCount', { n: state.sel.size });
    $('copyRefetch').disabled = !state.sel.size;
    $('copyRefetch').textContent = t('copyRefetch');
    updateBulk();
  }

  // 一鍵批量重抓：所有不是「合法」的玩家（退賽且未交的除外），加上手動勾選的
  const needsRefetch = (r) => r.verdict !== 'legal' && !(r.dropped && r.verdict === 'nodeck');
  const bulkKeys = () => new Set([...state.sel, ...state.results.filter(needsRefetch).map(keyOf)]);
  function updateBulk() {
    const n = bulkKeys().size;
    $('bulkRefetch').textContent = t('bulkRefetch', { n });
    $('bulkRefetch').disabled = !n;
  }
  const rgnUrl = () => (/^https:\/\/rgn\.playriftbound\.com\//.test(state.data.eventUrl || '') ? state.data.eventUrl : '');

  async function bulkRefetch() {
    bulkKeys().forEach((k) => state.sel.add(k));
    $('out').querySelectorAll('[data-sel]').forEach((b) => (b.checked = state.sel.has(keyOf(state.results[b.dataset.sel]))));
    updateSelCount();
    const script = refetchScript();
    let copied = true;
    try { await navigator.clipboard.writeText(script); }
    catch (e) {
      copied = false;
      const area = $('refetchFallback');
      area.hidden = false; area.value = script; area.select();
    }
    const url = rgnUrl();
    const msg = $('bulkMsg');
    msg.hidden = false;
    msg.innerHTML = esc(t(copied ? 'bulkDone' : 'bulkManual', { n: state.sel.size })) +
      (url ? ` <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(t('bulkOpen'))}</a>` : '');
    if (copied && url) window.open(url, '_blank', 'noopener'); // 若被瀏覽器擋下，上面的連結可手動開啟
  }

  function bindSync(results) {
    const out = $('out');
    // 勾選不重畫整頁（人數多時才不會卡）
    out.querySelectorAll('[data-sel]').forEach((box) => (box.onchange = () => {
      const k = keyOf(results[box.dataset.sel]);
      if (box.checked) state.sel.add(k); else state.sel.delete(k);
      updateSelCount();
    }));
    out.querySelectorAll('[data-pickall]').forEach((btn) => (btn.onclick = () => {
      if (!btn.dataset.pickall) state.sel.clear();
      else results.filter((r) => r.verdict === btn.dataset.pickall).forEach((r) => state.sel.add(keyOf(r)));
      out.querySelectorAll('[data-sel]').forEach((box) => (box.checked = state.sel.has(keyOf(results[box.dataset.sel]))));
      updateSelCount();
    }));
    $('copyRefetch').onclick = () => copyText(refetchScript(), $('copyRefetch'), $('refetchFallback'));
    $('bulkRefetch').onclick = bulkRefetch;
    updateBulk();
    if ($('copyData')) $('copyData').onclick = () => copyText(JSON.stringify(state.data), $('copyData'), $('dataFallback'));
    if ($('dlData')) $('dlData').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json' }));
      a.download = 'decks.json';
      a.click();
    };
    const bindEditor = (box) => {
      box.querySelectorAll('[data-apply]').forEach((btn) => (btn.onclick = () => {
        const i = btn.dataset.apply;
        const p = state.data.decks[i];
        const text = box.querySelector('textarea').value;
        if (text === (p.deckText ?? '')) state.edits.delete(keyOf(p)); else state.edits.set(keyOf(p), text);
        rerenderAt(i);
      }));
      box.querySelectorAll('[data-revert]').forEach((btn) => (btn.onclick = () => {
        state.edits.delete(keyOf(state.data.decks[btn.dataset.revert]));
        rerenderAt(btn.dataset.revert);
      }));
      box.querySelectorAll('[data-copyedit]').forEach((btn) => (btn.onclick = async () => {
        const area = box.querySelector('textarea');
        try { await navigator.clipboard.writeText(area.value); btn.textContent = t('copied'); }
        catch (e) { area.select(); btn.textContent = t('copyManual'); }
      }));
    };
    out.querySelectorAll('details[data-open]').forEach((d) => d.addEventListener('toggle', () => {
      if (d.open) state.open.add(d.dataset.open); else state.open.delete(d.dataset.open);
      if (d.open && d.dataset.editor !== undefined && !d.querySelector('.editor')) {
        d.insertAdjacentHTML('beforeend', editor(results[d.dataset.editor]));
        bindEditor(d);
      }
    }));
    out.querySelectorAll('details[data-editor]').forEach(bindEditor);
  }

  // 重新判定後，玩家可能換到別的清單：畫面捲到他的新位置
  function rerenderAt(i) {
    render();
    const target = $('out').querySelector(`[data-row="${i}"]`)?.closest('section[data-panel]');
    if (target) setFolded([target.dataset.panel], false);
    $('out').querySelector(`[data-row="${i}"]`)?.scrollIntoView({ block: 'center' });
  }

  // 把重抓的部分資料併入目前名單
  function merge(update) {
    if (!state.data) throw new Error(t('needBase'));
    const eventId = (u) => String(u || '').split('/events/')[1]?.split(/[/?#]/)[0];
    if (eventId(update.eventUrl) !== eventId(state.data.eventUrl)) throw new Error(t('otherEvent'));
    const at = new Map(state.data.decks.map((p, i) => [keyOf(p), i]));
    let changed = 0;
    let same = 0;
    const failed = (update.notFound || []).map((p) => p.player + p.tag);
    for (const u of update.decks) {
      const k = keyOf(u);
      const i = at.get(k);
      if (u.hasDeck && u.deckText == null) { failed.push(u.player + u.tag); continue; }
      if (i === undefined) { state.data.decks.push(u); changed++; continue; }
      const old = state.data.decks[i];
      state.sel.delete(k);
      const norm = (s) => String(s ?? '').replace(/\r/g, '');
      if (norm(old.deckText) === norm(u.deckText) && !!old.dropped === !!u.dropped) { same++; continue; }
      const hadDeck = !!old.deckText;
      state.data.decks[i] = {
        ...old,
        deckText: u.deckText,
        hasDeck: u.hasDeck,
        dropped: u.dropped,
        // 原本就有交牌：保留玩家的提交時間與逾期標記，另記更新時間。原本沒交：這次就是提交時間
        lastSavedAt: hadDeck ? old.lastSavedAt : u.lastSavedAt,
        overdue: hadDeck ? old.overdue : u.overdue,
        updatedAt: hadDeck ? u.lastSavedAt || update.exportedAt : old.updatedAt,
      };
      state.edits.delete(k);
      changed++;
    }
    state.merged = true;
    state.notice = t('merged', { changed, same }) + (failed.length ? ' ' + t('mergeFailed', { list: failed.join(t('listSep')) }) : '');
  }

  // 接受 decks.json（RGN）與 topcut.json，依內容分辨
  function accept(json) {
    if (Array.isArray(json.decks) && json.partial) merge(json);
    else if (Array.isArray(json.decks)) {
      state.data = json;
      state.sel.clear(); state.edits.clear(); state.open.clear();
      state.notice = ''; state.merged = false;
    }
    else if (json.topcut && typeof json.topcut === 'object') Object.assign(state.topcut, json.topcut);
    else throw new Error(t('badFile'));
  }

  async function load(files) {
    try {
      const list = [];
      for (const f of files) list.push(JSON.parse(await f.text()));
      // 同時拖入多個檔案時，部分更新檔排在完整名單之後
      list.sort((x, y) => !!x.partial - !!y.partial).forEach(accept);
      if (state.data) render();
      else $('out').innerHTML = `<section class="panel"><div class="empty">${t('needDecks')}</div></section>`;
    } catch (e) {
      const msg = esc(t('readError', { msg: e.message }));
      if (state.data) { render(); $('out').insertAdjacentHTML('afterbegin', `<section class="panel"><div class="empty warnline">${msg}</div></section>`); }
      else $('out').innerHTML = `<section class="panel"><div class="empty">${msg}</div></section>`;
    }
  }

  applyFolds();
  updateJump();
  $('srcView').textContent = window.EXTRACT_SRC;
  $('copySrc').onclick = async () => {
    try { await navigator.clipboard.writeText(window.EXTRACT_SRC); $('copySrc').textContent = t('copied'); }
    catch (e) { $('srcView').parentElement.open = true; const r = document.createRange(); r.selectNodeContents($('srcView')); getSelection().removeAllRanges(); getSelection().addRange(r); $('copySrc').textContent = t('copyManual'); }
  };

  $('pick').onclick = () => $('file').click();
  $('file').onchange = (e) => { load([...e.target.files]); e.target.value = ''; };
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => load([...e.dataTransfer.files]));

  // 以 http 開啟時，自動載入同資料夾的 decks.json 與 topcut.json
  if (location.protocol.startsWith('http')) {
    const get = (n) => fetch(n, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    Promise.all([get('topcut.json'), get('decks.json')]).then((list) => {
      list.filter(Boolean).forEach((j) => { try { accept(j); } catch (e) {} });
      render();
    });
  }
})();
