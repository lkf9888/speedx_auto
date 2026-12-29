// FIXDESK — background worker.
//
// The repair workbench (desk.speedxauto.co/workbench, or repair.speedxrental.com) asks for a small, fixed set
// of ALLDATA Shop Manager operations. Each one runs as a same-origin request
// inside this computer's own signed-in my.alldata.com tab, exactly like the
// Shop Manager web app's own requests. The extension never sees or stores the
// ALLDATA password, and it does nothing unless a staff member acts in the
// workbench.

const ALLDATA = "https://my.alldata.com";
const SHOPMGR = "/ADAG/shopmgr/";
const WORKBENCH_PAGES = [/^https:\/\/repair\.speedxrental\.com\//, /^https:\/\/desk\.speedxauto\.co\/workbench(?:[/?#]|$)/];
const ALLOWED_PAGES = [...WORKBENCH_PAGES, /^http:\/\/localhost(:\d+)?\//];

// The shop's defaults in ALLDATA (same as its "Create New Document" button): technician Jason, service writer Kevin.
const DEFAULT_TECHNICIAN_ID = 270227;
const DEFAULT_SERVICE_WRITER_ID = 276708;
const PDF_TYPES = ["Estimate", "RepairOrder", "Invoice"];
const EDITABLE_STATES = ["Draft", "Estimate"];
const MAX_LINES = 40;

class BridgeError extends Error {
  constructor(code, message = "") {
    super(message);
    this.code = code;
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !sender.url || !ALLOWED_PAGES.some((page) => page.test(sender.url))) return false;
  const op = OPS[message && message.op];
  // Adding to a cart is only ever asked by the real workbench, not by a localhost dev page.
  if ((op === OPS.cartAdd || op === OPS.rockautoCartAdd) && !WORKBENCH_PAGES.some((page) => page.test(sender.url))) {
    sendResponse({ ok: false, error: { code: "bad_request", message: "not allowed from this page" } });
    return false;
  }
  if (!op) {
    sendResponse({ ok: false, error: { code: "bad_request", message: "unknown operation" } });
    return false;
  }
  op(message.args || {}).then(
    (result) => sendResponse({ ok: true, result }),
    (error) =>
      sendResponse({
        ok: false,
        error: { code: error instanceof BridgeError ? error.code : "alldata_error", message: String((error && error.message) || "").slice(0, 200) },
      }),
  );
  return true;
});

// ------------------------------------------------------------------ ALLDATA tab

function waitForLoad(tabId, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new BridgeError("timeout", "ALLDATA page did not load"));
    }, timeoutMs);
    function listener(id, info) {
      if (id === tabId && info.status === "complete") {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

/** A loaded my.alldata.com tab; opens one in the background when there is none. */
async function alldataTab() {
  const tabs = await chrome.tabs.query({ url: `${ALLDATA}/*` });
  const ready = tabs.find((t) => t.status === "complete");
  if (ready) return ready.id;
  if (tabs[0]) {
    await waitForLoad(tabs[0].id);
    return tabs[0].id;
  }
  const tab = await chrome.tabs.create({ url: `${ALLDATA}/shop_manager/`, active: false });
  await waitForLoad(tab.id);
  return tab.id;
}

/** Runs inside the ALLDATA page: one same-origin request, as the Shop Manager app makes it. `body` is null for none. */
async function pageRequest(method, path, body, contentType, accept) {
  const headers = { Accept: accept || "application/json, text/plain, */*" };
  if (body !== null) headers["Content-Type"] = contentType;
  let response;
  let text;
  try {
    response = await fetch(path, {
      method,
      headers,
      credentials: "include",
      body: body === null ? undefined : contentType === "application/json" ? JSON.stringify(body) : body,
    });
    text = await response.text();
  } catch {
    // The connection dropped. For a write, whether it arrived is unknown: status 0 is reported as network_error.
    return { status: 0, json: null, text: "network" };
  }
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, json, text: json ? "" : text.slice(0, 300) };
}

async function request(method, path, body = null, contentType = "application/json", accept = "") {
  const tabId = await alldataTab();
  // executeScript only passes JSON-serializable arguments: no undefined.
  const [run] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: pageRequest,
    args: [method, path, body, contentType, accept],
  });
  const result = run && run.result;
  if (!result) throw new BridgeError("alldata_error", "no answer from the ALLDATA page");
  if (result.status === 0) throw new BridgeError("network_error", "the connection to ALLDATA dropped");
  // A server error on a write may still have saved it (a gateway timeout, say): report it as unknown, never repeat the write.
  if (method !== "GET" && result.status >= 500) throw new BridgeError("network_error", `ALLDATA answered ${result.status}; the write may or may not have been saved`);
  if (result.status === 401) throw new BridgeError("not_signed_in");
  if (result.status === 403 && result.json && result.json.url) throw new BridgeError("not_signed_in", "ALLDATA wants a human check; open ALLDATA in Chrome first");
  return result;
}

function ok(result, what) {
  if (result.status < 200 || result.status >= 300) {
    const detail = (result.json && (result.json.message || (result.json.error && result.json.error.message))) || result.text || "";
    throw new BridgeError("alldata_error", `${what} ${result.status} ${detail}`.trim());
  }
  return result.json;
}

/**
 * A document as Shop Manager returns it must still have the fields every operation relies on. If it doesn't, ALLDATA
 * changed (or this isn't the page we think it is): stop and report instead of guessing. A draft with no lines has datalines null.
 */
function assertDocument(d, what) {
  const fine = d && typeof d === "object" && Number.isInteger(d.documentId) && Number.isInteger(d.documentVersion) && typeof d.state === "string" && (d.datalines === null || d.datalines === undefined || Array.isArray(d.datalines));
  if (!fine) throw new BridgeError("alldata_changed", `${what}: unexpected document shape`);
  return d;
}

// ------------------------------------------------------------------ operations

const text = (value, max = 120) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const positiveInt = (value) => (Number.isInteger(value) && value > 0 ? value : null);

function customerName(info) {
  if (!info) return "";
  const person = [info.firstName, info.lastName].filter(Boolean).join(" ").trim();
  return person || text(info.company) || "";
}

function customerPhone(info) {
  const methods = (info && Array.isArray(info.contactMethods) && info.contactMethods) || [];
  const phones = methods.filter((m) => m && /phone|mobile|cell|home|work/i.test(m.name || "") && /\d/.test(m.value || ""));
  const best = phones.find((m) => m.preferred) || phones[0];
  return best ? text(best.value, 40) : "";
}

async function status() {
  const profile = await request("GET", "/ADAG/sso/profile/v2");
  return { version: chrome.runtime.getManifest().version, signedIn: profile.status === 200 };
}

async function searchDocuments(args) {
  const params = new URLSearchParams({
    page: "0",
    paginationType: "slices",
    draft: "true",
    estimate: "true",
    repairOrder: "true",
    invoice: "true",
    open: "true",
    voided: "true",
    inProgress: "true",
    notStarted: "true",
    onHold: "true",
    complete: "true",
    sort: "update date desc",
  });
  const search = text(args.search, 80);
  if (search) params.set("search", search);
  const json = ok(await request("GET", `${SHOPMGR}documents?${params}`), "document search");
  const documents = ((json && json.documents) || []).slice(0, 25).map((d) => {
    const states = d.documentStates || {};
    const printable = [];
    if (states.estimate && states.estimate.available) printable.push("Estimate");
    if (states.repairOrder && states.repairOrder.available) printable.push("RepairOrder");
    if (states.invoice && states.invoice.available) printable.push("Invoice");
    return {
      documentId: d.documentId,
      number: d.documentNumber,
      state: text(d.state, 30),
      voided: Boolean((states.estimate && states.estimate.voided) || (states.invoice && states.invoice.isVoided)),
      customerName: text(d.customerName),
      vehicle: text(d.vehicleName),
      updatedOn: d.updatedOn || d.createdOn || 0,
      printable,
    };
  });
  return { documents };
}

