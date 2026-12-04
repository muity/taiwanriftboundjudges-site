// 牌組解析、圖鑑比對、合法性檢查（純邏輯，無 DOM）。
(function () {
  const t = (k, v) => window.I18N.t(k, v);
  const SECTIONS = ['Legend', 'Champion', 'Main Deck', 'Runes', 'Battlefields', 'Sideboard'];
  // 韓文分段標題
  const SECTION_ALIAS = {
    '전설': 'Legend', '챔피언': 'Champion', '메인 덱': 'Main Deck', '메인덱': 'Main Deck', '룬': 'Runes',
    '전장': 'Battlefields', '사이드보드': 'Sideboard', '사이드 덱': 'Sideboard',
  };
  const SECTION_TYPES = {
    Legend: ['legend'],
    Champion: ['unit'],
    'Main Deck': ['unit', 'spell', 'gear'],
    Sideboard: ['unit', 'spell', 'gear'],
    Runes: ['rune'],
    Battlefields: ['battlefield'],
  };
  const ALT_RARITY = new Set(['showcase', 'overnumbered', 'ultimate', 'alternate art']);

  const norm = (s) => String(s).toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}]+/gu, '');
  const cardKey = (c) => `${c.n}|${c.s || ''}`;
  const fullName = (c) => (c.s ? `${c.n}, ${c.s}` : c.n);

  // ---- 圖鑑索引 ----
  function buildIndex(cards) {
    const index = new Map();
    const add = (k, c) => {
      if (!index.has(k)) index.set(k, []);
      index.get(k).push(c);
    };
    for (const c of cards) {
      const keys = new Set();
      for (const [n, s] of [[c.n, c.s], [c.nz, c.sz], [c.nk, c.sk]]) {
        if (!n) continue;
        keys.add(norm(n));
        if (s) {
          keys.add(norm(`${n} - ${s}`));
          keys.add(norm(`${n} ${s}`));
          keys.add(norm(`${n}, ${s}`));
        }
      }
      for (const k of keys) add(k, c);
      add('code:' + c.code.split('/')[0].toUpperCase(), c);
      // 傳奇可用英雄名（標籤）查詢
      if (c.type === 'legend') for (const t of c.tags) add('legend-tag:' + norm(t), c);
    }
    return index;
  }

  // ---- 牌組文字解析 ----
  function parseDeck(text) {
    text = text || '';
    const link = (text.match(/https?:\/\/\S+/) || [null])[0];
    const alt = [...SECTIONS, ...Object.keys(SECTION_ALIAS)].join('|');
    text = text.replace(new RegExp(`//\\s*(${alt})(?![\\p{L}\\p{N}])`, 'giu'), (_, s) => `\n#SECTION ${s}\n`);
    text = text.replace(new RegExp(`^\\s*(${alt})\\s*:?\\s*$`, 'gim'), (_, s) => `#SECTION ${s}`);
    let section = 'Main Deck';
    const entries = [];
    const unparsed = [];
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('//')) continue;
      if (line.startsWith('#SECTION ')) {
        const name = line.slice(9).trim().toLowerCase();
        section = SECTIONS.find((s) => s.toLowerCase() === name) || SECTION_ALIAS[name] || section;
        continue;
      }
      const m = line.match(/^(\d+)\s*[xX×]?\s+(.+)$/);
      if (m) entries.push({ section, qty: +m[1], query: m[2].trim() });
      else unparsed.push(line);
    }
    return { entries, unparsed, link };
  }

  function pickPrimary(cands) {
    return [...cands].sort((a, b) =>
      (ALT_RARITY.has(a.rar) - ALT_RARITY.has(b.rar)) || a.code.localeCompare(b.code))[0];
  }

  function matchEntry(e, index) {
    const types = SECTION_TYPES[e.section] || [];
    const k = norm(e.query);
    let cands = (index.get(k) || []).filter((c) => types.includes(c.type));
    if (!cands.length && e.section === 'Legend') {
      // 「英雄名 - 傳奇名」或「英雄名, 傳奇名」（例如 Irelia - Blade Dancer、伊瑞莉雅, 舞劍靈使）
      const parts = e.query.split(/\s+[-–—]\s+|\s*[,，|｜]\s*/);
      if (parts.length === 2) cands = (index.get(norm(parts[1])) || []).filter((c) => c.type === 'legend');
    }
    if (!cands.length && e.section === 'Legend') {
      cands = index.get('legend-tag:' + k) || [];
      if (!cands.length) {
        // 例如寫「凱莎」：找同名英雄單位，再用其英雄標籤找傳奇
        const names = new Set((index.get(k) || []).filter((c) => c.super.includes('champion')).map((c) => c.tags[0]));
        cands = [...names].flatMap((t) => index.get('legend-tag:' + norm(t)) || []);
      }
    }
    // 沒有分段標題的牌組：主牌組區裡找不到的，改依卡牌類型歸到符文／戰場
    if (!cands.length && e.section === 'Main Deck') {
      for (const [sec, type] of [['Runes', 'rune'], ['Battlefields', 'battlefield']]) {
        const alt = (index.get(k) || []).filter((c) => c.type === type);
        if (alt.length) return { ...matchEntry({ ...e, section: sec }, index), inferred: true };
      }
    }
    const groups = new Map();
    for (const c of cands) groups.set(cardKey(c), [...(groups.get(cardKey(c)) || []), c]);
    if (groups.size === 1) {
      const list = [...groups.values()][0];
      return { ...e, status: 'matched', card: pickPrimary(list), printings: list.map((c) => c.code).sort() };
    }
    if (groups.size > 1 && e.section === 'Legend') {
      // 只寫英雄名時可能對到多張傳奇；若流派與英雄標籤都相同，對合法性檢查沒有差別，取其一
      const all = [...groups.values()].flat();
      const sig = (c) => [...c.dom].sort().join(',') + '|' + [...c.tags].sort().join(',');
      if (new Set(all.map(sig)).size === 1) {
        return { ...e, status: 'matched', card: pickPrimary(all), printings: all.map((c) => c.code).sort(), legendByHero: true };
      }
    }
    if (groups.size > 1) {
      return { ...e, status: 'ambiguous', candidates: [...groups.values()].map((l) => fullName(l[0])).sort() };
    }
    return { ...e, status: 'not_found' };
  }

  // ---- 合法性檢查 ----
  function checkDeck(rows, R) {
    const errors = [];
    const warnings = [];
    const by = (sec) => rows.filter((r) => r.section === sec || (sec === 'Main Deck' && r.section === 'Champion'));
    const sum = (list) => list.reduce((n, r) => n + r.qty, 0);
    const ok = (list) => list.filter((r) => r.status === 'matched');

    const legendRows = ok(by('Legend'));
    const legendCount = sum(by('Legend'));
    if (legendCount !== 1) errors.push(t('e_legend', { n: legendCount }));
    const legend = legendRows.length === 1 ? legendRows[0].card : null;

    const main = by('Main Deck');
    const side = by('Sideboard');
    const runes = by('Runes');
    const bf = by('Battlefields');

    if (sum(main) < R.mainDeckMin || sum(main) > R.mainDeckMax) {
      const need = R.mainDeckMin === R.mainDeckMax ? `${R.mainDeckMin}`
        : R.mainDeckMax === Infinity ? t('atLeast', { n: R.mainDeckMin }) : `${R.mainDeckMin}～${R.mainDeckMax}`;
      errors.push(t('e_main', { need, n: sum(main) }));
    }
    if (sum(runes) !== R.runeCount) errors.push(t('e_runes', { need: R.runeCount, n: sum(runes) }));
    if (sum(bf) !== R.battlefieldCount) errors.push(t('e_bf', { need: R.battlefieldCount, n: sum(bf) }));
    const bfNames = ok(bf).map((r) => r.card.n);
    if (new Set(bfNames).size !== bfNames.length) errors.push(t('e_bfDup'));
    if (sum(side) > R.sideboardMax) errors.push(t('e_side', { max: R.sideboardMax, n: sum(side) }));

    // 同名牌上限
    const counts = new Map();
    for (const r of ok([...main, ...(R.countSideboardInCopies ? side : [])])) {
      const k = cardKey(r.card);
      counts.set(k, { n: fullName(r.card), q: (counts.get(k)?.q || 0) + r.qty });
    }
    for (const { n, q } of counts.values()) if (q > R.maxCopies) errors.push(t('e_copies', { name: n, n: q, max: R.maxCopies }));

    // 禁卡
    const bannedC = new Set(R.bannedCards.map(norm));
    const bannedB = new Set(R.bannedBattlefields.map(norm));
    for (const r of ok([...main, ...side])) {
      if (bannedC.has(norm(fullName(r.card))) || bannedC.has(norm(r.card.n)) && !r.card.s) {
        errors.push(t('e_banned', { name: fullName(r.card) }));
      }
    }
    for (const r of ok(bf)) if (bannedB.has(norm(r.card.n))) errors.push(t('e_bannedBf', { name: r.card.n }));

    if (legend) {
      // 流派限制
      const identity = new Set(legend.dom);
      const off = (c) => c.dom.filter((d) => d !== 'colorless' && !identity.has(d));
      const offCards = [...new Set(ok([...main, ...side, ...runes, ...bf]).filter((r) => off(r.card).length).map((r) => fullName(r.card)))];
      if (offCards.length) {
        errors.push(t('e_domain', {
          n: offCards.length, dom: legend.dom.join('/'),
          list: offCards.slice(0, 6).join(t('listSep')) + (offCards.length > 6 ? t('etc') : ''),
        }));
      }
      // 指定英雄：主牌組需有與傳奇同英雄名的英雄單位
      const lt = new Set(legend.tags);
      const champs = ok(main).filter((r) => r.card.super.includes('champion') && r.card.tags.some((t) => lt.has(t)));
      if (!champs.length && main.every((r) => r.status === 'matched')) errors.push(t('e_champ', { tags: legend.tags.join('/') }));
      // 簽名牌：主牌組合計至多 R.signatureMax 張；主牌組與備牌的簽名牌英雄標籤都須與傳奇相同
      const sigMain = ok(main).filter((r) => r.card.super.includes('signature'));
      if (sum(sigMain) > R.signatureMax) errors.push(t('e_sigCount', { n: sum(sigMain), max: R.signatureMax }));
      for (const r of ok([...main, ...side])) {
        if (r.card.super.includes('signature') && !r.card.tags.some((t) => lt.has(t))) {
          errors.push(t('e_sigTag', { name: fullName(r.card), tags: r.card.tags.join('/'), legend: legend.tags.join('/') }));
        }
      }
    }
    return { errors: [...new Set(errors)], warnings, legend };
  }

  // ---- TopCut ----
  const TC_SECTIONS = { legend: 'Legend', main: 'Main Deck', rune: 'Runes', battlefield: 'Battlefields', side: 'Sideboard' };

  // 只接受 topcut-hk.com 的牌組連結；pid / d 限定字元（牌組文字是玩家可控的）
  function topcutLink(text) {
    const m = String(text || '').match(/https:\/\/(?:www\.)?topcut-hk\.com\/[A-Za-z-]*\/?riftbound\/deck[?#][^\s<>"']+/i);
    if (!m) return null;
    const url = m[0];
    const pid = (url.match(/[?&]pid=([A-Za-z0-9_-]+)/) || [])[1] || null;
    const d = (url.match(/#d=([A-Za-z0-9_-]+)/) || [])[1] || null;
    return pid || d ? { url, pid, d } : null;
  }

  function decodeShare(d) {
    const b64 = d.replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)), (ch) => ch.charCodeAt(0));
    const deck = JSON.parse(new TextDecoder().decode(bytes)).d;
    if (!deck || typeof deck !== 'object') throw new Error(t('e_badFormat'));
    return deck;
  }

  function topcutRows(deck, index) {
    const rows = [];
    for (const [key, cards] of Object.entries(deck)) {
      const section = TC_SECTIONS[key] || 'Main Deck';
      for (const [code, q] of Object.entries(cards || {})) {
        const e = { section, qty: Number(q) || 0, query: code };
        const cands = index.get('code:' + code.toUpperCase()) || [];
        if (cands.length && TC_SECTIONS[key]) rows.push({ ...e, status: 'matched', card: cands[0], printings: [cands[0].code] });
        else rows.push({ ...e, status: 'not_found', query: TC_SECTIONS[key] ? code : t('e_unknownSec', { code, key }) });
      }
    }
    const order = Object.values(TC_SECTIONS);
    return rows.sort((x, y) => order.indexOf(x.section) - order.indexOf(y.section));
  }

  const legendSig = (c) => 'legend:' + [...c.dom].sort().join(',') + '|' + [...c.tags].sort().join(',');

  // 逐區塊比較兩副牌的張數；回傳有差異的項目
  function compareRows(rgn, tc) {
    // RGN 只寫英雄名時，傳奇以「流派＋英雄標籤」比較
    const looseLegend = rgn.some((r) => r.section === 'Legend' && r.legendByHero);
    const map = new Map();
    const put = (rows, side) => {
      for (const r of rows) {
        const section = r.section === 'Champion' ? 'Main Deck' : r.section;
        const id = r.status !== 'matched' ? 'raw:' + norm(r.query)
          : section === 'Legend' && looseLegend ? legendSig(r.card) : cardKey(r.card);
        const k = section + '#' + id;
        if (!map.has(k)) map.set(k, { section, key: k, name: r.status === 'matched' ? fullName(r.card) : r.query, code: r.card?.code || '', rgn: 0, tc: 0 });
        map.get(k)[side] += r.qty;
      }
    };
    put(rgn, 'rgn');
    put(tc, 'tc');
    const order = Object.keys(SECTION_TYPES);
    const all = [...map.values()].sort((a, b) => order.indexOf(a.section) - order.indexOf(b.section));
    return { all, diffs: all.filter((x) => x.rgn !== x.tc) };
  }

  function readRgn(text, index) {
    const { entries, unparsed } = parseDeck(text);
    // 沒有「Legend」標題時，第一行若是 1 張且能對到傳奇，視為傳奇
    if (entries.length && !entries.some((e) => e.section === 'Legend') && entries[0].qty === 1 && entries[0].section === 'Main Deck') {
      const t = matchEntry({ ...entries[0], section: 'Legend' }, index);
      if (t.status === 'matched') entries[0].section = 'Legend';
    }
    return { rows: entries.map((e) => matchEntry(e, index)), unparsed };
  }

  // opts.source: 'rgn'（預設）或 'topcut'；opts.topcut: { pid: {d} | {error} }
  function analyzePlayer(p, index, R, opts = {}) {
    const source = opts.source || 'rgn';
    const base = { player: p.player, tag: p.tag, dropped: !!p.dropped };
    if (!p.deckText || !p.deckText.trim()) return { ...base, verdict: 'nodeck', tcStatus: 'none' };
    const rgn = readRgn(p.deckText, index);
    const link = topcutLink(p.deckText);

    let tc = null;
    let tcStatus = 'none'; // none 無連結 | pending 尚未抓取 | error | ok
    let tcError = null;
    if (link) {
      const fetched = link.pid ? opts.topcut?.[link.pid] : null;
      const d = link.d || fetched?.d;
      if (!d) {
        tcStatus = fetched?.error ? 'error' : 'pending';
        tcError = fetched?.error || null;
      } else {
        try {
          tc = topcutRows(decodeShare(d), index);
          tcStatus = 'ok';
        } catch (e) {
          tcStatus = 'error';
          tcError = t('e_tcData');
        }
      }
    }
    const cmp = tc ? compareRows(rgn.rows, tc) : null;
    const used = source === 'topcut' && tc ? 'topcut' : 'rgn';
    const rows = used === 'topcut' ? tc : rgn.rows;
    const unparsed = used === 'topcut' ? [] : rgn.unparsed;
    const check = checkDeck(rows, R);
    const unmatched = rows.filter((r) => r.status !== 'matched');
    const verdict = check.errors.length ? 'illegal' : unmatched.length ? 'unverified' : 'legal';
    return {
      ...base, verdict, rows, unmatched, unparsed, ...check, rawText: p.deckText,
      link, tcStatus, tcError, used, compare: cmp, mismatch: !!cmp?.diffs.length,
    };
  }

  window.Checker = { analyzePlayer, parseDeck, buildIndex, fullName, topcutLink, decodeShare };
})();
