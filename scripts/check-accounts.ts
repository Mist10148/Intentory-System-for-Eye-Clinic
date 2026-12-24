import "./use-test-database.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { buildApp } from "../src/api/app.ts";
import { createPool, requireSyntheticDatabase } from "../src/api/db/pool.ts";

requireSyntheticDatabase();
const pool = createPool();
const owner = randomUUID(), applicant = randomUUID(), invite = randomUUID(), denied = randomUUID();
const email = "test@example.invalid";
const original = globalThis.fetch;
const used = new Set<string>();
process.env.SUPABASE_SECRET_KEY = "sb_secret_synthetic";
const app = buildApp(pool, undefined, {mode:"supabase",origin:"https://synthetic.supabase.co",publishableKey:"sb_publishable_test"});
const user = (id:string) => ({id,email,email_confirmed_at:"2026-01-01",role:"authenticated"});
globalThis.fetch = async (url,options) => {
  const path = String(url).split("/auth/v1/")[1];
  const payload = JSON.parse(String(options?.body ?? "{}"));
  if (path === "signup" || path === "recover") return Response.json({});
  if (path === "invite") {
    assert.equal(new Headers(options?.headers).get("apikey"),"sb_secret_synthetic");
    return Response.json({id:invite,email:payload.email});
  }
  if (path === "user" && options?.method === "PUT") {
    assert.equal(payload.password,"synthetic-new");
    return Response.json({});
  }
  if (path === "user") return Response.json(user(new Headers(options?.headers).get("authorization")!.slice(7)));
  if (path === "token?grant_type=password") return Response.json({
    access_token:payload.email === "owner@example.invalid" ? owner : applicant, token_type:"bearer",
  });
  if (path === "verify") {
    const key = payload.token_hash || payload.token;
    if (!key || used.has(key) || key === "000000") return Response.json({}, {status:400});
    used.add(key);
    const id = key === "decline-ticket" ? denied : payload.type === "invite" ? invite : applicant;
    return Response.json({access_token:id,user:user(id)});
  }
  throw new Error("Unexpected provider call");
};
const call = (path:string, token:string, payload?:object) => app.inject({
  method: payload ? "POST" : "GET",url:"/api/"+path,headers:token ? {authorization:"Bearer "+token} : {},payload,
});
const browser = await chromium.launch({ executablePath:process.env.OFFLINE_BROWSER_EXECUTABLE });
try {
  const {rows:[branch]} = await pool.query("SELECT id FROM ops.branches WHERE active LIMIT 1");
  await pool.query("INSERT INTO ops.staff(provider,subject,name,owner) VALUES ('supabase',$1,'Test owner',true)",[owner]);
  const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block"});
  page.setDefaultTimeout(5000);
  await page.route("**/*",async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname.startsWith("/api/")) {
      const response = await app.inject({method:request.method() as "POST"|"GET",url:url.pathname + url.search,
        headers:request.headers(),payload:request.postData() || undefined});
      await route.fulfill({status:response.statusCode,contentType:"application/json",body:response.body});
    } else if (url.pathname === "/" || url.pathname.startsWith("/assets/")) {
      const file = url.pathname === "/" ? "/index.html" : url.pathname;
      await route.fulfill({body:await readFile("dist/web"+file),contentType:file.endsWith(".js") ? "application/javascript" :
        file.endsWith(".css") ? "text/css" : file.endsWith(".woff2") ? "font/woff2" : "text/html"});
    } else await route.abort();
  });
  await page.goto("http://localhost/");
  const click = (name:string) => page.getByRole("button",{name,exact:true}).click();
  await click("Sign up");
  await page.getByLabel("Email",{exact:true}).fill(email);
  await page.locator("#password").fill("synthetic-new");
  await click("Show new password");
  assert.equal(await page.locator("#password").getAttribute("type"),"text");
  assert.equal(await page.locator("#repeat").getAttribute("type"),"password");
  await click("Hide new password");
  await page.locator("#repeat").fill("synthetic-new");
  await click("Create account");
  await page.getByText(/Check your inbox/).waitFor();
  await click("Forgot password?");
  await click("Email code");
  await click("Send reset code");
  await page.getByLabel("Email code").fill("123456");
  await page.locator("#password").fill("synthetic-new");
  await page.locator("#repeat").fill("synthetic-new");
  await click("Save password");
  await page.getByText(/Password saved/).waitFor();
  for (const code of ["000000","123456"]) {
    assert.equal((await call("auth/confirm","",{type:"recovery",email,code,password:"synthetic-new"})).statusCode,401);
  }
  for (const type of ["recovery","invite"]) {
    const payload = {type,hash:type+"-ticket",password:"synthetic-new"};
    await page.goto("http://localhost/?mail=" + type + "#type=" + type + "&token_hash=" + payload.hash);
    await page.locator("#password").fill("synthetic-new");
    assert.equal(new URL(page.url()).hash,"");
    await page.locator("#repeat").fill("synthetic-new");
    await click("Save password");
    await page.getByText(/Password saved/).waitFor();
    assert.equal((await call("auth/confirm","",payload)).statusCode,401);
  }
  for (const hash of ["signup-ticket","decline-ticket"]) {
    assert.equal((await call("auth/confirm","",{type:"signup",hash})).statusCode,403);
  }
  assert.equal((await call("session",applicant)).statusCode,403);
  assert.equal((await call("auth/supabase-session","",{email,password:"synthetic-new"})).statusCode,403);
  await page.getByLabel("Email",{exact:true}).fill("owner@example.invalid");
  await page.locator("#password").fill("synthetic-new");
  await click("Sign in");
  await page.locator("#phone-more").click();
  await page.getByRole("link",{name:"Access management"}).click();
  await page.getByText("Pending requests").waitFor();
  await page.getByText("Invite staff").waitFor();
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  const access = "auth/access";
  const grants = [{branch:branch.id,role:"counter"}];
  const approve = {action:"approve",subject:applicant,name:"Synthetic staff",grants};
  assert.equal((await call(access,owner,{...approve,grants:[{branch:branch.id,role:"owner"}]})).statusCode,400);
  assert.equal((await call(access,owner,approve)).statusCode,200);
  assert.equal((await call("auth/supabase-session","",{email,password:"synthetic-new"})).statusCode,200);
  assert.equal((await call(access,owner,approve)).statusCode,409);
  assert.equal((await call(access,applicant)).statusCode,403);
  assert.equal((await call(access,applicant,approve)).statusCode,403);
  assert.equal((await call(access,owner,{action:"decline",subject:denied})).statusCode,200);
  assert.equal((await call("session",denied)).statusCode,403);
  assert.equal((await call(access,owner,{action:"invite",email:"invited@example.invalid",name:"Invite",grants})).statusCode,200);
  for (const token of [applicant,invite]) {
    const session = (await call("session",token)).json();
    assert.equal(session.actor.owner,false);
    assert.deepEqual(session.branches.map((b:{roles:string[]})=>b.roles),[["counter"]]);
  }
  console.log("Account forms, provider requests, one-time verification, assignments and owner restrictions passed.");
} finally {
  globalThis.fetch = original;
  await browser.close();
  const subjects = [owner,applicant,invite,denied];
  await pool.query("DELETE FROM ops.access_requests WHERE subject=ANY($1::uuid[])",[subjects]);
  await pool.query("DELETE FROM ops.memberships WHERE staff_id IN (SELECT id FROM ops.staff WHERE subject=ANY($1))",[subjects]);
  await pool.query("DELETE FROM ops.staff WHERE subject=ANY($1)",[subjects]);
  await app.close();
}
