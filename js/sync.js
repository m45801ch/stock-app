(function(window) {
  function getSyncSettings() {
    return {
      gsheetUrl: localStorage.getItem('sync_gsheet_url') || '',
      cfUrl: localStorage.getItem('sync_cf_url') || '',
      lastSyncTime: localStorage.getItem('sync_last_time') || '從未同步'
    };
  }

  function saveSyncSettings(settings) {
    if (settings.gsheetUrl !== undefined) localStorage.setItem('sync_gsheet_url', settings.gsheetUrl.trim());
    if (settings.cfUrl !== undefined) localStorage.setItem('sync_cf_url', settings.cfUrl.trim());
  }

  async function syncToGoogleSheets() {
    const { gsheetUrl } = getSyncSettings();
    if (!gsheetUrl) {
      throw new Error('未設定 Google Sheets Web App 網址');
    }

    const data = await window.StockDB.exportAllData();

    const response = await fetch(gsheetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'upload',
        payload: data
      })
    });

    if (!response.ok) {
      throw new Error('上傳至 Google 試算表失敗，狀態碼: ' + response.status);
    }
    
    const result = await response.json().catch(() => ({}));
    if (result && result.status === 'error') {
      throw new Error(result.message || 'Google Apps Script 執行錯誤');
    }

    localStorage.setItem('sync_last_time', new Date().toLocaleString('zh-TW'));
    return true;
  }

  async function syncFromGoogleSheets() {
    const { gsheetUrl } = getSyncSettings();
    if (!gsheetUrl) {
      throw new Error('未設定 Google Sheets Web App 網址');
    }

    const getUrl = `${gsheetUrl}?action=download`;
    const response = await fetch(getUrl);
    if (!response.ok) throw new Error('雲端下載失敗');
    
    const result = await response.json();
    if (result && result.payload) {
      await window.StockDB.importAllData(result.payload);
      localStorage.setItem('sync_last_time', new Date().toLocaleString('zh-TW'));
      return true;
    } else {
      throw new Error('雲端無備份資料');
    }
  }

  async function syncToCloudflare() {
    const { cfUrl } = getSyncSettings();
    if (!cfUrl) {
      throw new Error('未設定 Cloudflare Worker 網址');
    }

    const data = await window.StockDB.exportAllData();

    const response = await fetch(cfUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'upload',
        payload: data
      })
    });

    if (!response.ok) {
      throw new Error('上傳至 Cloudflare 失敗，狀態碼: ' + response.status);
    }

    const result = await response.json().catch(() => ({}));
    if (result && result.status === 'error') {
      throw new Error(result.message || 'Cloudflare Worker 執行錯誤');
    }

    localStorage.setItem('sync_last_time', new Date().toLocaleString('zh-TW'));
    return true;
  }

  async function syncFromCloudflare() {
    const { cfUrl } = getSyncSettings();
    if (!cfUrl) {
      throw new Error('未設定 Cloudflare Worker 網址');
    }

    const getUrl = `${cfUrl}?action=download`;
    const response = await fetch(getUrl);
    if (!response.ok) {
      throw new Error('自 Cloudflare 讀取失敗，狀態碼: ' + response.status);
    }

    const result = await response.json();
    if (result && result.payload) {
      await window.StockDB.importAllData(result.payload);
      localStorage.setItem('sync_last_time', new Date().toLocaleString('zh-TW'));
      return true;
    } else {
      throw new Error('雲端無備份資料');
    }
  }

  // --- 持股差異檢查：逐檔比對雲端備份與本機，先列差異、確認後才套用選定項目 ---
  async function fetchCloudData() {
    const { gsheetUrl, cfUrl } = getSyncSettings();
    const url = gsheetUrl || cfUrl;
    if (!url) throw new Error('未設定雲端同步網址（Google 試算表或 Cloudflare）');
    const response = await fetch(`${url}?action=download`);
    if (!response.ok) throw new Error('雲端下載失敗，狀態碼: ' + response.status);
    const result = await response.json();
    if (!result || !result.payload) throw new Error('雲端無備份資料');
    return result.payload;
  }

  function holdingsBySymbol(data) {
    const map = {};
    (data.transactions || []).forEach(t => {
      if (!map[t.symbol]) map[t.symbol] = { symbol: t.symbol, shares: 0, txCount: 0 };
      map[t.symbol].shares += (t.type === 'buy' ? Number(t.shares) : -Number(t.shares));
      map[t.symbol].txCount += 1;
    });
    (data.stocks || []).forEach(st => {
      if (!map[st.symbol]) map[st.symbol] = { symbol: st.symbol, shares: 0, txCount: 0 };
      if (st.name) map[st.symbol].name = st.name;
    });
    return map;
  }

  async function checkHoldingsDiff() {
    const cloud = await fetchCloudData();
    const local = await window.StockDB.exportAllData();
    const c = holdingsBySymbol(cloud), l = holdingsBySymbol(local);
    const symbols = [...new Set([...Object.keys(c), ...Object.keys(l)])].sort();
    const rows = symbols.map(sym => ({
      symbol: sym,
      name: (c[sym] && c[sym].name) || (l[sym] && l[sym].name) || sym,
      cloudShares: c[sym] ? c[sym].shares : 0,
      localShares: l[sym] ? l[sym].shares : 0,
      cloudTx: c[sym] ? c[sym].txCount : 0,
      localTx: l[sym] ? l[sym].txCount : 0
    })).map(r => ({ ...r, diff: r.cloudShares - r.localShares, same: r.cloudShares === r.localShares && r.cloudTx === r.localTx }));
    return { rows, cloud };
  }

  // 只套用選定代號：以雲端該檔交易取代本機該檔交易，未選項目不動、不整包覆蓋
  async function applyHoldingsDiff(cloud, symbols) {
    const local = await window.StockDB.exportAllData();
    const keep = (local.transactions || []).filter(t => !symbols.includes(t.symbol));
    const incoming = (cloud.transactions || []).filter(t => symbols.includes(t.symbol));
    const stocks = [...(local.stocks || [])];
    (cloud.stocks || []).forEach(st => {
      if (symbols.includes(st.symbol) && !stocks.some(x => x.symbol === st.symbol && x.groupId === st.groupId)) stocks.push(st);
    });
    await window.StockDB.importAllData({
      groups: local.groups, stocks,
      transactions: [...keep, ...incoming],
      deleted_transactions: local.deleted_transactions
    });
    return true;
  }

  window.StockSync = {
    fetchCloudData,
    checkHoldingsDiff,
    applyHoldingsDiff,
    getSyncSettings,
    saveSyncSettings,
    syncToGoogleSheets,
    syncFromGoogleSheets,
    syncToCloudflare,
    syncFromCloudflare
  };
})(window);
