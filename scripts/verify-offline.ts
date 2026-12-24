import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/api/app.ts";

export async function verifyOffline(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  const app = buildApp(pool, undefined, { mode: "demo" });
  function call(method: "GET" | "POST" | "PUT", url: string, token?: string, payload?: object) {
    return app.inject({ method, url: "/api" + url, payload, headers: token ? { authorization: "Bearer " + token } : {} });
  }
  async function check(response: ReturnType<typeof call>, status = 200) {
    const result = await response;
    assert.equal(result.statusCode, status, result.body);
    return result.body ? result.json() : undefined;
  }
  async function signIn(name: string) {
    const accounts = await check(call("GET","/auth/demo-users"));
    const staffId = accounts.find((account: { name: string }) => account.name === name).id;
    return (await check(call("POST","/auth/demo-session",undefined,{staffId}),201)).token as string;
  }
  const op = () => ({ requestKey: randomUUID() });
  try {
    const owner = await signIn("Demo Owner");
    const cashier = await signIn("Demo Cashier");
    const stock = await signIn("Demo Counter Staff");
    const clinician = await signIn("Demo Optometrist");
    const branches = await check(call("GET","/branches",owner));
    const city = branches.find((branch: {code:string}) => branch.code === "ILOILO-CITY-DEMO").id;
    const pavia = branches.find((branch: {code:string}) => branch.code === "PAVIA-DEMO").id;
    const alt = async (name: string, branchId: string) => {
      const result = await pool.query("INSERT INTO ops.staff (provider,subject,name) VALUES ('demo',$1,$2) RETURNING id",
        [randomUUID(),name]);
      await check(call("PUT",`/branches/${branchId}/memberships`,owner,{staffId:result.rows[0].id,role:"counter"}),204);
      return signIn(name);
    };
    const second = await alt("Second checkout clerk",city);
    const remote = await alt("Pavia checkout clerk",pavia);
    const product = await check(call("POST","/products",owner,{
      sku:"OFFLINE-FRAME",barcode:"OFFLINE-001",name:"Offline synthetic frame",variant:"Demo",category:"Frames",reorderPoint:0,
    }),201);
    const productId = product.id;
    const api = (branch: string) => "/operations/" + branch;
    const adjust = (branch: string, kind: string, quantity: number) =>
      check(call("POST","/inventory/adjustments",stock,{ branchId:branch,productId,kind,quantity,reason:"Synthetic offline check",...op() }));
    const position = async (branch: string) => (await check(call("GET",`/inventory?branchId=${branch}&productId=${productId}`,stock)))[0];
    for (const branch of [city,pavia]) {
      await check(call("PUT",api(branch)+"/prices",owner,{productId,unitPrice:12345}));
      await adjust(branch,"receipt",1);
    }
    async function enroll(branch: string, token: string, capability: string) {
      const deviceId = randomUUID();
      return { ...await check(call("POST",api(branch)+"/enroll",token,{deviceId,capability})),deviceId };
    }
    const shiftA = await check(call("POST",api(city)+"/shifts",cashier));
    const shiftB = await check(call("POST",api(city)+"/shifts",second));
    const shiftC = await check(call("POST",api(pavia)+"/shifts",remote));
    const [a,b,c] = await Promise.all([enroll(city,cashier,"sale"),enroll(city,second,"sale"),enroll(pavia,remote,"sale")]);
    const sale = (grant: {id:string;deviceId:string}, shift: {id:string}) => ({
      leaseId:grant.id,deviceId:grant.deviceId,shiftId:shift.id,cash:20000,lines:[{productId,unitPrice:12345,quantity:1}],...op(),
    });
    const first = sale(a,shiftA);
    await check(call("POST",api(pavia)+"/sales",cashier,first),403);
    await check(call("POST",api(city)+"/sales",second,first),409);
    await check(call("POST",api(city)+"/sales",cashier,{...first,deviceId:randomUUID()}),409);
    await check(call("POST",api(city)+"/sales",cashier,{...first,leaseId:null}),400);
    await check(call("POST",api(city)+"/sales",cashier,{...first,deviceId:null}),400);
    const competing = sale(b,shiftB);
    const race = await Promise.all([call("POST",api(city)+"/sales",cashier,first),call("POST",api(city)+"/sales",second,competing),
      call("POST",api(pavia)+"/sales",remote,sale(c,shiftC))]);
    assert.deepEqual(race.slice(0,2).map((result) => result.statusCode).sort(),[200,409]);
    assert.equal(race[2].statusCode,200,race[2].body);
    const firstWon = race[0].statusCode === 200;
    const winner = firstWon ? cashier : second;
    const loser = firstWon ? second : cashier;
    const payload = firstWon ? first : competing;
    const declined = firstWon ? competing : first;
    const result = race[firstWon ? 0 : 1].json();
    assert.equal(result.total,12345);
    assert.deepEqual(await check(call("POST",api(city)+"/sales",winner,payload)),result);
    assert.equal((await position(city)).onHand,0);
    assert.equal((await position(pavia)).onHand,0);
    assert.equal((await check(call("GET",api(city)+"/sales/"+result.id,winner))).lines[0].sku,"OFFLINE-FRAME");
    await check(call("GET",api(city)+"/sales/"+result.id,loser),404);
    const resolution = api(city)+"/resolutions/"+declined.requestKey;
    await check(call("PUT",resolution,loser,{capability:"sale",reason:"Synthetic cash returned",reference:"DEMO-RETURN"}));
    await check(call("POST",api(city)+"/sales",loser,declined),409);
    await check(call("PUT",api(city)+"/resolutions/"+payload.requestKey,winner,{capability:"sale",reason:"Uncertain",reference:""}),409);
    const close = await check(call("POST",api(city)+`/shifts/${payload.shiftId}/close`,winner,{count:12000,...op()}));
    assert.equal(close.expected,12345);
    assert.equal(close.variance,-345);
    assert.deepEqual(await check(call("POST",api(city)+"/sales",winner,payload)),result);
    await check(call("POST",api(city)+"/sales",winner,{...payload,...op()}),409);

    await adjust(city,"receipt",1);
    const nextShift = await check(call("POST",api(city)+"/shifts",winner));
    const queued = sale(firstWon ? b : a, firstWon ? shiftB : shiftA);
    const connected = {
      ...op(), patientId:null, handoffId:null, referralPatientId:null, discount:"none", shiftId:nextShift.id,
      lines:[{productId, unitPrice:12345, quantity:1, reserved:false}], job:null,
      payment:{tender:"cash", amount:12345, received:12345, reference:""}, expectedTotal:12345,
      accountId:null, guaranteeReference:"", externalReference:"",
    };
    const contenders = await Promise.all([
      call("POST", "/counter/" + city + "/sales", winner, connected),
      call("POST", api(city) + "/sales", loser, queued),
    ]);
    assert.deepEqual(contenders.map((response) => response.statusCode).sort(), [200,409]);
    assert.equal((await position(city)).onHand,0);
    assert.equal((await pool.query("SELECT count(*)::int AS count FROM ops.counter_posted_payments WHERE sale_id=$1",
      [contenders.find((candidate) => candidate.statusCode === 200)!.json().id])).rows[0].count,1);
    const expired = await enroll(city,winner,"sale");
    await pool.query("UPDATE ops.offline_leases SET expires_at=now() WHERE id=$1", [expired.id]);
    const blocked = await check(call("POST",api(city)+"/sales",winner,sale(expired,nextShift)),409);
    assert.match(blocked.message,/inactive or expired/);

    await adjust(city,"receipt",3);
    const countGrant = await enroll(city,stock,"count");
    const snapshot = countGrant.products.find((row: {id:string}) => row.id === productId);
    const count = { leaseId:countGrant.id,deviceId:countGrant.deviceId,productId,quantity:2,baseline:snapshot.onHand,
      revision:snapshot.revision,at:new Date().toISOString(),reason:"Synthetic recount",...op() };
    await check(call("POST",api(pavia)+"/counts",stock,count),409);
    const captured = await Promise.all([1,2].map(() => check(call("POST",api(city)+"/counts",stock,count))));
    assert.deepEqual(captured[0],captured[1]);
    assert.equal((await position(city)).onHand,3);
    const secondObservation = await check(call("POST",api(city)+"/counts",stock,{...count,...op(),reason:"Another simultaneous observation"}));
    await check(call("GET",api(city)+"/counts?ids="+secondObservation.id,clinician),403);
    assert.deepEqual(await check(call("GET",api(pavia)+"/counts?ids="+secondObservation.id,stock)),[]);
    await adjust(city,"receipt",1);
    await adjust(city,"issue",1);
    const reports = await check(call("GET",api(city)+"/counts?ids="+captured[0].id,stock));
    assert.equal(reports[0].onHand,3);
    assert.notEqual(reports[0].revision,snapshot.revision);
    const confirm = api(city)+`/counts/${captured[0].id}/confirm`;
    await check(call("POST",confirm,stock,{quantity:2,revision:reports[0].revision,recounted:false,reason:"Prior count",...op()}),409);
    const recount = { quantity:2,revision:reports[0].revision,recounted:true,reason:"Fresh verification",...op() };
    const [posted,retried] = await Promise.all([1,2].map(() => check(call("POST",confirm,stock,recount))));
    assert.deepEqual(posted,retried);
    assert.equal(posted.delta,-1);
    await check(call("POST",confirm,stock,{...recount,...op()}),409);
    assert.equal((await position(city)).onHand,2);
    const movement = await check(call("GET", "/reports/dashboard?branches=" + city, owner));
    assert.equal(movement.movement.issued.find((row: { productId: string }) => row.productId === productId)?.units, 2);
    assert(movement.movement.issued.every((row: { branchId: string }) => row.branchId === city));
    await pool.query(`INSERT INTO ops.reservations(branch_id,product_id,reference,quantity)
      VALUES ($1,$2,'PHASE6-COUNT-RESERVED',2)`, [city,productId]);
    const [secondReview] = await check(call("GET",api(city)+"/counts?ids="+secondObservation.id,stock));
    const secondConfirm = api(city)+`/counts/${secondObservation.id}/confirm`;
    const stale = await check(call("POST",secondConfirm,stock,{...op(),quantity:2,revision:reports[0].revision,recounted:false,reason:"Stale"}),409);
    assert.match(stale.message,/changed/i);
    const reserved = await check(call("POST",secondConfirm,stock,{
      ...op(),quantity:1,revision:secondReview.revision,recounted:true,reason:"Would undercount a reservation",
    }),409);
    assert.match(reserved.message,/reserved/);
    const matched = await check(call("POST",secondConfirm,stock,{
      ...op(),quantity:2,revision:secondReview.revision,recounted:true,reason:"Count matched current stock",
    }));
    assert.equal(matched.movementId,null);
    const [reviewed] = await check(call("GET",api(city)+"/counts?ids="+secondObservation.id,stock));
    assert(reviewed.reviewedAt);
    assert.equal(reviewed.reviewedQuantity,2);
    await check(call("POST",api(city)+`/enrollment/${countGrant.id}/revoke`,stock));
    await check(call("POST",api(city)+"/counts",stock,{...count,...op()}),409);
    await check(call("GET","/offline-devices",cashier),403);
    const devices = await check(call("GET","/offline-devices?branch="+city,owner)) as { deviceId: string; staffId: string; uses: string[] }[];
    const device = devices.find((row) => row.deviceId === a.deviceId)!;
    assert.deepEqual(device.uses,["sale"]);
    assert(!devices.some((row) => row.deviceId === c.deviceId || row.deviceId === countGrant.deviceId));
    const lost = { deviceId:device.deviceId,branchId:city,staffId:device.staffId };
    await check(call("POST","/offline-devices/stop",cashier,lost),403);
    await check(call("POST","/offline-devices/stop",owner,lost));
    await check(call("POST","/offline-devices/stop",owner,lost),409);
    assert.match((await check(call("POST",api(city)+"/sales",cashier,sale(a,shiftA)),409)).message,/grant is inactive/);
    const stops = await pool.query("SELECT 1 FROM ops.audit_log WHERE entity='offline_leases' AND actor_id=(SELECT id FROM ops.staff WHERE name='Demo Owner')");
    assert(stops.rowCount);
    console.log("Offline API checks passed for concurrent checkout, branch and device scope, review, and duplicate stock and cash posting.");
  } finally { await app.close(); }
}
