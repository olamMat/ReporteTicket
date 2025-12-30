// ==============================
// CONFIG
// ==============================
const JSON_URL = "https://raw.githubusercontent.com/olamMat/TemperaturasRepo/refs/heads/main/ReporteTicket.json";
const REFRESH_MS = 10 * 60 * 1000;

const SUMMARY_COLS = [
  "Ticket",
  "TicketPadre",
  "FechaRecibido",
  "Sacos",
  "Peso",
  "Calidad Recibido",
  "Certificacion",
  "Cliente",
  "Proceso",
  "Estado"
];

const ENVIO_COLS = [
  "FEnvio",
  "PesoE",
  "SacosE",
  "MTNT",
  "Placa",
  "Cliente",
  "Agencia",
  "Acopio",
  "Tipo de Compra",
  "Calidad Envio",
  "Certificacion",
  "Estado Fisico Enviado",
  "Daño Envio"
];

// Recepción = el resto de columnas, pero priorizando algunas al inicio
const RECEPCION_PRIORITY = [
  "FechaRecibido",
  "MTNR/Recibo",
  "Sacos",
  "Peso",
  "Merma",
  "Calidad Recibido",
  "Estado Fisico Recibido",
  "Daño Recepción",
  "Área de Secado",
  "Recibidor",
  "Proceso",
  "Consolidado",
  "Estado",
  "Digitador",
  "Folio",
  "TicketPadre",
  "Ticket"
];

// ==============================
// STATE
// ==============================
let rawRows = [];
let columns = [];
let viewRows = [];

let sortKey = "FechaRecibido";
let sortDir = "desc";

let page = 1;
let pageSize = 25;

let countdownLeft = REFRESH_MS;
let countdownTimer = null;

// ==============================
// HELPERS
// ==============================
const $ = (id) => document.getElementById(id);