async function searchCustomers(args) {
  const search = text(args.search, 80);
  if (!search) throw new BridgeError("bad_request", "empty search");
  const params = new URLSearchParams({ search, withVehicles: "true", pageSize: "20", page: "0" });
  const json = ok(await request("GET", `${SHOPMGR}customers?${params}`), "customer search");
  const customers = ((json && json.customers) || []).map((c) => ({
    customerId: c.customerId,
    name: customerName(c.customerInfo),
    phone: customerPhone(c.customerInfo),
    vehicles: (c.vehicles || []).map((v) => ({
      customerVehicleId: v.vehicleId,
      description: [v.year, v.make, v.model, v.engine].filter(Boolean).join(" "),
      vin: text(v.vin, 17),
    })),
  }));
  return { customers };
}

/** The estimate's vehicle block, built the way Shop Manager builds it from a customer's saved vehicle. */
function vehicleInformation(saved) {
  const v = saved.vehicle || {};
  const info = {
    year: v.year || null,
    make: v.make,
    model: v.model,
    engine: v.engine,
    color: saved.color,
    vin: saved.vin,
    alldataId: v.alldataId,
    vehicleAutoZoneId: v.autozoneId,
    licenseCountry: saved.licenseCountry,
    licensePlate: saved.licensePlate,
    licenseState: saved.licenseState,
    description: saved.description,
    customerVehicleId: saved.customerVehicleId,
    updateMasterRecord: false,
    odometerCode: (saved.odometer && saved.odometer.code) || "KM",
    autozoneId: v.autozoneId,
    autozoneDescription: v.autozoneDescription,
  };
  if (saved.manualEntry) {
    return {
      ...info,
      manualEntry: true,
      description: [v.year, v.make, v.model].join(" ").trim(),
      nonAcesTrimDesc: v.nonAcesTrimDesc,
      nonAcesFuelTypeName: v.nonAcesFuelTypeName,
      nonAcesTransmissionCode: v.nonAcesTransmissionCode,
      nonAcesBodyTypeName: v.nonAcesBodyTypeName,
    };
  }
  if (v.acesVehicleId) {
    return {
      ...info,
      acesVehicleId: v.acesVehicleId,
      acesEngineId: v.acesEngineId,
      acesVehToEngCfgId: v.acesVehToEngCfgId,
      acesTransmissionId: v.acesTransmission && v.acesTransmission.id,
      acesBodyConfigId: v.acesBodyConfig && v.acesBodyConfig.id,
      acesTrimDesc: v.acesTrimDesc,
    };
  }
  return info;
}

/** A vehicle from the customer's vehicle list (flat shape), in the customer record's shape. */
function savedFromList(v) {
  return {
    customerVehicleId: v.vehicleId,
    description: v.acesDescription || [v.year, v.make, v.model, v.engine].filter(Boolean).join(" "),
    vin: v.vin,
    licensePlate: v.licensePlate,
    licenseState: v.licenseState,
    licenseCountry: v.licenseCountry,
    odometer: { code: v.odometer || "KM" },
    color: v.color,
    manualEntry: Boolean(v.manualEntry),
    vehicle: {
      year: v.year,
      make: v.make,
      model: v.model,
      engine: v.engine,
      alldataId: v.alldataId,
      autozoneId: v.autozoneId,
      autozoneDescription: v.autozoneDescription,
      acesVehicleId: v.acesVehicleId,
      acesEngineId: v.acesEngineId,
      acesVehToEngCfgId: v.acesVehicleToEngineConfigId,
      acesTransmission: v.acesTransmissionId ? { id: v.acesTransmissionId } : null,
      acesBodyConfig: v.acesBodyConfigId ? { id: v.acesBodyConfigId } : null,
      acesTrimDesc: v.acesTrimDesc,
      nonAcesTrimDesc: v.nonAcesTrimDesc,
      nonAcesFuelTypeName: v.nonAcesFuelTypeName,
      nonAcesTransmissionCode: v.nonAcesTransmissionCode,
      nonAcesBodyTypeName: v.nonAcesBodyTypeName,
    },
  };
}

/** The customer's saved vehicle. The customer record embeds only the first few; fleets need the vehicle list. */
async function findSavedVehicle(customerId, full, customerVehicleId) {
  if (!customerVehicleId) return null;
  const embedded = (full.vehicles || []).find((v) => v.customerVehicleId === customerVehicleId);
  if (embedded) return embedded;
  for (let page = 0; page < 40; page += 1) {
    const json = ok(await request("GET", `${SHOPMGR}customers/${customerId}/vehicles?pageSize=10&page=${page}`), "vehicle list");
    const vehicles = (json && json.vehicles) || [];
    const match = vehicles.find((v) => v.vehicleId === customerVehicleId);
    if (match) return savedFromList(match);
    if (vehicles.length < 10) break;
  }
  return null;
}

function checkDatalines(lines) {
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > MAX_LINES) throw new BridgeError("bad_request", "bad line count");
  for (const line of lines) {
    const fine =
      line &&
      (line.lineTypeId === 5 || line.lineTypeId === 6) &&
      typeof line.description === "string" &&
      Number.isFinite(line.quantityOrHours) &&
      Number.isFinite(line.priceRate) &&
      Number.isFinite(line.total);
    if (!fine) throw new BridgeError("bad_request", "bad line");
  }
  return lines;
}

/** Whether two readings of ALLDATA's tax switches (which taxes are on, and at what rate) are the same. */
function sameTaxes(a, b) {
  return ["gst", "pst", "hst"].every((k) => a[k].apply === Boolean(b[k] && b[k].apply) && (!a[k].apply || a[k].rate === b[k].rate));
}

/**
 * The second save (markups of parts added in the first): only when nobody changed the document in between, because
 * a PUT replaces all lines and would otherwise delete what someone else just added. Returns the new version or null.
 */
async function secondSave(documentId, savedDoc, lines, body, expectedTaxes = null) {
  const savedLines = (savedDoc.datalines || []).slice().sort((x, y) => x.lineNumber - y.lineNumber);
  if (savedLines.length !== lines.length) return null;
  const current = await request("GET", `${SHOPMGR}documents/${documentId}`);
  if (current.status < 200 || current.status >= 300 || !current.json || current.json.documentVersion !== savedDoc.documentVersion) return null;
  // The second save is taxed by the Settings switches too: if they moved since the first, leave the markups unsaved rather than re-tax.
  if (expectedTaxes && !sameTaxes(await readTaxSettings(), expectedTaxes)) return null;
  // Each line goes back with the price ALLDATA stored for it: ALLDATA keeps a changed priceRate as a hand-typed price.
  const again = lines.map((l, i) => ({ ...l, datalineId: savedLines[i].datalineId, datalineType: savedLines[i].datalineType, priceRate: savedLines[i].priceRate }));
  const second = await request("PUT", `${SHOPMGR}documents/${documentId}`, body(again));
  return second.status >= 200 && second.status < 300 ? (second.json && second.json.documentVersion) || savedDoc.documentVersion : null;
}

/**
 * Saves the document as a Draft (no document number is taken yet). Shared by
 * createDraft and createEstimate.
 *
 * ALLDATA prices a Custom Part as cost + markupAmount and ignores a markup on
 * the first save, so parts that carry a markup are saved a second time with
 * the whole document, the way Shop Manager saves an edited row.
 */
