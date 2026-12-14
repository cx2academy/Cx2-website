// Cloudflare Pages Function: POST /api/buyers
// Called by site/buyers.html before the form is emailed to Cx2. It adds the buyer to Brevo
// (a double opt-in email when they ticked "email me deals"). Without the Brevo settings it does nothing,
// and the form still emails every signup through Web3Forms.
//
// Settings (Cloudflare dashboard > Pages project > Settings > Variables and secrets). All optional:
//   BREVO_API_KEY                           add buyers to Brevo
//   BREVO_LIST_ID                           list for buyers who ticked "email me deals"
//   BREVO_DOI_TEMPLATE_ID                   Brevo double opt-in template id
//   BREVO_NO_EMAIL_LIST_ID                  list for buyers who did not tick the email box (never emailed)

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
async function addToBrevo(env, b) {
  if (!env.BREVO_API_KEY) return "not set up";
  const [first, ...rest] = b.name.split(/\s+/);
  const list = v => (Array.isArray(v) ? v : []).join("; ");
  const attributes = {
    FIRSTNAME: first, LASTNAME: rest.join(" "), SMS: b.phone, COMPANY: b.company || "",
    AREAS: list(b.areas), ZIPS: b.zips || "", PRICE_MIN: b.price_min || "", PRICE_MAX: b.price_max || "",
    PROPERTY_TYPES: list(b.types), REHAB: list(b.rehab), STRATEGY: list(b.strategy),
    CLOSE_SPEED: b.close || "", FUNDING: b.funding || "", PURCHASES_12MO: b.purchases || "",
    SMS_CONSENT: b.sms_consent ? "yes" : "no", CONSENT_AT: b.consent_at || "", BUYER_STATUS: "New - call within 48h",
  };
  const headers = { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json", Accept: "application/json" };
  try {
    if (b.email_consent && env.BREVO_LIST_ID && env.BREVO_DOI_TEMPLATE_ID) {
      const r = await fetch("https://api.brevo.com/v3/contacts/doubleOptinConfirmation", { method: "POST", headers,
        body: JSON.stringify({ email: b.email, attributes, includeListIds: [Number(env.BREVO_LIST_ID)],
          templateId: Number(env.BREVO_DOI_TEMPLATE_ID), redirectionUrl: new URL("/buyers.html?confirmed=1", b.page_url).href }) });
      return r.ok ? "confirmation email sent" : "Brevo error " + r.status + ": " + (await r.text()).slice(0, 200);
    }
    const listIds = env.BREVO_NO_EMAIL_LIST_ID ? [Number(env.BREVO_NO_EMAIL_LIST_ID)] : [];
    const r = await fetch("https://api.brevo.com/v3/contacts", { method: "POST", headers,
      body: JSON.stringify({ email: b.email, attributes, listIds, updateEnabled: true, emailBlacklisted: !b.email_consent }) });
    return r.ok ? "added (no email consent)" : "Brevo error " + r.status + ": " + (await r.text()).slice(0, 200);
  } catch (e) { return "Brevo unreachable"; }
}

export async function onRequestPost({ request, env }) {
  let b;
  try { b = await request.json(); } catch (_) { return json({ ok: false, message: "Bad request." }, 400); }
  if (!b || typeof b.name !== "string" || typeof b.email !== "string" || typeof b.phone !== "string")
    return json({ ok: false, message: "Bad request." }, 400);
  b.name = b.name.trim().slice(0, 120); b.email = b.email.trim().toLowerCase().slice(0, 200);
  const checks = {};
  checks.crm = await addToBrevo(env, b);
  return json({ ok: true, checks });
}