const nf0 = new Intl.NumberFormat("es-NI", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("es-NI", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function asText(v){
  if (v === null || v === undefined) return "";
  return String(v);
}

// Soporta "\/Date(1767074400000)\/" o "/Date(1767074400000)/"
function parseDotNetDate(v){
  if (!v) return null;
  const s = String(v);
  const m = s.match(/Date\((\d+)\)/);
  if (!m) return null;
  const ms = Number(m[1]);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms);
}

function fmtDate(v){
  const d = (v instanceof Date) ? v : parseDotNetDate(v);
  if (!d) return "";
  const pad2 = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function fmtMaybeNumber(v, decimals = 2){
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return asText(v);
  return decimals === 0 ? nf0.format(n) : nf2.format(n);
}

function getValue(row, key){
  return row?.[key];
}

function normalize(v){
  return asText(v).trim().toLowerCase();
}

function compare(a, b, key){
  const va = getValue(a, key);
  const vb = getValue(b, key);

  const da = parseDotNetDate(va);
  const db = parseDotNetDate(vb);
  if (da && db) return da.getTime() - db.getTime();

  const na = Number(va);
  const nb = Number(vb);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;

  return asText(va).localeCompare(asText(vb), "es", { sensitivity: "base" });
}

function toCSV(rows, cols){
  const escape = (x) => {
    const s = asText(x).replaceAll('"','""');
    return `"${s}"`;
  };
  const head = cols.map(escape).join(",");
  const lines = rows.map(r => cols.map(c => escape(r[c] ?? "")).join(","));
  return [head, ...lines].join("\n");
}

function downloadText(filename, content, mime="text/plain"){
  const blob = new Blob([content], { type: mime });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

function setStatus(msg){
  $("statusText").textContent = msg;
}

function displayValue(row, key){
  const v = row[key];
  if (key === "FEnvio" || key === "FechaRecibido") return fmtDate(v);
  if (["PesoE","Peso","Merma"].includes(key)) return fmtMaybeNumber(v, 2);
  if (["SacosE","Sacos"].includes(key)) return fmtMaybeNumber(v, 0);
  return asText(v);
}

// ==============================
// DATA LOAD
// ==============================
async function fetchData(){
  const url = `${JSON_URL}${JSON_URL.includes("?") ? "&" : "?"}t=${Date.now()}`;
  setStatus("Cargando JSON…");

  const t0 = performance.now();
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const t1 = performance.now();

  columns = Array.isArray(json.columns) ? json.columns : [];
  rawRows = Array.isArray(json.rows) ? json.rows : [];

  rawRows = rawRows.map(r => {
    const obj = { ...r };
    for (const c of columns) if (!(c in obj)) obj[c] = null;
    return obj;
  });

  setStatus(`Listo • ${rawRows.length} filas • ${(t1 - t0).toFixed(0)} ms`);
}

// ==============================
// UI BUILD
// ==============================
function buildColumnSelect(){
  const sel = $("colSelect");
  sel.innerHTML = "";

  const opts = [
    { v: "__summary__", t: "Tabla (columnas visibles)" }, // ✅ ya no dice “Encabezados visibles”
    ...columns.map(c => ({ v: c, t: c }))
  ];

  for (const o of opts){
    const op = document.createElement("option");
    op.value = o.v;
    op.textContent = o.t;
    sel.appendChild(op);
  }

  sel.value = "__summary__";
}

function readFilters(){
  return {
    col: $("colSelect").value,
    q: $("searchInput").value.trim(),
    g: $("globalInput").value.trim(),
    consolidado: $("consolidadoSelect").value,
    estado: $("estadoInput").value.trim(),
  };
}

// ==============================
// FILTER + SORT + PAGINATION
// ==============================
function applyFilters(){
  const f = readFilters();
  let rows = [...rawRows];

  if (f.consolidado){
    rows = rows.filter(r => normalize(r["Consolidado"]) === normalize(f.consolidado));
  }

  if (f.estado){
    const q = normalize(f.estado);
    rows = rows.filter(r => normalize(r["Estado"]).includes(q));
  }

  if (f.q){
    const q = normalize(f.q);
    if (f.col === "__summary__"){
      rows = rows.filter(r => SUMMARY_COLS.some(k => normalize(displayValue(r, k)).includes(q)));
    } else {
      rows = rows.filter(r => normalize(displayValue(r, f.col)).includes(q));
    }
  }

  if (f.g){
    const q = normalize(f.g);
    rows = rows.filter(r => columns.some(k => normalize(displayValue(r, k)).includes(q)));
  }

  rows.sort((a,b) => {
    const d = compare(a,b,sortKey);
    return sortDir === "asc" ? d : -d;
  });

  viewRows = rows;
  page = 1;
  renderTable();
}

function renderTable(){
  const totalFiltered = viewRows.length;
  $("totalCount").textContent = String(rawRows.length);

  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  if (page > totalPages) page = totalPages;

  const start = (page - 1) * pageSize;
  const slice = viewRows.slice(start, start + pageSize);

  $("shownCount").textContent = String(totalFiltered);
  $("pageInfo").textContent = `${page} / ${totalPages}`;

  const tbody = $("tbody");
  tbody.innerHTML = "";

  slice.forEach((r) => {
    const tr = document.createElement("tr");

    // ✅ Click en fila abre modal
    tr.addEventListener("click", (ev) => {
      if (ev.target?.closest?.("button")) return;
      openModal(r);
    });

    const cells = [
      "Ticket","TicketPadre","FechaRecibido","Sacos","Peso",
      "Calidad Recibido","Certificacion","Cliente","Proceso","Estado"
    ];

    cells.forEach((k) => {
      const td = document.createElement("td");
      td.textContent = displayValue(r, k) || "—";
      if (k === "Sacos" || k === "Peso") td.classList.add("num");
      tr.appendChild(td);
    });

    const tdAction = document.createElement("td");
    tdAction.className = "actions";
    const btn = document.createElement("button");
    btn.className = "rowBtn";
    btn.textContent = "Ver";
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openModal(r);
    });
    tdAction.appendChild(btn);
    tr.appendChild(tdAction);

    tbody.appendChild(tr);
  });
}

function bindSorting(){
  const headers = document.querySelectorAll("#mainTable thead th[data-key]");
  headers.forEach(th => {
    th.addEventListener("click", () => {
      const key = th.dataset.key;
      if (!key) return;

      if (sortKey === key){
        sortDir = (sortDir === "asc") ? "desc" : "asc";
      } else {
        sortKey = key;
        sortDir = (key === "FechaRecibido" || key === "FEnvio") ? "desc" : "asc";
      }
      applyFilters();
    });
  });
}

function bindPager(){
  $("prevPage").addEventListener("click", () => {
    page = Math.max(1, page - 1);
    renderTable();
  });
  $("nextPage").addEventListener("click", () => {
    const totalPages = Math.max(1, Math.ceil(viewRows.length / pageSize));
    page = Math.min(totalPages, page + 1);
    renderTable();
  });
  $("pageSize").addEventListener("change", () => {
    pageSize = Number($("pageSize").value) || 25;
    page = 1;
    renderTable();
  });
}

// ==============================
// MODAL (2 pestañas reales Envío / Recepción)
// ==============================
let currentModalRow = null;

function buildKV(gridEl, keys, row){
  gridEl.innerHTML = "";
  keys.forEach((k) => {
    const kv = document.createElement("div");
    kv.className = "kv";

    const kk = document.createElement("div");
    kk.className = "k";
    kk.textContent = k;

    const vv = document.createElement("div");
    vv.className = "v";
    const val = displayValue(row, k);
    vv.textContent = val ? val : "—";

    kv.appendChild(kk);
    kv.appendChild(vv);
    gridEl.appendChild(kv);
  });
}

function openModal(row){
  currentModalRow = row;

  const ticket = asText(row["Ticket"]) || "—";
  const padre = asText(row["TicketPadre"]) || "—";
  const folio = asText(row["Folio"]) || "—";

  $("modalTitle").textContent = `Ticket: ${ticket}`;
  $("modalSubtitle").textContent = `TicketPadre: ${padre} • Folio: ${folio}`;

  // Envío: EXACTO como pediste
  buildKV($("envioGrid"), ENVIO_COLS, row);

  // Recepción: todo lo demás (sin repetir Envío), con prioridad
  const envioSet = new Set(ENVIO_COLS);
  const keys = [];
  const added = new Set();

  for (const k of RECEPCION_PRIORITY){
    if (!columns.includes(k)) continue;
    if (envioSet.has(k)) continue;
    if (added.has(k)) continue;
    keys.push(k);
    added.add(k);
  }

  for (const k of columns){
    if (envioSet.has(k)) continue;
    if (added.has(k)) continue;
    keys.push(k);
    added.add(k);
  }

  buildKV($("recepcionGrid"), keys, row);

  showTab("envio");

  const overlay = $("modalOverlay");
  overlay.classList.add("show");
  overlay.setAttribute("aria-hidden","false");
}

function closeModal(){
  $("modalOverlay").classList.remove("show");
  $("modalOverlay").setAttribute("aria-hidden","true");
  currentModalRow = null;
}

function showTab(name){
  document.querySelectorAll(".tab").forEach(b => {
    b.classList.toggle("active", b.dataset.tab === name);
  });
  $("panel-envio").classList.toggle("active", name === "envio");
  $("panel-recepcion").classList.toggle("active", name === "recepcion");
}

function bindModal(){
  $("modalClose").addEventListener("click", closeModal);
  $("modalOverlay").addEventListener("click", (e) => {
    if (e.target === $("modalOverlay")) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModal();
  });

  document.querySelectorAll(".tab").forEach(btn => {
    btn.addEventListener("click", () => showTab(btn.dataset.tab));
  });

  $("btnPrevTab").addEventListener("click", () => {
    const active = document.querySelector(".tab.active")?.dataset?.tab;
    showTab(active === "recepcion" ? "envio" : "envio");
  });
  $("btnNextTab").addEventListener("click", () => {
    const active = document.querySelector(".tab.active")?.dataset?.tab;
    showTab(active === "envio" ? "recepcion" : "recepcion");
  });

  $("btnCopy").addEventListener("click", async () => {
    if (!currentModalRow) return;
    const r = currentModalRow;

    const lines = [];
    lines.push(`Ticket: ${asText(r["Ticket"])}`);
    lines.push(`TicketPadre: ${asText(r["TicketPadre"])}`);
    lines.push(`Folio: ${asText(r["Folio"])}`);
    lines.push(`Estado: ${asText(r["Estado"])}`);
    lines.push(`Cliente: ${asText(r["Cliente"])}`);
    lines.push(`Certificacion: ${asText(r["Certificacion"])}`);
    lines.push(`Proceso: ${asText(r["Proceso"])}`);
    lines.push(`FechaRecibido: ${fmtDate(r["FechaRecibido"])}`);
    lines.push(`FEnvio: ${fmtDate(r["FEnvio"])}`);
    lines.push(`SacosE: ${fmtMaybeNumber(r["SacosE"],0)} | PesoE: ${fmtMaybeNumber(r["PesoE"],2)}`);
    lines.push(`Sacos: ${fmtMaybeNumber(r["Sacos"],0)} | Peso: ${fmtMaybeNumber(r["Peso"],2)} | Merma: ${fmtMaybeNumber(r["Merma"],2)}`);

    const text = lines.join("\n");
    try{
      await navigator.clipboard.writeText(text);
      $("modalHint").textContent = "Copiado al portapapeles ✅";
      setTimeout(() => $("modalHint").textContent = "Tip: alterna Envío/Recepción.", 1800);
    }catch{
      $("modalHint").textContent = "No se pudo copiar (permiso del navegador).";
      setTimeout(() => $("modalHint").textContent = "Tip: alterna Envío/Recepción.", 1800);
    }
  });
}

// ==============================
// AUTO REFRESH
// ==============================
function startCountdown(){
  stopCountdown();
  countdownLeft = REFRESH_MS;

  countdownTimer = setInterval(() => {
    countdownLeft -= 1000;
    if (countdownLeft < 0) countdownLeft = 0;

    const mm = Math.floor(countdownLeft / 60000);
    const ss = Math.floor((countdownLeft % 60000) / 1000);
    $("countdown").textContent = `${String(mm).padStart(2,"0")}:${String(ss).padStart(2,"0")}`;

    if (countdownLeft === 0){
      refreshNow();
    }
  }, 1000);
}

function stopCountdown(){
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = null;
}

async function refreshNow(){
  stopCountdown();
  try{
    await fetchData();
    applyFilters();
    setStatus(`Actualizado • ${rawRows.length} filas • ${new Date().toLocaleString("es-NI")}`);
  }catch(err){
    setStatus(`Error al cargar: ${err?.message ?? err}`);
  }finally{
    startCountdown();
  }
}

// ==============================
// EVENTS
// ==============================
function bindInputs(){
  const onChange = () => applyFilters();

  $("colSelect").addEventListener("change", onChange);
  $("searchInput").addEventListener("input", onChange);
  $("globalInput").addEventListener("input", onChange);
  $("consolidadoSelect").addEventListener("change", onChange);
  $("estadoInput").addEventListener("input", onChange);

  $("btnRefresh").addEventListener("click", refreshNow);

  $("btnExport").addEventListener("click", () => {
    const cols = columns.length ? columns : Object.keys(rawRows[0] || {});
    const csv = toCSV(viewRows, cols);
    const name = `ReporteTicket_filtrado_${new Date().toISOString().slice(0,19).replaceAll(":","-")}.csv`;
    downloadText(name, csv, "text/csv;charset=utf-8");
  });
}

// ==============================
// INIT
// ==============================
(async function init(){
  bindSorting();
  bindPager();
  bindModal();
  bindInputs();

  try{
    await fetchData();
    buildColumnSelect();
    applyFilters();
    startCountdown();
  }catch(err){
    setStatus(`Error al cargar: ${err?.message ?? err}`);
  }
})();
