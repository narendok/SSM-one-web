# SSM One — document catalogue

Refined: 18 October 2026. **Reference for the web portal; not another implementation plan.**

**Current expanded catalogue: 54 document/record families.** The historical baseline mapped 89 original annexure blocks into 38 families, including Customer Register and Master/SOR clarifications. The updated master plan adds 16 explicitly itemized families below. A family is a logical group, not one mandatory file. Unique subtypes and confidential scopes stay separate; no source requirement is discarded.

Use [the web master plan](SSM_ONE_WEB_PORTAL_MASTER_PLAN.md) for delivery order. The full source/code mapping is in [the catalogue JSON](SSM_ONE_DOCUMENT_CATALOGUE.json); original wording and aliases remain in [the source inventory](sources/ORIGINAL_DOCUMENT_CATALOGUE_2026-10-03.json).

## Expanded inventory and auditable counts

| Measure | Count / boundary |
|---|---|
| Current document / record families | **54** = 38 historical + 16 additional |
| Original annexure blocks | **89**, historical provenance only |
| Newly itemized record types | **80**, listed below; not a total of all legacy subtypes |
| Explicit specialized DOCX templates in master plan §7 | **12** |
| All template variants / generated output types | **Not finalized**: reference templates and exact format mapping still require inspection |

Do not add these measures together. A template, completed business record and DOCX/PDF/XLSX rendition are different layers. New rows split out previously implicit operational scope; no claim that every row is a new requirement or needs its own file. D01–D38 and their original source mappings remain preserved. New identifiers are catalogue references, not official business numbers.

| ID | Additional family | Owner | Explicit record types |
|---|---|---|---|
| D39 | Procurement transactions | Procurement | Purchase requisition; RFQ; Supplier quotation comparison; Purchase order; PO revision; Supplier acknowledgement; ASN / shipment notice |
| D40 | Receiving and incoming quality | Procurement / Quality | GRN; Incoming inspection; Lot release / hold disposition; Supplier return |
| D41 | Inventory and material movements | Procurement / Stores | Stock ledger; Material issue; Material return; Stock transfer; Stock adjustment; Cycle count; Picking / reservation |
| D42 | Production execution and genealogy | Production | Work order; Production route / traveller; Build configuration; Serial / lot genealogy; Programming result; Packaging / dispatch record |
| D43 | Delivery installation and customer service | Sales / assigned Service | Delivery receipt; Installation record; Service ticket; Service visit MOM / inspection report; Service closure |
| D44 | Budget planning and allocation | Finance | Budget version; Department / project allocation; Member spending envelope; Budget transfer / amendment; Forecast |
| D45 | Expenses and payment evidence | Finance | Expense claim; Receipt / matching evidence; Expense decision; Reimbursement / payment reference; Credit / reversal |
| D46 | Serialized asset register and custody | Facility / authorized asset owners | Asset record; Custody assignment; Acceptance / return; Asset compatibility relation; Asset condition / disposal history |
| D47 | People policy and applicability | HR | Leave policy revision; Travel policy revision; Policy applicability; Policy acknowledgement |
| D48 | Leave holidays attendance and travel | HR | Leave request; Leave balance ledger; Holiday calendar; Attendance observation / correction request; Travel request |
| D49 | Training assignments and assessments | HR / assigned coordinators | Training assignment; Session / attendance evidence; Assessment; Effectiveness follow-up; Training feedback; Competency / certificate record |
| D50 | Monthly employee reviews | HR / assigned reviewers | Self-review; Reviewer feedback; Review clarification / resubmission; Final review decision |
| D51 | Customer feedback and follow-up | Sales / assigned Service | Project journey feedback; Delivery feedback; Installation / service feedback; Feedback follow-up |
| D52 | Newsletter controlled drafts | Authorized editorial owner | Period newsletter draft; Source inclusion / revision manifest; Editorial review / publication decision |
| D53 | Shared document intake and conversion | Owning business department | Import source / extraction review; Column / field mapping; Correction / reconciliation record; Controlled target draft linkage |
| D54 | Workflow and controlled document governance | Authorized workflow / document owners | Template revision; Workflow / approval matrix revision; Document preparation / review receipt; Client publication / notification receipt; Project decision log; Deviation request / disposition |