async function createDocument(args) {
  const datalines = checkDatalines(args.datalines);
  const customerId = positiveInt(args.customerId);
  const customerVehicleId = positiveInt(args.customerVehicleId);
  const mileage = Number.isFinite(args.mileageIn) && args.mileageIn > 0 ? Math.round(args.mileageIn) : 0;

  let customer = null;
  let vehicle = {};
  if (customerId) {
    const full = ok(await request("GET", `${SHOPMGR}customers/${customerId}`), "customer lookup");
    const saved = await findSavedVehicle(customerId, full, customerVehicleId);
    // The document carries the customer record itself, as Shop Manager sends it.
    customer = { ...full };
    delete customer.vehicles;
    delete customer._links;
    delete customer._embedded;
    if (saved) vehicle = vehicleInformation(saved);
  }

  const document = (withCustomer, lines) => ({
    customer: withCustomer ? customer : null,
    vehicleInformation: withCustomer ? vehicle : {},
    mileageIn: String(mileage),
    mileageOut: "0",
    serviceTag: null,
    datalines: lines,
    technicianId: DEFAULT_TECHNICIAN_ID,
    serviceWriterId: DEFAULT_SERVICE_WRITER_ID,
    proposedCompletionDate: null,
    shopNote: text(args.shopNote, 500) || null,
  });

  let created = await request("POST", `${SHOPMGR}documents?is_draft=true`, document(Boolean(customer), datalines));
  let customerAttached = Boolean(customer);
  if (customer && (created.status < 200 || created.status >= 300)) {
    // ALLDATA refused the customer block: create the document without it; staff add the customer in ALLDATA.
    created = await request("POST", `${SHOPMGR}documents?is_draft=true`, document(false, datalines));
    customerAttached = false;
  }
  const draft = assertDocument(ok(created, "create"), "create");
  const documentId = draft.documentId;

  // The draft exists now. A failed markup save must not throw: the caller would lose the document id
  // and a retry would make a second draft. It reports markupSaved: false and the readback shows the difference.
  let markupSaved = true;
  if (datalines.some((l) => l.lineTypeId === 5 && l.markupAmount > 0)) {
    markupSaved = false;
    try {
      const stored = draft.datalines && draft.datalines.length ? draft : ok(await request("GET", `${SHOPMGR}documents/${documentId}`), "read draft");
      markupSaved = (await secondSave(documentId, stored, datalines, (list) => document(customerAttached, list))) !== null;
    } catch {
      markupSaved = false;
    }
  }
  return { documentId, customerAttached, markupSaved };
}

async function createDraft(args) {
  const { documentId, customerAttached, markupSaved } = await createDocument(args);
  return { documentId, estimateNumber: 0, customerAttached, markupSaved };
}

async function createEstimate(args) {
  const { documentId, customerAttached, markupSaved } = await createDocument(args);
  // Never turn a document with unsaved markups into an estimate: it stays a Draft for staff to fix.
  if (!markupSaved) return { documentId, estimateNumber: 0, customerAttached, markupSaved };
  let estimate = null;
  try {
    const converted = await request("PUT", `${SHOPMGR}documents/${documentId}/state`, "estimate", "text/plain");
    estimate = converted.status >= 200 && converted.status < 300 ? converted.json : null;
  } catch {
    // The draft exists; keep its id so staff aren't asked to create it again. The workbench's readback shows its real state.
  }
  return { documentId, estimateNumber: (estimate && estimate.estimateNumber) || 0, customerAttached, markupSaved };
}

/** One document as the workbench's readback compare needs it: no customer details, only whether one is attached. */
async function readDocument(args) {
  const documentId = positiveInt(args.documentId);
  if (!documentId) throw new BridgeError("bad_request", "bad document");
  const d = assertDocument(ok(await request("GET", `${SHOPMGR}documents/${documentId}`), "read"), "read");
  const n = (value) => (Number.isFinite(value) ? value : 0);
  const states = d.documentStates || {};
  const voided = Boolean((states.estimate && states.estimate.voided) || (states.invoice && states.invoice.isVoided) || (states.repairOrder && states.repairOrder.voided));
  // Print / email events tell us whether the customer may already have seen the document. Not fatal if unavailable.
  let events = null;
  try {
    const history = await request("GET", `${SHOPMGR}documents/${documentId}/history`);
    if (history.status >= 200 && history.status < 300 && Array.isArray(history.json)) events = history.json.map((e) => text(e && e.eventType, 30)).filter(Boolean);
  } catch {
    events = null;
  }
  return {
    documentId: d.documentId,
    version: n(d.documentVersion),
    state: text(d.state, 30),
    documentNumber: n(d.estimateNumber),
    editable: EDITABLE_STATES.includes(d.state) && !voided,
    voided,
    events,
    customerAttached: Boolean(d.customer),
    customerId: d.customer && Number.isInteger(d.customer.customerId) ? d.customer.customerId : null,
    mileageIn: n(d.mileageIn),
    technician: text(d.technician && d.technician.name, 60),
    serviceWriter: text(d.serviceWriter && d.serviceWriter.name, 60),
    shopNote: text(d.shopNote, 500),
    lines: (d.datalines || []).map((l) => ({
      datalineId: Number.isInteger(l.datalineId) ? l.datalineId : null,
      lineTypeId: l.datalineType ? l.datalineType.datalineTypeId : 0,
      description: text(l.description, 200),
      partNumber: text(l.partNumber, 60),
      quantityOrHours: Number.isFinite(l.quantityOrHours) ? l.quantityOrHours : null,
      priceRate: n(l.priceRate),
      cost: n(l.cost),
      markupAmount: n(l.markupAmount),
      total: n(l.total),
      taxable: Boolean(l.taxable),
    })),
    totals: {
      parts: n(d.partsTotal),
      labor: n(d.laborTotal),
      flatFee: n(d.flatFeeTotal),
      discount: n(d.totalDiscount),
      subTotal: n(d.subTotal),
      gst: n(d.gstTax),
      pst: n(d.pstTax),
      hst: n(d.hstTax),
      tax: n(d.tax),
      total: n(d.total),
    },
  };
}

/** The shop-wide tax switches in ALLDATA Settings. PST is turned on and off there by staff, so every document is taxed by whatever is set when it is saved. */
async function readTaxSettings() {
  const s = ok(await request("GET", `${SHOPMGR}settings/rates_taxes_discounts`), "tax settings");
  const find = (name) => {
    const t = ((s && s.taxRates) || []).find((x) => x && x.name === name);
    return { apply: Boolean(t && t.apply), rate: t && Number.isFinite(t.amount) ? t.amount : 0 };
  };
  return { gst: find("GST"), pst: find("PST"), hst: find("HST") };
}

// ------------------------------------------------------------------ editing a draft or an estimate

const EDITABLE_TYPES = [5, 6, 7, 18]; // custom part, custom labor, flat fee, discount (on labor)
const DISCOUNT_ON_LABOR = 18;
const money = (value) => Math.round(value * 100) / 100;

/** The customer block and saved vehicle for a document, as Shop Manager sends them (shared by create and edit). */
async function customerBlock(customerId, customerVehicleId) {
  const full = ok(await request("GET", `${SHOPMGR}customers/${customerId}`), "customer lookup");
  const saved = await findSavedVehicle(customerId, full, customerVehicleId);
  const customer = { ...full };
  delete customer.vehicles;
  delete customer._links;
  delete customer._embedded;
  return { customer, vehicle: saved ? vehicleInformation(saved) : {} };
}

/** A part's price is cost + markup: keep the shop's cost when the price is above it, else book the price as the cost. */
function partPricing(unitPrice, currentCost) {
  const cost = Number.isFinite(currentCost) && currentCost >= 0 && currentCost < unitPrice ? currentCost : unitPrice;
  return { cost: money(cost), markup: money(unitPrice - cost) };
}

