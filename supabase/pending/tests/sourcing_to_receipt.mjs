// Disposable, in-memory database only. Requires @electric-sql/pglite 0.6.4.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const {PGlite}=createRequire(import.meta.url)('@electric-sql/pglite');
const db=new PGlite();
const read=file=>readFileSync(new URL(file+'.sql',import.meta.url),'utf8').replaceAll('\r\n','\n');
const [setup,checks]=read("sourcing_to_receipt").split("-- APPLY CONTRACT HERE");
try {
 await db.exec(read("supplier_sourcing").split("-- APPLY CONTRACT HERE")[0]);
 await db.exec(setup);
 const grn=read("grn_storage_location_acceptance");
 await db.exec(grn.slice(grn.indexOf("CREATE TABLE locations"),grn.indexOf("\\ir")));
 await db.exec(read("iqc_fixture"));
 for(const migration of ["20261107_supplier_sourcing","20261108_supplier_quote_original","20261109_supplier_quote_decisions","20261110_quote_order","20261111_quote_release","20261112_po_delivery_alerts","20261113_po_dispatch","20261220_inward_component","20261221_require_grn_storage_location","20261225_incoming_rejection_ncr","20261226_iqc","20261226_supplier_response","20261227_supplier_reinspection","20261228_ap_reservations","20261230_ap_handoff"]){
  await db.exec(read("../"+migration));
 }
 // Exercise the first delivery in isolation before the second receipt completes the PO.
 const cut = checks.indexOf("select id into strict l from purchase_order_items where po_id=po and mpn='M2'");
 if (cut < 0) throw Error("Partial delivery checkpoint missing");
 await db.exec("begin;"+checks.slice(0,cut)+`
 if exists(select from ap_iqc_handoffs) then raise exception 'pending receipt forwarded';end if;
 perform record_iqc_disposition(buyer,id,updated_at,'HOLD','Await QA') from incoming_inspections;
 if exists(select from ap_iqc_handoffs) then raise exception 'hold forwarded';end if;
 perform record_iqc_disposition(buyer,id,updated_at,'ACCEPTED','Checked') from incoming_inspections;
 if (select count(*) from pending_ap_receipts())<>1 then raise exception 'partial delivery not forwarded';end if;
 end $$;rollback;`);
 await db.exec(checks);
 await db.exec(read("iqc_decisions"));
 await db.exec(read("supplier_reinspection"));
 await db.exec("alter table vendors add column name text; alter table goods_receipt_notes add column created_at timestamptz default now(); alter table supplier_ncrs add column created_at timestamptz default now(),add column response_due_date date;");
 await db.exec(read("../20261228_supplier_quality"));
 await db.exec(read("supplier_metrics"));
 await db.exec(read("../20261229_scar_alert"));
 await db.exec(read("scar_alert"));
 await db.exec(read("ap_handoff"));
 console.log("PASS: accepted GRN to AP reservation, SCAR alerts and flags, QA verification, monthly metrics, supplier response, QA re-inspection, PR, RFQ, quote, Vault, lead reviews, draft, release, dispatch, delivery, inventory and IQC hold, release and supplier NCR");
} catch(e){console.error(e.message,e.where,e.internalQuery);process.exitCode=1}
finally{await db.close()}
