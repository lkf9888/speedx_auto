import type { Dictionary } from "./en";
import { zhCNAutoRepair } from "@/i18n/repair-copy";

export const zhCN: Dictionary = {
  meta: {
    siteName: "SPEEDX AUTO 速驰汽车",
    tagline: "列治文 Turo 车辆托管与汽车维修",
    description:
      "SPEEDX AUTO 为车主提供 Turo 车辆托管，并在列治文 YVR 附近提供机械检查与维修。可通过 WhatsApp、电话或微信联系。",
  },
  nav: {
    home: "首页",
    rent: "租车",
    hosting: "车辆托管",
    autoRepair: "汽车维修",
    services: "服务项目",
    about: "关于我们",
    contact: "联系我们",
    turoListings: "查看 Turo 车队",
    cta: "托管我的车",
    staff: {
      label: "员工登录",
      menuTitle: "内部系统",
      apps: {
        carwash: {
          name: "洗车棚拍照系统",
          description: "车况存证照片记录",
        },
        gps: {
          name: "车队定位",
          description: "车辆实时位置与历史轨迹",
        },
        repair: {
          name: "维修工作台",
          description: "内部报价：进价、毛利与完整零件选项",
        },
      },
    },
  },
  rent: {
    metaTitle: "列治文租车",
    metaDescription:
      "直接在 SPEEDX AUTO 官网订车：选日期、看全部费用、在线付款、在线签租车合同。取车地点在列治文 2980 Number 3 Rd，靠近温哥华机场。",
    frameTitle: "SPEEDX AUTO 租车预订",
    openFull: "在新窗口打开租车页面",
    loading: "正在加载可租车辆…",
  },
  cta: {
    contactWeChat: "加微信",
    wechatCopied: "已复制",
    wechatCopyFailed: "复制失败，请手动复制微信号",
    callNow: "立即致电",
    whatsapp: "WhatsApp",
    email: "发邮件",
    aiQuote: "联系AI助手获得立即报价",
    viewTuroFleet: "浏览我们的 Turo 车队",
    becomeHost: "托管我的车辆",
    learnMore: "了解更多",
    getStarted: "立即开始",
    openInMaps: "用谷歌地图打开",
  },
  consent: {
    title: "您的隐私选择",
    description:
      "请选择是否允许 SPEEDX AUTO 使用 Google 和 Meta（Facebook、Instagram）衡量 Cookie，以了解网站访问、广告和联系按钮的点击情况。",
    accept: "接受",
    decline: "拒绝",
    privacyLink: "隐私详情",
  },
  privacy: {
    metaTitle: "隐私与数据衡量选择",
    metaDescription:
      "了解 SPEEDX AUTO 如何在本网站使用同意选择和联系按钮点击衡量。",
    eyebrow: "隐私",
    title: "隐私与数据衡量选择",
    intro:
      "本页面说明 SPEEDX AUTO 使用的有限网站衡量功能，以及您可以作出的选择。",
    lastUpdated: "更新于 2026 年 10 月 13 日",
    sections: [
      {
        title: "您的选择",
        body: "首次访问时，您可以接受或拒绝 Google 和 Meta 衡量存储。默认状态为拒绝。您的选择仅适用于本网站，不代表您同意我们主动联系您。",
      },
      {
        title: "Google 数据衡量",
        body: "网站使用 Google Analytics 4 统计访问量，并了解页面、联系按钮和表单的使用情况，同时保留现有 Google Ads 目标。Consent Mode v2 会先将广告和分析存储设为拒绝，之后仅根据您的选择更新：如果您在首次访问时的 cookie 选择中拒绝，您的设备上不会存储分析或广告 cookie，Google 只会收到不含 cookie 标识的有限信号，例如页面地址。本网站发送给 Google Analytics 的事件不包含您的姓名、电话、微信号、邮箱或聊天内容；对于表单，只记录有人使用过表单，不记录您填写的内容。Google Analytics 还会记录页面地址（包括您来源链接中的推广标记）、设备类型和大致位置等标准信息。",
      },
      {
        title: "Meta（Facebook 和 Instagram）数据衡量",
        body: "如果您选择接受，网站会加载 Meta Pixel，让 SPEEDX AUTO 衡量来自 Facebook 和 Instagram 广告的访问。它会记录页面浏览、联系按钮点击（只包括联系方式和页面类型），以及有人提交了估价或预约（只记录发生了这件事和页面类型），不会把您的姓名、电话或聊天内容发送给 Meta。如果您选择拒绝，Meta Pixel 不会加载。",
      },
      {
        title: "联系按钮点击事件",
        body: "当您点击 WhatsApp、电话、微信或电子邮件时，网站会记录联系方式、页面意图、语言、按钮位置和页面路径。一次点击并不代表已经发生对话、预约或成交。",
      },
      {
        title: "已保存的偏好",
        body: "浏览器只会在 speedx-consent-v1 中保存您选择的接受或拒绝状态。SPEEDX AUTO 不会在该偏好中存放付款、身份或车辆资料。",
      },
      {
        title: "托管收益估算",
        body: "在托管页面查看收益估算时，您需要提供电话或微信号（姓名选填）；SPEEDX AUTO 会通过电子邮件收到这些信息，以及车辆、所显示的估算和对话内容，以便团队跟进。您的姓名和联系方式不会发送给人工智能服务。对话内容会发送到 Anthropic 的 Claude 人工智能服务以生成回复，因此请不要在聊天框里输入您的电话或微信号。网站会记录联系表单曾经显示（只包括页面类型和语言），以及您提交时发生了一次托管咨询；如果您接受了衡量，还会告诉 Google Ads 和 Meta 有一次咨询，不包含您的姓名、联系方式或聊天内容。网站只在内存中保留对话几个小时用于显示估算，之后不再保留，您的浏览器也不会保存。",
      },
      {
        title: "维修估价助手",
        body: "在汽车维修页面上查看估价助手给出的报价时，您需要提供姓名和电话；SPEEDX AUTO 会收到这些信息，以及所显示估价的车辆、维修项目和价格区间，以便团队跟进。您的姓名和电话不会发送给人工智能服务。对话内容会发送到 Anthropic 的 Claude 人工智能服务以生成回复，车辆年份、品牌、型号、VIN 和所需维修项目会在我们零件供应商的目录中查询。如果您预约到店时间，预约时间会连同姓名和电话通过电子邮件发送给团队。当您离开页面或 10 分钟未回复时，对话内容、AI 生成的对话摘要以及您的姓名和电话会通过电子邮件发送给 SPEEDX AUTO 团队以便跟进；未留下姓名和电话的对话不会发送邮件。此后网站不再保留对话，您的浏览器也不会保存。",
      },
      {
        title: "更改选择",
        body: "在网站加入偏好管理功能前，您可以清除浏览器中本网站的存储数据并重新加载页面，再次作出选择。您也可以通过联系页面上的方式联系我们。",
      },
    ],
  },
  autoRepair: zhCNAutoRepair,
  hostingEstimate: {
    cta: "免费估算我的车能赚多少",
    eyebrow: "AI 租金估算",
    title: "您的车放 Turo，一年能赚多少？",
    intro: "告诉助手您的车型和年份，它会按 SPEEDX 托管、扣除管理费后，估算未来 12 个月您能拿到的净收益。",
    assistantStatus: "AI 租金估算助手",
    greeting: "您好！想把哪辆车放到 Turo 上？告诉我车的年份、品牌和型号（例如 2021 丰田 RAV4），我帮您估算未来 12 个月能赚多少。",
    starters: ["2021 丰田 RAV4", "2019 本田 Odyssey", "2022 特斯拉 Model 3"],
    placeholder: "例如：2020 本田 CR-V",
    send: "发送",
    reset: "重新开始",
    reviewNote: "车辆是否接收、预估收益、托管费用及车主责任，都会在签署协议前逐项确认。",
    privacyNote: "回复由 Claude 生成。估算基于 SPEEDX 在大温地区的真实 Turo 订单，不代表收益保证。",
    status: {
      thinking: "思考中…",
      estimating: "正在估算收益…",
    },
    errors: {
      busy: "请求太多，请过几分钟再试，或通过 WhatsApp 联系我们。",
      unavailable: "估算助手暂时不可用，请通过 WhatsApp 或电话联系我们。",
      empty: "抱歉，这个问题我答不上来，请通过 WhatsApp 或电话联系我们。",
    },
    gate: {
      title: "您的收益估算已经准备好了",
      scope: "估算的是未来 12 个月扣除我们管理费后的净收入，不含你自己的保险、保养和折旧。",
      intro: "留下电话或微信号即可查看。我们仅用于就托管您的车与您联系。",
      name: "称呼（选填）",
      contact: "电话或微信号",
      submit: "查看估算",
      consent: "继续即表示您同意 SPEEDX AUTO 就本次估算，通过您留下的联系方式与您联系。您的联系方式不会提供给人工智能服务。",
      invalidContact: "请输入电话号码（10–15 位数字）或微信号（4–40 位字母、数字、下划线或短横线）。",
      failed: "暂时无法显示估算，请重试，或通过 WhatsApp 联系我们。",
    },
    report: {
      title: "未来 12 个月预估净收益",
      annual: "12 个月合计",
      range: "常见区间",
      monthly: "月均",
      afterFee: "您到手的净收益，已扣除 SPEEDX 管理费",
      basisObserved: "我们托管过这个车型。",
      basisSimilar: "按我们托管的相近车型估算。",
      notesTitle: "说明",
      notes: ["未扣除车主自付的成本（保险、保养、折旧等）。", "基于 SPEEDX 在大温地区的真实 Turo 订单，按车辆全时段可出租计算。", "仅为估算，不代表收益保证；签约前我们会先看车评估。"],
      months: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
      whatsapp: "WhatsApp 联系我们",
      call: "打电话",
    },
  },
  repairChat: {
    gate: {
      chatAsk: "好的，麻烦留个电话或邮箱，我帮您查一下维修费用，另外会送您一张 $10 优惠券。",
      chatAskTeaser: "{teaser}留个电话或邮箱，我把完整报价发给您，另外送您一张 $10 优惠券。",
      chatAskPlain: "好的，麻烦留个电话或邮箱，我帮您查一下维修费用。",
      chatAskTeaserPlain: "{teaser}留个电话或邮箱，我把完整报价发给您。",
      chatAskAppointment: "没问题，我帮您转达！麻烦留个电话或邮箱，店里好跟您确认时间。",
      chatAskCallback: "好的！直接在这里输入您的电话或邮箱，店里会尽快联系您。",
      chatAskAgain: "查看报价还需要您的电话或邮箱，直接在这里输入就行，也可以用 WhatsApp 联系我们。",
      couponEmailed: "谢谢！$10 优惠码已发到您的邮箱。",
      couponTexted: "谢谢！$10 优惠码已用短信发给您。",
      couponFromStaff: "谢谢！店员会尽快把 $10 优惠码发给您。",
      couponApplied: "估价里已经帮您减掉了。",
      teaserTire: "补胎一般 {range}，看轮胎情况，欢迎随时来店里。",
      teaserOil: "您这台车换机油大约 {range}（未含税）。",
      whatsappPrompt: "不想留电话？",
      whatsappButton: "直接用 WhatsApp 联系我们",
      whatsappIntro: "您好 SPEEDX，我在你们网站上用在线估价，想直接在这里聊。",
      consent: "发送您的电话或邮箱，即表示您同意 SPEEDX AUTO 就此事通过电话、WhatsApp、短信或邮件与您联系；回复 STOP 可随时退订。您的联系方式不会提供给人工智能服务。",
      failed: "暂时无法显示报价，请重试，或通过 WhatsApp 联系我们。",
    },
    callback: {
      offer: "不方便打字？留个电话，师傅直接打给您。",
      button: "请师傅回电",
      thanks: "收到！店里会尽快给您回电。营业时间内一般很快，下班后会在下一个工作日联系您。",
    },
    greeting: "您好！告诉我车的年份、品牌、型号和哪里出了问题，我马上给您估个价。提供 VIN 车架号或照片会更准。",
    assistantStatus: "AI 维修助手",
    demo: {
      label: "报价示例",
      caption: "以下是估价结果的样式，价格来自一次真实查询，仅作示例。",
      partsLine: "零件 · 共 {count} 种货品可选",
      partsLineOne: "零件 · 1 种货品",
      remarksTitle: "备注",
      remarkReference: "仅供参考，不是正式报价。",
      remarkRange: "价格存在浮动空间（约上下 10%），具体实际价格以店铺员工报价为准。",
      stamp: "示例",
    },
    eyebrow: "在线估价",
    title: "描述车辆问题，马上得到参考价",
    intro: "告诉助手您的车型和故障现象。它会分析可能的原因并给出零件和维修参考估价。",
    placeholder: "例如：2019 凯美瑞 LE，刹车时有摩擦声",
    send: "发送",
    photo: {
      add: "添加照片",
      remove: "移除照片",
      tip: "可以拍 VIN 铭牌、轮胎侧面或仪表盘故障灯发过来（每条最多 2 张）。照片只用来回答你，不会保存。",
      failed: "这个文件发不了，请选照片（JPG 或 PNG）或直接截图。",
      max: "每条消息最多 2 张照片。",
      sent: "照片",
    },
    reset: "重新开始",
    starters: [
      "刹车时有尖锐的响声",
      "发动机故障灯亮了",
      "2018 本田思域 LX 换前刹车片多少钱？",
    ],
    status: {
      thinking: "思考中…",
      vehicle: "正在查询车型…",
      services: "正在查询标准工时…",
      estimate: "正在计算零件和工时…",
    },
    estimate: {
      title: "参考报价",
      vehicle: "车辆",
      labor: "工时",
      hoursUnit: "小时",
      parts: "零件选项（标价）",
      laborOnly: "未查到零件标价，零件费到店确认",
      inStock: "本地有货",
      total: "预计总价",
      beforeTax: "未含税",
      notIncluded: "工时说明",
      mayNeed: "可能还需要",
      disclaimer: "仅供参考，不是正式报价。最终价格以到店检查为准。",
      screenshotTip: "建议截图保存此报价，到店维修时出示即可（报价编号 {id}）。",
      date: "报价日期",
      book: "WhatsApp 预约",
      call: "打电话",
      flatOptions: "一口价选项",
      tireOptions: "轮胎选项（含安装，每条 × 条数）",
      teamQuoteTitle: "需人工报价",
      teamQuote: "这项需要由店里单独报价。请通过 WhatsApp 或电话联系我们，我们会尽快回复价格。",
    },
    whatsappIntro: "您好 SPEEDX，我是{name}，我在网上得到一个参考报价",
    whatsappIntroNoName: "您好 SPEEDX，我在网上得到一个参考报价",
    errors: {
      busy: "当前请求太多，请几分钟后再试，或直接通过 WhatsApp 联系我们。",
      unavailable: "估价助手暂时不可用，请通过 WhatsApp 或电话联系我们。",
      empty: "抱歉，这个问题我没能回答。请通过 WhatsApp 或电话联系我们，团队会协助您。",
    },
    booking: {
      title: "预约到店时间",
      screenshot: "别忘了先截图保存上面的报价，到店时出示即可。",
      intro: "选一个方便的日期和时间，店里会通过电话或 WhatsApp 跟您确认。",
      hours: "网上可约时段：周一至周六 11:00–17:00，法定节假日除外。营业时间为 10:00–18:30，其他时间请通过 WhatsApp 或电话预约。",
      pickDate: "选择日期",
      pickTime: "选择时间",
      prevMonth: "上个月",
      nextMonth: "下个月",
      weekdays: ["日", "一", "二", "三", "四", "五", "六"],
      submit: "提交预约",
      sending: "正在提交…",
      done: "已收到您的预约请求：{slot}。店里会尽快通过电话或 WhatsApp 跟您确认。",
      taken: "这个时间已经不能预约了，请换一个时间。",
      failed: "抱歉，预约没有提交成功。请通过 WhatsApp 或电话预约。",
      loading: "正在加载可预约时间…",
      none: "目前网上没有可预约的时间，请通过 WhatsApp 或电话联系我们。",
    },
    capped: "看到您今天已经多次联系我们了，谢谢您的信任！如果还有更多问题，欢迎直接致电店里 {phone}（也可以 WhatsApp），我们会为您详细介绍服务细节。",
    privacyNote: "回复由 Claude 生成。汽车故障原因多变，尽量将问题描述得越详细越好，AI 能够给您提供更精准的报价。",
  },
  hero: {
    eyebrow: "列治文 Turo 车辆托管 · 2021 年创立",
    title: "让您闲置的爱车每月帮您赚钱",
    subtitle:
      "SPEEDX AUTO 目前管理 100+ 辆车，公开 Turo 账户已完成 5,000+ 次行程。列治文 YVR 附近团队为符合条件的车辆协调上架、定价、租客沟通、清洁、交接、保养和理赔资料。",
    primaryCta: "立即托管我的车",
    secondaryCta: "查看 Turo 车队",
    stat1: "2021",
    stat1Label: "列治文创立",
    stat2: "100+",
    stat2Label: "在管车辆",
    stat3: "5,000+",
    stat3Label: "完成订单",
    stat4: "24/7",
    stat4Label: "全天候交车",
  },
  process: {
    eyebrow: "运作流程",
    title: "四步走 —— 闲置爱车变每月收益",
    subtitle: "我们按明确流程协调日常托管事务，车主无需亲自处理每项常规工作。",
    steps: [
      {
        title: "1. 把车交给我们",
        body: "把车开到列治文门店（毗邻 YVR 机场），签一次合同、交一次钥匙，就完成了。",
      },
      {
        title: "2. 全车检查与保养",
        body: "团队先检查车辆、确认需要的保养与准备工作，再安排车辆进入托管项目。",
      },
      {
        title: "3. 出租给租客，收取租金",
        body: "车辆进入项目后，我们按照协议协调上架、预订、交接、清洁与理赔资料。",
      },
      {
        title: "4. 查看报表与结算",
        body: "按照车辆托管协议查看行程记录、月度报表和结算信息。",
      },
    ],
  },
  video: {
    eyebrow: "宣传视频",
    title: "认识 SPEEDX AUTO",
    subtitle: "一分钟了解我们的列治文车辆托管业务。",
  },
  advantages: {
    title: "为什么车主选择 SPEEDX",
    subtitle:
      "专业化的 Turo 托管团队，提供可查看的运营记录、明确流程与按车辆制定的方案。",
    items: [
      {
        title: "100+ 辆在管车辆",
        body: "成熟的运营团队负责上架准备、定价、租客沟通、清洁、交接、维护协调与理赔资料。",
      },
      {
        title: "5,000+ 次公开 Turo 行程",
        body: "我们的公开 Turo 账户显示已完成 5,000+ 次行程，车主可以直接查看这项运营记录。",
      },
      {
        title: "前店后厂一体化",
        body: "前店后厂模式让适合当前范围的保养、检查与维修工作可在同一列治文地点协调。",
      },
      {
        title: "按车辆制定托管方案",
        body: "托管范围和费用取决于车辆及服务级别，签约前会向车主说明具体安排。",
      },
      {
        title: "紧邻温哥华机场",
        body: "列治文门店靠近 YVR 国际机场，可为符合条件的订单安排取车与送车。",
      },
      {
        title: "24 小时交车服务",
        body: "全天候交车服务。红眼航班、清晨取车、深夜还车 —— 我们全部覆盖，您完全不用操心。",
      },
    ],
  },
  hosting: {
    heroTitle: "面向车主的 Turo 车辆托管",
    heroSubtitle:
      "SPEEDX AUTO 为符合条件的车辆协调 Turo 日常运营；车主保留车辆所有权，并按约定获取报表与结算。",
    answerSummary:
      "我们帮你把车放到 Turo 上出租：上架、定价、和客人沟通、清洁、送车、保养协调；出了损坏，我们协助报案、准备理赔材料。车还是你的，按合同拿报表和结算。",
    metaTitle: "温哥华 Turo 车辆托管｜列治文近机场｜SPEEDX 速驰汽车",
    metaDescription:
      "把闲置的车交给我们放到 Turo 出租：上架、定价、清洁、送车、保养协调。在管 {fleet} 台、{trips} 次行程。免费估算你的车能赚多少。",
    trust: {
      cars: "在管 {fleet} 台车",
      trips: "{trips} 次 Turo 行程",
      since: "{year} 年起",
      where: "列治文，近 YVR 机场",
      turoProfile: "查看我们的 Turo 主页",
    },
    contactAlt: "想先聊聊？",
    serviceAreaTitle: "托管服务区域",
    serviceAreaBody:
      "我们的车辆运营地点位于列治文 YVR 附近，主要服务大温地区车主；BC 省其他地区的车辆可在评估运输安排和车辆条件后决定是否接收。",
    lastUpdated: "更新于 2026 年 12 月 10 日",
    whoItsFor: {
      title: "谁适合托管？",
      subtitle: "如果您属于以下任意一种情况，我们建议您联系我们。",
      items: [
        {
          title: "经常往返异地 / 长期不住温哥华的车主",
          body: "您一年中有相当时间在温哥华以外生活或频繁出差，爱车闲置在车库内每天都在贬值。交给我们上架，您在外时同样有租金收入。",
        },
        {
          title: "不想再亲自打理的 Turo 车主",
          body: "您已在 Turo 上运营，但希望有人协助沟通、清洁、交接与维护协调。可先联系我们评估车辆是否适合托管。",
        },
        {
          title: "正在比较托管方案的车主",
          body: "您已有车辆，希望了解托管模式是否适合车辆状况、所在位置、使用计划和运营成本。",
        },
      ],
    },
    whatIsTuro: {
      title: "第一次接触 Turo？一文读懂",
      subtitle:
        "Turo 是北美最大的点对点汽车分享平台，被称为「汽车界的 Airbnb」。车主在平台上架车辆，游客和本地人可以按小时、按天、按周租用。",
      points: [
        {
          title: "车主获得租金收入",
          body: "符合条件的车辆可在获得预订时产生租金收入；实际净结果取决于需求、定价、成本、维护和停运时间。",
        },
        {
          title: "保险与付款由 Turo 处理",
          body: "付款和可选保障计划由 Turo 平台管理。加入前，车主应查看 Turo 当前条款、除外责任、自付额与适用条件。",
        },
        {
          title: "租客通过 App 下单",
          body: "旅客直接通过 Turo 网站和 App 预订。像我们这样的托管商负责取送、清洁、加油、维护等所有环节。",
        },
        {
          title: "所有事情我们都替您搞定",
          body: "专业拍照、动态定价、租客沟通、机场交车、清洁加油、定期保养、理赔处理 —— 全部由我们团队负责。",
        },
      ],
    },
    howItWorks: {
      title: "SPEEDX 托管流程",
      steps: [
        {
          num: "01",
          title: "告诉我们您的车",
          body: "发送车辆年份、品牌、型号、里程、车况和照片；我们会评估车辆，并沟通针对该车辆的收益预估。",
        },
        {
          num: "02",
          title: "签约并交付钥匙",
          body: "签约前请确认托管范围、费用、双方责任、报表与终止条款；车辆所有权始终属于车主。",
        },
        {
          num: "03",
          title: "上架、清洁、交付、赚钱",
          body: "我们按照托管协议准备上架，并协调定价、预约交接、清洁和维护。",
        },
        {
          num: "04",
          title: "每月结算收款",
          body: "按照托管协议中的报表与付款条款查看月度记录和结算。",
        },
      ],
    },
    faq: {
      title: "常见问题",
      items: [
        {
          q: "你们接收什么样的车辆？",
          a: "我们接收大部分车况良好、车龄一般在 10 年以内的轿车、SUV、皮卡、电动车及豪华车型。请将您的车辆详情发给我们以获取具体评估。",
        },
        {
          q: "保养和维修由谁承担？",
          a: "保养和维修责任、授权流程及价格以车辆托管协议为准。与 Turo 行程相关的损坏如何处理，取决于具体行程、所选保障计划、Turo 当前条款、适用条件和证明资料。",
        },
        {
          q: "我的车每月能赚多少？",
          a: "收益取决于车型、季节、需求、定价、行程成本和停运时间。请发送车型、里程与车况以获取针对车辆的预估；任何预估都不代表保证回报。",
        },
        {
          q: "托管费率是多少？",
          a: "托管费用取决于车型和服务档次。请发送车辆资料，我们会在您决定前说明建议的服务范围和价格。",
        },
        {
          q: "如何结束车辆托管？",
          a: "车辆所有权始终属于车主。终止托管所需的通知期限和操作步骤以已签署协议为准，请在加入前确认相关条款。",
        },
        {
          q: "车辆受损怎么办？",
          a: "损坏处理取决于具体行程、所选保障计划、Turo 当前条款与证明资料。我们协助协调申报，并确认维修是否符合车间当前服务范围。",
        },
      ],
    },
    closingCta: {
      title: "准备好让爱车帮您赚钱了吗？",
      subtitle: "获取针对您车辆的收益预估。可通过微信、WhatsApp 或电话联系我们。",
    },
  },
  pillars: {
    title: "SPEEDX AUTO 的两项核心服务",
    subtitle: "车辆托管是我们的主要业务；列治文机械车间也为本地车主及托管车队提供服务。",
    hosting: {
      title: "Turo 车辆托管",
      body: "适合希望由团队协调上架、租客沟通、清洁、交接、维护与理赔资料的合格车辆车主。",
      cta: "了解车辆托管",
      href: "/hosting",
    },
    repair: {
      title: "列治文汽车维修",
      body: "在 YVR 附近提供先检查后建议的保养、刹车、故障灯诊断及悬挂转向服务。",
      cta: "了解汽车维修",
      href: "/auto-repair",
    },
  },
  services: {
    heroTitle: "车辆托管与汽车维修",
    heroSubtitle:
      "按需求选择服务：面向符合条件车辆的 Turo 托管、面向大温车主的机械维修，或浏览我们的公开 Turo 车队。",
    items: [
      {
        title: "Turo 租车",
        body: "浏览我们公开 Turo 账户上的车辆；每辆车的取车与送车选项以对应页面为准。",
        ctaLabel: "查看车队",
        external: true,
      },
      {
        title: "Turo 车队托管",
        body: "面向符合条件车辆的托管：上架、定价、清洁、交付、维护协调与理赔资料。",
        ctaLabel: "托管我的车",
      },
      {
        title: "机械维修",
        body: "列治文车间提供先检查后建议的保养、刹车、故障灯诊断及悬挂转向服务。",
        ctaLabel: "预约保养",
      },
      {
        title: "车身维修与烤漆",
        body: "请发送车辆资料和照片，团队确认当前是否能承接所需的车身维修项目。",
        ctaLabel: "获取估价",
      },
    ],
  },
  contact: {
    heroTitle: "联系我们",
    heroSubtitle:
      "想了解车辆托管、预订租车或预约维修？用您习惯的方式联系我们 —— 回复迅速。",
    wechat: {
      title: "华人首选 —— 微信",
      body: "微信搜索下方微信号，添加后留言即可快速获得中文回复。",
      wechatId: "SPEEDX2020",
      scanLabel: "微信号",
    },
    whatsapp: {
      title: "WhatsApp",
      body: "通过 WhatsApp 随时联系我们 —— 支持中英文。",
    },
    phone: {
      title: "电话",
      body: "营业时间致电我们 —— 周一至周六 10:00 - 18:30。",
    },
    email: {
      title: "邮箱",
      body: "发邮件给我们 —— 24 小时内回复。",
    },
    location: {
      title: "到店地址",
      body: "2980 Number 3 Rd, Richmond, BC V6X 2B3 —— 距温哥华国际机场车程 10 分钟以内。",
      hours: "周一至周六 · 10:00 - 18:30",
    },
  },
  about: {
    heroTitle: "关于 SPEEDX AUTO",
    heroSubtitle:
      "位于列治文 YVR 附近的 Turo 车辆托管团队和机械服务中心，为车主与本地维修客户提供服务。",
    story: {
      title: "我们的故事",
      paragraphs: [
        "SPEEDX AUTO 于 2021 年诞生在列治文。创立初衷很简单：大多数 Turo 车主被第三方维修厂高昂的费用、缓慢的出车速度和繁琐的运营细节拖累。我们反其道而行之 —— 打造一家前店后厂一体化的 Turo 运营中心。",
        "自 2021 年以来，我们的运营规模已发展到 100+ 辆在管车辆，公开 Turo 账户显示 5,000+ 次已完成行程。YVR 附近的位置支持按计划进行车辆交接，列治文车间负责适合当前服务范围的检查与维修。",
        "我们车队中的绝大多数车辆属于其他车主，他们把车交给我们托管。这份信任是我们最重要的资产。我们建立这家公司的使命，就是让持有一辆车重新变得有利可图 —— 无论您是候鸟型车主、投资人，还是想转手退出的 Turo 老玩家。",
      ],
    },
    values: {
      title: "我们相信",
      items: [
        {
          title: "透明",
          body: "清晰的费率、清晰的报表、清晰的沟通。零件和工时绝不加价。",
        },
        {
          title: "纵向整合",
          body: "前店 + 车间 + 车队 + 机场优势。全流程由我们掌控，给车主最可靠的服务。",
        },
        {
          title: "车主优先",
          body: "每一项政策、收费和流程都为提高车主收益而设计 —— 而非我们。",
        },
      ],
    },
  },
  footer: {
    rights: "版权所有。",
    tagline: "列治文 Turo 车辆托管与汽车维修。",
    quickLinks: "快速入口",
    contactInfo: "联系方式",
    address: "地址",
    hours: "营业时间",
    hoursValue: "周一至周六 · 10:00 - 18:30",
  },
};
