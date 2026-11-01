"use client";

import { useActionState, useRef, useState } from "react";
import { createLead, generateLeadMessages, updateLead } from "@/app/zeus/actions/leads";
import type { FormState } from "@/app/zeus/actions/projects";
import { SparkleIcon } from "@/components/admin/icons";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { btnPrimary, btnSecondary, Card, cx, Field, inputClass, Notice } from "@/components/admin/ui";
import { leadStepGapDays, leadSteps } from "@/lib/admin/leads";
import { asEditorHtml, textToHtml } from "@/lib/rich-text";

export type LeadValues = { company: string; industry: string; about: string; contactName: string; email: string; phone: string; website: string; address: string; mapsUrl: string; notes: string };
export type StepValues = { subject: string; body: string; aiAssisted: boolean; sent: boolean };

const tones = ["Friendly", "Professional", "Concise"] as const;
/** An editor field that posts its HTML under `name` like any other input. */
function RichField({ id, name, label, value, onChange, disabled, minHeight }: { id: string; name: string; label: string; value: string; onChange: (html: string) => void; disabled?: boolean; minHeight?: string }) {
  return (
    <>
      <RichTextEditor id={id} label={label} value={value} onChange={onChange} disabled={disabled} minHeight={minHeight} />
      <input type="hidden" name={name} value={value} />
    </>
  );
}

const emptyStep: StepValues = { subject: "", body: "", aiAssisted: false, sent: false };

/** Day each step goes out when every message is sent on time. */
const stepDays = leadStepGapDays.map((_, index) => leadStepGapDays.slice(1, index + 1).reduce((sum, gap) => sum + gap, 0));

