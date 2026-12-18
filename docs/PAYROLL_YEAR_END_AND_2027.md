# Pioneer Payroll — annual worksheets and 2027 rules
Reviewed against published IRS 2027 Publication 15 and 15-T automated percentage-method Worksheet 1A and Section 1 schedules (Dec. 17, 2026), Ohio's August 1, 2026 employer withholding tables, Ohio Revised Code 4141.01(G), ODJFS contribution rates, and Toledo employer withholding. 
- https://www.irs.gov/publications/p15
- https://www.irs.gov/publications/p15t
- https://tax.ohio.gov/business/employer-withholding/employer-withholding
- https://codes.ohio.gov/ohio-revised-code/section-4141.01
- https://jfs.ohio.gov/unemployment-services/for-employers/file-unemployment-taxes/tax-resources/contribution-rates
- https://toledo.oh.gov/pay-taxes
- https://www.irs.gov/instructions/iw2w3
- https://www.irs.gov/instructions/i940
- https://www.irs.gov/instructions/i941

The 2027 Social Security wage base is $192,300. Candidate previews remain possible with PAYROLL_2027_REVIEW_ENABLED=true. Both that flag and PAYROLL_2027_APPROVAL_ENABLED=true are required for new release-rule drafts, approval, and recording actual completed payments. Both default false. Never enable real payday approval until the employer's current rate notice, employee elections, school district, pay schedule, tax accounts and independent sample calculations are verified. Existing candidate drafts are not upgradeable: void and recalculate. Rates, filing schedule and special wage treatment remain employer-specific. No money movement, real filing, payment initiation or automatic bank integration is implemented or enabled.

Quarterly preparation includes 2026 Q3–Q4 and 2027 Q1–Q4. For 2027, review/export worksheet only, not a 2026 form with a new year. Separate 941 deposits from 940 deposits. Pre-release quarterly packets are marked stale and must be regenerated under the updated classification rules. Only ordinary employer-wide payroll is supported.

Annual worksheets combine all recorded payments for a legal employer, reconcile prior wages from zero within the year, aggregate W-2/W-3 box figures, Ohio and Toledo totals and district allocations, FUTA/UI wage caps, quarterly accrual totals and recorded 940 deposits. Annual official PDF generation is available from fresh, reviewed, closed-year packets. Employee identity and SSN are supplied just in time for W-2 generation and never retained in annual packets, audit details, or document storage. Qualified FLSA overtime premium (Code TT) needs separate evidence, not total overtime pay. Confirm full FUTA credit, timely contributions and adjustments independently; credit-reduction/special wage/correction scenarios need independent review. Drafts cannot be marked reviewed during an open year, when stale, or with blockers. External agency records are evidence, not proof of acceptance.

Tax-remittance Books settlement is optional and deliberately restricted to completed positive payments with confirmed agency, period and tax type; IRS records identify Form 941 or 940 explicitly. Post gross accrual and net wage settlements first. The remittance reverses only the recorded liability against verified actual cash; no transfer occurs. Multi-business, cross-year, ambiguous tax allocation, insufficient liability or corrections need manual accounting review. A unique source journal prevents duplicate automated settlement.

## Official annual PDF forms
2026 Form 940 (two unsigned pages), W-2 employee copies B/C/2 or employer/local copies 1/D, informational W-3, and Toledo annual W-3. 2027 W-2/W-3 templates are available; 2027 Form 940, Toledo and 941 forms require their own released templates. W-2 fills only the top copy on each two-per-page sheet; preserve the recipient instructions. Form W-3 includes the IRS caution page and visible DO NOT FILE marking. Downloaded red Copy A/W-3 cannot be mailed to SSA. File verified totals in SSA Business Services Online or use compliant scannable paper. Ohio W-2 filing is electronic via OH|TAX and IT 3 is generated there. No automated agency transmission or payments.
 
Before downloads, validate EIN, Ohio employer account, original ordinary-wage treatment, employee identity and SSN, all box treatment, and actual remittances. Unsupported: corrections, special/exempt wages, reimbursements, credit reductions, remote Toledo work, more than two local W-2 rows, and non-Ohio addresses. Verified full FUTA credit and reconciled tax deposits required. Toledo monthly remittances must be individually allocated. PDFs are no-store responses; the audit records only packet/form type, not identities or document bytes.
 
Official template provenance (SHA-256 of downloaded originals):
- https://www.irs.gov/pub/irs-pdf/f940.pdf (2026): 595e06a3c9cdc8a11dbacd0e7c7c6c8d6b07404a9c956115bc1fa00f151f6874
- https://www.irs.gov/pub/irs-prior/fw2--2026.pdf: 61eca7c81f16d3965819fe1f31be4fe68c1b2887a81f51172f1d2ed2b2b9f087
- https://www.irs.gov/pub/irs-prior/fw3--2026.pdf: 2df15f40431bd52814cbac85d9843102b09a640b6fe558f201e5214ff1890656
- https://www.irs.gov/pub/irs-pdf/fw2.pdf (2027): 55084dd96f9f368ca54bcbcb38c4f1c4aeb521ccd61bcc58d413bdfb18017a8a
- https://www.irs.gov/pub/irs-pdf/fw3.pdf (2027): a3e327736eba30722664ed9f71e033dfe7c98ee17b8d39e6de9a35b9c28e9491
- https://cdn.toledo.oh.gov/uploads/documents/Finance/Taxation-and-Treasury/2026-Monthly-Withholding-Packet-fillable.pdf: ddb826fe54711afbca0d20a3d3eda26b6ffd04a66264486d7cf5f12c7fd9c5ec

IRS W-2/W-3 assets are gzip-compressed after removing unsupported XFA and deduplicating PDF objects; original page art and AcroForm layouts are preserved. Toledo annual W-3 is page 5 of the official monthly packet; cut at the marked line and attach required W-2s. Verify final files before signing or distribution.
