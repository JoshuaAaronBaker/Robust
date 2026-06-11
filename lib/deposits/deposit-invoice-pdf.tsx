import { Document, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { formatCents } from '@/lib/proposals/queries';
import type { DepositView } from '@/lib/deposits/queries';

/**
 * The branded Deposit Invoice PDF (ADR 0009/0012). Like the Proposal PDF it is a
 * rendering of stored data, not a separate authoring step: the project total is
 * the Proposal's derived grand total (never re-keyed, ADR 0001/0012) and the
 * deposit due is the per-Job amount the GM set. The remaining balance shown is
 * the difference, surfaced as context for the later Balance Invoice.
 */

// Shared letterhead with the Proposal PDF — kept in step until branding becomes
// admin-configurable.
const BRAND = {
  company: 'Robust',
  tagline: 'Audio / Visual Installation',
} as const;

const styles = StyleSheet.create({
  page: { paddingVertical: 40, paddingHorizontal: 44, fontSize: 10, color: '#1f2937', fontFamily: 'Helvetica' },
  brandRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  company: { fontSize: 22, fontFamily: 'Helvetica-Bold', color: '#1d4ed8' },
  tagline: { fontSize: 9, color: '#6b7280', marginTop: 2 },
  docTitle: { fontSize: 18, fontFamily: 'Helvetica-Bold', textAlign: 'right' },
  docMeta: { fontSize: 9, color: '#6b7280', textAlign: 'right', marginTop: 2 },
  clientBlock: { marginBottom: 18 },
  label: { fontSize: 8, color: '#9ca3af', textTransform: 'uppercase', marginBottom: 2 },
  clientName: { fontSize: 12, fontFamily: 'Helvetica-Bold' },
  intro: { marginTop: 8, marginBottom: 4, lineHeight: 1.4, color: '#374151' },
  totals: { marginTop: 18, marginLeft: 'auto', width: '55%' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  totalLabel: { color: '#374151' },
  muted: { color: '#6b7280' },
  dueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 6,
    marginTop: 4,
    borderTopWidth: 1.5,
    borderTopColor: '#1f2937',
  },
  dueLabel: { fontFamily: 'Helvetica-Bold', fontSize: 12 },
  dueValue: { fontFamily: 'Helvetica-Bold', fontSize: 12, color: '#1d4ed8' },
  footer: { position: 'absolute', bottom: 28, left: 44, right: 44, fontSize: 8, color: '#9ca3af', textAlign: 'center' },
});

export function DepositInvoiceDocument({ deposit }: { deposit: DepositView }) {
  const { job } = deposit;
  const projectTotalCents = deposit.proposalGrandTotalCents ?? 0;
  const depositCents = Math.round(Number(deposit.depositAmount ?? 0) * 100);
  const balanceCents = Math.max(projectTotalCents - depositCents, 0);
  const issued = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <Document title={`Deposit Invoice — ${job.client?.name ?? 'Job'}`} author={BRAND.company}>
      <Page size="LETTER" style={styles.page}>
        <View style={styles.brandRow}>
          <View>
            <Text style={styles.company}>{BRAND.company}</Text>
            <Text style={styles.tagline}>{BRAND.tagline}</Text>
          </View>
          <View>
            <Text style={styles.docTitle}>DEPOSIT INVOICE</Text>
            <Text style={styles.docMeta}>{issued}</Text>
          </View>
        </View>

        <View style={styles.clientBlock}>
          <Text style={styles.label}>Billed to</Text>
          <Text style={styles.clientName}>{job.client?.name ?? '—'}</Text>
          <Text style={styles.docMeta}>
            {[job.projectType?.name, job.productionType?.name].filter(Boolean).join(' · ') || 'No type set'}
          </Text>
        </View>

        <Text style={styles.intro}>
          A deposit is requested to begin work on your project. The amounts below are drawn from
          your approved Proposal.
        </Text>

        <View style={styles.totals}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Project total (per Proposal)</Text>
            <Text>{formatCents(projectTotalCents)}</Text>
          </View>
          <View style={styles.totalRow}>
            <Text style={[styles.totalLabel, styles.muted]}>Balance due at completion</Text>
            <Text style={styles.muted}>{formatCents(balanceCents)}</Text>
          </View>
          <View style={styles.dueRow}>
            <Text style={styles.dueLabel}>Deposit due now</Text>
            <Text style={styles.dueValue}>${formatCents(depositCents)}</Text>
          </View>
        </View>

        <Text style={styles.footer} fixed>
          {BRAND.company} · Work begins once this deposit is received. Thank you.
        </Text>
      </Page>
    </Document>
  );
}

/** Render the Deposit Invoice to a PDF buffer for download (ADR 0009/0012). */
export function renderDepositInvoicePdf(deposit: DepositView): Promise<Buffer> {
  return renderToBuffer(<DepositInvoiceDocument deposit={deposit} />);
}
