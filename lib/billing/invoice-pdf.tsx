import { Document, Page, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { PdfBrand } from '@/lib/pdf/brand';
import { formatUsd } from '@/lib/money';
import type { ProposalWithLines } from '@/lib/proposals/queries';
import { proposalTotals } from '@/lib/proposals/queries';

export type InvoicePdfData = { number: string; kind: 'progress' | 'final'; issued: string; due: string; amountCents: number; previouslyInvoicedCents: number; paidCents: number; proposal: ProposalWithLines };
export async function renderInvoicePdf(data: InvoicePdfData) {
  const totals = proposalTotals(data.proposal.lineItems, data.proposal);
  const rows: [string, number][] = [
    ['Materials', totals.materialsCents], ['Labor', totals.laborCents],
    ['Labor discount', -totals.laborDiscountCents], ['Project discount', -totals.discountCents],
    ['Tax', Math.round(Number(data.proposal.taxAmount)*100)], ['Shipping', Math.round(Number(data.proposal.shippingAmount)*100)],
    ['Approved project total', totals.grandTotalCents], ['Previously invoiced / historic advances', data.previouslyInvoicedCents],
    ['Payments received before this invoice', data.paidCents],
  ];
  return renderToBuffer(<Document title={`Invoice ${data.number}`} author="RAVE"><Page size="LETTER" style={{ padding: 42, fontSize: 10, fontFamily: 'Helvetica' }}>
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 32 }}><PdfBrand /><View><Text style={{ fontSize: 19 }}>INVOICE</Text><Text style={{ marginTop: 8 }}>{data.number}</Text><Text>{data.kind === 'final' ? 'Final' : 'Progress'} invoice</Text></View></View>
    <Text style={{ fontSize: 15, marginBottom: 12 }}>{data.proposal.job.client?.name}</Text>
    <Text>Issued: {data.issued}   |   Due: {data.due}</Text>
    <Text style={{ marginTop: 6 }}>Job: {data.proposal.jobId}</Text>
    <View style={{ marginTop: 28 }}>
      {rows.map(([label, amount]) => <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderBottomWidth: 0.5, borderBottomColor: '#dddddd' }}><Text>{label}</Text><Text>{amount < 0 ? '-' + formatUsd(-amount) : formatUsd(amount)}</Text></View>)}
    </View>
    <View wrap={false} style={{ marginTop: 22, padding: 14, backgroundColor: '#f3f4f6' }}><Text style={{ fontSize: 17 }}>This invoice: {formatUsd(data.amountCents)}</Text><Text style={{ marginTop: 8 }}>Remaining to invoice: {formatUsd(Math.max(0, totals.grandTotalCents-data.previouslyInvoicedCents-data.amountCents))}</Text></View>
    <Text style={{ marginTop: 22, color: '#555555', lineHeight: 1.5 }}>This installment is part of the approved project total shown above. Discounts, tax, and shipping are included in that total and are not applied again. Please include the invoice number with your payment.</Text>
    <Text fixed style={{ position: 'absolute', bottom: 24, left: 42, right: 42, color: '#777777', fontSize: 8 }}>RAVE - Robust Audio Visual Engineering</Text>
  </Page></Document>);
}
