/**
 * अब तक धान खरीदी रिपोर्ट पोर्टल (2026-27)
 * Main Application Logic - Yoogle.com
 */

(() => {
  const STORAGE_KEY_DATA = "yoogle_dhan_kharidi_reports_v2";
  const STORAGE_KEY_EXPENSES = "yoogle_dhan_kharidi_expenses_v1";
  const STORAGE_KEY_PDFS = "yoogle_dhan_kharidi_pdfs_v1";
  const STORAGE_KEY_MGRS = "yoogle_dhan_branch_managers_v1";
  const STORAGE_KEY_SCRIPT_URL = "yoogle_dhan_google_script_url";

  const TABLE1_ROWS = [
    "खरीदी गई धान की मात्रा",
    "मिल को जारी धान की मात्रा",
    "संग्रहण केंद्र को जारी धान",
    "अन्य को जारी धान",
    "वर्तमान में उपलब्ध"
  ];

  const FIN_FIELDS = [
    { key: "totalPurchaseAmount", label: "1. खरीदे गए धान की कुल राशि :" },
    { key: "netPaymentDone", label: "5. किया गया कुल शुद्ध भुगतान :" },
    { key: "societyLoanRecoveryA", label: "2. सोसायटी ऋण के विरुद्ध वसूली की गई कुल राशि (A) :" },
    { key: "pendingPayment", label: "6. शेष भुगतान योग्य राशि :" },
    { key: "bankLoanRecoveryB", label: "3. जिला सहकारी बैंक ऋण विरुद्ध वसूली कुल राशि (B) :" },
    { key: "benefitedFarmers", label: "7. लाभान्वित हुए किसानों की कुल संख्या :" },
    { key: "totalLoanRecoveryAB", label: "4. कुल ऋण के विरुद्ध वसूली की गई राशि (A+B) :" },
    { key: "totalSuppliedBardana", label: "8. कुल सौंपित बारदाना की संख्या :" }
  ];

  const TABLE9_ROWS = [
    "कुल प्राप्त बारदाना बारदानों की संख्या",
    "उपयोग हुए बारदानों की संख्या (खरीदी में उपयोग + जारी खाली + सौंपित)",
    "प्रेषित बारदानों की संख्या",
    "वर्तमान में उपलब्ध बारदानों की संख्या"
  ];

  const TABLE10_ROWS = [
    "कुल उपयोग बारदानों की संख्या (खरीदी में उपयोग + सौंपित बारदाना)",
    "मिल / संग्रहण केंद्र / अन्य को जारी किए गये बारदानों की संख्या",
    "वर्तमान में उपलब्ध बारदानों की संख्या"
  ];

  const BARDANA_COLS = 12;

  const EXTRA_FIELDS = [
    "rakbaSamarpanCount", "rakbaSamarpanArea",
    "totalRegFarmers", "totalRegArea",
    "lastYearRegFarmers", "lastYearRegArea",
    "kccIssCount", "kccIssAmount",
    "millerTransAmt", "sanghTransAmt", "shortageCal"
  ];

  let session = {
    role: null,   // 'pacs' | 'branch'
    branch: null, // { id, name, pacsList, branchPassword }
    pacs: null    // { id, name }
  };

  let pendingPdfUpload = null; // { fileName, base64DataUrl }
  let currentDashboardRecords = {};
  let currentBranchExpenses = {}; // pacsId -> { security: [], contingent: [] }
  let hoAllRecords = {};          // branchId -> { pacsId -> record }
  let hoAllExpenses = {};         // branchId -> { pacsId -> expenses }
  let editingMgrBranchId = null;
  let hoCharts = { bar: null, pie: null, variety: null };

  // ---------- Helpers ----------
  function getTodayISO() {
    const d = new Date();
    const tzOffset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - tzOffset).toISOString().slice(0, 10);
  }

  function formatDateDisplay(iso) {
    if (!iso) return "-";
    const [y, m, d] = iso.split("-");
    return `${d}/${m}/${y}`;
  }

  function getScriptUrl() {
    return PORTAL_CONFIG.googleScriptUrl || localStorage.getItem(STORAGE_KEY_SCRIPT_URL) || "";
  }

  function showToast(msg) {
    const el = document.getElementById("toastMsg");
    el.textContent = msg;
    el.classList.add("show");
    setTimeout(() => el.classList.remove("show"), 3200);
  }

  function showFormAlert(msg, type = "success") {
    const el = document.getElementById("pacsFormAlert");
    el.textContent = msg;
    el.className = `alert alert-${type}`;
    el.classList.remove("hidden");
    setTimeout(() => el.classList.add("hidden"), 6000);
  }

  function numVal(v) {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  }

  function fmt2(n) {
    return numVal(n).toFixed(2);
  }

  function getBranchById(branchId) {
    return (PORTAL_CONFIG.branches || []).find((b) => b.id === branchId) || PORTAL_CONFIG.branches[0];
  }

  function isMasterPin(pwd) {
    return Boolean(PORTAL_CONFIG.masterPin) && pwd === PORTAL_CONFIG.masterPin;
  }

  function getBranchManager(branch) {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_MGRS) || "{}");
      if (saved[branch.id]) {
        return {
          name: saved[branch.id].name || branch.managerName || "-",
          mobile: saved[branch.id].mobile || branch.managerMobile || ""
        };
      }
    } catch {}
    return {
      name: branch.managerName || "-",
      mobile: branch.managerMobile || ""
    };
  }

  function saveBranchManagerLocal(branchId, name, mobile) {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_MGRS) || "{}");
      saved[branchId] = { name, mobile };
      localStorage.setItem(STORAGE_KEY_MGRS, JSON.stringify(saved));
    } catch {}
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // ---------- Local Storage Helpers ----------
  function loadAllLocal() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY_DATA) || "{}");
    } catch {
      return {};
    }
  }

  function saveLocalRecord(branchId, date, pacsId, record) {
    const all = loadAllLocal();
    const key = `${branchId}__${date}`;
    if (!all[key]) all[key] = {};
    all[key][pacsId] = record;
    localStorage.setItem(STORAGE_KEY_DATA, JSON.stringify(all));
  }

  function getLocalRecordsForDate(branchId, date) {
    const all = loadAllLocal();
    return all[`${branchId}__${date}`] || {};
  }

  // PDF Local Cache
  function saveLocalPdf(branchId, date, pacsId, dataUrl, fileName) {
    try {
      const pdfs = JSON.parse(localStorage.getItem(STORAGE_KEY_PDFS) || "{}");
      pdfs[`${branchId}__${date}__${pacsId}`] = { dataUrl, fileName };
      localStorage.setItem(STORAGE_KEY_PDFS, JSON.stringify(pdfs));
    } catch (e) {
      console.warn("Local PDF storage full, keeping in Drive/memory only:", e);
    }
  }

  function getLocalPdf(branchId, date, pacsId) {
    try {
      const pdfs = JSON.parse(localStorage.getItem(STORAGE_KEY_PDFS) || "{}");
      return pdfs[`${branchId}__${date}__${pacsId}`] || null;
    } catch {
      return null;
    }
  }

  // Expenses Local Storage
  function loadAllLocalExpenses() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY_EXPENSES) || "{}");
    } catch {
      return {};
    }
  }

  function getPacsExpensesLocal(branchId, pacsId) {
    const all = loadAllLocalExpenses();
    return (all[branchId] && all[branchId][pacsId]) || { security: [], contingent: [] };
  }

  function savePacsExpensesLocal(branchId, pacsId, expObj) {
    const all = loadAllLocalExpenses();
    if (!all[branchId]) all[branchId] = {};
    all[branchId][pacsId] = expObj;
    localStorage.setItem(STORAGE_KEY_EXPENSES, JSON.stringify(all));
  }

  function sumExpenses(list) {
    return (list || []).reduce((acc, item) => acc + numVal(item.amount), 0);
  }

  // ---------- Cloud Sync (Google Sheet + Drive) ----------
  async function saveRecord(branchId, date, pacsId, record, pdfObj) {
    saveLocalRecord(branchId, date, pacsId, record);
    if (pdfObj && pdfObj.base64DataUrl) {
      saveLocalPdf(branchId, date, pacsId, pdfObj.base64DataUrl, pdfObj.fileName);
    }

    const scriptUrl = getScriptUrl();
    if (scriptUrl) {
      try {
        await fetch(scriptUrl, {
          method: "POST",
          mode: "no-cors",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "saveReport",
            branchId,
            branchName: session.branch.name,
            date,
            pacsId,
            pacsName: record.pacsName,
            record,
            pdfBase64: pdfObj ? pdfObj.base64DataUrl.split(",")[1] : null,
            pdfFileName: pdfObj ? `${record.pacsName}_${date}.pdf` : null
          })
        });
        return { savedLocal: true, syncedCloud: true };
      } catch (err) {
        console.warn("Cloud sync error:", err);
        return { savedLocal: true, syncedCloud: false };
      }
    }
    return { savedLocal: true, syncedCloud: false };
  }

  async function syncExpensesToCloud(branchId, pacsId, pacsName, expObj) {
    savePacsExpensesLocal(branchId, pacsId, expObj);
    const scriptUrl = getScriptUrl();
    if (!scriptUrl) return;
    try {
      await fetch(scriptUrl, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "saveExpenses",
          branchId,
          pacsId,
          pacsName,
          expenses: expObj
        })
      });
    } catch (err) {
      console.warn("Expense sync error:", err);
    }
  }

  async function fetchRecordsForDate(branchId, date) {
    const local = getLocalRecordsForDate(branchId, date);
    const scriptUrl = getScriptUrl();
    if (!scriptUrl) return local;

    try {
      const resp = await fetch(
        `${scriptUrl}?action=getByDate&branchId=${encodeURIComponent(branchId)}&date=${encodeURIComponent(date)}`
      );
      if (resp.ok) {
        const json = await resp.json();
        if (json && json.records) {
          const merged = { ...local, ...json.records };
          Object.keys(json.records).forEach((pid) => {
            saveLocalRecord(branchId, date, pid, json.records[pid]);
          });
          return merged;
        }
      }
    } catch (err) {
      console.warn("Cloud fetch fallback to local:", err);
    }
    return local;
  }

  async function fetchAllBranchExpenses(branch) {
    const result = {};
    branch.pacsList.forEach((p) => {
      result[p.id] = getPacsExpensesLocal(branch.id, p.id);
    });

    const scriptUrl = getScriptUrl();
    if (!scriptUrl) return result;

    try {
      const resp = await fetch(`${scriptUrl}?action=getExpenses&branchId=${encodeURIComponent(branch.id)}`);
      if (resp.ok) {
        const json = await resp.json();
        if (json && json.expenses) {
          Object.keys(json.expenses).forEach((pid) => {
            result[pid] = json.expenses[pid];
            savePacsExpensesLocal(branch.id, pid, json.expenses[pid]);
          });
        }
      }
    } catch (err) {
      console.warn("Expense fetch fallback to local:", err);
    }
    return result;
  }

  // ---------- Build Form Tables ----------
  function buildPacsFormTables() {
    const t1Body = document.getElementById("table1Body");
    t1Body.innerHTML = TABLE1_ROWS.map(
      (label, rIdx) => `
      <tr>
        <td>${rIdx + 1}</td>
        <td class="text-left">${label}</td>
        <td><input type="number" step="0.01" class="num-input t1-input" data-row="${rIdx}" data-col="0" value="0.00" /></td>
        <td><input type="number" step="0.01" class="num-input t1-input" data-row="${rIdx}" data-col="1" value="0.00" /></td>
        <td><input type="number" step="0.01" class="num-input t1-input" data-row="${rIdx}" data-col="2" value="0.00" /></td>
        <td><input type="number" step="0.01" class="num-input t1-input ${rIdx === 4 ? "readonly-calc" : ""}" data-row="${rIdx}" data-col="3" value="0.00" /></td>
      </tr>
    `
    ).join("");

    const finGrid = document.getElementById("finSummaryGrid");
    finGrid.innerHTML = FIN_FIELDS.map(
      (f) => `
      <div class="fin-row">
        <label for="fin_${f.key}">${f.label}</label>
        <input type="number" step="0.01" id="fin_${f.key}" class="num-input fin-input" value="0" />
      </div>
    `
    ).join("");

    document.getElementById("table9Body").innerHTML = renderBardanaRows(TABLE9_ROWS, "t9");
    document.getElementById("table10Body").innerHTML = renderBardanaRows(TABLE10_ROWS, "t10");

    document.querySelectorAll(".t1-input").forEach((inp) => {
      inp.addEventListener("input", () => {
        const col = parseInt(inp.dataset.col, 10);
        const row = parseInt(inp.dataset.row, 10);
        if (col < 3 && row < 4) {
          const m = numVal(getT1Cell(row, 0).value);
          const p = numVal(getT1Cell(row, 1).value);
          const s = numVal(getT1Cell(row, 2).value);
          getT1Cell(row, 3).value = (m + p + s).toFixed(2);
        }
      });
    });
  }

  function renderBardanaRows(rows, prefix) {
    return rows
      .map((label, rIdx) => {
        let colsHtml = "";
        for (let c = 0; c < BARDANA_COLS; c++) {
          colsHtml += `<td><input type="number" step="1" class="num-input ${prefix}-input" data-row="${rIdx}" data-col="${c}" value="0" /></td>`;
        }
        return `
          <tr>
            <td>${rIdx + 1}</td>
            <td class="text-left">${label}</td>
            ${colsHtml}
          </tr>
        `;
      })
      .join("");
  }

  function getT1Cell(r, c) {
    return document.querySelector(`.t1-input[data-row="${r}"][data-col="${c}"]`);
  }

  function autoCalcTable1() {
    for (let r = 0; r < 4; r++) {
      const sum =
        numVal(getT1Cell(r, 0).value) +
        numVal(getT1Cell(r, 1).value) +
        numVal(getT1Cell(r, 2).value);
      getT1Cell(r, 3).value = sum.toFixed(2);
    }
    for (let c = 0; c < 4; c++) {
      const avail =
        numVal(getT1Cell(0, c).value) -
        (numVal(getT1Cell(1, c).value) +
          numVal(getT1Cell(2, c).value) +
          numVal(getT1Cell(3, c).value));
      getT1Cell(4, c).value = avail.toFixed(2);
    }
    showToast("धान योग एवं उपलब्ध स्टॉक अपडेट हो गया");
  }

  // ---------- Expense UI (Security/Storage & Contingent) ----------
  function renderPacsExpenses() {
    if (!session.branch || !session.pacs) return;
    const exp = getPacsExpensesLocal(session.branch.id, session.pacs.id);

    renderSingleExpenseList("secExpList", "secExpTotalBadge", exp.security, "security");
    renderSingleExpenseList("contExpList", "contExpTotalBadge", exp.contingent, "contingent");
  }

  function renderSingleExpenseList(listElId, badgeElId, items, type) {
    const total = sumExpenses(items);
    document.getElementById(badgeElId).textContent = `कुल: ₹ ${fmt2(total)}`;
    const listEl = document.getElementById(listElId);

    if (!items || items.length === 0) {
      listEl.innerHTML = `<div style="padding:10px; text-align:center; font-size:12.5px; color:var(--text-muted);">अभी कोई प्रविष्टि नहीं</div>`;
      return;
    }

    listEl.innerHTML = items
      .map(
        (it, idx) => `
      <div class="expense-item">
        <span>📅 ${formatDateDisplay(it.date)} — <strong>₹ ${fmt2(it.amount)}</strong></span>
        <button type="button" class="btn btn-danger-outline btn-sm del-exp-btn" data-type="${type}" data-idx="${idx}" style="padding:2px 8px; font-size:11px;">हटाएँ</button>
      </div>
    `
      )
      .join("");

    listEl.querySelectorAll(".del-exp-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const t = btn.dataset.type;
        const i = parseInt(btn.dataset.idx, 10);
        const exp = getPacsExpensesLocal(session.branch.id, session.pacs.id);
        exp[t].splice(i, 1);
        await syncExpensesToCloud(session.branch.id, session.pacs.id, session.pacs.name, exp);
        renderPacsExpenses();
        showToast("व्यय प्रविष्टि हटाई गई");
      });
    });
  }

  async function addExpenseItem(type, amtInputId, dateInputId) {
    const amt = numVal(document.getElementById(amtInputId).value);
    const dt = document.getElementById(dateInputId).value;
    if (amt <= 0 || !dt) {
      alert("कृपया सही राशि एवं दिनांक दर्ज करें!");
      return;
    }

    const exp = getPacsExpensesLocal(session.branch.id, session.pacs.id);
    exp[type].push({ amount: amt, date: dt, addedAt: new Date().toISOString() });
    document.getElementById(amtInputId).value = "";

    await syncExpensesToCloud(session.branch.id, session.pacs.id, session.pacs.name, exp);
    renderPacsExpenses();
    showToast("राशि जोड़ दी गई एवं सेव हो गई!");
  }

  // ---------- PDF Viewer Modal ----------
  function openPdfViewer(title, pdfSource) {
    if (!pdfSource) {
      alert("इस दिनांक की PDF फाइल उपलब्ध नहीं है।");
      return;
    }
    document.getElementById("pdfViewerTitle").textContent = `📄 ${title}`;
    const frame = document.getElementById("pdfViewerFrame");
    const dlLink = document.getElementById("pdfDownloadLink");

    if (pdfSource.startsWith("http")) {
      // Google Drive URL
      const previewUrl = pdfSource.replace("/view", "/preview");
      frame.src = previewUrl;
      dlLink.href = pdfSource;
    } else {
      // Local Base64 Data URL
      frame.src = pdfSource;
      dlLink.href = pdfSource;
    }
    openModal("pdfViewerModal");
  }

  // ---------- Read / Populate Form Data ----------
  function collectFormData() {
    const table1 = [];
    for (let r = 0; r < 5; r++) {
      table1.push([0, 1, 2, 3].map((c) => numVal(getT1Cell(r, c).value)));
    }

    const fin = {};
    FIN_FIELDS.forEach((f) => {
      fin[f.key] = numVal(document.getElementById(`fin_${f.key}`).value);
    });

    const table9 = [];
    for (let r = 0; r < 4; r++) {
      const row = [];
      for (let c = 0; c < BARDANA_COLS; c++) {
        row.push(numVal(document.querySelector(`.t9-input[data-row="${r}"][data-col="${c}"]`).value));
      }
      table9.push(row);
    }

    const table10 = [];
    for (let r = 0; r < 3; r++) {
      const row = [];
      for (let c = 0; c < BARDANA_COLS; c++) {
        row.push(numVal(document.querySelector(`.t10-input[data-row="${r}"][data-col="${c}"]`).value));
      }
      table10.push(row);
    }

    const extra = {};
    EXTRA_FIELDS.forEach((k) => {
      const el = document.getElementById(`ext_${k}`);
      extra[k] = el ? numVal(el.value) : 0;
    });

    return {
      branchId: session.branch.id,
      branchName: session.branch.name,
      pacsId: session.pacs.id,
      pacsName: session.pacs.name,
      date: document.getElementById("entryDate").value,
      district: document.getElementById("metaDistrict").value.trim() || PORTAL_CONFIG.defaultDistrict,
      samitiName: document.getElementById("metaSamiti").value.trim() || session.pacs.name,
      centerName: document.getElementById("metaCenter").value.trim() || session.pacs.name,
      table1,
      fin,
      table9,
      table10,
      extra,
      hasPdf: Boolean(pendingPdfUpload) || Boolean(getLocalPdf(session.branch.id, document.getElementById("entryDate").value, session.pacs.id)),
      updatedAt: new Date().toISOString()
    };
  }

  function populateFormData(data) {
    if (!data) return;

    if (data.district) document.getElementById("metaDistrict").value = data.district;
    if (data.centerName) document.getElementById("metaCenter").value = data.centerName;

    if (Array.isArray(data.table1)) {
      data.table1.forEach((row, r) => {
        if (r < 5 && Array.isArray(row)) {
          row.forEach((val, c) => {
            if (c < 4) getT1Cell(r, c).value = numVal(val).toFixed(2);
          });
        }
      });
    }

    if (data.fin) {
      FIN_FIELDS.forEach((f) => {
        if (data.fin[f.key] !== undefined) {
          document.getElementById(`fin_${f.key}`).value = data.fin[f.key];
        }
      });
    }

    if (Array.isArray(data.table9)) {
      data.table9.forEach((row, r) => {
        if (r < 4 && Array.isArray(row)) {
          row.forEach((val, c) => {
            if (c < BARDANA_COLS) {
              document.querySelector(`.t9-input[data-row="${r}"][data-col="${c}"]`).value = val;
            }
          });
        }
      });
    }

    if (Array.isArray(data.table10)) {
      data.table10.forEach((row, r) => {
        if (r < 3 && Array.isArray(row)) {
          row.forEach((val, c) => {
            if (c < BARDANA_COLS) {
              document.querySelector(`.t10-input[data-row="${r}"][data-col="${c}"]`).value = val;
            }
          });
        }
      });
    }

    if (data.extra) {
      EXTRA_FIELDS.forEach((k) => {
        const el = document.getElementById(`ext_${k}`);
        if (el && data.extra[k] !== undefined) {
          el.value = data.extra[k];
        }
      });
    }
  }

  function resetFormToZero() {
    document.querySelectorAll("#pacsReportForm .num-input").forEach((el) => {
      el.value = el.classList.contains("t1-input") ? "0.00" : "0";
    });
    document.getElementById("pacsSyncBadge").classList.add("hidden");
    document.getElementById("pacsViewPdfBtn").classList.add("hidden");
    pendingPdfUpload = null;
  }

  function updatePacsPdfButtonState(date, record) {
    const btn = document.getElementById("pacsViewPdfBtn");
    const localPdf = getLocalPdf(session.branch.id, date, session.pacs.id);
    const pdfSrc = (pendingPdfUpload && pendingPdfUpload.base64DataUrl) || (record && record.pdfDriveUrl) || (localPdf && localPdf.dataUrl);

    if (pdfSrc) {
      btn.classList.remove("hidden");
      btn.onclick = () => openPdfViewer(`${session.pacs.name} (${formatDateDisplay(date)})`, pdfSrc);
    } else {
      btn.classList.add("hidden");
    }
  }

  async function loadPacsDateRecord(date) {
    if (!date || !session.pacs || !session.branch) return;
    resetFormToZero();
    const records = await fetchRecordsForDate(session.branch.id, date);
    const existing = records[session.pacs.id];
    if (existing) {
      populateFormData(existing);
      document.getElementById("pacsSyncBadge").classList.remove("hidden");
      updatePacsPdfButtonState(date, existing);
      showToast(`${formatDateDisplay(date)} का सेव डेटा लोड हो गया`);
    } else {
      updatePacsPdfButtonState(date, null);
      showToast(`${formatDateDisplay(date)} के लिए नया फॉर्म तैयार है`);
    }
  }

  // ---------- Authentication & Multi-Branch Dropdowns ----------
  function populateBranchDropdowns() {
    const pacsBranchSel = document.getElementById("pacsBranchSelect");
    const branchLoginSel = document.getElementById("branchLoginSelect");
    pacsBranchSel.innerHTML = "";
    branchLoginSel.innerHTML = "";

    PORTAL_CONFIG.branches.forEach((b) => {
      const opt1 = document.createElement("option");
      opt1.value = b.id;
      opt1.textContent = `ब्रांच - ${b.name}`;
      pacsBranchSel.appendChild(opt1);

      const opt2 = document.createElement("option");
      opt2.value = b.id;
      opt2.textContent = `ब्रांच - ${b.name}`;
      branchLoginSel.appendChild(opt2);
    });

    populatePacsForBranch(pacsBranchSel.value);
    pacsBranchSel.addEventListener("change", (e) => populatePacsForBranch(e.target.value));
  }

  function populatePacsForBranch(branchId) {
    const select = document.getElementById("pacsSelect");
    select.innerHTML = `<option value="">-- समिति चुनें --</option>`;
    const branch = getBranchById(branchId);
    if (!branch) return;

    branch.pacsList.forEach((p) => {
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = p.name;
      select.appendChild(opt);
    });
  }

  function initLoginUI() {
    populateBranchDropdowns();

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const tab = btn.dataset.tab;
        document.getElementById("pacsLoginForm").classList.toggle("hidden", tab !== "pacsLoginTab");
        document.getElementById("branchLoginForm").classList.toggle("hidden", tab !== "branchLoginTab");
        document.getElementById("hoLoginForm").classList.toggle("hidden", tab !== "hoLoginTab");
        document.getElementById("loginError").classList.add("hidden");
      });
    });

    document.getElementById("pacsLoginForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const branchId = document.getElementById("pacsBranchSelect").value;
      const pacsId = document.getElementById("pacsSelect").value;
      const pwd = document.getElementById("pacsPassword").value.trim();

      const branch = getBranchById(branchId);
      const pacs = branch && branch.pacsList.find((p) => p.id === pacsId);

      if (!pacs || (pacs.password !== pwd && !isMasterPin(pwd))) {
        const err = document.getElementById("loginError");
        err.textContent = "गलत समिति या पासवर्ड! कृपया सही पासवर्ड या मास्टर पिन दर्ज करें।";
        err.classList.remove("hidden");
        return;
      }

      session = { role: "pacs", branch, pacs };
      openPacsPortal();
    });

    document.getElementById("branchLoginForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const branchId = document.getElementById("branchLoginSelect").value;
      const pwd = document.getElementById("branchPassword").value.trim();
      const branch = getBranchById(branchId);

      if (!branch || (pwd !== branch.branchPassword && !isMasterPin(pwd))) {
        const err = document.getElementById("loginError");
        err.textContent = "गलत ब्रांच पासवर्ड! कृपया सही पासवर्ड या मास्टर पिन दर्ज करें।";
        err.classList.remove("hidden");
        return;
      }

      session = { role: "branch", branch, pacs: null };
      openBranchDashboard();
    });

    document.getElementById("hoLoginForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const pwd = document.getElementById("hoPassword").value.trim();
      if (pwd !== PORTAL_CONFIG.hoPassword && !isMasterPin(pwd)) {
        const err = document.getElementById("loginError");
        err.textContent = "गलत HO पासवर्ड! कृपया सही पासवर्ड या मास्टर पिन दर्ज करें।";
        err.classList.remove("hidden");
        return;
      }

      session = { role: "ho", branch: null, pacs: null };
      openHoDashboard();
    });

    document.getElementById("logoutBtn").addEventListener("click", () => {
      session = { role: null, branch: null, pacs: null };
      pendingPdfUpload = null;
      document.getElementById("pacsPassword").value = "";
      document.getElementById("branchPassword").value = "";
      document.getElementById("hoPassword").value = "";
      document.getElementById("loginError").classList.add("hidden");
      document.getElementById("loginView").classList.remove("hidden");
      document.getElementById("pacsView").classList.add("hidden");
      document.getElementById("branchView").classList.add("hidden");
      document.getElementById("hoView").classList.add("hidden");
      document.getElementById("headerUserBar").classList.add("hidden");
    });
  }

  function openPacsPortal() {
    document.getElementById("loginView").classList.add("hidden");
    document.getElementById("branchView").classList.add("hidden");
    document.getElementById("pacsView").classList.remove("hidden");
    document.getElementById("headerUserBar").classList.remove("hidden");

    document.getElementById("activeUserPill").textContent = `ब्रांच: ${session.branch.name} | समिति: ${session.pacs.name}`;
    document.getElementById("pacsHeaderName").textContent = `समिति: ${session.pacs.name} (${session.branch.name})`;
    document.getElementById("metaSamiti").value = session.pacs.name;
    document.getElementById("metaCenter").value = session.pacs.name;

    const today = getTodayISO();
    document.getElementById("entryDate").value = today;
    document.getElementById("secExpDate").value = today;
    document.getElementById("contExpDate").value = today;

    renderPacsExpenses();
    loadPacsDateRecord(today);
  }

  // ---------- PACS Form Events ----------
  function initPacsEvents() {
    document.getElementById("entryDate").addEventListener("change", (e) => {
      loadPacsDateRecord(e.target.value);
    });

    document.getElementById("loadBackDateBtn").addEventListener("click", () => {
      const d = document.getElementById("entryDate").value;
      if (!d) {
        showFormAlert("कृपया पहले कैलेंडर से दिनांक चुनें!", "danger");
        return;
      }
      loadPacsDateRecord(d);
    });

    document.getElementById("addSecExpBtn").addEventListener("click", () =>
      addExpenseItem("security", "secExpAmount", "secExpDate")
    );
    document.getElementById("addContExpBtn").addEventListener("click", () =>
      addExpenseItem("contingent", "contExpAmount", "contExpDate")
    );

    document.getElementById("autoCalcTable1Btn").addEventListener("click", autoCalcTable1);

    document.getElementById("clearFormBtn").addEventListener("click", () => {
      if (confirm("क्या आप फॉर्म के सभी बॉक्स खाली करना चाहते हैं?")) {
        resetFormToZero();
      }
    });

    document.getElementById("clipboardPasteBtn").addEventListener("click", async () => {
      const entryDate = document.getElementById("entryDate").value;
      if (!entryDate) {
        showFormAlert("कृपया पहले दिनांक चुनें!", "danger");
        return;
      }

      try {
        const text = await navigator.clipboard.readText();
        if (!text || text.trim().length < 10) {
          openModal("pasteModal");
          return;
        }
        applyParsedReport(ReportParser.parseClipboardText(text), "क्लिपबोर्ड (Ctrl+V)");
      } catch {
        openModal("pasteModal");
      }
    });

    document.getElementById("openPasteModalBtn").addEventListener("click", () => {
      document.getElementById("manualPasteTextarea").value = "";
      openModal("pasteModal");
    });

    document.getElementById("applyManualPasteBtn").addEventListener("click", () => {
      const text = document.getElementById("manualPasteTextarea").value;
      if (!text.trim()) {
        alert("कृपया पहले बॉक्स में रिपोर्ट पेस्ट (Ctrl+V) करें।");
        return;
      }
      closeModal("pasteModal");
      applyParsedReport(ReportParser.parseClipboardText(text), "पेस्ट टेक्स्ट");
    });

    // Method 2: PDF Upload (Extracts Data + Stores PDF for Drive/Print)
    document.getElementById("pdfUploadInput").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;

      const entryDate = document.getElementById("entryDate").value;
      if (!entryDate) {
        showFormAlert("कृपया पहले कैलेंडर से दिनांक चुनें, फिर PDF अपलोड करें!", "danger");
        e.target.value = "";
        return;
      }

      const statusEl = document.getElementById("pdfStatusText");
      statusEl.textContent = "PDF पढ़ा जा रहा है...";

      try {
        const [parsed, base64DataUrl] = await Promise.all([
          ReportParser.parsePdfFile(file),
          fileToDataUrl(file)
        ]);
        pendingPdfUpload = { fileName: file.name, base64DataUrl };
        applyParsedReport(parsed, "PDF फाइल");
        updatePacsPdfButtonState(entryDate, null);
        statusEl.textContent = `✅ ${file.name} लोड व अटैच हो गया`;
      } catch (err) {
        console.error(err);
        statusEl.textContent = "❌ PDF पढ़ने में त्रुटि";
        showFormAlert("PDF फाइल पढ़ने में समस्या आई। कृपया 75% Zoom वाली सही रिपोर्ट PDF चुनें।", "danger");
      } finally {
        e.target.value = "";
      }
    });

    // Save Form Submit
    document.getElementById("pacsReportForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const date = document.getElementById("entryDate").value;
      if (!date) {
        showFormAlert("कृपया पहले दिनांक चुनें!", "danger");
        return;
      }

      const btn = document.getElementById("saveReportBtn");
      btn.disabled = true;
      btn.textContent = "सेव हो रहा है...";

      const record = collectFormData();
      const res = await saveRecord(session.branch.id, date, session.pacs.id, record, pendingPdfUpload);

      btn.disabled = false;
      btn.textContent = "✅ डेटा एवं PDF कन्फर्म व सेव करें";
      document.getElementById("pacsSyncBadge").classList.remove("hidden");
      updatePacsPdfButtonState(date, record);

      const cloudNote = res.syncedCloud
        ? "एवं Google Sheet / Drive में सिंक हो गया!"
        : "(लोकल ब्राउज़र में सेव — Google लिंक करने पर Sheet/Drive में भी जाएगा)";
      showFormAlert(`${session.pacs.name} का दिनांक ${formatDateDisplay(date)} का डेटा सफलतापूर्वक सेव हो गया ${cloudNote}`, "success");
      showToast("डेटा व PDF सफलतापूर्वक सेव हो गया!");
    });
  }

  function applyParsedReport(parsed, sourceName) {
    if (!parsed || parsed.table1.length === 0) {
      showFormAlert(`${sourceName} से डेटा पहचाना नहीं जा सका। कृपया सही 'अब तक धान खरीदी रिपोर्ट' चुनें।`, "danger");
      return;
    }

    populateFormData(parsed);
    const extraNote = parsed.isReportViewerPaste
      ? " (नोट: ReportViewer के Ctrl+A में कॉलम क्रम जाँच लें; 100% सटीक व PDF सेव करने के लिए PDF अपलोड सबसे बेहतर है।)"
      : "";
    showFormAlert(
      `${sourceName} से सभी हेड का डेटा फॉर्म में भर दिया गया है! कृपया जाँच कर 'डेटा एवं PDF कन्फर्म व सेव करें' दबाएँ।${extraNote}`,
      "success"
    );
    showToast(`${sourceName} से ऑटो-फिल पूरा हुआ`);
  }

  // ---------- Branch Dashboard ----------
  async function openBranchDashboard() {
    document.getElementById("loginView").classList.add("hidden");
    document.getElementById("pacsView").classList.add("hidden");
    document.getElementById("branchView").classList.remove("hidden");
    document.getElementById("headerUserBar").classList.remove("hidden");

    document.getElementById("activeUserPill").textContent = `ब्रांच: ${session.branch.name} (डैशबोर्ड)`;
    document.getElementById("branchHeaderTitle").textContent = `🏦 ब्रांच लाइव डैशबोर्ड — ${session.branch.name}`;
    updateBranchManagerPill();

    const dashDate = document.getElementById("dashboardDate");
    if (!dashDate.value) dashDate.value = getTodayISO();

    await renderBranchDashboard();
  }

  async function renderBranchDashboard() {
    const branch = session.branch;
    const date = document.getElementById("dashboardDate").value || getTodayISO();
    document.getElementById("statusDateLabel").textContent = `ब्रांच: ${branch.name} | दिनांक: ${formatDateDisplay(date)}`;

    const [records, expensesMap] = await Promise.all([
      fetchRecordsForDate(branch.id, date),
      fetchAllBranchExpenses(branch)
    ]);
    currentDashboardRecords = records;
    currentBranchExpenses = expensesMap;

    let uploadedCount = 0;
    let totalMota = 0;
    let totalPatla = 0;
    let totalSarna = 0;
    let totalQty = 0;
    let totalAmt = 0;
    let totalRec = 0;
    let totalNet = 0;
    let totalFarmers = 0;
    let totalBardanaAvail = 0;
    let totalSecExp = 0;
    let totalContExp = 0;

    // 1. PACS Status Tiles
    const statusGrid = document.getElementById("pacsStatusGrid");
    statusGrid.innerHTML = branch.pacsList
      .map((p) => {
        const rec = records[p.id];
        const isUp = Boolean(rec);
        if (isUp) uploadedCount++;
        const timeStr = isUp && rec.updatedAt
          ? new Date(rec.updatedAt).toLocaleTimeString("hi-IN", { hour: "2-digit", minute: "2-digit" })
          : "";
        return `
          <div class="pacs-tile ${isUp ? "uploaded" : "pending"}">
            <div class="pacs-tile-head">
              <span>${p.name}</span>
              <span class="badge ${isUp ? "badge-success" : "badge-danger"}">${isUp ? "अपलोड" : "बाकी"}</span>
            </div>
            <div style="font-size:12px; color:#334155;">
              ${isUp ? `कुल: ${fmt2(rec.table1?.[0]?.[3])} क्वि. (${timeStr})` : "डेटा अपलोड नहीं हुआ"}
            </div>
          </div>
        `;
      })
      .join("");

    // 2. Summary Table
    const tbody = document.getElementById("branchSummaryBody");
    tbody.innerHTML = branch.pacsList
      .map((p, idx) => {
        const rec = records[p.id];
        const pacsExp = expensesMap[p.id] || { security: [], contingent: [] };
        const secTotal = sumExpenses(pacsExp.security);
        const contTotal = sumExpenses(pacsExp.contingent);
        totalSecExp += secTotal;
        totalContExp += contTotal;

        if (!rec) {
          return `
            <tr style="background:#fff5f5;">
              <td>${idx + 1}</td>
              <td class="text-left">${p.name}</td>
              <td><span class="badge badge-danger">बाकी</span></td>
              <td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td>
              <td>${fmt2(secTotal)}</td>
              <td>${fmt2(contTotal)}</td>
              <td>-</td>
            </tr>
          `;
        }

        const r0 = rec.table1?.[0] || [0, 0, 0, 0];
        const fin = rec.fin || {};
        const availBardana = rec.table9?.[3]?.[11] || 0;

        totalMota += numVal(r0[0]);
        totalPatla += numVal(r0[1]);
        totalSarna += numVal(r0[2]);
        totalQty += numVal(r0[3]);
        totalAmt += numVal(fin.totalPurchaseAmount);
        totalRec += numVal(fin.totalLoanRecoveryAB);
        totalNet += numVal(fin.netPaymentDone);
        totalFarmers += numVal(fin.benefitedFarmers);
        totalBardanaAvail += numVal(availBardana);

        const localPdf = getLocalPdf(branch.id, date, p.id);
        const hasPdf = Boolean(rec.pdfDriveUrl || (localPdf && localPdf.dataUrl));

        return `
          <tr>
            <td>${idx + 1}</td>
            <td class="text-left">${p.name}</td>
            <td><span class="badge badge-success">अपलोड</span></td>
            <td>${fmt2(r0[0])}</td>
            <td>${fmt2(r0[1])}</td>
            <td>${fmt2(r0[2])}</td>
            <td><strong>${fmt2(r0[3])}</strong></td>
            <td>${fmt2(fin.totalPurchaseAmount)}</td>
            <td>${fmt2(fin.totalLoanRecoveryAB)}</td>
            <td>${fmt2(fin.netPaymentDone)}</td>
            <td>${numVal(fin.benefitedFarmers)}</td>
            <td>${numVal(availBardana)}</td>
            <td><strong>${fmt2(secTotal)}</strong></td>
            <td><strong>${fmt2(contTotal)}</strong></td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn btn-outline btn-sm view-pacs-btn" data-pacs="${p.id}">देखें</button>
              ${hasPdf ? `<button type="button" class="btn btn-warning btn-sm view-pdf-btn" data-pacs="${p.id}">📄 PDF</button>` : ""}
            </td>
          </tr>
        `;
      })
      .join("");

    document.getElementById("branchSummaryFoot").innerHTML = `
      <tr style="background:#dbeafe; font-weight:800;">
        <td colspan="3">कुल योग (${uploadedCount} / ${branch.pacsList.length} समितियाँ)</td>
        <td>${fmt2(totalMota)}</td>
        <td>${fmt2(totalPatla)}</td>
        <td>${fmt2(totalSarna)}</td>
        <td>${fmt2(totalQty)}</td>
        <td>${fmt2(totalAmt)}</td>
        <td>${fmt2(totalRec)}</td>
        <td>${fmt2(totalNet)}</td>
        <td>${totalFarmers}</td>
        <td>${totalBardanaAvail}</td>
        <td>${fmt2(totalSecExp)}</td>
        <td>${fmt2(totalContExp)}</td>
        <td>-</td>
      </tr>
    `;

    // 3. KPI Cards
    const pendingCount = branch.pacsList.length - uploadedCount;
    document.getElementById("dashboardStats").innerHTML = `
      <div class="stat-card">
        <div class="stat-label">अपलोड स्थिति</div>
        <div class="stat-value" style="color:var(--success);">${uploadedCount} / ${branch.pacsList.length}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">बाकी समितियाँ</div>
        <div class="stat-value" style="color:${pendingCount > 0 ? "var(--danger)" : "var(--success)"};">${pendingCount}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">कुल धान खरीदी (क्विंटल)</div>
        <div class="stat-value">${fmt2(totalQty)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">कुल खरीदी राशि (₹)</div>
        <div class="stat-value">${fmt2(totalAmt)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">सुरक्षा व भंडारण व्यय (₹)</div>
        <div class="stat-value" style="color:var(--primary);">${fmt2(totalSecExp)}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">प्रासंगिक व्यय (₹)</div>
        <div class="stat-value" style="color:var(--primary);">${fmt2(totalContExp)}</div>
      </div>
    `;

    document.querySelectorAll(".view-pacs-btn").forEach((btn) => {
      btn.addEventListener("click", () => openViewPacsModal(btn.dataset.pacs, date));
    });
    document.querySelectorAll(".view-pdf-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const pid = btn.dataset.pacs;
        const rec = currentDashboardRecords[pid];
        const localPdf = getLocalPdf(branch.id, date, pid);
        const src = (rec && rec.pdfDriveUrl) || (localPdf && localPdf.dataUrl);
        openPdfViewer(`${rec ? rec.pacsName : pid} (${formatDateDisplay(date)})`, src);
      });
    });

    const scriptUrl = getScriptUrl();
    const badge = document.getElementById("cloudStatusBadge");
    badge.textContent = scriptUrl ? "Google Sheet व Drive सिंक चालू" : "लोकल मोड (Google लिंक बाकी)";
    badge.className = `badge ${scriptUrl ? "badge-success" : "badge-danger"}`;
  }

  function openViewPacsModal(pacsId, date) {
    const rec = currentDashboardRecords[pacsId];
    if (!rec) return;

    document.getElementById("viewModalTitle").textContent = `${rec.pacsName} — अब तक रिपोर्ट (${formatDateDisplay(date)})`;

    const t1Rows = (rec.table1 || [])
      .map(
        (r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td class="text-left">${TABLE1_ROWS[i] || ""}</td>
        <td>${fmt2(r[0])}</td><td>${fmt2(r[1])}</td><td>${fmt2(r[2])}</td><td><strong>${fmt2(r[3])}</strong></td>
      </tr>`
      )
      .join("");

    const finRows = FIN_FIELDS.map(
      (f) => `<div><strong>${f.label}</strong> ${rec.fin?.[f.key] ?? 0}</div>`
    ).join("");

    const pacsExp = currentBranchExpenses[pacsId] || { security: [], contingent: [] };

    document.getElementById("viewModalContent").innerHTML = `
      <h4 style="margin-bottom:8px;">1. धान खरीदी एवं स्टॉक विवरण</h4>
      <table class="report-table" style="margin-bottom:16px;">
        <thead><tr><th>क्र.</th><th>विवरण</th><th>मोटा</th><th>पतला</th><th>सरना</th><th>योग</th></tr></thead>
        <tbody>${t1Rows}</tbody>
      </table>
      <h4 style="margin-bottom:8px;">2. राशि एवं किसान विवरण</h4>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; background:#f8fafc; padding:12px; border-radius:8px; font-size:13px; margin-bottom:16px;">
        ${finRows}
      </div>
      <h4 style="margin-bottom:8px;">3. प्राप्त व्यय राशि विवरण</h4>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:12px; font-size:13px;">
        <div style="background:#eff6ff; padding:10px; border-radius:8px;">
          <strong>सुरक्षा व भंडारण व्यय कुल: ₹ ${fmt2(sumExpenses(pacsExp.security))}</strong>
        </div>
        <div style="background:#eff6ff; padding:10px; border-radius:8px;">
          <strong>प्रासंगिक व्यय कुल: ₹ ${fmt2(sumExpenses(pacsExp.contingent))}</strong>
        </div>
      </div>
    `;
    openModal("viewReportModal");
  }

  // ---------- Excel Export (SheetJS - Exact 55-Column Official Branch Format with Live Formulas) ----------
  function colIdxToLetter(idx0) {
    let n = idx0 + 1;
    let s = "";
    while (n > 0) {
      const m = (n - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      n = Math.floor((n - m) / 26);
    }
    return s;
  }

  function exportBranchExcel() {
    if (typeof XLSX === "undefined") {
      alert("Excel लाइब्रेरी लोड नहीं हुई है। कृपया इंटरनेट कनेक्शन जाँचें।");
      return;
    }

    const branch = session.branch;
    const date = document.getElementById("dashboardDate").value || getTodayISO();
    const records = currentDashboardRecords;
    const fCell = (formula) => ({ t: "n", f: formula });

    // Row 1 & 2: Titles
    const row1 = ["जिला सहकारी केन्द्रीय बैंक मर्या. रायपुर — समर्थन मूल्य पर धान खरीदी वर्ष 2026-27 की जानकारी"];
    const row2 = [`शाखा: ${branch.name}`, "", "", "", "", "", `दिनांक: ${formatDateDisplay(date)}`];

    // Row 3: Group Headers (55 columns: indices 0..54)
    const row3 = new Array(55).fill("");
    row3[0] = "क्र.";
    row3[1] = "धान खरीदी केन्द्र";
    row3[2] = "धान खरीदी";
    row3[8] = "लिंकिंग वसूली";
    row3[9] = "परिवहन मिलर्स को";
    row3[14] = "परिवहन विपणन संघ को";
    row3[19] = "परिवहन शेष";
    row3[25] = "बारदाना प्राप्त";
    row3[32] = "बारदाना शेष";
    row3[39] = "नया बारदाना वापसी";
    row3[40] = "कुल लिंकिंग";
    row3[44] = "राशि प्राप्त";
    row3[47] = "रकबा समर्पण";
    row3[49] = "कुल पंजीकृत";
    row3[51] = "गतवर्ष कुल पंजीकृत";
    row3[53] = "KCC ISS PORTAL ENTRY";

    // Row 4: Sub-headers
    const row4 = [
      "क्र.", "धान खरीदी केन्द्र",
      "सदस्य", "मोटा", "पतला", "सरना", "योग", "राशि",
      "लिंकिंग वसूली",
      "मोटा", "पतला", "सरना", "योग", "राशि",
      "मोटा", "पतला", "सरना", "योग", "राशि",
      "मोटा", "पतला", "सरना", "योग", "राशि", "SHORTAGE CAL.",
      "नया", "मिलर", "प्लास्टीक", "किसान", "समिति पी.डी.एस", "संग्रहण पीडीएस", "योग",
      "नया", "मिलर", "प्लास्टीक", "किसान", "पी.डी.एस", "संग्रहण पीडीएस", "योग",
      "नया बारदाना वापसी",
      "सदस्य", "आवास/म./दीर्घ/पूर्व", "विपणन राशि", "योग",
      "प्रासंगिक व्यय", "प्रशासनिक (सुरक्षा व्यय)", "योग",
      "संख्या", "रकबा",
      "कृषक", "रकबा",
      "कृषक", "रकबा",
      "संख्या", "राशि"
    ];

    // Row 5: Column numbers 1..55
    const row5 = Array.from({ length: 55 }, (_, i) => i + 1);

    const aoa = [row1, row2, row3, row4, row5];
    const startDataRow = 6; // 1-based Excel row index

    branch.pacsList.forEach((p, idx) => {
      const r = startDataRow + idx; // 1-based Excel row
      const rec = records[p.id];
      const pacsExp = currentBranchExpenses[p.id] || { security: [], contingent: [] };
      const secTotal = sumExpenses(pacsExp.security);
      const contTotal = sumExpenses(pacsExp.contingent);

      const t1 = (rec && rec.table1) || [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]];
      const fin = (rec && rec.fin) || {};
      const t9 = (rec && rec.table9) || [[],[],[],[]];
      const ext = (rec && rec.extra) || {};

      const bPrapt = t9[0] || [];
      const bPreshit = t9[2] || [];
      const bShesh = t9[3] || [];

      aoa.push([
        idx + 1,
        p.name,
        numVal(fin.benefitedFarmers),
        numVal(t1[0][0]),
        numVal(t1[0][1]),
        numVal(t1[0][2]),
        fCell(`D${r}+E${r}+F${r}`),                       // 7: खरीदी योग
        numVal(fin.totalPurchaseAmount),
        numVal(fin.totalLoanRecoveryAB),
        numVal(t1[1][0]),
        numVal(t1[1][1]),
        numVal(t1[1][2]),
        fCell(`J${r}+K${r}+L${r}`),                       // 13: मिलर्स योग
        numVal(ext.millerTransAmt),
        numVal(t1[2][0]),
        numVal(t1[2][1]),
        numVal(t1[2][2]),
        fCell(`O${r}+P${r}+Q${r}`),                       // 18: संघ योग
        numVal(ext.sanghTransAmt),
        fCell(`D${r}-J${r}-O${r}`),                       // 20: परिवहन शेष मोटा
        fCell(`E${r}-K${r}-P${r}`),                       // 21: परिवहन शेष पतला
        fCell(`F${r}-L${r}-Q${r}`),                       // 22: परिवहन शेष सरना
        fCell(`G${r}-M${r}-R${r}`),                       // 23: परिवहन शेष योग = कुल खरीदी - कुल परिवहन
        fCell(`H${r}-N${r}-S${r}`),                       // 24: परिवहन शेष राशि
        numVal(ext.shortageCal),                          // 25: SHORTAGE CAL.
        numVal(bPrapt[4]),                                // 26: बारदाना प्राप्त नया
        numVal(bPrapt[5]) + numVal(bPrapt[6]),            // 27: मिलर
        numVal(bPrapt[10]),                               // 28: प्लास्टीक
        numVal(bPrapt[8]),                                // 29: किसान
        numVal(bPrapt[7]) + numVal(bPrapt[9]),            // 30: समिति पी.डी.एस
        0,                                                // 31: संग्रहण पीडीएस
        fCell(`SUM(Z${r}:AE${r})`),                       // 32: बारदाना प्राप्त योग
        numVal(bShesh[4]),                                // 33: बारदाना शेष नया
        numVal(bShesh[5]) + numVal(bShesh[6]),            // 34: मिलर
        numVal(bShesh[10]),                               // 35: प्लास्टीक
        numVal(bShesh[8]),                                // 36: किसान
        numVal(bShesh[7]) + numVal(bShesh[9]),            // 37: पी.डी.एस
        0,                                                // 38: संग्रहण पीडीएस
        fCell(`SUM(AG${r}:AL${r})`),                      // 39: बारदाना शेष योग
        numVal(bPreshit[4]),                              // 40: नया बारदाना वापसी
        numVal(fin.societyLoanRecoveryA),                 // 41: कुल लिंकिंग सदस्य
        numVal(fin.bankLoanRecoveryB),                    // 42: आवास/म./दीर्घ
        0,                                                // 43: विपणन राशि
        fCell(`SUM(AO${r}:AQ${r})`),                      // 44: कुल लिंकिंग योग
        contTotal,                                        // 45: प्रासंगिक व्यय
        secTotal,                                         // 46: प्रशासनिक (सुरक्षा व्यय)
        fCell(`AS${r}+AT${r}`),                           // 47: राशि प्राप्त योग
        numVal(ext.rakbaSamarpanCount),                   // 48: रकबा समर्पण संख्या
        numVal(ext.rakbaSamarpanArea),                    // 49: रकबा समर्पण रकबा
        numVal(ext.totalRegFarmers),                      // 50: कुल पंजीकृत कृषक
        numVal(ext.totalRegArea),                         // 51: कुल पंजीकृत रकबा
        numVal(ext.lastYearRegFarmers),                   // 52: गतवर्ष कुल पंजीकृत कृषक
        numVal(ext.lastYearRegArea),                      // 53: गतवर्ष कुल पंजीकृत रकबा
        numVal(ext.kccIssCount),                          // 54: KCC ISS संख्या
        numVal(ext.kccIssAmount)                          // 55: KCC ISS राशि
      ]);
    });

    // Total Row ("योग :-") with live =SUM() formulas for columns 3..55
    const endDataRow = startDataRow + branch.pacsList.length - 1;
    const totalRow = ["", "योग :-"];
    for (let c = 2; c < 55; c++) {
      const colLet = colIdxToLetter(c);
      totalRow.push(fCell(`SUM(${colLet}${startDataRow}:${colLet}${endDataRow})`));
    }
    aoa.push(totalRow);

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet(aoa);

    // Merged group headers
    ws1["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 24 } },
      { s: { r: 2, c: 2 }, e: { r: 2, c: 7 } },   // धान खरीदी
      { s: { r: 2, c: 9 }, e: { r: 2, c: 13 } },  // परिवहन मिलर्स को
      { s: { r: 2, c: 14 }, e: { r: 2, c: 18 } }, // परिवहन विपणन संघ को
      { s: { r: 2, c: 19 }, e: { r: 2, c: 24 } }, // परिवहन शेष
      { s: { r: 2, c: 25 }, e: { r: 2, c: 31 } }, // बारदाना प्राप्त
      { s: { r: 2, c: 32 }, e: { r: 2, c: 38 } }, // बारदाना शेष
      { s: { r: 2, c: 40 }, e: { r: 2, c: 43 } }, // कुल लिंकिंग
      { s: { r: 2, c: 44 }, e: { r: 2, c: 46 } }, // राशि प्राप्त
      { s: { r: 2, c: 47 }, e: { r: 2, c: 48 } }, // रकबा समर्पण
      { s: { r: 2, c: 49 }, e: { r: 2, c: 50 } }, // कुल पंजीकृत
      { s: { r: 2, c: 51 }, e: { r: 2, c: 52 } }, // गतवर्ष कुल पंजीकृत
      { s: { r: 2, c: 53 }, e: { r: 2, c: 54 } }  // KCC ISS
    ];

    ws1["!cols"] = Array.from({ length: 55 }, (_, i) => ({
      wch: i === 0 ? 5 : i === 1 ? 18 : 13
    }));

    XLSX.utils.book_append_sheet(wb, ws1, "Branch_Master_Format");

    const bardanaRows = [
      ["समिति का नाम", "सेक्शन", "विवरण", "कॉलम1", "कॉलम2", "25-26", "26-27", "कुल बारदाने", "मिलर पुराना", "मिलर एक भर्ती", "सोसायटी", "किसान से", "PDS", "अन्य", "योग"]
    ];
    branch.pacsList.forEach((p) => {
      const rec = records[p.id];
      if (!rec) return;
      (rec.table9 || []).forEach((r, i) => {
        bardanaRows.push([p.name, "9. कुल बारदाना", TABLE9_ROWS[i] || "", ...r]);
      });
      (rec.table10 || []).forEach((r, i) => {
        bardanaRows.push([p.name, "10. खरीदी उपयोग", TABLE10_ROWS[i] || "", ...r]);
      });
    });
    const ws2 = XLSX.utils.aoa_to_sheet(bardanaRows);
    XLSX.utils.book_append_sheet(wb, ws2, "Bardana_Details");

    const fileName = `Dhan_Kharidi_${branch.name}_${date}.xlsx`;
    XLSX.writeFile(wb, fileName);
    showToast(`55-कॉलम Excel डाउनलोड हो गया: ${fileName}`);
  }

  function updateBranchManagerPill() {
    if (!session.branch) return;
    const mgr = getBranchManager(session.branch);
    const mobTxt = mgr.mobile ? ` • 📞 ${mgr.mobile}` : "";
    document.getElementById("branchManagerPill").textContent = `प्रबंधक: ${mgr.name}${mobTxt}`;
  }

  function openPacsPasswordModal(branch) {
    document.getElementById("pacsPwdModalTitle").textContent = `🔑 ब्रांच "${branch.name}" — समिति (PACS) पासवर्ड सूची`;
    const rows = branch.pacsList
      .map(
        (p, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td class="text-left">${p.name}</td>
        <td><span class="pwd-pill">${p.password}</span></td>
        <td><button type="button" class="btn btn-outline btn-sm copy-pwd-btn" data-pwd="${p.password}">कॉपी</button></td>
      </tr>
    `
      )
      .join("");

    document.getElementById("pacsPwdModalBody").innerHTML = `
      <div class="table-responsive">
        <table class="report-table">
          <thead><tr><th>क्र.</th><th>समिति का नाम</th><th>पासवर्ड</th><th>कॉपी</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
    document.querySelectorAll(".copy-pwd-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        navigator.clipboard?.writeText(btn.dataset.pwd);
        showToast(`पासवर्ड कॉपी हुआ: ${btn.dataset.pwd}`);
      });
    });
    openModal("pacsPasswordModal");
  }

  function openEditManagerModal(branch) {
    editingMgrBranchId = branch.id;
    const mgr = getBranchManager(branch);
    document.getElementById("mgrModalTitle").textContent = `👤 शाखा प्रबंधक विवरण — ${branch.name}`;
    document.getElementById("mgrNameInput").value = mgr.name;
    document.getElementById("mgrMobileInput").value = mgr.mobile;
    openModal("branchMgrModal");
  }

  function initBranchEvents() {
    document.getElementById("dashboardDate").addEventListener("change", renderBranchDashboard);
    document.getElementById("refreshDashboardBtn").addEventListener("click", renderBranchDashboard);
    document.getElementById("exportExcelBtn").addEventListener("click", exportBranchExcel);

    document.getElementById("viewBranchPacsPasswordsBtn").addEventListener("click", () => {
      if (session.branch) openPacsPasswordModal(session.branch);
    });

    document.getElementById("editBranchMgrBtn").addEventListener("click", () => {
      if (session.branch) openEditManagerModal(session.branch);
    });

    document.getElementById("saveBranchMgrBtn").addEventListener("click", () => {
      if (!editingMgrBranchId) return;
      const name = document.getElementById("mgrNameInput").value.trim() || "-";
      const mobile = document.getElementById("mgrMobileInput").value.trim();
      saveBranchManagerLocal(editingMgrBranchId, name, mobile);
      closeModal("branchMgrModal");
      showToast("शाखा प्रबंधक विवरण सेव हो गया!");
      if (session.role === "branch") updateBranchManagerPill();
      if (session.role === "ho") {
        renderHoAllPasswordsBody();
        renderHoDashboard();
      }
    });

    document.getElementById("openSheetSettingsBtn").addEventListener("click", () => {
      document.getElementById("googleScriptUrlInput").value = getScriptUrl();
      openModal("sheetSettingsModal");
    });

    document.getElementById("saveSheetSettingsBtn").addEventListener("click", () => {
      const url = document.getElementById("googleScriptUrlInput").value.trim();
      localStorage.setItem(STORAGE_KEY_SCRIPT_URL, url);
      closeModal("sheetSettingsModal");
      showToast("Google Sheet/Drive URL सेव हो गई!");
      if (session.role === "branch") renderBranchDashboard();
      if (session.role === "ho") renderHoDashboard();
    });
  }

  // ---------- HO RAIPUR 360° MASTER DASHBOARD ----------
  async function fetchAllDistrictData(date) {
    const recordsByBranch = {};
    const expensesByBranch = {};

    PORTAL_CONFIG.branches.forEach((b) => {
      recordsByBranch[b.id] = getLocalRecordsForDate(b.id, date);
      expensesByBranch[b.id] = {};
      b.pacsList.forEach((p) => {
        expensesByBranch[b.id][p.id] = getPacsExpensesLocal(b.id, p.id);
      });
    });

    const scriptUrl = getScriptUrl();
    if (!scriptUrl) return { recordsByBranch, expensesByBranch };

    try {
      const [recResp, expResp] = await Promise.all([
        fetch(`${scriptUrl}?action=getAllByDate&date=${encodeURIComponent(date)}`),
        fetch(`${scriptUrl}?action=getAllExpenses`)
      ]);
      if (recResp.ok) {
        const rJson = await recResp.json();
        if (rJson && rJson.recordsByBranch) {
          Object.keys(rJson.recordsByBranch).forEach((bid) => {
            recordsByBranch[bid] = { ...(recordsByBranch[bid] || {}), ...rJson.recordsByBranch[bid] };
          });
        }
      }
      if (expResp.ok) {
        const eJson = await expResp.json();
        if (eJson && eJson.expensesByBranch) {
          Object.keys(eJson.expensesByBranch).forEach((bid) => {
            expensesByBranch[bid] = { ...(expensesByBranch[bid] || {}), ...eJson.expensesByBranch[bid] };
          });
        }
      }
    } catch (err) {
      console.warn("HO cloud fetch fallback to local:", err);
    }

    return { recordsByBranch, expensesByBranch };
  }

  async function openHoDashboard() {
    document.getElementById("loginView").classList.add("hidden");
    document.getElementById("pacsView").classList.add("hidden");
    document.getElementById("branchView").classList.add("hidden");
    document.getElementById("hoView").classList.remove("hidden");
    document.getElementById("headerUserBar").classList.remove("hidden");

    document.getElementById("activeUserPill").textContent = "🏛️ HO रायपुर अधिकारी (360°)";

    const branchFilter = document.getElementById("hoBranchFilter");
    if (branchFilter.options.length <= 1) {
      PORTAL_CONFIG.branches.forEach((b) => {
        const opt = document.createElement("option");
        opt.value = b.id;
        opt.textContent = `${b.name} (${b.pacsList.length} समितियाँ)`;
        branchFilter.appendChild(opt);
      });
    }

    const hoDate = document.getElementById("hoDate");
    if (!hoDate.value) hoDate.value = getTodayISO();

    await renderHoDashboard();
  }

  async function renderHoDashboard() {
    const date = document.getElementById("hoDate").value || getTodayISO();
    const { recordsByBranch, expensesByBranch } = await fetchAllDistrictData(date);
    hoAllRecords = recordsByBranch;
    hoAllExpenses = expensesByBranch;

    const branchFilter = document.getElementById("hoBranchFilter").value;
    const statusFilter = document.getElementById("hoStatusFilter").value;
    const searchTxt = (document.getElementById("hoSearchInput").value || "").trim().toLowerCase();

    document.getElementById("hoSelectedBranchLabel").textContent =
      branchFilter === "all" ? "सभी 14 शाखाएँ चयनित" : `चयनित शाखा: ${getBranchById(branchFilter).name}`;

    let distUploaded = 0;
    let distTotalPacs = 0;
    let distMota = 0;
    let distPatla = 0;
    let distSarna = 0;
    let distQty = 0;
    let distAmt = 0;
    let distRec = 0;
    let distNet = 0;
    let distFarmers = 0;
    let distSecExp = 0;
    let distContExp = 0;

    const branchStats = [];
    const tableRows = [];

    PORTAL_CONFIG.branches.forEach((b) => {
      const bRecs = recordsByBranch[b.id] || {};
      const bExps = expensesByBranch[b.id] || {};
      const mgr = getBranchManager(b);

      let bUp = 0;
      let bQty = 0;
      let bAmt = 0;
      let bSec = 0;
      let bCont = 0;

      b.pacsList.forEach((p) => {
        distTotalPacs++;
        const rec = bRecs[p.id];
        const pExp = bExps[p.id] || { security: [], contingent: [] };
        const sTot = sumExpenses(pExp.security);
        const cTot = sumExpenses(pExp.contingent);

        bSec += sTot;
        bCont += cTot;
        distSecExp += sTot;
        distContExp += cTot;

        const isUp = Boolean(rec);
        if (isUp) {
          bUp++;
          distUploaded++;
          const r0 = rec.table1?.[0] || [0, 0, 0, 0];
          const fin = rec.fin || {};
          distMota += numVal(r0[0]);
          distPatla += numVal(r0[1]);
          distSarna += numVal(r0[2]);
          distQty += numVal(r0[3]);
          distAmt += numVal(fin.totalPurchaseAmount);
          distRec += numVal(fin.totalLoanRecoveryAB);
          distNet += numVal(fin.netPaymentDone);
          distFarmers += numVal(fin.benefitedFarmers);

          bQty += numVal(r0[3]);
          bAmt += numVal(fin.totalPurchaseAmount);
        }

        // Apply 360° filters for table
        if (branchFilter !== "all" && b.id !== branchFilter) return;
        if (statusFilter === "uploaded" && !isUp) return;
        if (statusFilter === "pending" && isUp) return;
        if (searchTxt && !p.name.toLowerCase().includes(searchTxt) && !b.name.toLowerCase().includes(searchTxt)) return;

        tableRows.push({ branch: b, mgr, pacs: p, rec, sTot, cTot, isUp });
      });

      branchStats.push({ branch: b, mgr, bUp, total: b.pacsList.length, bQty, bAmt, bSec, bCont });
    });

    // 1. District KPIs
    const distPending = distTotalPacs - distUploaded;
    document.getElementById("hoKpiStats").innerHTML = `
      <div class="stat-card"><div class="stat-label">कुल शाखाएँ / समितियाँ</div><div class="stat-value">${PORTAL_CONFIG.branches.length} / ${distTotalPacs}</div></div>
      <div class="stat-card"><div class="stat-label">अपलोड / बाकी</div><div class="stat-value" style="color:var(--success);">${distUploaded} <span style="color:var(--danger); font-size:16px;">/ ${distPending}</span></div></div>
      <div class="stat-card"><div class="stat-label">कुल धान खरीदी (क्वि.)</div><div class="stat-value">${fmt2(distQty)}</div></div>
      <div class="stat-card"><div class="stat-label">कुल खरीदी राशि (₹)</div><div class="stat-value">${fmt2(distAmt)}</div></div>
      <div class="stat-card"><div class="stat-label">कुल ऋण वसूली (₹)</div><div class="stat-value">${fmt2(distRec)}</div></div>
      <div class="stat-card"><div class="stat-label">कुल शुद्ध भुगतान (₹)</div><div class="stat-value">${fmt2(distNet)}</div></div>
      <div class="stat-card"><div class="stat-label">लाभान्वित किसान</div><div class="stat-value">${distFarmers}</div></div>
      <div class="stat-card"><div class="stat-label">सुरक्षा + प्रासंगिक व्यय (₹)</div><div class="stat-value">${fmt2(distSecExp + distContExp)}</div></div>
    `;

    // 2. Render 14 Branch Cards
    const cardsGrid = document.getElementById("hoBranchCardsGrid");
    cardsGrid.innerHTML = branchStats
      .map((st) => {
        const isActive = branchFilter === st.branch.id;
        return `
          <div class="branch-card ${isActive ? "active-branch" : ""}" data-branch="${st.branch.id}">
            <div class="branch-card-top">
              <span class="branch-card-title">🏦 ${st.branch.name}</span>
              <span class="badge ${st.bUp === st.total ? "badge-success" : "badge-danger"}">${st.bUp} / ${st.total}</span>
            </div>
            <div class="branch-card-mgr">👤 ${st.mgr.name} ${st.mgr.mobile ? `• 📞 ${st.mgr.mobile}` : ""}</div>
            <div class="branch-card-metrics">
              <div>खरीदी: <strong>${fmt2(st.bQty)} क्वि.</strong></div>
              <div>राशि: <strong>₹ ${fmt2(st.bAmt)}</strong></div>
              <div>सुरक्षा व्यय: <strong>₹ ${fmt2(st.bSec)}</strong></div>
              <div>प्रासंगिक: <strong>₹ ${fmt2(st.bCont)}</strong></div>
            </div>
          </div>
        `;
      })
      .join("");

    cardsGrid.querySelectorAll(".branch-card").forEach((card) => {
      card.addEventListener("click", () => {
        const sel = document.getElementById("hoBranchFilter");
        sel.value = sel.value === card.dataset.branch ? "all" : card.dataset.branch;
        renderHoDashboard();
      });
    });

    // 3. Render Consolidated Table
    document.getElementById("hoTableCountLabel").textContent = `दिखाई जा रही समितियाँ: ${tableRows.length}`;
    const tbody = document.getElementById("hoSummaryBody");
    let fMota = 0, fPatla = 0, fSarna = 0, fQty = 0, fAmt = 0, fRec = 0, fNet = 0, fFarm = 0, fBard = 0, fSec = 0, fCont = 0;

    tbody.innerHTML = tableRows
      .map((item, idx) => {
        const { branch, mgr, pacs, rec, sTot, cTot, isUp } = item;
        fSec += sTot;
        fCont += cTot;
        const mobHtml = mgr.mobile ? `<br><a href="tel:${mgr.mobile}" style="font-size:11.5px; color:var(--primary);">📞 ${mgr.mobile}</a>` : "";

        if (!isUp) {
          return `
            <tr style="background:#fff5f5;">
              <td>${idx + 1}</td>
              <td><strong>${branch.name}</strong></td>
              <td style="font-size:12px;">${mgr.name}${mobHtml}</td>
              <td class="text-left">${pacs.name}</td>
              <td><span class="badge badge-danger">बाकी</span></td>
              <td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td>
              <td>${fmt2(sTot)}</td>
              <td>${fmt2(cTot)}</td>
              <td>-</td>
            </tr>
          `;
        }

        const r0 = rec.table1?.[0] || [0, 0, 0, 0];
        const fin = rec.fin || {};
        const availBard = rec.table9?.[3]?.[11] || 0;

        fMota += numVal(r0[0]);
        fPatla += numVal(r0[1]);
        fSarna += numVal(r0[2]);
        fQty += numVal(r0[3]);
        fAmt += numVal(fin.totalPurchaseAmount);
        fRec += numVal(fin.totalLoanRecoveryAB);
        fNet += numVal(fin.netPaymentDone);
        fFarm += numVal(fin.benefitedFarmers);
        fBard += numVal(availBard);

        const localPdf = getLocalPdf(branch.id, date, pacs.id);
        const hasPdf = Boolean(rec.pdfDriveUrl || (localPdf && localPdf.dataUrl));

        return `
          <tr>
            <td>${idx + 1}</td>
            <td><strong>${branch.name}</strong></td>
            <td style="font-size:12px;">${mgr.name}${mobHtml}</td>
            <td class="text-left">${pacs.name}</td>
            <td><span class="badge badge-success">अपलोड</span></td>
            <td>${fmt2(r0[0])}</td>
            <td>${fmt2(r0[1])}</td>
            <td>${fmt2(r0[2])}</td>
            <td><strong>${fmt2(r0[3])}</strong></td>
            <td>${fmt2(fin.totalPurchaseAmount)}</td>
            <td>${fmt2(fin.totalLoanRecoveryAB)}</td>
            <td>${fmt2(fin.netPaymentDone)}</td>
            <td>${numVal(fin.benefitedFarmers)}</td>
            <td>${numVal(availBard)}</td>
            <td>${fmt2(sTot)}</td>
            <td>${fmt2(cTot)}</td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn btn-outline btn-sm ho-view-pacs-btn" data-branch="${branch.id}" data-pacs="${pacs.id}">देखें</button>
              ${hasPdf ? `<button type="button" class="btn btn-warning btn-sm ho-view-pdf-btn" data-branch="${branch.id}" data-pacs="${pacs.id}">📄 PDF</button>` : ""}
            </td>
          </tr>
        `;
      })
      .join("");

    document.getElementById("hoSummaryFoot").innerHTML = `
      <tr style="background:#dbeafe; font-weight:800;">
        <td colspan="5">फ़िल्टर योग (${tableRows.length} समितियाँ)</td>
        <td>${fmt2(fMota)}</td>
        <td>${fmt2(fPatla)}</td>
        <td>${fmt2(fSarna)}</td>
        <td>${fmt2(fQty)}</td>
        <td>${fmt2(fAmt)}</td>
        <td>${fmt2(fRec)}</td>
        <td>${fmt2(fNet)}</td>
        <td>${fFarm}</td>
        <td>${fBard}</td>
        <td>${fmt2(fSec)}</td>
        <td>${fmt2(fCont)}</td>
        <td>-</td>
      </tr>
    `;

    tbody.querySelectorAll(".ho-view-pacs-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const bId = btn.dataset.branch;
        const pId = btn.dataset.pacs;
        currentDashboardRecords = hoAllRecords[bId] || {};
        currentBranchExpenses = hoAllExpenses[bId] || {};
        openViewPacsModal(pId, date);
      });
    });

    tbody.querySelectorAll(".ho-view-pdf-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const bId = btn.dataset.branch;
        const pId = btn.dataset.pacs;
        const rec = (hoAllRecords[bId] || {})[pId];
        const localPdf = getLocalPdf(bId, date, pId);
        const src = (rec && rec.pdfDriveUrl) || (localPdf && localPdf.dataUrl);
        openPdfViewer(`${rec ? rec.pacsName : pId} (${formatDateDisplay(date)})`, src);
      });
    });

    // 4. Render Charts
    renderHoCharts(branchStats, distUploaded, distPending, distMota, distPatla, distSarna);

    const scriptUrl = getScriptUrl();
    const hoBadge = document.getElementById("hoCloudBadge");
    hoBadge.textContent = scriptUrl ? "Google Sheet व Drive लाइव" : "लोकल मोड";
    hoBadge.className = `badge ${scriptUrl ? "badge-success" : "badge-danger"}`;
  }

  function renderHoCharts(branchStats, uploaded, pending, mota, patla, sarna) {
    if (typeof Chart === "undefined") return;

    if (hoCharts.bar) hoCharts.bar.destroy();
    if (hoCharts.pie) hoCharts.pie.destroy();
    if (hoCharts.variety) hoCharts.variety.destroy();

    hoCharts.bar = new Chart(document.getElementById("hoBranchBarChart"), {
      type: "bar",
      data: {
        labels: branchStats.map((s) => s.branch.name),
        datasets: [{
          label: "कुल खरीदी (क्विंटल)",
          data: branchStats.map((s) => Number(s.bQty.toFixed(2))),
          backgroundColor: "#1565c0",
          borderRadius: 5
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } }
    });

    hoCharts.pie = new Chart(document.getElementById("hoUploadPieChart"), {
      type: "doughnut",
      data: {
        labels: ["अपलोड हो गया", "बाकी (Pending)"],
        datasets: [{
          data: [uploaded, pending],
          backgroundColor: ["#047857", "#dc2626"]
        }]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });

    hoCharts.variety = new Chart(document.getElementById("hoVarietyChart"), {
      type: "pie",
      data: {
        labels: ["मोटा", "पतला", "सरना"],
        datasets: [{
          data: [Number(mota.toFixed(2)), Number(patla.toFixed(2)), Number(sarna.toFixed(2))],
          backgroundColor: ["#0d47a1", "#f59e0b", "#059669"]
        }]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });
  }

  function renderHoAllPasswordsBody() {
    const rows = PORTAL_CONFIG.branches
      .map((b, idx) => {
        const mgr = getBranchManager(b);
        return `
          <tr>
            <td>${idx + 1}</td>
            <td class="text-left"><strong>${b.name}</strong> (${b.pacsList.length} समितियाँ)</td>
            <td><span class="pwd-pill">${b.branchPassword}</span></td>
            <td>${mgr.name}</td>
            <td>${mgr.mobile || "-"}</td>
            <td style="white-space:nowrap;">
              <button type="button" class="btn btn-outline btn-sm ho-edit-mgr-btn" data-branch="${b.id}">✏️ प्रबंधक</button>
              <button type="button" class="btn btn-primary btn-sm ho-show-pacs-pwd-btn" data-branch="${b.id}">🔑 समिति पासवर्ड</button>
            </td>
          </tr>
        `;
      })
      .join("");

    document.getElementById("hoAllPwdBody").innerHTML = `
      <div class="alert alert-success" style="margin-bottom:12px;">
        <strong>🔐 मास्टर एडमिन पिन (PACS + ब्रांच + HO सभी के लिए):</strong> <span class="pwd-pill">${PORTAL_CONFIG.masterPin}</span>
      </div>
      <div class="table-responsive">
        <table class="report-table">
          <thead>
            <tr><th>क्र.</th><th>शाखा का नाम</th><th>ब्रांच पासवर्ड</th><th>शाखा प्रबंधक</th><th>मोबाइल</th><th>कार्रवाई</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;

    document.querySelectorAll(".ho-edit-mgr-btn").forEach((btn) => {
      btn.addEventListener("click", () => openEditManagerModal(getBranchById(btn.dataset.branch)));
    });
    document.querySelectorAll(".ho-show-pacs-pwd-btn").forEach((btn) => {
      btn.addEventListener("click", () => openPacsPasswordModal(getBranchById(btn.dataset.branch)));
    });
  }

  function exportHoExcel() {
    if (typeof XLSX === "undefined") {
      alert("Excel लाइब्रेरी लोड नहीं हुई है।");
      return;
    }
    const date = document.getElementById("hoDate").value || getTodayISO();
    const branchRows = [
      [PORTAL_CONFIG.bankTitle],
      [`HO रायपुर — जिला सारांश रिपोर्ट | दिनांक: ${formatDateDisplay(date)}`],
      [],
      ["क्र.", "शाखा", "शाखा प्रबंधक", "मोबाइल", "कुल समितियाँ", "अपलोड", "कुल खरीदी (क्वि.)", "कुल राशि (₹)", "सुरक्षा व्यय (₹)", "प्रासंगिक व्यय (₹)"]
    ];

    const allPacsRows = [
      ["क्र.", "शाखा", "समिति (PACS)", "स्थिति", "मोटा", "पतला", "सरना", "कुल खरीदी", "कुल राशि", "ऋण वसूली", "शुद्ध भुगतान", "किसान", "उपलब्ध बारदाना", "सुरक्षा व्यय", "प्रासंगिक व्यय"]
    ];

    let pacsSr = 1;
    PORTAL_CONFIG.branches.forEach((b, bIdx) => {
      const mgr = getBranchManager(b);
      const bRecs = hoAllRecords[b.id] || {};
      const bExps = hoAllExpenses[b.id] || {};
      let bUp = 0, bQty = 0, bAmt = 0, bSec = 0, bCont = 0;

      b.pacsList.forEach((p) => {
        const rec = bRecs[p.id];
        const pExp = bExps[p.id] || { security: [], contingent: [] };
        const sTot = sumExpenses(pExp.security);
        const cTot = sumExpenses(pExp.contingent);
        bSec += sTot;
        bCont += cTot;

        if (!rec) {
          allPacsRows.push([pacsSr++, b.name, p.name, "Pending", 0, 0, 0, 0, 0, 0, 0, 0, 0, sTot, cTot]);
          return;
        }
        bUp++;
        const r0 = rec.table1?.[0] || [0, 0, 0, 0];
        const fin = rec.fin || {};
        const availBard = rec.table9?.[3]?.[11] || 0;
        bQty += numVal(r0[3]);
        bAmt += numVal(fin.totalPurchaseAmount);

        allPacsRows.push([
          pacsSr++, b.name, p.name, "Uploaded",
          numVal(r0[0]), numVal(r0[1]), numVal(r0[2]), numVal(r0[3]),
          numVal(fin.totalPurchaseAmount), numVal(fin.totalLoanRecoveryAB),
          numVal(fin.netPaymentDone), numVal(fin.benefitedFarmers),
          numVal(availBard), sTot, cTot
        ]);
      });

      branchRows.push([bIdx + 1, b.name, mgr.name, mgr.mobile, b.pacsList.length, bUp, bQty, bAmt, bSec, bCont]);
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(branchRows), "Branch_Summary");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(allPacsRows), "All_149_PACS");
    const fileName = `AbTak_HO_Raipur_360_${date}.xlsx`;
    XLSX.writeFile(wb, fileName);
    showToast(`जिला Excel डाउनलोड हो गया: ${fileName}`);
  }

  function initHoEvents() {
    document.getElementById("hoDate").addEventListener("change", renderHoDashboard);
    document.getElementById("hoRefreshBtn").addEventListener("click", renderHoDashboard);
    document.getElementById("hoBranchFilter").addEventListener("change", renderHoDashboard);
    document.getElementById("hoStatusFilter").addEventListener("change", renderHoDashboard);
    document.getElementById("hoSearchInput").addEventListener("input", renderHoDashboard);
    document.getElementById("hoExportExcelBtn").addEventListener("click", exportHoExcel);

    document.getElementById("hoResetFilterBtn").addEventListener("click", () => {
      document.getElementById("hoBranchFilter").value = "all";
      document.getElementById("hoStatusFilter").value = "all";
      document.getElementById("hoSearchInput").value = "";
      renderHoDashboard();
    });

    document.getElementById("hoViewAllPasswordsBtn").addEventListener("click", () => {
      renderHoAllPasswordsBody();
      openModal("hoAllPasswordsModal");
    });

    document.getElementById("hoSheetSettingsBtn").addEventListener("click", () => {
      document.getElementById("googleScriptUrlInput").value = getScriptUrl();
      openModal("sheetSettingsModal");
    });
  }

  // ---------- Modals ----------
  function openModal(id) {
    document.getElementById(id).classList.add("open");
  }

  function closeModal(id) {
    if (id === "pdfViewerModal") {
      document.getElementById("pdfViewerFrame").src = "about:blank";
    }
    document.getElementById(id).classList.remove("open");
  }

  function initModals() {
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.close));
    });
  }

  // ---------- Init ----------
  document.addEventListener("DOMContentLoaded", () => {
    buildPacsFormTables();
    initLoginUI();
    initPacsEvents();
    initBranchEvents();
    initHoEvents();
    initModals();
  });
})();