/** A saved line in the shape Shop Manager sends it back on a save. */
function putLine(raw, index) {
  return {
    articleUrl: raw.articleUrl || "Not found",
    cost: raw.cost,
    description: raw.description,
    itemId: index + 1,
    laborRate: raw.laborRate ? raw.laborRate.name || raw.laborRate : null,
    laborRateId: raw.laborRate ? raw.laborRate.laborRateId || raw.laborRateId || null : raw.laborRateId || null,
    itemName: raw.itemName,
    lineNumber: index + 1,
    lineTypeId: raw.datalineType ? raw.datalineType.datalineTypeId : raw.lineTypeId,
    partNumber: raw.partNumber,
    priceRate: raw.priceRate,
    total: raw.total,
    quantityOrHours: raw.quantityOrHours,
    skill: raw.skill,
    taxable: raw.taxable,
    manualPriceRate: raw.manualPriceRate,
    markedUpHours: raw.markedUpHours,
    markupAmount: raw.markupAmount,
    markupCalcMethodRefCd: raw.markupCalcMethodRefCd,
    markupTypeRefCd: raw.markupTypeRefCd,
    datalineId: raw.datalineId,
    children: raw.children || [],
    hidden: Boolean(raw.hidden),
    details: raw.details || null,
    nxDetails: raw.nxDetails || null,
    adComponentId: raw.adComponentId || null,
    datalineType: raw.datalineType,
  };
}

function newLine(add, index) {
  const base = {
    articleUrl: "Not found",
    itemId: index + 1,
    lineNumber: index + 1,
    skill: "No Skill",
    markedUpHours: null,
    markupAmount: null,
    markupCalcMethodRefCd: null,
    markupTypeRefCd: null,
    datalineId: null,
    children: [],
    hidden: false,
    details: null,
    nxDetails: null,
    adComponentId: null,
    description: add.description,
    taxable: add.taxable !== false,
    manualPriceRate: false,
  };
  const total = money(add.quantity * add.unitPrice);
  if (add.kind === "labor") {
    return { ...base, itemName: "Labor", lineTypeId: 6, partNumber: "Basic Labor", laborRate: "Basic Labor", laborRateId: 238899, cost: add.unitPrice, quantityOrHours: add.quantity, priceRate: add.unitPrice, total };
  }
  if (add.kind === "flat_fee") {
    return { ...base, skill: null, itemName: "Flat Fee", lineTypeId: 7, partNumber: null, laborRate: null, laborRateId: null, cost: 0, quantityOrHours: null, priceRate: add.unitPrice, total: add.unitPrice };
  }
  if (add.kind === "discount") {
    const amount = -Math.abs(add.unitPrice);
    return { ...base, skill: null, itemName: "Discount", lineTypeId: DISCOUNT_ON_LABOR, partNumber: null, laborRate: null, laborRateId: null, cost: amount, quantityOrHours: null, priceRate: amount, total: amount, taxable: add.taxable === true };
  }
  const { cost, markup } = partPricing(add.unitPrice, add.unitCost);
  return {
    ...base,
    itemName: "Part",
    lineTypeId: 5,
    partNumber: add.partNumber || "—",
    laborRate: null,
    laborRateId: null,
    cost,
    quantityOrHours: add.quantity,
    priceRate: cost,
    total,
    markupAmount: markup > 0 ? markup : null,
    manualPriceRate: markup > 0,
  };
}

function checkEdits(edits) {
  const e = edits && typeof edits === "object" ? edits : {};
  const list = (v) => (Array.isArray(v) ? v : []);
  const updates = list(e.updates);
  const removes = list(e.removes);
  const adds = list(e.adds);
  if (updates.length + removes.length + adds.length > 60) throw new BridgeError("bad_request", "too many edits");
  for (const u of updates) {
    if (!u || !Number.isInteger(u.datalineId)) throw new BridgeError("bad_request", "bad update");
    if (u.quantity !== undefined && !(Number.isFinite(u.quantity) && u.quantity > 0 && u.quantity <= 999)) throw new BridgeError("bad_request", "bad quantity");
    if (u.unitPrice !== undefined && !(Number.isFinite(u.unitPrice) && u.unitPrice >= 0 && u.unitPrice <= 100000)) throw new BridgeError("bad_request", "bad price");
  }
  for (const r of removes) if (!Number.isInteger(r)) throw new BridgeError("bad_request", "bad remove");
  const touched = [...updates.map((u) => u.datalineId), ...removes];
  if (new Set(touched).size !== touched.length) throw new BridgeError("bad_request", "a line can be changed only once per save");
  for (const a of adds) {
    const kinds = ["part", "labor", "flat_fee", "discount"];
    const fine =
      a &&
      kinds.includes(a.kind) &&
      typeof a.description === "string" &&
      a.description.trim() &&
      Number.isFinite(a.unitPrice) &&
      a.unitPrice >= 0 &&
      a.unitPrice <= 100000 &&
      (a.kind === "flat_fee" || a.kind === "discount" || (Number.isFinite(a.quantity) && a.quantity > 0 && a.quantity <= 999));
    if (!fine) throw new BridgeError("bad_request", "bad new line");
  }
  const header = e.header && typeof e.header === "object" ? e.header : {};
  return { updates, removes, adds, header };
}

/**
 * Edits a Draft or an Estimate the way Shop Manager does: one save of the whole document. Refuses invoices,
 * voided documents and a document that changed since the workbench read it (expectedVersion).
 * A part added in this save only gets its markup on a second save, once ALLDATA has given it an id.
 */
