import "server-only";
import { leadSteps, startOfLagosDay } from "@/lib/admin/leads";
import { db } from "@/lib/server/db";
import { isPushConfigured, notifyAdminsPush } from "@/lib/server/push";
import { getSettings } from "@/lib/server/settings";

/** Messages that should go out today or are late, oldest first. */
export function dueLeadMessages(now = new Date()) {
  return db().leadMessage.findMany({
    where: { completedAt: null, dueAt: { lte: now }, lead: { status: "ACTIVE" } },
    include: { lead: true },
    orderBy: [{ dueAt: "asc" }, { step: "asc" }],
  });
}

export function countDueLeadMessages(now = new Date()): Promise<number> {
  return db().leadMessage.count({ where: { completedAt: null, dueAt: { lte: now }, lead: { status: "ACTIVE" } } });
}

/**
 * Morning push listing the leads to message today. Part of the daily run; a second run the
 * same day stays quiet. Returns how many messages were due, or null when nothing was pushed.
 */
export async function remindDueLeads(now = new Date()): Promise<number | null> {
  if (!isPushConfigured()) {
    return null;
  }
  const today = startOfLagosDay(now);
  const due = await dueLeadMessages(now);
  if (due.length === 0 || due.every((message) => message.remindedAt && message.remindedAt >= today)) {
    return null;
  }

  const byStep = leadSteps
    .map((step, index) => ({ label: step.short, companies: due.filter((message) => message.step === index).map((message) => message.lead.company) }))
    .filter((group) => group.companies.length > 0)
    .map((group) => `${group.label}: ${group.companies.slice(0, 3).join(", ")}${group.companies.length > 3 ? ` +${group.companies.length - 3}` : ""}`);
  const settings = await getSettings();
  const base = (process.env.APP_URL || settings.website).replace(/\/+$/, "");

  await notifyAdminsPush({
    title: due.length === 1 ? `Message ${due[0].lead.company} today` : `${due.length} leads to message today`,
    body: byStep.join(" · "),
    url: `${base}/zeus/leads`,
  });
  await db().leadMessage.updateMany({ where: { id: { in: due.map((message) => message.id) } }, data: { remindedAt: now } });
  return due.length;
}
