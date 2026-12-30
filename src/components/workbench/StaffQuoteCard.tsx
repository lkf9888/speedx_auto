"use client";

import { useState, type ReactNode } from "react";
import { SendWindow, type Recipient } from "./SendWindow";
import { bridgeErrorText, callAlldata, CART_URLS, ROCKAUTO_CART_URL, type CartAddResult, type CartSupplier, type RockAutoCartResult } from "@/lib/workbench/alldata-bridge";
import { optionLinks, orderLine, type ProductLink } from "@/lib/workbench/links";
import { t } from "@/lib/workbench/lang";
import { finalCustomerText, priceOption, withFinalPrices } from "@/lib/workbench/final-price";
import { staffName } from "@/lib/workbench/conversation-types";
import { atTier, describePricing, extraPctOf, laborWithExtra, noFriendPrice, TIER_LABEL, tierLabor, tierMarkup, type CustomPricing, type PriceTier } from "@/lib/workbench/price-tier";
import { supplierLabel, type StaffQuote, type StaffQuoteOption } from "@/lib/workbench/quote";

const usd = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });
const money = (value: number | null) => (value === null ? "—" : usd.format(value));

/** The send window translates its title itself (the email subject is always English). */
const SEND_TITLE = "维修报价"; // i18n-keep

const KIND_LABEL: Record<StaffQuote["kind"], string> = {
  labor: t("工时 + 零件"),
  flat: t("店内一口价"),
  tires: t("新轮胎"),
  team_quote: t("对外不报价"),
};

/** "甲 · 乙" from the server: each piece is looked up on its own. */
const dotted = (text: string) => text.split(" · ").map((part) => t(part)).join(" · ");

/** Buttons that open the part at the supplier or on marketplaces, in a new tab. */
function ProductLinks({ links }: { links: ProductLink[] }) {
  const [copied, setCopied] = useState("");
  if (links.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {links.map((link) => (
        <a
          key={link.label}
          href={link.url}
          target="_blank"
          rel="noopener noreferrer"
          title={link.copy ? t("复制零件号 {code}，再打开 {site} 粘贴搜索", { code: link.copy, site: t(link.label) }) : t("在 {site} 打开", { site: t(link.label) })}
          onClick={() => {
            if (!link.copy) return;
            void navigator.clipboard?.writeText(link.copy).then(
              () => setCopied(link.copy!),
              () => setCopied(""),
            );
          }}
          className="rounded-full border border-ink-200 px-2 py-0.5 text-[11px] font-medium text-ink-600 hover:border-brand-400 hover:text-brand-700"
        >
          {t(link.label)} ↗
        </a>
      ))}
      {copied && <span className="text-[11px] text-emerald-700">{t("已复制 {code}，在 speedDIAL 搜索框粘贴", { code: copied })}</span>}
    </div>
  );
}

/** Copies the one-line order for this part (supplier, car, part number, quantity, cost) for staff to paste where they order. */
function CopyOrder({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  return (
    <div className="mt-1 flex items-center gap-1">
      <button
        type="button"
        data-testid="copy-order"
        onClick={() => void navigator.clipboard.writeText(text).then(() => setState("done"), () => setState("failed"))}
        className="rounded-full border border-ink-200 px-2 py-0.5 text-[11px] font-medium text-ink-600 hover:border-brand-400 hover:text-brand-700"
      >
        {t("复制订货信息")}
      </button>
      {state === "done" && <span className="text-[11px] text-emerald-700">{t("已复制（内部，含进价）")}</span>}
      {state === "failed" && <span className="text-[11px] text-amber-700">{t("浏览器不让复制，请手动选择")}</span>}
    </div>
  );
}

const CART_NOTE: Record<Exclude<CartAddResult["status"], "ok">, string> = {
  not_signed_in: t("这台电脑的 Chrome 没登录这家的 Nexpart，请先登录再试。"),
  not_found: t("这家的 Nexpart 里搜不到这个零件号，没有加进购物车。"),
  not_added: t("点了加购物车，但购物车数量没有增加，没有加成功。请到 Nexpart 里看一眼。"),
  page_changed: t("Nexpart 页面和预期不一样（可能改版了），没有加进购物车。"),
  bad_request: t("零件号或数量不合规，没有加进购物车。"),
};

/**
 * One click into a seller's cart (Kevin, 2026-11-16): staff confirm the part and quantity, the part goes into the
 * seller's shopping cart, and staff place the order themselves there. Never an order.
 */
function CartButton({
  name,
  summary,
  run,
  link,
  slow,
}: {
  name: string;
  summary: string;
  run: () => Promise<{ ok: true; message: string; href?: string } | { ok: false; message: string }>;
  link: { href: string; label: string };
  slow: string;
}) {
  const [step, setStep] = useState<"idle" | "confirm" | "adding" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [href, setHref] = useState(link.href);

  async function add() {
    setStep("adding");
    const result = await run();
    setMessage(result.message);
    if (result.ok && result.href) setHref(result.href);
    setStep(result.ok ? "done" : "error");
  }

  return (
    <div className="mt-1" data-testid="add-to-cart">
      {step === "idle" && (
        <button type="button" onClick={() => setStep("confirm")} className="rounded-full border border-amber-600 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-50">
          {t("加进 {name} 购物车", { name })}
        </button>
      )}
      {step === "confirm" && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-900">
          <p>
            {t("加进 {name} 购物车？{summary}。只加购物车，", { name, summary })}
            <b>{t("不会下单")}</b>
            {t("。")}
          </p>
          <div className="mt-1 flex gap-2">
            <button type="button" data-testid="cart-confirm" onClick={() => void add()} className="rounded bg-amber-700 px-2 py-0.5 font-semibold text-white hover:bg-amber-800">
              {t("确认加入")}
            </button>
            <button type="button" onClick={() => setStep("idle")} className="rounded border border-amber-400 px-2 py-0.5">
              {t("取消")}
            </button>
          </div>
        </div>
      )}
      {step === "adding" && <p className="text-[11px] text-ink-600">{t("正在加进 {name} 购物车…{slow}", { name, slow })}</p>}
      {step === "done" && (
        <p data-testid="cart-done" className="text-[11px] text-emerald-800">
          {message}{" "}
          <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
            {link.label} ↗
          </a>
        </p>
      )}
      {step === "error" && (
        <p role="alert" className="text-[11px] text-amber-800">
          {message}{" "}
          <a href={link.href} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
            {t("先打开 {name} 购物车看一眼 ↗", { name })}
          </a>{" "}
          {t("（确认没加上再重试，免得加两遍）")}{" "}
          <button type="button" className="underline" onClick={() => setStep("confirm")}>
            {t("再试一次")}
          </button>
        </p>
      )}
    </div>
  );
}

