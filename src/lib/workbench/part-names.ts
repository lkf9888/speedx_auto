/**
 * The names staff type into the parts search: suggestions as they type (English
 * or Chinese), and Front/Rear read out of the name itself. The catalogues are
 * searched with the English name.
 */

export type PartPosition = "" | "Front" | "Rear";

export interface PartName {
  en: string;
  /** Chinese names staff use; the first one is shown beside the English. */
  zh: string[];
}

const part = (en: string, ...zh: string[]): PartName => ({ en, zh });

export const PART_NAMES: PartName[] = [
  part("Brake Pad", "刹车片", "刹车皮", "来令片"),
  part("Brake Rotor", "刹车盘", "刹车碟"),
  part("Brake Caliper", "刹车卡钳", "刹车分泵", "卡钳"),
  part("Brake Shoe", "刹车蹄", "鼓刹片"),
  part("Brake Drum", "刹车鼓"),
  part("Brake Hose", "刹车油管", "刹车软管"),
  part("Brake Master Cylinder", "刹车总泵"),
  part("ABS Wheel Speed Sensor", "轮速传感器", "ABS传感器"),
  part("Engine Oil", "机油", "发动机油"),
  part("Transmission Fluid", "变速箱油", "波箱油"),
  part("Brake Fluid", "刹车油"),
  part("Oil Drain Plug", "放油螺丝"),
  part("Drain Plug Gasket", "放油垫片"),
  part("Lug Nut", "轮胎螺母"),
  part("Wheel Stud", "轮胎螺丝"),
  part("Oil Filter", "机油滤芯", "机滤", "机油格"),
  part("Air Filter", "空气滤芯", "空滤", "空气格"),
  part("Cabin Air Filter", "空调滤芯", "冷气格", "空调格"),
  part("Fuel Filter", "燃油滤芯", "汽油滤芯", "汽滤"),
  part("Transmission Filter", "变速箱滤芯", "波箱滤网"),
  part("Spark Plug", "火花塞", "火嘴"),
  part("Ignition Coil", "点火线圈"),
  part("Battery", "电瓶", "蓄电池", "电池"),
  part("Alternator", "发电机"),
  part("Starter", "起动机", "启动马达", "马达"),
  part("Serpentine Belt", "发电机皮带", "多楔皮带", "皮带"),
  part("Belt Tensioner", "皮带张紧器", "涨紧轮"),
  part("Timing Chain", "正时链条"),
  part("Timing Belt", "正时皮带"),
  part("Water Pump", "水泵"),
  part("Thermostat", "节温器", "调温器"),
  part("Radiator", "水箱", "散热器"),
  part("Radiator Hose", "水管", "水箱水管"),
  part("Cooling Fan", "散热风扇", "电子扇"),
  part("Coolant Reservoir", "副水壶", "膨胀水箱"),
  part("Fuel Pump", "汽油泵", "燃油泵"),
  part("Fuel Injector", "喷油嘴", "喷油器"),
  part("Oxygen Sensor", "氧传感器"),
  part("Mass Air Flow Sensor", "空气流量计", "空气流量传感器"),
  part("Camshaft Position Sensor", "凸轮轴传感器"),
  part("Crankshaft Position Sensor", "曲轴传感器"),
  part("Throttle Body", "节气门"),
  part("PCV Valve", "PCV阀", "曲轴箱通风阀"),
  part("Valve Cover Gasket", "气门室盖垫", "气门盖垫"),
  part("Head Gasket", "气缸垫", "缸垫"),
  part("Oil Pan", "油底壳"),
  part("Rear Main Seal", "曲轴后油封"),
  part("Engine Mount", "发动机胶", "机脚胶"),
  part("Transmission Mount", "变速箱胶", "波箱脚胶"),
  part("Catalytic Converter", "三元催化器", "催化器"),
  part("Muffler", "消声器", "排气鼓"),
  part("Strut", "减震器总成", "避震"),
  part("Shock Absorber", "减震器", "避震器"),
  part("Strut Mount", "减震顶胶", "塔顶胶"),
  part("Coil Spring", "减震弹簧", "弹簧"),
  part("Control Arm", "控制臂", "下摆臂", "摆臂"),
  part("Ball Joint", "球头"),
  part("Tie Rod End", "方向机外球头", "横拉杆球头", "拉杆球头"),
  part("Stabilizer Bar Link", "平衡杆连杆", "平衡杆吊杆", "平衡杆球头"),
  part("Stabilizer Bar Bushing", "平衡杆胶套"),
  part("Wheel Bearing", "轮毂轴承", "轮轴承", "轴承"),
  part("Wheel Hub", "轮毂轴头", "轴头"),
  part("CV Axle", "半轴", "传动轴总成"),
  part("Steering Rack", "方向机"),
  part("Power Steering Pump", "转向助力泵", "方向助力泵"),
  part("AC Compressor", "空调压缩机", "冷气泵"),
  part("AC Condenser", "冷凝器"),
  part("Blower Motor", "鼓风机"),
  part("Heater Core", "暖风水箱"),
  part("Wiper Blade", "雨刮片", "雨刷"),
  part("Wiper Motor", "雨刮电机"),
  part("Washer Pump", "喷水电机"),
  part("Headlight", "大灯", "前照灯"),
  part("Tail Light", "尾灯"),
  part("Headlight Bulb", "大灯灯泡", "灯泡"),
  part("Mirror", "后视镜", "倒车镜"),
  part("Window Regulator", "玻璃升降器", "升降器"),
  part("Door Lock Actuator", "门锁电机", "门锁块"),
  part("Windshield", "挡风玻璃"),
  part("Bumper Cover", "保险杠皮", "保险杠"),
  part("Fender", "翼子板", "叶子板"),
  part("Hood", "引擎盖", "机盖"),
  part("TPMS Sensor", "胎压传感器"),
];

