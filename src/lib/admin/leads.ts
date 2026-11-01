// Lead outreach sequence: four messages, then we stop so nobody gets spammed.

export const leadSteps = [
  { name: "Initial message", short: "Initial" },
  { name: "First follow-up", short: "Follow-up 1" },
  { name: "Second follow-up", short: "Follow-up 2" },
  { name: "Final message", short: "Final" },
] as const;

export const LEAD_STEP_COUNT = leadSteps.length;

/**
 * Days to wait after the previous step was sent (the first counts from the day the lead is added).
 * On time, the messages go out on day 0, 3, 7 and 10.
 */
export const leadStepGapDays = [1, 3, 4, 3] as const;

export const leadStatusLabel: Record<string, string> = { ACTIVE: "In sequence", REPLIED: "Replied", WON: "Won", NOT_INTERESTED: "Not interested", FINISHED: "No reply" };

const DAY = 86_400_000;
const LAGOS_OFFSET = 3_600_000; // West Africa Time, UTC+1, no daylight saving.

export function startOfLagosDay(date: Date): Date {
  return new Date(Math.floor((date.getTime() + LAGOS_OFFSET) / DAY) * DAY - LAGOS_OFFSET);
}

/** When the step after one finished on `doneAt` (or the first step of a lead added on `doneAt`) is due. */
export function nextDueAt(step: number, doneAt: Date): Date {
  return new Date(startOfLagosDay(doneAt).getTime() + leadStepGapDays[step] * DAY);
}

export type LeadChannels = { email: boolean; whatsapp: boolean };

export function leadChannels(lead: { email: string | null; phone: string | null }): LeadChannels {
  return { email: Boolean(lead.email), whatsapp: Boolean(lead.phone) };
}

export function leadChannelLabel(lead: { email: string | null; phone: string | null }): string {
  return [lead.email && "Email", lead.phone && "WhatsApp"].filter(Boolean).join(" · ");
}

/** A step is done once it has gone out on every channel the lead has. */
export function isStepDone(message: { emailSentAt: Date | null; whatsappSentAt: Date | null }, channels: LeadChannels): boolean {
  return (!channels.email || message.emailSentAt !== null) && (!channels.whatsapp || message.whatsappSentAt !== null);
}

/** Digits for wa.me: local Nigerian numbers (080…) get the 234 country code. */
export function whatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) {
    return `234${digits.slice(1)}`;
  }
  return digits.replace(/^00/, "");
}

export function whatsappLink(phone: string, text: string): string {
  return `https://wa.me/${whatsappNumber(phone)}?text=${encodeURIComponent(text)}`;
}

export function dueText(dueAt: Date, now: Date): { text: string; late: boolean } {
  const days = Math.round((startOfLagosDay(now).getTime() - startOfLagosDay(dueAt).getTime()) / DAY);
  if (days < 0) {
    return { text: days === -1 ? "Due tomorrow" : `Due in ${-days} days`, late: false };
  }
  return { text: days === 0 ? "Due today" : days === 1 ? "1 day late" : `${days} days late`, late: days > 0 };
}