const WORLDPAC_CART_NOTE: Record<string, string> = {
  part_not_found: t("WorldPac 现在查不到这个零件（可能刚卖完或下架了），没有加进购物车。"),
  not_enough_stock: t("WorldPac 现在的库存不够这个数量，没有加进购物车。"),
  just_added: t("这个零件两分钟内刚加过，请先到 speedDIAL 购物车看一眼，免得加两遍。"),
  failed: t("speedDIAL 没有接受这次加购物车，或加完后读回来对不上。请到 speedDIAL 购物车看一眼再决定要不要重试。"),
  bad_request: t("零件、数量或车型不完整，没有加进购物车。"),
  unauthorized: t("登录已失效，请刷新 Fixdesk 重新登录。"),
  upstream: t("speedDIAL 暂时没有回应，请稍后再试。"),
};

export const nexpartCart = (supplier: CartSupplier, name: string, option: Pick<StaffQuoteOption, "brand" | "label" | "partNumber" | "quantity">, total: number | null) => (
  <CartButton
    name={name}
    summary={`${[option.brand, t(option.label)].filter(Boolean).join(" ")} #${option.partNumber} × ${option.quantity}${total !== null ? t("，进价 ${cost}", { cost: total.toFixed(2) }) : ""}`}
    link={{ href: CART_URLS[supplier], label: t("打开 {name} 购物车", { name }) }}
    slow={t("（会在后台打开一个标签页，几秒钟）")}
    run={async () => {
      try {
        const result = await callAlldata("cartAdd", { supplier, partNumber: option.partNumber, qty: option.quantity }, 60_000);
        if (result.status === "ok") return { ok: true as const, message: t("已加进 {name} 购物车（现在购物车里 {n} 件）。去购物车核对，由你自己下单。", { name, n: result.cartAfter }) };
        return { ok: false as const, message: CART_NOTE[result.status] };
      } catch (error) {
        // An extension older than 1.2.0 doesn't know this request.
        const old = error instanceof Error && error.name === "BridgeError" && /unknown operation/i.test(error.message);
        return { ok: false as const, message: old ? t("这台电脑的 FIXDESK 扩展版本太旧，请更新到 1.2.0（见扩展的 README），再试。") : t(bridgeErrorText(error)) };
      }
    }}
  />
);

const ROCKAUTO_NOTE: Record<Exclude<RockAutoCartResult["status"], "ok" | "already">, string> = {
  not_found: t("RockAuto 现在搜不到这个品牌的这个零件号，没有加进购物车。"),
  no_stock: t("RockAuto 这一项现在没货，没有加进购物车。"),
  not_added: t("点了 Add to Cart，但购物车里没看到，没有确认加成功。请到 RockAuto 购物车看一眼。"),
  page_changed: t("RockAuto 页面和预期不一样（可能改版了），没有加进购物车。"),
  bad_request: t("零件号或数量不合规，没有加进购物车。"),
};

