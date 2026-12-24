// Run in a signed-in my.alldata.com tab: downloads every invoice (not voided) as alldata-invoices.json for
// /workbench/import. Read-only towards ALLDATA. The file holds customer details: delete it after the import.
(async () => {
  const get = async (path) => {
    const r = await fetch(`/ADAG/shopmgr/${path}`, { credentials: "include" });
    if (!r.ok) throw new Error(`ALLDATA ${r.status}`);
    return r.json();
  };
  const list = [];
  for (let page = 0; page < 100; page++) {
    const q = new URLSearchParams({ page: String(page), paginationType: "slices", draft: "false", estimate: "false", repairOrder: "false", invoice: "true", open: "true", voided: "false", inProgress: "true", notStarted: "true", onHold: "true", complete: "true", sort: "update date desc" });
    const fresh = ((await get(`documents?${q}`)).documents || []).filter((d) => !list.some((x) => x.documentId === d.documentId));
    if (!fresh.length) break;
    list.push(...fresh);
  }
  const invoices = [];
  for (const item of list.filter((d) => d.documentStates?.invoice && !d.documentStates.invoice.isVoided)) {
    const d = await get(`documents/${item.documentId}`);
    const info = d.customer?.customerInfo;
    const phones = (info?.contactMethods || []).filter((m) => /\d{3}/.test(m.value || "") && !/@/.test(m.value));
    const lines = [];
    for (const l of d.datalines || []) {
      for (const x of l.children?.length ? l.children : [l]) {
        lines.push({
          type: x.datalineType?.datalineTypeId, description: x.description || x.itemName || "", partNumber: x.partNumber || "",
          qty: x.quantityOrHours, rate: x.priceRate, total: x.total, taxable: Boolean(x.taxable),
          ...(l.children?.length ? { groupId: l.datalineId, group: l.description || l.itemName || "维修项目" } : {}),
        });
      }
    }
    invoices.push({
      id: d.documentId, number: d.estimateNumber, date: new Date(d.invoiceDate || item.createdOn).toISOString(), mileage: d.mileageIn || null, note: d.shopNote || "",
      customer: info && {
        id: d.customer.customerId,
        name: [info.firstName, info.lastName].filter(Boolean).join(" ") || info.company || "",
        phone: (phones.find((m) => m.preferred) || phones[0])?.value || "",
        email: (info.contactMethods || []).find((m) => /@/.test(m.value || ""))?.value || "",
        address: [info.streetAddress1, info.streetAddress2, info.city, info.state, info.zipCode].filter(Boolean).join(", "),
      },
      vehicle: { description: item.vehicleName || "", vin: item.vehicleVin || "", plate: item.licensePlate || "" },
      gst: d.gstTax, pst: d.pstTax, total: d.total, lines,
    });
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ invoices })], { type: "application/json" }));
  link.download = "alldata-invoices.json";
  link.click();
  return `${invoices.length} invoices`;
})();
