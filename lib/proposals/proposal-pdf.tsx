import { proposalSections } from '@/lib/proposals/content';
import { PdfBrand } from '@/lib/pdf/brand';
import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import {
  laborLines,
  lineClientTotalCents,
  materialLines,
  proposalTotals,
  type ProposalWithLines,
} from '@/lib/proposals/queries';
import { formatUsd } from '@/lib/money';

/**
 * The branded Proposal PDF (ADR 0009). The PDF is a rendering of stored data —
 * the reviewed scope, terms, line items, client prices, labor, and discounts — not a
 * separate authoring step. Totals are derived here exactly as on screen, so
 * editing a line and regenerating produces an updated PDF.
 */

// Company branding. Robust issues Proposals to Clients (CONTEXT.md). Kept here as
// the single place to adjust the letterhead until it becomes admin-configurable.
const BRAND = {
  company: 'RAVE',
} as const;

const styles = StyleSheet.create({
  page: { paddingVertical: 40, paddingHorizontal: 44, fontSize: 10, color: '#1f2937', fontFamily: 'Helvetica' },
  brandRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  docTitle: { fontSize: 18, fontFamily: 'Helvetica-Bold', textAlign: 'right' },
  docMeta: { fontSize: 9, color: '#6b7280', textAlign: 'right', marginTop: 2 },
  clientBlock: { marginBottom: 18 },
  label: { fontSize: 8, color: '#9ca3af', textTransform: 'uppercase', marginBottom: 2 },
  clientName: { fontSize: 12, fontFamily: 'Helvetica-Bold' },
  sectionTitle: { fontSize: 11, fontFamily: 'Helvetica-Bold', marginTop: 16, marginBottom: 6 },
  row: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e5e7eb', paddingVertical: 5 },
  headRow: { flexDirection: 'row', borderBottomWidth: 1.5, borderBottomColor: '#9ca3af', paddingBottom: 4 },
  head: { fontFamily: 'Helvetica-Bold', fontSize: 8, color: '#6b7280', textTransform: 'uppercase' },
  cDesc: { flex: 4, paddingRight: 6 },
  cModel: { flex: 2, paddingRight: 6, color: '#6b7280' },
  cNum: { flex: 1.2, textAlign: 'right' },
  cMoney: { flex: 1.6, textAlign: 'right' },
  totals: { marginTop: 18, marginLeft: 'auto', width: '50%' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  totalLabel: { color: '#374151' },
  discount: { color: '#b91c1c' },
  grandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 6,
    marginTop: 4,
    borderTopWidth: 1.5,
    borderTopColor: '#1f2937',
  },
  grandLabel: { fontFamily: 'Helvetica-Bold', fontSize: 12 },
  grandValue: { fontFamily: 'Helvetica-Bold', fontSize: 12 },
  empty: { color: '#9ca3af', fontStyle: 'italic', paddingVertical: 5 },
  signSection: { marginTop: 30 },
  narrative: { fontSize: 10, lineHeight: 1.5, marginBottom: 5 },
  company: { fontSize: 8, color: '#4b5563', marginTop: 5 },
  signHeading: { fontSize: 8, color: '#9ca3af', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 },
  signRow: { flexDirection: 'row' },
  signWide: { flex: 2, marginRight: 28 },
  signNarrow: { flex: 1 },
  signLine: { borderBottomWidth: 1, borderBottomColor: '#9ca3af', marginTop: 28 },
  signLabel: { fontSize: 8, color: '#6b7280', marginTop: 4 },
  footer: { position: 'absolute', bottom: 28, left: 44, right: 44, fontSize: 8, color: '#9ca3af', textAlign: 'center' },
});

function discountLabel(scope: 'Labor' | 'Project', type: 'percent' | 'amount', value: string): string {
  return type === 'percent' ? `${scope} discount (${Number(value)}%)` : `${scope} discount`;
}

