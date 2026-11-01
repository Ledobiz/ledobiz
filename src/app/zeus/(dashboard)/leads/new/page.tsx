import type { Metadata } from "next";
import { PageHeader } from "@/components/admin/ui";
import { isAiConfigured } from "@/lib/server/ai";
import { requireUser } from "@/lib/server/auth";
import { LeadForm } from "../lead-form";

export const metadata: Metadata = { title: "New lead" };

export default async function NewLeadPage() {
  await requireUser("leads");
  return (
    <>
      <PageHeader breadcrumb={[{ href: "/zeus/leads", label: "Leads" }]} title="New lead" subtitle="Add the business, then write the four messages or let the AI draft them from what you entered." />
      <LeadForm aiReady={isAiConfigured()} values={{ company: "", industry: "", about: "", contactName: "", email: "", phone: "", website: "", address: "", mapsUrl: "", notes: "" }} />
    </>
  );
}
