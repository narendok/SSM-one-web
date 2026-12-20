# SSM-one planning alignment and verification

Implementation target: [SSM-one Web](https://github.com/narendok/SSM-one-web). Planning baseline: [SSM-new Planning](https://github.com/narendok/SSM-new/tree/8cabba6db4091dd7dc3d19d314b27fa9d8b1a499). This is a source and test checkpoint. The [Web Portal Master Plan](../planning/SSM_ONE_WEB_PORTAL_MASTER_PLAN.md) remains the implementation entry point.

| Area | Verified change or current evidence | Open acceptance |
| --- | --- | --- |
| Login, demo and inventory | Local route smoke check and focused demo-account and inventory-import tests passed. | Signed-in demo, ordinary role navigation, and real inventory readback. |
| Department dashboards and tasks | Dashboard and Command Center now distinguish unavailable counts and use scoped task queues. | Role-specific work, requests and company financial-year summaries. |
| Settings and Vault | Drive structure editor is active-Admin only. Revision dialogs isolate notes by document and distinguish history failures. | Scoped Operations Lead bulk actions, revision atomicity, exact-revision client sharing, and policy publication. |
| Sales and lifecycle | Existing Sales wizard edits remain in the original checkout. The affected Sales and Lifecycle test files passed isolated reruns. | Signed baseline and explicit project start through SAR, tentative BOM and scope-based gates. Verify immutable source and Settings pins. |
| HR | Recruitment workspace waits for authorization and distinguishes unavailable records from an empty pipeline. | Requisition, publication, candidate progression and onboarding readback per role. |
| Purchasing | Delivery status distinguishes drafts from overdue vendor deliveries. PO and receiving lists expose read failures. | Authorized request to PO to receipt and inspection, including partial receipts and payment-term separation. |
| Production and QA | Release details bind to the selected serial. Dispatch counts shipped units only and validates the visible selection. | Verify the accepted release and dispatch contract. A checked-in migration revokes authenticated execution of the RPCs used by the current handlers. |
| Finance | Expense intake distinguishes R&D and operational expenses and exposes failed register reads. | Signed-in submission, approvals, policy revision, settlement and financial-year totals. |
| Client Service and QMS | Shared registers request displayed fields and use the existing edit capability for create controls. | Service intake, warranty and dispatch evidence handoff under real role scopes. |

All code changes through commit d28e491 were synced to GitHub. The original checkout contains unrelated Sales wizard edits. Verification ran in a separate checkout. No production deployment or Settings publication was performed.

The combined production build passed at this checkpoint. The default parallel test run recorded 770 passed, 10 failed and 2 skipped. All 47 tests in the four affected files passed when rerun with one worker.

The full two-worker run recorded 777 passed, 3 timed out and 2 skipped. All remaining timeouts occurred in StructuredTemplatePreview DOM tests. Its 28 tests passed in isolation.

After using a single change event for field replacements in four preview scenarios, the full two-worker run passed all 105 files with 780 tests passed and 2 skipped. Navigation, preservation, source-resolution and preview assertions remain covered.

## Guided requirements intake checkpoint

The existing local wizard bridge, enquiries workspace and intake dialog passed nine focused tests in the original checkout. Those edits are still local. The current coverage checks mapping into a Master Specification draft. It does not establish configurable steps, exact-row client review, PRS and DVP revision linkage, or sign-off and explicit project-start acceptance.

Two integration gaps remain in the local wizard: applying a draft remounts the proposal form, so unrelated manually entered fields need explicit preservation and a regression check. The message handler also needs to verify the sending window against the active iframe, in addition to checking the origin and bridge identifier.

### Pre-sign-off document ownership and source pin

The guided intake and proposal-row review are synced through c572eed. The proposal catalogue currently exposes SOR and Contract Review. PRS and DVP&R previews already exist, with explicit R&D or Production responsibility rules. The current project document resolver deliberately reports unavailable until the accepted assigned-person backend contract can establish access.

The Planning baseline requires early PRS and DVP review drafts from the same selected scope, before client sign-off and project start. This needs an authorized pre-project source and responsibility path. Acceptance must show both draft types rendered against the same immutable specification revision, the client reviewing the exact row set, and the resulting sign-off staying bound to that revision when a newer draft exists. DVP results and evidence remain a separate later state.

### Follow-on implementation checkpoint

Source synced through f5435ac. The latest production build passed in the isolated checkout.

- Sales proposal drafts retain guided parameter rows with the Master Specification revision and carry them through amendments. The external review register displays a descriptive revision reference and confirms response writes. The exact signed revision and pre-project PRS/DVP authorization remain open.
- Finance now has date, classification and status filters, pagination and page subtotals on expense requests. Payment milestones link to visible purchase orders, inherit their currency and open from dashboard status counts. PO print and email use saved order notes and currency. Structured approved terms, posted ledger totals and signed-in approval remain open.
- Vault provides internal portal links, unavailable-file feedback, external link confirmation and per-file sharing defaults. The generic upload path verifies archived history and the expected current version. Atomic backend revision, approved-client exact-revision sharing and scoped Operations Lead bulk actions remain open.
- Account-switch behavior for the Finance register passed a local DOM test with a warm cache. Local preview responded on Login, Finance, Sales and Dashboard routes. Browser automation failed during startup, so this checkpoint has no signed-in browser acceptance.

Full local regression at this checkpoint passed all 110 files with 792 tests passed and 2 skipped using two workers.

### Sales baseline draft preview

Sales Enquiries now shows internal PRS and DVP previews from the same saved Master Specification revision. The selected parameter rows are shared across both previews. DVP rows identify verification as pending. The preview checks the linked opportunity and customer and scopes the specification query cache by actor. Focused Sales and document-preview suites passed 19 tests, and the local production build passed. Issuing a controlled revision to the client, exact-revision sign-off, project start, and signed-in runtime acceptance remain open.

### Controlled client baseline sign-off database contract

The pending SQL package issues a recipient-bound review of the current Master Specification revision and freezes its client-review fields and selected parameter rows. The recipient must still have active opportunity and customer access when opening or signing it. Sales can read the recorded status for the exact revision. A later draft does not replace the issued copy. The local PostgreSQL 18 fixture verified wrong-customer assignment, another contact in the same customer, a wrong revision, access revocation, private-field exclusion, issuance and signature replay, and exact Sales readback. The package is pending application integration and signed-in acceptance. It does not activate the final baseline lock or Project Start.

### Sales issuance and Client Portal sign-off

Sales Customer Inputs can issue the current saved specification revision to an eligible client contact and show its sign-off status. The Client Portal displays the server-frozen scope in PRS/DVP views and requires explicit confirmation before sending the review and revision IDs together. The controls depend on the pending authenticated RPC definitions. Local PostgreSQL acceptance covered scoped recipient discovery, and the client DOM regression covered explicit confirmation and exact-revision submission. Hosted signed-in acceptance, final baseline locking and Project Start remain pending.

### Signed baseline approval

The pending baseline approval transaction now requires the client sign-off for the current pinned Master Specification revision in addition to feasibility and commercial authorization. It preserves the sign-off in the approved baseline and audit record. The sign-off package must be installed before activating baseline approval. The disposable PostgreSQL test exercised unsigned denial, superseded-source denial, signed approval, replay, and historical receipt verification. This remains local fixture evidence. Application approval activation, hosted caller acceptance, and the separate Project Start transaction are pending.

### Explicit Sales Project Start

The pending Research/POC transaction checks Sales and project creation authority, a current signed and approved baseline, and an active owning department. It creates a client project, verifies the existing Drive provisioning returned a root, completes the handover, advances the baseline state, and records the decision and receipt in one transaction. The disposable PostgreSQL fixture verified client denial, stale source rejection, unsupported direct Pilot, simulated root failure rollback, one project and root, and an exact retry. The root fixture models the managed provisioning contract. Managed caller and Drive trigger acceptance, UI enablement, and direct Pilot with prerequisite and reviewer decisions remain pending.

### Research/POC start in Sales Enquiries

The opportunity overview offers Research/POC start when the pending eligibility RPC confirms the current signed baseline and caller permissions. The authorized user selects the department, records the reason and confirms the decision explicitly. A retry of the same decision preserves its request key. The SQL fixture verified eligibility for the Sales actor and denial for the client. Twelve focused UI and server regression tests and the local build passed. Hosted activation, real Drive provisioning acceptance, and the justified direct Pilot path remain pending.

### Baseline lock in Sales Customer Inputs

The Sales opportunity shows signed requirements pinned to the displayed Master Specification revision. Locking requires explicit confirmation, passes both requirement and specification revisions to the protected transaction, preserves the request key on retry, and reports the recorded baseline state. The local PostgreSQL chain rejected a wrong displayed revision and duplicate lock and continued from the correct lock to Research/POC start. The focused run passed 42 tests with two skipped and the local build passed. Pending SQL and hosted signed-in acceptance still gate activation.

### Direct Pilot decision and Project Start

The pending package records a Pilot justification and evidence reference from every applicable active technical reviewer assigned to the locked baseline. The Project Start transaction rechecks the source and review assignments and retains the Pilot evidence in the start audit. Sales sees Direct Pilot only when backend readiness is confirmed. Local PostgreSQL passed both start paths, missing evidence denial, and denial when Sales tried to record the technical decision. Five focused application tests and the local build passed. The reviewer entry screen, deployment, and hosted signed-in acceptance remain pending.

### Assigned Direct Pilot reviews in Tasks

Tasks shows open Direct Pilot reviews assigned to the signed-in technical reviewer. The reviewer records the evidence reference and reason for skipping Research/POC and confirms the recommendation for the displayed baseline and department. The protected queue returns only matching assignments on current signed baselines and reads back the saved decision. Disposable PostgreSQL verified assignment readback, no Sales visibility without a reviewer assignment, and the subsequent Pilot start. Six focused tests and the local build passed. The package still requires hosted activation and signed-in acceptance.

### Sales commercial authorization in Customer Inputs

Sales can load and edit the commercial revision for a selected requirement. Customer-authorized status requires an authorization reference. The save uses the immutable receipt to confirm the exact saved revision before reporting success. Disposable PostgreSQL exposed ambiguous output-column references in the pending save function, which were qualified. The fixture now saves and confirms commercial authorization through the protected functions before it approves the baseline and starts Research/POC. Forty-three targeted application tests passed with two skipped, and the local build passed. Hosted activation and signed-in acceptance remain pending.

### Sales feasibility handover from the saved specification

The opportunity's existing feasibility dialog now submits the current saved Master Specification and verified enquiry revision to the atomic handover. It confirms the requirement, reviewer assignments and notification receipt before showing success. The control stays unavailable when the authenticated capability or pending receipt grant is absent. The pending activation retains the existing receipt-scope checks. Disposable PostgreSQL verified the protected readback and differentiated Sales from a technical caller. Fifty-nine focused application tests passed with two skipped and the local build passed. Hosted caller acceptance and activation remain pending.

### Assigned feasibility responses in Tasks

A technical reviewer can open their own current revision-bound Sales review in Tasks and record the verdict, findings, assumptions and risks. The application uses the installed response writer and the exact receipt to confirm the save. The reviewer queue itself is pending SQL. Disposable PostgreSQL verified that a Sales user without the assignment sees no review, an assigned engineering caller sees the pinned review, and the response and audit receipt can be read back after save. Forty-three focused tests passed with two skipped and the local build passed. Hosted activation and signed-in acceptance remain pending.

### Feasibility condition resolution before baseline lock

An assigned technical reviewer can resolve their current conditional verdict in Tasks by recording verification evidence. The response remains unchanged and the separate resolution carries the exact source, original assumptions and risks, reviewer and timestamp. Baseline approval checks that every recorded condition has matching resolution evidence and snapshots it alongside the original review. Disposable PostgreSQL verified blocked approval before resolution, denied an unauthorized caller, replayed the exact resolution, and proceeded through baseline lock and Research/POC start. Forty-nine focused tests passed with two skipped and the local build passed. Hosted SQL activation and signed-in acceptance remain pending.

### Baseline readiness in Sales Customer Inputs

The baseline lock section reports exact-revision client sign-off, commercial authorization, and department-level feasibility blockers before the lock action. An outstanding blocker hides the confirmation control. The lock transaction still rechecks prerequisites and now explicitly compares applicable workstreams to the pinned Master Specification. The local SQL chain reported the Hardware condition blocker and continued after reviewer resolution. Forty-three focused application tests passed with two skipped, and the local build passed. Hosted SQL activation and signed-in verification remain pending.

### Approved Sales source in Project Overview

The internal Project Overview can show the exact approved requirement and Master Specification revisions, enquiry and opportunity, the signed date, selected parameter count, and the recorded Research/POC or Direct Pilot decision. The protected read verifies project scope and follows the saved receipts even when the Master Specification has advanced. Client preview hides the internal baseline and handover cards. Disposable PostgreSQL verified the historic revision and rejected a viewer without project scope. Fourteen project UI tests and a local build passed. Hosted SQL activation and signed-in acceptance remain pending.

The internal Approved project source card now shows the signed PRS parameter values in their issued order. A disposable PostgreSQL check confirmed the exact rows remain linked after a newer draft and are unavailable without project scope. Eleven project UI tests and the local build passed.

### Recorded lifecycle view and demo separation

The Lifecycle page shows the recorded project stage, approved Sales source and signed parameters on linked real projects. The interactive nine-stage example remains available on the two existing Telematics demo projects. Governed stage, gate, task, file and document panels remain accessible. Six lifecycle and approved-source tests and the local build passed. Hosted activation and signed-in checks remain pending.

### Recorded project stage progression

The Lifecycle page now lists project-scoped stage records in canonical order, with saved status, owner, reviewer, template revision, completion date and visible predecessor status. Hidden predecessor identifiers stay out of the display and a failed dependency read does not hide available stage records. Seven focused lifecycle tests and the local build passed. This checkpoint does not establish hosted signed-in read acceptance.

### Initial project stages from an active lifecycle template

The recorded stage view can request a draft from an active template revision of the owning department when no stage records are visible. The existing database action enforces department and project access and writes the draft stages and linked tasks. The application requires explicit confirmation and verifies the actor-bound generation receipt before refreshing the stage and task registers. Nine focused tests and the local build passed. Hosted caller authorization, actual template availability and signed-in acceptance remain to be verified.

### Starting and submitting recorded lifecycle stages

The Lifecycle list offers Start for a pending stage once recorded predecessors finish, and Submit for review for work in progress with an active assigned reviewer and a note. The pending protected action verifies project authority, record freshness, status and prerequisites and saves the transition with its audit record. Disposable PostgreSQL verified predecessor denial, stale submission rejection, start replay and the review transition. Nine focused tests and the build passed. Hosted activation and signed-in acceptance remain pending. Reviewer decisions, evidence-backed completion and gated handover are separate steps.

### Assigned stage review and completion evidence

The assigned active reviewer can request rework or complete a non-gated lifecycle stage using the current revision of an accessible project Drive file. The pending transaction retains the original submission note, records the decision note and evidence revision in the audit, and refuses direct completion of a gated stage. Disposable PostgreSQL confirmed gated denial, stale evidence denial and completion with the pinned file revision. Nine related tests and the local build passed. Governed handover approval and hosted signed-in acceptance remain pending.

### Gated lifecycle handover

An assigned reviewer can request gated handover with a specific project evidence revision and a note. An authorized project manager other than the requester can accept it or return it for rework. The start of a successor stage continues to require a finished predecessor. Disposable PostgreSQL verified self-acceptance denial, stale evidence denial, and a single audited acceptance across retries. Seven focused lifecycle tests and the local build passed. The authority is a project-scoped projects.manage caller, pending hosted confirmation against departmental delegations. Hosted activation and signed-in acceptance remain pending.

### Assigning project stage owners and reviewers

Project managers can assign a distinct owner and reviewer from active project team members for an editable stage. Candidate discovery and the transactional assignment both apply the stage definition's configured departments. The review state is protected from reassignments. Disposable PostgreSQL rejected an out-of-department reviewer and verified the eligible assignment and audit record. Seven related Lifecycle tests and the local build passed. Hosted SQL activation and signed-in verification remain pending.

### Personal Lifecycle work in Tasks

Tasks lists active stage ownership, assigned stage reviews, and pending gated handovers the caller may accept. The scoped read excludes unrelated projects and terminal work. Each row links to its project Lifecycle tab and the exact recorded stage. Disposable PostgreSQL verified owner and reviewer visibility and unrelated caller denial. Seven related Lifecycle tests and the local build passed. Hosted activation and signed-in navigation verification remain pending.

### Generated Task status follows governed Lifecycle actions

Starting a stage, submitting it for review, returning it for rework, completing it, and accepting its handover update the matching generated Task in the same transaction. An open gated handover stays in review. The update requires the original task ID, project and template revision lineage. A manual task link keeps its own status. Disposable PostgreSQL verified the start, review, completion and gated handover paths, including the unchanged manual link. Sixteen Task unit tests passed. Hosted SQL activation and signed-in acceptance remain pending.

### Lifecycle stage review governs generated Task status

The Task board, drawer and editor direct generated-task status changes to Project Lifecycle. Task details such as due date remain editable, while the database requires a status change to match the linked stage and preserves the original project and lifecycle lineage. The local SQL fixture rejected early closure and reassignment to a different project, confirmed ordinary Task status edits, and retained the existing stage review and handover behavior. Thirty-one focused Task tests and the local Web build passed. Hosted SQL activation and signed-in acceptance remain pending.
