/**
 * What the shop prints on estimates, invoices and receipts: name, contact,
 * logo and the wording at the foot. Owners edit it under 设置 → 工单设置.
 * Pure and safe for the browser.
 */
import { repairShop } from "@/lib/company";

export interface DocSettings {
  shopName: string;
  addressLine1: string;
  addressLine2: string;
  phone: string;
  email: string;
  /** Empty: the server's SHOP_GST_NUMBER is printed. */
  gstNumber: string;
  thanks: string;
  warranty: string;
  disclaimer: string;
  /** An uploaded PNG or JPEG as a data URL; empty: the SPEEDX logo. */
  logo: string;
}

export const DEFAULT_DOC_SETTINGS: DocSettings = {
  shopName: repairShop.legalName,
  addressLine1: repairShop.addressLine1,
  addressLine2: repairShop.addressLine2,
  phone: repairShop.phone,
  email: repairShop.email,
  gstNumber: "",
  thanks: "Thank you for choosing SpeedX Auto Repair!",
  warranty: "Parts are covered by a 6-month warranty. Services performed are final unless a new issue arises. If you have any concerns, please reach out to us within 30 days of service completion.",
  disclaimer:
    "Disclaimer: We are not responsible for any damages or delays caused by third-party parts, customer-preferred parts, or issues arising from pre-existing vehicle conditions. Our goal is to provide the best service possible, but unforeseen circumstances may arise. We are not liable for any damages that occur to the vehicle while in the shop, including theft or vandalism. Customers are encouraged to remove all valuables from the vehicle before drop-off.",
  logo: "",
};

/** Longest logo kept, as data-URL characters (about 300 KB of image). */
export const MAX_LOGO_CHARS = 420_000;
const LOGO = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const LIMITS: Record<Exclude<keyof DocSettings, "logo">, number> = {
  shopName: 80, addressLine1: 100, addressLine2: 100, phone: 40, email: 120, gstNumber: 40, thanks: 160, warranty: 600, disclaimer: 1500,
};

/** Settings from untrusted input; a field that isn't given keeps its default. */
export function readDocSettings(raw: unknown): { settings: DocSettings } | { error: string } {
  const row = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const settings = { ...DEFAULT_DOC_SETTINGS };
  for (const [key, max] of Object.entries(LIMITS) as Array<[keyof typeof LIMITS, number]>) {
    const value = row[key];
    if (value === undefined) continue;
    if (typeof value !== "string") return { error: "内容格式不对" };
    const text = value.replace(/\s+/g, " ").trim();
    if (text.length > max) return { error: `内容太长（${key} 最多 ${max} 字）` };
    settings[key] = text;
  }
  if (!settings.shopName) return { error: "店名不能空着" };
  const logo = row.logo;
  if (logo !== undefined && logo !== "") {
    if (typeof logo !== "string" || !LOGO.test(logo)) return { error: "Logo 只能用 PNG 或 JPG 图片" };
    if (logo.length > MAX_LOGO_CHARS) return { error: "Logo 图片太大，请换小一点的" };
    settings.logo = logo;
  }
  return { settings };
}