/** One RockAuto listing into the shop's RockAuto cart, from this Chrome. Staff check out and pay on RockAuto themselves. */
export function RockAutoCartButton({ brand, partNumber, qty, price }: { brand: string; partNumber: string; qty: number; price: number | null }) {
  return (
    <CartButton
      name="RockAuto"
      summary={`${brand} #${partNumber} × ${qty}${price !== null ? t("，单价 CAD${price}（不含运费）", { price: price.toFixed(2) }) : ""}`}
      link={{ href: ROCKAUTO_CART_URL, label: t("打开 RockAuto 购物车结账") }}
      slow={t("（会在后台打开一个标签页，几秒钟）")}
      run={async () => {
        try {
          const result = await callAlldata("rockautoCartAdd", { brand, partNumber, qty }, 60_000);
          const variant = result.option ? t("版本：{option}。", { option: result.option }) : "";
          if (result.status === "ok") {
            const short = result.inCart < qty ? t("要 {qty} 件，RockAuto 只加了 {n} 件。", { qty, n: result.inCart }) : t("现在购物车里这项 {n} 件。", { n: result.inCart });
            return { ok: true as const, message: t("已加进 RockAuto 购物车。{short}{variant}运费和付款在购物车里核对，由你自己下单。", { short, variant }) };
          }
          if (result.status === "already") return { ok: true as const, message: t("购物车里这个品牌和零件号已经有 {n} 件（可能是另一个版本），没有再加。请到购物车核对。{variant}", { n: result.inCart, variant }) };
          return { ok: false as const, message: ROCKAUTO_NOTE[result.status] };
        } catch (error) {
          const old = error instanceof Error && error.name === "BridgeError" && /unknown operation/i.test(error.message);
          return { ok: false as const, message: old ? t("这台电脑的 FIXDESK 扩展版本太旧，请更新到 1.5.0（见扩展的 README），再试。") : t(bridgeErrorText(error)) };
        }
      }}
    />
  );
}

/** Where WorldPac's own cart order opens in speedDIAL. */
const worldpacCartHref = (orderNumber: string) => `https://speeddial.worldpac.com/#/order/${encodeURIComponent(orderNumber)}`;

function AddToCart({ quote, option, vehicleKey }: { quote: StaffQuote; option: StaffQuoteOption; vehicleKey?: string }) {
  if (!option.partNumber || option.outOfStock) return null;
  const total = option.unitCost === null ? null : Math.round(option.unitCost * option.quantity * 100) / 100;
  if (option.source === "rockauto") return <RockAutoCartButton brand={option.brand} partNumber={option.partNumber} qty={option.quantity} price={option.unitCost} />;
  if (option.source === "westcan" || option.source === "lordco") {
    // A left + right set carries two part numbers: one cart line can't be made from it.
    if (/\+/.test(option.partNumber)) return null;
    return nexpartCart(option.source, option.source === "westcan" ? "Westcan" : "Lordco", option, total);
  }
  // WorldPac: the server puts it into the shop's speedDIAL cart. A left + right set is two lines.
  const category = String(option.fields?.categoryCode ?? "");
  if (quote.supplier !== "worldpac" || option.source || !vehicleKey || !/^[A-Za-z0-9]{2,12}$/.test(category)) return null;
  const parts = option.partNumber.split(/\s*\+\s*/).filter(Boolean);
  if (parts.length === 0 || parts.length > 4) return null;
  return (
    <CartButton
      name="WorldPac"
      summary={`${[option.brand, t(option.label)].filter(Boolean).join(" ")} #${parts.join(" + ")} × ${option.quantity}${total !== null ? t("，进价 ${cost}", { cost: total.toFixed(2) }) : ""}`}
      link={{ href: "https://speeddial.worldpac.com/", label: t("打开 speedDIAL") }}
      slow={t("（几秒钟）")}
      run={async () => {
        try {
          const response = await fetch("/api/workbench/cart/worldpac", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ vehicleKey, categoryCode: category, items: parts.map((partNumber) => ({ partNumber, qty: option.quantity, ...(option.brand ? { brand: option.brand } : {}) })) }),
          });
          const data = (await response.json().catch(() => null)) as { orderNumber?: string; error?: string; created?: boolean } | null;
          if (response.ok && data?.orderNumber) {
            return { ok: true as const, message: t("已加进 WorldPac 购物车（speedDIAL 订单 {order}，{cart}）。去 speedDIAL 核对，由你自己提交订单。", { order: data.orderNumber, cart: data.created ? t("新建的购物车") : t("加进了已有的购物车") }), href: worldpacCartHref(data.orderNumber) };
          }
          return { ok: false as const, message: WORLDPAC_CART_NOTE[data?.error ?? "failed"] ?? WORLDPAC_CART_NOTE.failed };
        } catch {
          return { ok: false as const, message: WORLDPAC_CART_NOTE.upstream };
        }
      }}
    />
  );
}

type Totals = Record<string, number> | null;

/** Markup in dollars on a row as shown (its total may be a final price). */
function rowMarkup(quote: StaffQuote, row: StaffQuoteOption, tier: PriceTier, custom?: CustomPricing | null): number | null {
  // The row is already at the chosen price, so its customer total is the total for every tier.
  if (quote.kind === "labor") {
    if (row.unitCost === null || row.costTotal === null) return null;
    return Math.round((row.customerTotal - (tierLabor(quote, tier, custom) ?? 0) - row.costTotal) * 100) / 100;
  }
  return tierMarkup(quote, { ...row, referralTotal: row.customerTotal, friendTotal: row.customerTotal }, tier === "custom" || tier === "cost" ? "retail" : tier, null);
}

/**
 * One staff quote at the conversation's chosen price (Kevin, 2026-11-14): only
 * options in stock, with cost and markup in dollars, and a customer-safe text
 * and PDF. Staff can change the customer prices after bargaining ("改价"); the
 * agreed prices are saved for everyone and used for the text and the PDF.
 */
