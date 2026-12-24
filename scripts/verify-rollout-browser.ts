import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import type { Pool } from "pg";

// Phones keep Sign out in the More menu.
async function leave(page: Page) {
  if ((page.viewportSize()?.width ?? 0) <= 620) await page.locator("#phone-more").click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
}

async function signIn(page: Page, name: string) {
  await page.getByRole("button", { name, exact: true }).click();
  await page.getByLabel("Active branch", { exact: true }).waitFor();
}

async function reflows(page: Page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
    "Page scrolls sideways at " + (await page.viewportSize())?.width + " px: " + new URL(page.url()).pathname);
}

export async function verifyRolloutBrowser(browser: Browser, origin: string, db: Pool) {
  const { rows: [fixture] } = await db.query(`SELECT b.id AS branch,s.id AS stock,p.id AS patient,
    (SELECT id FROM ops.products WHERE sku='FRAME-DEMO-01') AS product
    FROM ops.branches b JOIN ops.staff s ON s.name='Demo Counter Staff'
    JOIN LATERAL (SELECT id FROM ops.patients WHERE home_branch_id=b.id AND merged_into IS NULL ORDER BY id LIMIT 1) p ON true
    WHERE b.code='ILOILO-CITY-DEMO'`);
  assert(fixture?.product);
  const { branch, stock, patient, product } = fixture;
  const scope = "?branch=" + branch;
  const { rows: [supplier] } = await db.query(`INSERT INTO ops.suppliers(branch_id,name,updated_by)
    VALUES ($1,'Synthetic rollout browser supplier',$2) RETURNING id`, [branch, stock]);
  for (const [width, height] of [[320, 780], [768, 1000], [1024, 768], [1280, 900]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 1100 });
    try {
      const { rows: [slot] } = await db.query(`INSERT INTO ops.appointment_slots(branch_id,starts_at,capacity,created_by)
        VALUES ($1,now()+interval '2 days',1,$2) RETURNING id`, [branch, stock]);
      const page = await context.newPage();
      await page.goto(origin + "/booking");
      const time = page.locator(`input[name=slot][value="${slot.id}"]`);
      await page.getByRole("heading", { name: "Book an eye appointment" }).waitFor();
      const day = page.locator(".times details").filter({ has: time });
      if (await day.getAttribute("open") === null) await day.locator("summary").click();
      await time.check();
      await page.getByLabel("Name", { exact: true }).fill("Synthetic Rollout Booking");
      await page.getByLabel("Contact number").fill("0900000" + String(width).padStart(4, "0"));
      await page.getByRole("button", { name: "Confirm appointment" }).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "Appointment confirmed" }).waitFor();
      await reflows(page);
      assert.equal((await db.query("SELECT count(*)::int AS count FROM ops.appointments WHERE slot_id=$1", [slot.id])).rows[0].count, 1);

      await page.goto(origin + "/patients" + scope + "&patient=" + patient + "&tab=checkups");
      await signIn(page, "Demo Optometrist");
      await page.getByRole("button", { name: "New eye exam", exact: true }).click();
      await page.locator(".refraction").getByLabel("OD sphere (D)", { exact:true }).fill("-1.25");
      await page.getByLabel("OD cylinder (D)", { exact:true }).first().fill("-0.50");
      await page.getByRole("button", { name: "Save exam", exact: true }).click();
      await page.getByText(/^Check the highlighted boxes/).waitFor();
      assert.equal(await page.locator("#exam-newODAxis").getAttribute("aria-invalid"), "true", "A cylinder without an axis is marked");
      await page.locator("#exam-newODCylinder").fill("");
      await page.locator("#exam-newODAxis").fill("");
      await page.locator("#exam-newOSSphere").fill("PL");
      await page.getByLabel("OS distance best corrected", { exact:true }).fill("20/20");
      assert.equal(await page.getByRole("button",{name:"12 months",exact:true}).getAttribute("aria-pressed"), "true");
      await page.getByText(/Complete visit record/).click();
      await page.getByLabel("Visit type").selectOption("New exam");
      await page.getByLabel("Chief complaint").fill("Synthetic rollout " + width);
      await reflows(page);
      // A closed tab keeps the entry. It comes back when the exam is opened again.
      await page.getByText(/^Entry kept at/).waitFor();
      await page.reload();
      await page.getByText(/^Your unsaved entry from/).waitFor();
      assert.equal(await page.locator("#exam-newODSphere").inputValue(), "-1.25");
      await page.getByRole("button", { name: "Save exam", exact: true }).click();
      await page.getByRole("button", { name: "Sign and issue prescription", exact: true }).waitFor();
      const visit = new URL(page.url()).searchParams.get("visit");
      assert(visit);
      const values = (await db.query("SELECT data->'values' AS fields FROM ops.encounter_versions WHERE encounter_id=$1", [visit])).rows[0].fields;
      assert.equal(values.newODSphere, "-1.25");
      assert.equal(values.vaDistanceBestcorrectedOS, "20/20");
      assert.equal(values.followUp, "12");
      assert.equal((await db.query("SELECT data->'values'->>'complaint' AS complaint FROM ops.encounter_versions WHERE encounter_id=$1",
        [visit])).rows[0].complaint, "Synthetic rollout " + width);
      await leave(page);

      const { rows: [po] } = await db.query(`INSERT INTO ops.purchase_orders(branch_id,supplier_id,supplier_name,expected_date,notes,created_by)
        VALUES ($1,$2,'Synthetic rollout browser supplier',current_date,'',$3) RETURNING id`, [branch, supplier.id, stock]);
      await db.query("INSERT INTO ops.purchase_lines(order_id,product_id,quantity,unit_cost) VALUES($1,$2,1,15000)", [po.id, product]);
      await page.goto(origin + "/purchasing" + scope + "&order=" + po.id);
      await signIn(page, "Demo Counter Staff");
      await page.getByRole("heading", { name: "Receive delivery" }).waitFor();
      await page.locator(`input[name="${product}"]`).fill("1");
      await page.getByLabel(/Delivery reference/).fill("P7-BROWSER-" + width);
      await reflows(page);
      await leave(page);
      const question = page.getByRole("dialog", { name: "Discard unsaved changes?" });
      await question.waitFor();
      await reflows(page);
      await page.keyboard.press("Escape");
      await question.waitFor({ state: "detached" });
      assert.equal(await page.getByLabel(/Delivery reference/).inputValue(), "P7-BROWSER-" + width, "Escape keeps the typed form");
      await page.getByRole("button", { name: "Post receipt" }).click();
      await page.getByText("Delivery posted.", { exact: true }).waitFor();
      assert.equal((await db.query("SELECT sum(quantity)::int AS units FROM ops.purchase_receipt_lines WHERE order_id=$1",
        [po.id])).rows[0].units, 1);
      await page.goto(origin + "/inventory");
      await page.getByRole("region", { name: "Available stock by branch" }).waitFor();
      await reflows(page);
      await page.getByText(/product.* at or below reorder level/).waitFor();
      if (await page.getByLabel("Sort by").isVisible()) await page.getByLabel("Sort by").selectOption({ label: "Fewest in total" });
      else {
        await page.getByRole("button", { name: "Total" }).click();
        await page.getByRole("columnheader", { name: "Total" }).and(page.locator("[aria-sort=ascending]")).waitFor();
      }
      const totals = (await page.locator(".stock-matrix td[data-label=Total]").allTextContents()).map((text) => Number(text.replace(/,/g, "")));
      assert(totals.length > 0 && totals.every((total, index) => index === 0 || total >= totals[index - 1]!), "Stock sorts by total");
      await page.getByText("Categories, detailed balances and products").click();
      await page.getByRole("button", { name: "Detailed balances" }).click();
      await page.getByRole("region", {name:"Stock by branch", exact:true}).waitFor();
      await page.getByRole("button", { name: "Stock matrix" }).click();
      await page.getByRole("button", {name:"Low stock only"}).click();
      await reflows(page);

      // Transfers: one step sends the stock, and the feed offers the receiving step.
      const sentBefore = (await db.query("SELECT count(*)::int AS n FROM ops.transfer_events WHERE action='dispatch'")).rows[0].n;
      await page.goto(origin + "/transfers");
      await page.locator(".transfer-go:enabled").waitFor();
      await reflows(page);
      await page.getByRole("button", { name: "Transfer stock" }).click();
      await page.getByText(/confirms the count when it arrives/).waitFor();
      assert.equal((await db.query("SELECT count(*)::int AS n FROM ops.transfer_events WHERE action='dispatch'")).rows[0].n, sentBefore + 1);
      await page.getByRole("button", { name: "Confirm receipt" }).first().click();
      await page.getByRole("button", { name: "Confirm receipt" }).click();
      await page.getByText("Transfer received.", { exact: true }).waitFor();
      await reflows(page);

      // Patients: the same search and form for every role, with errors beside the fields.
      await page.goto(origin + "/patients" + scope);
      await page.getByRole("button", { name: "New patient", exact: true }).click();
      await page.getByRole("button", { name: "Save patient" }).click();
      assert.equal(await page.locator(".field-error").count(), 4, "First name, last name, phone and birth date are required");
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("name")), "firstName", "Focus goes to the first problem");
      await reflows(page);
      const phone = "0917 555 " + String(width).padStart(4, "0");
      const form = page.locator(".patient-form");
      await form.getByLabel(/First name/).fill("Browser");
      await form.getByLabel(/Last name/).fill("Check" + width);
      await form.getByLabel(/^Phone/).fill(phone);
      await form.getByLabel(/Date of birth/).fill("1990-05-0" + (1 + [320, 768, 1024, 1280].indexOf(width)));
      await page.getByRole("button", { name: "Save patient" }).click();
      await page.getByRole("heading", { name: "Browser Check" + width }).waitFor();
      await page.getByText("No prescription on file yet", { exact: false }).waitFor();
      await reflows(page);
      await page.getByLabel("Search patients").fill("+63" + phone.slice(1));
      // A phone number finds one patient however it is typed.
      await page.waitForFunction(() => document.querySelectorAll(".patient-choice").length === 1);
      await page.getByRole("button", { name: "Start a sale" }).click();
      await page.waitForURL(/checkout.*patient=/);
      // A full sale: the customer follows from the record, the total comes from the server, and the result stays on screen.
      const openShift = page.getByRole("button", { name: "Open cash shift", exact: true });
      const code = page.getByLabel("Scan or type an item code");
      await openShift.or(code).first().waitFor();
      if (await openShift.isVisible()) await openShift.click();
      await page.locator(".sale-person").getByText("Browser Check" + width).waitFor();
      await code.fill("NO-SUCH-CODE");
      await code.press("Enter");
      await page.getByRole("alert").filter({ hasText: "No item has this code" }).waitFor();
      await code.fill("");
      await page.locator(".sale-products li button:enabled").first().click();
      await page.locator(".sale-complete:enabled").waitFor();
      await reflows(page);
      if (width === 320) {
        await page.getByRole("button", { name: "Review order" }).click();
        assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Order summary");
      }
      await page.getByRole("button", { name: "Card", exact: true }).click();
      await page.getByLabel("Payment reference").fill("BROWSER-CARD-" + width);
      await page.locator(".sale-complete:enabled").click();
      await page.locator(".cart-pane .sale-banner").filter({ hasText: "in full by card" }).waitFor();
      await reflows(page);
      assert.equal((await db.query(`SELECT count(*)::int AS sales FROM ops.counter_sales s JOIN ops.patients p ON p.id=s.patient_id
        JOIN ops.counter_payment_events e ON e.sale_id=s.id AND e.tender='card' AND e.amount=s.total WHERE p.last_name=$1`, ["Check" + width])).rows[0].sales, 1);
      await page.getByRole("button", { name: "Start a new sale" }).click();
      await page.locator(".sale-person").getByText("Walk-in customer").waitFor();
      await page.goto(origin + "/jobs");
      const menu = await page.locator("#workspace-nav a").allTextContents();
      assert.equal(new Set(menu).size, menu.length, "Every menu item appears once");
      for (const column of ["Ordered", "At the lab", "Ready for pickup", "Collected today"]) await page.getByRole("region", { name: column, exact: true }).waitFor();
      await reflows(page);
      await page.goto(origin + "/shifts" + scope);
      await page.getByRole("heading", { name: "Count the drawer" }).waitFor();
      await reflows(page);
      console.log("Connected booking, patient form, exam draft and purchase receipt passed at " + width + " CSS px.");
    } finally { await context.close(); }
  }
}

