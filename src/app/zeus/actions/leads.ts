"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { LeadStatus } from "@/generated/prisma/enums";
import { isStepDone, LEAD_STEP_COUNT, leadChannels, nextDueAt, startOfLagosDay } from "@/lib/admin/leads";
import { AiNotConfiguredError, draftLeadSequence, type EmailDraft } from "@/lib/server/ai";
import { requireUser } from "@/lib/server/auth";
import { db } from "@/lib/server/db";
import { sendAndRecord } from "@/lib/server/mailer";
import { sanitizeEditorHtml } from "@/lib/server/rich-email";
import { getSettings } from "@/lib/server/settings";
import { asEditorHtml, htmlToText, isBlankHtml } from "@/lib/rich-text";
import type { FormState } from "./projects";

const optional = (max: number) => z.string().trim().max(max).default("");
/** Editor HTML, limited by its words; saved clean, or empty when nothing was typed. */
const richOptional = (max: number, tooLong: string) =>
  z
    .string()
    .max(max * 20, tooLong)
    .default("")
    .refine((html) => htmlToText(html).length <= max, tooLong)
    .transform((html) => (isBlankHtml(html) ? "" : sanitizeEditorHtml(html)));

const leadSchema = z
  .object({
    company: z.string().trim().min(2, "Add the company name.").max(160),
    industry: optional(120),
    about: richOptional(1500, "Shorten “About the business” a little."),
    contactName: optional(120),
    email: z.union([z.literal(""), z.email("Enter a valid email address, or leave it empty.").trim().toLowerCase()]).default(""),
    phone: z.string().trim().max(40).regex(/^[+\d\s().-]*$/, "Enter the phone number with digits only, e.g. 0803 123 4567.").default(""),
    website: optional(300),
    address: optional(300),
    mapsUrl: optional(500),
    notes: richOptional(2000, "Shorten your notes a little."),
  })
  .refine((lead) => lead.email || lead.phone, { message: "Add an email or a phone number so we can reach them." });

const leadFields = ["company", "industry", "about", "contactName", "email", "phone", "website", "address", "mapsUrl", "notes"] as const;

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function readLead(formData: FormData) {
  return leadSchema.safeParse(Object.fromEntries(leadFields.map((key) => [key, text(formData, key)])));
}

function leadData(data: z.output<typeof leadSchema>) {
  return Object.fromEntries(leadFields.map((key) => [key, data[key] || null])) as Record<(typeof leadFields)[number], string | null> & { company: string };
}

type StepInput = { subject: string; body: string; aiAssisted: boolean };

/** The message fields for each step; steps listed in `locked` were already sent and are left alone. */
function readSteps(formData: FormData, needsSubject: boolean, locked: Set<number> = new Set()): { steps: StepInput[] } | { error: string } {
  const steps: StepInput[] = [];
  for (let step = 0; step < LEAD_STEP_COUNT; step += 1) {
    const subject = text(formData, `subject${step}`).trim().slice(0, 200);
    const raw = text(formData, `body${step}`).slice(0, 100_000);
    const length = htmlToText(raw).length;
    const body = sanitizeEditorHtml(raw);
    if (!locked.has(step)) {
      if (length > 5000) {
        return { error: "One of the messages is too long. Keep each under 5,000 characters." };
      }
      if (length < 10) {
        return { error: "Write all four messages (or let the AI draft them) before saving." };
      }
      if (needsSubject && subject.length < 3) {
        return { error: "Each message needs an email subject, since this lead has an email address." };
      }
    }
    steps.push({ subject, body, aiAssisted: formData.get(`ai${step}`) === "1" });
  }
  return { steps };
}

function refresh(leadId?: string) {
  revalidatePath("/zeus", "layout");
  if (leadId) {
    revalidatePath(`/zeus/leads/${leadId}`);
  }
}