/** Where the Westcan check stands: running, failed here, or what it found. */
function WestcanLine({ quote, error, onRetry }: { quote: StaffQuote; error?: string; onRetry?: () => void }) {
  const checked = quote.westcan?.checked;
  if (checked) {
    return (
      <p data-testid="westcan-status" className="px-4 pt-2 text-xs text-ink-600">
        {checked.found > 0 && !checked.note ? t("已查 Westcan：{n} 个可用零件，已按拿货价 × 1.3 加进报价。", { n: checked.found }) : t("已查 Westcan：{note}", { note: checked.note != null ? t(checked.note) : t("没有可用零件。") })}
      </p>
    );
  }
  if (error) {
    return (
      <p data-testid="westcan-status" className="flex flex-wrap items-center gap-2 px-4 pt-2 text-xs text-amber-800">
        <span>{t("WorldPac 本地没货，没查成 Westcan：{error}", { error: t(error) })}</span>
        {onRetry && (
          <button type="button" onClick={onRetry} className="rounded-full border border-amber-700 px-2 py-0.5 font-semibold hover:bg-amber-50">
            {t("重试 Westcan")}
          </button>
        )}
      </p>
    );
  }
  // Read-only views (share links) don't run the check.
  if (!onRetry) return null;
  return (
    <p data-testid="westcan-status" className="px-4 pt-2 text-xs text-sky-800">
      {t("WorldPac 本地没货，正在用这台电脑的 Chrome 查 Westcan…")}
    </p>
  );
}

/** Where the RockAuto check stands: read in this Chrome (the server is blocked), failed here, or what it found. */
function RockAutoLine({ quote, error, onRetry }: { quote: StaffQuote; error?: string; onRetry?: () => void }) {
  const r = quote.rockauto;
  if (!r) return null;
  if (!r.pending) {
    const text = r.found > 0 ? t("已查 RockAuto：{n} 个有价格的零件，已按（价格 + 运费估算）× 1.3 加进报价，运费是估的，下单时核对。", { n: r.found }) : r.note != null ? t(r.note) : t("RockAuto 上没有可用零件。");
    return (
      <p data-testid="rockauto-status" className="px-4 pt-2 text-xs text-ink-600">
        {text}
      </p>
    );
  }
  if (error) {
    return (
      <p data-testid="rockauto-status" className="flex flex-wrap items-center gap-2 px-4 pt-2 text-xs text-amber-800">
        <span>{t("没查成 RockAuto：{error}", { error: t(error) })}</span>
        {onRetry && (
          <button type="button" onClick={onRetry} className="rounded-full border border-amber-700 px-2 py-0.5 font-semibold hover:bg-amber-50">
            {t("重试 RockAuto")}
          </button>
        )}
      </p>
    );
  }
  if (!onRetry) return null;
  return (
    <p data-testid="rockauto-status" className="px-4 pt-2 text-xs text-sky-800">
      {t("本地都没货，服务器读不了 RockAuto，正在用这台电脑的浏览器查（会在后台开一个标签页，几秒钟）…")}
    </p>
  );
}

