import type { Locale } from "@/i18n/config";

/**
 * Copy of the Turo-host repair landing page (marketing task SX-26, Kevin 2026-12-04).
 * Facts, numbers and limits come from the marketing brief; wording may be re-broken for layout only.
 * Never write here: an hourly labor rate, a discount or commission percentage, "Turo-certified",
 * or that SpeedX itself is ICBC-accredited (the partner body shop is).
 * `{oil}` is filled with the posted oil change price from the shared price guide.
 */
export interface TuroHostsCopy {
  metaTitle: string;
  metaDescription: string;
  /** Short label for the link on the auto repair page. */
  navLabel: string;
  navBody: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  bullets: string[];
  estimateLabel: string;
  whatsappText: string;
  whyTitle: string;
  why: Array<{ title: string; body: string }>;
  stepsTitle: string;
  /** Four steps, in order: estimate, drop off, inspect and repair, free delivery to YVR. */
  steps: Array<{ title: string; body: string }>;
  /** Short captions for the illustrations; no text is drawn inside the SVGs. */
  art: { shopSub: string; route: string; delivery: string; dayTitle: string; morning: string; afternoon: string };
  pricesTitle: string;
  columns: { service: string; price: string };
  rows: Array<{ service: string; price: string }>;
  notes: string[];
  allPricesLabel: string;
  bodyTitle: string;
  bodyParagraphs: string[];
  forTitle: string;
  forItems: string[];
  faqTitle: string;
  faqs: Array<{ question: string; answer: string; hostingLink?: boolean }>;
  hostingLinkLabel: string;
  serviceName: string;
  serviceType: string;
  serviceCatalog: string[];
  ctaTitle: string;
}

