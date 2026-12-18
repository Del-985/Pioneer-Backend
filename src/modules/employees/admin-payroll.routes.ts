import {personnelLimit} from './personnel.routes.js';
import {remittanceSchema,remittancePreview,postRemittance} from './payroll-remittance.service.js';
import {HttpError} from '../../lib/http-error.js';
import {annualInputSchema,annualContext,prepareAnnual,listAnnual,annualDetail,reviewAnnual,downloadOfficialAnnual} from './payroll-annual.service.js';
import {settlementSchema,settlementPreview,postSettlement} from './payroll-settlement.service.js';
import {shiftCompensationSchema,listShiftCompensation,setShiftCompensation} from './payroll-compensation.service.js';
import {adminPtoRequests,ptoReviewSchema,reviewPtoRequest} from './employee-pto.service.js';
import {adminLeave} from './employee-leave.service.js';
import {filingInputSchema,filingContext,prepareFiling,listFilings,filingDetail,reviewFiling,download941} from './payroll-filing.service.js';
import {externalTaxSchema,recordExternalTax,listExternalTax,paymentSchema,reversalSchema,paidReportSchema,recordPayment,reversePayment,listPayments,paidReport,paymentStatement} from './payroll-payments.service.js';
import {
 electionSchema,openingSchema,taxPrepareSchema,taxVoidSchema,
 addElection,listElections,addOpening,listOpenings,knownWages,knownWagesQuerySchema,
 prepareTax,approveTax,voidTax,listTax,taxDetail,
} from './payroll-tax.service.js';
import {
 deductionRuleSchema,nativePrepareSchema,nativeVoidSchema,
 setNativeDeduction,listNativeDeductions,prepareNativeCalculation,
 approveNativeCalculation,voidNativeCalculation,listNativeCalculations,
 nativeCalculationDetail,
} from './payroll-native.service.js';
import {
  prepareProviderSchema, submitProviderSchema, importProviderSchema,
  prepareProvider,providerDetail,providerList,providerExport,
  recordProviderSubmission,importProviderResults,
} from './payroll-provider.service.js';
import {
  adjustmentSchema,adjustmentListSchema,adjustmentJournalSchema,
  listAdjustments,createAdjustment,approveAdjustment,voidAdjustment,
  postAdjustment,reverseAdjustment,getAdjustmentEvents,
} from './payroll-adjustments.service.js';
import {z} from 'zod';
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRouteParam } from '../../lib/route-param.js';
import {
  listPayrollRates,setPayrollRate,getPayrollAccounts,
  preparePayroll,approvePayroll,voidPayroll,postPayroll,
  listPayroll,getPayroll,payrollJobCosts,rateSchema,periodSchema,journalSchema,
} from './payroll.service.js';

