// 構築賽套牌規則設定。規則有變動時改這個檔案即可，不用動其他程式。
// 禁卡名單來源：官方 Rules Hub「Constructed Format Legality」(2026-11-23 更新)，請以官方最新公告為準。
window.RULES = {
  // 規則依據：賽事主辦規則 + Core Rules 103（Deck Construction）
  mainDeckMin: 40,         // 主牌組至少 40 張（含指定英雄），依 Core Rules 103.3
  mainDeckMax: Infinity,   // 若要限制「剛好 40 張」，改成 40
  runeCount: 12,           // 符文牌組張數
  battlefieldCount: 3,     // 戰場張數（名稱不可重複）
  maxCopies: 3,            // 同名牌上限（主牌組＋備牌合計，含指定英雄）
  countSideboardInCopies: true,
  sideboardMax: 10,        // 備牌 0～10 張
  signatureMax: 3,         // 主牌組的簽名牌合計上限；且須與傳奇英雄標籤相同
  bannedAsOf: '2026-11-23',
  bannedCards: [
    'Called Shot', 'Ekko, Recurrent', 'Draven, Vanquisher', 'Fight or Flight', 'Scrapheap',
    'Stealthy Pursuer', 'Stacked Deck', 'Riven, Broken Blade', "Zhonya's Hourglass",
    'Stellacorn Herder', 'Nocturne, Horrifying', 'Rhasa the Sunderer', 'Brynhir Thundersong',
    'Dazzling Aurora', 'Baited Hook',
  ],
  bannedBattlefields: [
    "The Arena's Greatest", "Aspirant's Climb", 'Dreaming Tree', 'Obelisk of Power',
    "Reaver's Row", 'Star Spring', "Emperor's Dais",
  ],
};
