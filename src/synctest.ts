import * as db from "./lib/offlineDb";
import * as sync from "./lib/sync";

const log = (m: string) => { const el = document.getElementById("out"); if (el) el.textContent = String(el.textContent) + "\n" + m; };

(window as any).T = {
  db, sync, log,
  async state() {
    const products = await db.getProducts();
    const invoices = await db.getInvoices();
    const items = await db.getInvoiceItemsAll();
    return {
      paired: !!(await sync.getDevice()),
      pending: await sync.pendingCount(),
      products: products.map((p: any) => ({ id: p.id, name: p.name, stock: p.stock })),
      invoices: invoices.map((i: any) => ({ id: i.id, number: i.invoice_number, prefix: i.device_prefix, total: i.total, items: items.filter((it: any) => it.invoice_id === i.id).length })),
    };
  },
  async addProduct(name: string, price: number, stock: number) {
    return db.saveProductOffline({ name, price, stock, min_stock: 1, unit: "قطعة", category: "مواسير", cost_price: price / 2, barcode: null });
  },
  async sell(productName: string, qty: number, unitPrice: number) {
    const products = await db.getProducts();
    const p: any = products.find((x: any) => x.name === productName);
    if (!p) throw new Error("no product " + productName);
    const items = [{ product_id: p.id, product_name: p.name, quantity: qty, unit_price: unitPrice, total: qty * unitPrice, unit_label: "قطعة" }];
    return db.createInvoiceOffline({ customer_name: "عميل نقدي", subtotal: qty * unitPrice, discount: 0, tax: 0, total: qty * unitPrice, paid: qty * unitPrice, payment_type: "cash", status: "completed" }, items, products);
  },
};
log("loaded");