export const adminPayrollRouter=Router({mergeParams:true});
adminPayrollRouter.use(requireAuth);
const unit=(req:any)=>requireRouteParam(req,'businessUnitId');
adminPayrollRouter.get('/compensation',async(req,res)=>{res.json(await listShiftCompensation(req.auth!.userId,unit(req)));});
adminPayrollRouter.post('/compensation',async(req,res)=>{res.status(201).json(await setShiftCompensation(req.auth!.userId,unit(req),shiftCompensationSchema.parse(req.body)));});
adminPayrollRouter.get('/rates',async(req,res)=>{
  res.json(await listPayrollRates(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/rates',async(req,res)=>{
  res.status(201).json(await setPayrollRate(req.auth!.userId,unit(req),rateSchema.parse(req.body)));
});
adminPayrollRouter.get('/accounts',async(req,res)=>{
  res.json(await getPayrollAccounts(req.auth!.userId,unit(req)));
});
adminPayrollRouter.get('/runs',async(req,res)=>{
  res.json(await listPayroll(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/runs',async(req,res)=>{
  res.status(201).json(await preparePayroll(req.auth!.userId,unit(req),periodSchema.parse(req.body)));
});
adminPayrollRouter.get('/runs/:runId',async(req,res)=>{
  res.json(await getPayroll(req.auth!.userId,unit(req),requireRouteParam(req,'runId')));
});
adminPayrollRouter.post('/runs/:runId/approve',async(req,res)=>{
  res.json(await approvePayroll(req.auth!.userId,unit(req),requireRouteParam(req,'runId')));
});
adminPayrollRouter.post('/runs/:runId/void',async(req,res)=>{
  res.json(await voidPayroll(req.auth!.userId,unit(req),requireRouteParam(req,'runId')));
});
adminPayrollRouter.post('/runs/:runId/post',async(req,res)=>{
  res.json(await postPayroll(req.auth!.userId,unit(req),
    requireRouteParam(req,'runId'),
    req.body && Object.keys(req.body).length?journalSchema.parse(req.body):undefined));
});

adminPayrollRouter.get('/labor-costs',async(req,res)=>{
  res.json(await payrollJobCosts(req.auth!.userId,unit(req)));
});

adminPayrollRouter.get('/adjustments',async(req,res)=>{
  res.json(await listAdjustments(req.auth!.userId,unit(req),adjustmentListSchema.parse(req.query)));
});
adminPayrollRouter.post('/adjustments',async(req,res)=>{
  res.status(201).json(await createAdjustment(req.auth!.userId,unit(req),
    adjustmentSchema.parse(req.body)));
});
adminPayrollRouter.post('/adjustments/:adjustmentId/approve',async(req,res)=>{
  res.json(await approveAdjustment(req.auth!.userId,unit(req),
    requireRouteParam(req,'adjustmentId')));
});
adminPayrollRouter.post('/adjustments/:adjustmentId/void',async(req,res)=>{
  res.json(await voidAdjustment(req.auth!.userId,unit(req),
    requireRouteParam(req,'adjustmentId')));
});
adminPayrollRouter.post('/adjustments/:adjustmentId/post',async(req,res)=>{
  res.json(await postAdjustment(req.auth!.userId,unit(req),
    requireRouteParam(req,'adjustmentId'),
    adjustmentJournalSchema.parse(req.body??{})));
});
adminPayrollRouter.post('/adjustments/:adjustmentId/reverse',async(req,res)=>{
  const input=z.object({
    requestKey:z.string().uuid(),
    reason:z.string().trim().min(12).max(2000),
  }).parse(req.body);
  res.json(await reverseAdjustment(req.auth!.userId,unit(req),
    requireRouteParam(req,'adjustmentId'),input.reason,input.requestKey));
});
adminPayrollRouter.get('/adjustments/:adjustmentId/events',async(req,res)=>{
  res.json(await getAdjustmentEvents(req.auth!.userId,unit(req),
    requireRouteParam(req,'adjustmentId')));
});

adminPayrollRouter.get('/provider-batches',async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  res.json(await providerList(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/runs/:runId/provider/prepare',async(req,res)=>{
  const input=prepareProviderSchema.parse(req.body);
  res.status(201).json(await prepareProvider(req.auth!.userId,unit(req),
    requireRouteParam(req,'runId'),input));
});
adminPayrollRouter.get('/runs/:runId/provider',async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  res.json(await providerDetail(req.auth!.userId,unit(req),
    requireRouteParam(req,'runId')));
});
adminPayrollRouter.get('/runs/:runId/provider/export',async(req,res)=>{
  const file=await providerExport(req.auth!.userId,unit(req),
    requireRouteParam(req,'runId'));
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Type','text/csv; charset=utf-8');
  res.setHeader('Content-Disposition','attachment; filename="'+file.filename+'"');
  res.status(200).send(file.content);
});
adminPayrollRouter.post('/runs/:runId/provider/submitted',async(req,res)=>{
  const input=submitProviderSchema.parse(req.body);
  res.json(await recordProviderSubmission(req.auth!.userId,unit(req),
    requireRouteParam(req,'runId'),input));
});
adminPayrollRouter.post('/runs/:runId/provider/import',async(req,res)=>{
  const input=importProviderSchema.parse(req.body);
  res.json(await importProviderResults(req.auth!.userId,unit(req),
    requireRouteParam(req,'runId'),input));
});

adminPayrollRouter.get('/native/deductions',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await listNativeDeductions(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/native/deductions',async(req,res)=>{
 res.status(201).json(await setNativeDeduction(req.auth!.userId,unit(req),
  deductionRuleSchema.parse(req.body)));
});
adminPayrollRouter.get('/native/calculations',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await listNativeCalculations(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/runs/:runId/native/prepare',async(req,res)=>{
 res.status(201).json(await prepareNativeCalculation(req.auth!.userId,unit(req),
  requireRouteParam(req,'runId'),nativePrepareSchema.parse(req.body??{})));
});
adminPayrollRouter.get('/runs/:runId/native',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await nativeCalculationDetail(req.auth!.userId,unit(req),
  requireRouteParam(req,'runId')));
});
adminPayrollRouter.post('/runs/:runId/native/approve',async(req,res)=>{
 res.json(await approveNativeCalculation(req.auth!.userId,unit(req),
  requireRouteParam(req,'runId')));
});
adminPayrollRouter.post('/runs/:runId/native/void',async(req,res)=>{
 res.json(await voidNativeCalculation(req.auth!.userId,unit(req),
  requireRouteParam(req,'runId'),nativeVoidSchema.parse(req.body)));
});

adminPayrollRouter.get('/tax/elections',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await listElections(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/tax/elections',async(req,res)=>{
 res.status(201).json(await addElection(req.auth!.userId,unit(req),
  electionSchema.parse(req.body)));
});
adminPayrollRouter.get('/runs/:runId/tax/known-wages',async(req,res)=>{
 res.json(await knownWages(req.auth!.userId,unit(req),requireRouteParam(req,'runId'),knownWagesQuerySchema.parse(req.query)));
});
adminPayrollRouter.get('/runs/:runId/tax/openings',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await listOpenings(req.auth!.userId,unit(req),requireRouteParam(req,'runId')));
});
adminPayrollRouter.post('/runs/:runId/tax/openings',async(req,res)=>{
 res.status(201).json(await addOpening(req.auth!.userId,unit(req),
  requireRouteParam(req,'runId'),openingSchema.parse(req.body)));
});
adminPayrollRouter.get('/tax/calculations',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await listTax(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/runs/:runId/tax/prepare',async(req,res)=>{
 res.status(201).json(await prepareTax(req.auth!.userId,unit(req),
  requireRouteParam(req,'runId'),taxPrepareSchema.parse(req.body??{})));
});
adminPayrollRouter.get('/runs/:runId/tax',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await taxDetail(req.auth!.userId,unit(req),requireRouteParam(req,'runId')));
});
adminPayrollRouter.post('/runs/:runId/tax/approve',async(req,res)=>{
 res.json(await approveTax(req.auth!.userId,unit(req),requireRouteParam(req,'runId')));
});
adminPayrollRouter.post('/runs/:runId/tax/void',async(req,res)=>{
 res.json(await voidTax(req.auth!.userId,unit(req),requireRouteParam(req,'runId'),
  taxVoidSchema.parse(req.body)));
});

