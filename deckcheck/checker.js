// 牌組解析、圖鑑比對、合法性檢查（純邏輯，無 DOM）。
(function () {
  const t = (k, v) => window.I18N.t(k, v);
  // 分段標題（比對前會去掉空白、括號、冒號）
  const HEADERS = {
    Legend: ['legend', '傳奇', '传奇', '英雄傳奇', '傳奇英雄', '전설'],
    Champion: ['champion', 'chosenchampion', '指定英雄', '選定英雄', '选定英雄', '英雄', '英雄單位', '指定英雄單位', '챔피언', '선택된챔피언', '선택한챔피언'],
    'Main Deck': ['main', 'maindeck', '主要牌組', '主要牌组', '主牌組', '主牌组', '主牌堆', '主牌庫', '主套牌', '主卡組', '主牌', '메인덱', '메인'],
    Runes: ['rune', 'runes', 'runedeck', 'runesdeck', 'runepool', '符文', '符文牌組', '符文牌组', '符文牌堆', '符文牌庫', '룬', '룬덱'],
    Battlefields: ['battlefield', 'battlefields', '戰場', '战场', '場地', '전장'],
    Sideboard: ['sideboard', 'sidedeck', 'side', 'sb', '備牌', '备牌', '備用牌組', '备用牌组', '備牌組', '備戰牌組', '사이드보드', '사이드덱'],
    skip: ['unit', 'units', 'spell', 'spells', 'gear', 'gears', '單位', '法術', '裝備', '유닛', '주문', '장비'],
  };
  const headerKey = (w) => w.toLowerCase().replace(/[\s_\-]+/g, '');
  const HEADER_MAP = new Map(Object.entries(HEADERS).flatMap(([sec, words]) => words.map((w) => [headerKey(w), sec])));
  // 系列代號與收集編號（比對時忽略），例如 OGN-045、SFD180a/221、VEN-SP1/006、SFD-R02
  const CODE_RE = /[\[(]?\s*(?:OGN|OGS|SFD|UNL|VEN|RAD)\s*[-–]?\s*(?:SP\d?\s*\/\s*|R|T)?\d{1,3}[a-z]?(?:\*(?=\s*\/))?(?:\s*\/\s*\d{1,3})?\s*[\])]?/gi;
  // 版本註記：【-TC】、(… Promo)、-P)、(Champion)、空括號
  const JUNK_RE = /[【\[(](?:\s*-?\s*(?:TC|SC|CN|EN|TW|P))*\s*[】\])]|\([^()]*(?:promo|champion|英雄)[^()]*\)|-P\)/gi;
  const DOMAIN_WORDS = new Map(Object.entries({
    fury: ['狂怒', '憤怒', '炽烈', '분노'], calm: ['沉著', '沉着', '止靜', '寧靜', '翠意', '平靜', '평정'],
    mind: ['心智', '心靈', '灵光', '정신'], body: ['身軀', '肉體', '坚毅', '육체'],
    chaos: ['混沌', '渾沌', '혼돈'], order: ['秩序', '摧破', '질서'],
  }).flatMap(([d, words]) => words.map((w) => [w.replace('渾', '混'), d])));
  const CN_NUM = { 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 十一: 11, 十二: 12 };
  const SECTION_TYPES = {
    Legend: ['legend'],
    Champion: ['unit'],
    'Main Deck': ['unit', 'spell', 'gear'],
    Sideboard: ['unit', 'spell', 'gear'],
    Runes: ['rune'],
    Battlefields: ['battlefield'],
  };
  const ALT_RARITY = new Set(['showcase', 'overnumbered', 'ultimate', 'alternate art']);

  const VARIANT = { 侯: '候', 岐: '歧', 渾: '混', 裏: '裡', 臺: '台', 爲: '為', 衆: '眾', 着: '著', 啓: '啟' };
  const norm = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[侯岐渾裏臺爲衆着啓]/g, (c) => VARIANT[c]).replace(/[^\p{L}\p{N}]+/gu, '');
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
      // 傳奇常寫成「傳奇名＋英雄名」相連，例如 孤高劍客菲歐拉
      if (c.type === 'legend') {
        for (const [title, hero] of [[c.n, c.tags[0]], [c.nz, c.hz], [c.nk, c.hk]]) {
          if (title && hero) { keys.add(norm(`${title}${hero}`)); keys.add(norm(`${hero}${title}`)); }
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
  // 判斷是不是分段標題；回傳 { section, rest }
  function headerOf(line) {
    const core = line.replace(/[\[\]【】<>=#*•「」]/g, ' ').replace(/^[\s/\-]+/, '')
      .replace(/\([^()]*\)/g, ' ').trim();
    const i = core.indexOf(':');
    const word = (i < 0 ? core : core.slice(0, i)).replace(/\s*[-/]?\s*\d+\s*(?:張|张|장)?\s*$/, '')
      .replace(/^\d+\s*(?:x\s+)?(?=\D)/i, '').trim();
    const section = HEADER_MAP.get(headerKey(word));
    return section ? { section, rest: i < 0 ? '' : core.slice(i + 1).trim() } : null;
  }

  // 解析一行牌張；qty 為 null 表示沒寫張數
  function parseLine(line) {
    const codes = line.match(CODE_RE) || [];
    let s = line.replace(CODE_RE, ' ').replace(JUNK_RE, ' ').replace(/\s+/g, ' ').replace(/^[\s\-•·]+(?=\D)/, '').trim();
    let qty = null;
    // 同名牌分異圖寫成一行：「Calm Rune *4、 *1、 *1」
    const multi = s.match(/^(.*?\S)\s*((?:[*x×]\s*\d{1,2}\s*[、,]\s*)+(?:[*x×]\s*\d{1,2})?)\s*[、,]?$/);
    if (multi) return { qty: multi[2].match(/\d+/g).reduce((n, d) => n + Number(d), 0), query: multi[1].trim(), coded: codes.length > 0 };
    const cn = s.match(/^(十[一二]|[一二兩两三四五六七八九十])\s*(?:張|张)\s*(.+)$/) || null;
    let m;
    if (cn) { qty = CN_NUM[cn[1]]; s = cn[2]; }
    else if ((m = s.match(/^(\d{1,2})\s*(?:[xX×*](?![a-z])|張|张|장)?\s*(\D.*)?$/))) { qty = +m[1]; s = m[2] || ''; }
    else if ((m = s.match(/^[xX×]\s*(\d{1,2})\s+(.+)$/))) { qty = +m[1]; s = m[2]; }
    else if ((m = s.match(/^(.*?\S)\s*[xX×*]\s*(\d{1,2})\s*(?:張|张|장)?$/))) { qty = +m[2]; s = m[1]; }
    else if ((m = s.match(/^(.*?\D)\s*(\d{1,2})\s*(?:張|张|장)$/))) { qty = +m[2]; s = m[1]; }
    else if ((m = s.match(/^(.*[^\d\s-])\s+([1-9]|1[0-2])$/))) { qty = +m[2]; s = m[1]; }
    s = s.replace(/[\s,;:*×]+$/, '').trim();
    if (!s && codes.length) s = codes[0].replace(/[\[\]()\s]/g, '').split('/')[0].toUpperCase().replace(/^([A-Z]{3})-?/, '$1-');
    return { qty, query: s, coded: codes.length > 0 };
  }

  function parseDeck(text) {
    text = String(text || '').normalize('NFKC');
    const link = (text.match(/https?:\/\/\S+/) || [null])[0];
    // 同一行前面有其他文字、後面接「// 分段」時先拆開
    const words = Object.values(HEADERS).flat().filter((w) => !/^(side|sb|main|英雄|主牌)$/.test(w))
      .map((w) => w.replace(/(deck|board|pool)$/, ' ?$1'));
    text = text.replace(new RegExp(`(\\S[^\\n]*?)(//\\s*(?:${words.join('|')})(?![\\p{L}\\p{N}]))`, 'giu'), '$1\n$2');
    let section = 'Main Deck';
    const entries = [];
    const unparsed = [];
    for (const raw of text.split(/\r?\n/)) {
      let line = raw.trim();
      if (!line || /https?:\/\//.test(line) || !/[\p{L}\p{N}]/u.test(line)) continue;
      // 表格格式：分段 <Tab> x張數 <Tab> 英文名 <Tab> 中文名
      const cols = line.split('\t').map((x) => x.trim()).filter(Boolean);
      if (cols.length >= 3 && headerOf(cols[0]) && /^[x×]?\s*\d{1,2}\s*[x×]?$/i.test(cols[1])) {
        const sec = headerOf(cols[0]).section;
        const [query, ...alts] = cols.slice(2).map((x) => parseLine(x).query).filter(Boolean);
        if (query) entries.push({ section: sec === 'skip' ? section : sec, qty: +cols[1].replace(/\D/g, ''), query, alts, raw: line });
        continue;
      }
      if (cols.length === 2 && headerOf(cols[0])) {
        const sec = headerOf(cols[0]).section;
        if (sec !== 'skip') section = sec;
        line = cols[1];
      }
      line = line.replace(/\t+/g, ' ');
      const header = headerOf(line);
      if (header) {
        if (header.section !== 'skip') section = header.section;
        if (!header.rest) continue;
        line = header.rest;
      } else if (line.startsWith('#') || line.startsWith('//')) continue;
      const { qty, query, coded } = parseLine(line);
      if (!query || qty === 0) { if (!query) unparsed.push(line); continue; }
      // 標題同一行寫的牌（例如「Legend: 安妮」）視為 1 張
      // 沒寫張數但寫了收集編號、或列在戰場段落的行，一定是牌張，算 1 張
      entries.push({ section, qty: qty ?? (header || coded || section === 'Battlefields' ? 1 : null), query, raw: line });
    }
    return { entries, unparsed, link };
  }

  function pickPrimary(cands) {
    return [...cands].sort((a, b) =>
      (ALT_RARITY.has(a.rar) - ALT_RARITY.has(b.rar)) || a.code.localeCompare(b.code))[0];
  }

  const look = (index, k, pred) => (index.get(k) || []).filter(pred);

  function matchEntry(e, index) {
    const types = SECTION_TYPES[e.section] || [];
    const k = norm(e.query);
    let cands = look(index, k, (c) => types.includes(c.type));
    // 同一行有英文與中文兩欄時，第一欄對不到就試下一欄
    if (!cands.length && e.alts?.length) {
      const [next, ...rest] = e.alts;
      const hit = matchEntry({ ...e, query: next, alts: rest }, index);
      if (hit.status !== 'not_found') return hit;
    }
    if (!cands.length && e.section === 'Legend') {
      // 「英雄名 - 傳奇名」「英雄名, 傳奇名 - Starter」等寫法：逐段比對傳奇名
      const parts = e.query.split(/\s+[-–—]\s+|\s*[,|:()]\s*/).map((x) => x.trim()).filter((x) => x && !/^starter$/i.test(x));
      const tries = [parts.join(' '), ...[...parts].reverse()];
      for (const q of tries) {
        cands = look(index, norm(q), (c) => c.type === 'legend');
        if (cands.length) break;
      }
      for (const q of cands.length ? [] : tries) {
        cands = index.get('legend-tag:' + norm(q)) || [];
        if (!cands.length) {
          // 例如寫「凱莎」：找同名英雄單位，再用其英雄標籤找傳奇
          const names = new Set(look(index, norm(q), (c) => c.super.includes('champion')).map((c) => c.tags[0]));
          cands = [...names].flatMap((n) => index.get('legend-tag:' + norm(n)) || []);
        }
        if (cands.length) break;
      }
    }
    // 符文段落只寫流派名稱（例如「6 混沌」「6 Calm」）
    if (!cands.length && e.section === 'Runes') {
      const d = DOMAIN_WORDS.get(k.replace(/符文$/, ''));
      cands = look(index, d ? d + 'rune' : k + 'rune', (c) => c.type === 'rune');
      if (!cands.length) cands = look(index, k + '符文', (c) => c.type === 'rune');
    }
    // 指定英雄區寫了非單位的牌：當作主牌組
    if (!cands.length && e.section === 'Champion' && look(index, k, (c) => c.type !== 'unit').length) {
      return matchEntry({ ...e, section: 'Main Deck' }, index);
    }
    // 沒有分段標題的牌組：主牌組區裡找不到的，改依卡牌類型歸到符文／戰場
    if (!cands.length && e.section === 'Main Deck') {
      for (const [sec, type] of [['Runes', 'rune'], ['Battlefields', 'battlefield']]) {
        if (look(index, k, (c) => c.type === type).length) return { ...matchEntry({ ...e, section: sec }, index), inferred: true };
      }
    }
    // 符文／戰場段落後面漏寫標題、直接接主牌：歸回主牌組
    if (!cands.length && (e.section === 'Runes' || e.section === 'Battlefields')
      && look(index, k, (c) => SECTION_TYPES['Main Deck'].includes(c.type)).length) {
      return { ...matchEntry({ ...e, section: 'Main Deck' }, index), inferred: true };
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
    const by = (sec) => rows.filter((r) => (r.section === sec || (sec === 'Main Deck' && r.section === 'Champion')));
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

  // 最後修改時間：ISO 格式，或 RGN 視窗上的在地格式（26/11/25 上午2:47、26. 11. 25. 오전 2:47、11/25/26, 2:47 AM）
  function parseSavedAt(v) {
    if (!v) return null;
    if (/^\d{4}-\d\d-\d\dT/.test(v)) return new Date(v);
    const m = String(v).normalize('NFKC').match(/(\d{1,4})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{1,4})\D*?(上午|下午|오전|오후|AM|PM)?\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (!m) return null;
    const half = (m[4] || m[7] || '').toUpperCase();
    const english = /^(AM|PM)$/.test(half) && m[1].length <= 2;
    let [y, mo, d] = english ? [m[3], m[1], m[2]] : [m[1], m[2], m[3]];
    let h = +m[5];
    if (half) h = (h % 12) + (/下午|오후|PM/.test(half) ? 12 : 0);
    const date = new Date(+y < 100 ? 2000 + +y : +y, +mo - 1, +d, h, +m[6]);
    return Number.isNaN(date.getTime()) ? null : date;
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

  // 沒有標題時能否把某行當傳奇：對得到傳奇，而且不是一張明確的主牌（例如「Draven, Vanquisher」是單位）
  const looksLikeLegend = (e, index) => matchEntry({ ...e, section: 'Legend' }, index).status === 'matched'
    && matchEntry({ ...e, section: 'Main Deck' }, index).status !== 'matched';

  function readRgn(text, index, R) {
    const parsed = parseDeck(text);
    const unparsed = parsed.unparsed;
    // 沒寫張數的行：能對到卡牌就當 1 張，否則視為非牌張文字
    const entries = [];
    for (const e of parsed.entries) {
      if (e.qty !== null) { entries.push(e); continue; }
      const one = { ...e, qty: 1 };
      const asLegend = !entries.length && looksLikeLegend(one, index);
      if (asLegend) entries.push({ ...one, section: 'Legend' });
      else if (matchEntry(one, index).status !== 'not_found') entries.push(one);
      else unparsed.push(e.raw);
    }
    // 沒有「Legend」標題時，第一行若是 1 張且能對到傳奇，視為傳奇
    if (entries.length && !entries.some((e) => e.section === 'Legend') && entries[0].qty === 1 && entries[0].section === 'Main Deck') {
      if (looksLikeLegend(entries[0], index)) entries[0].section = 'Legend';
    }
    const rows = entries.map((e) => matchEntry(e, index));
    // 指定英雄一律計入主牌組。若主牌組本身已滿 40 張又列了同一張，標記起來交由人工確認
    const main = rows.filter((r) => r.section === 'Main Deck');
    if (main.reduce((n, r) => n + r.qty, 0) >= R.mainDeckMin) {
      const have = new Set(main.filter((r) => r.card).map((r) => cardKey(r.card)));
      for (const r of rows.filter((x) => x.section === 'Champion')) {
        if (r.card ? have.has(cardKey(r.card)) : main.some((m) => m.card && r.candidates?.includes(fullName(m.card)))) r.dupChampion = true;
      }
    }
    return { rows, unparsed };
  }

  // opts.source: 'rgn'（預設）或 'topcut'；opts.topcut: { pid: {d} | {error} }
  function analyzePlayer(p, index, R, opts = {}) {
    const source = opts.source || 'rgn';
    const base = { no: p.no, player: p.player, tag: p.tag, dropped: !!p.dropped, overdue: !!p.overdue, lastSavedAt: p.lastSavedAt || null };
    if (!p.deckText || !p.deckText.trim()) {
      // 畫面上有「檢視牌組」但沒讀到內容：是讀取失敗，不是沒交
      return { ...base, verdict: p.hasDeck && p.deckText == null ? 'readfail' : 'nodeck', tcStatus: 'none' };
    }
    const banKey = R.banLists[opts.banList] ? opts.banList : R.defaultBanList.zh;
    R = { ...R, bannedCards: R.banLists[banKey].cards, bannedBattlefields: R.banLists[banKey].battlefields };
    // 主牌組剛好 40 張模式：超過或不足都不合法
    if (opts.exactMain) R.mainDeckMax = R.mainDeckMin;
    const rgn = readRgn(p.deckText, index, R);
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
    // 指定英雄重複列出：若所有問題都來自多算的那張指定英雄，列入待人工確認；另有其他違規仍判不合法
    const dup = rows.filter((r) => r.dupChampion);
    const onlyFromDup = dup.length > 0 && !checkDeck(rows.filter((r) => !r.dupChampion), R).errors.length;
    if (dup.length) check.warnings.push(t('w_dupChampion', { name: dup.map((r) => (r.card ? fullName(r.card) : r.query)).join(t('listSep')) }));
    const unmatched = rows.filter((r) => r.status !== 'matched');
    const verdict = check.errors.length && !onlyFromDup ? 'illegal' : unmatched.length || dup.length ? 'unverified' : 'legal';
    return {
      ...base, verdict, rows, unmatched, unparsed, ...check, rawText: p.deckText,
      // 主牌組張數（含指定英雄）
      dupChampion: dup.length > 0,
      mainCount: rows.filter((r) => (r.section === 'Main Deck' || r.section === 'Champion')).reduce((n, r) => n + r.qty, 0),
      link, tcStatus, tcError, used, compare: cmp, mismatch: !!cmp?.diffs.length,
    };
  }

  window.Checker = { parseSavedAt, analyzePlayer, parseDeck, buildIndex, fullName, topcutLink, decodeShare };
})();
