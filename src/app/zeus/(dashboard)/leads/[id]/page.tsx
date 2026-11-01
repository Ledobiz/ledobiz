import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { CheckIcon, ExternalIcon } from "@/components/admin/icons";
import { leadStatusTone } from "@/components/admin/status";
import { btnSmall, Card, CardHeader, Chip, cx, Notice, PageHeader } from "@/components/admin/ui";
import { dueText, leadChannelLabel, leadStatusLabel, leadSteps } from "@/lib/admin/leads";
import { formatDate, formatDateTime } from "@/lib/admin/format";
import { requireUser } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { isEmailConfigured } from "@/lib/server/mailer";
import { sanitizeEditorHtml } from "@/lib/server/rich-email";
import { asEditorHtml } from "@/lib/rich-text";
import { DeleteLeadButton, LeadStatusButtons, SendStepButtons } from "../lead-actions";

export async function generateMetadata({ params }: PageProps<"/zeus/leads/[id]">): Promise<Metadata> {
  const { id } = await params;
  const lead = await db().lead.findUnique({ where: { id }, select: { company: true } });
  return { title: lead?.company ?? "Lead" };
}

/** Saved editor HTML, cleaned again before it goes on the page. */
function RichText({ html, className }: { html: string; className?: string }) {
  return <div className={cx("rich-text text-sm leading-[22px]", className)} dangerouslySetInnerHTML={{ __html: sanitizeEditorHtml(asEditorHtml(html)) }} />;
}

