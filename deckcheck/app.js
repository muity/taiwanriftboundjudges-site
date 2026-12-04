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
  const state = { data: null, topcut: {}, source: 'rgn', results: [], deadline: '', only40: false, exactMain: false, banList: R.defaultBanList[lang] || R.defaultBanList.zh };
  try { const b = localStorage.getItem('rb-banlist-' + lang); if (R.banLists[b]) state.banList = b; } catch (e) {}
  try { state.exactMain = localStorage.getItem('rb-exact-main') === '1'; } catch (e) {}
  try { state.deadline = localStorage.getItem('rb-deadline') || ''; } catch (e) {}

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
    (r.lastSavedAt ? `<span class="tag"> ${esc(t('savedAt', { time: fmtTime(r.lastSavedAt) }))}</span>` : '');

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
      main: state.exactMain || R.mainDeckMin === R.mainDeckMax ? t('exactly', { n: R.mainDeckMin }) : t('atLeast', { n: R.mainDeckMin }),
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

  function playerRow(r) {
    const msgs = [
      ...r.errors.map((m) => `<li class="err">${esc(m)}</li>`),
      ...r.warnings.map((m) => `<li class="warn">${esc(m)}</li>`),
      ...(r.unparsed.length ? [`<li class="warn">${esc(t('ignored', { text: r.unparsed.join(' ｜ ') }))}</li>`] : []),
      ...r.unmatched.map((u) => `<li class="warn">${esc(t(u.status === 'ambiguous' ? 'um_ambiguous' : 'um_notfound', { qty: u.qty, name: u.query }))}</li>`),
      ...(r.tcError ? [`<li class="warn">TopCut：${esc(r.tcError)}</li>`] : []),
      ...(state.source === 'topcut' && r.used !== 'topcut' ? [`<li class="warn">${t('fallbackRgn')}</li>`] : []),
    ].join('');
    return `<div class="row">${who(r)}<span class="pill ${r.verdict}">${VERDICT[r.verdict]}</span>${tcPill(r)}${timeInfo(r)}` +
      (r.legend ? `<span class="tag"> ${esc(t('legendIs', { name: Checker.fullName(r.legend) }))}</span>` : '') +
      `<span class="tag"> ${esc(t('mainCount', { n: r.mainCount }))}</span>` + tcAnchor(r) +
      (msgs ? `<ul class="msgs">${msgs}</ul>` : '') +
      `<details><summary>${t('viewDeck', { src: SRC_LABEL[r.used] })}</summary>${deckTable(r)}</details></div>`;
  }

  const mismatchRow = (r) => `<div class="row">${who(r)}<span class="pill ${r.verdict}">${VERDICT[r.verdict]}</span>${tcAnchor(r)}${diffTable(r)}</div>`;

  function panel(title, list, render, extra = '') {
    return `<section class="panel"><h2>${title} (${list.length})</h2>${extra}` +
      (list.length ? list.map(render).join('') : `<div class="empty">${t('none')}</div>`) + '</section>';
  }

  // ---- 匯出：只含 RGN 與 TopCut 不一致的牌表 ----
  function csvCell(v) {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // 避免試算表把玩家輸入當公式
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function buildCsv() {
    const head = [...t('csvHead'), t('csvSaved'), t('late'), t('overdue'), t('banLabel'), t('csvMain'), t('mainRule')];
    const lines = [head];
    for (const r of state.results.filter((x) => x.mismatch)) {
      for (const d of r.compare.all) {
        lines.push([r.player, r.tag, SEC_LABEL[d.section] || d.section, d.name, d.code, d.rgn, d.tc,
          state.source === 'topcut' ? d.tc : d.rgn, d.rgn !== d.tc ? t('csvDiff') : '', SRC_LABEL[state.source], VERDICT[r.verdict], fmtTime(r.lastSavedAt), isLate(r) ? t('late') : '', r.overdue ? t('overdue') : '', R.banLists[state.banList].label, r.mainCount, t(state.exactMain ? 'exactly' : 'atLeast', { n: R.mainDeckMin })]);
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
    const results = state.results = data.decks.map((p) => Checker.analyzePlayer(p, index, R, { source: state.source, topcut: state.topcut, banList: state.banList, exactMain: state.exactMain }));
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
    const ruleBar = `<div class="switchbar" role="radiogroup" aria-label="${t('mainRule')}"><span>${t('mainRule')}</span>` +
      `<button type="button" role="radio" data-exact="0" aria-checked="${!state.exactMain}">${t('atLeast', { n: R.mainDeckMin })}</button>` +
      `<button type="button" role="radio" data-exact="1" aria-checked="${state.exactMain}">${t('exactly', { n: R.mainDeckMin })}</button></div>` +
      (state.exactMain ? `<p class="sub">${esc(t('exactNote'))}</p>` : '');
    const exact40 = results.filter((r) => r.mainCount === 40);
    const mainBar = `<div class="switchbar" role="radiogroup" aria-label="${t('mainFilter')}"><span>${t('mainFilter')}</span>` +
      `<button type="button" role="radio" data-only40="0" aria-checked="${!state.only40}">${t('showAll')}</button>` +
      `<button type="button" role="radio" data-only40="1" aria-checked="${state.only40}">${t('only40', { n: exact40.length })}</button></div>` +
      (state.only40 ? `<p class="sub">${esc(t('only40Note'))}</p>` : '');
    const deadlineBar = `<div class="switchbar deadline"><label for="deadline">${t('deadline')}</label>
      <input type="datetime-local" id="deadline" value="${esc(state.deadline)}">
      <button type="button" id="clearDeadline">${t('clear')}</button></div>` +
      (state.deadline && noTime.length ? `<p class="sub warnline">${esc(t('noTime', { n: noTime.length }))}</p>` : '');
    // 「剛好 40 張」只篩選下方清單，上方統計維持全部參賽者
    const shown = (list) => (state.only40 ? list.filter((r) => r.mainCount === 40) : list);
    $('out').innerHTML = countWarn + banBar + ruleBar + mainBar + deadlineBar +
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
      `<section class="panel"><h2>${t('sec_tc')}</h2>${tcInfo}</section>` +
      panel(t('sec_mismatch'), shown(mismatch), mismatchRow, exportBar) +
      (overdue.length ? panel(t('sec_overdue'), shown(overdue), (r) => `<div class="row">${who(r)}<span class="pill ${r.verdict}">${VERDICT[r.verdict]}</span>${timeInfo(r)}</div>`) : '') +
      (state.deadline ? panel(t('sec_late'), shown(late), (r) => `<div class="row">${who(r)}<span class="pill ${r.verdict}">${VERDICT[r.verdict]}</span>${timeInfo(r)}</div>`) : '') +
      (readfail.length ? panel(t('sec_readfail'), shown(readfail), (r) => `<div class="row">${who(r)}${r.no ? `<span class="tag"> #${r.no}</span>` : ''}</div>`) : '') +
      panel(t('sec_nodeck'), shown(nodeck), (r) => `<div class="row">${who(r)}</div>`) +
      panel(t('sec_illegal'), shown(illegal), playerRow) +
      panel(t('sec_unverified'), shown(unverified), playerRow) +
      panel(t('sec_legal'), shown(legal), playerRow);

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
    $('out').querySelectorAll('[data-exact]').forEach((btn) => (btn.onclick = () => {
      state.exactMain = btn.dataset.exact === '1';
      try { localStorage.setItem('rb-exact-main', state.exactMain ? '1' : '0'); } catch (e) {}
      render();
    }));
    $('out').querySelectorAll('[data-only40]').forEach((btn) => (btn.onclick = () => {
      state.only40 = btn.dataset.only40 === '1';
      render();
    }));
    $('out').querySelectorAll('[data-src]').forEach((b) => (b.onclick = () => { state.source = b.dataset.src; render(); }));
    if ($('copyTc')) $('copyTc').onclick = () => copyText(topcutScript(pending), $('copyTc'), $('tcFallback'));
    if ($('copyCsv')) $('copyCsv').onclick = () => copyText(buildCsv(), $('copyCsv'), $('csvFallback'));
    if ($('dlCsv')) $('dlCsv').onclick = () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + buildCsv()], { type: 'text/csv' }));
      a.download = `deck-diff-${state.source}.csv`;
      a.click();
    };
  }

  // 接受 decks.json（RGN）與 topcut.json，依內容分辨
  function accept(json) {
    if (Array.isArray(json.decks)) state.data = json;
    else if (json.topcut && typeof json.topcut === 'object') Object.assign(state.topcut, json.topcut);
    else throw new Error(t('badFile'));
  }

  async function load(files) {
    try {
      for (const f of files) accept(JSON.parse(await f.text()));
      if (state.data) render();
      else $('out').innerHTML = `<section class="panel"><div class="empty">${t('needDecks')}</div></section>`;
    } catch (e) {
      $('out').innerHTML = `<section class="panel"><div class="empty">${esc(t('readError', { msg: e.message }))}</div></section>`;
    }
  }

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