The twelve named specialized templates are: SOR, NDA, Quotation, Contract review, PRS, BOM cost tracker, DFMEA, Control plan, DVP&R, PDI, Tax invoice, Skill matrix. These are not the full future template count. Newsletter, MOM, forms and policy layouts require individual format acceptance. Dashboards, scan lookup, workflow diagrams and reminders are interfaces/events, not automatically documents. Google API integration and automatic email sending remain excluded.

## Confirmed master-plan alignment — 18 October 2026

This section aligns the existing 38-family reference with the confirmed newer master-plan decisions. It does not create 38 mandatory files, certify implementation, or add another delivery roadmap. The original 89-block coverage and stable family IDs are unchanged. New UI/workflow capabilities are mapped as overlays; not every feature becomes a DOCX template. JSON records the same mapping under confirmed_master_plan_alignment and each affected family.

| Confirmed addition | Existing family IDs | Clarification |
|---|---|---|
| Template ownership and approval | D01 | Web-only scoped lead template editing; members fill/verify instances; authenticated Prepared by; lead review/return; configured CPO hardware/product, CTO software and CEO business/money routing; exact revision and separate release. |
| Customer onboarding and requirement intake | D02 D03 D04 D05 D08 | Pending customer registration with Sales/Finance reviews; separate progressive technical intake, assigned feasibility/conflicts and exact baseline acceptance. Customer form submission is not automatic activation or project start. |
| Research, visit testing and MOM | D13 D25 | Assigned R&D/Service mobile observations/readings/evidence generate reviewable report drafts. Service/complaint context remains distinct; not every visit is a nonconformance or DVP. Client-visible MOM is separately accepted/published with a notification; copy email subject/body only, manual sending. |
| People policies, forms and monthly reviews | D01 D27 D28 D29 | Web policy/template administration; mobile applicable policy reads, assigned forms, training and monthly self-review/feedback; leave/calendar, attendance/travel rules and reviewer scope remain contract-dependent. HR case privacy stays separate. |
| Timing matrix and reminders | D01 D27 D32 | Versioned configurable recurrence/event triggers, current assignees/reviewers, quiet hours, dedup and completion cancellation. Suggested defaults are organizational proposals, not IATF-mandated intervals. |
| Newsletter draft and common summaries | D38 D01 | Reviewable period summary rendition from permitted verified milestones, source pins and manual-edit preservation. No automatic external sending or invented achievements; no separate authority or mandatory document per project. |
| Client view, verification and feedback | D04 D13 D23 D25 D26 D38 | Published client project/order/service projection, company/individual isolation, required inputs, immediate eligible milestone feedback and independent support tickets. Scan/manual reference verifies permitted recorded device/document status, not physical authenticity. Keep internal costs/private remarks excluded. |
| Department and project Process Flow | D01 D21 D32 | Main lifecycle overview and lead Process Flow menu. Diagram configuration editing reuses the same protected settings contract; draft/validate/review/activate, history and gate checks. Production PFD is a distinct technical subtype, not the portal workflow editor. |
| Web/Android handoff | D01 | Separate web/backend master and Android build plan; explicit planned contract packet with caller scope, payloads, replay/version pins, receipts/readback and device acceptance. No mobile business backend or inferred installation. |

**Template decision:** authorized department leads maintain controlled web templates/header/footer and revisions; assigned members verify auto-filled source data and complete permitted fields. Preparation, lead review/return, applicable management approval and release remain separate exact-revision receipts. A signature image is not approval. Shared templates require explicit ownership; lead status does not itself grant template or executive-route authority.

**Drive placement:** blank policies/templates/definitions are Common; customer/internal project reports follow the matching project group; actual non-project training/review/service/case records are Other department work. Reuse one controlled template revision across instances. A policy, blank form, submitted response and completed review are different records, even within one family. Scope and confidentiality remain enforced independently of folder labels.

**Selected scope exclusions:** Google Drive/Docs/Sheets API/provider integration remains outside the selected implementation decision. No automatic email sending or mailbox-draft integration; MOM subject/content is copied for manual sending. No automatic publication, test pass, client acceptance, spend decision or project start. New client layout approval is a design baseline only. Reference template folders are still pending actual user-supplied access.

