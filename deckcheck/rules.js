// 構築賽套牌規則設定。規則有變動時改這個檔案即可，不用動其他程式。
// 禁卡名單來源：官方 Rules Hub「Constructed Format Legality」(2026-11-23 更新)，請以官方最新公告為準。
window.RULES = {
  // 規則依據：賽事主辦規則 + Core Rules 103（Deck Construction）
  mainDeckMin: 40,         // 主牌組（含指定英雄）須剛好 40 張：超過或未滿都不合法
  mainDeckMax: 40,         // Core Rules 103.3 寫「至少 40」，若要改回，把這裡設成 Infinity
  runeCount: 12,           // 符文牌組張數
  battlefieldCount: 3,     // 戰場張數（名稱不可重複）
  maxCopies: 3,            // 同名牌上限（主牌組＋備牌合計，含指定英雄）
  countSideboardInCopies: true,
  sideboardMax: 10,        // 備牌 0～10 張
  signatureMax: 3,         // 主牌組的簽名牌合計上限；且須與傳奇英雄標籤相同
  // 禁卡表：頁面上可切換。Set 2＝繁體中文賽區第二賽季禁卡表（2026/11/23 生效公告「一」）；
  // Set 4＝公告「一＋二」（第四彈發售後）；Set 5＝公告「一＋二＋三」，與官方 Rules Hub 2026-11-23 版相同
  banLists: {
    set2: {
      label: 'Set 2',
      cards: ['Called Shot', 'Draven, Vanquisher', 'Fight or Flight', 'Scrapheap'],
      battlefields: ['The Dreaming Tree', 'Obelisk of Power', "Reaver's Row"],
    },
    set4: {
      label: 'Set 4',
      cards: [
        'Called Shot', 'Draven, Vanquisher', 'Fight or Flight', 'Scrapheap',
        'Ekko, Recurrent', 'Stealthy Pursuer', 'Stacked Deck',
      ],
      battlefields: ['The Dreaming Tree', 'Obelisk of Power', "Reaver's Row", "The Arena's Greatest", "Aspirant's Climb"],
    },
    set5: {
      label: 'Set 5',
      cards: [
        'Called Shot', 'Draven, Vanquisher', 'Fight or Flight', 'Scrapheap',
        'Ekko, Recurrent', 'Stealthy Pursuer', 'Stacked Deck',
        'Riven, Broken Blade', "Zhonya's Hourglass", 'Stellacorn Herder', 'Nocturne, Horrifying',
        'Rhasa the Sunderer', 'Brynhir Thundersong', 'Dazzling Aurora', 'Baited Hook',
      ],
      battlefields: [
        'The Dreaming Tree', 'Obelisk of Power', "Reaver's Row",
        "The Arena's Greatest", "Aspirant's Climb",
        "Emperor's Dais", 'Star Spring',
      ],
    },
  },
  defaultBanList: { zh: 'set2', ko: 'set5' },
  bannedAsOf: '2026-11-23',
};
