import { db } from '@/lib/db';
import { jobs, documents, outgoingMessages, emailMessages, billingInvoices, purchaseOrders } from '@/lib/db/schema';
import { and, eq } from 'drizzle-orm';
import { readDocument } from '@/lib/storage/documents';
import { getMailer } from './mailer';

/** Claim once before the external side effect. Crashed/pending sends are never retried automatically. */
export async function deliverDocument(jobId: string, documentId: string, actorId: string, recipient: string, subject: string) {
  const to = recipient.trim().toLowerCase();
  if (!/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(to) || to.length > 254) throw new Error('Enter one valid email address');
  const message = await db.transaction(async tx => {
    const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
    const doc = await tx.query.documents.findFirst({ where: and(eq(documents.id, documentId), eq(documents.jobId, jobId)) });
    if (!doc) throw new Error('Document does not belong to this job');
    if (job.status === 'cancelled') throw new Error('Cannot send documents for a cancelled job');
    if (doc.kind === 'invoice') {
      const invoice = await tx.query.billingInvoices.findFirst({ where: eq(billingInvoices.documentId, documentId) });
      if (!invoice || invoice.voidedAt) throw new Error('Invoice is missing or voided');
    }
    if (doc.kind.startsWith('purchase-order:')) {
      const po = await tx.query.purchaseOrders.findFirst({ where: eq(purchaseOrders.id, doc.kind.split(':')[1]) });
      if (!po || po.status !== 'approved') throw new Error('Purchase order is no longer approved');
    }
    const old = await tx.query.outgoingMessages.findFirst({ where: and(eq(outgoingMessages.documentId, documentId), eq(outgoingMessages.recipient, to)) });
    if (old && old.status !== 'failed') throw new Error('This document is already sent or its delivery is pending/uncertain. Check delivery history before sending again.');
    if (old) {
      const [retried] = await tx.update(outgoingMessages).set({ status: 'pending', error: null, updatedAt: new Date() }).where(eq(outgoingMessages.id, old.id)).returning();
      return retried;
    }
    const [created] = await tx.insert(outgoingMessages).values({ jobId, documentId, actorId, recipient: to, subject }).returning();
    return created;
  });
  let attempting = false;
  try {
    const { doc, bytes } = await readDocument(documentId);
    const mailer = getMailer();
    attempting = true;
    await mailer.send({ to, subject, text: 'Please find the attached RAVE document. Please include its reference when replying.\n\nThank you,\nRobust', attachments: [{ filename: doc.filename, content: bytes, contentType: doc.contentType }] });
    await db.transaction(async tx => {
      await tx.update(outgoingMessages).set({ status: 'accepted', updatedAt: new Date() }).where(eq(outgoingMessages.id,message.id));
      await tx.insert(emailMessages).values({ jobId, toAddress: to, subject });
    });
  } catch (error) {
    const state = attempting ? 'uncertain' : 'failed';
    await db.update(outgoingMessages).set({ status: state, error: attempting ? 'Delivery may have reached the provider. Verify before resending.' : 'Document or email configuration unavailable.', updatedAt: new Date() }).where(eq(outgoingMessages.id,message.id));
    throw error;
  }
}