export async function createLead(_previous: FormState, formData: FormData): Promise<FormState> {
  await requireUser("leads");
  const lead = readLead(formData);
  if (!lead.success) {
    return { error: lead.error.issues[0]?.message ?? "Check the details." };
  }
  const read = readSteps(formData, Boolean(lead.data.email));
  if ("error" in read) {
    return { error: read.error };
  }
  const now = new Date();
  const created = await db().lead.create({
    data: {
      ...leadData(lead.data),
      messages: { create: read.steps.map((step, index) => ({ step: index, ...step, dueAt: index === 0 ? nextDueAt(0, now) : null })) },
    },
  });
  refresh();
  redirect(`/zeus/leads/${created.id}`);
}

export async function updateLead(leadId: string, _previous: FormState, formData: FormData): Promise<FormState> {
  await requireUser("leads");
  const existing = await db().lead.findUnique({ where: { id: leadId }, include: { messages: true } });
  if (!existing) {
    return { error: "This lead no longer exists." };
  }
  const lead = readLead(formData);
  if (!lead.success) {
    return { error: lead.error.issues[0]?.message ?? "Check the details." };
  }
  // Anything already sent on a channel stays as it went out.
  const locked = new Set(existing.messages.filter((message) => message.completedAt || message.emailSentAt || message.whatsappSentAt).map((message) => message.step));
  const read = readSteps(formData, Boolean(lead.data.email), locked);
  if ("error" in read) {
    return { error: read.error };
  }
  await db().$transaction([
    db().lead.update({ where: { id: leadId }, data: leadData(lead.data) }),
    ...existing.messages.filter((message) => !locked.has(message.step)).map((message) => db().leadMessage.update({ where: { id: message.id }, data: read.steps[message.step] })),
  ]);
  // Removing a channel can finish the step in progress.
  await settle(leadId);
  refresh(leadId);
  redirect(`/zeus/leads/${leadId}`);
}

const draftSchema = z.object({
  company: z.string().trim().min(2, "Add the company name first.").max(160),
  industry: z.string().max(120).default(""),
  // The editor fields arrive as HTML; the AI gets their words.
  about: z.string().max(30_000).default("").transform((html) => htmlToText(html).slice(0, 1500)),
  contactName: z.string().max(120).default(""),
  website: z.string().max(300).default(""),
  address: z.string().max(300).default(""),
  notes: z.string().max(40_000).default("").transform((html) => htmlToText(html).slice(0, 2000)),
  tone: z.enum(["Friendly", "Professional", "Concise"]),
});

export async function generateLeadMessages(raw: z.input<typeof draftSchema>): Promise<{ ok: true; messages: EmailDraft[] } | { ok: false; error: string }> {
  const user = await requireUser("leads");
  const parsed = draftSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Add the company details first." };
  }
  const data = parsed.data;
  const lines = [
    `Business: ${data.company}`,
    data.industry && `What they do: ${data.industry}`,
    data.about && `About them: ${data.about}`,
    data.contactName && `Contact person: ${data.contactName}`,
    `Website: ${data.website || "none listed"}`,
    data.address && `Location: ${data.address}`,
    data.notes && `Our notes (what they may need, the angle to take): ${data.notes}`,
  ].filter(Boolean);
  try {
    const messages = await draftLeadSequence({ lead: lines.join("\n"), tone: data.tone, signer: user.name.split(/\s+/)[0] });
    return { ok: true, messages };
  } catch (cause) {
    if (cause instanceof AiNotConfiguredError) {
      return { ok: false, error: cause.message };
    }
    console.error("AI lead messages failed", cause);
    return { ok: false, error: "The AI couldn’t write the messages just now. Try again, or write them yourself." };
  }
}

/** Marks the step in progress done once it has gone out everywhere, and schedules the next one. */
async function settle(leadId: string, now = new Date()): Promise<void> {
  const lead = await db().lead.findUnique({ where: { id: leadId }, include: { messages: { orderBy: { step: "asc" } } } });
  const current = lead?.messages.find((message) => !message.completedAt);
  if (!lead || !current || !current.dueAt || !isStepDone(current, leadChannels(lead))) {
    return;
  }
  const next = lead.messages.find((message) => message.step === current.step + 1);
  await db().$transaction([
    db().leadMessage.update({ where: { id: current.id }, data: { completedAt: now } }),
    next
      ? db().leadMessage.update({ where: { id: next.id }, data: { dueAt: nextDueAt(next.step, now) } })
      : db().lead.update({ where: { id: leadId }, data: { status: lead.status === "ACTIVE" ? "FINISHED" : lead.status } }),
  ]);
}

