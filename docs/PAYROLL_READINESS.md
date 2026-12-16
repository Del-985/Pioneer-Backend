# Ohio residents / Toledo work: payroll readiness

Scope confirmed October 10, 2026: all employees reside and work in Ohio; all
work is inside Toledo city limits. Address-based municipal allocation is deferred.
School district withholding still follows each employee's verified residence.

## Implemented controls

- A real planned payday is required; rule selection uses that date, not the work
  period end. Only August 1–December 31, 2026 is supported. No guessed 2027 tables.
- Weekly/biweekly ordinary cash payroll; approved earnings and documented review.
- Signed 2020+ federal W-4 transcription, 2026 federal exemption claims,
  Ohio IT-4 exemptions and additional Ohio withholding. Exempt W-4 claims do not
  disable FICA, Ohio or Toledo tax. Exempt claims require 2026 documentation.
- Toledo qualifying wages at 2.5%. Manually verified school-district code/rate;
  traditional-base exemptions and earned-income-base withholding are distinct.
- Prior SS, Medicare, FUTA and Ohio UI wages for the SAME legal employer and
  payday's calendar year, across its business units. Other employers' wages do
  not consume Pioneer's wage caps. Same-day earlier payments must be included.
- Employer FUTA ($7,000 annual base) and Ohio UI ($9,000 annual base), using entered
  documented rates. Ohio total rate includes applicable notice fees. FUTA credit
  is not assumed: reduced credit, late state deposits and year-end adjustments
  require review. Employer costs never reduce employee net pay.
- Append-only corrections to wage-history evidence. Source changes invalidate
  drafts. Business-level serialization prevents tax-source edits racing approval.
  Approved snapshots remain immutable; old approved estimates are not relabeled.
- Ordinary regular payments only: no guessed benefit tax treatment, lock-in
  letters, nonresident-alien rules, successor/common-paymaster treatment, special
  employer/employee tax exemptions or multiple regular payments per period.
  Supplemental compensation is combined with concurrent regular pay for federal
  aggregation; Ohio applies its separate supplemental rate. Nonzero wage
  corrections and high annual supplemental compensation require separate review.

## Not yet production payroll

These are tax calculation/review controls, not a certification of compliance.
Approval still cannot disburse funds, record a payroll settlement or file a return.

Before first actual payroll, complete:

1. Employer registrations/accounts and deposit schedules (IRS, Ohio withholding,
   school district withholding where applicable, Toledo, ODJFS and Ohio BWC).
   Retain Pioneer's assigned 2026 Ohio UI rate notice and FUTA credit evidence.
2. Correct gross pay: established fixed workweek, splitting overnight work across
   boundaries, all employer hours, mixed-rate weighted regular rate, allocable
   nondiscretionary bonuses, minimum wage and deduction limits. The existing
   clock-in-week overtime engine remains an estimate; a review checkbox is not a
   substitute for a correct gross-pay engine.
3. Actual payment lifecycle and paid-wage ledger: date, method, reference,
   duplicate prevention, reversals, employee/employer YTD totals and tax liabilities.
   Current manually verified opening wages do not auto-accumulate paid payroll.
4. Ohio earnings statements under ORC 4113.14: employee name/address, employer
   name, gross and net paid, each addition/deduction and purpose, payday/period,
   total hours, hourly rates and hours above forty in a workweek. Current employee
   previews are not these statements.
5. Deposit/remittance evidence and reconciliation; Forms 941/940, W-2/W-3, Ohio,
   school district, Toledo and unemployment reports/returns as applicable. The
   system must not show a filing as completed merely because it calculated tax.
6. Employee onboarding records (I-9, signed tax forms, Ohio new-hire reporting),
   secure personnel record retention and access controls. No SSNs/bank account
   numbers should be placed in free-text evidence references.

## Primary rules checked

- IRS Publication 15-T (2026), Worksheet 1A and automated tables:
  https://www.irs.gov/publications/p15t
- IRS Publication 15 (2026), FICA, FUTA, exemption and supplemental-pay rules:
  https://www.irs.gov/publications/p15
- Ohio August 2026 computer withholding formula:
  https://dam.assets.ohio.gov/image/upload/tax.ohio.gov/employer_withholding/2026%20Withholding%20Tables/WHT_OptionalComputerFormula_2026.pdf
- Ohio employer withholding and school-district base definitions:
  https://tax.ohio.gov/business/employer-withholding
- Ohio school district computer formula (weekly $12.50 / biweekly $25 per exemption):
  https://dam.assets.ohio.gov/image/upload/tax.ohio.gov/forms/employer_withholding/2017/SDIT_Instructions.pdf
  This older document is used only for arithmetic corroborated by the current
  employer-withholding guidance, not its old filing instructions/rate listing.