const en: TuroHostsCopy = {
  metaTitle: "Turo Host Car Repair & Maintenance near YVR | SpeedX Auto Richmond",
  metaDescription:
    "Repairs, oil changes, Turo-ready inspections and GPS for Turo hosts. Next to YVR. Drop off in the morning, pick up the same afternoon. Free delivery to YVR after every repair.",
  navLabel: "For Turo hosts",
  navBody: "Oil change dropped off in the morning, ready the same afternoon, and free delivery to YVR after every repair.",
  eyebrow: "For Turo hosts · Richmond, BC",
  title: "Car repair built for Turo hosts. Right next to YVR.",
  subtitle:
    "Every day your car sits in a shop is a day it isn't earning. We run our own Turo fleet, so we fix fast and get your car back on the road.",
  bullets: [
    "Oil change and check: drop off in the morning, pick up the same afternoon",
    "Free delivery to YVR after every repair",
    "Mechanical and body work in one place",
  ],
  estimateLabel: "Get a free estimate",
  whatsappText: "Hi SpeedX, I'm a Turo host and I'd like a repair estimate.",
  whyTitle: "Why Turo hosts choose us",
  why: [
    {
      title: "Next to YVR.",
      body: "Your car often ends a trip at the airport, and your home may be an hour away. Our shop is a few minutes from YVR.",
    },
    {
      title: "Back on Turo faster.",
      body: "An oil change and check dropped off in the morning is ready the same afternoon. For bigger jobs we inspect first, quote first, and send photos on WhatsApp or WeChat as we go.",
    },
    {
      title: "We're Turo hosts too.",
      body: "SpeedX runs its own fleet on Turo with 5,000+ trips. We fix your car. We don't touch your guests, your pricing or your bookings.",
    },
  ],
  stepsTitle: "How it works",
  steps: [
    { title: "Get a free estimate", body: "Tell us your car and the problem online, or on WhatsApp or WeChat. We quote before any work starts." },
    { title: "Drop off at our shop", body: "Bring the car to our shop next to YVR. An oil change and check dropped off in the morning is ready the same afternoon." },
    { title: "We inspect, quote and repair", body: "For bigger jobs we inspect first, quote first, and send photos on WhatsApp or WeChat as we go." },
    { title: "Free delivery to YVR", body: "After every repair we deliver your car to YVR for free (airport parking is paid by the owner), ready for your next trip." },
  ],
  art: {
    shopSub: "Richmond",
    route: "A few minutes from YVR",
    delivery: "Free delivery to YVR after every repair",
    dayTitle: "Oil change and check",
    morning: "Morning: drop off",
    afternoon: "Same afternoon: pick up",
  },
  pricesTitle: "Services and prices",
  columns: { service: "Service", price: "Price" },
  rows: [
    { service: "Repairs and maintenance (Tesla and EVs included)", price: "Free estimate, quote before work" },
    { service: "Oil change + filter + check, same-day pickup", price: "From {oil}" },
    { service: "Turo-ready inspection, about 30 minutes, with a photo checklist", price: "$80" },
    { service: "Pre-purchase inspection (bring the car to our shop)", price: "$80" },
    { service: "Interior cleaning: standard / deep", price: "$20 / $40" },
    { service: "GPS tracker: free installation, we set up your account", price: "$20 per month" },
    { service: "Winter tire swap (installation, tires not included)", price: "From $25 per tire, free brake check with every tire swap" },
    { service: "Free delivery to YVR after every repair", price: "Free (airport parking paid by the owner)" },
    { service: "Monthly billing for fleets", price: "Available" },
  ],
  notes: [
    "All prices plus tax.",
    "Repair and maintenance prices marked \"From\" are starting prices. Not every vehicle qualifies for the lowest price. We confirm the final price in your quote before any work.",
    "GPS: installation is free; the $20 monthly subscription is billed separately and can be cancelled.",
  ],
  allPricesLabel: "See all posted repair prices",
  bodyTitle: "Body work and ICBC claims",
  bodyParagraphs: [
    "We do body repair in our shop. For ICBC claims, we work with Bridgeport Collision, an ICBC-accredited body shop, and help you through the claim.",
    "Damage during a Turo trip? We prepare the repair estimate, before-and-after photos and the invoice you need for your damage claim.",
  ],
  forTitle: "Who it's for",
  forItems: [
    "Hosts with one car who don't live near the airport",
    "Fleets that want one shop, one contact and one monthly bill",
    "Hosts growing their fleet who want a car checked before they buy it",
  ],
  faqTitle: "Questions from hosts",
  faqs: [
    {
      question: "Do you offer pickup?",
      answer: "We deliver your car to YVR for free after every repair. Airport parking is paid by the owner.",
    },
    {
      question: "Can you hand my car to my next guest?",
      answer: "That needs SpeedX added as a co-host on Turo, which is part of our hosting service. See our hosting page.",
      hostingLink: true,
    },
    {
      question: "Is the inspection certified by Turo?",
      answer: "No. It is our own checklist based on what a car needs before a Turo trip, with photos you can keep.",
    },
    {
      question: "What don't you do?",
      answer: "Transmissions, auto glass, wheel alignment, and exhaust or muffler work.",
    },
    {
      question: "Do you store tires?",
      answer: "No.",
    },
  ],
  hostingLinkLabel: "Our hosting service",
  serviceName: "Car repair and maintenance for Turo hosts",
  serviceType: "Auto repair",
  serviceCatalog: [
    "Repairs and maintenance, Tesla and EVs included",
    "Oil change with same-day pickup",
    "Turo-ready inspection with a photo checklist",
    "Pre-purchase inspection",
    "Interior cleaning",
    "GPS tracker installation",
    "Winter tire swap",
    "Body repair and ICBC claim help",
    "Free delivery to YVR after every repair",
  ],
  ctaTitle: "Get your car back on Turo sooner.",
};