async function saveDocument(args) {
  const documentId = positiveInt(args.documentId);
  if (!documentId || !Number.isInteger(args.expectedVersion)) throw new BridgeError("bad_request", "bad document");
  const { updates, removes, adds, header } = checkEdits(args.edits);
  const expected = args.expectedTaxes;
  if (!expected || ["gst", "pst", "hst"].some((k) => !expected[k] || typeof expected[k].apply !== "boolean" || !Number.isFinite(expected[k].rate))) throw new BridgeError("bad_request", "tax settings missing");
  const raw = assertDocument(ok(await request("GET", `${SHOPMGR}documents/${documentId}`), "read"), "read");
  const states = raw.documentStates || {};
  const voided = Boolean((states.estimate && states.estimate.voided) || (states.invoice && states.invoice.isVoided));
  if (!EDITABLE_STATES.includes(raw.state) || voided) throw new BridgeError("document_locked", `document is ${voided ? "voided" : raw.state}`);
  if (raw.documentVersion !== args.expectedVersion) throw new BridgeError("document_changed", "document changed since it was read");

  const byId = new Map((raw.datalines || []).map((l) => [l.datalineId, l]));
  for (const u of updates) {
    const line = byId.get(u.datalineId);
    if (!line || !EDITABLE_TYPES.includes(line.datalineType.datalineTypeId)) throw new BridgeError("bad_request", "that line can't be edited here");
  }
  for (const id of removes) if (!byId.has(id)) throw new BridgeError("bad_request", "unknown line");

  const lines = [];
  for (const raw1 of raw.datalines || []) {
    if (removes.includes(raw1.datalineId)) continue;
    const line = putLine(raw1, lines.length);
    const u = updates.find((x) => x.datalineId === raw1.datalineId);
    if (u) {
      const typeId = line.lineTypeId;
      if (typeof u.description === "string" && u.description.trim()) line.description = text(u.description, 200);
      if (typeof u.partNumber === "string" && typeId === 5) line.partNumber = text(u.partNumber, 60) || "—";
      if (typeof u.taxable === "boolean") line.taxable = u.taxable;
      if (u.quantity !== undefined && typeId !== 7 && typeId !== 18) line.quantityOrHours = u.quantity;
      if (u.unitPrice !== undefined) {
        if (typeId === 5) {
          // ALLDATA recomputes price = cost + markup, but treats a priceRate that differs from the stored one as a
          // price typed by hand and keeps that. So the stored priceRate goes back unchanged; only cost and markup move.
          const { cost, markup } = partPricing(u.unitPrice, raw1.cost);
          line.cost = cost;
          line.markupAmount = markup > 0 ? markup : null;
          line.manualPriceRate = markup > 0;
        } else if (typeId === 18) {
          line.priceRate = -Math.abs(u.unitPrice);
          line.cost = line.priceRate;
        } else {
          line.priceRate = u.unitPrice;
          if (typeId === 6) line.cost = u.unitPrice;
        }
      }
      const qty = typeId === 7 || typeId === 18 ? 1 : line.quantityOrHours;
      line.total = typeId === 7 || typeId === 18 ? line.priceRate : money(qty * (typeId === 5 ? money(line.cost + (line.markupAmount || 0)) : line.priceRate));
    }
    lines.push(line);
  }
  const firstNew = lines.length;
  for (const add of adds) lines.push(newLine(add, lines.length));
  if (lines.length > MAX_LINES) throw new BridgeError("bad_request", "bad line count");
  if (lines.length === 0) throw new BridgeError("bad_request", "a document needs at least one line");

  let customer = raw.customer ? { ...raw.customer } : null;
  if (customer) {
    delete customer.vehicles;
    delete customer._links;
    delete customer._embedded;
  }
  let vehicle = raw.customerVehicle ? vehicleInformation(raw.customerVehicle) : {};
  const newCustomerId = positiveInt(args.customerId);
  if (newCustomerId) ({ customer, vehicle } = await customerBlock(newCustomerId, positiveInt(args.customerVehicleId)));

  const mileage = Number.isFinite(header.mileageIn) && header.mileageIn >= 0 ? Math.round(header.mileageIn) : raw.mileageIn;
  const body = (list) => ({
    customer,
    vehicleInformation: vehicle,
    mileageIn: String(mileage),
    mileageOut: String(raw.mileageOut || 0),
    serviceTag: raw.serviceTag || null,
    datalines: list,
    technicianId: positiveInt(header.technicianId) || (raw.technician && raw.technician.technicianId) || DEFAULT_TECHNICIAN_ID,
    serviceWriterId: positiveInt(header.serviceWriterId) || (raw.serviceWriter && raw.serviceWriter.serviceWriterId) || DEFAULT_SERVICE_WRITER_ID,
    proposedCompletionDate: raw.proposedCompletionDate || null,
    shopNote: typeof header.shopNote === "string" ? text(header.shopNote, 500) || null : raw.shopNote || null,
  });

  // Every save is taxed by the switches in ALLDATA Settings as they are now. If staff flipped one since the workbench
  // read them, the change it showed (and the owner's gate it was measured against) no longer holds.
  const taxes = await readTaxSettings();
  if (!sameTaxes(taxes, expected)) throw new BridgeError("document_changed", "tax settings changed");

  const saved = assertDocument(ok(await request("PUT", `${SHOPMGR}documents/${documentId}`, body(lines)), "save"), "save");

  // Added parts get their markup on a second save, now that ALLDATA has given them ids.
  let markupSaved = true;
  const needSecond = lines.slice(firstNew).some((l) => l.lineTypeId === 5 && l.markupAmount > 0);
  let version = saved.documentVersion;
  if (needSecond) {
    markupSaved = false;
    try {
      const next = await secondSave(documentId, saved, lines, body, expected);
      if (next !== null) {
        markupSaved = true;
        version = next;
      }
    } catch {
      markupSaved = false;
    }
  }
  return { documentId, version, markupSaved };
}

/**
 * Moves a document to its next state. A draft becomes an estimate (takes a document number). An estimate or a draft
 * becomes an invoice only when the caller passes the confirmation string for exactly this document version:
 * Shop Manager says an invoice can never be changed or deleted.
 */
async function convertDocument(args) {
  const documentId = positiveInt(args.documentId);
  if (!documentId || !Number.isInteger(args.expectedVersion) || !["estimate", "invoice"].includes(args.to)) throw new BridgeError("bad_request", "bad document");
  const raw = assertDocument(ok(await request("GET", `${SHOPMGR}documents/${documentId}`), "read"), "read");
  const states = raw.documentStates || {};
  const voided = Boolean((states.estimate && states.estimate.voided) || (states.invoice && states.invoice.isVoided));
  if (!EDITABLE_STATES.includes(raw.state) || voided) throw new BridgeError("document_locked", `document is ${voided ? "voided" : raw.state}`);
  if (raw.documentVersion !== args.expectedVersion) throw new BridgeError("document_changed", "document changed since it was read");
  if (args.to === "estimate") {
    if (raw.state !== "Draft") throw new BridgeError("bad_request", "only a draft becomes an estimate");
    const converted = assertDocument(ok(await request("PUT", `${SHOPMGR}documents/${documentId}/state`, "estimate", "text/plain"), "to estimate"), "to estimate");
    if (converted.state !== "Estimate") throw new BridgeError("alldata_changed", "to estimate: the document did not come back as an estimate");
    return { documentId, state: "Estimate", documentNumber: converted.estimateNumber || 0 };
  }
  if (args.confirm !== `invoice:${documentId}:${raw.documentVersion}`) throw new BridgeError("bad_request", "invoice needs the confirmation for this exact version");
  const made = ok(await request("POST", `${SHOPMGR}documents/${documentId}/invoice`), "to invoice");
  // Not what we expect: the invoice may exist, so this is reported as unknown for staff to check in ALLDATA, never as success.
  if (!made || typeof made !== "object" || made.state !== "Invoice") throw new BridgeError("alldata_changed", "to invoice: the document did not come back as an invoice");
  return { documentId, state: "Invoice", documentNumber: made.estimateNumber || raw.estimateNumber || 0 };
}

async function openPdf(args) {
  const documentId = positiveInt(args.documentId);
  if (!documentId || !PDF_TYPES.includes(args.documentType)) throw new BridgeError("bad_request", "bad document");
  const params = new URLSearchParams({ timezone: "America/Vancouver", documentType: args.documentType });
  await chrome.tabs.create({ url: `${ALLDATA}${SHOPMGR}documents/${documentId}/pdf?${params}`, active: true });
  return { opened: true };
}

// ------------------------------------------------------------------ Westcan (Nexpart)
//
// Westcan Auto Parts sells through Nexpart. The workbench asks for one job's
// parts (vehicle + part type + position); the lookup runs as same-origin
// requests in this computer's own signed-in Nexpart tab, the way Nexpart's
// catalog page makes them. Nothing is ordered and nothing is stored.

const NEXPART = "https://3501660.nexpart.com";
const NEXPART_CATALOG = `${NEXPART}/acesCat.php?glsId=aces`;

/** A loaded tab on Westcan's own Nexpart site (another seller's Nexpart would be another store). */
async function nexpartTab() {
  const tabs = await chrome.tabs.query({ url: `${NEXPART}/*` });
  const ready = tabs.find((t) => t.status === "complete");
  if (ready) return ready.id;
  if (tabs[0]) {
    await waitForLoad(tabs[0].id);
    return tabs[0].id;
  }
  const tab = await chrome.tabs.create({ url: NEXPART_CATALOG, active: false });
  await waitForLoad(tab.id);
  return tab.id;
}

