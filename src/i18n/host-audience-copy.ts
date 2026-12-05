import type { Locale } from "@/i18n/config";

/**
 * Words of the two-way switch at the top of /hosting: "I want to list my car" (owners) and
 * "I'm already a Turo host" (repair, inspection, parking, washing and airport quotes).
 * Same facts as the two panels below it, nothing new: no prices, no percentages, no "certified".
 */
export interface HostAudienceCopy {
  /** Accessible name of the switch (it is also shown as a small label above the two cards). */
  label: string;
  owner: { title: string; body: string };
  turo: { title: string; body: string };
  /** Spoken for the card that is on. */
  selected: string;
}

const en: HostAudienceCopy = {
  label: "Which one fits you?",
  owner: { title: "I want to list my car", body: "Turn an idle car into monthly income, managed by SpeedX on Turo." },
  turo: { title: "I'm already a Turo host", body: "Repair, inspection, parking, washing and airport delivery for your cars." },
  selected: "Showing",
};

const zhCN: HostAudienceCopy = {
  label: "你是哪一种？",
  owner: { title: "我想出租我的车", body: "让闲置的车每月有收入，由 SpeedX 在 Turo 上代为管理。" },
  turo: { title: "我已是 Turo 车主", body: "你的车辆的维修、检测、停车代管、洗车和送机场。" },
  selected: "当前显示",
};

const zhTW: HostAudienceCopy = {
  label: "你是哪一種？",
  owner: { title: "我想出租我的車", body: "讓閒置的車每月有收入，由 SpeedX 在 Turo 上代為管理。" },
  turo: { title: "我已是 Turo 車主", body: "你的車輛的維修、檢測、停車代管、洗車和送機場。" },
  selected: "目前顯示",
};

const copies: Record<Locale, HostAudienceCopy> = { en, "zh-CN": zhCN, "zh-TW": zhTW };

export function getHostAudienceCopy(locale: Locale): HostAudienceCopy {
  return copies[locale];
}
