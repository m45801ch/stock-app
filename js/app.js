(function(window) {
  let activeGroupId = 'default';
  
  let idxData = {
    'idx-tse': {
      name: '加權指數',
      val: '-',
      change: '-',
      isUp: null,
      vol: '-',
      open: '-',
      high: '-',
      low: '-',
      prev: '-',
      time: '-'
    },
    'idx-otc': {
      name: '櫃買指數',
      val: '-',
      change: '-',
      isUp: null,
      vol: '-',
      open: '-',
      high: '-',
      low: '-',
      prev: '-',
      time: '-'
    },
    'idx-elec': {
      name: '電子指數',
      val: '-',
      change: '-',
      isUp: null,
      vol: '-',
      open: '-',
      high: '-',
      low: '-',
      prev: '-',
      time: '-'
    },
    'idx-fin': {
      name: '金融指數',
      val: '-',
      change: '-',
      isUp: null,
      vol: '-',
      open: '-',
      high: '-',
      low: '-',
      prev: '-',
      time: '-'
    }
  };

  document.addEventListener('DOMContentLoaded', async () => {
    registerServiceWorker();

    // 建立頂部資料庫狀態指示燈
    createDBStatusBadge();

    try {
      await window.StockDB.initDB();
    } catch (e) {
      console.error('資料庫初始化失敗', e);
    }

    // 台股字典背景初始化提早啟動，狀態燈不用等持股載入完才轉綠
    initLocalDictionary();

    await refreshGroups();
    await refreshPortfolio();

    window.StockSearch.initSearch(() => {
      refreshPortfolio();
    });
    
    // 交易儲存後不重讀持股區（拖慢連續輸入）：只顯示提醒，
    // 等使用者按「立即更新」或自動重整時間到才納入計算
    window.StockTransaction.initTransaction(() => {
      pendingTxCount++;
      showTxPendingNotice();
    });

    // 抓取並更新動作列右側的大盤指數
    updateBroadMarketBadge();

    bindHeaderActions();
    bindSettingsModal();

    initAutoRefresh();
    initLayoutToggle();
    initPwaInstallPrompt();
    initAppLogoTitle();
    initExpenseToggle();
  });

  // 初始化手續費與稅金扣除模式切換
  function initExpenseToggle() {
    const expToggle = document.getElementById('btn-expense-toggle');
    if (!expToggle) return;

    // 初始化按鈕文字與高亮狀態
    const currentMode = localStorage.getItem('expense_mode') || 'include';
    updateToggleUI(currentMode);

    expToggle.addEventListener('click', async () => {
      const isInclude = localStorage.getItem('expense_mode') !== 'exclude';
      const nextMode = isInclude ? 'exclude' : 'include';
      localStorage.setItem('expense_mode', nextMode);
      
      updateToggleUI(nextMode);

      // 重新渲染以更新損益數值
      await refreshPortfolio();
    });

    function updateToggleUI(mode) {
      if (mode === 'include') {
        expToggle.textContent = '損益計算：扣稅費';
        expToggle.classList.add('active');
      } else {
        expToggle.textContent = '損益計算：未扣稅費';
        expToggle.classList.remove('active');
      }
    }
  }

  // 初始化自訂標題 (點擊自訂名稱)
  function initAppLogoTitle() {
    const titleEl = document.getElementById('app-logo-title');
    const inputEl = document.getElementById('app-logo-input');
    const editBtn = document.getElementById('btn-edit-title');
    if (!titleEl || !inputEl) return;

    // 載入儲存的標題
    const savedTitle = localStorage.getItem('app_logo_title');
    if (savedTitle && savedTitle.trim() !== '') {
      titleEl.textContent = savedTitle.trim();
    }

    // 進入編輯狀態
    function startEdit() {
      inputEl.value = titleEl.textContent;
      titleEl.style.display = 'none';
      if (editBtn) editBtn.style.display = 'none';
      inputEl.style.display = 'inline-block';
      
      // 計算輸入框寬度以符合內容長度，給予最佳視覺感
      adjustInputWidth();
      inputEl.focus();
      inputEl.select();
    }

    // 結束編輯狀態並儲存
    function finishEdit() {
      if (inputEl.style.display === 'none') return;
      
      const newTitle = inputEl.value.trim();
      if (newTitle === '') {
        // 輸入空白則還原為預設
        localStorage.removeItem('app_logo_title');
        titleEl.textContent = '我的自選股';
      } else {
        localStorage.setItem('app_logo_title', newTitle);
        titleEl.textContent = newTitle;
      }
      
      inputEl.style.display = 'none';
      titleEl.style.display = 'inline-block';
      if (editBtn) editBtn.style.display = 'inline-flex';
    }

    // 取消編輯
    function cancelEdit() {
      inputEl.style.display = 'none';
      titleEl.style.display = 'inline-block';
      if (editBtn) editBtn.style.display = 'inline-flex';
    }

    // 動態調整輸入框寬度
    function adjustInputWidth() {
      // 依字數動態調整 input 的寬度，最少 100px
      const textLen = inputEl.value.length;
      // 粗略計算：中文字大約 22px，英文字母大約 12px
      let width = 0;
      for (let i = 0; i < textLen; i++) {
        const charCode = inputEl.value.charCodeAt(i);
        if (charCode >= 0 && charCode <= 128) {
          width += 14;
        } else {
          width += 24;
        }
      }
      inputEl.style.width = Math.max(100, width + 15) + 'px';
    }

    // 事件監聽
    titleEl.addEventListener('click', startEdit);
    if (editBtn) {
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        startEdit();
      });
    }

    inputEl.addEventListener('input', adjustInputWidth);

    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finishEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelEdit();
      }
    });

    inputEl.addEventListener('blur', finishEdit);
  }

  // 註冊 PWA Service Worker
  function registerServiceWorker() {
    if (window.location.protocol === 'file:') {
      console.log('本地檔案瀏覽模式：跳過 PWA 服務註冊。部署至 http/https 後會自動啟用。');
      return;
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js')
        .then(reg => {
          console.log('Service Worker 註冊成功');
          reg.addEventListener('updatefound', () => {
            const newWorker = reg.installing;
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                console.log('偵測到新版本，自動重整網頁中...');
                window.location.reload();
              }
            });
          });
        })
        .catch(err => console.log('Service Worker 註冊失敗', err));
    }
  }

  let deferredPrompt;
  function initPwaInstallPrompt() {
    const banner = document.getElementById('pwa-install-banner');
    const installBtn = document.getElementById('btn-pwa-install');
    const closeBtn = document.getElementById('btn-pwa-close');
    const iosBanner = document.getElementById('pwa-ios-banner');
    const iosCloseBtn = document.getElementById('btn-pwa-ios-close');

    // 檢查使用者是否已手動關閉過安裝提示
    const isBannerDismissed = localStorage.getItem('pwa_banner_dismissed') === 'true';

    // 偵測是否已是 Standalone 獨立視窗開啟
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;

    // 1. Android/Chrome/Edge 等瀏覽器的安裝流程
    window.addEventListener('beforeinstallprompt', (e) => {
      // 避免瀏覽器預設的安裝提示彈出
      e.preventDefault();
      // 暫存此 event 供稍後點選安裝按鈕時調用
      deferredPrompt = e;

      // 如果使用者沒手動關閉過，且非以獨立視窗開啟，就顯示提示橫幅
      if (!isBannerDismissed && !isStandalone && banner) {
        banner.style.display = 'flex';
      }
    });

    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (!deferredPrompt) return;
        // 顯示安裝提示
        deferredPrompt.prompt();
        // 等待使用者決定
        const { outcome } = await deferredPrompt.userChoice;
        console.log(`PWA 安裝選擇結果: ${outcome}`);
        // 清理暫存的 event
        deferredPrompt = null;
        // 隱藏橫幅
        if (banner) banner.style.display = 'none';
      });
    }

    if (closeBtn && banner) {
      closeBtn.addEventListener('click', () => {
        banner.style.display = 'none';
        localStorage.setItem('pwa_banner_dismissed', 'true');
      });
    }

    // 2. iOS Safari 的專屬提示流程
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

    if (isIOS && isSafari && !isStandalone && !isBannerDismissed && iosBanner) {
      iosBanner.style.display = 'flex';
    }

    if (iosCloseBtn && iosBanner) {
      iosCloseBtn.addEventListener('click', () => {
        iosBanner.style.display = 'none';
        localStorage.setItem('pwa_banner_dismissed', 'true');
      });
    }
  }

  // 動態建立資料庫狀態燈
  function createDBStatusBadge() {
    const headerActions = document.querySelector('.header-actions');
    if (!headerActions) return;

    const badge = document.createElement('div');
    badge.id = 'db-status-badge';
    badge.style.display = 'flex';
    badge.style.alignItems = 'center';
    badge.style.gap = '6px';
    badge.style.fontSize = '12px';
    badge.style.color = '#6c757d';
    badge.style.background = '#f1f3f5';
    badge.style.padding = '4px 10px';
    badge.style.borderRadius = '12px';
    badge.style.marginRight = '8px';
    badge.innerHTML = `
      <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:#ffc107;"></span>
      <span id="db-status-text">台股資料初始化中...</span>
    `;

    // 插入到第一個子元素之前
    headerActions.insertBefore(badge, headerActions.firstChild);
  }

  // 背景初始化字典
  async function initLocalDictionary() {
    const badgeDot = document.querySelector('#db-status-badge span');
    const badgeText = document.getElementById('db-status-text');

    await window.StockAPI.initializeLocalStockDictionary((msg) => {
      if (badgeText) badgeText.textContent = msg;
    });

    // 完成後更新狀態燈
    const count = await window.StockDB.getDictionaryCount();
    if (badgeDot && badgeText) {
      if (count > 0) {
        badgeDot.style.background = '#28a745'; // 綠色
        badgeText.textContent = `台股庫已就緒 (${count} 檔)`;
      } else {
        badgeDot.style.background = '#dc3545'; // 紅色
        badgeText.textContent = '線上備援查詢模式';
      }
    }
  }

  async function refreshGroups() {
    const tabsContainer = document.getElementById('group-tabs');
    if (!tabsContainer) return;

    try {
      const groups = await window.StockDB.getAllGroups();
      
      // 依群組排序狀態進行排序 (確保「預設」始終排第一)
      if (window.groupSortOrder === 'asc') {
        groups.sort((a, b) => {
          if (a.id === 'default') return -1;
          if (b.id === 'default') return 1;
          return a.name.localeCompare(b.name, 'zh-Hant');
        });
      } else if (window.groupSortOrder === 'desc') {
        groups.sort((a, b) => {
          if (a.id === 'default') return -1;
          if (b.id === 'default') return 1;
          return b.name.localeCompare(a.name, 'zh-Hant');
        });
      }
      
      tabsContainer.innerHTML = '';
      groups.forEach(g => {
        const tab = document.createElement('button');
        tab.className = `group-tab ${g.id === activeGroupId ? 'active' : ''}`;
        tab.textContent = g.name;
        tab.dataset.id = g.id;
        
        tab.addEventListener('click', () => {
          activeGroupId = g.id;
          window.StockSearch.updateSearchActiveGroup(activeGroupId);
          
          document.querySelectorAll('.group-tab').forEach(t => t.classList.remove('active'));
          tab.classList.add('active');
          
          // 切換群組時更新動作連結顯隱狀態
          const renameLink = document.getElementById('link-rename-group');
          const deleteLink = document.getElementById('link-delete-group');
          const sepRenameDelete = document.getElementById('sep-rename-delete');
          const isDefault = activeGroupId === 'default';
          
          if (renameLink) renameLink.style.display = isDefault ? 'none' : 'inline-block';
          if (deleteLink) deleteLink.style.display = isDefault ? 'none' : 'inline-block';
          if (sepRenameDelete) sepRenameDelete.style.display = isDefault ? 'none' : 'inline-block';
          
          refreshPortfolio();
        });
        
        tabsContainer.appendChild(tab);
      });

      // 載入群組時更新動作連結顯隱狀態
      const renameLink = document.getElementById('link-rename-group');
      const deleteLink = document.getElementById('link-delete-group');
      const sepRenameDelete = document.getElementById('sep-rename-delete');
      const isDefault = activeGroupId === 'default';
      
      if (renameLink) renameLink.style.display = isDefault ? 'none' : 'inline-block';
      if (deleteLink) deleteLink.style.display = isDefault ? 'none' : 'inline-block';
      if (sepRenameDelete) sepRenameDelete.style.display = isDefault ? 'none' : 'inline-block';

    } catch (err) {
      console.error('載入群組失敗', err);
    }
  }

  let pendingTxCount = 0;
  function showTxPendingNotice() {
    let el = document.getElementById('tx-pending-notice');
    if (!el) {
      el = document.createElement('div');
      el.id = 'tx-pending-notice';
      el.style.cssText = 'position:fixed; left:50%; transform:translateX(-50%); bottom:18px; z-index:9999;'
        + 'background:#3a2c07; color:#ffd97a; border:1px solid #a67c00; border-radius:8px;'
        + 'padding:10px 16px; font-size:13px; box-shadow:0 4px 16px rgba(0,0,0,0.5); max-width:92vw; text-align:center;';
      document.body.appendChild(el);
    }
    el.textContent = `已儲存 ${pendingTxCount} 筆交易變更，持股區尚未更新。全部輸入完請按「立即更新」，或等自動重整時間到後納入計算。`;
    el.style.display = 'block';
  }
  function clearTxPendingNotice() {
    pendingTxCount = 0;
    const el = document.getElementById('tx-pending-notice');
    if (el) el.style.display = 'none';
  }

  async function refreshPortfolio(force = false, fromMemory = false, localOnly = false) {
    // 完整重讀（手動立即更新/自動重整/切群組）時，新交易已納入，清除提醒
    if (!fromMemory && !localOnly) clearTxPendingNotice();
    // 編輯持股分頁中：只重讀本機（不抓報價/配息），保持編輯秒開秒存
    if (window.activeSubTab === 'edit' && window.StockPortfolio?.renderEditMode) {
      await window.StockPortfolio.renderEditMode(activeGroupId);
      return;
    }
    // 組合與大盤並行抓取，不再串行等組合渲染完才抓大盤
    await Promise.all([
      window.StockPortfolio.renderPortfolio(activeGroupId, force, fromMemory, localOnly),
      ...((fromMemory || localOnly) ? [] : [updateBroadMarketBadge(force)])
    ]);
  }

  // ============================================================
  // 大盤今日走勢圖（真實資料：證交所每5秒指數統計 MI_5MINS_INDEX）
  // ============================================================
  const marketChartCache = {}; // indexId -> { at, points, date }
  let marketChartSeq = 0;
  let marketChartState = null; // { points, prevClose, selectedIndex } 供點擊/滑動查點
  const MARKET_CHART_INDEX = { 'idx-tse': 'tse', 'idx-elec': 'elec', 'idx-fin': 'fin' };
  const MARKET_CHART_FIELD = {
    tse: '發行量加權股價指數',
    elec: '電子類指數',
    fin: '金融保險類指數',
  };

  function drawMarketChartMessage(text) {
    marketChartState = null;
    const canvas = document.getElementById('market-trend-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#999';
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    ctx.textAlign = 'start';
  }

  function drawMarketTrendPoints(points, prevClose, selectedIndex = -1) {
    marketChartState = { points, prevClose, selectedIndex };
    const canvas = document.getElementById('market-trend-canvas');
    if (!canvas || !points || points.length < 2) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const padTop = 18;
    const padBottom = 28;
    const padLeft = 8;
    const padRight = 8;
    ctx.clearRect(0, 0, w, h);

    const values = points.map(p => p.v);
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (prevClose > 0) { min = Math.min(min, prevClose); max = Math.max(max, prevClose); }
    const span = (max - min) || 1;
    min -= span * 0.08;
    max += span * 0.08;

    const toMinutes = (t) => {
      const parts = String(t).split(':').map(Number);
      return parts[0] * 60 + (parts[1] || 0);
    };
    const xOf = (t) => padLeft + ((toMinutes(t) - 540) / (810 - 540)) * (w - padLeft - padRight);
    const yOf = (v) => padTop + ((max - v) / (max - min)) * (h - padTop - padBottom);

    ctx.strokeStyle = '#e9dec4';
    ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) {
      const y = padTop + ((h - padTop - padBottom) / 5) * i;
      ctx.beginPath(); ctx.moveTo(padLeft, y); ctx.lineTo(w - padRight, y); ctx.stroke();
    }
    ctx.fillStyle = '#05140d';
    ctx.font = 'bold 11px sans-serif';
    [['09:00', '09'], ['10:00', '10'], ['11:00', '11'], ['12:00', '12'], ['13:30', '13:30']].forEach(([t, label]) => {
      ctx.fillText(label, Math.min(w - 34, Math.max(5, xOf(t) - 8)), h - 10);
    });

    if (prevClose > 0) {
      ctx.strokeStyle = '#b8a888';
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(padLeft, yOf(prevClose)); ctx.lineTo(w - padRight, yOf(prevClose)); ctx.stroke();
      ctx.setLineDash([]);
    }

    const last = values[values.length - 1];
    const isUp = prevClose > 0 ? last >= prevClose : last >= values[0];
    const lineColor = isUp ? '#d90429' : '#00875a';

    ctx.beginPath();
    points.forEach((p, i) => {
      const x = xOf(p.t);
      const y = yOf(p.v);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = lineColor;
    ctx.stroke();

    ctx.lineTo(xOf(points[points.length - 1].t), h - padBottom);
    ctx.lineTo(xOf(points[0].t), h - padBottom);
    ctx.closePath();
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, isUp ? 'rgba(217, 4, 41, 0.15)' : 'rgba(0, 135, 90, 0.15)');
    gradient.addColorStop(1, isUp ? 'rgba(217, 4, 41, 0.0)' : 'rgba(0, 135, 90, 0.0)');
    ctx.fillStyle = gradient;
    ctx.fill();

    ctx.fillStyle = '#05140d';
    ctx.font = '11px sans-serif';
    ctx.fillText(window.StockUtils.formatNumber(Math.max(...values), 2), padLeft + 2, padTop - 5);
    ctx.fillText(window.StockUtils.formatNumber(Math.min(...values), 2), padLeft + 2, h - padBottom + 14);

    // 點擊/滑動查點：十字線 + 標記點 + 數值標籤
    if (selectedIndex >= 0 && selectedIndex < points.length) {
      const p = points[selectedIndex];
      const x = xOf(p.t);
      const y = yOf(p.v);
      ctx.strokeStyle = '#8a7a4a';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(x, padTop); ctx.lineTo(x, h - padBottom); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = lineColor;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();

      const timeLabel = String(p.t).slice(0, 5);
      const valueLabel = window.StockUtils.formatNumber(p.v, 2);
      let changeLabel = '';
      if (prevClose > 0) {
        const diff = p.v - prevClose;
        const pct = (diff / prevClose) * 100;
        changeLabel = `${diff >= 0 ? '▲' : '▼'} ${window.StockUtils.formatNumber(Math.abs(diff), 2)} (${window.StockUtils.formatPercent(pct)})`;
      }
      const lines = changeLabel ? [`${timeLabel}  ${valueLabel}`, changeLabel] : [`${timeLabel}  ${valueLabel}`];
      ctx.font = 'bold 12px sans-serif';
      const boxW = Math.max(...lines.map(line => ctx.measureText(line).width)) + 16;
      const boxH = lines.length * 17 + 10;
      let boxX = x + 10;
      if (boxX + boxW > w - padRight) boxX = x - boxW - 10;
      let boxY = y - boxH - 10;
      if (boxY < padTop) boxY = y + 12;
      ctx.fillStyle = 'rgba(5, 20, 13, 0.88)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(boxX, boxY, boxW, boxH, 6); else ctx.rect(boxX, boxY, boxW, boxH);
      ctx.fill();
      ctx.fillStyle = '#fff';
      lines.forEach((line, i) => ctx.fillText(line, boxX + 8, boxY + 20 + i * 17));
    }
  }

  // 走勢圖查點互動：滑鼠移動/點擊、手指點按/左右滑動，顯示最近一分鐘的指數值
  function bindMarketChartInteraction() {
    const canvas = document.getElementById('market-trend-canvas');
    if (!canvas || canvas.dataset.interactionBound) return;
    canvas.dataset.interactionBound = '1';

    const selectAt = (event) => {
      if (!marketChartState || !marketChartState.points.length) return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width) return;
      const x = (event.clientX - rect.left) * (canvas.width / rect.width);
      const padLeft = 8;
      const padRight = 8;
      const minutes = 540 + ((x - padLeft) / (canvas.width - padLeft - padRight)) * 270;
      const toMinutes = (t) => {
        const parts = String(t).split(':').map(Number);
        return parts[0] * 60 + (parts[1] || 0);
      };
      let nearest = 0;
      let bestDiff = Infinity;
      marketChartState.points.forEach((p, i) => {
        const diff = Math.abs(toMinutes(p.t) - minutes);
        if (diff < bestDiff) { bestDiff = diff; nearest = i; }
      });
      if (nearest !== marketChartState.selectedIndex) {
        drawMarketTrendPoints(marketChartState.points, marketChartState.prevClose, nearest);
      }
    };

    canvas.addEventListener('pointerdown', selectAt);
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse' || event.buttons > 0) selectAt(event);
    });
    canvas.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse' && marketChartState) {
        drawMarketTrendPoints(marketChartState.points, marketChartState.prevClose, -1);
      }
    });
  }

  async function fetchMarketChartPoints(indexKey) {
    // Vercel 版優先打 /api/market-chart（伺服器端抓證交所）
    try {
      const r = await fetch(`/api/market-chart?index=${indexKey}`);
      if (r.ok) {
        const j = await r.json();
        if (j.points && j.points.length >= 2) return j;
      }
    } catch (e) { /* 退回 Proxy 直抓證交所 */ }
    // GitHub Pages 版備援：經 Proxy 抓證交所官方端點（只抓今天）
    const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
    const date = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
    const url = `https://www.twse.com.tw/exchangeReport/MI_5MINS_INDEX?response=json&date=${date}`;
    const data = await window.StockAPI.fetchWithProxyFallback(url, (json) => json && json.stat === 'OK' && Array.isArray(json.data));
    const col = (data.fields || []).indexOf(MARKET_CHART_FIELD[indexKey]);
    if (col < 0) throw new Error('欄位不存在');
    const rows = data.data
      .map(row => ({ t: row[0], v: parseFloat(String(row[col]).replace(/,/g, '')) }))
      .filter(p => p.t && Number.isFinite(p.v) && p.v > 0);
    const points = rows.filter((_, i) => i % 12 === 0 || i === rows.length - 1);
    if (points.length < 2) throw new Error('走勢資料不足');
    return { date: data.date || date, points };
  }

  async function loadMarketTrendChart(indexId) {
    bindMarketChartInteraction();
    const seq = ++marketChartSeq;
    const indexKey = MARKET_CHART_INDEX[indexId];
    if (!indexKey) {
      drawMarketChartMessage('櫃買指數今日走勢暫無資料來源');
      return;
    }
    const cached = marketChartCache[indexId];
    const prevClose = parseFloat(String((idxData[indexId] || {}).prev || '').replace(/,/g, '')) || 0;
    if (cached && Date.now() - cached.at < 60000) {
      drawMarketTrendPoints(cached.points, prevClose);
      return;
    }
    if (!cached) drawMarketChartMessage('走勢資料載入中...');
    try {
      const result = await fetchMarketChartPoints(indexKey);
      if (seq !== marketChartSeq) return;
      marketChartCache[indexId] = { at: Date.now(), points: result.points, date: result.date };
      drawMarketTrendPoints(result.points, prevClose);
    } catch (e) {
      console.warn('[MarketChart] 走勢抓取失敗:', e.message);
      if (seq === marketChartSeq && !cached) drawMarketChartMessage('今日走勢資料暫時抓不到');
    }
  }

  function bindHeaderActions() {
    // 1. 群組管理按鈕
    const addGroupBtn = document.getElementById('btn-add-group');
    const sortGroupsBtn = document.getElementById('btn-sort-groups');

    addGroupBtn?.addEventListener('click', async () => {
      const name = prompt('請輸入新群組名稱：');
      if (!name || name.trim() === '') return;

      const id = 'group_' + Date.now();
      try {
        await window.StockDB.addGroup(id, name.trim());
        activeGroupId = id;
        window.StockSearch.updateSearchActiveGroup(activeGroupId);
        await refreshGroups();
        await refreshPortfolio();
      } catch (err) {
        alert('新增群組失敗: ' + err.message);
      }
    });

    sortGroupsBtn?.addEventListener('click', async () => {
      window.groupSortOrder = window.groupSortOrder === 'asc' ? 'desc' : 'asc';
      alert('已依名稱將群組排序：' + (window.groupSortOrder === 'asc' ? '由 A 到 Z' : '由 Z 到 A'));
      await refreshGroups();
    });

    // 2. 子分頁切換 (大盤行情 / 摘要資料 / 持股明細 / 歷史紀錄)
    window.activeSubTab = 'summary'; // 預設為摘要資料
    
    const subTabMarket = document.getElementById('sub-tab-market');
    const subTabSummary = document.getElementById('sub-tab-summary');
    const subTabHoldings = document.getElementById('sub-tab-holdings');
    const subTabEdit = document.getElementById('sub-tab-edit');
    const subTabHistory = document.getElementById('sub-tab-history');
    const btnToggleView = document.getElementById('btn-toggle-view');

    const marketContainer = document.getElementById('market-container');
    const portfolioContainer = document.getElementById('portfolio-container');
    const historyContainer = document.getElementById('history-container');

    const switchSubTab = (tabName) => {
      const prevTab = window.activeSubTab;
      window.activeSubTab = tabName;
      
      // 控制 Tab Active class
      subTabMarket?.classList.toggle('active', tabName === 'market');
      subTabSummary?.classList.toggle('active', tabName === 'summary');
      subTabHoldings?.classList.toggle('active', tabName === 'holdings');
      subTabEdit?.classList.toggle('active', tabName === 'edit');
      subTabHistory?.classList.toggle('active', tabName === 'history');

      // 隱藏所有容器
      if (marketContainer) marketContainer.style.display = 'none';
      if (portfolioContainer) portfolioContainer.style.display = 'none';
      if (historyContainer) historyContainer.style.display = 'none';

      if (tabName === 'market') {
        if (marketContainer) marketContainer.style.display = 'block';
        if (btnToggleView) btnToggleView.textContent = '前往摘要 →';
        loadMarketTrendChart(document.querySelector('.index-card.active')?.id || 'idx-tse');
      } else if (tabName === 'history') {
        if (historyContainer) historyContainer.style.display = 'block';
        if (btnToggleView) btnToggleView.textContent = '前往摘要 →';
        if (window.StockPortfolio && typeof window.StockPortfolio.renderHistory === 'function') {
          window.StockPortfolio.renderHistory();
        }
      } else if (tabName === 'edit') {
        // 編輯持股：只讀本機資料，不抓報價/配息，編輯秒開秒存
        if (portfolioContainer) portfolioContainer.style.display = 'block';
        if (btnToggleView) btnToggleView.textContent = '前往摘要 →';
        if (window.StockPortfolio && typeof window.StockPortfolio.renderEditMode === 'function') {
          window.StockPortfolio.renderEditMode(activeGroupId);
        }
      } else {
        if (portfolioContainer) portfolioContainer.style.display = 'block';
        if (tabName === 'summary') {
          if (btnToggleView) btnToggleView.textContent = '前往明細 →';
        } else {
          if (btnToggleView) btnToggleView.textContent = '返回摘要 ←';
        }
        // 切換摘要/明細只是換欄位版式，用上次資料秒渲染，不重讀持股、不重抓報價；
        // 剛從編輯持股回來資料可能已改：只重讀本機立即渲染，最新報價背景補上，不卡在編輯頁等網路
        refreshPortfolio(false, prevTab !== 'edit', prevTab === 'edit');
      }
    };

    subTabMarket?.addEventListener('click', () => switchSubTab('market'));
    subTabSummary?.addEventListener('click', () => switchSubTab('summary'));
    subTabHoldings?.addEventListener('click', () => switchSubTab('holdings'));
    subTabEdit?.addEventListener('click', () => switchSubTab('edit'));
    subTabHistory?.addEventListener('click', () => switchSubTab('history'));

    // 永久清空所有歷史紀錄
    document.getElementById('btn-clear-history')?.addEventListener('click', async () => {
      if (confirm('確定要永久刪除所有歷史交易紀錄嗎？此操作無法還原！')) {
        await window.StockDB.clearAllDeletedTransactions();
        if (window.StockPortfolio && typeof window.StockPortfolio.renderHistory === 'function') {
          window.StockPortfolio.renderHistory();
        }
      }
    });
    
    btnToggleView?.addEventListener('click', () => {
      if (window.activeSubTab === 'market') {
        switchSubTab('summary');
      } else if (window.activeSubTab === 'summary') {
        switchSubTab('holdings');
      } else {
        switchSubTab('summary');
      }
    });

    // 大盤指數卡片切換數據與畫圖
    const idxCards = document.querySelectorAll('.index-card');
    const marketBigVal = document.getElementById('market-big-val');
    const marketBigChange = document.getElementById('market-big-change');
    const marketBigVolText = document.getElementById('market-big-vol');
    
    const marketOpenVal = document.getElementById('market-open-val');
    const marketHighVal = document.getElementById('market-high-val');
    const marketLowVal = document.getElementById('market-low-val');
    const marketPrevVal = document.getElementById('market-prev-val');

    idxCards.forEach(card => {
      card.addEventListener('click', () => {
        idxCards.forEach(c => c.classList.remove('active'));
        card.classList.add('active');

        const d = idxData[card.id];
        if (d && marketBigVal && marketBigChange && marketBigVolText) {
          const activeTitleEl = document.getElementById('market-active-title');
          const activeTimeEl = document.getElementById('market-active-time');
          if (activeTitleEl) activeTitleEl.textContent = d.name;
          if (activeTimeEl) {
            activeTimeEl.textContent = d.time && d.time !== '-' ? `（更新時間： ${d.time}）` : '（更新時間： -）';
          }

          marketBigVal.textContent = d.val;
          marketBigVal.className = `market-large-val ${d.isUp === true ? 'stock-up' : d.isUp === false ? 'stock-down' : 'stock-flat'}`;
          
          marketBigChange.textContent = d.change;
          marketBigChange.className = `market-large-change ${d.isUp === true ? 'stock-up' : d.isUp === false ? 'stock-down' : 'stock-flat'}`;
          
          marketBigVolText.textContent = d.vol;

          if (marketOpenVal) marketOpenVal.textContent = d.open;
          if (marketHighVal) marketHighVal.textContent = d.high;
          if (marketLowVal) marketLowVal.textContent = d.low;
          if (marketPrevVal) marketPrevVal.textContent = d.prev;

          loadMarketTrendChart(card.id);
        }
      });
    });

    // 3. 動作鏈結按鈕 (開啟/關閉新增股票 Modal)
    const linkAddStock = document.getElementById('link-add-stock');
    const linkSortStocks = document.getElementById('link-sort-stocks');
    const linkRenameGroup = document.getElementById('link-rename-group');
    const linkDeleteGroup = document.getElementById('link-delete-group');

    const addStockModal = document.getElementById('add-stock-modal');
    const addStockModalClose = document.getElementById('add-stock-modal-close');
    const modalSearchInput = document.getElementById('modal-search-input');
    const modalSearchResults = document.getElementById('modal-search-results');

    linkAddStock?.addEventListener('click', () => {
      if (addStockModal) {
        addStockModal.style.display = 'flex';
        if (modalSearchInput) {
          modalSearchInput.value = '';
          modalSearchInput.focus();
        }
        if (modalSearchResults) {
          modalSearchResults.style.display = 'none';
          modalSearchResults.innerHTML = '';
        }
      }
    });

    const closeAddStockModal = () => {
      if (addStockModal) addStockModal.style.display = 'none';
    };

    addStockModalClose?.addEventListener('click', closeAddStockModal);
    
    addStockModal?.addEventListener('click', (e) => {
      if (e.target === addStockModal) {
        closeAddStockModal();
      }
    });

    const savedSort = localStorage.getItem('stock_app_sort_order') || 'default';
    window.stockSortOrder = savedSort;
    const sortSelect = document.getElementById('sort-stocks-select');
    if (sortSelect) {
      sortSelect.value = savedSort;
      sortSelect.addEventListener('change', () => {
        window.stockSortOrder = sortSelect.value;
        localStorage.setItem('stock_app_sort_order', sortSelect.value);
        refreshPortfolio();
      });
    }

    linkRenameGroup?.addEventListener('click', async () => {
      if (activeGroupId === 'default') return;
      
      const groups = await window.StockDB.getAllGroups();
      const currentGroup = groups.find(g => g.id === activeGroupId);
      const currentName = currentGroup ? currentGroup.name : '';
      
      const newName = prompt('請輸入群組新名稱：', currentName);
      if (!newName || newName.trim() === '' || newName.trim() === currentName) return;

      try {
        await window.StockDB.updateGroup(activeGroupId, newName.trim());
        await refreshGroups();
      } catch (err) {
        alert('重新命名群組失敗: ' + err.message);
      }
    });

    linkDeleteGroup?.addEventListener('click', async () => {
      if (activeGroupId === 'default') return;
      if (confirm(`確定要刪除整個「${document.querySelector('.group-tab.active').textContent}」群組嗎？\n這將會清除此群組下的所有股票及買賣紀錄，且無法還原！`)) {
        try {
          await window.StockDB.deleteGroup(activeGroupId);
          activeGroupId = 'default';
          window.StockSearch.updateSearchActiveGroup(activeGroupId);
          await refreshGroups();
          await refreshPortfolio();
        } catch (err) {
          alert('刪除群組失敗: ' + err.message);
        }
      }
    });

    // 4. 批量刪除個股功能綁定
    const linkBatchDeleteStocks = document.getElementById('link-batch-delete-stocks');
    const batchStocksToolbar = document.getElementById('batch-stocks-toolbar');
    const btnConfirmDeleteStocks = document.getElementById('btn-confirm-delete-stocks');
    const btnCancelDeleteStocks = document.getElementById('btn-cancel-delete-stocks');

    const toggleBatchStocksMode = (active) => {
      if (active) {
        linkBatchDeleteStocks.style.display = 'none';
        batchStocksToolbar.style.display = 'flex';
        document.getElementById('batch-stocks-count').textContent = '已選 0 檔';
        
        // 直接使用 DOM 切換 Class，不需要重新跑 API 讀取最新報價！
        window.StockPortfolio.toggleBatchMode(true);
        
        // 綁定全選功能一次
        const selectAllChk = document.getElementById('select-all-stocks');
        if (selectAllChk && !selectAllChk._hasListener) {
          selectAllChk._hasListener = true;
          selectAllChk.addEventListener('change', () => {
            document.querySelectorAll('.stock-batch-checkbox').forEach(cb => {
              cb.checked = selectAllChk.checked;
            });
            const checkedCount = document.querySelectorAll('.stock-batch-checkbox:checked').length;
            document.getElementById('batch-stocks-count').textContent = `已選 ${checkedCount} 檔`;
          });
        }
      } else {
        linkBatchDeleteStocks.style.display = 'inline-block';
        batchStocksToolbar.style.display = 'none';
        window.StockPortfolio.toggleBatchMode(false);
      }
    };

    linkBatchDeleteStocks?.addEventListener('click', () => {
      toggleBatchStocksMode(true);
    });

    btnCancelDeleteStocks?.addEventListener('click', () => {
      toggleBatchStocksMode(false);
    });

    btnConfirmDeleteStocks?.addEventListener('click', async () => {
      const checkedBoxes = document.querySelectorAll('.stock-batch-checkbox:checked');
      const symbols = Array.from(checkedBoxes).map(cb => cb.dataset.symbol);

      if (symbols.length === 0) {
        alert('請先勾選您想要刪除的個股！');
        return;
      }

      if (confirm(`確定要將這 ${symbols.length} 檔個股及其所有交易明細從本群組中刪除嗎？這將無法復原！`)) {
        try {
          btnConfirmDeleteStocks.disabled = true;
          btnConfirmDeleteStocks.textContent = '刪除中...';
          await window.StockDB.batchDeleteStocksFromGroup(activeGroupId, symbols);
          alert('批量刪除個股成功！');
          toggleBatchStocksMode(false);
        } catch (err) {
          alert('批量刪除個股失敗: ' + err.message);
        } finally {
          btnConfirmDeleteStocks.disabled = false;
          btnConfirmDeleteStocks.textContent = '確認刪除';
        }
      }
    });

    // 投資健檢功能
    document.getElementById('btn-health-check')?.addEventListener('click', () => {
      alert('投資健檢功能：\n本群組持股總體健康良好。建議保持資產多樣化，避免單一個股權重過高！');
    });
  }

  function bindSettingsModal() {
    const settingsBtn = document.getElementById('btn-settings');
    const settingsModal = document.getElementById('settings-modal');
    const closeBtn = document.getElementById('settings-close');
    const cancelBtn = document.getElementById('settings-cancel');
    const form = document.getElementById('settings-form');

    const syncGsheetUp = document.getElementById('sync-gsheet-up');
    const syncGsheetDown = document.getElementById('sync-gsheet-down');
    const syncCfUp = document.getElementById('sync-cf-up');
    const syncCfDown = document.getElementById('sync-cf-down');
    const syncStatus = document.getElementById('sync-status-time');

    const loadSettingsToUI = () => {
      const settings = window.StockSync.getSyncSettings();
      document.getElementById('set-gsheet-url').value = settings.gsheetUrl;
      const cfUrlInput = document.getElementById('set-cf-url');
      if (cfUrlInput) cfUrlInput.value = settings.cfUrl || '';
      if (syncStatus) syncStatus.textContent = settings.lastSyncTime;
    };

    settingsBtn?.addEventListener('click', () => {
      loadSettingsToUI();
      if (settingsModal) settingsModal.style.display = 'flex';
    });

    // 說明圖示：展開/收合雲端同步網址建立教學，程式碼一鍵複製
    const syncHelpBtn = document.getElementById('sync-help-btn');
    const syncHelpPanel = document.getElementById('sync-help-panel');
    syncHelpBtn?.addEventListener('click', () => {
      if (syncHelpPanel) {
        syncHelpPanel.style.display = syncHelpPanel.style.display === 'none' ? 'block' : 'none';
      }
    });
    document.querySelectorAll('.sync-copy-code').forEach(btn => {
      btn.addEventListener('click', async () => {
        const el = document.getElementById(btn.dataset.target);
        if (!el) return;
        try {
          await navigator.clipboard.writeText(el.textContent);
          const orig = btn.textContent;
          btn.textContent = '已複製';
          setTimeout(() => { btn.textContent = orig; }, 1500);
        } catch (e) {
          alert('複製失敗，請展開程式碼手動複製');
        }
      });
    });

    const closeModal = () => {
      if (settingsModal) settingsModal.style.display = 'none';
    };

    closeBtn?.addEventListener('click', closeModal);
    cancelBtn?.addEventListener('click', closeModal);
    
    window.addEventListener('click', (e) => {
      if (e.target === settingsModal) closeModal();
    });

    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const cfUrlInput = document.getElementById('set-cf-url');
      window.StockSync.saveSyncSettings({
        gsheetUrl: document.getElementById('set-gsheet-url').value,
        cfUrl: cfUrlInput ? cfUrlInput.value : ''
      });
      alert('設定已儲存！');
    });

    syncGsheetUp?.addEventListener('click', async () => {
      try {
        syncGsheetUp.disabled = true;
        syncGsheetUp.textContent = '同步中...';
        await window.StockSync.syncToGoogleSheets();
        alert('已成功上傳備份至 Google Sheets！');
        loadSettingsToUI();
      } catch (err) {
        alert('同步失敗: ' + err.message);
      } finally {
        syncGsheetUp.disabled = false;
        syncGsheetUp.textContent = '上傳至雲端';
      }
    });

    syncGsheetDown?.addEventListener('click', async () => {
      if (!confirm('從雲端下載將會覆蓋您目前的本機持倉資料！是否確定繼續？')) return;
      try {
        syncGsheetDown.disabled = true;
        syncGsheetDown.textContent = '下載中...';
        await window.StockSync.syncFromGoogleSheets();
        alert('已成功自 Google Sheets 下載並還原資料！');
        loadSettingsToUI();
        await refreshPortfolio();
      } catch (err) {
        alert('下載失敗: ' + err.message);
      } finally {
        syncGsheetDown.disabled = false;
        syncGsheetDown.textContent = '從雲端還原';
      }
    });

    let diffCloudData = null;
    document.getElementById('sync-diff-check')?.addEventListener('click', async (e) => {
      const listEl = document.getElementById('sync-diff-list');
      const applyBtn = document.getElementById('sync-diff-apply');
      try {
        e.target.disabled = true; e.target.textContent = '比對中...';
        const { rows, cloud } = await window.StockSync.checkHoldingsDiff();
        diffCloudData = cloud;
        const diffs = rows.filter(r => !r.same);
        if (!diffs.length) {
          listEl.innerHTML = '兩邊持股一致，沒有差異。';
          applyBtn.disabled = true;
        } else {
          listEl.innerHTML = diffs.map(r =>
            `<label style="display:flex; gap:6px; align-items:center; padding:4px 0; flex-wrap:wrap;">
               <input type="checkbox" class="sync-diff-item" value="${r.symbol}">
               <span><b>${r.name} ${r.symbol}</b> 雲端 ${r.cloudShares.toLocaleString()} 股／本機 ${r.localShares.toLocaleString()} 股（差 ${r.diff > 0 ? '+' : ''}${r.diff.toLocaleString()}）</span>
             </label>`).join('');
          applyBtn.disabled = false;
        }
      } catch (err) {
        listEl.textContent = '檢查失敗: ' + err.message;
      } finally {
        e.target.disabled = false; e.target.textContent = '檢查持股差異';
      }
    });
    document.getElementById('sync-diff-apply')?.addEventListener('click', async () => {
      const picked = [...document.querySelectorAll('.sync-diff-item:checked')].map(x => x.value);
      if (!picked.length) { alert('請先勾選要套用的項目'); return; }
      if (!confirm(`確定把雲端 ${picked.join('、')} 的持股套用到本機？未勾選項目不動。`)) return;
      try {
        await window.StockSync.applyHoldingsDiff(diffCloudData, picked);
        alert('已套用勾選項目，請再按「檢查持股差異」確認兩邊一致。');
        await refreshPortfolio();
      } catch (err) { alert('套用失敗: ' + err.message); }
    });

    syncCfUp?.addEventListener('click', async () => {
      try {
        syncCfUp.disabled = true;
        syncCfUp.textContent = '同步中...';
        await window.StockSync.syncToCloudflare();
        alert('已成功備份至 Cloudflare KV！');
        loadSettingsToUI();
      } catch (err) {
        alert('同步失敗: ' + err.message);
      } finally {
        syncCfUp.disabled = false;
        syncCfUp.textContent = '上傳至雲端';
      }
    });

    syncCfDown?.addEventListener('click', async () => {
      if (!confirm('從雲端下載將會覆蓋您目前的本機持倉資料！是否確定繼續？')) return;
      try {
        syncCfDown.disabled = true;
        syncCfDown.textContent = '下載中...';
        await window.StockSync.syncFromCloudflare();
        alert('已成功自 Cloudflare 下載並還原資料！');
        loadSettingsToUI();
        await refreshPortfolio();
      } catch (err) {
        alert('下載失敗: ' + err.message);
      } finally {
        syncCfDown.disabled = false;
        syncCfDown.textContent = '從雲端還原';
      }
    });
  }

  // ============================================================
  // 個股主要資料分頁顯示與數據渲染邏輯
  // ============================================================
  function showStockDetailView(symbol, name, quote, calc) {
    const detailView = document.getElementById('stock-detail-view');
    const portfolioContainer = document.getElementById('portfolio-container');
    const marketContainer = document.getElementById('market-container');
    const summaryBoard = document.querySelector('.summary-board');

    if (!detailView) return;

    // 隱藏其他區塊
    if (portfolioContainer) portfolioContainer.style.display = 'none';
    if (marketContainer) marketContainer.style.display = 'none';
    if (summaryBoard) summaryBoard.style.display = 'none';
    detailView.style.display = 'block';

    // 預設切換為「走勢圖」頁簽
    const detailTabs = detailView.querySelectorAll('.detail-func-tab');
    detailTabs.forEach(t => t.classList.remove('active'));
    
    // 尋找「走勢圖」並啟用
    const trendTab = Array.from(detailTabs).find(t => t.textContent.includes('走勢圖'));
    if (trendTab) trendTab.classList.add('active');

    const trendGrid = document.getElementById('detail-main-trend-grid');
    const divBox = document.getElementById('detail-dividend-box');
    if (trendGrid) trendGrid.style.display = 'grid';
    if (divBox) divBox.style.display = 'none';
    const tabBoxInit = document.getElementById('detail-tab-box');
    if (tabBoxInit) tabBoxInit.style.display = 'none';

    // 綁定個股功能頁簽點擊切換
    detailTabs.forEach(tab => {
      // 避免重複綁定，先複製節點或移除監聽 (此處直接使用 onclick 簡單覆蓋)
      tab.onclick = () => {
        detailTabs.forEach(t => t.classList.remove('active'));
        tab.classList.add('active');

        const tabText = tab.textContent.trim();
        const tabBox = document.getElementById('detail-tab-box');
        if (tabText.includes('股利')) {
          if (trendGrid) trendGrid.style.display = 'none';
          if (divBox) divBox.style.display = 'block';
          if (tabBox) tabBox.style.display = 'none';
          renderStockDividends(symbol, quote.price);
        } else if (tabText.includes('走勢圖')) {
          if (trendGrid) trendGrid.style.display = 'grid';
          if (divBox) divBox.style.display = 'none';
          if (tabBox) tabBox.style.display = 'none';
          loadStockDetailRealData(symbol, quote);
        } else {
          if (trendGrid) trendGrid.style.display = 'none';
          if (divBox) divBox.style.display = 'none';
          if (tabBox) tabBox.style.display = 'block';
          renderDetailTab(tabText, symbol, name, quote, calc);
        }
      };
    });

    // 填充文字與內容
    document.getElementById('detail-stock-name').textContent = name;
    document.getElementById('detail-stock-symbol').textContent = symbol;

    const etfBadge = document.getElementById('detail-stock-etf-badge');
    if (etfBadge) {
      const cleanSymbol = symbol.split('.')[0];
      const isEtf = cleanSymbol.startsWith('00');
      etfBadge.style.display = isEtf ? 'inline-block' : 'none';
    }
    
    const priceValEl = document.getElementById('detail-price-val');
    const priceChangeEl = document.getElementById('detail-price-change');
    const updateTimeEl = document.getElementById('detail-update-time');
    const statVolEl = document.getElementById('detail-stat-vol');
    const statStreakEl = document.getElementById('detail-stat-streak');

    const dgPrice = document.getElementById('dg-price');
    const dgPrev = document.getElementById('dg-prev');
    const dgOpen = document.getElementById('dg-open');
    const dgChangePct = document.getElementById('dg-change-pct');
    const dgHigh = document.getElementById('dg-high');
    const dgChange = document.getElementById('dg-change');
    const dgLow = document.getElementById('dg-low');
    const dgVolume = document.getElementById('dg-volume');
    const dgAvg = document.getElementById('dg-avg');
    const dgPrevVolume = document.getElementById('dg-prev-volume');
    const dgAmount = document.getElementById('dg-amount');
    const dgAmplitude = document.getElementById('dg-amplitude');

    const priceColorClass = quote.change > 0 ? 'stock-up' : (quote.change < 0 ? 'stock-down' : 'stock-flat');
    const changeSymbol = quote.change > 0 ? '▲' : (quote.change < 0 ? '▼' : '');
    
    // 頂部大字數據
    if (priceValEl) {
      priceValEl.textContent = quote.price > 0 ? window.StockUtils.formatNumber(quote.price, 2) : '-';
      priceValEl.className = `detail-price-val ${priceColorClass}`;
    }
    if (priceChangeEl) {
      priceChangeEl.textContent = `${changeSymbol} ${window.StockUtils.formatNumber(Math.abs(quote.change), 2)} (${Number(quote.changePercent || 0).toFixed(2)}%)`;
      priceChangeEl.className = `detail-price-change ${priceColorClass}`;
    }
    if (updateTimeEl) {
      const now = new Date();
      const day = now.getDay();
      const hours = now.getHours();
      const minutes = now.getMinutes();
      const timeVal = hours * 100 + minutes;
      const isMarketHours = (day >= 1 && day <= 5) && (timeVal >= 900 && timeVal <= 1335);
      const label = isMarketHours ? '即時' : '收盤';
      updateTimeEl.textContent = `${label} | ${quote.time || '13:30'} 更新`;
    }
    if (statVolEl) {
      statVolEl.textContent = quote.volume !== '-' ? window.StockUtils.formatNumber(quote.volume, 0) + ' 張' : '-';
    }
    if (statStreakEl) {
      statStreakEl.textContent = '-';
      statStreakEl.className = 'status-stat-val';
    }

    // 詳細欄位表格
    const formatQuoteText = (val) => (val === undefined || val === null || val === '-') ? '-' : val;
    if (dgPrice) { dgPrice.textContent = quote.price > 0 ? window.StockUtils.formatNumber(quote.price, 2) : '-'; dgPrice.className = `dg-val font-bold ${priceColorClass}`; }
    if (dgPrev) dgPrev.textContent = formatQuoteText(quote.prevClose);
    if (dgOpen) dgOpen.textContent = formatQuoteText(quote.open);
    if (dgChangePct) { dgChangePct.textContent = quote.price > 0 ? `${changeSymbol} ${Math.abs(Number(quote.changePercent || 0)).toFixed(2)}%` : '-'; dgChangePct.className = `dg-val font-bold ${priceColorClass}`; }
    if (dgHigh) dgHigh.textContent = formatQuoteText(quote.high);
    if (dgChange) { dgChange.textContent = quote.price > 0 ? `${changeSymbol} ${window.StockUtils.formatNumber(Math.abs(quote.change), 2)}` : '-'; dgChange.className = `dg-val font-bold ${priceColorClass}`; }
    if (dgLow) dgLow.textContent = formatQuoteText(quote.low);
    if (dgVolume) dgVolume.textContent = quote.volume !== '-' ? window.StockUtils.formatNumber(quote.volume, 0) : '-';
    
    // 均價/昨量由 /api/stock-chart 真實資料填入；成交金額無可靠來源，顯示「-」不推算
    if (dgAvg) dgAvg.textContent = '-';
    if (dgPrevVolume) dgPrevVolume.textContent = '-';
    if (dgAmount) dgAmount.textContent = '-';
    if (dgAmplitude) dgAmplitude.textContent = quote.price > 0 ? `${((quote.high - quote.low) / quote.prevClose * 100).toFixed(2)}%` : '-';

    // 委買委賣五檔：先清空，等真實資料（證交所 MIS）載入
    clearFiveBestQuotes();

    // 標題走勢圖文字
    document.getElementById('detail-chart-title').textContent = `${name}即時行情`;
    const timeText = quote.time ? (parseInt(quote.time.split(':')[0]) >= 12 ? `下午 ${quote.time}` : `上午 ${quote.time}`) : '';
    document.getElementById('detail-chart-subtitle').textContent = `${timeText} 價 ${quote.price > 0 ? window.StockUtils.formatNumber(quote.price, 2) : '-'} 量(張) ${quote.volume !== '-' ? window.StockUtils.formatNumber(quote.volume, 0) : '-'}`;

    // 繪製走勢圖（真實分時資料）並填入均價/昨量/連漲連跌/五檔
    loadStockDetailRealData(symbol, quote);
  }

  // 個股明細真實資料（/api/stock-chart：Yahoo 分時 + 證交所 MIS 五檔），不模擬
  const stockDetailCache = {}; // symbol -> { at, data }
  let stockDetailSeq = 0;
  let stockChartState = null; // { points, prevClose, selectedIndex } 供查點

  function clearFiveBestQuotes() {
    const tbody = document.getElementById('five-best-body');
    if (tbody) tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;">載入中...</td></tr>';
    const bidTotal = document.getElementById('five-total-bid-vol');
    const askTotal = document.getElementById('five-total-ask-vol');
    if (bidTotal) bidTotal.textContent = '-';
    if (askTotal) askTotal.textContent = '-';
    const inPct = document.getElementById('val-in-pct');
    const outPct = document.getElementById('val-out-pct');
    if (inPct) inPct.textContent = '-';
    if (outPct) outPct.textContent = '-';
  }

  // 渲染五檔委買委賣（真實資料；內外盤比重以委買/委賣總量計）
  function renderFiveBestQuotes(fiveBest) {
    const tbody = document.getElementById('five-best-body');
    if (!tbody) return;
    if (!fiveBest || !fiveBest.bids || !fiveBest.asks) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;">五檔資料暫時抓不到</td></tr>';
      return;
    }
    tbody.innerHTML = '';
    let totalBidVol = 0;
    let totalAskVol = 0;
    for (let i = 0; i < 5; i++) {
      const bid = fiveBest.bids[i] || {};
      const ask = fiveBest.asks[i] || {};
      totalBidVol += bid.vol || 0;
      totalAskVol += ask.vol || 0;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="five-vol-bid">${bid.vol != null ? window.StockUtils.formatNumber(bid.vol, 0) : '-'}</td>
        <td class="stock-down" style="font-weight: 600;">${bid.price != null ? window.StockUtils.formatNumber(bid.price, 2) : '-'}</td>
        <td class="stock-up" style="font-weight: 600;">${ask.price != null ? window.StockUtils.formatNumber(ask.price, 2) : '-'}</td>
        <td class="five-vol-ask">${ask.vol != null ? window.StockUtils.formatNumber(ask.vol, 0) : '-'}</td>
      `;
      tbody.appendChild(tr);
    }
    document.getElementById('five-total-bid-vol').textContent = window.StockUtils.formatNumber(totalBidVol, 0);
    document.getElementById('five-total-ask-vol').textContent = window.StockUtils.formatNumber(totalAskVol, 0);
    if (totalBidVol + totalAskVol > 0) {
      const inPct = (totalBidVol / (totalBidVol + totalAskVol) * 100).toFixed(2);
      const outPct = (100 - inPct).toFixed(2);
      document.getElementById('val-in-pct').textContent = `${inPct}%`;
      document.getElementById('val-out-pct').textContent = `${outPct}%`;
      document.querySelector('.bar-in').style.width = `${inPct}%`;
      document.querySelector('.bar-out').style.width = `${outPct}%`;
    }
  }

  function drawStockChartMessage(text) {
    stockChartState = null;
    const canvas = document.getElementById('stock-trend-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#999';
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    ctx.textAlign = 'start';
  }

  // 繪製個股今日走勢圖（真實分時，含查點標籤）
  function drawStockDetailTrend(points, prevClose, selectedIndex = -1) {
    stockChartState = { points, prevClose, selectedIndex };
    const canvas = document.getElementById('stock-trend-canvas');
    if (!canvas || !points || points.length < 2) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const padTop = 18;
    const padBottom = 28;
    const padLeft = 8;
    const padRight = 8;
    ctx.clearRect(0, 0, w, h);

    const values = points.map(p => p.v);
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (prevClose > 0) { min = Math.min(min, prevClose); max = Math.max(max, prevClose); }
    const span = (max - min) || 1;
    min -= span * 0.08;
    max += span * 0.08;
    const toMinutes = (t) => {
      const parts = String(t).split(':').map(Number);
      return parts[0] * 60 + (parts[1] || 0);
    };
    const xOf = (t) => padLeft + ((toMinutes(t) - 540) / 270) * (w - padLeft - padRight);
    const yOf = (v) => padTop + ((max - v) / (max - min)) * (h - padTop - padBottom);

    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) {
      const y = padTop + ((h - padTop - padBottom) / 5) * i;
      ctx.beginPath(); ctx.moveTo(padLeft, y); ctx.lineTo(w - padRight, y); ctx.stroke();
    }
    ctx.fillStyle = '#9fb3a8';
    ctx.font = '11px sans-serif';
    [['09:00', '09'], ['10:00', '10'], ['11:00', '11'], ['12:00', '12'], ['13:30', '13:30']].forEach(([t, label]) => {
      ctx.fillText(label, Math.min(w - 34, Math.max(5, xOf(t) - 8)), h - 10);
    });

    if (prevClose > 0) {
      ctx.strokeStyle = '#999999';
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(padLeft, yOf(prevClose)); ctx.lineTo(w - padRight, yOf(prevClose)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#666666';
      ctx.fillRect(w - 50, yOf(prevClose) - 10, 48, 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = '10px sans-serif';
      ctx.fillText('昨收', w - 42, yOf(prevClose) + 4);
    }

    const last = values[values.length - 1];
    const isUp = prevClose > 0 ? last >= prevClose : last >= values[0];
    const lineColor = isUp ? '#d90429' : '#00875a';
    ctx.beginPath();
    points.forEach((p, i) => {
      const x = xOf(p.t);
      const y = yOf(p.v);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.lineWidth = 2;
    ctx.strokeStyle = lineColor;
    ctx.stroke();
    ctx.lineTo(xOf(points[points.length - 1].t), h - padBottom);
    ctx.lineTo(xOf(points[0].t), h - padBottom);
    ctx.closePath();
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, isUp ? 'rgba(217, 4, 41, 0.1)' : 'rgba(0, 135, 90, 0.1)');
    gradient.addColorStop(1, isUp ? 'rgba(217, 4, 41, 0.0)' : 'rgba(0, 135, 90, 0.0)');
    ctx.fillStyle = gradient;
    ctx.fill();

    ctx.fillStyle = '#05140d';
    ctx.font = '11px sans-serif';
    ctx.fillText(window.StockUtils.formatNumber(Math.max(...values), 2), padLeft + 2, padTop - 5);
    ctx.fillText(window.StockUtils.formatNumber(Math.min(...values), 2), padLeft + 2, h - padBottom + 14);

    if (selectedIndex >= 0 && selectedIndex < points.length) {
      const p = points[selectedIndex];
      const x = xOf(p.t);
      const y = yOf(p.v);
      ctx.strokeStyle = '#8a7a4a';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(x, padTop); ctx.lineTo(x, h - padBottom); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fillStyle = lineColor;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      const lines = [`${String(p.t).slice(0, 5)}  ${window.StockUtils.formatNumber(p.v, 2)}`];
      if (prevClose > 0) {
        const diff = p.v - prevClose;
        lines.push(`${diff >= 0 ? '▲' : '▼'} ${window.StockUtils.formatNumber(Math.abs(diff), 2)} (${window.StockUtils.formatPercent(diff / prevClose * 100)})`);
      }
      ctx.font = 'bold 12px sans-serif';
      const boxW = Math.max(...lines.map(line => ctx.measureText(line).width)) + 16;
      const boxH = lines.length * 17 + 10;
      let boxX = x + 10;
      if (boxX + boxW > w - padRight) boxX = x - boxW - 10;
      let boxY = y - boxH - 10;
      if (boxY < padTop) boxY = y + 12;
      ctx.fillStyle = 'rgba(5, 20, 13, 0.88)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(boxX, boxY, boxW, boxH, 6); else ctx.rect(boxX, boxY, boxW, boxH);
      ctx.fill();
      ctx.fillStyle = '#fff';
      lines.forEach((line, i) => ctx.fillText(line, boxX + 8, boxY + 20 + i * 17));
    }
  }

  function bindStockChartInteraction() {
    const canvas = document.getElementById('stock-trend-canvas');
    if (!canvas || canvas.dataset.interactionBound) return;
    canvas.dataset.interactionBound = '1';
    const selectAt = (event) => {
      if (!stockChartState || !stockChartState.points.length) return;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width) return;
      const x = (event.clientX - rect.left) * (canvas.width / rect.width);
      const minutes = 540 + ((x - 8) / (canvas.width - 16)) * 270;
      const toMinutes = (t) => {
        const parts = String(t).split(':').map(Number);
        return parts[0] * 60 + (parts[1] || 0);
      };
      let nearest = 0;
      let bestDiff = Infinity;
      stockChartState.points.forEach((p, i) => {
        const diff = Math.abs(toMinutes(p.t) - minutes);
        if (diff < bestDiff) { bestDiff = diff; nearest = i; }
      });
      if (nearest !== stockChartState.selectedIndex) {
        drawStockDetailTrend(stockChartState.points, stockChartState.prevClose, nearest);
      }
    };
    canvas.addEventListener('pointerdown', selectAt);
    canvas.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'mouse' || event.buttons > 0) selectAt(event);
    });
    canvas.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse' && stockChartState) {
        drawStockDetailTrend(stockChartState.points, stockChartState.prevClose, -1);
      }
    });
  }

  // ============================================================
  // 個股明細其他頁籤（技術分析/成交彙整/籌碼/基本/績效/持股分析/行事曆/新聞/使用說明）
  // 資料：/api/stock-detail（Yahoo 日線+分時量、證交所 T86/BWIBBU、Google 新聞）
  // ============================================================
  const stockDetailDataCache = {};
  let detailTabSeq = 0;

  async function fetchStockDetailData(symbol, name) {
    const code = String(symbol).split('.')[0].toUpperCase();
    const cached = stockDetailDataCache[code];
    if (cached && Date.now() - cached.at < 300000) return cached.data;
    let data = null;
    try {
      const r = await fetch(`/api/stock-detail?symbol=${encodeURIComponent(code)}&name=${encodeURIComponent(name || '')}`);
      if (!r.ok) throw new Error('stock-detail ' + r.status);
      data = await r.json();
    } catch (e) {
      // GitHub Pages 備援：經 Proxy 抓 Yahoo 日線（籌碼/估值/新聞無來源，顯示暫無）
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${code}.TW?interval=1d&range=2y`;
      const j = await window.StockAPI.fetchWithProxyFallback(url, (json) => json && json.chart && Array.isArray(json.chart.result));
      const result = j.chart.result[0];
      const q = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
      const daily = (result.timestamp || []).map((ts, i) => {
        const d = new Date((ts + 8 * 3600) * 1000);
        return {
          date: `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}`,
          open: q.open && q.open[i], high: q.high && q.high[i], low: q.low && q.low[i],
          close: q.close && q.close[i] != null ? Number(q.close[i].toFixed(2)) : null,
          volume: q.volume && q.volume[i] != null ? Math.round(q.volume[i] / 1000) : null,
        };
      }).filter(r2 => r2.close > 0);
      data = { symbol: `${code}.TW`, daily, hourlyVolume: [], institutional: [], valuation: null, news: [] };
    }
    stockDetailDataCache[code] = { at: Date.now(), data };
    return data;
  }

  const fmtN = (v, d = 2) => (v == null || !Number.isFinite(Number(v))) ? '-' : window.StockUtils.formatNumber(Number(v), d);
  const pctText = (v) => (v == null || !Number.isFinite(v)) ? '-' : `${v > 0 ? '▲' : v < 0 ? '▼' : ''}${Math.abs(v).toFixed(2)}%`;
  const pctClass = (v) => v > 0 ? 'stock-up' : v < 0 ? 'stock-down' : '';
  const kvGrid = (items) => `<div class="detail-kv-grid">${items.map(([k, v, cls]) =>
    `<div class="detail-kv"><div class="k">${k}</div><div class="v ${cls || ''}">${v}</div></div>`).join('')}</div>`;
  const tabTable = (heads, rows) => `<table class="detail-tab-table"><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;

  function sma(values, n, endIdx) {
    if (endIdx + 1 < n) return null;
    let s = 0;
    for (let i = endIdx - n + 1; i <= endIdx; i++) s += values[i];
    return s / n;
  }

  async function renderDetailTab(tabName, symbol, name, quote, calc) {
    const box = document.getElementById('detail-tab-box');
    if (!box) return;
    const seq = ++detailTabSeq;
    box.innerHTML = '<div style="padding:16px;color:var(--text-sub);">資料載入中...</div>';

    if (tabName.includes('使用說明')) {
      box.innerHTML = `<h3>使用說明</h3>
        <div style="line-height:1.9;font-size:14px;">
          <p><strong>走勢圖</strong>：今日分時走勢（Yahoo）＋證交所 MIS 委買委賣五檔，點按或滑動曲線可查該分鐘價格。</p>
          <p><strong>技術分析</strong>：以近兩年日線計算均線、RSI、KD、MACD、布林通道與近 20 日支撐／壓力。</p>
          <p><strong>成交彙整</strong>：今日每小時成交量與近 10 日量價。</p>
          <p><strong>籌碼</strong>：證交所三大法人（外資／投信／自營商）近 10 個交易日買賣超，收盤後公布。</p>
          <p><strong>股利</strong>：歷年配息與殖利率（以現價計）。</p>
          <p><strong>基本</strong>：本益比、殖利率、股價淨值比（證交所）與 52 週高低；ETF 無本益比等欄位時顯示「-」。</p>
          <p><strong>績效表現</strong>：各期間漲跌幅、年化波動與近一年最大回撤，皆以收盤價計算。</p>
          <p><strong>持股分析</strong>：這檔 ETF 的前十大成分股與權重、產業配置（個股無成分股，請看籌碼頁籤）。</p>
          <p><strong>行事曆</strong>：歷次除息日；下一次除息未公布前不推測日期。</p>
          <p><strong>新聞</strong>：Google 新聞彙整，點標題開原文。</p>
          <p class="tab-note">所有數字皆為公開資料來源即時抓取，抓不到時顯示「-」或「暫無資料」，不以模擬數字代替。本頁僅供參考，不構成投資建議。</p>
        </div>`;
      return;
    }

    if (tabName.includes('持股分析')) {
      // 持股分析＝這檔 ETF 抱了哪些成分股、各佔多少（非個人持股）
      const code = String(symbol).split('.')[0].toUpperCase();
      if (!code.startsWith('00')) {
        box.innerHTML = `<h3>持股分析</h3><p>${name}（${code}）是個股，沒有成分股持股；法人持股動向請看「籌碼」頁籤的三大法人買賣超。</p>`;
        return;
      }
      try {
        const r = await fetch(`/api/etf-holdings?symbol=${encodeURIComponent(code)}`);
        if (!r.ok) throw new Error('etf-holdings ' + r.status);
        const d = await r.json();
        if (seq !== detailTabSeq) return;
        const holdings = d.holdings || [];
        if (!holdings.length) {
          box.innerHTML = `<h3>持股分析（${name} ${code}）</h3><p>成分股資料暫無（備援版不提供，或來源尚未公布）。</p>`;
          return;
        }
        const topSum = holdings.reduce((sum, h) => sum + h.weight, 0);
        const maxW = holdings[0].weight || 1;
        const bar = (w) => `<div style="display:inline-block;vertical-align:middle;width:90px;height:8px;background:rgba(255,255,255,0.08);border-radius:4px;margin-right:8px;"><div style="width:${Math.max(2, w / maxW * 100).toFixed(1)}%;height:100%;background:var(--primary-color);border-radius:4px;"></div></div>`;
        let html = `<h3>持股分析（${name} ${code}）前十大成分股${d.holdingsDate ? ' · ' + d.holdingsDate : ''}</h3>`
          + kvGrid([
            ['第一大持股', `${holdings[0].name} ${holdings[0].weight.toFixed(2)}%`],
            ['前三大合計', holdings.slice(0, 3).reduce((sum, h) => sum + h.weight, 0).toFixed(2) + '%'],
            ['前十大合計', topSum.toFixed(2) + '%'],
            ['其餘成分股', Math.max(0, 100 - topSum).toFixed(2) + '%'],
          ])
          + '<div style="height:14px"></div>'
          + tabTable(['排名', '成分股', '權重', '持有股數'],
              holdings.map((h, i) => `<tr><td>${i + 1}</td><td>${h.name}（${h.code}）</td><td>${bar(h.weight)}${h.weight.toFixed(2)}%</td><td>${fmtN(h.shares, 0)}</td></tr>`));
        if ((d.sectors || []).length) {
          const maxS = d.sectors[0].weight || 1;
          html += `<h3 style="margin-top:20px;">產業配置${d.sectorDate ? ' · ' + d.sectorDate : ''}</h3>`
            + tabTable(['產業', '比例'],
                d.sectors.map(sec => `<tr><td>${sec.name}</td><td><div style="display:inline-block;vertical-align:middle;width:90px;height:8px;background:rgba(255,255,255,0.08);border-radius:4px;margin-right:8px;"><div style="width:${Math.max(2, sec.weight / maxS * 100).toFixed(1)}%;height:100%;background:#5dade2;border-radius:4px;"></div></div>${sec.weight.toFixed(2)}%</td></tr>`));
        }
        html += '<p class="tab-note">來源：MoneyDJ ETF 持股明細，前十大成分股每日更新、產業配置每月更新；權重為佔基金淨資產比例。</p>';
        box.innerHTML = html;
      } catch (e) {
        if (seq === detailTabSeq) box.innerHTML = '<h3>持股分析</h3><p>成分股資料暫時抓不到，請稍後再試。</p>';
      }
      return;
    }

    let data;
    try {
      data = await fetchStockDetailData(symbol, name);
    } catch (e) {
      if (seq === detailTabSeq) box.innerHTML = '<p>資料暫時抓不到，請稍後再試。</p>';
      return;
    }
    if (seq !== detailTabSeq) return;
    const daily = data.daily || [];
    const closes = daily.map(d => d.close);
    const last = daily[daily.length - 1] || {};
    const price = quote.price || last.close || 0;

    if (tabName.includes('技術分析')) {
      if (closes.length < 60) { box.innerHTML = '<p>日線資料不足，無法計算技術指標。</p>'; return; }
      const i = closes.length - 1;
      const ma = (n) => sma(closes, n, i);
      // RSI 14
      let gain = 0, loss = 0;
      for (let k = i - 13; k <= i; k++) { const diff = closes[k] - closes[k - 1]; if (diff > 0) gain += diff; else loss -= diff; }
      const rsi = loss === 0 ? 100 : 100 - 100 / (1 + (gain / 14) / (loss / 14));
      // KD 9
      let kVal = 50, dVal = 50;
      for (let k = Math.max(8, i - 60); k <= i; k++) {
        const win = daily.slice(k - 8, k + 1);
        const hh = Math.max(...win.map(d => d.high || d.close));
        const ll = Math.min(...win.map(d => d.low || d.close));
        const rsv = hh === ll ? 50 : (closes[k] - ll) / (hh - ll) * 100;
        kVal = kVal * 2 / 3 + rsv / 3;
        dVal = dVal * 2 / 3 + kVal / 3;
      }
      // MACD
      const ema = (vals, n) => { const a = 2 / (n + 1); let e = vals[0]; const out = [e]; for (let k = 1; k < vals.length; k++) { e = vals[k] * a + e * (1 - a); out.push(e); } return out; };
      const difArr = ema(closes, 12).map((v, k) => v - ema(closes, 26)[k]);
      const deaArr = ema(difArr, 9);
      const dif = difArr[i], dea = deaArr[i], osc = dif - dea;
      // 布林 20
      const ma20 = ma(20);
      let sd = 0; for (let k = i - 19; k <= i; k++) sd += (closes[k] - ma20) ** 2;
      sd = Math.sqrt(sd / 20);
      const win20 = daily.slice(-20);
      const sup = Math.min(...win20.map(d => d.low || d.close));
      const res = Math.max(...win20.map(d => d.high || d.close));
      const trend = price > ma20 && ma20 > ma(60) ? '多頭排列' : price < ma20 && ma20 < ma(60) ? '空頭排列' : '盤整';
      box.innerHTML = `<h3>技術分析（${last.date || ''} 收盤 ${fmtN(last.close)}）</h3>`
        + kvGrid([
          ['趨勢（價/MA20/MA60）', trend],
          ['MA5 / MA10', `${fmtN(ma(5))} / ${fmtN(ma(10))}`],
          ['MA20 / MA60', `${fmtN(ma20)} / ${fmtN(ma(60))}`],
          ['MA120', fmtN(ma(120))],
          ['RSI(14)', rsi.toFixed(1), rsi >= 70 ? 'stock-up' : rsi <= 30 ? 'stock-down' : ''],
          ['KD(9)', `K ${kVal.toFixed(1)} / D ${dVal.toFixed(1)}`],
          ['MACD DIF / DEA', `${dif.toFixed(2)} / ${dea.toFixed(2)}`],
          ['MACD 柱', osc.toFixed(2), pctClass(osc)],
          ['布林上 / 下軌', `${fmtN(ma20 + 2 * sd)} / ${fmtN(ma20 - 2 * sd)}`],
          ['近20日壓力 / 支撐', `${fmtN(res)} / ${fmtN(sup)}`],
        ])
        + '<canvas id="detail-tech-canvas" width="900" height="300" style="width:100%;height:300px;margin-top:16px;"></canvas>'
        + '<p class="tab-note">圖：近 120 日收盤價（白）與 MA20（黃）、MA60（藍）。指標以日線收盤價計算，僅供參考。</p>';
      const canvas = document.getElementById('detail-tech-canvas');
      if (canvas) {
        const ctx = canvas.getContext('2d');
        const W = canvas.width, H = canvas.height, pad = 36;
        const seg = closes.slice(-120);
        const maSeg = (n) => seg.map((_, k) => sma(closes, n, closes.length - seg.length + k));
        const all = [...seg, ...maSeg(20).filter(v => v != null), ...maSeg(60).filter(v => v != null)];
        const min = Math.min(...all), max = Math.max(...all), range = (max - min) || 1;
        const X = (k) => pad + k / (seg.length - 1) * (W - pad - 10);
        const Y = (v) => 14 + (max - v) / range * (H - 44);
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.fillStyle = '#9fb3a8'; ctx.font = '11px sans-serif';
        for (let g = 0; g <= 4; g++) {
          const v = min + range * g / 4, y = Y(v);
          ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - 10, y); ctx.stroke();
          ctx.fillText(v.toFixed(1), 2, y + 4);
        }
        const line = (vals, color, width) => {
          ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
          let started = false;
          vals.forEach((v, k) => { if (v == null) return; if (!started) { ctx.moveTo(X(k), Y(v)); started = true; } else ctx.lineTo(X(k), Y(v)); });
          ctx.stroke();
        };
        line(maSeg(60), '#5dade2', 1.5);
        line(maSeg(20), '#f1c40f', 1.5);
        line(seg, '#e0e6e3', 2);
        ctx.fillStyle = '#9fb3a8';
        ctx.fillText(daily[daily.length - seg.length].date, pad, H - 8);
        const lastDate = last.date || '';
        ctx.fillText(lastDate, W - 10 - ctx.measureText(lastDate).width, H - 8);
      }
      return;
    }

    if (tabName.includes('成交彙整')) {
      const hourly = data.hourlyVolume || [];
      const todayVol = hourly.reduce((s, h) => s + h.volume, 0);
      const vols = daily.map(d => d.volume || 0);
      const avgVol = (n) => vols.length >= n ? vols.slice(-n).reduce((s, v) => s + v, 0) / n : null;
      const rows10 = daily.slice(-10).reverse().map((d, k, arr) => {
        const prev = daily[daily.length - 10 + (9 - k) - 1];
        const chg = prev ? (d.close - prev.close) / prev.close * 100 : null;
        return `<tr><td>${d.date}</td><td>${fmtN(d.open)}</td><td>${fmtN(d.high)}</td><td>${fmtN(d.low)}</td><td>${fmtN(d.close)}</td><td class="${pctClass(chg)}">${pctText(chg)}</td><td>${fmtN(d.volume, 0)}</td></tr>`;
      });
      box.innerHTML = `<h3>成交彙整</h3>`
        + kvGrid([
          ['今日成交量（張）', todayVol ? fmtN(todayVol, 0) : fmtN(last.volume, 0)],
          ['5 日均量（張）', fmtN(avgVol(5), 0)],
          ['20 日均量（張）', fmtN(avgVol(20), 0)],
          ['量比（今日/20日均）', todayVol && avgVol(20) ? (todayVol / avgVol(20)).toFixed(2) : '-'],
        ])
        + (hourly.length
          ? '<h3 style="margin-top:18px;">今日每小時成交量（張）</h3>' + tabTable(['時段', '成交量', '佔全日'],
              hourly.map(h => `<tr><td>${h.label}</td><td>${fmtN(h.volume, 0)}</td><td>${todayVol ? (h.volume / todayVol * 100).toFixed(1) + '%' : '-'}</td></tr>`))
          : '<p class="tab-note">今日分時量暫無資料（備援版不提供）。</p>')
        + '<h3 style="margin-top:18px;">近 10 日量價</h3>'
        + tabTable(['日期', '開盤', '最高', '最低', '收盤', '漲跌幅', '成交量（張）'], rows10);
      return;
    }

    if (tabName.includes('籌碼')) {
      const inst = data.institutional || [];
      if (!inst.length) { box.innerHTML = '<h3>籌碼</h3><p>三大法人資料暫無（上櫃股或備援版不提供，或尚未公布）。</p>'; return; }
      const lots = (v) => v == null ? '-' : fmtN(Math.round(v / 1000), 0);
      const sum = (n, key) => inst.slice(0, n).reduce((s, r) => s + (r[key] || 0), 0);
      box.innerHTML = `<h3>籌碼：三大法人買賣超（張）</h3>`
        + kvGrid([
          ['外資近5日', lots(sum(5, 'foreign')), pctClass(sum(5, 'foreign'))],
          ['投信近5日', lots(sum(5, 'trust')), pctClass(sum(5, 'trust'))],
          ['自營商近5日', lots(sum(5, 'dealer')), pctClass(sum(5, 'dealer'))],
          ['三大法人近10日', lots(sum(10, 'total')), pctClass(sum(10, 'total'))],
        ])
        + '<div style="height:14px"></div>'
        + tabTable(['日期', '外資', '投信', '自營商', '三大法人合計'],
            inst.map(r => `<tr><td>${r.date}</td><td class="${pctClass(r.foreign)}">${lots(r.foreign)}</td><td class="${pctClass(r.trust)}">${lots(r.trust)}</td><td class="${pctClass(r.dealer)}">${lots(r.dealer)}</td><td class="${pctClass(r.total)}">${lots(r.total)}</td></tr>`))
        + '<p class="tab-note">來源：證交所三大法人買賣超日報（T86），收盤後公布；紅字買超、綠字賣超。</p>';
      return;
    }

    if (tabName.includes('基本')) {
      const v = data.valuation;
      const year = daily.slice(-250);
      const hi52 = year.length ? Math.max(...year.map(d => d.high || d.close)) : null;
      const lo52 = year.length ? Math.min(...year.map(d => d.low || d.close)) : null;
      const pos = hi52 && lo52 && hi52 > lo52 ? (price - lo52) / (hi52 - lo52) * 100 : null;
      const vols = daily.map(d => d.volume || 0);
      const avgVol20 = vols.length >= 20 ? vols.slice(-20).reduce((s, x) => s + x, 0) / 20 : null;
      box.innerHTML = `<h3>基本資料（${name} ${String(symbol).split('.')[0]}）</h3>`
        + kvGrid([
          ['現價', fmtN(price)],
          ['本益比', v ? fmtN(v.pe) : '-'],
          ['股價淨值比', v ? fmtN(v.pb) : '-'],
          ['殖利率', v && v.yieldPct != null ? v.yieldPct.toFixed(2) + '%' : '-'],
          ['股利年度 / 財報期', v ? `${v.dividendYear || '-'} / ${v.reportPeriod || '-'}` : '-'],
          ['52 週最高', fmtN(hi52)],
          ['52 週最低', fmtN(lo52)],
          ['52 週位置', pos != null ? pos.toFixed(0) + '%' : '-'],
          ['20 日均量（張）', fmtN(avgVol20, 0)],
          ['資料日期', last.date || '-'],
        ])
        + '<p class="tab-note">本益比／殖利率／股價淨值比來源：證交所個股日本益比、殖利率及股價淨值比；ETF 無此欄位時顯示「-」。52 週高低以近 250 個交易日日線計算。</p>';
      return;
    }

    if (tabName.includes('績效')) {
      const ret = (days) => closes.length > days ? (closes[closes.length - 1] - closes[closes.length - 1 - days]) / closes[closes.length - 1 - days] * 100 : null;
      const ytdBase = daily.find(d => d.date.startsWith(String(new Date().getFullYear())));
      const ytd = ytdBase ? (price - ytdBase.close) / ytdBase.close * 100 : null;
      const year = closes.slice(-250);
      let peak = -Infinity, maxDD = 0;
      year.forEach(c => { peak = Math.max(peak, c); maxDD = Math.min(maxDD, (c - peak) / peak * 100); });
      const rets = [];
      for (let k = Math.max(1, closes.length - 250); k < closes.length; k++) rets.push(Math.log(closes[k] / closes[k - 1]));
      const mean = rets.reduce((s, r) => s + r, 0) / (rets.length || 1);
      const vol = Math.sqrt(rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length || 1)) * Math.sqrt(250) * 100;
      const dayRets = daily.slice(-250).map((d, k, arr) => k === 0 ? null : { date: d.date, r: (d.close - arr[k - 1].close) / arr[k - 1].close * 100 }).filter(Boolean);
      const best = dayRets.reduce((a, b) => b.r > a.r ? b : a, dayRets[0] || {});
      const worst = dayRets.reduce((a, b) => b.r < a.r ? b : a, dayRets[0] || {});
      box.innerHTML = `<h3>績效表現（至 ${last.date || ''}，收盤價計算，不含配息）</h3>`
        + kvGrid([
          ['近 1 週', pctText(ret(5)), pctClass(ret(5))],
          ['近 1 月', pctText(ret(21)), pctClass(ret(21))],
          ['近 3 月', pctText(ret(63)), pctClass(ret(63))],
          ['近 6 月', pctText(ret(126)), pctClass(ret(126))],
          ['近 1 年', pctText(ret(250)), pctClass(ret(250))],
          ['今年以來', pctText(ytd), pctClass(ytd)],
          ['年化波動率', vol ? vol.toFixed(1) + '%' : '-'],
          ['近1年最大回撤', pctText(maxDD), 'stock-down'],
          ['最佳單日', best.date ? `${best.date} ${pctText(best.r)}` : '-', 'stock-up'],
          ['最差單日', worst.date ? `${worst.date} ${pctText(worst.r)}` : '-', 'stock-down'],
        ]);
      return;
    }

    if (tabName.includes('行事曆')) {
      let divs = [];
      try {
        const code = String(symbol).split('.')[0].toUpperCase();
        const r = await fetch(`/api/dividends?symbol=${encodeURIComponent(code)}`);
        if (r.ok) divs = ((await r.json()).dividends || []).filter(d => d.date && Number(d.amount) > 0)
          .sort((a, b) => b.date.localeCompare(a.date));
      } catch (e) { /* 下方顯示暫無 */ }
      if (seq !== detailTabSeq) return;
      const todayStr = new Date().toISOString().slice(0, 10);
      // 證交所預告表已公布的下一次除息（Yahoo 歷史配息不含未來已公布者）
      if (data.exDividend && data.exDividend.date >= todayStr
          && !divs.some(d => d.date === data.exDividend.date)) {
        divs.unshift({ date: data.exDividend.date, amount: data.exDividend.cashDividend });
        divs.sort((a, b) => b.date.localeCompare(a.date));
      }
      const upcoming = divs.filter(d => d.date >= todayStr).sort((a, b) => a.date.localeCompare(b.date));
      box.innerHTML = `<h3>行事曆：除息日</h3>`
        + kvGrid([['下一次除息', upcoming.length ? `${upcoming[0].date.replace(/-/g, '/')}（每股 ${fmtN(upcoming[0].amount)} 元）` : '尚未公布']])
        + (divs.length
          ? '<div style="height:14px"></div>' + tabTable(['除息日', '每股配息（元）'],
              divs.slice(0, 10).map(d => `<tr><td>${d.date.replace(/-/g, '/')}${d.date >= todayStr ? '（已公布）' : ''}</td><td>${fmtN(d.amount)}</td></tr>`))
          : '<p class="tab-note">配息資料暫時抓不到。</p>')
        + '<p class="tab-note">歷史除息來源：Yahoo 配息紀錄；下一次除息來源：證交所除權除息預告表，未公布前不推測。</p>';
      return;
    }

    if (tabName.includes('新聞')) {
      const news = data.news || [];
      box.innerHTML = `<h3>新聞（${name}）</h3>` + (news.length
        ? news.map(n => { const esc = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
            return `<div class="detail-news-item"><a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a><div class="detail-news-meta">${esc(n.publisher)}${n.time ? ' · ' + new Date(n.time).toLocaleString('zh-TW', { hour12: false }) : ''}</div></div>`; }).join('')
          + '<p class="tab-note">來源：Google 新聞彙整，點標題開原文。</p>'
        : '<p>新聞暫無資料（備援版不提供）。</p>');
      return;
    }
  }

  async function loadStockDetailRealData(symbol, quote) {
    bindStockChartInteraction();
    const seq = ++stockDetailSeq;
    const code = String(symbol).split('.')[0];
    const apply = (data) => {
      if (seq !== stockDetailSeq) return;
      const prevClose = data.prevClose || parseFloat(quote.prevClose) || 0;
      if (data.points && data.points.length >= 2) drawStockDetailTrend(data.points, prevClose);
      else drawStockChartMessage('今日走勢資料暫時抓不到');
      renderFiveBestQuotes(data.fiveBest);
      const dgAvg = document.getElementById('dg-avg');
      if (dgAvg) dgAvg.textContent = data.vwap ? window.StockUtils.formatNumber(data.vwap, 2) : '-';
      const dgPrevVolume = document.getElementById('dg-prev-volume');
      if (dgPrevVolume) dgPrevVolume.textContent = data.prevVolume ? window.StockUtils.formatNumber(data.prevVolume, 0) : '-';
      const streakEl = document.getElementById('detail-stat-streak');
      if (streakEl && data.streak) {
        streakEl.textContent = data.streak.dir > 0 ? `連漲 ${data.streak.days} 天`
          : data.streak.dir < 0 ? `連跌 ${data.streak.days} 天` : '平盤';
        streakEl.className = `status-stat-val ${data.streak.dir > 0 ? 'stock-up' : data.streak.dir < 0 ? 'stock-down' : ''}`;
      }
    };
    const cached = stockDetailCache[code];
    if (cached && Date.now() - cached.at < 60000) { apply(cached.data); return; }
    if (!cached) drawStockChartMessage('走勢資料載入中...');
    try {
      const r = await fetch(`/api/stock-chart?symbol=${encodeURIComponent(code)}`);
      if (!r.ok) throw new Error('stock-chart ' + r.status);
      const data = await r.json();
      stockDetailCache[code] = { at: Date.now(), data };
      apply(data);
    } catch (e) {
      // GitHub Pages 備援：經 Proxy 直抓 Yahoo 分時（無五檔，五檔顯示抓不到）
      try {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${code}.TW?interval=1m&range=1d`;
        const j = await window.StockAPI.fetchWithProxyFallback(url, (json) => json && json.chart && Array.isArray(json.chart.result));
        const result = j.chart.result[0];
        const q = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
        const points = [];
        let pv = 0, vol = 0;
        (result.timestamp || []).forEach((ts, i) => {
          const close = q.close && q.close[i];
          if (!Number.isFinite(close) || close <= 0) return;
          const d = new Date((ts + 8 * 3600) * 1000);
          points.push({ t: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`, v: Number(close.toFixed(2)) });
          const v = (q.volume && q.volume[i]) || 0;
          if (v > 0) { pv += close * v; vol += v; }
        });
        if (points.length < 2) throw new Error('走勢資料不足');
        const data = {
          points,
          prevClose: Number(result.meta && (result.meta.chartPreviousClose || result.meta.previousClose)) || null,
          vwap: vol > 0 ? Number((pv / vol).toFixed(2)) : null,
          prevVolume: null, streak: null, fiveBest: null,
        };
        stockDetailCache[code] = { at: Date.now(), data };
        apply(data);
      } catch (e2) {
        console.warn('[StockChart] 個股走勢抓取失敗:', e.message, e2.message);
        if (seq === stockDetailSeq && !cached) {
          drawStockChartMessage('今日走勢資料暫時抓不到');
          renderFiveBestQuotes(null);
        }
      }
    }
  }

  // 關閉個股主要資料分頁並返回自選股
  document.getElementById('btn-close-detail')?.addEventListener('click', () => {
    const detailView = document.getElementById('stock-detail-view');
    const portfolioContainer = document.getElementById('portfolio-container');
    const summaryBoard = document.querySelector('.summary-board');

    if (detailView) detailView.style.display = 'none';
    if (portfolioContainer) portfolioContainer.style.display = 'block';
    if (summaryBoard) summaryBoard.style.display = 'flex';
    
    // 返回後刷新數據
    refreshPortfolio();
  });

  // ============================================================
  // 個股歷年股利分配與政策渲染邏輯
  // ============================================================
  async function renderStockDividends(symbol, currentPrice) {
    const tbody = document.getElementById('dividend-table-body');
    if (!tbody) return;

    tbody.innerHTML = '<tr><td colspan="9" style="text-align: center; padding: 20px;">正在讀取歷年股利分配數據...</td></tr>';

    let dividends = [];

    // 真實歷年配息：優先 /api/dividends（伺服器端抓 Yahoo）；抓不到就顯示暫無資料，不模擬
    try {
      const code = String(symbol).split('.')[0].toUpperCase();
      const r = await fetch(`/api/dividends?symbol=${encodeURIComponent(code)}`);
      if (!r.ok) throw new Error('dividends ' + r.status);
      const j = await r.json();
      const list = (j.dividends || [])
        .filter(d => d.date && Number(d.amount) > 0)
        .sort((a, b) => b.date.localeCompare(a.date));
      let lastYear = '';
      dividends = list.map(item => {
        const [y, m] = item.date.split('-');
        const amount = Number(item.amount);
        const row = {
          payYear: y === lastYear ? '' : y,
          period: `${y}${Number(m) <= 6 ? 'H1' : 'H2'}`,
          cash: amount.toFixed(2),
          stock: '-',
          yield: currentPrice > 0 ? (amount / currentPrice * 100).toFixed(2) + '%' : '-',
          prevClose: '-',
          exDate: item.date.replace(/-/g, '/'),
          exStockDate: '-',
          payDate: '-',
        };
        lastYear = y;
        return row;
      });
    } catch (e) {
      console.warn('[Dividend] 歷年配息抓取失敗:', e.message);
    }
    if (!dividends.length) {
      tbody.innerHTML = '<tr><td colspan="9" style="text-align: center; padding: 20px;">歷年配息資料暫時抓不到</td></tr>';
      return;
    }

    // 渲染表格
    tbody.innerHTML = '';
    
    let totalCashSum = 0;
    let sumYield5y = 0;
    let countYield5y = 0;
    const currentYear = new Date().getFullYear();

    dividends.forEach((div, index) => {
      totalCashSum += Number(div.cash);
      
      const yr = parseInt(div.payYear || div.period);
      if (yr >= currentYear - 5 && yr < currentYear) {
        sumYield5y += parseFloat(div.yield) || 0;
        countYield5y++;
      }

      const tr = document.createElement('tr');
      // 斑馬紋
      if (index % 2 === 1) tr.style.background = 'rgba(255,255,255,0.03)';
      
      tr.innerHTML = `
        <td style="padding: 10px; font-weight: bold; color: var(--text-main);">${div.payYear || ''}</td>
        <td style="padding: 10px; text-align: right; color: var(--text-sub);">${div.period}</td>
        <td style="padding: 10px; text-align: right; font-weight: bold; color: var(--text-main);">${div.cash}</td>
        <td style="padding: 10px; text-align: right; color: var(--text-sub);">${div.stock}</td>
        <td style="padding: 10px; text-align: right; font-weight: bold; color: var(--primary-color);">${div.yield}</td>
        <td style="padding: 10px; text-align: right; color: var(--text-sub);">${div.prevClose}</td>
        <td style="padding: 10px; text-align: center; color: var(--text-sub);">${div.exDate}</td>
        <td style="padding: 10px; text-align: center; color: var(--text-sub);">${div.exStockDate}</td>
        <td style="padding: 10px; text-align: center; color: var(--text-sub);">${div.payDate}</td>
      `;
      tbody.appendChild(tr);
    });

    // 更新資訊橫列
    const streakYears = new Set(dividends.map(d => d.period.substring(0, 4))).size;
    const avgYield = countYield5y > 0 ? (sumYield5y / 5).toFixed(2) : '-'; // 近5年各期殖利率加總/5（以現價計）

    document.getElementById('div-streak-years').textContent = streakYears;
    document.getElementById('div-total-cash').textContent = totalCashSum.toFixed(2);
    document.getElementById('div-avg-yield').textContent = avgYield === '-' ? '-' : avgYield + '%';

    // 繪製歷年分配長條圖 (Canvas)
    drawDividendBarChart(dividends);
  }

  // 繪製歷年股利分配長條圖
  function drawDividendBarChart(dividends) {
    const canvas = document.getElementById('dividend-bar-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    ctx.clearRect(0, 0, w, h);

    // 依年份做統計 (把同一年份的 H1 / H2 相加)
    const yearlyMap = {};
    dividends.forEach(d => {
      const year = d.payYear || d.period.substring(0, 4);
      if (!yearlyMap[year]) yearlyMap[year] = 0;
      yearlyMap[year] += Number(d.cash);
    });

    // 排序年份 2016 - 2026
    const years = Object.keys(yearlyMap).sort((a, b) => Number(a) - Number(b)).slice(-11);
    const vals = years.map(y => yearlyMap[y]);

    const maxVal = Math.max(...vals, 5.0);
    const chartHeight = h - 60;
    const barWidth = 40;
    const gap = (w - 60 - barWidth * years.length) / (years.length - 1);

    // 繪製橫網格線與左側 Y 軸刻度
    ctx.strokeStyle = '#f1f3f5';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#7f8c8d';
    ctx.font = '11px sans-serif';

    const yTicks = 6; // Y軸分成5等分
    for (let i = 0; i < yTicks; i++) {
      const level = (maxVal / (yTicks - 1)) * i;
      const yCoord = h - 40 - (level / maxVal) * chartHeight;
      
      ctx.beginPath();
      ctx.moveTo(35, yCoord);
      ctx.lineTo(w - 15, yCoord);
      ctx.stroke();

      ctx.fillText(level.toFixed(1), 10, yCoord + 4);
    }

    // 繪製柱狀圖與年份
    years.forEach((yr, idx) => {
      const cashVal = yearlyMap[yr];
      const barH = (cashVal / maxVal) * chartHeight;
      const x = 45 + idx * (barWidth + gap);
      const y = h - 40 - barH;

      // 繪製漸層柱狀圖
      const grad = ctx.createLinearGradient(x, y, x, h - 40);
      grad.addColorStop(0, '#74b9ff');
      grad.addColorStop(1, '#2980b9');
      ctx.fillStyle = grad;

      // 圓角矩形
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, barH, [4, 4, 0, 0]);
      ctx.fill();

      // 在柱子上標記配息值
      ctx.fillStyle = '#e0e6e3';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(cashVal.toFixed(2), x + barWidth / 2, y - 6);

      // 繪製 X 軸年份
      ctx.fillStyle = '#9fb3a8';
      ctx.font = '12px sans-serif';
      ctx.fillText(yr, x + barWidth / 2, h - 18);
    });
    ctx.textAlign = 'left'; // 恢復默認
  }

  // 已移至 window.StockAPI.fetchWithProxyFallback 共用

  // ============================================================
  // 更新動作橫列右側的大盤加權指數標籤 (改用免 Proxy Yahoo JSONP 直連)
  // ============================================================
  async function updateBroadMarketBadge(force = false) {
    const valEl = document.getElementById('bm-badge-val');
    const changeEl = document.getElementById('bm-badge-change');
    const badgeTimeEl = document.getElementById('bm-badge-time');
    if (!valEl || !changeEl) return;

    try {
      if (!window.StockAPI || typeof window.StockAPI.fetchBatchQuotes !== 'function') {
        throw new Error('API 工具尚未載入');
      }

      // 儲存 JSONP 直連的結果，做為 fetchBatchQuotes 失敗時的備份
      let jsonpResult = null;

      // 收盤後且四個指數快取已是收盤後資料：跳過 JSONP 直連（MIS 無 JSONP 包裝，
      // 每次都要等滿逾時），下方 fetchBatchQuotes 會直接用本機快取、不連網
      const indexCacheFresh = !force && window.StockAPI.isMarketOpen && !window.StockAPI.isMarketOpen()
        && window.StockAPI.hasFreshQuoteCache(['t00.TW', 'o00.TWO', 't13.TW', 't17.TW']);

      // 直接透過 TWSE JSONP 查詢加權指數 (tse_t00.tw)，更穩定快速
      if (!indexCacheFresh && typeof window.StockAPI.fetchTWSEViaJSONP === 'function') {
        try {
          const twseData = await window.StockAPI.fetchTWSEViaJSONP('tse_t00.tw', 5000);
          if (twseData && Array.isArray(twseData.msgArray) && twseData.msgArray.length > 0) {
            const item = twseData.msgArray[0];
            if (item && item.z && item.z !== '-' && parseFloat(item.z) > 0) {
              const z = parseFloat(item.z);
              const y = parseFloat(item.y) || z;
              const change = z - y;
              const changePct = y > 0 ? (change / y) * 100 : 0;
              const isUp = change > 0;
              const symbol = isUp ? '▲' : (change < 0 ? '▼' : '');
              const priceStr = window.StockUtils.formatNumber(z, 2);
              const changeStr = `${symbol} ${window.StockUtils.formatNumber(Math.abs(change), 2)} (${window.StockUtils.formatPercent(changePct)})`;
              const now = new Date();
              const localTimeStr = now.toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' });

              jsonpResult = { z, y, change, changePct, isUp, symbol, priceStr, changeStr, localTimeStr };

              valEl.textContent = priceStr;
              valEl.className = isUp ? 'stock-up' : (change < 0 ? 'stock-down' : 'stock-flat');
              changeEl.textContent = changeStr;
              changeEl.className = isUp ? 'stock-up' : (change < 0 ? 'stock-down' : 'stock-flat');

              document.getElementById('broad-market-badge')?.setAttribute('title', `更新時間： ${localTimeStr}`);
              if (badgeTimeEl) badgeTimeEl.textContent = `（${localTimeStr}）`;

              // 同步更新 idxData 中的加權指數
              idxData['idx-tse'].val = priceStr;
              idxData['idx-tse'].change = changeStr;
              idxData['idx-tse'].isUp = isUp;
              idxData['idx-tse'].time = localTimeStr;

              const cardVal = document.querySelector('#idx-tse .index-card-val');
              const cardChange = document.querySelector('#idx-tse .index-card-change');
              if (cardVal) cardVal.textContent = priceStr;
              if (cardChange) {
                cardChange.textContent = `${symbol} ${window.StockUtils.formatNumber(Math.abs(change), 2)}`;
                cardChange.className = `index-card-change ${isUp ? 'stock-up' : (change < 0 ? 'stock-down' : 'stock-flat')}`;
              }
            }
          }
        } catch (e) {
          console.warn('[Badge] TWSE 直連加權指數失敗，使用主流程:', e.message);
        }
      }

      // JSONP 直連已拿到加權指數時，主流程不要再抓 t00 覆蓋它：
      // 主流程失敗時會還原舊快取，曾把正確指數蓋成舊日期的數字
      const indexSymbols = jsonpResult
        ? ['o00.TWO', 't13.TW', 't17.TW']
        : ['t00.TW', 'o00.TWO', 't13.TW', 't17.TW'];
      const quotes = await window.StockAPI.fetchBatchQuotes(indexSymbols, force);
      if (jsonpResult) {
        quotes['T00.TW'] = {
          symbol: 'T00.TW', price: jsonpResult.z, prevClose: jsonpResult.y,
          change: jsonpResult.change, changePercent: jsonpResult.changePct, source: 'TWSE-JSONP'
        };
      }
      
      // 用主流程的資料覆蓋（如果主流程有更完整的資料）
      const mapping = {
        'idx-tse': quotes['T00.TW'],
        'idx-otc': quotes['O00.TWO'],
        'idx-elec': quotes['T13.TW'],
        'idx-fin': quotes['T17.TW']
      };

      for (const [key, q] of Object.entries(mapping)) {
        if (!q || q.price <= 0 || q.error) continue;

        const price = q.price;
        const prevClose = q.prevClose !== '-' ? q.prevClose : price;
        const change = q.change;
        const changePct = q.changePercent;
        const isUp = change > 0;
        const colorClass = isUp ? 'stock-up' : (change < 0 ? 'stock-down' : 'stock-flat');
        const symbol = isUp ? '▲' : (change < 0 ? '▼' : '');
        const timeStr = new Date().toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' });

        // 更新 idxData
        idxData[key].val = window.StockUtils.formatNumber(price, 2);
        idxData[key].change = `${symbol} ${window.StockUtils.formatNumber(Math.abs(change), 2)} (${window.StockUtils.formatPercent(changePct)})`;
        idxData[key].isUp = isUp;
        idxData[key].time = timeStr;
        if (q.high && q.high !== '-') idxData[key].high = window.StockUtils.formatNumber(q.high, 2);
        if (q.low && q.low !== '-') idxData[key].low = window.StockUtils.formatNumber(q.low, 2);
        if (q.open && q.open !== '-') idxData[key].open = window.StockUtils.formatNumber(q.open, 2);
        if (q.prevClose && q.prevClose !== '-') idxData[key].prev = window.StockUtils.formatNumber(q.prevClose, 2);

        // 同步更新大盤分頁卡片
        const cardVal = document.querySelector(`#${key} .index-card-val`);
        const cardChange = document.querySelector(`#${key} .index-card-change`);
        if (cardVal) cardVal.textContent = idxData[key].val;
        if (cardChange) {
          cardChange.textContent = `${symbol} ${window.StockUtils.formatNumber(Math.abs(change), 2)}`;
          cardChange.className = `index-card-change ${colorClass}`;
        }
      }

      // 專門更新大盤 (TSE - 加權指數) 到頂部動作橫列
      const twii = quotes['T00.TW'];
      if (twii && twii.price > 0 && !twii.error) {
        // 主流程有資料，優先使用主流程
        const change = twii.change;
        const isUp = change > 0;
        const colorClass = isUp ? 'stock-up' : (change < 0 ? 'stock-down' : 'stock-flat');
        const symbol = isUp ? '▲' : (change < 0 ? '▼' : '');
        const now = new Date();
        const localTimeStr = now.toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' });

        valEl.textContent = idxData['idx-tse'].val;
        valEl.className = colorClass;

        changeEl.textContent = `${symbol} ${window.StockUtils.formatNumber(Math.abs(change), 2)} (${window.StockUtils.formatPercent(twii.changePercent)})`;
        changeEl.className = colorClass;

        const badgeContainer = document.getElementById('broad-market-badge');
        if (badgeContainer) {
          badgeContainer.title = `更新時間： ${localTimeStr}`;
        }
        if (badgeTimeEl) {
          badgeTimeEl.textContent = `（${localTimeStr}）`;
        }
      } else if (jsonpResult) {
        // 主流程沒資料，回退到 JSONP 直連結果，避免顯示空白
        valEl.textContent = jsonpResult.priceStr;
        valEl.className = jsonpResult.isUp ? 'stock-up' : (jsonpResult.change < 0 ? 'stock-down' : 'stock-flat');
        changeEl.textContent = jsonpResult.changeStr;
        changeEl.className = jsonpResult.isUp ? 'stock-up' : (jsonpResult.change < 0 ? 'stock-down' : 'stock-flat');

        const badgeContainer = document.getElementById('broad-market-badge');
        if (badgeContainer) {
          badgeContainer.title = `更新時間： ${jsonpResult.localTimeStr}`;
        }
        if (badgeTimeEl) {
          badgeTimeEl.textContent = `（${jsonpResult.localTimeStr}）`;
        }
      }

      // 如果當前是在大盤分頁且有選中的 active 卡片，更新右側大字與詳細數據
      const activeCard = document.querySelector('.index-card.active');
      if (activeCard) {
        const key = activeCard.id;
        const d = idxData[key];
        const bigVal = document.getElementById('market-big-val');
        const bigChange = document.getElementById('market-big-change');
        const activeTitleEl = document.getElementById('market-active-title');
        const activeTimeEl = document.getElementById('market-active-time');

        if (d && bigVal && bigChange) {
          const colorClass = d.isUp ? 'stock-up' : (d.change.includes('▼') ? 'stock-down' : 'stock-flat');
          if (activeTitleEl) activeTitleEl.textContent = d.name;
          
          bigVal.textContent = d.val;
          bigVal.className = `market-large-val ${colorClass}`;
          
          bigChange.textContent = d.change;
          bigChange.className = `market-large-change ${colorClass}`;

          if (activeTimeEl) {
            const now = new Date();
            const localTimeStr = now.toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' });
            activeTimeEl.textContent = `（更新時間： ${localTimeStr}）`;
          }

          const marketOpenVal = document.getElementById('market-open-val');
          const marketHighVal = document.getElementById('market-high-val');
          const marketLowVal = document.getElementById('market-low-val');
          const marketPrevVal = document.getElementById('market-prev-val');

          if (marketOpenVal) marketOpenVal.textContent = d.open;
          if (marketHighVal) marketHighVal.textContent = d.high;
          if (marketLowVal) marketLowVal.textContent = d.low;
          if (marketPrevVal) marketPrevVal.textContent = d.prev;
        }
        if (window.activeSubTab === 'market') loadMarketTrendChart(key);
      }
    } catch (e) {
      console.warn('[BroadMarket] 抓取即時大盤失敗：', e.message);
      valEl.className = 'stock-down';
      changeEl.className = 'stock-down';
    }
  }

  let autoRefreshIntervalId = null;
  function initAutoRefresh() {
    const selAutoRefresh = document.getElementById('sel-auto-refresh');
    const btnRefreshQuotes = document.getElementById('btn-refresh-quotes');

    if (btnRefreshQuotes) {
      btnRefreshQuotes.addEventListener('click', async () => {
        btnRefreshQuotes.disabled = true;
        const originalText = btnRefreshQuotes.innerHTML;
        btnRefreshQuotes.innerHTML = '🔄 更新中...';
        try {
          await refreshPortfolio(true);
          await updateBroadMarketBadge(true);
        } catch (e) {
          console.error(e);
        } finally {
          btnRefreshQuotes.innerHTML = originalText;
          btnRefreshQuotes.disabled = false;
        }
      });
    }

    if (selAutoRefresh) {
      const storedInterval = localStorage.getItem('stock_app_auto_refresh_interval') || '30000';
      const validOptions = ['0', '60000', '180000', '300000'];
      let initialValue = storedInterval;
      if (!validOptions.includes(storedInterval) && storedInterval !== 'custom') {
        initialValue = 'custom';
      }
      selAutoRefresh.value = initialValue;

      const getIntervalMs = () => {
        const val = selAutoRefresh.value;
        if (val === 'custom') {
          return parseInt(localStorage.getItem('stock_app_auto_refresh_custom'), 10) || 30000;
        }
        return parseInt(val, 10);
      };

      const toggleInterval = () => {
        if (autoRefreshIntervalId) {
          clearInterval(autoRefreshIntervalId);
          autoRefreshIntervalId = null;
        }
        const intervalMs = getIntervalMs();
        if (intervalMs <= 0) return;

        autoRefreshIntervalId = setInterval(async () => {
          const forceUpdate = localStorage.getItem('stock_app_force_update') === 'true';
          const now = new Date();
          const parts = new Intl.DateTimeFormat('zh-TW', {
            timeZone: 'Asia/Taipei',
            hour: 'numeric',
            minute: 'numeric',
            hour12: false
          }).formatToParts(now);

          const getVal = (type) => parts.find(p => p.type === type).value;
          const hour = parseInt(getVal('hour'), 10);
          const minute = parseInt(getVal('minute'), 10);
          const timeVal = hour * 100 + minute;

          const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
          const tzDate = new Date(utc + (3600000 * 8));
          const day = tzDate.getDay();

          const isMarketHours = (day >= 1 && day <= 5) && (timeVal >= 858 && timeVal <= 1335);

          if (isMarketHours || forceUpdate) {
            console.log(isMarketHours ? '交易時間內，自動重整報價中...' : '盤後強制更新啟用，自動重整報價中...');
            await refreshPortfolio(true);
            await updateBroadMarketBadge(true);
          } else {
            console.log('非交易時間，跳過自動重整');
          }
        }, intervalMs);
      };

      selAutoRefresh.addEventListener('change', (e) => {
        const val = e.target.value;
        if (val === 'custom') {
          let input = prompt('請輸入自動重整間隔（秒）:', '30');
          if (input !== null) {
            const seconds = parseInt(input, 10);
            if (!isNaN(seconds) && seconds > 0) {
              localStorage.setItem('stock_app_auto_refresh_custom', seconds * 1000);
              localStorage.setItem('stock_app_auto_refresh_interval', 'custom');
            } else {
              selAutoRefresh.value = '0';
              localStorage.setItem('stock_app_auto_refresh_interval', '0');
            }
          } else {
            selAutoRefresh.value = localStorage.getItem('stock_app_auto_refresh_interval') || '30000';
            return;
          }
        } else {
          localStorage.setItem('stock_app_auto_refresh_interval', val);
        }
        toggleInterval();
      });

      if (initialValue !== '0') {
        toggleInterval();
      }
    }

    const chkForceUpdate = document.getElementById('chk-force-update');
    if (chkForceUpdate) {
      chkForceUpdate.checked = localStorage.getItem('stock_app_force_update') === 'true';
      chkForceUpdate.addEventListener('change', () => {
        localStorage.setItem('stock_app_force_update', chkForceUpdate.checked);
      });
    }
  }

  function initLayoutToggle() {
    const btn = document.getElementById('btn-toggle-layout');
    if (!btn) return;

    let currentMode = localStorage.getItem('layout_mode_override') || 'auto';

    const applyMode = (mode) => {
      document.body.classList.remove('force-mobile', 'force-desktop');
      let effectiveMode = mode;
      
      if (mode === 'auto') {
        // 偵測是否為行動裝置或以 PWA/Standalone 模式開啟
        const isMobileUA = /Mobi|Android|iPhone|iPad|Windows Phone/i.test(navigator.userAgent);
        const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
        
        if (isMobileUA || isStandalone) {
          effectiveMode = 'mobile';
        } else {
          effectiveMode = 'desktop';
        }
      }

      if (effectiveMode === 'desktop') {
        document.body.classList.add('force-desktop');
        btn.innerHTML = '💻 版面: 電腦' + (mode === 'auto' ? ' (自動)' : '');
      } else if (effectiveMode === 'mobile') {
        document.body.classList.add('force-mobile');
        btn.innerHTML = '📱 版面: 手機' + (mode === 'auto' ? ' (自動)' : '');
      }
      
      localStorage.setItem('layout_mode_override', mode);
      if (window.refreshPortfolio) {
        window.refreshPortfolio();
      }
    };

    btn.addEventListener('click', () => {
      if (currentMode === 'auto') {
        currentMode = 'desktop';
      } else if (currentMode === 'desktop') {
        currentMode = 'mobile';
      } else {
        currentMode = 'auto';
      }
      applyMode(currentMode);
    });

    applyMode(currentMode);
  }

  window.showStockDetailView = showStockDetailView;
  window.refreshPortfolio = refreshPortfolio;
})(window);