export function ProposalDocument({ proposal }: { proposal: ProposalWithLines }) {
  const materials = materialLines(proposal.lineItems);
  const labor = laborLines(proposal.lineItems);
  const totals = proposalTotals(proposal.lineItems, proposal);
  const job = proposal.job;
  const sections = proposalSections(proposal.content);
  const title = proposal.content?.title?.trim();
  const issued = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <Document title={`Proposal — ${job.client?.name ?? 'Job'}`} author={BRAND.company}>
      {sections.length > 0 && <Page size="LETTER" style={styles.page}>
        <View style={styles.brandRow}>
          <View><PdfBrand /><Text style={styles.company}>Robust Audio-Visual Engineering</Text><Text style={styles.company}>11327 Main Street, Suite 400 · P.O. Box 1115</Text><Text style={styles.company}>Loma Linda, CA 92354 · www.robustav.com</Text><Text style={styles.company}>CA Contractor License: 1122455</Text></View>
          <View><Text style={styles.docTitle}>PROPOSAL</Text><Text style={styles.docMeta}>{issued}</Text></View>
        </View>
        <View style={styles.clientBlock} wrap={false}>
          <Text style={styles.clientName}>{title || 'Project scope and terms'}</Text>
          <Text style={styles.company}>Prepared for {job.client?.name ?? '—'}</Text>
        </View>
        {sections.map(section => <View key={section.key} wrap={section.text.length > 1200 || section.text.split('\n').length > 12} minPresenceAhead={80}>
          <Text style={styles.sectionTitle} minPresenceAhead={35}>{section.label}</Text>
          <Text style={styles.narrative} orphans={3} widows={3}>{section.text}</Text>
        </View>)}
        <Text style={styles.footer} fixed render={({ pageNumber, totalPages }) => `${BRAND.company} · Proposal · Page ${pageNumber} of ${totalPages}`} />
      </Page>}
      <Page size="LETTER" style={styles.page}>
        <View style={styles.brandRow}>
          <PdfBrand />
          <View>
            <Text style={styles.docTitle}>{sections.length ? 'PRICING & ACCEPTANCE' : 'PROPOSAL'}</Text>
            <Text style={styles.docMeta}>{issued}</Text>
          </View>
        </View>

        <View style={styles.clientBlock}>
          <Text style={styles.label}>Prepared for</Text>
          {title && <Text style={styles.clientName}>{title}</Text>}
          <Text style={styles.clientName}>{job.client?.name ?? '—'}</Text>
          <Text style={styles.docMeta}>
            {[job.projectType?.name, job.productionType?.name].filter(Boolean).join(' · ')}
          </Text>
        </View>

        {/* Materials */}
        <Text style={styles.sectionTitle} minPresenceAhead={55}>Materials</Text>
        <View style={styles.headRow}>
          <Text style={[styles.cDesc, styles.head]}>Description</Text>
          <Text style={[styles.cModel, styles.head]}>Model #</Text>
          <Text style={[styles.cNum, styles.head]}>Qty</Text>
          <Text style={[styles.cMoney, styles.head]}>Unit Price</Text>
          <Text style={[styles.cMoney, styles.head]}>Amount</Text>
        </View>
        {materials.length === 0 ? (
          <Text style={styles.empty}>No material lines.</Text>
        ) : (
          materials.map((line) => (
            <View key={line.id} style={styles.row} wrap={false}>
              <Text style={styles.cDesc}>{line.description}</Text>
              <Text style={styles.cModel}>{line.modelNumber ?? '—'}</Text>
              <Text style={styles.cNum}>{Number(line.quantity)}</Text>
              <Text style={styles.cMoney}>{line.clientUnitPrice ? formatUsd(Math.round(Number(line.clientUnitPrice) * 100)) : '—'}</Text>
              <Text style={styles.cMoney}>{formatUsd(lineClientTotalCents(line))}</Text>
            </View>
          ))
        )}

        {/* Labor */}
        {labor.length > 0 && (
          <>
            <Text style={styles.sectionTitle} minPresenceAhead={55}>Labor</Text>
            <View style={styles.headRow}>
              <Text style={[styles.cDesc, styles.head]}>Description</Text>
              <Text style={[styles.cNum, styles.head]}>Hours</Text>
              <Text style={[styles.cMoney, styles.head]}>Rate</Text>
              <Text style={[styles.cMoney, styles.head]}>Amount</Text>
            </View>
            {labor.map((line) => (
              <View key={line.id} style={styles.row} wrap={false}>
                <Text style={styles.cDesc}>{line.description}</Text>
                <Text style={styles.cNum}>{Number(line.quantity)}</Text>
                <Text style={styles.cMoney}>{line.clientUnitPrice ? formatUsd(Math.round(Number(line.clientUnitPrice) * 100)) : '—'}</Text>
                <Text style={styles.cMoney}>{formatUsd(lineClientTotalCents(line))}</Text>
              </View>
            ))}
          </>
        )}

        {/* Totals */}
        <View style={styles.totals} wrap={false}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Materials</Text>
            <Text>{formatUsd(totals.materialsCents)}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Labor</Text>
            <Text>{formatUsd(totals.laborCents)}</Text>
          </View>
          {proposal.laborDiscountType && (
            <View style={styles.totalRow}>
              <Text style={[styles.totalLabel, styles.discount]}>{discountLabel('Labor', proposal.laborDiscountType, proposal.laborDiscountValue ?? '0')}</Text>
              <Text style={styles.discount}>-{formatUsd(totals.laborDiscountCents)}</Text>
            </View>
          )}
          {proposal.discountType && (
            <View style={styles.totalRow}>
              <Text style={[styles.totalLabel, styles.discount]}>
                {discountLabel('Project', proposal.discountType, proposal.discountValue ?? '0')}
              </Text>
              <Text style={styles.discount}>-{formatUsd(totals.discountCents)}</Text>
            </View>
          )}
          <View style={styles.totalRow}><Text style={styles.totalLabel}>Tax</Text><Text>{formatUsd(Math.round(Number(proposal.taxAmount) * 100))}</Text></View>
          <View style={styles.totalRow}><Text style={styles.totalLabel}>Shipping</Text><Text>{formatUsd(Math.round(Number(proposal.shippingAmount) * 100))}</Text></View>
          <View style={styles.grandRow}>
            <Text style={styles.grandLabel}>Total</Text>
            <Text style={styles.grandValue}>{formatUsd(totals.grandTotalCents)}</Text>
          </View>
        </View>

        <View style={styles.signSection} wrap={false}>
          <Text style={styles.signHeading}>Client acceptance</Text>
          <Text style={styles.narrative}>By signing below, the client accepts this proposal, including its scope, terms, and total price shown above.</Text>
          <View style={styles.signLine} /><Text style={styles.signLabel}>Printed name / title</Text>
          <View style={styles.signRow}>
            <View style={styles.signWide}>
              <View style={styles.signLine} />
              <Text style={styles.signLabel}>Signature</Text>
            </View>
            <View style={styles.signNarrow}>
              <View style={styles.signLine} />
              <Text style={styles.signLabel}>Date</Text>
            </View>
          </View>
        </View>

        <Text style={styles.footer} fixed render={({ pageNumber, totalPages }) => `${BRAND.company} · Valid for 30 days from ${issued} · Page ${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>
  );
}

/** Render the Proposal to a PDF buffer for download (ADR 0009). */
export function renderProposalPdf(proposal: ProposalWithLines): Promise<Buffer> {
  return renderToBuffer(<ProposalDocument proposal={proposal} />);
}