**Verification boundary:** this catalogue describes target behavior. Existing record APIs, template editors, private file persistence, source-calculation authority, ordinary employee/client/lead permissions, reminders, report generation and device flows require their own accepted contracts/evidence. The [web master plan](SSM_ONE_WEB_PORTAL_MASTER_PLAN.md) governs sequencing; the separate Android build plan and planned handoff govern mobile implementation.

## Current usable flow — prioritize these independently

| Family | Needed behavior | Format |
|---|---|---|
| Customer Register | Customer master and contacts refresh one Sales workbook | Existing records → genuine synced XLSX |
| Enquiries & Opportunities | One linked queue, owner, next action and review status | Software records |
| Master Specification / SOR | Customer inputs captured once with immutable source/revision | Versioned fields + editable DOCX rendition |
| Feasibility / contract review | Selected department/person reviews, evidence, conditions and notifications | Review records + DOCX rendition |
| Confirmed PRS / project start | Approved pinned baseline and explicit authorized project creation | Baseline record + DOCX |

NDA is required only when the configured customer/program calls for it. Quotation, sourcing, development, testing and production documents follow their applicable stage. Missing private DOCX/XLSX contracts block those saves; they do not make the entire catalogue a prerequisite for unrelated working features.

## Common pack and the four Drive groups

Each of the **eight existing departments** maintains its own SOP, authority/roles matrix, KPI definitions and applicable blank templates/work instructions. Reuse controlled revisions; do not generate a new common pack for every project. Engineering disciplines remain workstreams.

- **Common documents:** approved standards, policies, templates and definitions.
- **Internal projects / Client projects:** actual applicable project records/files, linked to the same source and revision.
- **Other department work:** customer/supplier/personnel registers, recurring reviews, tickets and non-project operational work.

Periodic reviews are record types, not another top-level folder. PPAP is a conditional type; Starred is a shortcut. Existing protected folder mapping is preserved until a reviewed change; this catalogue does not move files.

## Department catalogue

All entries below are target/reference families. Actual readiness comes from saved records, file bytes and accepted contracts. Review frequency, owner assignments and requiredness are configured; source headings do not enforce them.

### Each department

| Document / record family | Format | Use / applicability |
|---|---|---|
| Common operating pack: SOPs, authority matrix and work instructions | DOCX / approved references | Maintain one controlled pack per department/workstream; reuse its revision across projects. Includes engineering/SDLC/CI standards, FIFO and nonconformance procedures. |

### Sales

| Document / record family | Format | Use / applicability |
|---|---|---|
| Customer Register and contacts | Software records → synced XLSX | One managed Customer Register.xlsx from Customer master; refresh additions/changes, retain revisions. Not one file per customer and not external Excel import. |
| Enquiries & Opportunities register / pipeline reviews | Software records / review log | One linked queue and stage/owner/review tracking; pipeline review uses the same records rather than duplicate forms. |
| Master Specification / customer inputs / SOR | Versioned fields + DOCX | Capture known requirements once, preserve source/customer/revision, reuse in feasibility and project start. SOR is a rendition, not another source of truth. |
| Feasibility / contract review | Assigned review records + DOCX | Selected departments record scope, owner, due date, evidence, decision and conditions; one consolidated review links the contributions. |
| Quotation / commercial proposal | DOCX / commercial records | When an opportunity requires a commercial offer; scoped Finance input, explicit issuance and version history. |

### Hardware / R&D

| Document / record family | Format | Use / applicability |
|---|---|---|
| PRS / confirmed requirement baseline | Versioned baseline + DOCX | After required feasibility/confirmation, pin the exact approved requirements for explicit project start and engineering. |
| Architecture / block diagram / HSI | Design files / specification | Applicable engineering scope; architecture and HSI remain distinct linked subtypes and exact source revisions. |
| Design and release file package | Native CAD / schematic / PCB / ZIP | Engineer-provided schematic, Gerber/fabrication, enclosure/STEP and drawing/tooling files. ERP links real artifacts and checksums; it does not generate CAD. |
| Engineering BOM / cost tracker | Authoritative BOM + workbook rendition | Saved tentative/final BOM; Procurement reviews the same pinned parts/revision. Exports do not create duplicate BOM authorities or stock movements. |
| DFMEA | Structured ratings/actions + DOCX | When design risk analysis is applicable; ratings, actions and closure come from actual engineers/reviewers. |
| POC / design verification / DVP&R | Test records + evidence / DOCX | At applicable POC/validation stages; separate plan and measured-result subtypes, linked source/firmware/sample revisions. |
| Design change / ECO / ECN review | Change register + evidence | On a change or failed review; preserve previous decisions and record impact/effectivity. Stage/ECO audits read this history. |
| Software quality / security / performance review | Review records | Only firmware/software/cloud scopes that need these reviews; frequency is configured, not imposed on every project. |
| DRC / component-library review | Review records | When hardware/library review is due or change-triggered; reference actual rules and evidence. |