// Setup, prices, stock history and sent prescriptions live inside other screens. Older links still reach them.
export async function verifyMovedScreens(browser: Browser, origin: string, db: Pool) {
  const { rows: [sent] } = await db.query(`SELECT h.id,h.branch_id AS branch,p.id AS patient,concat_ws(' ',p.first_name,p.last_name) AS name
    FROM ops.dispensing_handoffs h JOIN ops.prescriptions r ON r.id=h.prescription_id JOIN ops.encounters e ON e.id=r.encounter_id AND e.version=r.encounter_version
    JOIN ops.patients p ON p.id=h.patient_id AND p.merged_into IS NULL JOIN ops.branches b ON b.id=p.home_branch_id AND b.id=h.branch_id
    WHERE r.valid_until>=current_date AND b.code='ILOILO-CITY-DEMO'
      AND NOT EXISTS (SELECT 1 FROM ops.prescriptions n WHERE n.patient_id=p.id AND n.created_at>r.created_at) ORDER BY h.created_at DESC LIMIT 1`);
  assert(sent, "The clinical checks leave a current prescription to send");
  const { rows: [product] } = await db.query("SELECT id,name FROM ops.products WHERE sku='FRAME-DEMO-01'");
  const scope = "?branch=" + sent.branch;
  const price = async () => (await db.query("SELECT unit_price::int AS price FROM ops.checkout_prices WHERE branch_id=$1 AND product_id=$2", [sent.branch, product.id])).rows[0]?.price;
  const before = await price();
  assert(before);
  for (const width of [320, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: width < 1100 });
    try {
      const page = await context.newPage();
      const signOut = async () => { await leave(page); await page.getByText("Staff sign-in").waitFor(); };
      await page.goto(origin + "/settings");
      await signIn(page, "Demo Owner");
      const menu = await page.locator("#workspace-nav a").allTextContents();
      for (const gone of ["Branches", "Counter setup", "Clinical settings", "Checkout prices", "Stock ledger", "Prescription handoffs", "Activity log", "Sync queue"]) assert(!menu.includes(gone), gone + " left the menu");
      assert(menu.includes("Settings"));
      await page.getByRole("button", { name: "Add branch" }).waitFor();
      await reflows(page);
      for (const [tab, text] of [["Discounts, tax and accounts", "Which branch’s setup?"], ["Diagnoses and licenses", "Diagnosis catalog"], ["Sync queue", "Check connection and retry pending"], ["Activity log", "Every change to items"]] as const) {
        await page.getByRole("button", { name: tab }).click();
        await page.getByText(text).first().waitFor();
        assert.equal(await page.getByRole("heading", { level: 1 }).textContent(), "Settings");
        await reflows(page);
      }
      await page.goto(origin + "/branches");
      await page.getByRole("button", { name: "Add branch" }).waitFor();

      // Prices: a missing one is called out, and can be set from the list or the item.
      await db.query("DELETE FROM ops.checkout_prices WHERE branch_id=$1 AND product_id=$2", [sent.branch, product.id]);
      await page.goto(origin + "/inventory" + scope);
      await page.getByRole("button", { name: "Set prices" }).click();
      await page.getByLabel(/^Only items with no price/).check();
      const field = page.getByLabel("Price of " + product.name + " at", { exact: false }).and(page.locator("input"));
      await field.fill("1234.50");
      await reflows(page);
      await page.getByRole("button", { name: "Save price of " + product.name + " at" }).click();
      await page.getByText("Price of " + product.name, { exact: false }).and(page.locator(".success")).waitFor();
      assert.equal(await price(), 123450);
      await page.goto(origin + "/prices" + scope);
      await page.getByRole("region", { name: "Selling prices" }).waitFor();
      await page.goto(origin + "/inventory" + scope + "&item=" + product.id + "&position=" + sent.branch);
      await field.fill(String(before / 100));
      await page.getByRole("button", { name: "Save price of " + product.name + " at" }).click();
      await page.locator(".success").waitFor();
      assert.equal(await price(), before);
      await page.getByRole("button", { name: "View stock history" }).click();
      await page.getByRole("heading", { name: "Stock history" }).waitFor();
      await page.getByRole("button", { name: "Back to item" }).click();
      await page.getByRole("heading", { name: product.name }).waitFor();
      await page.goto(origin + "/transfers");
      await page.getByRole("button", { name: "See all stock movements" }).click();
      await page.getByRole("button", { name: "Back to inventory" }).waitFor();
      await reflows(page);
      await signOut();

      // The optometrist sends a prescription and the counter finds the patient at the top of the sale.
      await db.query("UPDATE ops.dispensing_handoffs SET created_at=clock_timestamp() WHERE id=$1", [sent.id]);
      await page.goto(origin + "/patients" + scope + "&patient=" + sent.patient + "&tab=prescriptions");
      await signIn(page, "Demo Optometrist");
      await page.getByRole("button", { name: "Send to the counter" }).click();
      await page.getByText("Prescription sent. The counter can open").waitFor();
      await signOut();
      await page.goto(origin + "/handoffs" + scope);
      await signIn(page, "Demo Counter Staff");
      // Counter staff keep the sync queue in Settings, without the owner's sections.
      const openSettings = async () => {
        if (width < 700) await page.locator("#phone-more").click();
        else await page.locator("#workspace-nav summary").click();
        await page.getByRole("link", { name: "Settings" }).click();
        await page.getByRole("button", { name: "Check connection and retry pending" }).waitFor();
      };
      await openSettings();
      assert.deepEqual(await page.getByRole("group", { name: "Settings sections" }).getByRole("button").allTextContents(), ["Sync queue"]);
      await reflows(page);
      await page.goto(origin + "/settings" + scope);
      await page.getByRole("button", { name: "Check connection and retry pending" }).waitFor();
      await page.goto(origin + "/checkout" + scope);
      const list = page.getByRole("region", { name: "Sent by the optometrist" });
      await list.waitFor();
      await reflows(page);
      const openShift = page.getByRole("button", { name: "Open cash shift", exact: true });
      const start = list.getByRole("button", { name: "Start sale for " + sent.name });
      await openShift.or(start).first().waitFor();
      if (await openShift.isVisible()) await openShift.click();
      await start.click();
      await page.locator(".sale-person").getByText(/, Rx .*OD /).waitFor();
      assert.equal(await list.count(), 0, "The list closes once a customer is chosen");
      await page.getByRole("button", { name: "Walk-in" }).click();
      await list.getByRole("button", { name: "Job without a sale for " + sent.name }).click();
      await page.getByRole("heading", { name: "New standalone job" }).waitFor();
      await page.locator("#content").getByText(sent.name).waitFor();
      await reflows(page);
      console.log("Settings, prices, stock history and sent prescriptions passed at " + width + " CSS px.");
    } finally { await context.close(); }
  }
}