type Result = { ok: true; warning?: string } | { ok: false; error: string };

async function currentMessage(messageId: string) {
  const message = await db().leadMessage.findUnique({ where: { id: messageId }, include: { lead: true } });
  if (!message || message.completedAt || !message.dueAt) {
    return null;
  }
  return message;
}

export async function sendLeadEmail(messageId: string): Promise<Result> {
  const user = await requireUser("leads");
  const message = await currentMessage(messageId);
  if (!message) {
    return { ok: false, error: "This message isn’t the next one to send. Reload the page." };
  }
  const { lead } = message;
  if (!lead.email) {
    return { ok: false, error: "This lead has no email address." };
  }
  if (message.emailSentAt) {
    return { ok: true };
  }
  if (message.subject.length < 3) {
    return { ok: false, error: "Add an email subject to this message first (Edit lead)." };
  }
  const settings = await getSettings();
  const site = settings.website.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const result = await sendAndRecord({
    to: lead.email,
    subject: message.subject,
    html: asEditorHtml(message.body),
    category: "LEAD_OUTREACH",
    why: `We contacted ${lead.company} because we thought ${settings.tradingName} (${site}) could help. Not interested? Reply “no thanks” and we won’t write again.`,
    aiAssisted: message.aiAssisted,
    sentById: user.id,
    leadId: lead.id,
  });
  if (result.status === "FAILED") {
    return { ok: false, error: `The email server rejected the message: ${result.error ?? "unknown error"}.` };
  }
  if (result.status === "NOT_SENT") {
    return { ok: false, error: result.error ?? "Email sending isn’t set up yet." };
  }
  await db().leadMessage.update({ where: { id: message.id }, data: { emailSentAt: new Date() } });
  await settle(lead.id);
  refresh(lead.id);
  return { ok: true };
}

export async function markWhatsappSent(messageId: string): Promise<Result> {
  await requireUser("leads");
  const message = await currentMessage(messageId);
  if (!message || !message.lead.phone) {
    return { ok: false, error: "This message isn’t the next one to send. Reload the page." };
  }
  if (!message.whatsappSentAt) {
    await db().leadMessage.update({ where: { id: message.id }, data: { whatsappSentAt: new Date() } });
    await settle(message.leadId);
  }
  refresh(message.leadId);
  return { ok: true };
}

const statuses = ["ACTIVE", "REPLIED", "WON", "NOT_INTERESTED"] as const satisfies LeadStatus[];

export async function setLeadStatus(leadId: string, status: (typeof statuses)[number]): Promise<void> {
  await requireUser("leads");
  if (!statuses.includes(status)) {
    return;
  }
  const lead = await db().lead.findUnique({ where: { id: leadId }, include: { messages: { where: { completedAt: null }, orderBy: { step: "asc" }, take: 1 } } });
  if (!lead) {
    return;
  }
  // Restarting a finished sequence has nothing left to send.
  const next = status === "ACTIVE" && lead.messages.length === 0 ? "FINISHED" : status;
  await db().lead.update({ where: { id: leadId }, data: { status: next } });
  // Resuming after a pause: the next message is due from today, not from when it was first due.
  const pending = lead.messages[0];
  if (status === "ACTIVE" && pending?.dueAt && pending.dueAt < new Date()) {
    await db().leadMessage.update({ where: { id: pending.id }, data: { dueAt: startOfLagosDay(new Date()) } });
  }
  refresh(leadId);
}

export async function deleteLead(leadId: string): Promise<void> {
  await requireUser("leads");
  await db().lead.deleteMany({ where: { id: leadId } });
  refresh();
  redirect("/zeus/leads");
}
