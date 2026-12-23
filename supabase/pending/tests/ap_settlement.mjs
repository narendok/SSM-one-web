// Empty, in-memory PostgreSQL. Run with @electric-sql/pglite on NODE_PATH.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const { PGlite } = createRequire(import.meta.url)("@electric-sql/pglite");
let db = new PGlite();
async function run(url, beforeTest=false) {
  const sql = readFileSync(url,"utf8").replaceAll("\r\n","\n");
  const sections = (beforeTest ? sql.split('DO $test$')[0] : sql).split(/^\\ir (.+)$/m);
  for (const [index, section] of sections.entries()) {
    if (index % 2) await run(new URL(section,url));
    else if (section.trim()) await db.exec(section);
  }
}
try {
  await run(new URL("ap_milestone_guard_local_acceptance.sql",import.meta.url));
  await db.close();
  db = new PGlite();
  await run(new URL("ap_milestone_guard_local_acceptance.sql",import.meta.url),true);
  await run(new URL("../20270101_ap_matrix.sql",import.meta.url));
  await run(new URL("ap_matrix.sql",import.meta.url));
  console.log("PASS: matrix assignment, AP reservations, invoice review, exceptions, milestone approval, payment and history");
} catch (e) {
  console.error(e.message,e.where,e.internalQuery);
  process.exitCode=1;
} finally { await db.close(); }
