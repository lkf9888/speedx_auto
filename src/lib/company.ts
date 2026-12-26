export const company = {
  name: "SPEEDX AUTO",
  foundedYear: 2021,
  phoneDisplay: "+1 (778) 917-0710",
  phoneHref: "+17789170710",
  whatsappHref: "17789170710",
  email: "speedxrentalcar@gmail.com",
  wechatId: "SPEEDX2020",
  addressLine1: "2980 Number 3 Rd",
  addressLine2: "Richmond, BC V6X 2B3",
  addressFull: "2980 Number 3 Rd, Richmond, BC V6X 2B3",
  /** The shop's door (BC Address Geocoder, exact civic-number match; same point as the map on /turo-hosts), rounded to about a metre. */
  geo: { latitude: 49.19226, longitude: -123.12911 },
  googleMapsQuery: "SPEEDX+AUTO+2980+Number+3+Rd+Richmond+BC",
  turoHostUrl: "https://turo.com/ca/en/host/31630256",
  /** The direct-booking site (TATO), framed on /rent. Overridable to
   *  try the page against a local TATO (`http://localhost:3000/s/speedx`). */
  rentalSiteUrl: process.env.NEXT_PUBLIC_RENTAL_SITE_URL || "https://rent.speedxrental.com",
  hours: "Mon–Sat · 10:00 AM – 6:30 PM",
  stats: {
    rankInBC: "Established",
    fleetSize: "100+",
    tripsCompleted: "5,000+",
    delivery: "24/7",
  },
};

/** The repair shop as its estimates and invoices name it (from the shop's own Invoice 1145). */
export const repairShop = {
  legalName: "SPEEDX AUTO SERVICE LTD.",
  addressLine1: company.addressLine1,
  addressLine2: company.addressLine2,
  phone: "(778) 859-6675",
  email: "speedxautocar@gmail.com",
};

export const whatsappLink = `https://wa.me/${company.whatsappHref}`;
export const telLink = `tel:${company.phoneHref}`;
export const mailtoLink = `mailto:${company.email}`;
export const googleMapsLink = `https://maps.google.com/?q=${company.googleMapsQuery}`;
