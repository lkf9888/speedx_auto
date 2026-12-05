import type { Locale } from "@/i18n/config";

/**
 * Picture descriptions (alt text) for the cartoon pictures on the owner side of /hosting. They only say what is drawn;
 * the promises of the page stay in the page copy. The pictures themselves hold no text.
 */
export interface HostingArtCopy {
  hero: string;
  /** One per "who is this for" card, in order. */
  who: [string, string, string];
  /** One per "how it works" step, in order. */
  steps: [string, string, string, string];
}

const copy: Record<Locale, HostingArtCopy> = {
  en: {
    hero: "Cartoon of a car owner holding a phone and a technician in a dark cap smiling beside a dark grey sedan in a driveway.",
    who: [
      "Cartoon of a dark grey sedan parked in a home garage next to packed suitcases, with a plane in the sky outside.",
      "Cartoon of a woman with a phone beside a dark grey sedan while a technician in a dark cap wipes the car window.",
      "Cartoon of a man at a kitchen table with a laptop and a notepad, with a dark grey sedan visible through the window.",
    ],
    steps: [
      "Cartoon of a man in a driveway taking a photo of his dark grey sedan with his phone.",
      "Cartoon of a man handing car keys to a technician in a dark cap in front of a dark grey sedan and a garage.",
      "Cartoon of a technician in a dark cap handing car keys to a woman in a sun hat beside a dark grey sedan, with city buildings behind.",
      "Cartoon of a man on a sofa looking at his phone, with a card showing a calendar and a check mark floating beside him and a picture of a car on the wall.",
    ],
  },
  "zh-CN": {
    hero: "卡通插图：车主拿着手机，和戴深色帽子的技师一起笑着站在车道上的深灰色轿车旁。",
    who: [
      "卡通插图：深灰色轿车停在家里的车库中，旁边放着打包好的行李箱，门外天空有一架飞机。",
      "卡通插图：一位拿着手机的女士站在深灰色轿车旁，戴深色帽子的技师正在擦拭车窗。",
      "卡通插图：一位男士坐在厨房餐桌前，面前有笔记本电脑和记事本，窗外能看到一辆深灰色轿车。",
    ],
    steps: [
      "卡通插图：一位男士站在车道上，用手机给自己的深灰色轿车拍照。",
      "卡通插图：一位男士在车库前把车钥匙递给戴深色帽子的技师，身后是一辆深灰色轿车。",
      "卡通插图：戴深色帽子的技师把车钥匙递给戴草帽的女士，旁边是深灰色轿车，背景是城市高楼。",
      "卡通插图：一位男士坐在沙发上看手机，旁边浮着一张带日历和对勾的卡片，墙上挂着一幅汽车的画。",
    ],
  },
  "zh-TW": {
    hero: "卡通插圖：車主拿著手機，和戴深色帽子的技師一起笑著站在車道上的深灰色轎車旁。",
    who: [
      "卡通插圖：深灰色轎車停在家裡的車庫中，旁邊放著打包好的行李箱，門外天空有一架飛機。",
      "卡通插圖：一位拿著手機的女士站在深灰色轎車旁，戴深色帽子的技師正在擦拭車窗。",
      "卡通插圖：一位男士坐在廚房餐桌前，面前有筆記型電腦和記事本，窗外能看到一輛深灰色轎車。",
    ],
    steps: [
      "卡通插圖：一位男士站在車道上，用手機替自己的深灰色轎車拍照。",
      "卡通插圖：一位男士在車庫前把車鑰匙遞給戴深色帽子的技師，身後是一輛深灰色轎車。",
      "卡通插圖：戴深色帽子的技師把車鑰匙遞給戴草帽的女士，旁邊是深灰色轎車，背景是城市高樓。",
      "卡通插圖：一位男士坐在沙發上看手機，旁邊浮著一張帶日曆和打勾的卡片，牆上掛著一幅汽車的畫。",
    ],
  },
};

export function getHostingArtCopy(locale: Locale): HostingArtCopy {
  return copy[locale];
}