/** Runs inside the Nexpart page: vehicle → engine/trim → parts, as the catalog page asks for them. */
async function nexpartSearch(q) {
  const meta = document.querySelector("meta[name=csrf-token]");
  if (!meta || !meta.content || /login|signin/i.test(location.pathname)) return { status: "not_signed_in" };
  const token = meta.content;
  const post = async (url, params) => {
    const r = await fetch(`${url}?r=${Date.now()}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest", "x-csrf-token": token },
      body: new URLSearchParams(params).toString(),
    });
    const t = await r.text();
    try {
      return JSON.parse(t);
    } catch {
      return { __html: /log ?in|sign ?in|password/i.test(t) ? "login" : "other" };
    }
  };
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9.]+/g, " ").trim();
  // "2.5 L4" ~ "2.5L L4"; turbo only when both say so.
  const engineScore = (want, desc) => {
    const w = norm(want), d = norm(desc);
    if (!w) return 0;
    const disp = w.match(/(\d\.\d)/), cyl = w.match(/\b([lvhw]\d{1,2})\b/);
    let score = 0;
    if (disp && d.includes(disp[1])) score += 2;
    if (cyl && new RegExp(`\\b${cyl[1]}\\b`).test(d)) score += 1;
    if (/turbo/.test(w) === /turbo/.test(d)) score += 0.5;
    // A hybrid only when WorldPac says hybrid ("2.5L L4" over "2.5L L4 FULL HYBRID").
    if (/hybrid|phev|fhev|electric/.test(w) === /hybrid|phev|fhev|electric/.test(d)) score += 0.5;
    return score;
  };
  let picked = null;
  let engineList = [];
  for (const model of q.models) {
    const eng = await post("acesCatalogYmmeAjax.php", { ajaxCall: "json", year: String(q.year), make: String(q.makeId), model: String(model.id), catTypeId: "8" });
    if (eng && eng.__html === "login") return { status: "not_signed_in" };
    const engines = Object.entries((eng && eng.engines) || {}).filter(([id]) => id !== "0");
    if (engines.length === 0) continue;
    engineList = engines.map(([, e]) => e.desc);
    const ranked = engines.map(([id, e]) => ({ id, e, score: engineScore(q.engine, e.desc) })).sort((a, b) => b.score - a.score);
    const best = ranked[0];
    // Several engines and no way to tell them apart: the staff member names the engine.
    if (engines.length > 1 && (best.score < 2 || (ranked[1] && ranked[1].score === best.score))) return { status: "need_engine", engines: engineList.slice(0, 8) };
    const subs = Object.entries(best.e.submodels || {});
    const sub = subs.find(([, name]) => q.submodel && norm(name) === norm(q.submodel)) || subs[0] || ["", ""];
    picked = { model, engineId: best.id, engine: best.e.desc, subId: sub[0], subName: sub[1] };
    break;
  }
  if (!picked) return { status: "no_vehicle", engines: engineList };
  const veh = await post("acesCatalogYmmeAjax.php", {
    ajaxCall: "json", ymmeMode: "doContinue", selYear: String(q.year), selMakeId: String(q.makeId), selMake: q.make, selModelId: String(picked.model.id), selModel: q.model,
    selVehType: String(picked.model.vehType), selSubModelId: picked.subId, selSubModel: picked.subName, selEngineId: picked.engineId, selEngine: picked.engine,
    selVin: "", selPlate: "", selState: "", selRoNum: "0", selRoBrId: "0", catTypeId: "8",
  });
  if (!veh || !veh.BaseVehId) return { status: "no_vehicle", engines: engineList };
  const cat = await post("acesCatalogResults.php", {
    ajaxCall: "json", getCatData: "1", mode: "part", sort: "bestMatch ASC", limit: "50", lookupType: "parts", logPartTypes: "1",
    baseVid: String(veh.BaseVehId), vid: String(veh.VehicleId), vidDesc: "", vin: "", state: "", plate: "",
    year: String(q.year), make: String(q.makeId), makeDesc: q.make, model: String(picked.model.id), modelDesc: q.model, vehType: String(picked.model.vehType),
    trim: picked.subId, trimDesc: picked.subName, engine: picked.engineId, engineDesc: picked.engine, udcfId: "1130",
    ptypes: JSON.stringify(q.partTypes), usgs: JSON.stringify(q.usages), usgNames: "[]", sources: '["partSearch"]', datetime: "", resultView: "gallery", isSmartSearch: "0", msPartTypeId: "0",
  });
  const vehicle = `${q.year} ${q.make} ${q.model} ${picked.subName} ${picked.engine}`.replace(/\s+/g, " ").trim();
  if (!cat || !cat.part_count) return { status: "ok", vehicle, rows: [] };
  const items = await post("acesCatalogResults.php", { limit: "50", offset: "0", offset_page: "0", offset_start: "0", resultView: "gallery", baseSellerId: "0" });
  const s = (v, max = 120) => (v === null || v === undefined ? "" : String(v).slice(0, max));
  const rows = (Array.isArray(items) ? items : []).slice(0, 50).map((i) => ({
    brand: s(i.mfgName, 80),
    partNumber: s(i.partNumber, 40),
    partType: s(i.partType, 10),
    position: Array.isArray(i.position) ? i.position.map((p) => s(p, 30)).join(", ") : s(i.position, 60),
    description: s(i.description),
    cost: s(i.priceCost, 20),
    list: s(i.priceList || i.listPrice, 20),
    stockHere: Number(i.stockQtyPri) || 0,
    stockOther: Number(i.stockQtyOthers) || 0,
    branch: s(i.branchName, 60),
    eta: s(i.commentETA, 60),
    specialOrder: String(i.isSpecialOrder) === "1",
    perCar: s(i.perVeh || i.qtypv, 6),
  }));
  return { status: "ok", vehicle, rows };
}

// One lookup at a time: Nexpart keeps the current search in the session, so
// two at once would read each other's parts.
let westcanQueue = Promise.resolve();

function westcanSearch(args) {
  const run = westcanQueue.then(() => westcanSearchNow(args));
  westcanQueue = run.catch(() => undefined);
  return run;
}

async function westcanSearchNow(args) {
  const year = positiveInt(args.year);
  const makeId = positiveInt(args.makeId);
  const models = (Array.isArray(args.models) ? args.models : []).slice(0, 4).filter((m) => m && positiveInt(m.id) && positiveInt(m.vehType));
  const partTypes = (Array.isArray(args.partTypes) ? args.partTypes : []).filter(positiveInt).slice(0, 4);
  const usages = (Array.isArray(args.usages) ? args.usages : []).filter(positiveInt).slice(0, 8);
  if (!year || !makeId || models.length === 0 || partTypes.length === 0) throw new BridgeError("bad_request", "bad lookup");
  const query = { year, makeId, make: text(args.make, 60), model: text(args.model, 60), models, engine: text(args.engine, 60), submodel: text(args.submodel, 60), partTypes, usages };
  const tabId = await nexpartTab();
  const [run] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: nexpartSearch, args: [query] });
  const result = run && run.result;
  if (!result) throw new BridgeError("westcan_error", "no answer from the Nexpart page");
  if (result.status === "not_signed_in") throw new BridgeError("westcan_not_signed_in");
  return result;
}

// ------------------------------------------------------------------ add to cart (Westcan / Lordco)

const NEXPART_SELLERS = { westcan: "https://3501660.nexpart.com", lordco: "https://1000027.nexpart.com" };

// Runs inside a Nexpart "Stock Check" page (Westcan or Lordco), signed in as the shop.
// Types the part number and quantity into the first Stock Check row, runs the stock check,
// then presses the page's own "Add to Cart". It never presses Buy Now or Place Order.
async function nexpartAddToCart(args) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitFor = async (fn, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const value = fn();
      if (value) return value;
      await sleep(250);
    }
    return null;
  };
  const cartCount = () => Number((document.querySelector(".banner__cartQty") || {}).innerText) || 0;
  const setValue = (input, value) => {
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setter.call(input, value);
    for (const type of ["input", "keyup", "change"]) input.dispatchEvent(new Event(type, { bubbles: true }));
    input.blur();
  };
  const part = String(args.partNumber || "").trim();
  const qty = Math.max(1, Math.min(20, Number(args.qty) || 1));
  if (!part) return { status: "bad_request" };
  if (/login/i.test(location.pathname)) return { status: "not_signed_in" };
  const partInput = await waitFor(() => document.getElementById("PARTN_stockCheck1"), 15000);
  const qtyInput = document.getElementById("QTY_stockCheck1");
  if (!partInput || !qtyInput) return { status: /login/i.test(location.pathname) ? "not_signed_in" : "page_changed" };
  const before = cartCount();
  setValue(partInput, part);
  setValue(qtyInput, String(qty));
  const check = document.getElementById("StockCheckButtonTop");
  if (!check) return { status: "page_changed" };
  check.click();
  // The row for this part shows up with its price once the stock check has answered. Only a row that shows
  // exactly this part number counts (Nexpart may answer with a replacement part number: then nothing is added).
  const needle = part.toLowerCase();
  const rowFor = () =>
    [...document.querySelectorAll("*")].find((el) => el.children.length === 0 && el.offsetParent && (el.innerText || "").trim().toLowerCase() === needle && !/^(INPUT|TEXTAREA)$/.test(el.tagName));
  const shown = await waitFor(() => (rowFor() && /your price/i.test(document.body.innerText) ? rowFor() : null), 15000);
  if (!shown) {
    const message = /not found|invalid|no match|not available|could not/i.exec(document.body.innerText);
    return { status: "not_found", note: message ? message[0] : "" };
  }
  await sleep(500);
  // Exactly one row is ticked "Add to Order", and it asks for our quantity.
  const ticked = [...document.querySelectorAll('input[type="checkbox"]')].filter((el) => el.checked && el.offsetParent);
  const rowQty = qtyInput.value.trim();
  if (ticked.length !== 1 || rowQty !== String(qty)) return { status: "page_changed", note: "the ticked rows or the quantity are not what was asked" };
  const add = [...document.querySelectorAll(".addToCartBtn__stock")].find((el) => el.offsetParent);
  if (!add) return { status: "page_changed" };
  add.click();
  const grew = await waitFor(() => (cartCount() > before ? cartCount() : null), 12000);
  if (!grew) return { status: "not_added", cartBefore: before };
  return { status: "ok", cartBefore: before, cartAfter: grew };
}

// One cart change at a time, each in its own background tab so the staff member's own tabs are left alone.
let cartQueue = Promise.resolve();

function cartAdd(args) {
  const run = cartQueue.then(() => cartAddNow(args));
  cartQueue = run.catch(() => undefined);
  return run;
}

/** Adds one part to the seller's Nexpart cart. Never places an order. */
async function cartAddNow(args) {
  const origin = NEXPART_SELLERS[args.supplier];
  // The raw value is checked, not a shortened copy: a long text must not turn into a different part number.
  const part = typeof args.partNumber === "string" ? args.partNumber.trim() : "";
  const qty = positiveInt(args.qty);
  if (!origin || !/^[A-Za-z0-9][A-Za-z0-9 ._\/-]{1,39}$/.test(part) || !qty || qty > 20) throw new BridgeError("bad_request", "bad cart request");
  const tab = await chrome.tabs.create({ url: `${origin}/ts2orderparts.php`, active: false });
  try {
    try {
      await waitForLoad(tab.id);
      const [run] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: nexpartAddToCart, args: [{ partNumber: part, qty }] });
      const result = run && run.result;
      if (!result) throw new Error("no answer from the Nexpart page");
      return result;
    } catch (error) {
      // Whatever went wrong here is about Nexpart, not ALLDATA.
      throw new BridgeError("nexpart_error", String((error && error.message) || "").slice(0, 160));
    }
  } finally {
    try {
      await chrome.tabs.remove(tab.id);
    } catch {
      // The tab is already gone.
    }
  }
}

// ------------------------------------------------------------------ RockAuto prices (read-only)

// RockAuto blocks the workbench's server (data-centre address), so staff's own browser reads its public part-search
// page, the way a person would: one part number at a time, in a background tab, no login, nothing added to any cart.
// Only the listing blocks are sent back; the workbench's server reads them again and does the pricing.

// Runs inside the RockAuto search page. A real browser passes RockAuto's own script check by itself.
async function rockautoReadPage() {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const end = Date.now() + 25000;
  const listings = () => document.querySelectorAll('tbody[id^="listingcontainer["]');
  while (Date.now() < end && !document.getElementById("frm_partsearch") && listings().length === 0) await sleep(300);
  const recognised = Boolean(document.getElementById("frm_partsearch")) || listings().length > 0;
  // The page's own markup, one block per listing; the tables inside a listing lose their tbody tags so a block stays in one piece.
  // The side cart repeats a part as a listing of its own, without the in-cart field: only the search results count.
  const found = [...listings()].filter((row) => row.querySelector('[id^="listingoptkeytoqtyincart"]'));
  const blocks = found.slice(0, 40).map((tb) => `<tbody id="${tb.id}">${tb.innerHTML.replace(/<\/?tbody[^>]*>/gi, "")}</tbody>`);
  return { recognised, html: blocks.join("\n").slice(0, 250000) };
}

let rockautoQueue = Promise.resolve();

function rockautoSearch(args) {
  const run = rockautoQueue.then(() => rockautoSearchNow(args));
  rockautoQueue = run.catch(() => undefined);
  return run;
}

async function rockautoSearchNow(args) {
  const parts = Array.isArray(args.parts) ? args.parts : [];
  if (parts.length === 0 || parts.length > 4 || !parts.every((p) => typeof p === "string" && /^[A-Za-z0-9][A-Za-z0-9 ._\/-]{1,39}$/.test(p.trim()))) {
    throw new BridgeError("bad_request", "bad part numbers");
  }
  const pages = [];
  for (const raw of parts) {
    const part = raw.trim();
    // A pause between pages: RockAuto is asked politely.
    if (pages.length > 0) await new Promise((resolve) => setTimeout(resolve, 1200));
    const tab = await chrome.tabs.create({ url: `https://www.rockauto.com/en/partsearch/?partnum=${encodeURIComponent(part)}`, active: false });
    try {
      try {
        await waitForLoad(tab.id);
        const [run] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: rockautoReadPage });
        const result = run && run.result;
        if (!result) throw new Error("no answer from the RockAuto page");
        pages.push({ part, recognised: result.recognised === true, html: typeof result.html === "string" ? result.html : "" });
      } catch (error) {
        throw new BridgeError("rockauto_error", String((error && error.message) || "").slice(0, 160));
      }
    } finally {
      try {
        await chrome.tabs.remove(tab.id);
      } catch {
        // The tab is already gone.
      }
    }
  }
  return { pages };
}

