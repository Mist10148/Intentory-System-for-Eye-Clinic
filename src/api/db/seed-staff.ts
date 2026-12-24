import type { Pool } from "pg";

// Made-up staff records for the demo branches. Government numbers are left out, so the owner sees what is missing.
export async function seedStaff(pool: Pool) {
  const { rows: [existing] } = await pool.query("SELECT 1 FROM ops.staff_records LIMIT 1");
  if (existing) return 0;
  const { rows: accounts } = await pool.query<{ id: string; name: string }>("SELECT id,name FROM ops.staff WHERE provider='demo'");
  const { rows: branches } = await pool.query<{ id: string; code: string }>("SELECT id,code FROM ops.branches");
  const people = [
    ["Demo Counter Staff", "Counter staff", "regular", "2023-02-06", "1994-06-14", "ILOILO-CITY-DEMO", null],
    ["Demo Optometrist", "Optometrist", "regular", "2021-08-02", "1988-11-03", "ILOILO-CITY-DEMO", 45],
    ["Pavia cashier", "Counter staff", "probationary", "2026-07-01", "2001-01-22", "PAVIA-DEMO", null],
    ["Jaro cashier", "Counter staff", "regular", "2022-05-16", "1996-09-30", "JARO-DEMO", null],
    ["Molo cashier", "Counter staff", "contractual", "2024-10-07", "1999-03-08", "MOLO-DEMO", null],
  ] as const;
  const client = await pool.connect();
  let added = 0;
  try {
    await client.query("BEGIN");
    const owner = accounts.find((row) => row.name === "Demo Owner")?.id;
    for (const [index, [name, position, employment, hiredOn, birthDate, code, licenseDays]] of people.entries()) {
      const staff = accounts.find((row) => row.name === name)?.id, branch = branches.find((row) => row.code === code)?.id;
      if (!staff || !branch || !owner) continue;
      const { rows: [{ id }] } = await client.query(`INSERT INTO ops.staff_records(branch_id,employee_no,staff_id,profile)
        VALUES ($1,$2,$3,$4::jsonb||jsonb_build_object('licenseExpiresOn',CASE WHEN $5::int IS NULL THEN NULL ELSE ((now() AT TIME ZONE 'Asia/Manila')::date+$5)::text END)) RETURNING id`,
      [branch, `EMP-${String(index + 1).padStart(3, "0")}`, staff, JSON.stringify({ name, position, employment, hiredOn, birthDate, phone: `+63 900 300 000${index + 1}`,
        address: "Iloilo · synthetic address", emergencyContact: "Synthetic contact", gsisApplicable: false }), licenseDays]);
      await client.query(`INSERT INTO ops.staff_schedules(employee_id,weekday,branch_id,starts_at,ends_at,actor_id,since)
        SELECT $1,d,$2,'09:00','18:00',$3,(now() AT TIME ZONE 'Asia/Manila')::date-35 FROM generate_series(1,6) d`, [id, branch, owner]);
      await client.query(`INSERT INTO ops.staff_attendance(employee_id,branch_id,actor_id,day,schedule,status,time_in,time_out)
        SELECT $1,$2,$3,d::date,'09:00–18:00',CASE WHEN n%11=4 THEN 'late' WHEN n%17=9 THEN 'leave' ELSE 'present' END,
          CASE WHEN n%17=9 AND n%11<>4 THEN NULL WHEN n%11=4 THEN time '09:12' ELSE time '08:54' END,CASE WHEN n%17=9 AND n%11<>4 THEN NULL ELSE time '18:03' END
        FROM (SELECT d,row_number() OVER (ORDER BY d)::int+$4::int AS n FROM generate_series((now() AT TIME ZONE 'Asia/Manila')::date-30,(now() AT TIME ZONE 'Asia/Manila')::date-1,interval '1 day') d
          WHERE extract(dow FROM d)<>0) days`, [id, branch, owner, index * 3]);
      await client.query(`INSERT INTO ops.staff_contributions(employee_id,branch_id,actor_id,month,agency,paid,reference,paid_on)
        SELECT $1,$2,$3,m::date,a,true,'DEMO-'||to_char(m,'YYYYMM')||'-'||left(a,3),m::date+9
        FROM generate_series(date_trunc('month',now() AT TIME ZONE 'Asia/Manila')-interval '4 months',date_trunc('month',now() AT TIME ZONE 'Asia/Manila')-interval '1 month',interval '1 month') m,
          unnest(ARRAY['SSS','PhilHealth','Pag-IBIG']) a WHERE m>=date_trunc('month',$4::date)`, [id, branch, owner, hiredOn]);
      await client.query("INSERT INTO ops.staff_leave_balances(employee_id,branch_id,actor_id,minutes) VALUES ($1,$2,$3,2400)", [id, branch, owner]);
      added += 1;
    }
    await client.query("COMMIT");
    return added;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}