const CHINESE = /[\u3400-\u9fff]/;
const squash = (text: string) => text.replace(/\s+/g, "").toUpperCase();
const byChinese = new Map(PART_NAMES.flatMap((p) => p.zh.map((zh) => [squash(zh), p.en] as const)));

/** Names in which "rear" or "front" is part of what the thing is called, not where it goes. */
const KEPT = /\brear[\s-]*(main|view)\b/i;
const POSITION_WORDS: Record<string, PartPosition> = { front: "Front", rear: "Rear", 前: "Front", 后: "Rear", 後: "Rear" };

function chinesePosition(text: string): { rest: string; position: PartPosition } {
  const squashed = squash(text);
  // "后视镜" is a name of its own.
  if (byChinese.has(squashed)) return { rest: text, position: "" };
  const at = /^(前后|后前|[前后後])[左右]?/.exec(squashed) ?? /^[左右]([前后後])/.exec(squashed);
  if (!at) return { rest: text, position: "" };
  return { rest: text.replace(/^\s*[左右]?\s*(前后|后前|[前后後])\s*[左右]?\s*/, ""), position: POSITION_WORDS[at[1]] ?? "" };
}

/** "front brake pad" or "前刹车片" → the name to search for and where it goes. Both ends, or neither, is no position. */
export function readPartName(text: string): { name: string; position: PartPosition } {
  let name = text.trim();
  let position: PartPosition = "";
  if (CHINESE.test(name)) ({ rest: name, position } = chinesePosition(name));
  if (!position && !KEPT.test(name)) {
    const found = [...new Set((name.match(/\b(front|rear)\b/gi) ?? []).map((w) => POSITION_WORDS[w.toLowerCase()]))];
    const rest = name.replace(/\b(front|rear)\b(\s*(and|&|\/|\+))?/gi, " ").replace(/\s+/g, " ").trim();
    if (found.length && rest) {
      name = rest;
      position = found.length === 1 ? found[0] : "";
    }
  }
  return { name: byChinese.get(squash(name)) ?? name, position };
}

export const withPosition = (position: PartPosition, name: string) => [position, name].filter(Boolean).join(" ");

export interface PartSuggestion {
  /** What goes into the search box. */
  value: string;
  zh: string;
}

/** Names matching what has been typed so far; a position already typed is kept. */
export function suggestParts(typed: string, limit = 8): PartSuggestion[] {
  const { name, position } = readPartName(typed);
  // Nothing but a position yet ("front", "前"): no name to match.
  if (!name || /^(front|rear|[前后後左右])$/i.test(name)) return [];
  const chinese = CHINESE.test(name);
  const query = chinese ? squash(name) : name.toLowerCase();
  if (!chinese && query.length < 2) return [];
  const words = query.split(" ");
  const ranked = PART_NAMES.flatMap((p) => {
    const en = p.en.toLowerCase();
    let rank = -1;
    if (chinese) {
      const hit = p.zh.map(squash).find((zh) => zh.includes(query));
      if (hit) rank = hit.startsWith(query) ? 0 : 1;
    } else if (en.startsWith(query)) rank = 0;
    else if (words.every((w) => en.split(" ").some((e) => e.startsWith(w)))) rank = 1;
    else if (p.en === name) rank = 0;
    return rank < 0 ? [] : [{ rank, value: withPosition(position, p.en), zh: p.zh[0] }];
  });
  return ranked
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .filter((s) => s.value.toLowerCase() !== typed.trim().toLowerCase())
    .map(({ value, zh }) => ({ value, zh }));
}