// ------------------------------------------------------------------ add to cart (RockAuto)

// Runs inside RockAuto's part-search page, in the shop's own Chrome. It presses that listing's own "Add to Cart" and
// reads back how many the cart now holds. It never opens checkout, never chooses a payment and never places an order.
async function rockautoAddToCart(args) {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitFor = async (fn, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const value = fn();
      if (value) return value;
      await sleep(300);
    }
    return null;
  };
  const key = (value) => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const listings = () => [...document.querySelectorAll('tbody[id^="listingcontainer["]')];
  await waitFor(() => listings().length, 25000);
  if (!listings().length) return { status: document.getElementById("frm_partsearch") ? "not_found" : "page_changed" };
  const text = (row, name) => (row.querySelector(name) || {}).textContent;
  // The side cart repeats a part as a listing of its own, without the in-cart field: only the search results count.
  const same = listings().filter(
    (row) => row.querySelector('[id^="listingoptkeytoqtyincart"]') && key(text(row, ".listing-final-manufacturer")) === key(args.brand) && key(text(row, ".listing-final-partnumber")) === key(args.partNumber),
  );
  if (same.length !== 1) return { status: same.length ? "page_changed" : "not_found" };
  const index = (/\[(\d+)\]/.exec(same[0].id) || [])[1];
  const field = (name) => document.getElementById(`${name}[${index}]`);
  // How many of this listing the cart holds: RockAuto keeps it, per option, in a hidden field of the listing.
  const inCart = () => {
    try {
      return Object.values(JSON.parse(field("listingoptkeytoqtyincart").value)).reduce((sum, n) => sum + (Number(n) || 0), 0);
    } catch {
      return null;
    }
  };
  const qty = field("raquantity");
  const add = field("addpart");
  if (!qty || !add) return { status: "no_stock" };
  const before = inCart();
  if (before === null) return { status: "page_changed" };
  const choice = same[0].querySelector('select[id^="optionchoice"]');
  const option = choice && choice.selectedOptions[0] ? choice.selectedOptions[0].text.replace(/\s*\^$/, "").trim().slice(0, 120) : "";
  // Already there: adding again could buy it twice.
  if (before > 0) return { status: "already", inCart: before, option };
  qty.value = String(args.qty);
  for (const type of ["input", "change"]) qty.dispatchEvent(new Event(type, { bubbles: true }));
  add.click();
  const now = await waitFor(() => inCart() || null, 20000);
  if (!now) return { status: "not_added", option };
  await sleep(1500);
  return { status: "ok", inCart: now, option };
}

