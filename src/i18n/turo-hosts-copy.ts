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
  /** The three services, as shown in the hero (title + summary) and in the services section (title + body). */
  servicesTitle: string;
  services: Array<{ title: string; summary: string; body: string; imageAlt: string }>;
  quoteLinkLabel: string;
  estimateLabel: string;
  whatsappText: string;
  whyTitle: string;
  why: Array<{ title: string; body: string }>;
  /** Captions of the map; the map itself draws no text. Distances were checked on 2026-12-04. */
  map: { shop: string; shopSub: string; yvr: string; route: string; caption: string; credit: string };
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
  ctaBody: string;
  /** Not-affiliated statement shown under the hero buttons. */
  disclaimer: string;
}

const en: TuroHostsCopy = {
  metaTitle: "Turo Host Car Repair & Maintenance near YVR | SpeedX Auto Richmond",
  metaDescription:
    "Low-price repairs with price match, quick repair and Turo vehicle inspection with no appointment. Parking, washing and airport delivery on quote. Within 10 minutes of YVR.",
  navLabel: "For Turo hosts",
  navBody: "Low-price repairs with price match, quick repair and inspection with no appointment, and parking, washing and airport delivery on quote.",
  eyebrow: "For Turo hosts and fleets · Richmond, BC",
  title: "Repair, inspection and airport services for Turo hosts and fleets.",
  subtitle:
    "SpeedX Auto is a car repair shop in Richmond, BC, within 10 minutes of YVR, built for Turo hosts and fleet owners. We run our own Turo fleet too.",
  servicesTitle: "Three services for Turo hosts",
  services: [
    {
      title: "Repair and protection services",
      summary: "Enjoy low market prices. Price match supported.",
      imageAlt: "Cartoon of two mechanics working on a car with its hood open on a lift in a repair shop.",
      body: "Repair and maintenance for your Turo cars, Tesla and EVs included, and body work in our shop. Enjoy low market prices. Price match supported. Free estimate, and we quote before any work starts. Protection: for ICBC claims we work with Bridgeport Collision, an ICBC-accredited body shop, and help you through the claim; for damage during a Turo trip we prepare the repair estimate, before-and-after photos and the invoice you need.",
    },
    {
      title: "Quick repair and inspection",
      summary: "Turo vehicle annual inspection supported. No appointment needed.",
      imageAlt: "Cartoon of a mechanic checking a car on a tablet in an open garage bay, with check marks on the screen.",
      body: "Quick repair plus inspection. Turo vehicle annual inspection supported, no appointment needed. An oil change and check dropped off in the morning is ready the same afternoon, from {oil}.",
    },
    {
      title: "Parking, washing and airport delivery",
      summary: "Contact us for a quote.",
      imageAlt: "Cartoon of a car being washed in a parking lot with an airport terminal and a plane taking off behind it.",
      body: "Parking for your cars, car washing and airport delivery. Contact us for a quote.",
    },
  ],
  quoteLinkLabel: "Contact us for a quote",
  estimateLabel: "Get a free estimate",
  whatsappText: "Hi SpeedX, I'm a Turo host and I'd like a repair estimate.",
  whyTitle: "Why Turo hosts choose us",
  why: [
    {
      title: "Close to YVR.",
      body: "Your car often ends a trip at the airport, and your home may be an hour away. Our shop is within 10 minutes by car of the YVR terminals.",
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
  map: {
    shop: "SpeedX Auto",
    shopSub: "Richmond",
    yvr: "YVR airport",
    route: "Within 10 min by car",
    caption: "Why being close to the airport matters: in our own Turo fleet, nearly nine in ten of the orders we deliver to the guest are at YVR. Our shop is about 4.5 km from the terminals, within 10 minutes by car, so we can deliver and pick up fast, a car sits idle for less time and the guest does not wait long.",
    credit: "© OpenStreetMap contributors",
  },
  pricesTitle: "Services and prices",
  columns: { service: "Service", price: "Price" },
  rows: [
    { service: "Repairs and maintenance (Tesla and EVs included)", price: "Free estimate, quote before work" },
    { service: "Oil change + filter + check, same-day pickup", price: "From {oil}" },
    { service: "Turo vehicle annual inspection, about 30 minutes, with a photo checklist. No appointment needed", price: "$80" },
    { service: "Pre-purchase inspection (bring the car to our shop)", price: "$80" },
    { service: "Interior cleaning: standard / deep", price: "$20 / $40" },
    { service: "GPS tracker: free installation, we set up your account", price: "$20 per month" },
    { service: "Winter tire swap (installation, tires not included)", price: "From $25 per tire, free brake check with every tire swap" },
    { service: "Parking, washing and airport delivery", price: "Contact us for a quote" },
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
      question: "Can you take my car to YVR?",
      answer: "Yes. Airport delivery is available on request. Contact us for a quote.",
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
    "Low-price repairs with price match",
    "Oil change with same-day pickup",
    "Turo vehicle annual inspection with a photo checklist, no appointment needed",
    "Pre-purchase inspection",
    "Interior cleaning",
    "GPS tracker installation",
    "Winter tire swap",
    "Body repair and ICBC claim help",
    "Parking, washing and airport delivery, by quote",
  ],
  ctaTitle: "Get your car back on Turo sooner.",
  ctaBody: "Contact us for a free estimate, or for a quote on parking, washing and airport delivery.",
  disclaimer: "SpeedX Auto is an independent repair shop. We are not affiliated with, endorsed by or certified by Turo. Turo is a trademark of its owner, named here only to say who our services are for.",
};

const zhCN: TuroHostsCopy = {
  metaTitle: "Turo 车主修车保养，近 YVR 机场 | SpeedX Auto 列治文",
  metaDescription:
    "为 Turo 车主和车队提供低价维修（支持 price match）、快速维修加检测（支持 Turo 车辆年检，不需预约）；停车代管、洗车、送机场请联络报价。离 YVR 车程 10 分钟以内。",
  navLabel: "Turo 车主专区",
  navBody: "低价维修，支持 price match；快速维修加检测，不需预约；停车代管、洗车、送机场请联络报价。",
  eyebrow: "Turo 车主和车队专区 · 列治文",
  title: "为 Turo 车主和车队提供维修、检测和送机场服务",
  subtitle:
    "SpeedX Auto 是列治文的修车店，离 YVR 机场车程 10 分钟以内，专门服务 Turo 车主和车队。我们自己也在 Turo 上运营车队。",
  servicesTitle: "三项服务，专为 Turo 车主",
  services: [
    {
      title: "维修和保障服务",
      summary: "享受市面低价，支持 price match",
      imageAlt: "卡通插图：修车店里，两位技师在升降机上检修引擎盖打开的汽车。",
      body: "你的 Turo 车辆的维修和保养（含特斯拉和电动车），店里也能做车身维修。享受市面低价，支持 price match。免费估价，开工前先报价。保障方面：ICBC 理赔由合作的 ICBC 认证车身店 Bridgeport Collision 处理，我们协助你走完理赔；Turo 出租期间车被撞坏，我们帮你准备理赔要用的维修报价、修前修后照片和发票。",
    },
    {
      title: "快速维修加检测",
      summary: "支持 Turo 车辆年检，不需预约",
      imageAlt: "卡通插图：技师在开放的车位里用平板检查汽车，屏幕上是一排对勾。",
      body: "快速维修加检测。支持 Turo 车辆年检，不需预约。换机油加检查，上午送来、下午取车，{oil} 起。",
    },
    {
      title: "停车代管、洗车、送机场",
      summary: "需要联络获取报价",
      imageAlt: "卡通插图：停车场里正在洗的汽车，背后是机场航站楼和起飞的飞机。",
      body: "你的车辆的停车代管、洗车和送机场服务。需要联络获取报价。",
    },
  ],
  quoteLinkLabel: "联络获取报价",
  estimateLabel: "免费估价",
  whatsappText: "你好 SpeedX，我是 Turo 车主，想了解维修报价。",
  whyTitle: "Turo 车主为什么选我们",
  why: [
    {
      title: "离机场近",
      body: "车常在机场结束行程，你家可能离机场一小时。我们店离 YVR 航站楼开车 10 分钟以内。",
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
  map: {
    shop: "SpeedX Auto",
    shopSub: "列治文",
    yvr: "YVR 机场",
    route: "车程 10 分钟以内",
    caption: "为什么离机场近更重要：我们自己的 Turo 车队，送车上门的订单里近九成在 YVR 机场。我们店离航站楼约 4.5 公里，开车 10 分钟以内，所以能快送快接，车辆空档短，客人也不用久等。",
    credit: "© OpenStreetMap contributors",
  },
  pricesTitle: "服务和价格",
  columns: { service: "服务", price: "价格" },
  rows: [
    { service: "维修和保养（含特斯拉和电动车）", price: "免费估价，开工前先报价" },
    { service: "换机油 + 机油滤芯 + 检查，当天取车", price: "{oil} 起" },
    { service: "Turo 车辆年检，约 30 分钟，附照片检查单，不需预约", price: "$80" },
    { service: "买车前检查（把车开到我们店里）", price: "$80" },
    { service: "内部清洁：普通 / 深度", price: "$20 / $40" },
    { service: "GPS 定位器：免费安装，帮你设置账户", price: "每月 $20" },
    { service: "换冬季轮胎（安装工费，不含轮胎）", price: "每条 $25 起，换胎时免费检查刹车" },
    { service: "停车代管、洗车、送机场", price: "需要联络获取报价" },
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
      question: "你们能把车送到机场吗？",
      answer: "可以。送机场服务需要联络获取报价。",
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
    "低价维修，支持 price match",
    "换机油，当天取车",
    "Turo 车辆年检，附照片检查单，不需预约",
    "买车前检查",
    "内部清洁",
    "GPS 定位器安装",
    "换冬季轮胎",
    "车身维修和 ICBC 理赔协助",
    "停车代管、洗车、送机场，联络报价",
  ],
  ctaTitle: "让你的车早点回到 Turo 接单",
  ctaBody: "联络我们获取免费估价，或获取停车代管、洗车、送机场的报价。",
  disclaimer: "SpeedX Auto 是独立的修车店，与 Turo 没有隶属关系，也不是 Turo 官方认证或授权的服务商。Turo 是其所有者的商标，这里只用来说明我们的服务对象。",
};

const zhTW: TuroHostsCopy = {
  metaTitle: "Turo 車主修車保養，近 YVR 機場 | SpeedX Auto 列治文",
  metaDescription:
    "為 Turo 車主和車隊提供低價維修（支援 price match）、快速維修加檢測（支援 Turo 車輛年檢，不需預約）；停車代管、洗車、送機場請聯絡報價。離 YVR 車程 10 分鐘以內。",
  navLabel: "Turo 車主專區",
  navBody: "低價維修，支援 price match；快速維修加檢測，不需預約；停車代管、洗車、送機場請聯絡報價。",
  eyebrow: "Turo 車主和車隊專區 · 列治文",
  title: "為 Turo 車主和車隊提供維修、檢測和送機場服務",
  subtitle:
    "SpeedX Auto 是列治文的修車店，離 YVR 機場車程 10 分鐘以內，專門服務 Turo 車主和車隊。我們自己也在 Turo 上營運車隊。",
  servicesTitle: "三項服務，專為 Turo 車主",
  services: [
    {
      title: "維修和保障服務",
      summary: "享受市面低價，支援 price match",
      imageAlt: "卡通插圖：修車店裡，兩位技師在升降機上檢修引擎蓋打開的汽車。",
      body: "你的 Turo 車輛的維修和保養（含 Tesla 和電動車），店裡也能做車身維修。享受市面低價，支援 price match。免費估價，開工前先報價。保障方面：ICBC 理賠由合作的 ICBC 認證車身店 Bridgeport Collision 處理，我們協助你走完理賠；Turo 出租期間車被撞壞，我們幫你準備理賠要用的維修報價、修前修後照片和發票。",
    },
    {
      title: "快速維修加檢測",
      summary: "支援 Turo 車輛年檢，不需預約",
      imageAlt: "卡通插圖：技師在開放的車位裡用平板檢查汽車，螢幕上是一排打勾。",
      body: "快速維修加檢測。支援 Turo 車輛年檢，不需預約。換機油加檢查，上午送來、下午取車，{oil} 起。",
    },
    {
      title: "停車代管、洗車、送機場",
      summary: "需要聯絡獲取報價",
      imageAlt: "卡通插圖：停車場裡正在洗的汽車，背後是機場航站樓和起飛的飛機。",
      body: "你的車輛的停車代管、洗車和送機場服務。需要聯絡獲取報價。",
    },
  ],
  quoteLinkLabel: "聯絡獲取報價",
  estimateLabel: "免費估價",
  whatsappText: "你好 SpeedX，我是 Turo 車主，想了解維修報價。",
  whyTitle: "Turo 車主為什麼選我們",
  why: [
    {
      title: "離機場近",
      body: "車常在機場結束行程，你家可能離機場一小時。我們店離 YVR 航站樓開車 10 分鐘以內。",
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
  map: {
    shop: "SpeedX Auto",
    shopSub: "列治文",
    yvr: "YVR 機場",
    route: "車程 10 分鐘以內",
    caption: "為什麼離機場近更重要：我們自己的 Turo 車隊，送車上門的訂單裡近九成在 YVR 機場。我們店離航站樓約 4.5 公里，開車 10 分鐘以內，所以能快送快接，車輛空檔短，客人也不用久等。",
    credit: "© OpenStreetMap contributors",
  },
  pricesTitle: "服務和價錢",
  columns: { service: "服務", price: "價錢" },
  rows: [
    { service: "維修和保養（含 Tesla 和電動車）", price: "免費估價，開工前先報價" },
    { service: "換機油 + 機油濾芯 + 檢查，當天取車", price: "{oil} 起" },
    { service: "Turo 車輛年檢，約 30 分鐘，附照片檢查單，不需預約", price: "$80" },
    { service: "買車前檢查（把車開到我們店裡）", price: "$80" },
    { service: "內部清潔：普通 / 深度", price: "$20 / $40" },
    { service: "GPS 定位器：免費安裝，幫你設定帳戶", price: "每月 $20" },
    { service: "換冬季輪胎（安裝工資，不含輪胎）", price: "每條 $25 起，換胎時免費檢查剎車" },
    { service: "停車代管、洗車、送機場", price: "需要聯絡獲取報價" },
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
      question: "你們能把車送到機場嗎？",
      answer: "可以。送機場服務需要聯絡獲取報價。",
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
    "低價維修，支援 price match",
    "換機油，當天取車",
    "Turo 車輛年檢，附照片檢查單，不需預約",
    "買車前檢查",
    "內部清潔",
    "GPS 定位器安裝",
    "換冬季輪胎",
    "車身維修和 ICBC 理賠協助",
    "停車代管、洗車、送機場，聯絡報價",
  ],
  ctaTitle: "讓你的車早點回到 Turo 接單",
  ctaBody: "聯絡我們獲取免費估價，或獲取停車代管、洗車、送機場的報價。",
  disclaimer: "SpeedX Auto 是獨立的修車店，與 Turo 沒有隸屬關係，也不是 Turo 官方認證或授權的服務商。Turo 是其所有者的商標，這裡只用來說明我們的服務對象。",
};

const copyByLocale: Record<Locale, TuroHostsCopy> = { en, "zh-CN": zhCN, "zh-TW": zhTW };

export function getTuroHostsCopy(locale: Locale): TuroHostsCopy {
  return copyByLocale[locale];
}
