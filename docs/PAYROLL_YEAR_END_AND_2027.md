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

Annual worksheets combine all recorded payments for a legal employer, reconcile prior wages from zero within the year, aggregate W-2/W-3 box figures, Ohio and Toledo totals and district allocations, FUTA/UI wage caps, quarterly accrual totals and recorded 940 deposits. No SSNs or official W-2/W-3/940 forms; use current agency forms/secure filing portals. Qualified FLSA overtime premium (Code TT) needs separate evidence, not total overtime pay. Confirm full FUTA credit, timely contributions and adjustments independently; credit-reduction/special wage/correction scenarios need independent review. Drafts cannot be marked reviewed during an open year, when stale, or with blockers. External agency records are evidence, not proof of acceptance.

Tax-remittance Books settlement is optional and deliberately restricted to completed positive payments with confirmed agency, period and tax type; IRS records identify Form 941 or 940 explicitly. Post gross accrual and net wage settlements first. The remittance reverses only the recorded liability against verified actual cash; no transfer occurs. Multi-business, cross-year, ambiguous tax allocation, insufficient liability or corrections need manual accounting review. A unique source journal prevents duplicate automated settlement.