- Ohio 2026 contribution-rate components and $9,000 wage base:
  https://dam.assets.ohio.gov/image/upload/jfs.ohio.gov/ouio/uctax/2026RateDetails.pdf
- Toledo tax:
  https://toledo.oh.gov/pay-taxes
- Ohio earnings statements:
  https://codes.ohio.gov/ohio-revised-code/section-4113.14

## Recorded payments and statements (October 2026)

Payments & Statements records payments completed outside Pioneer; it never sends
ACH instructions, prints negotiable checks, debits a bank, posts a Books settlement,
or transmits returns. Independently check payroll before paying: recording evidence
does not repair the gross-pay engine limitations above. Actual gross and net must
agree with the approved withholding snapshot, including its payday. Differences
require a reviewed correction, not an override of an immutable approval.

Each payment has unique request, run/employee and legal-employer payment references.
Native recording and legacy provider batches are mutually exclusive for a run.
Statements freeze employee name/address, employer, payday, period, gross/net,
hourly earnings/rates, overtime, wage additions, reimbursements and deductions.
Download HTML, open it in a browser, print/save PDF and deliver on payday. A download
is not proof of delivery. The authenticated employee-only paid-statements API is
available, but its employee frontend is not wired yet; this release requires print
delivery. Existing time/gross/native/tax previews remain estimates, not statements.

Full voids/returns append reversal evidence without deleting payment history.
Later recorded wages block reversal of earlier payments on which they may depend.
Reissues, partial recoveries, corrected withholding and later-year repayments need
a separate reviewed correction workflow; the same run cannot be reissued here.
Reversals never move funds or amend Books/returns. Reconcile both separately.

Reports use actual payday/year/quarter and exclude reversed payments from totals;
CSV retains reversed rows explicitly for audit. Reports cover the selected business
only. Statement YTD gross covers the legal employer/person across its units, but
only Pioneer payment records. External payroll/openings are excluded. This is not
certified W-2/941/940 output. Withholding still requires manually reconciled four-base
prior wages: recording blocks openings below known paid wages, but does not add
recorded wages to an opening that might already include them.

External tax activity records retain agency, period, date, amount and confirmations.
These append-only records are reported evidence, not independently verified agency
acceptance, liability reconciliation, or filing status inferred from a calculation.
Record amendments separately referencing the original. Do not place SSNs, full bank
numbers or credentials in free-text evidence. Employee frontend display, automatic
paid-YTD integration, Books settlement and official return generation remain work.

Tests cover authorization, isolation, date/amount mismatches, idempotent retries,
duplicates/provider protection, frozen statements, HTML escaping, reversals/reporting,
immutable evidence and absence of automatic Books postings.
IRS recordkeeping: https://www.irs.gov/businesses/small-businesses-self-employed/employment-tax-recordkeeping

## Ordinary hourly gross-pay hardening (December 2026)

Hourly overtime now uses the weighted average of actual straight-time rates for
each person across linked business units, rather than a placeholder rate for
external-unit hours. The ordinary nonexempt half-time premium is a floor;
higher explicitly configured multipliers are preserved. Missing linked-unit
rates block calculation. The service queries overlapping entries and blocks
shifts crossing a local Monday boundary (including carry-in shifts), rather
than assigning the entire shift to its start week. This is a safety stop, not
a shift segmentation feature. The existing one-entry/one-register schema,
unallocated unpaid breaks, fixed 168-hour workweek/DST policy, minimum wage,
piece rates, bonus allocation and correction workflows remain unresolved.
The gross estimate status and independent review requirements remain in place.
Reference: https://www.dol.gov/agencies/whd/fact-sheets/23-flsa-overtime-pay

## Cross-workweek hourly shift segments (December 2026)
Migration 065 preserves historical payroll lines. Approved shifts without unpaid breaks are divided at the existing local Monday boundary and clipped to the requested pay period. Nonoverlapping segment constraints prevent paying the same interval twice. Ambiguous unpaid break placement and mid-segment rate changes still require reviewed allocation. Statements use segment dates and effective overtime rates. The local calendar convention remains; fixed 168-hour workweeks/DST, piece rates, bonuses, wage floors, corrections and production validation remain open. No historical payment snapshot is rewritten.