export function StaffQuoteCard({
  quote: stored,
  onSaveFinal,
  tier = "retail",
  custom,
  westcanError,
  onRetryWestcan,
  rockautoError,
  onRetryRockAuto,
  vehicleKey,
  inSheet = false,
  readOnly = false,
  to,
  orderButton,
}: {
  quote: StaffQuote;
  /** Under a combined sheet: the sheet sends and downloads, so the card shows detail and price editing only. */
  inSheet?: boolean;
  /** The shared read-only page. */
  readOnly?: boolean;
  /** Who the quote goes to, when the chat is a website customer's. */
  to?: Recipient;
  /** 转成工单 for a reply with just this card; told the one ticked option, if only one is. */
  orderButton?: (prefer?: string) => ReactNode;
  /** The conversation's car, so a WorldPac part can be put into the speedDIAL cart. */
  vehicleKey?: string;
  onSaveFinal?: (totals: Totals) => Promise<boolean>;
  /** Why the Westcan check couldn't run on this computer. */
  westcanError?: string;
  onRetryWestcan?: () => void;
  /** Why the RockAuto check couldn't run in this Chrome. */
  rockautoError?: string;
  onRetryRockAuto?: () => void;
  /** The conversation's price; the card shows only that one. */
  tier?: PriceTier;
  /** The slider positions when tier is "custom". */
  custom?: CustomPricing | null;
}) {
  // Every total at the chosen price; agreed (final) prices still win.
  const quote = atTier(stored, tier, custom);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  const [raw, setRaw] = useState(false);
  /** Options left out of the customer text (unticked); out-of-stock ones start unticked so they aren't copied by accident. */
  const [left, setLeft] = useState<Set<number>>(() => new Set(quote.options.flatMap((o, i) => (o.outOfStock ? [i] : []))));
  /** Price inputs while editing, by option index. */
  const [editing, setEditing] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [image, setImage] = useState<"idle" | "making" | "failed">("idle");
  const [pdf, setPdf] = useState<{ state: "idle" | "making" | "failed" } | { state: "ready"; file: File }>({ state: "idle" });

  const priced = withFinalPrices(quote);
  const draftTotal = (i: number) => {
    const value = editing?.[String(i)];
    const n = value === undefined || value.trim() === "" ? NaN : Number(value);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  // While editing, the row shows what the typed price would give.
  const rows = editing ? quote.options.map((o, i) => priceOption(quote, o, draftTotal(i))) : priced.options;
  /** Out-of-stock options are left off the card entirely. */
  const visible = quote.options.flatMap((o, i) => (o.outOfStock ? [] : [i]));
  const chosen = priced.options.filter((_, i) => !left.has(i));
  const textForCustomer = finalCustomerText(quote, (i) => !left.has(i));

  function startEditing() {
    setNotice("");
    setEditing(Object.fromEntries(priced.options.map((o, i) => [String(i), o.customerTotal.toFixed(2)])));
  }

  async function saveFinal(totals: Totals) {
    if (!onSaveFinal) return;
    setSaving(true);
    setNotice("");
    const ok = await onSaveFinal(totals).catch(() => false);
    setSaving(false);
    if (ok) {
      setEditing(null);
      setPdf({ state: "idle" });
      setNotice(totals ? t("最终价已保存，复制和 PDF 都按最终价") : t("已恢复 AI 报价"));
    } else {
      setNotice(t("保存失败，请稍后再试"));
    }
  }

  function saveEdits() {
    const totals: Record<string, number> = {};
    for (const i of visible) {
      const value = draftTotal(i);
      if (value === undefined) {
        setNotice(t("每个价格都要填一个数字"));
        return;
      }
      const cents = Math.round(value * 100) / 100;
      // Only the prices staff changed become final, so the others still follow the conversation's price.
      const before = stored.final?.totals[String(i)];
      if (before !== undefined || cents !== Math.round(priced.options[i].customerTotal * 100) / 100) totals[String(i)] = cents;
    }
    if (Object.keys(totals).length === 0) {
      setEditing(null);
      setNotice(t("价格没有改动"));
      return;
    }
    void saveFinal(totals);
  }

  /** Labor at the list rate, and what this price charges, for the estimate's discount line. */
  // An agreed final price replaces the total, so the labor split no longer applies.
  const pdfLabor = stored.labor && chosen.every((o) => o.originalTotal == null) ? { ...laborWithExtra(stored.labor, custom), charged: tierLabor(stored, tier, custom) ?? stored.labor.walkIn } : null;

  async function makeImage() {
    setImage("making");
    try {
      const { downloadFile, quoteImage } = await import("@/lib/workbench/quote-pdf");
      downloadFile(await quoteImage({ ...priced, options: chosen }, new Date(), undefined, pdfLabor));
      setImage("idle");
    } catch {
      setImage("failed");
    }
  }

  async function makePdf() {
    setPdf({ state: "making" });
    try {
      const { downloadFile, quotePdf } = await import("@/lib/workbench/quote-pdf");
      const file = await quotePdf({ ...priced, options: chosen }, new Date(), undefined, pdfLabor);
      downloadFile(file);
      setPdf({ state: "ready", file });
    } catch {
      setPdf({ state: "failed" });
    }
  }

  async function sharePdf(file: File) {
    try {
      await navigator.share({ files: [file], title: `SPEEDX AUTO ${quote.id}` });
    } catch {
      // Cancelled, or the browser can't share files: the PDF was already downloaded.
    }
  }
  const canShare = pdf.state === "ready" && typeof navigator !== "undefined" && typeof navigator.canShare === "function" && navigator.canShare({ files: [pdf.file] });

  async function copyForCustomer() {
    try {
      await navigator.clipboard.writeText(textForCustomer);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  }

  const showCost = quote.kind === "labor" || quote.kind === "tires";
  const labor = tierLabor(stored, tier, custom);

  return (
    <article data-testid="staff-quote" className="rounded-xl border border-ink-200 bg-white text-sm shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-ink-100 px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{KIND_LABEL[quote.kind]}</p>
          <h3 className="mt-0.5 text-base font-semibold text-ink-900">
            {dotted(quote.service)}
            {quote.position ? ` · ${dotted(quote.position)}` : ""}
          </h3>
          <p className="text-xs text-ink-500">{quote.vehicle}</p>
          {showCost && (
            <p data-testid="quote-tier" className="mt-1 inline-block rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
              {t("按{tier}", { tier: t(TIER_LABEL[tier]) })}
              {tier === "custom" && custom ? t("（{detail}）", { detail: t(describePricing(custom)) }) : extraPctOf(custom) > 0 ? t("（工时加时 {n}%）", { n: extraPctOf(custom) }) : ""}
            </p>
          )}
          {quote.final && (
            <p data-testid="final-badge" className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
              {t("最终价 · {name} 修改", { name: t(staffName(quote.final.by)) })}
            </p>
          )}
        </div>
        <span className="shrink-0 font-mono text-xs text-ink-400">{quote.id}</span>
      </header>

      {quote.labor && labor !== null && (
        <p data-testid="labor-line" className="border-b border-ink-100 px-4 py-2 text-ink-700">
          {t("工时")}{" "}<b className="tabular-nums">{laborWithExtra(quote.labor, custom).hours} h</b> × {money(laborWithExtra(quote.labor, custom).hours > 0 ? Math.round((labor / laborWithExtra(quote.labor, custom).hours) * 100) / 100 : quote.labor.rate)} ={" "}
          <b className="tabular-nums">{money(labor)}</b>
        </p>
      )}

      {quote.westcan && <WestcanLine quote={quote} error={westcanError} onRetry={onRetryWestcan} />}
      {quote.rockauto && <RockAutoLine quote={quote} error={rockautoError} onRetry={onRetryRockAuto} />}
      {quote.used && !quote.options.some((o) => o.source === "used") && (
        <div data-testid="used-search" className="px-4 pt-2 text-xs text-violet-900">
          <p className="font-semibold">{t("二手件：{part}。先去这些地方查，查到后告诉助手拆车场、价格、运费和卖家说的质保。", { part: quote.used.part })}</p>
          <ProductLinks links={quote.used.links} />
        </div>
      )}

      {quote.options.length > 0 && visible.length === 0 && (
        <p data-testid="no-stock" className="px-4 py-3 text-amber-800">
          {quote.supplier === "worldpac" ? t("WorldPac 本地仓库没有现货，") : t("没有现货，")}
          {t("这张卡不列价格。")}
          {quote.westcan?.checked ? t("Westcan 也没有，") : ""}
          {t("可以打电话问别的供货商。")}
        </p>
      )}

      {visible.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left tabular-nums md:min-w-[440px] max-md:block">
            <thead className="bg-ink-50 text-xs text-ink-500 max-md:hidden">
              <tr>
                <th className="px-3 py-2 font-medium">{t("选项")}</th>
                <th className="px-3 py-2 font-medium">{t("数量")}</th>
                {showCost && <th className="px-3 py-2 text-right font-medium text-amber-800">{quote.kind === "tires" ? t("采购价 / 条") : t("采购价")}</th>}
                <th className="px-3 py-2 text-right font-medium text-emerald-800">{quote.kind === "tires" ? t("每条（含安装）") : quote.kind === "labor" ? t("零件卖价") : t("单价")}</th>
                {quote.kind === "labor" && labor !== null && <th className="px-3 py-2 text-right font-medium text-emerald-800">{t("安装工时价")}</th>}
                {showCost && <th className="px-3 py-2 text-right font-medium">{quote.kind === "tires" ? t("加价（合计）") : t("加价")}</th>}
                <th className="px-3 py-2 text-right font-medium">{quote.kind === "labor" && quote.labor ? t("{tier}（零件+工时）", { tier: t(TIER_LABEL[tier]) }) : showCost ? t(TIER_LABEL[tier]) : t("客户总价")}</th>
              </tr>
            </thead>
            <tbody className="max-md:block">
              {rows.map((o, i) => {
                if (quote.options[i].outOfStock) return null;
                const markup = rowMarkup(quote, o, tier, custom);
                const partsSell = quote.kind === "labor" ? Math.round((o.customerTotal - (labor ?? 0)) * 100) / 100 : o.unitPrice;
                return (
                <tr key={`${o.label}-${i}`} className="border-t border-ink-100 align-top max-md:mx-2 max-md:my-2 max-md:block max-md:rounded-lg max-md:border max-md:px-3 max-md:py-2">
                  <td className="px-3 py-2 max-md:block max-md:px-0">
                    {visible.length > 1 && !inSheet && (
                      <label className="mb-1 flex items-center gap-1.5 text-[11px] text-ink-500">
                        <input
                          type="checkbox"
                          checked={!left.has(i)}
                          onChange={() =>
                            setLeft((current) => {
                              const next = new Set(current);
                              if (next.has(i)) next.delete(i);
                              else next.add(i);
                              return next;
                            })
                          }
                          aria-label={t("复制给客人时包含 {item}", { item: `${[o.brand, t(o.label)].filter(Boolean).join(" ")}${o.partNumber ? ` #${o.partNumber}` : ""}` })}
                        />
                        {t("给客人")}
                      </label>
                    )}
                    <div className="font-medium text-ink-900">{[o.brand, t(o.label)].filter(Boolean).join(" ")}</div>
                    {o.partNumber && <div className="font-mono text-xs text-ink-500">#{o.partNumber}</div>}
                    {o.source === "used" && (
                      <div data-testid="used-badge" className="mt-0.5 mr-1 inline-block rounded bg-violet-100 px-1.5 py-0.5 text-[11px] font-semibold text-violet-900">
                        {t("二手件")}
                      </div>
                    )}
                    {o.source === "used" && o.stock && (
                      <div data-testid="used-details" className="text-xs text-violet-900">
                        {dotted(o.stock)}
                      </div>
                    )}
                    {(o.source === "westcan" || o.source === "lordco") && (
                      <div data-testid="westcan-badge" className="mt-0.5 mr-1 inline-block rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-900">
                        {o.source === "lordco" ? "Lordco" : "Westcan"}{o.eta ? "" : o.source === "lordco" ? t(" 本店有货") : t(" Richmond 有货")}
                      </div>
                    )}
                    {o.eta && (
                      <div data-testid="eta" className="mt-0.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">
                        {o.source === "used" ? t("二手件到货") : o.source === "rockauto" ? t("RockAuto 邮寄") : o.source ? t("其他分店调货") : t("本地没货，调货")} · {t(o.eta)}
                      </div>
                    )}
                    {supplierLabel(quote, o) && o.source !== "westcan" && o.source !== "lordco" && o.source !== "used" && (
                      <div data-testid="supplier-badge" className="mt-0.5 mr-1 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                        {t("供应商：{name}", { name: t(supplierLabel(quote, o)) })}
                      </div>
                    )}
                    {o.core !== null && <div className="text-xs text-amber-700">{t("核心件押金 {amount}", { amount: money(o.core) })}</div>}
                    <ProductLinks links={optionLinks(quote, o)} />
                    {quote.kind === "labor" && o.partNumber && o.source !== "used" && !o.outOfStock && <CopyOrder text={t(orderLine(quote, o))} />}
                    {quote.kind === "labor" && !readOnly && <AddToCart quote={quote} option={o} vehicleKey={vehicleKey} />}
                  </td>
                  <td data-label={t("数量")} className="px-3 py-2 max-md:flex max-md:items-baseline max-md:justify-between max-md:gap-3 max-md:px-0 max-md:py-1 max-md:before:text-xs max-md:before:font-normal max-md:before:text-ink-500 max-md:before:content-[attr(data-label)]">{o.quantity}</td>
                  {showCost && <td data-testid="cost-cell" data-label={t("采购价")} className="px-3 py-2 max-md:flex max-md:items-baseline max-md:justify-between max-md:gap-3 max-md:px-0 max-md:py-1 max-md:before:text-xs max-md:before:font-normal max-md:before:text-ink-500 max-md:before:content-[attr(data-label)] text-right font-medium text-amber-700">{money(quote.kind === "tires" ? o.unitCost : o.costTotal)}</td>}
                  <td data-testid="sell-cell" data-label={quote.kind === "labor" ? t("零件卖价") : t("单价")} className="px-3 py-2 max-md:flex max-md:items-baseline max-md:justify-between max-md:gap-3 max-md:px-0 max-md:py-1 max-md:before:text-xs max-md:before:font-normal max-md:before:text-ink-500 max-md:before:content-[attr(data-label)] text-right font-medium text-emerald-700">{money(partsSell)}</td>
                  {quote.kind === "labor" && labor !== null && <td data-testid="labor-cell" data-label={t("安装工时价")} className="px-3 py-2 max-md:flex max-md:items-baseline max-md:justify-between max-md:gap-3 max-md:px-0 max-md:py-1 max-md:before:text-xs max-md:before:font-normal max-md:before:text-ink-500 max-md:before:content-[attr(data-label)] text-right font-medium text-emerald-700">{money(labor)}</td>}
                  {showCost && (
                    <td data-testid="surcharge" data-label={t("加价")} className="px-3 py-2 max-md:flex max-md:items-baseline max-md:justify-between max-md:gap-3 max-md:px-0 max-md:py-1 max-md:before:text-xs max-md:before:font-normal max-md:before:text-ink-500 max-md:before:content-[attr(data-label)] text-right text-ink-600">
                      {markup === null ? "—" : `${markup >= 0 ? "+" : "−"}${money(Math.abs(markup))}`}
                    </td>
                  )}
                  <td data-label={quote.kind === "labor" && quote.labor ? t(TIER_LABEL[tier]) : showCost ? t(TIER_LABEL[tier]) : t("客户总价")} className="px-3 py-2 max-md:flex max-md:items-baseline max-md:justify-between max-md:gap-3 max-md:px-0 max-md:py-1 max-md:before:text-xs max-md:before:font-normal max-md:before:text-ink-500 max-md:before:content-[attr(data-label)] text-right font-semibold text-ink-900">
                    <div className="max-md:text-right">
                    {editing ? (
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        inputMode="decimal"
                        value={editing[String(i)] ?? ""}
                        onChange={(e) => setEditing((current) => ({ ...(current ?? {}), [String(i)]: e.target.value }))}
                        aria-label={t("最终价 {item}", { item: [o.brand, t(o.label)].filter(Boolean).join(" ") })}
                        className="w-28 rounded-md border border-ink-300 px-2 py-1 text-right font-semibold focus:border-brand-500 focus:outline-none"
                      />
                    ) : (
                      money(o.customerTotal)
                    )}
                    {o.originalTotal !== null && <div className="text-[11px] font-normal text-ink-400 line-through">{money(o.originalTotal)}</div>}
                    {noFriendPrice(stored.options[i], tier) && <div className="text-[11px] font-normal text-ink-400">{t("没有进价，按「原价+8折人工」")}</div>}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {quote.notes.length > 0 && (
        <ul className="space-y-1 border-t border-ink-100 px-4 py-3 text-xs leading-5 text-ink-600">
          {quote.notes.map((note) => (
            <li key={note}>• {t(note)}</li>
          ))}
        </ul>
      )}

      <footer className="flex flex-wrap items-center gap-2 border-t border-ink-100 px-4 py-3">
        {editing ? (
          <>
            <button type="button" disabled={saving} onClick={saveEdits} className="rounded-full bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
              {saving ? t("保存中…") : t("保存最终价")}
            </button>
            <button type="button" disabled={saving} onClick={() => setEditing(null)} className="rounded-full border border-ink-200 px-4 py-1.5 text-xs font-medium text-ink-700 hover:bg-ink-50">
              {t("取消")}
            </button>
            {quote.final && (
              <button type="button" disabled={saving} onClick={() => void saveFinal(null)} className="rounded-full border border-ink-200 px-4 py-1.5 text-xs font-medium text-ink-700 hover:bg-ink-50">
                {t("恢复 AI 报价")}
              </button>
            )}
          </>
        ) : (
          <>
            {!inSheet && (
            <>
            <button
              type="button"
              onClick={() => void copyForCustomer()}
              disabled={chosen.length === 0}
              className="rounded-full bg-ink-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-brand-600"
            >
              {chosen.length === visible.length ? t("复制报价给客人") : t("复制报价给客人（{n} 个选项）", { n: chosen.length })}
            </button>
            {!readOnly && <button type="button" onClick={() => setSending(true)} disabled={chosen.length === 0} className="rounded-full border border-ink-900 px-4 py-1.5 text-xs font-semibold text-ink-900 hover:bg-ink-50 disabled:opacity-50">
              {t("✉ 发给客人")}
            </button>}
            {quote.options.length > 0 && (
              <button
                type="button"
                onClick={() => void makePdf()}
                disabled={chosen.length === 0 || pdf.state === "making"}
                className="rounded-full border border-ink-900 px-4 py-1.5 text-xs font-semibold text-ink-900 hover:bg-ink-50 disabled:opacity-50"
              >
                {pdf.state === "making" ? t("正在生成 PDF…") : t("下载 PDF 报价单")}
              </button>
            )}
            {quote.options.length > 0 && (
              <button
                type="button"
                onClick={() => void makeImage()}
                disabled={chosen.length === 0 || image === "making"}
                className="rounded-full border border-ink-900 px-4 py-1.5 text-xs font-semibold text-ink-900 hover:bg-ink-50 disabled:opacity-50"
              >
                {image === "making" ? t("正在生成图片…") : t("下载图片报价单")}
              </button>
            )}
            {image === "failed" && <span className="text-xs text-amber-700">{t("图片生成失败，请再试一次")}</span>}
            {pdf.state === "ready" && canShare && (
              <button type="button" onClick={() => void sharePdf(pdf.file)} className="rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">
                {t("分享 PDF（WhatsApp / 微信）")}
              </button>
            )}
            </>
            )}
            {onSaveFinal && visible.length > 0 && !(stored.westcan && !stored.westcan.checked) && !stored.rockauto?.pending && (
              <button type="button" onClick={startEditing} className="rounded-full border border-amber-400 px-4 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50">
                {t("✎ 改价")}
              </button>
            )}
            {orderButton?.(visible.length > 1 && chosen.length === 1 ? `${stored.id}:${quote.options.findIndex((_, i) => !left.has(i))}` : undefined)}
          </>
        )}
        {notice && <span className="text-xs text-amber-800">{notice}</span>}
        {pdf.state === "ready" && <span className="text-xs text-emerald-700">{t("已下载 {file}", { file: pdf.file.name })}{canShare ? "" : t("，可在 WhatsApp / 微信里作为文件发给客人")}</span>}
        {pdf.state === "failed" && <span className="text-xs text-amber-700">{t("PDF 生成失败，请再试一次")}</span>}
        {copied === "done" && <span className="text-xs text-emerald-700">{t("已复制，可直接粘贴给客人（不含进价）")}</span>}
        {copied === "failed" && <span className="text-xs text-amber-700">{t("浏览器不允许复制，请在下面手动选择文字")}</span>}
        {quote.kind === "labor" && (
          <button
            type="button"
            onClick={() => setRaw((v) => !v)}
            className="rounded-full border border-ink-200 px-4 py-1.5 text-xs font-medium text-ink-700 hover:bg-ink-50"
          >
            {raw ? t("隐藏原始字段") : t("显示 WorldPac 原始字段")}
          </button>
        )}
      </footer>

      {copied === "failed" && (
        <pre className="mx-4 mb-3 whitespace-pre-wrap rounded-lg bg-ink-50 p-3 text-xs">{textForCustomer}</pre>
      )}

      {sending && <SendWindow message={{ title: SEND_TITLE, name: to?.name ?? "", phone: to?.phone ?? "", email: to?.email ?? "", text: textForCustomer }} onClose={() => setSending(false)} />}

      {raw && (
        <div className="space-y-3 border-t border-ink-100 px-4 py-3 text-xs">
          {quote.options.map((o, i) => (
            <div key={`raw-${i}`} className="overflow-x-auto">
              <p className="font-medium text-ink-800">{o.label}</p>
              <p className="mt-1 font-mono text-ink-600">
                {Object.entries(o.prices)
                  .map(([k, v]) => `${k}=${v}`)
                  .join("  ")}
              </p>
              <p className="mt-1 font-mono text-ink-400">
                {Object.entries(o.fields)
                  .map(([k, v]) => `${k}=${v}`)
                  .join("  ")}
              </p>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}