### Procurement

| Document / record family | Format | Use / applicability |
|---|---|---|
| Supplier qualification / ASL / ACML / performance and capacity | Supplier registers + review evidence | One supplier history with evaluation, on-site/system reviews, approved lists, scorecards/capacity/lead-time observations. No duplicate workbook per review title. |
| Supplier PPAP / submission warrant | Checklist + supplier evidence | Only applicable customer/product/supplier programs; a document-type/project category, never a fifth department Drive group. |

### Production

| Document / record family | Format | Use / applicability |
|---|---|---|
| Tooling condition / custody / mold maintenance review | Asset/tool review records | Production maintains process tools; Engineering supplies design evidence; Facility handles custody where authorized. |
| Calibration / MSA / expiration review | Instrument register + evidence | Applicable instruments/gages/processes; Operations quality audit links the same authorized calibration evidence. |
| Line capacity / startup / process flow | Readiness records / PFD | When preparing an actual build/line; use recorded capacity and readiness, retain separate process-flow subtype. |
| PFMEA / control plan | Distinct structured templates / DOCX | Applicable manufacturing process; PFMEA and control plan retain their own fields/decisions and cross-references. |
| EOL / FQC / PDI | Measured unit records + DOCX | For actual build/dispatch units; serial, firmware, test/inspector evidence and explicit disposition, never generated passes. |
| 5S / OEE / yield / scrap / defects / KPI reviews | Operational registers + calculated views | When production observations/reviews exist; use defined formulas/time windows. Standards/templates are Common; completed reviews are Other work. |
| Process-equipment PM / downtime / OEE | Maintenance and performance records | For applicable production equipment and actual maintenance/observations; Facility supports infrastructure separately. |

### Operations

| Document / record family | Format | Use / applicability |
|---|---|---|
| NCR / 8D / CAPA / lessons learned | Linked case and action records | When nonconformance or learning occurs; originating departments retain evidence and Operations coordinates the case. |
| Linked risk registers / project risk matrix | Scoped risk records | Combine repeated enterprise-risk titles into one index, with separate authorized strategic, financial, infrastructure/security and project scopes. No blanket shared confidential register. |
| Certification / statutory applicability and validity evidence | Reference / actual external evidence | Only when applicability and real evidence are confirmed. ISO/IATF/licenses/consents/NOC references are not automatically mandatory templates or claimed certificates. |
| APQP / internal audits / governance / management review | Assigned checklist/review records | Applicable program/governance reviews; one schedule/history links scope, customer feedback, risks and decisions across eight existing departments. |
| DMAIC / improvement charter and tollgate evidence | Improvement project records | Only approved improvement work; real sign-offs/evidence, not a compulsory document for every client project. |
| Cross-department KPI definitions / dashboard | Definitions + authorized aggregate views | Reuse measured records and the reviewed formula from each department, not a second manually copied enterprise tracker. |

### Operations / Legal

| Document / record family | Format | Use / applicability |
|---|---|---|
| NDA and confidential agreement | DOCX + actual agreement evidence | Only when required by the customer/program. Template belongs to Legal/Common; executed agreement is scoped to its case/project. Sales initiates/links, without Legal access. |

### Finance

| Document / record family | Format | Use / applicability |
|---|---|---|
| Receivables / MIS / financial KPI / closing / billing | Financial records + XLSX/DOCX renditions | Use Finance-owned records; Sales sees permitted commercial context. Tax invoice is a separate authorized rendition. IT tickets from the combined source note stay outside Finance records. |