## Reviewed shift compensation (December 2026)
Migration 066 and admin payroll GET/POST /compensation support hourly, piece-only and hourly-plus-piece wages and a single-workweek nondiscretionary shift bonus. Quantities, rates and source time require review and freeze with payroll. Piece and bonus earnings enter the employer-wide regular-rate calculation. Ohio tax preview treats shift bonuses as supplemental compensation. Weekly straight-time earnings below the conservative Ohio non-tipped floor ($11 in 2026, $11.40 in 2027) are blocked even for small employers, pending employer policy configuration. A shortfall requires reviewed make-up wages, not an inferred exemption. Deductions, multiweek bonus allocations, legacy adjustment bonuses, jurisdiction-specific wage floors, and fixed elapsed workweeks remain open. Piece-only shifts need an hourly reference rate for PTO and existing records. Admin UI and job-quantity import are not included. Never enter the same bonus both as a shift bonus and legacy adjustment. No live payroll certification or automatic payment.
References: https://www.dol.gov/agencies/whd/fact-sheets/56c-bonuses and https://com.ohio.gov/about-us/media-center/news/Ohio-Minimum-Wage-to-Increase-in-2027

## Tax-year rollover and recorded prior wages (December 2026)

2026 remains the reviewed calculation path. Migration 087 allows explicitly
year-labelled 2027 W-4 and exemption records. The 2027 calculation candidate
uses the federal automated percentage-method tables, the SSA-announced
$192,300 contribution and benefit base, and the existing Ohio, Toledo, FUTA
and Ohio UI assumptions. `PAYROLL_2027_REVIEW_ENABLED` defaults to false.
Even when enabled, 2027 is a preview only: approval and recording are blocked.
The official sources reviewed in December 2026 were not fully consistent
(SSA's 2027 wage base versus the IRS Topic 751 figure); reconcile current
final IRS/SSA/Ohio/Toledo publications and independently review and test the
entire calculation before enabling any live 2027 workflow. Confirm the current
employer unemployment rate and any applicable credits separately.

The known-wages endpoint provides minimum prior gross tax bases derived from
non-reversed recorded native payments for the legal employer/person across
business units on the selected payday. These are not complete balances:
manual external/opening wage and withholding reconciliation remains necessary.
Preview rejects inputs below any known prior base and rejects chronologically
out-of-order payment records. No wages or withholding are silently added.
Payment recording retains its own prior-wage check.

Release test: fresh PostgreSQL 16 database migrations, TypeScript build,
typecheck, and full backend test suite (109 passing tests). Tests include
year-specific withholding, review-only feature gate, prior-payday minimums,
reversals and filing evidence. No bank payment, filing, or Books settlement
was executed. Before first live payroll: independently reconcile employee
tax records and registers, validate the relevant calendar-year calculations
and legal employer registrations, verify bank/agency arrangements, test
payment and deposit reconciliation, and complete annual filing and Books
settlement workflows. The restricted 2027 preview must not be interpreted as
live payroll readiness.

Sources:
- https://www.irs.gov/publications/p15t
- https://www.irs.gov/taxtopics/tc751
- https://www.ssa.gov/oact/cola/cbb.html
- https://tax.ohio.gov/business/ohio-business-taxes/employer-withholding
- https://toledo.oh.gov/departments/finance/taxation

## Reviewed settlement to Pioneer Books

Migration 088 gives each recorded payroll payment at most one dedicated
settlement journal. The payment history in Admin and Admin Mobile offers a
review of the proposed debits and credits derived from the immutable recorded
statement. The reviewer must select distinct active accounts of the correct
type belonging to the same legal entity, verify that no equivalent entry has
already been posted, and supply a reconciliation evidence reference.

Ordinary wages: debit the original gross wages payable account (not wage
expense again), debit employer payroll tax expense, credit the actual cash
account for net wages and credit the respective federal payroll, federal
unemployment, Ohio income, Toledo, school district and Ohio unemployment
liabilities. Zero-value lines are omitted. The original posted accrual, exact
pay date, gross/new settlement aggregate, net payment, withholding sum and
balanced entries are checked. A closed date, duplicate settlement, reversed
payment, inconsistent source, separate wage adjustment, reimbursement or
nonzero voluntary deduction blocks posting. The latter need separately
reviewed accounting, not a guessed account mapping. The user must verify
school district and other agency-specific liability account selections.

No bank transfer or tax deposit is initiated. The payment reversal is
separate from the accounting reversal: if a payment or journal is reversed,
review and reconcile the Books journal, tax activity and any needed wage
correction explicitly. Tax-deposit settlement and annual return generation
remain separate work. Never post a second manual settlement for the same
payment. Tests use synthetic payment and ledger records on PostgreSQL, not
production data. Full suite after migration 088: 111 passed.