const zhCN: TuroHostsCopy = {
  metaTitle: "Turo 车主修车保养，近 YVR 机场 | SpeedX Auto 列治文",
  metaDescription:
    "为 Turo 车主提供维修、换机油、出车前检查和 GPS。紧邻 YVR，上午送来、下午取车，每次修好免费送到 YVR。",
  navLabel: "Turo 车主专区",
  navBody: "换机油上午送来、下午取车，每次修好免费送到 YVR 机场。",
  eyebrow: "Turo 车主专区 · 列治文",
  title: "专为 Turo 车主的修车服务，就在 YVR 机场旁边",
  subtitle:
    "车在修车厂多停一天，就少赚一天。我们自己也在 Turo 上运营车队，修得快，让你的车早点回到平台接单。",
  bullets: [
    "换机油加检查，上午送来、下午取车",
    "每次修好免费送到 YVR",
    "机械维修和车身维修一家搞定",
  ],
  estimateLabel: "免费估价",
  whatsappText: "你好 SpeedX，我是 Turo 车主，想了解维修报价。",
  whyTitle: "Turo 车主为什么选我们",
  why: [
    {
      title: "离机场近",
      body: "车常在机场结束行程，你家可能离机场一小时。我们店离 YVR 只要几分钟。",
    },
    {
      title: "更快回到 Turo",
      body: "换机油加检查，上午送来、下午取车。大一点的活先检查、先报价，修的过程拍照发 WhatsApp 或微信。",
    },
    {
      title: "我们自己也是 Turo 车主",
      body: "SpeedX 在 Turo 上有自己的车队，公开行程 5,000 多次。我们只修车，不碰你的客人、定价和订单。",
    },
  ],
  stepsTitle: "服务流程",
  steps: [
    { title: "免费估价", body: "在线或通过 WhatsApp、微信告诉我们车型和问题。开工前先报价。" },
    { title: "把车送到店里", body: "把车开到 YVR 旁边的店里。换机油加检查，上午送来、下午取车。" },
    { title: "先检查、先报价、再修", body: "大一点的活先检查、先报价，修的过程拍照发 WhatsApp 或微信。" },
    { title: "免费送到 YVR", body: "每次修好，我们免费把车送到 YVR（机场停车费由车主支付），让车早点回到 Turo 接单。" },
  ],
  art: {
    shopSub: "列治文",
    route: "离 YVR 只要几分钟",
    delivery: "每次修好免费送到 YVR",
    dayTitle: "换机油加检查",
    morning: "上午：送来",
    afternoon: "当天下午：取车",
  },
  pricesTitle: "服务和价格",
  columns: { service: "服务", price: "价格" },
  rows: [
    { service: "维修和保养（含特斯拉和电动车）", price: "免费估价，开工前先报价" },
    { service: "换机油 + 机油滤芯 + 检查，当天取车", price: "{oil} 起" },
    { service: "Turo 出车前检查，约 30 分钟，附照片检查单", price: "$80" },
    { service: "买车前检查（把车开到我们店里）", price: "$80" },
    { service: "内部清洁：普通 / 深度", price: "$20 / $40" },
    { service: "GPS 定位器：免费安装，帮你设置账户", price: "每月 $20" },
    { service: "换冬季轮胎（安装工费，不含轮胎）", price: "每条 $25 起，换胎时免费检查刹车" },
    { service: "每次修好免费送到 YVR", price: "免费（机场停车费由车主支付）" },
    { service: "车队月结", price: "可以" },
  ],
  notes: [
    "价格另加税。",
    "标“起”的维修和保养价格是起步价，不是所有车型都能做到最低价，开工前在报价里确认最终价格。",
    "GPS 免费安装，每月 $20 订阅另收，可以取消。",
  ],
  allPricesLabel: "查看全部公开维修价格",
  bodyTitle: "车身维修和 ICBC 理赔",
  bodyParagraphs: [
    "店里能做车身维修。ICBC 理赔由合作的 ICBC 认证车身店 Bridgeport Collision 处理，我们协助你走完理赔。",
    "Turo 出租期间车被撞坏，我们帮你准备理赔要用的维修报价、修前修后照片和发票。",
  ],
  forTitle: "适合谁",
  forItems: [
    "只有一台车、家离机场比较远的车主",
    "想要一家店、一个联系人、一张月结账单的车队",
    "正在扩大车队、想在买车前先检查一遍的车主",
  ],
  faqTitle: "车主常问",
  faqs: [
    {
      question: "你们能接送车吗？",
      answer: "每次修好，我们免费把车送到 YVR。机场停车费由车主支付。",
    },
    {
      question: "能帮我把车交给下一位客人吗？",
      answer: "这需要在 Turo 上把 SpeedX 加为 co-host，属于我们的托管服务。请看托管页面。",
      hostingLink: true,
    },
    {
      question: "检查单是 Turo 官方认证的吗？",
      answer: "不是。这是我们按 Turo 出车前需要检查的项目整理的检查单，带照片，可以留存。",
    },
    {
      question: "哪些活你们不做？",
      answer: "变速箱、汽车玻璃、四轮定位，以及排气和消音器。",
    },
    {
      question: "能帮我存放轮胎吗？",
      answer: "不能。",
    },
  ],
  hostingLinkLabel: "了解我们的托管服务",
  serviceName: "Turo 车主的汽车维修和保养",
  serviceType: "汽车维修",
  serviceCatalog: [
    "维修和保养（含特斯拉和电动车）",
    "换机油，当天取车",
    "Turo 出车前检查，附照片检查单",
    "买车前检查",
    "内部清洁",
    "GPS 定位器安装",
    "换冬季轮胎",
    "车身维修和 ICBC 理赔协助",
    "每次修好免费送到 YVR",
  ],
  ctaTitle: "让你的车早点回到 Turo 接单",
};

