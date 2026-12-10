import type { Dictionary } from "./en";
import { zhTWAutoRepair } from "@/i18n/repair-copy";

export const zhTW: Dictionary = {
  meta: {
    siteName: "SPEEDX AUTO 速馳汽車",
    tagline: "列治文 Turo 車輛託管與汽車維修",
    description:
      "SPEEDX AUTO 為車主提供 Turo 車輛託管，並在列治文 YVR 附近提供機械檢查與維修。可透過 WhatsApp、電話或微信聯絡。",
  },
  nav: {
    home: "首頁",
    rent: "租車",
    hosting: "車輛託管",
    autoRepair: "汽車維修",
    services: "服務項目",
    about: "關於我們",
    contact: "聯絡我們",
    turoListings: "查看 Turo 車隊",
    cta: "託管我的車",
    staff: {
      label: "員工登入",
      menuTitle: "內部系統",
      apps: {
        carwash: {
          name: "洗車棚拍照系統",
          description: "車況存證照片記錄",
        },
        gps: {
          name: "車隊定位",
          description: "車輛即時位置與歷史軌跡",
        },
        repair: {
          name: "維修工作台",
          description: "內部報價：進價、毛利與完整零件選項",
        },
      },
    },
  },
  rent: {
    metaTitle: "列治文租車",
    metaDescription:
      "直接在 SPEEDX AUTO 官網訂車：選日期、看全部費用、線上付款、線上簽租車合約。取車地點在列治文 2980 Number 3 Rd，靠近溫哥華機場。",
    frameTitle: "SPEEDX AUTO 租車預訂",
    openFull: "在新視窗開啟租車頁面",
    loading: "正在載入可租車輛…",
  },
  cta: {
    contactWeChat: "加微信",
    wechatCopied: "已複製",
    wechatCopyFailed: "複製失敗，請手動複製微信號",
    callNow: "立即致電",
    whatsapp: "WhatsApp",
    email: "發郵件",
    aiQuote: "聯絡AI助手獲得即時報價",
    viewTuroFleet: "瀏覽我們的 Turo 車隊",
    becomeHost: "託管我的車輛",
    learnMore: "了解更多",
    getStarted: "立即開始",
    openInMaps: "用谷歌地圖開啟",
  },
  consent: {
    title: "您的隱私選擇",
    description:
      "請選擇是否允許 SPEEDX AUTO 使用 Google 和 Meta（Facebook、Instagram）衡量 Cookie，以了解網站造訪、廣告和聯絡按鈕的點擊情況。",
    accept: "接受",
    decline: "拒絕",
    privacyLink: "隱私詳情",
  },
  privacy: {
    metaTitle: "隱私與資料衡量選擇",
    metaDescription:
      "了解 SPEEDX AUTO 如何在本網站使用同意選擇和聯絡按鈕點擊衡量。",
    eyebrow: "隱私",
    title: "隱私與資料衡量選擇",
    intro:
      "本頁面說明 SPEEDX AUTO 使用的有限網站衡量功能，以及您可以作出的選擇。",
    lastUpdated: "更新於 2026 年 10 月 13 日",
    sections: [
      {
        title: "您的選擇",
        body: "首次造訪時，您可以接受或拒絕 Google 和 Meta 衡量儲存。預設狀態為拒絕。您的選擇僅適用於本網站，不代表您同意我們主動聯絡您。",
      },
      {
        title: "Google 資料衡量",
        body: "網站使用 Google Analytics 4 統計造訪量，並了解頁面、聯絡按鈕和表單的使用情況，同時保留現有 Google Ads 目標。Consent Mode v2 會先將廣告和分析儲存設為拒絕，之後僅根據您的選擇更新：如果您在首次造訪時的 cookie 選擇中拒絕，您的裝置上不會儲存分析或廣告 cookie，Google 只會收到不含 cookie 識別的有限訊號，例如頁面網址。本網站傳送給 Google Analytics 的事件不包含您的姓名、電話、微信號、電子郵件或聊天內容；對於表單，只記錄有人使用過表單，不記錄您填寫的內容。Google Analytics 還會記錄頁面網址（包括您來源連結中的推廣標記）、裝置類型和大致位置等標準資訊。",
      },
      {
        title: "Meta（Facebook 和 Instagram）資料衡量",
        body: "如果您選擇接受，網站會載入 Meta Pixel，讓 SPEEDX AUTO 衡量來自 Facebook 和 Instagram 廣告的造訪。它會記錄頁面瀏覽、聯絡按鈕點擊（只包括聯絡方式和頁面類型），以及有人提交了估價或預約（只記錄發生了這件事和頁面類型），不會把您的姓名、電話或聊天內容傳送給 Meta。如果您選擇拒絕，Meta Pixel 不會載入。",
      },
      {
        title: "聯絡按鈕點擊事件",
        body: "當您點擊 WhatsApp、電話、微信或電子郵件時，網站會記錄聯絡方式、頁面意圖、語言、按鈕位置和頁面路徑。一次點擊並不代表已經發生對話、預約或成交。",
      },
      {
        title: "已儲存的偏好",
        body: "瀏覽器只會在 speedx-consent-v1 中儲存您選擇的接受或拒絕狀態。SPEEDX AUTO 不會在該偏好中存放付款、身份或車輛資料。",
      },
      {
        title: "託管收益估算",
        body: "在託管頁面查看收益估算時，您需要提供電話或微信號（姓名選填）；SPEEDX AUTO 會透過電子郵件收到這些資料，以及車輛、所顯示的估算和對話內容，以便團隊跟進。您的姓名和聯絡方式不會傳送給人工智慧服務。對話內容會傳送到 Anthropic 的 Claude 人工智慧服務以產生回覆，因此請不要在聊天框裡輸入您的電話或微信號。網站會記錄聯絡表單曾經顯示（只包括頁面類型和語言），以及您提交時發生了一次託管諮詢；如果您接受了衡量，還會告訴 Google Ads 和 Meta 有一次諮詢，不包含您的姓名、聯絡方式或聊天內容。網站只在記憶體中保留對話幾個小時用於顯示估算，之後不再保留，您的瀏覽器也不會儲存。",
      },
      {
        title: "維修估價助手",
        body: "在汽車維修頁面上查看估價助手給出的報價時，您需要提供姓名和電話；SPEEDX AUTO 會收到這些資料，以及所顯示估價的車輛、維修項目和價格區間，以便團隊跟進。您的姓名和電話不會傳送給人工智慧服務。對話內容會傳送到 Anthropic 的 Claude 人工智慧服務以產生回覆，車輛年份、品牌、型號、VIN 和所需維修項目會在我們零件供應商的目錄中查詢。如果您預約到店時間，預約時間會連同姓名和電話透過電子郵件傳送給團隊。當您離開頁面或 10 分鐘未回覆時，對話內容、AI 產生的對話摘要以及您的姓名和電話會透過電子郵件傳送給 SPEEDX AUTO 團隊以便跟進；未留下姓名和電話的對話不會傳送郵件。此後網站不再保留對話，您的瀏覽器也不會保存。",
      },
      {
        title: "更改選擇",
        body: "在網站加入偏好管理功能前，您可以清除瀏覽器中本網站的儲存資料並重新載入頁面，再次作出選擇。您也可以透過聯絡頁面上的方式聯絡我們。",
      },
    ],
  },
  autoRepair: zhTWAutoRepair,
  hostingEstimate: {
    cta: "免費估算我的車能賺多少",
    eyebrow: "AI 租金估算",
    title: "您的車放 Turo，一年能賺多少？",
    intro: "告訴助手您的車型和年份，它會按 SPEEDX 託管、扣除管理費後，估算未來 12 個月您能拿到的淨收益。",
    assistantStatus: "AI 租金估算助手",
    greeting: "您好！想把哪輛車放到 Turo 上？告訴我車的年份、品牌和型號（例如 2021 Toyota RAV4），我幫您估算未來 12 個月能賺多少。",
    starters: ["2021 Toyota RAV4", "2019 Honda Odyssey", "2022 Tesla Model 3"],
    placeholder: "例如：2020 Honda CR-V",
    send: "傳送",
    reset: "重新開始",
    reviewNote: "車輛是否接收、預估收益、託管費用及車主責任，都會在簽署協議前逐項確認。",
    privacyNote: "回覆由 Claude 生成。估算基於 SPEEDX 在大溫地區的真實 Turo 訂單，不代表收益保證。",
    status: {
      thinking: "思考中…",
      estimating: "正在估算收益…",
    },
    errors: {
      busy: "請求太多，請過幾分鐘再試，或透過 WhatsApp 聯絡我們。",
      unavailable: "估算助手暫時無法使用，請透過 WhatsApp 或電話聯絡我們。",
      empty: "抱歉，這個問題我答不上來，請透過 WhatsApp 或電話聯絡我們。",
    },
    gate: {
      title: "您的收益估算已經準備好了",
      scope: "估算的是未來 12 個月扣除我們管理費後的淨收入，不含你自己的保險、保養和折舊。",
      intro: "留下電話或微信號即可查看。我們僅用於就託管您的車與您聯絡。",
      name: "稱呼（選填）",
      contact: "電話或微信號",
      submit: "查看估算",
      consent: "繼續即表示您同意 SPEEDX AUTO 就本次估算，透過您留下的聯絡方式與您聯絡。您的聯絡方式不會提供給人工智慧服務。",
      invalidContact: "請輸入電話號碼（10–15 位數字）或微信號（4–40 位字母、數字、底線或短橫線）。",
      failed: "暫時無法顯示估算，請重試，或透過 WhatsApp 聯絡我們。",
    },
    report: {
      title: "未來 12 個月預估淨收益",
      annual: "12 個月合計",
      range: "常見區間",
      monthly: "月均",
      afterFee: "您到手的淨收益，已扣除 SPEEDX 管理費",
      basisObserved: "我們託管過這個車型。",
      basisSimilar: "按我們託管的相近車型估算。",
      notesTitle: "說明",
      notes: ["未扣除車主自付的成本（保險、保養、折舊等）。", "基於 SPEEDX 在大溫地區的真實 Turo 訂單，按車輛全時段可出租計算。", "僅為估算，不代表收益保證；簽約前我們會先看車評估。"],
      months: ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"],
      whatsapp: "WhatsApp 聯絡我們",
      call: "打電話",
    },
  },
  repairChat: {
    gate: {
      chatAsk: "好的，麻煩留個電話或電郵，我幫您查一下維修費用，另外會送您一張 $10 優惠券。",
      chatAskTeaser: "{teaser}留個電話或電郵，我把完整報價傳給您，另外送您一張 $10 優惠券。",
      chatAskPlain: "好的，麻煩留個電話或電郵，我幫您查一下維修費用。",
      chatAskTeaserPlain: "{teaser}留個電話或電郵，我把完整報價傳給您。",
      chatAskAppointment: "沒問題，我幫您轉達！麻煩留個電話或電郵，店裡好跟您確認時間。",
      chatAskCallback: "好的！直接在這裡輸入您的電話或電郵，店裡會盡快聯絡您。",
      chatAskAgain: "查看報價還需要您的電話或電郵，直接在這裡輸入就行，也可以用 WhatsApp 聯絡我們。",
      couponEmailed: "謝謝！$10 優惠碼已寄到您的電郵。",
      couponTexted: "謝謝！$10 優惠碼已用簡訊傳給您。",
      couponFromStaff: "謝謝！店員會盡快把 $10 優惠碼傳給您。",
      couponApplied: "估價裡已經幫您減掉了。",
      teaserTire: "補胎一般 {range}，看輪胎情況，歡迎隨時來店裡。",
      teaserOil: "您這台車換機油大約 {range}（未含稅）。",
      whatsappPrompt: "不想留電話？",
      whatsappButton: "直接用 WhatsApp 聯絡我們",
      whatsappIntro: "您好 SPEEDX，我在你們網站上用線上估價，想直接在這裡聊。",
      consent: "傳送您的電話或電郵，即表示您同意 SPEEDX AUTO 就此事透過電話、WhatsApp、簡訊或電郵與您聯絡；回覆 STOP 可隨時退訂。您的聯絡方式不會提供給人工智慧服務。",
      failed: "暫時無法顯示報價，請重試，或透過 WhatsApp 聯絡我們。",
    },
    callback: {
      offer: "不方便打字？留個電話，師傅直接打給您。",
      button: "請師傅回電",
      thanks: "收到！店裡會盡快給您回電。營業時間內一般很快，下班後會在下一個工作日聯絡您。",
    },
    greeting: "您好！告訴我車的年份、品牌、型號和哪裡出了問題，我馬上給您估個價。提供 VIN 車身號碼或照片會更準。",
    assistantStatus: "AI 維修助手",
    demo: {
      label: "報價範例",
      caption: "以下是估價結果的樣式，價格來自一次真實查詢，僅作範例。",
      partsLine: "零件 · 共 {count} 款貨品可選",
      partsLineOne: "零件 · 1 款貨品",
      remarksTitle: "備註",
      remarkReference: "僅供參考，並非正式報價。",
      remarkRange: "價格存在浮動空間（約上下 10%），實際價格以店內員工報價為準。",
      stamp: "範例",
    },
    eyebrow: "線上估價",
    title: "描述車輛問題，馬上得到參考價",
    intro: "告訴助手您的車型和故障現象。它會分析可能的原因並給出零件和維修參考估價。",
    placeholder: "例如：2019 Camry LE，煞車時有摩擦聲",
    send: "傳送",
    photo: {
      add: "加入照片",
      remove: "移除照片",
      tip: "可以拍 VIN 銘牌、輪胎側面或儀表板故障燈傳過來（每則最多 2 張）。照片只用來回答你，不會保存。",
      failed: "這個檔案傳不了，請選照片（JPG 或 PNG）或直接截圖。",
      max: "每則訊息最多 2 張照片。",
      sent: "照片",
    },
    reset: "重新開始",
    starters: [
      "煞車時有尖銳的響聲",
      "引擎故障燈亮了",
      "2018 本田 Civic LX 換前煞車片多少錢？",
    ],
    status: {
      thinking: "思考中…",
      vehicle: "正在查詢車型…",
      services: "正在查詢標準工時…",
      estimate: "正在計算零件和工時…",
    },
    estimate: {
      title: "參考報價",
      vehicle: "車輛",
      labor: "工時",
      hoursUnit: "小時",
      parts: "零件選項（標價）",
      laborOnly: "未查到零件標價，零件費到店確認",
      inStock: "本地有貨",
      total: "預計總價",
      beforeTax: "未含稅",
      notIncluded: "工時說明",
      mayNeed: "可能還需要",
      disclaimer: "僅供參考，不是正式報價。最終價格以到店檢查為準。",
      screenshotTip: "建議截圖保存此報價，到店維修時出示即可（報價編號 {id}）。",
      date: "報價日期",
      book: "WhatsApp 預約",
      call: "打電話",
      flatOptions: "一口價選項",
      tireOptions: "輪胎選項（含安裝，每條 × 條數）",
      teamQuoteTitle: "需人工報價",
      teamQuote: "這項需要由店裡單獨報價。請透過 WhatsApp 或電話聯絡我們，我們會盡快回覆價格。",
    },
    whatsappIntro: "您好 SPEEDX，我是{name}，我在網上得到一個參考報價",
    whatsappIntroNoName: "您好 SPEEDX，我在網上得到一個參考報價",
    errors: {
      busy: "目前請求太多，請幾分鐘後再試，或直接透過 WhatsApp 聯絡我們。",
      unavailable: "估價助手暫時無法使用，請透過 WhatsApp 或電話聯絡我們。",
      empty: "抱歉，這個問題我沒能回答。請透過 WhatsApp 或電話聯絡我們，團隊會協助您。",
    },
    booking: {
      title: "預約到店時間",
      screenshot: "別忘了先截圖保存上面的報價，到店時出示即可。",
      intro: "選一個方便的日期和時間，店裡會透過電話或 WhatsApp 跟您確認。",
      hours: "網上可約時段：週一至週六 11:00–17:00，法定假日除外。營業時間為 10:00–18:30，其他時間請透過 WhatsApp 或電話預約。",
      pickDate: "選擇日期",
      pickTime: "選擇時間",
      prevMonth: "上個月",
      nextMonth: "下個月",
      weekdays: ["日", "一", "二", "三", "四", "五", "六"],
      submit: "送出預約",
      sending: "正在送出…",
      done: "已收到您的預約請求：{slot}。店裡會盡快透過電話或 WhatsApp 跟您確認。",
      taken: "這個時間已經無法預約了，請換一個時間。",
      failed: "抱歉，預約沒有送出成功。請透過 WhatsApp 或電話預約。",
      loading: "正在載入可預約時間…",
      none: "目前網上沒有可預約的時間，請透過 WhatsApp 或電話聯絡我們。",
    },
    capped: "看到您今天已經多次聯絡我們了，謝謝您的信任！如果還有更多問題，歡迎直接致電店裡 {phone}（也可以 WhatsApp），我們會為您詳細介紹服務細節。",
    privacyNote: "回覆由 Claude 生成。汽車故障原因多變，盡量將問題描述得越詳細越好，AI 能夠為您提供更精準的報價。",
  },
  hero: {
    eyebrow: "列治文 Turo 車輛託管 · 2021 年創立",
    title: "讓您閒置的愛車每月幫您賺錢",
    subtitle:
      "SPEEDX AUTO 目前管理 100+ 輛車，公開 Turo 帳戶已完成 5,000+ 次行程。列治文 YVR 附近團隊為符合條件的車輛協調上架、定價、租客溝通、清潔、交接、保養和理賠資料。",
    primaryCta: "立即託管我的車",
    secondaryCta: "查看 Turo 車隊",
    stat1: "2021",
    stat1Label: "列治文創立",
    stat2: "100+",
    stat2Label: "在管車輛",
    stat3: "5,000+",
    stat3Label: "完成訂單",
    stat4: "24/7",
    stat4Label: "全天候交車",
  },
  process: {
    eyebrow: "運作流程",
    title: "四步走 —— 閒置愛車變每月收益",
    subtitle: "我們按明確流程協調日常託管事務，車主無需親自處理每項常規工作。",
    steps: [
      {
        title: "1. 把車交給我們",
        body: "把車開到列治文門店（毗鄰 YVR 機場），簽一次合約、交一次鑰匙，就完成了。",
      },
      {
        title: "2. 全車檢查與保養",
        body: "團隊先檢查車輛、確認需要的保養與準備工作，再安排車輛進入託管項目。",
      },
      {
        title: "3. 出租給租客，收取租金",
        body: "車輛進入項目後，我們按照協議協調上架、預訂、交接、清潔與理賠資料。",
      },
      {
        title: "4. 查看報表與結算",
        body: "按照車輛託管協議查看行程記錄、月度報表和結算資訊。",
      },
    ],
  },
  video: {
    eyebrow: "宣傳影片",
    title: "認識 SPEEDX AUTO",
    subtitle: "一分鐘了解我們的列治文車輛託管業務。",
  },
  advantages: {
    title: "為什麼車主選擇 SPEEDX",
    subtitle:
      "專業化的 Turo 託管團隊，提供可查看的運營記錄、明確流程與按車輛制定的方案。",
    items: [
      {
        title: "100+ 輛在管車輛",
        body: "成熟的運營團隊負責上架準備、定價、租客溝通、清潔、交接、維護協調與理賠資料。",
      },
      {
        title: "5,000+ 次公開 Turo 行程",
        body: "我們的公開 Turo 帳戶顯示已完成 5,000+ 次行程，車主可以直接查看這項運營記錄。",
      },
      {
        title: "前店後廠一體化",
        body: "前店後廠模式讓適合目前範圍的保養、檢查與維修工作可在同一列治文地點協調。",
      },
      {
        title: "按車輛制定託管方案",
        body: "託管範圍和費用取決於車輛及服務級別，簽約前會向車主說明具體安排。",
      },
      {
        title: "緊鄰溫哥華機場",
        body: "列治文門店靠近 YVR 國際機場，可為符合條件的訂單安排取車與送車。",
      },
      {
        title: "24 小時交車服務",
        body: "全天候交車服務。紅眼航班、清晨取車、深夜還車 —— 我們全部覆蓋，您完全不用操心。",
      },
    ],
  },
  hosting: {
    heroTitle: "面向車主的 Turo 車輛託管",
    heroSubtitle:
      "SPEEDX AUTO 為符合條件的車輛協調 Turo 日常運營；車主保留車輛所有權，並按約定獲取報表與結算。",
    answerSummary:
      "我們幫你把車放到 Turo 上出租：上架、定價、和客人溝通、清潔、送車、保養協調；出了損壞，我們協助報案、準備理賠資料。車還是你的，按合約拿報表和結算。",
    metaTitle: "溫哥華 Turo 車輛託管｜列治文近機場｜SPEEDX 速馳汽車",
    metaDescription:
      "把閒置的車交給我們放到 Turo 出租：上架、定價、清潔、送車、保養協調。在管 {fleet} 台、{trips} 次行程。免費估算你的車能賺多少。",
    trust: {
      cars: "在管 {fleet} 台車",
      trips: "{trips} 次 Turo 行程",
      since: "{year} 年起",
      where: "列治文，近 YVR 機場",
      turoProfile: "查看我們的 Turo 主頁",
    },
    contactAlt: "想先聊聊？",
    serviceAreaTitle: "託管服務區域",
    serviceAreaBody:
      "我們的車輛運營地點位於列治文 YVR 附近，主要服務大溫地區車主；BC 省其他地區的車輛可在評估運輸安排和車輛條件後決定是否接收。",
    lastUpdated: "更新於 2026 年 12 月 10 日",
    whoItsFor: {
      title: "誰適合託管？",
      subtitle: "如果您屬於以下任意一種情況，我們建議您聯絡我們。",
      items: [
        {
          title: "經常往返異地 / 長期不住溫哥華的車主",
          body: "您一年中有相當時間在溫哥華以外生活或頻繁出差，愛車閒置在車庫內每天都在貶值。交給我們上架，您在外時同樣有租金收入。",
        },
        {
          title: "不想再親自打理的 Turo 車主",
          body: "您已在 Turo 上運營，但希望有人協助溝通、清潔、交接與維護協調。可先聯絡我們評估車輛是否適合託管。",
        },
        {
          title: "正在比較託管方案的車主",
          body: "您已有車輛，希望了解託管模式是否適合車輛狀況、所在位置、使用計劃和運營成本。",
        },
      ],
    },
    whatIsTuro: {
      title: "第一次接觸 Turo？一文讀懂",
      subtitle:
        "Turo 是北美最大的點對點汽車分享平台，被稱為「汽車界的 Airbnb」。車主在平台上架車輛，遊客和本地人可以按小時、按天、按週租用。",
      points: [
        {
          title: "車主獲得租金收入",
          body: "符合條件的車輛可在獲得預訂時產生租金收入；實際淨結果取決於需求、定價、成本、維護和停運時間。",
        },
        {
          title: "保險與付款由 Turo 處理",
          body: "付款和可選保障計劃由 Turo 平台管理。加入前，車主應查看 Turo 目前條款、除外責任、自付額與適用條件。",
        },
        {
          title: "租客通過 App 下單",
          body: "旅客直接通過 Turo 網站和 App 預訂。像我們這樣的託管商負責取送、清潔、加油、維護等所有環節。",
        },
        {
          title: "所有事情我們都替您搞定",
          body: "專業拍照、動態定價、租客溝通、機場交車、清潔加油、定期保養、理賠處理 —— 全部由我們團隊負責。",
        },
      ],
    },
    howItWorks: {
      title: "SPEEDX 託管流程",
      steps: [
        {
          num: "01",
          title: "告訴我們您的車",
          body: "傳送車輛年份、品牌、型號、里程、車況和照片；我們會評估車輛，並溝通針對該車輛的收益預估。",
        },
        {
          num: "02",
          title: "簽約並交付鑰匙",
          body: "簽約前請確認託管範圍、費用、雙方責任、報表與終止條款；車輛所有權始終屬於車主。",
        },
        {
          num: "03",
          title: "上架、清潔、交付、賺錢",
          body: "我們按照託管協議準備上架，並協調定價、預約交接、清潔和維護。",
        },
        {
          num: "04",
          title: "每月結算收款",
          body: "按照託管協議中的報表與付款條款查看月度記錄和結算。",
        },
      ],
    },
    faq: {
      title: "常見問題",
      items: [
        {
          q: "你們接收什麼樣的車輛？",
          a: "我們接收大部分車況良好、車齡一般在 10 年以內的轎車、SUV、皮卡、電動車及豪華車型。請將您的車輛詳情發給我們以獲取具體評估。",
        },
        {
          q: "保養和維修由誰承擔？",
          a: "保養和維修責任、授權流程及價格以車輛託管協議為準。與 Turo 行程相關的損壞如何處理，取決於具體行程、所選保障計劃、Turo 目前條款、適用條件和證明資料。",
        },
        {
          q: "我的車每月能賺多少？",
          a: "收益取決於車型、季節、需求、定價、行程成本和停運時間。請傳送車型、里程與車況以獲取針對車輛的預估；任何預估都不代表保證回報。",
        },
        {
          q: "託管費率是多少？",
          a: "託管費用取決於車型和服務檔次。請傳送車輛資料，我們會在您決定前說明建議的服務範圍和價格。",
        },
        {
          q: "如何結束車輛託管？",
          a: "車輛所有權始終屬於車主。終止託管所需的通知期限和操作步驟以已簽署協議為準，請在加入前確認相關條款。",
        },
        {
          q: "車輛受損怎麼辦？",
          a: "損壞處理取決於具體行程、所選保障計劃、Turo 目前條款與證明資料。我們協助協調申報，並確認維修是否符合車間目前服務範圍。",
        },
      ],
    },
    closingCta: {
      title: "準備好讓愛車幫您賺錢了嗎？",
      subtitle: "獲取針對您車輛的收益預估。可通過微信、WhatsApp 或電話聯絡我們。",
    },
  },
  pillars: {
    title: "SPEEDX AUTO 的兩項核心服務",
    subtitle: "車輛託管是我們的主要業務；列治文機械車間也為本地車主及託管車隊提供服務。",
    hosting: {
      title: "Turo 車輛託管",
      body: "適合希望由團隊協調上架、租客溝通、清潔、交接、維護與理賠資料的合格車輛車主。",
      cta: "了解車輛託管",
      href: "/hosting",
    },
    repair: {
      title: "列治文汽車維修",
      body: "在 YVR 附近提供先檢查後建議的保養、煞車、故障燈診斷及懸吊轉向服務。",
      cta: "了解汽車維修",
      href: "/auto-repair",
    },
  },
  services: {
    heroTitle: "車輛託管與汽車維修",
    heroSubtitle:
      "按需求選擇服務：面向符合條件車輛的 Turo 託管、面向大溫車主的機械維修，或瀏覽我們的公開 Turo 車隊。",
    items: [
      {
        title: "Turo 租車",
        body: "瀏覽我們公開 Turo 帳戶上的車輛；每輛車的取車與送車選項以對應頁面為準。",
        ctaLabel: "查看車隊",
        external: true,
      },
      {
        title: "Turo 車隊託管",
        body: "面向符合條件車輛的託管：上架、定價、清潔、交付、維護協調與理賠資料。",
        ctaLabel: "託管我的車",
      },
      {
        title: "機械維修",
        body: "列治文車間提供先檢查後建議的保養、煞車、故障燈診斷及懸吊轉向服務。",
        ctaLabel: "預約保養",
      },
      {
        title: "車身維修與烤漆",
        body: "請傳送車輛資料和照片，團隊確認目前是否能承接所需的車身維修項目。",
        ctaLabel: "獲取估價",
      },
    ],
  },
  contact: {
    heroTitle: "聯絡我們",
    heroSubtitle:
      "想了解車輛託管、預訂租車或預約維修？用您習慣的方式聯絡我們 —— 回覆迅速。",
    wechat: {
      title: "華人首選 —— 微信",
      body: "微信搜尋下方微信號，添加後留言即可快速獲得中文回覆。",
      wechatId: "SPEEDX2020",
      scanLabel: "微信號",
    },
    whatsapp: {
      title: "WhatsApp",
      body: "通過 WhatsApp 隨時聯絡我們 —— 支援中英文。",
    },
    phone: {
      title: "電話",
      body: "營業時間致電我們 —— 週一至週六 10:00 - 18:30。",
    },
    email: {
      title: "郵箱",
      body: "發郵件給我們 —— 24 小時內回覆。",
    },
    location: {
      title: "到店地址",
      body: "2980 Number 3 Rd, Richmond, BC V6X 2B3 —— 距溫哥華國際機場車程 10 分鐘以內。",
      hours: "週一至週六 · 10:00 - 18:30",
    },
  },
  about: {
    heroTitle: "關於 SPEEDX AUTO",
    heroSubtitle:
      "位於列治文 YVR 附近的 Turo 車輛託管團隊和機械服務中心，為車主與本地維修客戶提供服務。",
    story: {
      title: "我們的故事",
      paragraphs: [
        "SPEEDX AUTO 於 2021 年誕生在列治文。創立初衷很簡單：大多數 Turo 車主被第三方維修廠高昂的費用、緩慢的出車速度和繁瑣的運營細節拖累。我們反其道而行之 —— 打造一家前店後廠一體化的 Turo 運營中心。",
        "自 2021 年以來，我們的運營規模已發展到 100+ 輛在管車輛，公開 Turo 帳戶顯示 5,000+ 次已完成行程。YVR 附近的位置支持按計劃進行車輛交接，列治文車間負責適合目前服務範圍的檢查與維修。",
        "我們車隊中的絕大多數車輛屬於其他車主，他們把車交給我們託管。這份信任是我們最重要的資產。我們建立這家公司的使命，就是讓持有一輛車重新變得有利可圖 —— 無論您是候鳥型車主、投資人，還是想轉手退出的 Turo 老玩家。",
      ],
    },
    values: {
      title: "我們相信",
      items: [
        {
          title: "透明",
          body: "清晰的費率、清晰的報表、清晰的溝通。零件和工時絕不加價。",
        },
        {
          title: "縱向整合",
          body: "前店 + 車間 + 車隊 + 機場優勢。全流程由我們掌控，給車主最可靠的服務。",
        },
        {
          title: "車主優先",
          body: "每一項政策、收費和流程都為提高車主收益而設計 —— 而非我們。",
        },
      ],
    },
  },
  footer: {
    rights: "版權所有。",
    tagline: "列治文 Turo 車輛託管與汽車維修。",
    quickLinks: "快速入口",
    contactInfo: "聯絡方式",
    address: "地址",
    hours: "營業時間",
    hoursValue: "週一至週六 · 10:00 - 18:30",
  },
};