### HR

| Document / record family | Format | Use / applicability |
|---|---|---|
| Skill matrix / TNI / training / manpower and workforce reviews | Restricted HR records + matrix rendition | Recorded competence/training/assignment; corporate scope unless project-linked work is needed. License governance is linked to Operations, not another HR workbook. |
| Onboarding / BGV | Restricted policy and case records | When an authorized onboarding/verification case exists; policy is Common, personnel evidence remains restricted. |
| Grievance / employee query | Restricted case register | Only actual authorized employee cases; not a generally shared project document. |

### Facility / Maintenance

| Document / record family | Format | Use / applicability |
|---|---|---|
| Utilities / DG / electricity and water | Facility records + evidence | Actual utilities/assets/consumption/maintenance, with scoped Finance payment review; unknown source shorthand requires field configuration. |
| IT backup / security review / project IT tickets | Authorized IT records | Infrastructure work only; privileged configuration remains administrator-controlled. Split project IT tickets from financial billing in the source note. |
| Facility/security service / waste disposal / pest control | Contracts, service and disposal evidence | Applicable services/assets/schedules; actual agreements/qualified disposal evidence and private commercial terms. Short reminders are work tasks, not templates. |

## Avoid duplicate documents and unnecessary work

Software registers, reviews, tasks, notifications, PR/RFQ/PO/GRN, work orders, releases and change cases remain authoritative software records. Create a file only for a useful controlled output or export. A reminder, dashboard, source note or certification reference is not automatically a new DOCX template.

Merged families preserve their meaningful subtypes: PRS and HSI; schematic/PCB/mechanical files; DFMEA and PFMEA; control plan and PDI; individual review contributions and the consolidated decision. Grouping never merges private Finance/IT/HR/Legal contents or overwrites revisions.

Legacy HLPL/SSM codes are source aliases, not instructions to renumber records. Official IDs come from the server. Certification/standards/license references stay conditional and unverified until real applicable evidence exists.

The web master plan already defines pilot sourcing, release/production/dispatch, change loops, audit and backend handoff. This catalogue does not repeat delivery packs or create another approval checklist. Evidence belongs in `docs/evidence`; technical contracts remain separate. Android builds are governed by their own plan.

Historical source coverage: **89 of 89 original annexure blocks mapped**; this is not the updated requirement count. Two added families reflect later human clarification. Original source data and dated backups are retained. No live records, grants, policies, templates or storage paths changed by this optimization.

## Newer implementation-plan reconciliation checkpoint

The **54-family count describes the preceding catalogue inventory, not a certified exhaustive count of the newer implementation plans**. The historical web master is now marked superseded locally. The newer web checkout supplies `SSM_ONE_WEB_IMPLEMENTATION_PLAN.md`, `docs/PROJECT_LIFECYCLE_ROADMAP.md` and a Budget/HR/team communication plan. Their referenced `SSM-new/SSM_ONE_MASTER_PLAN.md` was absent at the inspected path. Resolve that authority gap before claiming full master-plan coverage. Source files include dates later than this catalogue revision; those dates and reported TEST outcomes are retained source claims, not independently verified current acceptance.

Newer roadmap names requiring explicit mapping:

| Named output | Catalogue treatment |
|---|---|
| Technical CRS, Clarification Log, Technical PRS, Target Spec, DVP Plan | Requirement/specification/verification-plan subtypes; PRS and DVP already overlap existing families. Do not add five families automatically. |
| Internal Harness Project Cycle Audit | Project audit subtype; retain distinction from generic management review. |
| P1 dependency draft | Dependency/handoff output; not proof of critical-path acceptance. |
| P2 operations capacity draft | Capacity/time-planning output; record plan versus actual separately. |
| P3 usage and receipt-backed charge snapshot | Resource-use/charge evidence; unresolved receipts excluded, not invented actual spend. |
| P4 posted budget variance | Budget/ledger variance output; not full Finance reconciliation acceptance. |

These are **10 named output candidates**, not a final additional-template count. Inspect each schema, template and source before deciding overlap/new subtype/new family. The JSON stores inspected source hashes and the unresolved authority reference. Preserve separate web, Android and backend-handoff plans; no live/backend changes result from this reference update.