export function LeadForm({ leadId, values, steps: initialSteps, aiReady }: { leadId?: string; values: LeadValues; steps?: StepValues[]; aiReady: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [steps, setSteps] = useState<StepValues[]>(() => (initialSteps ?? leadSteps.map(() => emptyStep)).map((step) => ({ ...step, body: asEditorHtml(step.body) })));
  const [about, setAbout] = useState(() => asEditorHtml(values.about));
  const [notes, setNotes] = useState(() => asEditorHtml(values.notes));
  const [hasEmail, setHasEmail] = useState(Boolean(values.email));
  const [tone, setTone] = useState<(typeof tones)[number]>("Friendly");
  const [drafting, setDrafting] = useState(false);
  const [aiError, setAiError] = useState<string>();
  const [state, action, pending] = useActionState(leadId ? updateLead.bind(null, leadId) : createLead, {} as FormState);
  const anySent = steps.some((step) => step.sent);

  function setStep(index: number, patch: Partial<StepValues>) {
    setSteps((current) => current.map((step, i) => (i === index ? { ...step, ...patch } : step)));
  }

  async function draft() {
    const form = formRef.current;
    if (!form) {
      return;
    }
    const data = new FormData(form);
    const read = (key: string) => String(data.get(key) ?? "");
    setDrafting(true);
    setAiError(undefined);
    const result = await generateLeadMessages({
      company: read("company"),
      industry: read("industry"),
      about: read("about"),
      contactName: read("contactName"),
      website: read("website"),
      address: read("address"),
      notes: read("notes"),
      tone,
    });
    setDrafting(false);
    if (!result.ok) {
      setAiError(result.error);
      return;
    }
    // Messages already sent keep their text.
    setSteps((current) => current.map((step, i) => (step.sent ? step : { ...step, subject: result.messages[i].subject, body: textToHtml(result.messages[i].body), aiAssisted: true })));
  }

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-5">
      {state.error && <Notice tone="bad">{state.error}</Notice>}
      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-col gap-0.5">
          <h2 className="m-0 font-display text-lg font-semibold">Company</h2>
          <span className="text-[13px] text-muted">Copy what you can from their Google Maps listing. The more you add about what they do, the better the AI messages.</span>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-4">
          <Field label="Company" htmlFor="company" className="col-span-full"><input id="company" name="company" required defaultValue={values.company} className={inputClass} /></Field>
          <Field label="What they do" htmlFor="industry" hint="Their Google category"><input id="industry" name="industry" defaultValue={values.industry} className={inputClass} placeholder="e.g. Dental clinic" /></Field>
          <Field label="Contact person" htmlFor="contactName" hint="If you know who to address"><input id="contactName" name="contactName" defaultValue={values.contactName} className={inputClass} /></Field>
          <Field label="Email" htmlFor="email" hint="Gets the messages by email"><input id="email" name="email" type="email" defaultValue={values.email} onChange={(event) => setHasEmail(event.target.value.trim() !== "")} className={inputClass} /></Field>
          <Field label="Phone / WhatsApp" htmlFor="phone" hint="Gets the messages on WhatsApp"><input id="phone" name="phone" type="tel" defaultValue={values.phone} className={inputClass} placeholder="0803 123 4567" /></Field>
          <Field label="Website" htmlFor="website" hint="Leave empty if they have none"><input id="website" name="website" defaultValue={values.website} className={inputClass} placeholder="example.com" /></Field>
          <Field label="Address" htmlFor="address"><input id="address" name="address" defaultValue={values.address} className={inputClass} placeholder="e.g. Lekki Phase 1, Lagos" /></Field>
          <Field label="Google Maps link" htmlFor="mapsUrl" className="col-span-full"><input id="mapsUrl" name="mapsUrl" type="url" defaultValue={values.mapsUrl} className={inputClass} placeholder="https://maps.google.com/…" /></Field>
          <Field label="About the business" htmlFor="about" className="col-span-full" hint="From their listing, website or reviews: services, size, branches, how customers reach them."><RichField id="about" name="about" label="About the business" value={about} onChange={setAbout} minHeight="min-h-[96px]" /></Field>
          <Field label="What could we build for them?" htmlFor="notes" className="col-span-full" hint="Your angle, e.g. “no website, takes bookings by phone” or “slow site, no online ordering”. Only you see this."><RichField id="notes" name="notes" label="What could we build for them?" value={notes} onChange={setNotes} minHeight="min-h-[96px]" /></Field>
        </div>
      </Card>

      <Card className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="m-0 font-display text-lg font-semibold">Messages</h2>
            <span className="text-[13px] text-muted">Sent by email and/or WhatsApp, depending on what they have. The sequence stops if they reply. On WhatsApp, bold, italic and strikethrough carry over; headings become bold.</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="ai-tone" className="sr-only">Tone</label>
            <select id="ai-tone" value={tone} onChange={(event) => setTone(event.target.value as (typeof tones)[number])} className={cx(inputClass, "w-auto")}>
              {tones.map((item) => <option key={item}>{item}</option>)}
            </select>
            <button type="button" onClick={draft} disabled={drafting || !aiReady} className={btnSecondary}>
              <SparkleIcon size={16} className="text-link" />
              {drafting ? "Writing…" : steps.some((step) => step.body) ? "Rewrite with AI" : "Write with AI"}
            </button>
          </div>
        </div>
        {!aiReady && <Notice tone="warn">AI drafting isn’t set up yet (OPENAI_API_KEY is empty). Write the messages yourself.</Notice>}
        {aiError && <Notice tone="bad">{aiError}</Notice>}
        {anySent && <Notice tone="info">Messages already sent can’t be changed.</Notice>}

        <ol className="m-0 flex list-none flex-col gap-4 p-0">
          {leadSteps.map((meta, index) => {
            const step = steps[index];
            return (
              <li key={meta.name} className={cx("flex flex-col gap-2.5 rounded-lg border border-line p-4", step.sent && "bg-surface")}>
                <span className="flex flex-wrap items-baseline justify-between gap-2">
                  <strong className="text-sm">{index + 1}. {meta.name}</strong>
                  <span className="text-xs text-muted">{step.sent ? "Sent" : index === 0 ? "The morning after you add the lead" : `Day ${stepDays[index]}`}{step.aiAssisted && !step.sent ? " · AI draft, check it" : ""}</span>
                </span>
                {hasEmail && (
                  <input name={`subject${index}`} aria-label={`${meta.name}: email subject`} placeholder="Email subject" value={step.subject} readOnly={step.sent} onChange={(event) => setStep(index, { subject: event.target.value })} className={inputClass} />
                )}
                {!hasEmail && <input type="hidden" name={`subject${index}`} value={step.subject} />}
                <RichField id={`body${index}`} name={`body${index}`} label={`${meta.name}: message`} value={step.body} disabled={step.sent} onChange={(html) => setStep(index, { body: html })} minHeight={index === 0 ? "min-h-[220px]" : "min-h-[150px]"} />
                <input type="hidden" name={`ai${index}`} value={step.aiAssisted ? "1" : ""} />
              </li>
            );
          })}
        </ol>
      </Card>

      <div className="flex justify-end">
        <button type="submit" disabled={pending} className={cx(btnPrimary, "min-h-11")}>{pending ? "Saving…" : leadId ? "Save changes" : "Add lead"}</button>
      </div>
    </form>
  );
}
