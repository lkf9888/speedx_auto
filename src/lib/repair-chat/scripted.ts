/**
 * Replies the server writes itself (Codex retest 2026-12-03, flows 4 and 9): an oil-change question with no vehicle has a
 * fixed answer — "from $80", the two mileage guidelines, ask for the car — and the model kept either leaking its own
 * instructions around it or dropping the mileage line. So that case never goes to the model, and an oil-change price the
 * model does give always carries the mileage line.
 */

type Language = "English" | "Simplified Chinese" | "Traditional Chinese";

const OIL_ASK = /换.{0,3}机油|机油.{0,6}(多少|价|钱|费)|换.{0,3}機油|機油.{0,6}(多少|價|錢|費)|oil\s*change|change\s+(my\s+|the\s+)?oil|oil\s+service|保养.{0,4}(多少|价|钱)|保養.{0,4}(多少|價|錢)/i;
/** Another service in the same question: the model handles it. */
const OTHER_SERVICE = /刹车|剎車|煞車|刹車|brake|轮胎|輪胎|补胎|補胎|\btires?\b|tyre|空调|冷氣|冷气|a\/c|\bac\b|电瓶|電瓶|battery|检查|檢查|inspect|诊断|診斷|engine light|故障灯|故障燈|异响|異響|noise|rotor|pad|alignment|四轮定位|变速箱|變速箱|transmission|刹车片/i;
const YEAR = /\b(19[6-9]\d|20[0-4]\d)\b|\b\d{2}\s*款|\d{2}\s*年款/;
const VIN = /\b[A-HJ-NPR-Z0-9]{17}\b/i;
const MAKE =
  /toyota|honda|ford|chevy|chevrolet|nissan|hyundai|kia|mazda|subaru|volkswagen|\bvw\b|bmw|mercedes|benz|audi|lexus|acura|infiniti|tesla|jeep|dodge|\bram\b|gmc|buick|cadillac|volvo|mitsubishi|byd|genesis|lincoln|chrysler|porsche|camry|corolla|civic|accord|rav4|cr-v|prius|model [3sxy]|丰田|豐田|本田|福特|雪佛兰|雪佛蘭|日产|日產|现代|現代|起亚|起亞|马自达|馬自達|斯巴鲁|斯巴魯|大众|大眾|宝马|寶馬|奔驰|賓士|奥迪|奧迪|雷克萨斯|雷克薩斯|讴歌|謳歌|特斯拉|凯美瑞|凱美瑞|卡罗拉|卡羅拉|思域|雅阁|雅閣/i;

const NO_VEHICLE: Record<Language, string> = {
  English:
    "An oil change starts from $80, and the exact price depends on your vehicle.\n\nRegular oil is fine for roughly 5,000–6,000 km between changes, and synthetic or premium oil for roughly 8,000–10,000 km.\n\nWhat year, make and model is your car?",
  "Simplified Chinese":
    "换机油起价 $80，具体价格要看您的车型。\n\n普通机油大约每 5,000–6,000 公里换一次，合成或高级机油大约每 8,000–10,000 公里换一次。\n\n请问您的车是哪一年、什么品牌和型号？",
  "Traditional Chinese":
    "換機油起價 $80，實際價格要看您的車型。\n\n普通機油大約每 5,000–6,000 公里換一次，合成或高級機油大約每 8,000–10,000 公里換一次。\n\n請問您的車是哪一年、什麼品牌和型號？",
};

export const OIL_GUIDELINE: Record<Language, string> = {
  English: "Regular oil is fine for roughly 5,000–6,000 km between changes, and synthetic or premium oil for roughly 8,000–10,000 km.",
  "Simplified Chinese": "普通机油大约每 5,000–6,000 公里换一次，合成或高级机油大约每 8,000–10,000 公里换一次。",
  "Traditional Chinese": "普通機油大約每 5,000–6,000 公里換一次，合成或高級機油大約每 8,000–10,000 公里換一次。",
};

const asLanguage = (language: string): Language => (language === "Simplified Chinese" || language === "Traditional Chinese" ? language : "English");

/** The fixed reply for "how much is an oil change" when no vehicle has been named anywhere in the conversation, else null. */
export function scriptedReply(message: string, earlierCustomerMessages: readonly string[], language: string, vehicleKey: string | null): string | null {
  if (vehicleKey || !OIL_ASK.test(message) || OTHER_SERVICE.test(message)) return null;
  const everything = [message, ...earlierCustomerMessages].join("\n");
  if (YEAR.test(everything) || VIN.test(everything) || MAKE.test(everything)) return null;
  return NO_VEHICLE[asLanguage(language)];
}

/** The mileage guideline already written in the reply (either number is enough). */
const HAS_GUIDELINE = /5,?000/;

/** An oil-change price in the reply always comes with the usual mileage guideline, even when the model left it out. */
export function withOilGuideline(text: string, pricedOil: boolean, language: string): string {
  if (!pricedOil || HAS_GUIDELINE.test(text)) return text;
  return `${text}\n\n${OIL_GUIDELINE[asLanguage(language)]}`;
}