function href(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

export default async function LeadPage({ params }: PageProps<"/zeus/leads/[id]">) {
  await requireUser("leads");
  const { id } = await params;
  const lead = await db().lead.findUnique({
    where: { id },
    include: { messages: { orderBy: { step: "asc" } }, emails: { orderBy: { createdAt: "desc" }, select: { id: true, subject: true, status: true, error: true, createdAt: true } } },
  });
  if (!lead) {
    notFound();
  }
  const now = new Date();
  const current = lead.status === "ACTIVE" ? lead.messages.find((message) => !message.completedAt) : undefined;
  const failedEmails = lead.emails.filter((email) => email.status !== "SENT");

  const details: { label: string; value: ReactNode }[] = [
    { label: "What they do", value: lead.industry },
    { label: "Contact person", value: lead.contactName },
    { label: "Email", value: lead.email && <a href={`mailto:${lead.email}`} className="text-link">{lead.email}</a> },
    { label: "Phone / WhatsApp", value: lead.phone && <a href={`tel:${lead.phone.replace(/[^\d+]/g, "")}`} className="text-link">{lead.phone}</a> },
    { label: "Website", value: lead.website && <a href={href(lead.website)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-link">{lead.website.replace(/^https?:\/\//, "")}<ExternalIcon size={13} /></a> },
    { label: "Address", value: lead.address },
    { label: "Google Maps", value: lead.mapsUrl && <a href={href(lead.mapsUrl)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-link">Open listing<ExternalIcon size={13} /></a> },
    { label: "Added", value: formatDate(lead.createdAt) },
  ].filter((item) => item.value);

  return (
    <>
      <PageHeader
        breadcrumb={[{ href: "/zeus/leads", label: "Leads" }]}
        title={<span className="inline-flex flex-wrap items-center gap-3">{lead.company}<Chip tone={leadStatusTone[lead.status]}>{leadStatusLabel[lead.status]}</Chip></span>}
        subtitle={`Reach by ${leadChannelLabel(lead)}`}
        actions={<Link href={`/zeus/leads/${lead.id}/edit`} className={btnSmall}>Edit lead &amp; messages</Link>}
      />

      {lead.status === "REPLIED" && <Notice tone="ok">They replied, so no more messages will go out. Resume the sequence if the conversation goes quiet.</Notice>}
      {lead.status === "FINISHED" && <Notice tone="neutral">All four messages went out without a reply. The sequence has ended.</Notice>}
      {lead.email && !isEmailConfigured() && <Notice tone="warn">Email sending isn’t set up (BREVO_API_KEY is empty), so “Send email” won’t work yet.</Notice>}

      <div className="flex flex-wrap items-start gap-6">
        <Card aria-labelledby="sequence-title" className="min-w-0 flex-[999_1_560px] overflow-hidden">
          <CardHeader id="sequence-title" title="Messages" subtitle="Each one is scheduled once the one before it has gone out." />
          <ol className="m-0 flex list-none flex-col p-0">
            {lead.messages.map((message) => {
              const isCurrent = message.id === current?.id;
              const when = message.dueAt ? dueText(message.dueAt, now) : null;
              return (
                <li key={message.id} className={cx("flex flex-col gap-3 border-t border-line px-5 py-4 first:border-t-0", isCurrent && "bg-[#fbfcfe]")}>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="inline-flex items-center gap-2">
                      {message.completedAt && <CheckIcon size={16} className="text-success" />}
                      {message.step + 1}. {leadSteps[message.step].name}
                    </strong>
                    {message.completedAt ? (
                      <span className="text-[13px] text-muted">Sent {formatDate(message.completedAt)}</span>
                    ) : isCurrent && when ? (
                      <Chip tone={when.late ? "warn" : when.text === "Due today" ? "info" : "neutral"}>{when.text}</Chip>
                    ) : (
                      <span className="text-[13px] text-muted">{lead.status === "ACTIVE" ? "After the one before" : "Not sent"}</span>
                    )}
                  </span>
                  {lead.email && message.subject && <span className="text-sm"><span className="text-muted">Subject:</span> {message.subject}</span>}
                  <RichText html={message.body} className={cx(!isCurrent && !message.completedAt && "text-muted")} />
                  {isCurrent && (
                    <SendStepButtons messageId={message.id} email={lead.email} phone={lead.phone} body={message.body} emailSent={message.emailSentAt !== null} whatsappSent={message.whatsappSentAt !== null} />
                  )}
                  {isCurrent && when && !when.late && when.text !== "Due today" && <span className="text-xs text-muted">You can send it early; the next one is then scheduled from today.</span>}
                </li>
              );
            })}
          </ol>
        </Card>

        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-6">
          <Card className="flex flex-col gap-3 px-5 py-4">
            <h2 className="m-0 font-display text-lg font-semibold">Did they respond?</h2>
            <p className="m-0 text-[13px] text-muted">Mark it so no more messages go out.</p>
            <LeadStatusButtons leadId={lead.id} status={lead.status} />
          </Card>

          <Card className="flex flex-col gap-3 px-5 py-4">
            <h2 className="m-0 font-display text-lg font-semibold">Details</h2>
            <dl className="m-0 flex flex-col gap-2.5 text-sm">
              {details.map((item) => (
                <div key={item.label} className="flex flex-col">
                  <dt className="text-xs text-muted">{item.label}</dt>
                  <dd className="m-0 break-words">{item.value}</dd>
                </div>
              ))}
            </dl>
            {lead.about && <div className="flex flex-col"><span className="text-xs text-muted">About</span><RichText html={lead.about} /></div>}
            {lead.notes && <div className="flex flex-col"><span className="text-xs text-muted">Our angle</span><RichText html={lead.notes} /></div>}
          </Card>

          {lead.emails.length > 0 && (
            <Card className="flex flex-col gap-3 px-5 py-4">
              <h2 className="m-0 font-display text-lg font-semibold">Emails</h2>
              <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
                {lead.emails.map((email) => (
                  <li key={email.id} className="flex flex-col">
                    <span className="flex items-center justify-between gap-2"><span className="truncate">{email.subject}</span>{email.status !== "SENT" && <Chip tone={email.status === "FAILED" ? "bad" : "warn"}>{email.status === "FAILED" ? "Failed" : "Not sent"}</Chip>}</span>
                    <span className="text-xs text-muted">{formatDateTime(email.createdAt)}</span>
                  </li>
                ))}
              </ul>
              {failedEmails.length > 0 && <span className="text-xs text-muted">Last problem: {failedEmails[0].error}</span>}
            </Card>
          )}

          <div><DeleteLeadButton leadId={lead.id} company={lead.company} /></div>
        </div>
      </div>
    </>
  );
}