let rockautoCartQueue = Promise.resolve();

function rockautoCartAdd(args) {
  const run = rockautoCartQueue.then(() => rockautoCartAddNow(args));
  rockautoCartQueue = run.catch(() => undefined);
  return run;
}

/** Adds one listing to the shop's RockAuto cart. Never places an order. */
async function rockautoCartAddNow(args) {
  const part = typeof args.partNumber === "string" ? args.partNumber.trim() : "";
  const brand = typeof args.brand === "string" ? args.brand.trim() : "";
  const qty = positiveInt(args.qty);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._\/-]{1,39}$/.test(part) || !brand || brand.length > 60 || !qty || qty > 20) throw new BridgeError("bad_request", "bad cart request");
  const tab = await chrome.tabs.create({ url: `https://www.rockauto.com/en/partsearch/?partnum=${encodeURIComponent(part)}`, active: false });
  try {
    try {
      await waitForLoad(tab.id);
      const [run] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: rockautoAddToCart, args: [{ partNumber: part, brand, qty }] });
      const result = run && run.result;
      if (!result) throw new Error("no answer from the RockAuto page");
      return result;
    } catch (error) {
      throw new BridgeError("rockauto_error", String((error && error.message) || "").slice(0, 160));
    }
  } finally {
    try {
      await chrome.tabs.remove(tab.id);
    } catch {
      // The tab is already gone.
    }
  }
}

// ------------------------------------------------------------------ labor times (ALLDATA Repair), read-only

const REPAIR = "/ADAG/repair/ADConnect/v5/carids/";
const HAL = "application/hal+json";
/** ALLDATA's information type "Parts and Labor". */
const PARTS_AND_LABOR = 189;

async function repairGet(path, what) {
  return ok(await request("GET", path, null, "application/json", HAL), what);
}

/** The labor tree as a flat list: each timed operation with the headings above it. */
function laborRows(node, path, optional, out) {
  const name = typeof node.name === "string" ? node.name.trim() : "";
  const extra = optional || /^note/i.test(name);
  const next = name && !/^note/i.test(name) ? [...path, name] : path;
  const hours = Number(node.labor && node.labor.standardtime);
  if (hours > 0 && out.length < 80) out.push({ name: next.join(" / "), hours, warrantyHours: Number(node.labor.warrantytime) || 0, addOn: extra });
  for (const child of node.qualifiers || []) laborRows(child, next, extra, out);
}

const words = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean).map((w) => w.replace(/s$/, ""));

/** VIN + part name → the car's Parts and Labor entries, and the labor times of the one asked for. GET requests only. */
async function laborTimes(args) {
  const vin = typeof args.vin === "string" ? args.vin.toUpperCase() : "";
  const query = typeof args.query === "string" ? args.query.slice(0, 60) : "";
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin) || !words(query).length) throw new BridgeError("bad_request", "bad labor request");
  const found = ok(await request("GET", `/ADAG/car-lookup/v3/vins/${vin}?has-repair-data=true`), "vehicle lookup");
  const cars = (found.results || []).map((c) => ({ carId: c.carid, description: String(c.description || "").slice(0, 120) })).filter((c) => positiveInt(c.carId));
  if (!cars.length) return { status: "no_vehicle" };
  const car = cars.length === 1 ? cars[0] : cars.find((c) => c.carId === args.carId);
  if (!car) return { status: "need_car", cars: cars.slice(0, 8) };
  const base = `${REPAIR}${car.carId}`;
  const list = await repairGet(`${base}/search/*/show_itypes/${PARTS_AND_LABOR}`, "parts and labor list");
  const want = words(query);
  const all = (((list._embedded || {}).data || {}).results || []).flatMap((r) => {
    const id = /\/components\/(\d+)\//.exec((((r._links || {}).self || {}).href) || "");
    const name = String(r.display || "").replace(/\s*Parts and Labor\s*$/i, "").trim();
    const has = words(name);
    const hits = want.filter((w) => has.includes(w)).length;
    return id && hits ? [{ id: Number(id[1]), name: name.slice(0, 80), score: hits / want.length + hits / has.length }] : [];
  });
  const components = all.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 8).map(({ id, name }) => ({ id, name }));
  // The one asked for, or the only one whose name is exactly what was typed.
  const chosen = positiveInt(args.componentId) || (all[0] && all[0].score === 2 ? all[0].id : null);
  if (!chosen) return { status: "ok", vehicle: car.description, carId: car.carId, components, operations: null };
  const article = await repairGet(`${base}/components/${chosen}/itypes/${PARTS_AND_LABOR}/?flatten=true`, "labor times");
  const tree = (((article._embedded || {}).data || {}).partsAndLabor || {}).labors;
  const operations = [];
  for (const operation of (tree && tree.operations) || []) laborRows({ name: operation.operation, qualifiers: operation.qualifiers }, [], false, operations);
  return { status: "ok", vehicle: car.description, carId: car.carId, componentId: chosen, components, operations };
}

// ------------------------------------------------------------------ plate search (ALLDATA Repair), read-only

/** Plate + province → VIN and car, the same request as the Plate tab of ALLDATA's "Select Vehicle". */
async function plateLookup(args) {
  const plate = typeof args.plate === "string" ? args.plate.toUpperCase() : "";
  const province = typeof args.province === "string" ? args.province : "";
  if (!/^[A-Z0-9]{2,8}$/.test(plate) || !/^[A-Z]{2}$/.test(province)) throw new BridgeError("bad_request", "bad plate request");
  // The trailing space is how ALLDATA's own page sends it.
  const answer = await request("GET", `/ADAG/car-lookup/v3/licenseplate?licensePlate=${plate}%20&state=${province}`);
  if (answer.status === 404) return { status: "not_found" };
  const json = ok(answer, "plate lookup") || {};
  const data = json.alldataVehicles || json;
  const cars = Array.isArray(data.results) ? data.results : [];
  const raw = String(data.vin || json.vin || "").toUpperCase();
  const vin = /^[A-HJ-NPR-Z0-9]{17}$/.test(raw) ? raw : "";
  // Several engines under one plate: the VIN settles it, so no one description is guessed.
  const description = cars.length === 1 ? String(cars[0].description || "").slice(0, 200) : "";
  return vin || description ? { status: "ok", vin, description } : { status: "not_found" };
}

const OPS = { plateLookup, laborTimes, status, searchDocuments, searchCustomers, createEstimate, createDraft, readDocument, readTaxSettings, saveDocument, convertDocument, openPdf, westcanSearch, cartAdd, rockautoSearch, rockautoCartAdd };
