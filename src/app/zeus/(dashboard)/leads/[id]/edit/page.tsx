import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/ui";
import { isAiConfigured } from "@/lib/server/ai";
import { requireUser } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { LeadForm } from "../../lead-form";

export const metadata: Metadata = { title: "Edit lead" };

export default async function EditLeadPage({ params }: PageProps<"/zeus/leads/[id]/edit">) {
  await requireUser("leads");
  const { id } = await params;
  const lead = await db().lead.findUnique({ where: { id }, include: { messages: { orderBy: { step: "asc" } } } });
  if (!lead) {
    notFound();
  }
  return (
    <>
      <PageHeader breadcrumb={[{ href: "/zeus/leads", label: "Leads" }, { href: `/zeus/leads/${lead.id}`, label: lead.company }]} title={`Edit ${lead.company}`} />
      <LeadForm
        leadId={lead.id}
        aiReady={isAiConfigured()}
        values={{ company: lead.company, industry: lead.industry ?? "", about: lead.about ?? "", contactName: lead.contactName ?? "", email: lead.email ?? "", phone: lead.phone ?? "", website: lead.website ?? "", address: lead.address ?? "", mapsUrl: lead.mapsUrl ?? "", notes: lead.notes ?? "" }}
        steps={lead.messages.map((message) => ({ subject: message.subject, body: message.body, aiAssisted: message.aiAssisted, sent: Boolean(message.completedAt || message.emailSentAt || message.whatsappSentAt) }))}
      />
    </>
  );
}
