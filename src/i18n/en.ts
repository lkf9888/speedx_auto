import { enAutoRepair } from "@/i18n/repair-copy";

export const en = {
  meta: {
    siteName: "SPEEDX AUTO",
    tagline: "Turo Fleet Management & Auto Repair in Richmond",
    description:
      "SPEEDX AUTO manages Turo vehicles for owners and provides mechanical repair from its Richmond shop near YVR. Contact the team by WhatsApp, phone, or WeChat.",
  },
  nav: {
    home: "Home",
    rent: "Rent a Car",
    hosting: "Host With Us",
    autoRepair: "Auto Repair",
    services: "Services",
    about: "About",
    contact: "Contact",
    turoListings: "View Our Turo Fleet",
    cta: "List My Car",
    staff: {
      label: "Staff Login",
      menuTitle: "Internal systems",
      apps: {
        carwash: {
          name: "Car Wash Photo System",
          description: "Vehicle condition photo records",
        },
        gps: {
          name: "Fleet GPS",
          description: "Live vehicle location and trip history",
        },
        repair: {
          name: "Repair Workbench",
          description: "Internal quotes with parts cost and margin",
        },
      },
    },
  },
  rent: {
    metaTitle: "Rent a Car in Richmond",
    metaDescription:
      "Book a SPEEDX AUTO car directly: pick dates, see the full price, pay online and sign the rental agreement. Pickup at 2980 Number 3 Rd, Richmond, near YVR.",
    frameTitle: "SPEEDX AUTO car rental booking",
    openFull: "Open the booking site in a full window",
    loading: "Loading available cars…",
  },
  cta: {
    contactWeChat: "Add WeChat",
    wechatCopied: "Copied",
    wechatCopyFailed: "Copy failed. WeChat ID",
    callNow: "Call Now",
    whatsapp: "WhatsApp",
    email: "Email Us",
    aiQuote: "Chat with our AI assistant for an instant quote",
    viewTuroFleet: "Browse Our Turo Fleet",
    becomeHost: "Host My Car With SPEEDX",
    learnMore: "Learn More",
    getStarted: "Get Started",
    openInMaps: "Open in Google Maps",
  },
  consent: {
    title: "Your privacy choices",
    description:
      "Choose whether SPEEDX AUTO may use Google and Meta (Facebook, Instagram) measurement cookies to understand site visits, ad and contact-button activity.",
    accept: "Accept",
    decline: "Decline",
    privacyLink: "Privacy details",
  },
  privacy: {
    metaTitle: "Privacy and Measurement Choices",
    metaDescription:
      "How SPEEDX AUTO uses consent choices and contact-click measurement on this website.",
    eyebrow: "Privacy",
    title: "Privacy and Measurement Choices",
    intro:
      "This page explains the limited website measurement used by SPEEDX AUTO and the choices available to you.",
    lastUpdated: "Updated October 13, 2026",
    sections: [
      {
        title: "Your choice",
        body: "On your first visit, you can accept or decline Google and Meta measurement storage. The default is denied. Your choice applies to this website and is not treated as permission to contact you.",
      },
      {
        title: "Google measurement",
        body: "The site uses Google Analytics 4 to count visits and to see how pages, contact buttons and forms are used, and it keeps its Google Ads destination. Consent Mode v2 starts with ad and analytics storage denied and updates only after your choice: if you decline in the cookie choice shown on your first visit, no analytics or advertising cookies are stored on your device and Google receives only limited signals without cookie identifiers, such as the page address. The events this site sends to Google Analytics do not include your name, phone number, WeChat ID, email address or chat messages; for forms, only the fact that a form was used is recorded, not what you typed. Google Analytics also records standard details such as the page address (including any campaign tags in the link you arrived by), device type and approximate location.",
      },
      {
        title: "Meta (Facebook and Instagram) measurement",
        body: "If you accept, the site loads the Meta Pixel so SPEEDX AUTO can measure visits from its Facebook and Instagram ads. It records page views, contact-button clicks (the method and page type only), and that an estimate request or booking was submitted (only that it happened and the page type). It does not send your name, phone number, or chat messages to Meta. If you decline, the Meta Pixel does not load.",
      },
      {
        title: "Contact-click events",
        body: "When you select WhatsApp, phone, WeChat, or email, the site records the contact method, page intent, language, button placement, and page path. A click does not prove that a conversation, booking, or sale occurred.",
      },
      {
        title: "Stored preference",
        body: "The browser stores only your granted or denied preference under speedx-consent-v1. SPEEDX AUTO does not place payment, identity, or vehicle information in that preference.",
      },
      {
        title: "Hosting income estimate",
        body: "To see the income estimate on the hosting page, you provide a phone number or a WeChat ID (your name is optional); SPEEDX AUTO receives them by email, together with the vehicle, the estimate shown and the conversation, so the team can follow up. Your name and contact details are not sent to the AI service. Your chat messages are sent to Anthropic's Claude AI service to generate replies, so please do not type your phone number or WeChat ID into the chat. The site records, with the page type and language only, that the contact form was shown and, when you submit it, that a hosting lead happened; if you accepted measurement, it also tells Google Ads and Meta that a lead occurred, without your name, contact details or chat messages. The website keeps the conversation in memory for a few hours to show your estimate and does not keep it after that; your browser does not store it.",
      },
      {
        title: "Repair estimate assistant",
        body: "To see an estimate from the assistant on the auto repair page, you provide your name and phone number; SPEEDX AUTO receives them, together with the vehicle, service, and price range of any estimate shown, so the team can follow up. Your name and phone are not sent to the AI service. Your chat messages are sent to Anthropic's Claude AI service to generate replies, and the vehicle year, make, model, VIN, and requested repair are looked up in our parts supplier's catalog. If you request an appointment time, it is emailed to the team with your name and phone. When you leave the page or stop replying for 10 minutes, the conversation, an AI-written summary of it, and your name and phone are emailed to the SPEEDX AUTO team so they can follow up; a conversation where you gave no name or phone is not emailed. The website does not keep the conversation after that, and your browser does not store it.",
      },
      {
        title: "Change your preference",
        body: "Until an on-page preference manager is added, clear this site's stored data in your browser and reload the page to choose again. You may also contact SPEEDX AUTO using the details on the contact page.",
      },
    ],
  },
  autoRepair: enAutoRepair,
  hostingEstimate: {
    cta: "Get my free estimate",
    eyebrow: "AI income estimate",
    title: "How much could your car earn on Turo?",
    intro: "Tell our assistant your car's year, make and model. It estimates your net income for the next 12 months under SPEEDX management, after our management fee.",
    assistantStatus: "AI income estimate assistant",
    greeting: "Hi! Which car would you like to put on Turo? Tell me the year, make and model (for example 2021 Toyota RAV4) and I'll estimate what it could earn you over the next 12 months.",
    starters: ["2021 Toyota RAV4", "2019 Honda Odyssey", "2022 Tesla Model 3"],
    placeholder: "e.g. 2020 Honda CR-V",
    send: "Send",
    reset: "Start over",
    reviewNote: "Vehicle acceptance, projected earnings, fees and owner responsibilities are reviewed before any agreement is signed.",
    privacyNote: "Replies are generated by Claude. Estimates come from SPEEDX's own Turo trips in Metro Vancouver and are not a guarantee.",
    status: {
      thinking: "Thinking…",
      estimating: "Calculating your estimate…",
    },
    errors: {
      busy: "Too many requests right now. Please try again in a few minutes, or message us on WhatsApp.",
      unavailable: "The estimator is unavailable right now. Please message us on WhatsApp or call.",
      empty: "Sorry, I couldn't answer that one. Please message us on WhatsApp or call.",
    },
    gate: {
      title: "Your estimate is ready",
      scope: "Your estimate covers the next 12 months of net income after our management fee. It does not include your own insurance, maintenance or depreciation.",
      intro: "Leave a phone number or WeChat ID to see it. Our team uses it only to follow up about hosting your car.",
      name: "Name (optional)",
      contact: "Phone or WeChat ID",
      submit: "See my estimate",
      consent: "By continuing you agree that SPEEDX AUTO may contact you about this estimate using the contact details you give. Your contact details are not shared with the AI service.",
      invalidContact: "Please enter a phone number (10–15 digits) or a WeChat ID (4–40 letters, numbers, _ or -).",
      failed: "We couldn't show the estimate right now. Please try again or message us on WhatsApp.",
    },
    report: {
      title: "Estimated net income, next 12 months",
      annual: "12-month total",
      range: "Typical range",
      monthly: "Monthly average",
      afterFee: "Net to you, after SPEEDX's management fee",
      basisObserved: "We have managed this model before.",
      basisSimilar: "Estimated from similar vehicles we manage.",
      notesTitle: "Notes",
      notes: ["Your own costs (insurance, maintenance, depreciation) are not deducted.", "Based on SPEEDX's own Turo trips in Metro Vancouver, with the car available full time.", "An estimate, not a guaranteed return. Our team reviews your car before any agreement."],
      months: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
      whatsapp: "Talk to us on WhatsApp",
      call: "Call",
    },
  },
  repairChat: {
    gate: {
      // Contact details are asked for in the chat itself (Kevin, 2026-12-02): the visitor just types a phone number or email.
      chatAsk: "Sure! Could you leave a phone number or email? I'll check the price for you, and I'll send you a $10 coupon too.",
      chatAskTeaser: "{teaser} Leave a phone number or email and I'll send you the full quote, plus a $10 coupon.",
      // The same two asks while the coupon isn't running.
      chatAskPlain: "Sure! Could you leave a phone number or email? I'll check the price for you.",
      chatAskTeaserPlain: "{teaser} Leave a phone number or email and I'll send you the full quote.",
      chatAskAppointment: "Happy to pass that on! Could you leave a phone number or email so the shop can confirm your time?",
      chatAskCallback: "Sure! Type your phone number or email here and the shop will get back to you.",
      chatAskAgain: "I just need a phone number or email to show you the price. You can type it right here, or reach us on WhatsApp.",
      couponEmailed: "Thanks! We've emailed your $10 coupon code to you.",
      couponTexted: "Thanks! We've texted your $10 coupon code to you.",
      couponFromStaff: "Thanks! A team member will send your $10 coupon code to you shortly.",
      couponApplied: " The estimate already includes it.",
      teaserTire: "A tire patch is usually {range} depending on the tire, and you're welcome to drop in anytime.",
      teaserOil: "An oil change for your car is about {range} before tax.",
      whatsappPrompt: "Rather not leave a number?",
      whatsappButton: "Message us on WhatsApp instead",
      whatsappIntro: "Hi SPEEDX, I'm using the online estimate on your website and would rather chat here.",
      consent: "By sending your phone number or email, you agree SPEEDX AUTO may contact you about this by phone, WhatsApp, text message or email; reply STOP any time to opt out. Your contact details are not shared with the AI service.",
      failed: "Couldn't show the estimate. Please try again, or message us on WhatsApp.",
    },
    callback: {
      offer: "Rather talk to a mechanic? Leave your number and we'll call you.",
      button: "Call me back",
      thanks: "Got it. The shop will call you back as soon as possible. During opening hours that's usually soon; outside them, the next business day.",
    },
    greeting: "Hi! Tell me your car's year, make and model and what's going wrong, and I'll give you a ballpark price. A VIN or a photo makes it more exact.",
    assistantStatus: "AI repair assistant",
    demo: {
      label: "Sample estimate",
      caption: "This is what an estimate looks like. Prices shown are an example from a real lookup.",
      partsLine: "Parts · {count} options available",
      partsLineOne: "Parts · 1 option available",
      remarksTitle: "Notes",
      remarkReference: "For reference only. This is not a formal quote.",
      remarkRange: "Prices can vary by about 10% either way. The actual price is quoted by our shop staff.",
      stamp: "SAMPLE",
    },
    eyebrow: "Instant estimate",
    title: "Describe the problem, get a ballpark price",
    intro: "Tell the assistant your vehicle and what it is doing. It suggests likely causes and gives a ballpark estimate for parts and repair.",
    placeholder: "e.g. 2019 Camry, brakes",
    send: "Send",
    photo: {
      add: "Add a photo",
      remove: "Remove photo",
      tip: "You can send a photo of the VIN plate, the tire sidewall or a warning light (up to 2 per message). Photos are only used to answer you and aren't kept.",
      failed: "That file can't be sent. Please choose a photo (JPG or PNG) or take a screenshot.",
      max: "Up to 2 photos per message.",
      sent: "Photo",
    },
    reset: "Start over",
    starters: [
      "My brakes squeal when I stop",
      "My check engine light is on",
      "Front brake pads for a 2018 Honda Civic LX?",
    ],
    status: {
      thinking: "Thinking…",
      vehicle: "Looking up your vehicle…",
      services: "Searching the labor guide…",
      estimate: "Pricing parts and labor…",
    },
    estimate: {
      title: "Estimate",
      vehicle: "Vehicle",
      labor: "Labor",
      hoursUnit: "h",
      parts: "Parts options (list price)",
      laborOnly: "No list-priced part found — part cost confirmed at the shop",
      inStock: "In stock locally",
      total: "Estimated total",
      beforeTax: "before tax",
      notIncluded: "Labor guide note",
      mayNeed: "May also need",
      disclaimer: "Ballpark only, not a formal quote. The final price is confirmed after inspection.",
      screenshotTip: "Take a screenshot of this estimate and show it at the shop when you come in (estimate {id}).",
      date: "Date",
      book: "Book on WhatsApp",
      call: "Call",
      flatOptions: "Flat-rate options",
      tireOptions: "Tire options (installed, per tire × qty)",
      teamQuoteTitle: "Quote from our team",
      teamQuote: "This job needs a price from our team. Message us on WhatsApp or call, and we'll get back to you with a quote.",
    },
    whatsappIntro: "Hi SPEEDX, this is {name}. I got an online estimate",
    whatsappIntroNoName: "Hi SPEEDX, I got an online estimate",
    errors: {
      busy: "Too many requests right now. Please try again in a few minutes, or message us on WhatsApp.",
      unavailable: "The estimator is unavailable right now. Please message us on WhatsApp or call.",
      empty: "Sorry, I couldn't answer that one. Please message us on WhatsApp or call and the team will help.",
    },
    booking: {
      title: "Book a time at the shop",
      screenshot: "Don't forget to screenshot the estimate above and show it when you come in.",
      intro: "Pick a day and time that suits you. We'll confirm by phone or WhatsApp.",
      hours: "Online booking: Monday–Saturday, 11:00–17:00, not on statutory holidays. The shop is open 10:00–18:30; for other times, message us on WhatsApp or call.",
      pickDate: "Choose a date",
      pickTime: "Choose a time",
      prevMonth: "Previous month",
      nextMonth: "Next month",
      weekdays: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
      submit: "Request this time",
      sending: "Sending…",
      done: "Got it — you've requested {slot}. The shop will confirm by phone or WhatsApp shortly.",
      taken: "That time is no longer available. Please pick another one.",
      failed: "Sorry, the booking didn't go through. Please book on WhatsApp or call us.",
      loading: "Loading available times…",
      none: "No times are open online right now. Please message us on WhatsApp or call.",
    },
    capped: "I can see you've contacted us several times today — thank you! For any further questions, please call the shop directly at {phone} (WhatsApp works too) and our team will walk you through the details.",
    privacyNote: "Replies are generated by Claude. Car problems can have many causes, so describe yours in as much detail as you can and the AI can give you a more accurate quote.",
  },
  hero: {
    eyebrow: "Richmond Turo Fleet Management · Since 2021",
    title: "Turn Your Idle Car Into Monthly Income",
    subtitle:
      "SPEEDX AUTO manages 100+ vehicles and has completed 5,000+ public Turo trips. From our Richmond location near YVR, we coordinate listings, pricing, guest communication, cleaning, delivery, maintenance, and claims for qualifying vehicles.",
    primaryCta: "List My Car With SPEEDX",
    secondaryCta: "See Our Turo Fleet",
    stat1: "2021",
    stat1Label: "Established in Richmond",
    stat2: "100+",
    stat2Label: "Cars under management",
    stat3: "5,000+",
    stat3Label: "Trips completed",
    stat4: "24/7",
    stat4Label: "Vehicle delivery",
  },
  process: {
    eyebrow: "How It Works",
    title: "From Your Garage to Monthly Income — In 4 Steps",
    subtitle:
      "We coordinate a defined operating workflow so owners do not have to manage routine hosting tasks themselves.",
    steps: [
      {
        title: "1. Hand Over the Keys",
        body: "Drop your car at our shop in Richmond — minutes from YVR. Sign once, hand over the keys, you're done.",
      },
      {
        title: "2. Full Inspection & Service",
        body: "Our team inspects each vehicle, confirms needed service, and completes the listing preparation before it enters the program.",
      },
      {
        title: "3. Deliver to Renters, Earn Rent",
        body: "We coordinate the listing, bookings, handoffs, cleaning, and claim documentation while the vehicle is in the program.",
      },
      {
        title: "4. Review Statements and Payouts",
        body: "Review trip activity, monthly statements, and payouts under the terms of your vehicle-management agreement.",
      },
    ],
  },
  video: {
    eyebrow: "Watch",
    title: "Meet SPEEDX AUTO",
    subtitle: "A 60-second look at our Richmond fleet-management operation.",
  },
  advantages: {
    title: "Why Car Owners Trust SPEEDX",
    subtitle:
      "A purpose-built Turo management operation with a visible operating record, defined processes, and vehicle-specific arrangements.",
    items: [
      {
        title: "100+ Vehicles Managed",
        body: "Our established fleet operation supports listing preparation, pricing, guest communication, cleaning, delivery, maintenance coordination, and claims.",
      },
      {
        title: "5,000+ Public Turo Trips",
        body: "Our public Turo profile shows more than 5,000 completed trips, giving owners a visible record of operating experience.",
      },
      {
        title: "Shop Out Back, Storefront Out Front",
        body: "Our front-store / back-garage model allows appropriate maintenance, inspections, and repair work to be coordinated from the same Richmond location.",
      },
      {
        title: "Vehicle-Specific Management Plans",
        body: "Management scope and fees depend on the vehicle and service level. We explain the proposed arrangement before an owner commits.",
      },
      {
        title: "Minutes From YVR Airport",
        body: "Our Richmond location is near Vancouver International Airport, supporting scheduled pickup and delivery for eligible bookings.",
      },
      {
        title: "24/7 Delivery",
        body: "Round-the-clock vehicle delivery. Red-eye flights, early check-ins, late returns — we cover it, you don't have to think about it.",
      },
    ],
  },
  hosting: {
    heroTitle: "Turo Fleet Management for Vehicle Owners",
    heroSubtitle:
      "SPEEDX AUTO coordinates the day-to-day work of Turo hosting for qualifying vehicles, while owners retain ownership and receive the agreed reporting and payouts.",
    answerSummary:
      "We put your car on Turo and run it for you: listing, pricing, guest messages, cleaning, delivery and maintenance coordination. If there's damage, we help you report it and prepare the claim paperwork. You keep ownership and receive statements and payouts under your agreement.",
    metaTitle: "Turo Car Management in Vancouver & Richmond | SPEEDX AUTO",
    metaDescription:
      "We list, price, clean, deliver and look after your car on Turo. {fleet} cars managed, {trips} trips since {year}. Get a free earnings estimate.",
    trust: {
      cars: "{fleet} cars managed",
      trips: "{trips} Turo trips",
      since: "Since {year}",
      where: "Richmond, near YVR",
      turoProfile: "View our Turo profile",
    },
    contactAlt: "Prefer to talk first?",
    serviceAreaTitle: "Hosting service area",
    serviceAreaBody:
      "Our fleet operation is based in Richmond near YVR. We primarily serve vehicle owners in Metro Vancouver and may accept qualifying vehicles from elsewhere in British Columbia after reviewing logistics and vehicle fit.",
    lastUpdated: "Updated December 10, 2026",
    whoItsFor: {
      title: "Who Is This For?",
      subtitle: "If any of these sound like you, we should talk.",
      items: [
        {
          title: "Snowbirds & Frequent Travelers",
          body: "You live part of the year outside Vancouver, or travel frequently. Your car sits in the garage losing value. Let us list it while you're away — you earn rental income instead of paying depreciation.",
        },
        {
          title: "Retiring Turo Hosts",
          body: "You're already on Turo but want help with calls, cleaning, handoffs, and maintenance coordination. Ask us whether your vehicle fits our managed program.",
        },
        {
          title: "Owners Comparing Hosting Options",
          body: "You own a vehicle and want to understand whether managed Turo hosting fits its condition, location, expected use, and operating costs.",
        },
      ],
    },
    whatIsTuro: {
      title: "New to Turo? Here's What You Need to Know",
      subtitle:
        "Turo is North America's largest peer-to-peer car sharing marketplace — often described as the 'Airbnb for cars.' Car owners list their vehicles; travelers and locals book them by the hour, day, or week.",
      points: [
        {
          title: "Owners earn rental income",
          body: "An eligible vehicle can generate rental revenue on booked trips. Actual net results depend on demand, pricing, costs, maintenance, and downtime.",
        },
        {
          title: "Turo handles insurance & payments",
          body: "Payments and available protection plans are administered through Turo. Owners should review the current Turo terms, exclusions, deductibles, and eligibility before joining.",
        },
        {
          title: "Guests book through the app",
          body: "Travelers book directly through Turo's app and website. Hosts like us manage the pickup, delivery, cleaning, and turnaround.",
        },
        {
          title: "We do everything for you",
          body: "Listing photos, dynamic pricing, guest communication, airport delivery, cleaning, refueling, maintenance, damage claims — everything is handled by our team.",
        },
      ],
    },
    howItWorks: {
      title: "How Hosting With SPEEDX Works",
      steps: [
        {
          num: "01",
          title: "Tell us about your car",
          body: "Send us the year, make, model, mileage, condition, and photos. We will review the vehicle and discuss a vehicle-specific earnings estimate.",
        },
        {
          num: "02",
          title: "Sign & hand over keys",
          body: "Review the proposed management scope, fees, responsibilities, reporting, and termination terms before signing. You retain ownership of the vehicle.",
        },
        {
          num: "03",
          title: "We list, clean, deliver, earn",
          body: "We prepare the listing, coordinate pricing, scheduled delivery, cleaning, and maintenance according to the management agreement.",
        },
        {
          num: "04",
          title: "You get paid monthly",
          body: "Review monthly statements and payouts according to the reporting and payment terms in your management agreement.",
        },
      ],
    },
    faq: {
      title: "Frequently Asked Questions",
      items: [
        {
          q: "What kind of cars do you accept?",
          a: "We accept most sedans, SUVs, trucks, EVs, and premium vehicles in good mechanical and cosmetic condition, typically 10 years old or newer. Contact us with your vehicle details for a specific assessment.",
        },
        {
          q: "Who pays for maintenance and repairs?",
          a: "Maintenance and repair responsibilities, approvals, and pricing are set out in the vehicle's management agreement. Turo-related damage handling depends on the trip, the selected protection plan, current Turo terms, eligibility, and supporting documentation.",
        },
        {
          q: "How much can my car earn?",
          a: "Earnings depend on the vehicle, season, demand, pricing, trip costs, and downtime. Contact us with the make, model, mileage, and condition for a vehicle-specific estimate; an estimate is not a guaranteed return.",
        },
        {
          q: "What's your management fee?",
          a: "Management fees depend on the vehicle type and service level. Send us the vehicle details and we will explain the proposed scope and pricing before you decide.",
        },
        {
          q: "How do I end vehicle management?",
          a: "You retain ownership of the vehicle. Notice requirements and the steps for ending management are defined in the signed agreement, so review those terms before joining.",
        },
        {
          q: "What happens if my car is damaged?",
          a: "Damage handling depends on the trip, the protection plan selected, current Turo terms, and supporting documentation. We help coordinate reporting and assess whether repair work fits our shop's current scope.",
        },
      ],
    },
    closingCta: {
      title: "Ready to Make Your Car Work For You?",
      subtitle:
        "Request a vehicle-specific earnings estimate. Contact us today — add WeChat, use WhatsApp, or give us a call.",
    },
  },
  pillars: {
    title: "Two ways SPEEDX AUTO can help",
    subtitle:
      "Vehicle-owner fleet management is our primary service. Our Richmond mechanical shop also serves local drivers and supports the managed fleet.",
    hosting: {
      title: "Turo fleet management",
      body: "For owners who want a team to coordinate listings, guests, cleaning, handoffs, maintenance, and claims for a qualifying vehicle.",
      cta: "Explore vehicle hosting",
      href: "/hosting",
    },
    repair: {
      title: "Auto repair in Richmond",
      body: "Inspection-first maintenance, brakes, warning-light diagnostics, and suspension or steering service near YVR.",
      cta: "Explore auto repair",
      href: "/auto-repair",
    },
  },
  services: {
    heroTitle: "Fleet Management and Auto Repair",
    heroSubtitle:
      "Choose the service that fits your goal: managed Turo hosting for qualifying vehicle owners, mechanical repair for Metro Vancouver drivers, or our public Turo fleet for renters.",
    items: [
      {
        title: "Turo Car Rental",
        body: "Browse vehicles listed through our public Turo host profile, with pickup or delivery options shown on each listing.",
        ctaLabel: "View Fleet",
        external: true,
      },
      {
        title: "Turo Fleet Management",
        body: "Managed hosting for qualifying vehicles: listing, pricing, cleaning, delivery, maintenance coordination, and claim documentation.",
        ctaLabel: "Host My Car",
      },
      {
        title: "Mechanical Repair",
        body: "Inspection-first maintenance, brake service, warning-light diagnostics, and suspension or steering work from our Richmond shop.",
        ctaLabel: "Book Service",
      },
      {
        title: "Body Repair & Paint",
        body: "Contact us with photos and vehicle details so the team can confirm whether the requested body work fits our current service scope.",
        ctaLabel: "Get Estimate",
      },
    ],
  },
  contact: {
    heroTitle: "Get In Touch",
    heroSubtitle:
      "Questions about hosting your car, booking a rental, or getting your vehicle serviced? Reach us the way you prefer — we reply fast.",
    wechat: {
      title: "Chinese Community — WeChat",
      body: "Add our WeChat for a Chinese-language response. Search our WeChat ID below and send us a message.",
      wechatId: "SPEEDX2020",
      scanLabel: "WeChat ID",
    },
    whatsapp: {
      title: "WhatsApp",
      body: "Chat with us anytime on WhatsApp — English or Chinese.",
    },
    phone: {
      title: "Phone",
      body: "Call us during business hours — 10:00 AM to 6:30 PM, Monday through Saturday.",
    },
    email: {
      title: "Email",
      body: "Drop us a line — we reply within 24 hours.",
    },
    location: {
      title: "Visit Our Shop",
      body: "2980 Number 3 Rd, Richmond, BC V6X 2B3 — within 10 minutes of Vancouver International Airport.",
      hours: "Mon–Sat · 10:00 AM – 6:30 PM",
    },
  },
  about: {
    heroTitle: "About SPEEDX AUTO",
    heroSubtitle:
      "A Richmond-based Turo fleet-management operation and mechanical service centre near YVR, serving vehicle owners and local repair customers.",
    story: {
      title: "Our Story",
      paragraphs: [
        "SPEEDX AUTO was founded in 2021 in Richmond, BC, with a simple observation: Turo hosts were losing money to third-party mechanics, slow turnarounds, and operational overhead. We built the opposite — a fully integrated Turo operation with a mechanical and body shop out back.",
        "Since 2021, the operation has grown to 100+ vehicles under management and more than 5,000 trips shown on our public Turo profile. Our location near Vancouver International Airport supports scheduled fleet handoffs, while the Richmond shop handles appropriate inspection and repair work.",
        "Most of the cars in our fleet belong to other owners who trust us to manage them. That trust is everything. We built this business to make car ownership profitable again — for snowbirds, investors, retiring hosts, and anyone with an idle vehicle.",
      ],
    },
    values: {
      title: "What We Believe",
      items: [
        {
          title: "Transparency",
          body: "Clear fees, clear statements, clear communication. No hidden markups on parts or service.",
        },
        {
          title: "Vertical Integration",
          body: "Storefront + shop + fleet + airport proximity. We control every step so owners get maximum reliability.",
        },
        {
          title: "Owner First",
          body: "Every policy, fee, and process is designed to maximize the owner's earnings — not ours.",
        },
      ],
    },
  },
  footer: {
    rights: "All rights reserved.",
    tagline: "Turo fleet management & auto repair in Richmond.",
    quickLinks: "Quick Links",
    contactInfo: "Contact",
    address: "Address",
    hours: "Hours",
    hoursValue: "Mon–Sat · 10:00 AM – 6:30 PM",
  },
};

export type Dictionary = typeof en;
