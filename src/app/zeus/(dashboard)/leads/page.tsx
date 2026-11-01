import type { Metadata } from "next";
import Link from "next/link";
import { PlusIcon } from "@/components/admin/icons";
import { leadStatusTone } from "@/components/admin/status";
import { btnPrimary, btnSecondary, Card, CardHeader, Chip, cx, DataTable, EmptyState, inputClass, PageHeader, td } from "@/components/admin/ui";
import { dueText, LEAD_STEP_COUNT, leadChannelLabel, leadStatusLabel, leadSteps } from "@/lib/admin/leads";
import { formatShortDate } from "@/lib/admin/format";
import { requireUser } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { dueLeadMessages } from "@/lib/server/leads";
import { htmlToText } from "@/lib/rich-text";
import { SendStepButtons } from "./lead-actions";

export const metadata: Metadata = { title: "Leads" };

const tabs = [
  { id: "ACTIVE", label: "In sequence", statuses: ["ACTIVE"] },
  { id: "REPLIED", label: "Replied", statuses: ["REPLIED"] },
  { id: "WON", label: "Won", statuses: ["WON"] },
  { id: "CLOSED", label: "Closed", statuses: ["NOT_INTERESTED", "FINISHED"] },
  { id: "ALL", label: "All", statuses: ["ACTIVE", "REPLIED", "WON", "NOT_INTERESTED", "FINISHED"] },
] as const;

export default async function LeadsPage({ searchParams }: PageProps<"/zeus/leads">) {
  await requireUser("leads");
  const params = await searchParams;
  const tab = tabs.find((item) => item.id === params.status) ?? tabs[0];
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const now = new Date();

  const [due, leads, grouped] = await Promise.all([
    dueLeadMessages(now),
    db().lead.findMany({
      where: {
        status: { in: [...tab.statuses] },
        ...(q ? { OR: [{ company: { contains: q, mode: "insensitive" as const } }, { industry: { contains: q, mode: "insensitive" as const } }, { email: { contains: q, mode: "insensitive" as const } }, { phone: { contains: q } }] } : {}),
      },
      include: { messages: { orderBy: { step: "asc" } } },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    db().lead.groupBy({ by: ["status"], _count: true }),
  ]);
  const counts: Record<string, number> = {};
  for (const group of grouped) {
    counts[group.status] = group._count;
  }
  const tabCount = (statuses: readonly string[]) => statuses.reduce((sum, status) => sum + (counts[status] ?? 0), 0);

  return (
    <>
      <PageHeader title="Leads" subtitle="Businesses we’d like to work with, and the four messages that go out to each one." actions={<Link href="/zeus/leads/new" className={btnPrimary}><PlusIcon size={16} />New lead</Link>} />

      <Card aria-labelledby="due-title" className="overflow-hidden">
        <CardHeader id="due-title" title="To message today" subtitle={due.length ? "Send each one, then it moves to the next step automatically." : undefined} />
        {due.length === 0 ? (
          <EmptyState title="Nothing to send today">New leads get their first message the morning after you add them. You’ll get a push alert when something is due.</EmptyState>
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {due.map((message) => {
              const when = dueText(message.dueAt ?? now, now);
              return (
                <li key={message.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-line px-5 py-4 first:border-t-0">
                  <Link href={`/zeus/leads/${message.leadId}`} className="flex min-w-0 flex-[1_1_260px] flex-col gap-1 text-midnight no-underline">
                    <span className="flex flex-wrap items-center gap-2">
                      <strong className="underline decoration-line underline-offset-[3px]">{message.lead.company}</strong>
                      <Chip tone="info">{leadSteps[message.step].name}</Chip>
                      <Chip tone={when.late ? "warn" : "neutral"}>{when.text}</Chip>
                    </span>
                    <span className="line-clamp-1 text-[13px] text-muted">{htmlToText(message.body)}</span>
                  </Link>
                  <SendStepButtons compact messageId={message.id} email={message.lead.email} phone={message.lead.phone} body={message.body} emailSent={message.emailSentAt !== null} whatsappSent={message.whatsappSentAt !== null} />
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1">
          {tabs.map((item) => {
            const active = item.id === tab.id;
            const href = `/zeus/leads?${new URLSearchParams({ ...(item.id !== "ACTIVE" ? { status: item.id } : {}), ...(q ? { q } : {}) })}`;
            return (
              <Link key={item.id} href={href} aria-current={active ? "page" : undefined} className={cx("-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-3.5 text-sm font-medium no-underline", active ? "border-midnight text-midnight" : "border-transparent text-muted hover:text-midnight")}>
                {item.label}
                <span className={cx("rounded-full px-[7px] text-xs", active ? "bg-midnight text-white" : "bg-line text-muted")}>{tabCount(item.statuses)}</span>
              </Link>
            );
          })}
        </nav>
        <form className="mb-2 flex gap-2" role="search">
          {tab.id !== "ACTIVE" && <input type="hidden" name="status" value={tab.id} />}
          <label htmlFor="lead-search" className="sr-only">Search leads</label>
          <input id="lead-search" name="q" defaultValue={q} placeholder="Company, type, email or phone" className={cx(inputClass, "w-56")} />
          <button type="submit" className={btnSecondary}>Search</button>
        </form>
      </div>

      <Card className="overflow-hidden">
        {leads.length === 0 ? (
          <EmptyState title={q ? "No leads match your search" : "No leads here yet"}>Add businesses you find on Google Maps and the system will remind you when each message is due.</EmptyState>
        ) : (
          <DataTable head={[{ label: "Company" }, { label: "Reach by" }, { label: "Sent", align: "right" }, { label: "Next message" }, { label: "Status" }, { label: "Added" }]} minWidth={860}>
            {leads.map((lead) => {
              const sent = lead.messages.filter((message) => message.completedAt).length;
              const next = lead.status === "ACTIVE" ? lead.messages.find((message) => !message.completedAt) : undefined;
              const when = next?.dueAt ? dueText(next.dueAt, now) : null;
              return (
                <tr key={lead.id} className="hover:bg-[#f8f9fc]">
                  <td className={td}>
                    <Link href={`/zeus/leads/${lead.id}`} className="flex flex-col text-midnight no-underline">
                      <strong className="underline decoration-line underline-offset-[3px]">{lead.company}</strong>
                      <span className="text-[13px] text-muted">{lead.industry || "—"}</span>
                    </Link>
                  </td>
                  <td className={td}><span className="text-[13px] text-muted">{leadChannelLabel(lead)}</span></td>
                  <td className={`${td} text-right whitespace-nowrap`}>{sent} of {LEAD_STEP_COUNT}</td>
                  <td className={td}>{next && when ? <span className="flex flex-col items-start gap-1"><span>{leadSteps[next.step].short}</span><Chip tone={when.late ? "warn" : when.text === "Due today" ? "info" : "neutral"}>{when.text}</Chip></span> : "—"}</td>
                  <td className={td}><Chip tone={leadStatusTone[lead.status]}>{leadStatusLabel[lead.status]}</Chip></td>
                  <td className={`${td} whitespace-nowrap`}>{formatShortDate(lead.createdAt)}</td>
                </tr>
              );
            })}
          </DataTable>
        )}
      </Card>
    </>
  );
}
