/**
 * Copy for the fleet repair page (/fleet, SX-36). Only facts the site already publishes: no discounts, price match,
 * priority queue, monthly billing, rates, fees, certifications, client names, or vehicle types (not yet confirmed).
 */
import type { Locale } from "@/i18n/config";

export interface FleetCopy {
  metaTitle: string;
  metaDescription: string;
  eyebrow: string;
  title: string;
  summary: string;
  serviceName: string;
  serviceType: string;
  breadcrumb: string;
  servicesTitle: string;
  services: string[];
  factsTitle: string;
  facts: { title: string; body: string }[];
  contactTitle: string;
  contactBody: string;
  /** Card on /auto-repair that links here. */
  cardTitle: string;
  cardBody: string;
}

const en: FleetCopy = {
  metaTitle: "Fleet Vehicle Maintenance & Repair in Richmond near YVR | SPEEDX AUTO",
  metaDescription:
    "Maintenance and repair for company fleets in Richmond, BC near YVR: brakes, diagnostics, suspension, tires, Tesla/EV. Full quote before work starts.",
  eyebrow: "Fleet service · Richmond, BC",
  title: "Fleet Vehicle Maintenance and Repair in Richmond near YVR",
  summary:
    "SPEEDX AUTO is an independent auto repair shop at 2980 Number 3 Road in Richmond, BC, near YVR. We maintain and repair vehicles for companies that run fleets, such as car rental, delivery, driving school and shuttle businesses, and companies with service vehicles.",
  serviceName: "Fleet vehicle maintenance and repair",
  serviceType: "Auto repair",
  breadcrumb: "Fleet service",
  servicesTitle: "What we do for fleets",
  services: [
    "Scheduled maintenance and oil changes",
    "Brakes",
    "Check-engine light and electrical diagnostics",
    "Suspension and steering",
    "Tire changes",
    "Tesla and electric vehicle repair",
  ],
  factsTitle: "Working with us",
  facts: [
    { title: "Quote before work", body: "You get the full quote before any work starts." },
    { title: "We run a fleet ourselves", body: "The same shop maintains the {fleet} vehicles in the rental fleet SPEEDX AUTO runs." },
    { title: "Three languages", body: "Talk to the shop in English, Mandarin or Cantonese." },
    { title: "Near YVR", body: "{address}. Monday to Saturday, 10:00 AM to 6:30 PM, by appointment." },
  ],
  contactTitle: "Tell us about your fleet",
  contactBody: "Send the number of vehicles, their year, make and model, and what needs doing, by phone, WhatsApp, WeChat or email.",
  cardTitle: "Fleet service",
  cardBody: "Maintenance and repair for companies that run several vehicles.",
};

const zhCN: FleetCopy = {
  metaTitle: "列治文公司车队保养维修 · 近温哥华机场 | SPEEDX AUTO",
  metaDescription: "列治文公司车队保养与维修，靠近温哥华机场：刹车、故障诊断、悬挂转向、换胎、特斯拉电动车。开工前给完整报价。普通话、粤语、英语服务。",
  eyebrow: "车队维修 · 列治文",
  title: "列治文车队保养与维修，近温哥华机场 YVR",
  summary:
    "SPEEDX AUTO 速驰汽车是位于列治文 2980 Number 3 Road 的独立修车厂，靠近温哥华国际机场（YVR）。我们为有车队的公司做保养和维修，例如租车行、配送、驾校、接送公司，以及有服务车辆的公司。",
  serviceName: "车队保养与维修",
  serviceType: "汽车维修",
  breadcrumb: "车队维修",
  servicesTitle: "车队可以做什么",
  services: ["定期保养、换机油", "刹车", "发动机故障灯与电路诊断", "悬挂与转向", "换胎", "特斯拉与电动车维修"],
  factsTitle: "合作须知",
  facts: [
    { title: "先报价，后开工", body: "开工前给您完整报价。" },
    { title: "我们自己也运营车队", body: "SPEEDX AUTO 运营的租车车队有 {fleet} 辆车，也由这个车间维护。" },
    { title: "三种语言", body: "普通话、粤语、英语都可以沟通。" },
    { title: "靠近 YVR", body: "{address}。周一至周六 10:00–18:30，需要预约。" },
  ],
  contactTitle: "说说您的车队",
  contactBody: "请告诉我们车辆数量、年份品牌车型和需要做的项目，可通过电话、WhatsApp、微信或邮件联系。",
  cardTitle: "车队维修",
  cardBody: "为有多辆车的公司做保养和维修。",
};

const zhTW: FleetCopy = {
  metaTitle: "列治文公司車隊保養維修 · 鄰近溫哥華機場 | SPEEDX AUTO",
  metaDescription: "列治文公司車隊保養與維修，鄰近溫哥華機場：煞車、故障診斷、懸掛轉向、換胎、Tesla 電動車。開工前提供完整報價。粵語、國語、英語服務。",
  eyebrow: "車隊維修 · 列治文",
  title: "列治文車隊保養與維修，鄰近溫哥華機場 YVR",
  summary:
    "SPEEDX AUTO 速馳汽車是位於列治文 2980 Number 3 Road 的獨立修車廠，鄰近溫哥華國際機場（YVR）。我們為有車隊的公司做保養和維修，例如租車行、配送、駕訓、接送公司，以及有服務車輛的公司。",
  serviceName: "車隊保養與維修",
  serviceType: "汽車維修",
  breadcrumb: "車隊維修",
  servicesTitle: "車隊可以做什麼",
  services: ["定期保養、換機油", "煞車", "引擎故障燈與電路診斷", "懸掛與轉向", "換胎", "Tesla 與電動車維修"],
  factsTitle: "合作須知",
  facts: [
    { title: "先報價，後開工", body: "開工前為您提供完整報價。" },
    { title: "我們自己也營運車隊", body: "SPEEDX AUTO 營運的租車車隊有 {fleet} 部車，亦由這個車房保養。" },
    { title: "三種語言", body: "粵語、國語、英語都可以溝通。" },
    { title: "鄰近 YVR", body: "{address}。週一至週六 10:00–18:30，須預約。" },
  ],
  contactTitle: "說說您的車隊",
  contactBody: "請告訴我們車輛數量、年份品牌車型和需要處理的項目，可透過電話、WhatsApp、微信或電郵聯絡。",
  cardTitle: "車隊維修",
  cardBody: "為有多部車的公司做保養和維修。",
};

const fleetCopy: Record<Locale, FleetCopy> = { en, "zh-CN": zhCN, "zh-TW": zhTW };

export function getFleetCopy(locale: Locale): FleetCopy {
  return fleetCopy[locale];
}