adminPayrollRouter.get('/payments',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await listPayments(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/runs/:runId/payments',async(req,res)=>{
 res.status(201).json(await recordPayment(req.auth!.userId,unit(req),requireRouteParam(req,'runId'),paymentSchema.parse(req.body)));
});
adminPayrollRouter.post('/payments/:paymentId/reverse',async(req,res)=>{
 res.json(await reversePayment(req.auth!.userId,unit(req),requireRouteParam(req,'paymentId'),reversalSchema.parse(req.body)));
});
adminPayrollRouter.get('/payments/:paymentId/settlement',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await settlementPreview(req.auth!.userId,unit(req),requireRouteParam(req,'paymentId')));
});
adminPayrollRouter.post('/payments/:paymentId/settlement',async(req,res)=>{
 res.status(201).json(await postSettlement(req.auth!.userId,unit(req),requireRouteParam(req,'paymentId'),settlementSchema.parse(req.body)));
});
adminPayrollRouter.get('/payments/:paymentId/statement',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await paymentStatement(req.auth!.userId,unit(req),requireRouteParam(req,'paymentId')));
});
adminPayrollRouter.get('/paid-report',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await paidReport(req.auth!.userId,unit(req),paidReportSchema.parse(req.query)));
});

adminPayrollRouter.get('/tax/external-records',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await listExternalTax(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/tax/external-records',async(req,res)=>{
 res.status(201).json(await recordExternalTax(req.auth!.userId,unit(req),externalTaxSchema.parse(req.body)));
});

