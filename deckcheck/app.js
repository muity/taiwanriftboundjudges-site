(function () {
  const R = window.RULES;
  const index = Checker.buildIndex(window.CARDS);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const VERDICT = { legal: '合法', illegal: '不合法', unverified: '待人工確認', nodeck: '未交卡表' };
  const SEC_LABEL = { Legend: '傳奇', Champion: '指定英雄', 'Main Deck': '主牌組', Runes: '符文', Battlefields: '戰場', Sideboard: '備牌' };
  const SRC_LABEL = { rgn: 'RGN 文字', topcut: 'TopCut 連結' };
  const inArtifact = !!window.claude;
  const state = { data: null, topcut: {}, source: 'rgn', results: [] };

  $('rules').innerHTML =
    `傳奇 1 張；主牌組 ${R.mainDeckMin === R.mainDeckMax ? R.mainDeckMin : '至少 ' + R.mainDeckMin} 張（含指定英雄，須為與傳奇同英雄標籤的英雄單位）；符文 ${R.runeCount} 張；` +
    `戰場 ${R.battlefieldCount} 張且名稱不同；備牌 0～${R.sideboardMax} 張；同名牌主牌組＋備牌合計至多 ${R.maxCopies} 張（含指定英雄，不同語言或異圖版本視為同卡）；` +
    `所有牌（含符文、備牌）須符合傳奇流派，多流派卡需全部符合、無流派卡不限；` +
    `主牌組簽名牌合計至多 ${R.signatureMax} 張且英雄標籤須與傳奇相同；禁卡名單截至 ${R.bannedAsOf}。規則可在 <code>rules.js</code> 修改。`;

  function who(r) {
    return `<span class="name">${esc(r.player)}<span class="tag">${esc(r.tag)}</span></span>` +
      (r.dropped ? '<span class="pill">已退賽</span>' : '');
  }

  function tcPill(r) {
    if (r.verdict === 'nodeck') return '';
    if (r.mismatch) return '<span class="pill unverified">RGN≠TopCut</span>';
    if (r.tcStatus === 'ok') return '<span class="pill legal">與 TopCut 一致</span>';
    if (r.tcStatus === 'pending') return '<span class="pill">TopCut 尚未抓取</span>';
    if (r.tcStatus === 'error') return '<span class="pill illegal">TopCut 讀取失敗</span>';
    return '<span class="pill">無 TopCut 連結</span>';
  }

  const tcAnchor = (r) => (r.link ? ` <a href="${esc(r.link.url)}" target="_blank" rel="noopener noreferrer">TopCut 連結</a>` : '');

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
          `${c.nz && c.nz !== c.n ? ' · ' + esc(c.nz) : ''}</td></tr>`;
      } else {
        const why = row.status === 'ambiguous' ? '有多個可能：' + esc(row.candidates.join(' / ')) : '圖鑑找不到';
        html += `<tr class="miss"><td class="q">${row.qty}</td><td>${esc(row.query)}</td><td>${why}</td></tr>`;
      }
    }
    if (r.unparsed.length) html += `<tr class="miss"><td></td><td colspan="2">無法解析的行：${esc(r.unparsed.join(' ｜ '))}</td></tr>`;
    return html + '</table>';
  }

  function diffTable(r) {
    const mark = (side) => (state.source === side ? ' ★' : '');
    return `<table><tr><th>區塊</th><th>牌名</th><th class="n">RGN${mark('rgn')}</th><th class="n">TopCut${mark('topcut')}</th></tr>` +
      r.compare.diffs.map((d) => `<tr class="diff"><td>${SEC_LABEL[d.section] || esc(d.section)}</td><td>${esc(d.name)}</td><td class="n">${d.rgn}</td><td class="n">${d.tc}</td></tr>`).join('') +
      '</table>';
  }

  function playerRow(r) {
    const msgs = [
      ...r.errors.map((m) => `<li class="err">${esc(m)}</li>`),
      ...r.warnings.map((m) => `<li class="warn">${esc(m)}</li>`),
      ...(r.unparsed.length ? [`<li class="warn">忽略非牌張文字：${esc(r.unparsed.join(' ｜ '))}</li>`] : []),
      ...r.unmatched.map((u) => `<li class="warn">圖鑑${u.status === 'ambiguous' ? '有歧義' : '找不到'}：${u.qty}x ${esc(u.query)}</li>`),
      ...(r.tcError ? [`<li class="warn">TopCut：${esc(r.tcError)}</li>`] : []),
      ...(state.source === 'topcut' && r.used !== 'topcut' ? ['<li class="warn">沒有可用的 TopCut 牌表，改用 RGN 文字檢查</li>'] : []),
    ].join('');
    return `<div class="row">${who(r)}<span class="pill ${r.verdict}">${VERDICT[r.verdict]}</span>${tcPill(r)}` +
      (r.legend ? `<span class="tag"> 傳奇：${esc(Checker.fullName(r.legend))}</span>` : '') + tcAnchor(r) +
      (msgs ? `<ul class="msgs">${msgs}</ul>` : '') +
      `<details><summary>檢視牌組（${SRC_LABEL[r.used]}）</summary>${deckTable(r)}</details></div>`;
  }

  const mismatchRow = (r) => `<div class="row">${who(r)}<span class="pill ${r.verdict}">${VERDICT[r.verdict]}</span>${tcAnchor(r)}${diffTable(r)}</div>`;

  function panel(title, list, render, extra = '') {
    return `<section class="panel"><h2>${title}（${list.length}）</h2>${extra}` +
      (list.length ? list.map(render).join('') : '<div class="empty">無</div>') + '</section>';
  }

  // ---- 匯出：只含 RGN 與 TopCut 不一致的牌表 ----
  function csvCell(v) {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // 避免試算表把玩家輸入當公式
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function buildCsv() {
    const head = ['玩家', '編號', '區塊', '牌名', '代碼', 'RGN張數', 'TopCut張數', '採用張數', '是否不同', '以誰為準', '判定'];
    const lines = [head];
    for (const r of state.results.filter((x) => x.mismatch)) {
      for (const d of r.compare.all) {
        lines.push([r.player, r.tag, SEC_LABEL[d.section] || d.section, d.name, d.code, d.rgn, d.tc,
          state.source === 'topcut' ? d.tc : d.rgn, d.rgn !== d.tc ? '不同' : '', SRC_LABEL[state.source], VERDICT[r.verdict]]);
      }
    }
    return lines.map((l) => l.map(csvCell).join(',')).join('\r\n');
  }

  async function copyText(text, button, fallbackEl) {
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = '已複製';
    } catch (e) {
      fallbackEl.hidden = false;
      fallbackEl.value = text;
      fallbackEl.select();
      button.textContent = '請手動複製下方文字';
    }
  }

  function topcutScript(pids) {
    return window.EXTRACT_TOPCUT_SRC.replace('const PIDS = []; /*PIDS*/', `const PIDS = ${JSON.stringify(pids)}; /*PIDS*/`);
  }

  function render() {
    const data = state.data;
    if (!data) return;
    const results = state.results = data.decks.map((p) => Checker.analyzePlayer(p, index, R, { source: state.source, topcut: state.topcut }));
    const g = (v) => results.filter((r) => r.verdict === v);
    const nodeck = g('nodeck'), illegal = g('illegal'), unverified = g('unverified'), legal = g('legal');
    const mismatch = results.filter((r) => r.mismatch);
    const linked = results.filter((r) => r.link);
    const pending = [...new Set(results.filter((r) => r.tcStatus === 'pending' || r.tcStatus === 'error').map((r) => r.link.pid).filter(Boolean))];
    const noLink = results.filter((r) => r.verdict !== 'nodeck' && !r.link);

    $('meta').textContent = `${data.eventUrl || ''}　匯出時間：${data.exportedAt ? new Date(data.exportedAt).toLocaleString() : '—'}`;
    const tcInfo = `<div class="howto">牌組內有 TopCut 連結：${linked.length} 人；已取得牌表：${linked.filter((r) => r.tcStatus === 'ok').length} 人；` +
      `有交牌但沒附連結：${noLink.length ? esc(noLink.map((r) => r.player).join('、')) : '無'}。` +
      (linked.length ? `<ul class="links">${linked.map((r) => `<li>${esc(r.player)}：<a href="${esc(r.link.url)}" target="_blank" rel="noopener noreferrer">${esc(r.link.url)}</a></li>`).join('')}</ul>` : '') +
      (pending.length ? `<p>還有 ${pending.length} 副要抓：按下面的按鈕，到 <code>topcut-hk.com</code> 任一頁面的 Console 貼上執行，再把下載的 <code>topcut.json</code> 載入這裡。</p>
        <button type="button" id="copyTc">複製 TopCut 抓取腳本</button><textarea id="tcFallback" class="fallback" hidden readonly></textarea>` : '') + '</div>';

    const exportBar = mismatch.length ? `<div class="howto">匯出內容為不一致玩家的完整牌表，採用張數以「${SRC_LABEL[state.source]}」為準，不同處有標記。
      <p><button type="button" id="copyCsv">複製 CSV</button> ${inArtifact ? '' : '<button type="button" id="dlCsv">下載 CSV</button>'}</p>
      <textarea id="csvFallback" class="fallback" hidden readonly></textarea></div>` : '';

    $('out').innerHTML =
      `<div class="switchbar" role="radiogroup" aria-label="以誰為準"><span>以誰為準</span>
        <button type="button" role="radio" data-src="rgn" aria-checked="${state.source === 'rgn'}">RGN 文字</button>
        <button type="button" role="radio" data-src="topcut" aria-checked="${state.source === 'topcut'}">TopCut 連結</button></div>
      <div class="stats">
        <div class="stat"><b>${results.length}</b><span>參賽者</span></div>
        <div class="stat bad"><b>${nodeck.length}</b><span>未交卡表</span></div>
        <div class="stat bad"><b>${illegal.length}</b><span>套牌不合法</span></div>
        <div class="stat warn"><b>${unverified.length}</b><span>待人工確認</span></div>
        <div class="stat ok"><b>${legal.length}</b><span>合法</span></div>
        <div class="stat warn"><b>${mismatch.length}</b><span>RGN≠TopCut</span></div>
      </div>` +
      `<section class="panel"><h2>TopCut 連結</h2>${tcInfo}</section>` +
      panel('RGN 與 TopCut 不一致（★ 為目前採用）', mismatch, mismatchRow, exportBar) +
      panel('未交卡表', nodeck, (r) => `<div class="row">${who(r)}</div>`) +
      panel('套牌不合法', illegal, playerRow) +
      panel('待人工確認（有牌名比對不到，其餘檢查未發現問題）', unverified, playerRow) +
      panel('合法', legal, playerRow);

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
    else throw new Error('不是 decks.json 或 topcut.json');
  }

  async function load(files) {
    try {
      for (const f of files) accept(JSON.parse(await f.text()));
      if (state.data) render();
      else $('out').innerHTML = '<section class="panel"><div class="empty">已讀入 topcut.json，請再載入 decks.json。</div></section>';
    } catch (e) {
      $('out').innerHTML = `<section class="panel"><div class="empty">無法讀取檔案：${esc(e.message)}</div></section>`;
    }
  }

  $('srcView').textContent = window.EXTRACT_SRC;
  $('copySrc').onclick = async () => {
    try { await navigator.clipboard.writeText(window.EXTRACT_SRC); $('copySrc').textContent = '已複製'; }
    catch (e) { $('srcView').parentElement.open = true; const r = document.createRange(); r.selectNodeContents($('srcView')); getSelection().removeAllRanges(); getSelection().addRange(r); $('copySrc').textContent = '請手動複製下方文字'; }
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