const zhTW: TuroHostsCopy = {
  metaTitle: "Turo 車主修車保養，近 YVR 機場 | SpeedX Auto 列治文",
  metaDescription:
    "為 Turo 車主提供維修、換機油、出車前檢查和 GPS。緊鄰 YVR，上午送來、下午取車，每次修好免費送到 YVR。",
  navLabel: "Turo 車主專區",
  navBody: "換機油上午送來、下午取車，每次修好免費送到 YVR 機場。",
  eyebrow: "Turo 車主專區 · 列治文",
  title: "專為 Turo 車主的修車服務，就在 YVR 機場旁邊",
  subtitle:
    "車在修車廠多停一天，就少賺一天。我們自己也在 Turo 上營運車隊，修得快，讓你的車早點回到平台接單。",
  bullets: [
    "換機油加檢查，上午送來、下午取車",
    "每次修好免費送到 YVR",
    "機械維修和車身維修一家搞定",
  ],
  estimateLabel: "免費估價",
  whatsappText: "你好 SpeedX，我是 Turo 車主，想了解維修報價。",
  whyTitle: "Turo 車主為什麼選我們",
  why: [
    {
      title: "離機場近",
      body: "車常在機場結束行程，你家可能離機場一小時。我們店離 YVR 只要幾分鐘。",
    },
    {
      title: "更快回到 Turo",
      body: "換機油加檢查，上午送來、下午取車。大一點的活先檢查、先報價，修的過程拍照傳 WhatsApp 或微信。",
    },
    {
      title: "我們自己也是 Turo 車主",
      body: "SpeedX 在 Turo 上有自己的車隊，公開行程 5,000 多次。我們只修車，不碰你的客人、定價和訂單。",
    },
  ],
  stepsTitle: "服務流程",
  steps: [
    { title: "免費估價", body: "在線上或透過 WhatsApp、微信告訴我們車款和問題。開工前先報價。" },
    { title: "把車送到店裡", body: "把車開到 YVR 旁邊的店裡。換機油加檢查，上午送來、下午取車。" },
    { title: "先檢查、先報價、再修", body: "大一點的活先檢查、先報價，修的過程拍照傳 WhatsApp 或微信。" },
    { title: "免費送到 YVR", body: "每次修好，我們免費把車送到 YVR（機場停車費由車主支付），讓車早點回到 Turo 接單。" },
  ],
  art: {
    shopSub: "列治文",
    route: "離 YVR 只要幾分鐘",
    delivery: "每次修好免費送到 YVR",
    dayTitle: "換機油加檢查",
    morning: "上午：送來",
    afternoon: "當天下午：取車",
  },
  pricesTitle: "服務和價錢",
  columns: { service: "服務", price: "價錢" },
  rows: [
    { service: "維修和保養（含 Tesla 和電動車）", price: "免費估價，開工前先報價" },
    { service: "換機油 + 機油濾芯 + 檢查，當天取車", price: "{oil} 起" },
    { service: "Turo 出車前檢查，約 30 分鐘，附照片檢查單", price: "$80" },
    { service: "買車前檢查（把車開到我們店裡）", price: "$80" },
    { service: "內部清潔：普通 / 深度", price: "$20 / $40" },
    { service: "GPS 定位器：免費安裝，幫你設定帳戶", price: "每月 $20" },
    { service: "換冬季輪胎（安裝工資，不含輪胎）", price: "每條 $25 起，換胎時免費檢查剎車" },
    { service: "每次修好免費送到 YVR", price: "免費（機場停車費由車主支付）" },
    { service: "車隊月結", price: "可以" },
  ],
  notes: [
    "價錢另加稅。",
    "標「起」的維修和保養價錢是起步價，不是所有車型都能做到最低價，開工前會在報價裡確認最終價錢。",
    "GPS 免費安裝，每月 $20 訂閱費另外收取，可以取消。",
  ],
  allPricesLabel: "查看全部公開維修價錢",
  bodyTitle: "車身維修和 ICBC 理賠",
  bodyParagraphs: [
    "店裡能做車身維修。ICBC 理賠由合作的 ICBC 認證車身店 Bridgeport Collision 處理，我們協助你走完理賠。",
    "Turo 出租期間車被撞壞，我們幫你準備理賠要用的維修報價、修前修後照片和發票。",
  ],
  forTitle: "適合誰",
  forItems: [
    "只有一台車、家離機場比較遠的車主",
    "想要一家店、一個聯絡人、一張月結帳單的車隊",
    "正在擴大車隊、想在買車前先檢查一遍的車主",
  ],
  faqTitle: "車主常問",
  faqs: [
    {
      question: "你們能接送車嗎？",
      answer: "每次修好，我們免費把車送到 YVR。機場停車費由車主支付。",
    },
    {
      question: "能幫我把車交給下一位客人嗎？",
      answer: "這需要在 Turo 上把 SpeedX 加為 co-host，屬於我們的託管服務。請看託管頁面。",
      hostingLink: true,
    },
    {
      question: "檢查單是 Turo 官方認證的嗎？",
      answer: "不是。這是我們按 Turo 出車前需要檢查的項目整理的檢查單，附照片，可以留存。",
    },
    {
      question: "哪些活你們不做？",
      answer: "變速箱、汽車玻璃、四輪定位，以及排氣和消音器。",
    },
    {
      question: "能幫我存放輪胎嗎？",
      answer: "不能。",
    },
  ],
  hostingLinkLabel: "了解我們的託管服務",
  serviceName: "Turo 車主的汽車維修和保養",
  serviceType: "汽車維修",
  serviceCatalog: [
    "維修和保養（含 Tesla 和電動車）",
    "換機油，當天取車",
    "Turo 出車前檢查，附照片檢查單",
    "買車前檢查",
    "內部清潔",
    "GPS 定位器安裝",
    "換冬季輪胎",
    "車身維修和 ICBC 理賠協助",
    "每次修好免費送到 YVR",
  ],
  ctaTitle: "讓你的車早點回到 Turo 接單",
};

const copyByLocale: Record<Locale, TuroHostsCopy> = { en, "zh-CN": zhCN, "zh-TW": zhTW };

export function getTuroHostsCopy(locale: Locale): TuroHostsCopy {
  return copyByLocale[locale];
}