adminPayrollRouter.get('/tax/external-records/:recordId/settlement',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.json(await remittancePreview(req.auth!.userId,unit(req),requireRouteParam(req,'recordId')));
});
adminPayrollRouter.post('/tax/external-records/:recordId/settlement',async(req,res)=>{
 res.status(201).json(await postRemittance(req.auth!.userId,unit(req),requireRouteParam(req,'recordId'),remittanceSchema.parse(req.body)));
});
adminPayrollRouter.get('/annual/context',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.json(await annualContext(req.auth!.userId,unit(req),z.coerce.number().int().min(2026).max(2027).parse(req.query.year)));
});
adminPayrollRouter.get('/annual',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.json(await listAnnual(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/annual',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.status(201).json(await prepareAnnual(req.auth!.userId,unit(req),annualInputSchema.parse(req.body)));
});
adminPayrollRouter.get('/annual/:packetId',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.json(await annualDetail(req.auth!.userId,unit(req),requireRouteParam(req,'packetId')));
});
adminPayrollRouter.get('/annual/:packetId/worksheet',async(req,res)=>{
 const detail=(await annualDetail(req.auth!.userId,unit(req),requireRouteParam(req,'packetId'))).data;
 if(detail.stale)throw new HttpError(409,'ANNUAL_PAYROLL_REVIEW_REQUIRED','Prepare a new packet before exporting.');
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Disposition','attachment; filename="Pioneer-Annual-Payroll-'+detail.year+'-worksheet.json"');res.json(detail);
});
adminPayrollRouter.post('/annual/:packetId/official-form',personnelLimit,async(req,res)=>{
 const file=await downloadOfficialAnnual(req.auth!.userId,unit(req),requireRouteParam(req,'packetId'),req.body);
 res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition','attachment; filename="'+file.filename+'"');res.send(Buffer.from(file.pdf));
});
adminPayrollRouter.post('/annual/:packetId/review',async(req,res)=>{
 z.object({reviewed:z.literal(true)}).strict().parse(req.body);res.json(await reviewAnnual(req.auth!.userId,unit(req),requireRouteParam(req,'packetId')));
});
adminPayrollRouter.get('/filings/context',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await filingContext(req.auth!.userId,unit(req),z.coerce.number().int().min(1).max(4).parse(req.query.quarter),z.coerce.number().int().min(2026).max(2027).default(2026).parse(req.query.year)));
});
adminPayrollRouter.get('/filings',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.json(await listFilings(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/filings',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.status(201).json(await prepareFiling(req.auth!.userId,unit(req),filingInputSchema.parse(req.body)));
});
adminPayrollRouter.get('/filings/:packetId',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');res.json(await filingDetail(req.auth!.userId,unit(req),requireRouteParam(req,'packetId')));
});
adminPayrollRouter.post('/filings/:packetId/review',async(req,res)=>{
 const input=z.object({reviewed:z.literal(true)}).strict().parse(req.body);void input;
 res.json(await reviewFiling(req.auth!.userId,unit(req),requireRouteParam(req,'packetId')));
});
adminPayrollRouter.get('/filings/:packetId/worksheet',async(req,res)=>{
 const detail=(await filingDetail(req.auth!.userId,unit(req),requireRouteParam(req,'packetId'))).data;
 if(detail.stale)throw new HttpError(409,'FILING_REVIEW_REQUIRED','Prepare a new packet before exporting.');
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Content-Disposition','attachment; filename="Pioneer-Filing-'+detail.year+'-Q'+detail.quarter+'-worksheet.json"');res.json(detail);
});
adminPayrollRouter.get('/filings/:packetId/form-941',async(req,res)=>{
 const file=await download941(req.auth!.userId,unit(req),requireRouteParam(req,'packetId'));
 res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition','attachment; filename="'+file.filename+'"');
 res.send(Buffer.from(file.pdf));
});

adminPayrollRouter.get('/leave/balances',async(req,res)=>{
  res.json(await adminLeave(req.auth!.userId,unit(req)));
});

adminPayrollRouter.get('/leave/requests',async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.json(await adminPtoRequests(req.auth!.userId,unit(req)));
});
adminPayrollRouter.post('/leave/requests/:requestId/review',async(req,res)=>{
 res.json(await reviewPtoRequest(req.auth!.userId,unit(req),
   requireRouteParam(req,'requestId'),ptoReviewSchema.parse(req.body)));
});
