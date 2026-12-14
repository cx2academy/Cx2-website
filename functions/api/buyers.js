// Cloudflare Pages Function: POST /api/buyers
// Called by site/buyers.html before the form is emailed to Cx2. It:
//   1. checks the email is real: not a throwaway domain, and the domain has a mail server (MX record)
//   2. checks the phone is real: US format always; with Twilio keys set, also the carrier line type,
//      rejecting app / burner numbers (Google Voice, TextNow and similar report as "nonFixedVoip")
//   3. adds the buyer to Brevo, if Brevo keys are set (double opt-in email when they ticked the email box)
//
// Settings (Cloudflare dashboard > Pages project > Settings > Variables and secrets). All optional:
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN   carrier line-type check, about $0.008 a lookup
//   BREVO_API_KEY                           add buyers to Brevo
//   BREVO_LIST_ID                           list for buyers who ticked "email me deals"
//   BREVO_DOI_TEMPLATE_ID                   Brevo double opt-in template id
//   BREVO_NO_EMAIL_LIST_ID                  list for buyers who did not tick the email box (never emailed)
// Without them the checks fall back to what needs no account (format, throwaway list, MX record).

const BLOCKED_LINE_TYPES = {
  nonFixedVoip: "That number is an app or internet number (like Google Voice or TextNow). Please use your own cell.",
  tollFree: "Please use your own cell, not a toll-free number.",
  premium: "That number can't be used. Please use your own cell.",
  sharedCost: "That number can't be used. Please use your own cell.",
  uan: "That number can't be used. Please use your own cell.",
  voicemail: "That number only goes to voicemail. Please use your own cell.",
  pager: "That number is a pager. Please use your own cell.",
  personal: "That number can't be used. Please use your own cell.",
};

const DISPOSABLE_FALLBACK = ["mailinator.com", "guerrillamail.com", "sharklasers.com", "10minutemail.com",
  "temp-mail.org", "tempmail.com", "yopmail.com", "trashmail.com", "getnada.com", "maildrop.cc",
  "dispostable.com", "throwawaymail.com", "fakeinbox.com", "emailondeck.com", "burnermail.io", "1secmail.com",
  "mail.tm", "mail.gw", "dropmail.me", "discard.email", "tempail.com", "mohmal.com"];
const DISPOSABLE_URL = "https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf";
const TOLL_FREE = ["800", "833", "844", "855", "866", "877", "888", "900"];

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const fail = (field, message) => json({ ok: false, field, message }, 200);

function phoneProblem(e164) {
  const d = (e164 || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  if (d.length !== 10) return "Enter a 10-digit US phone number.";
  const a = d.slice(0, 3), x = d.slice(3, 6);
  if (/^[01]/.test(a) || /^[01]/.test(x) || /11$/.test(a) || /11$/.test(x)) return "That isn't a real US phone number. Please check it.";
  if (TOLL_FREE.includes(a)) return "Please use your own cell, not a toll-free number.";
  if (x === "555" && d.slice(6).startsWith("01")) return "That's a placeholder number. Please enter your real cell.";
  if (/^(\d)\1+$/.test(d)) return "That doesn't look like a real number. Please check it.";
  return "";
}

async function disposableDomains() {
  try {
    const r = await fetch(DISPOSABLE_URL, { cf: { cacheTtl: 86400, cacheEverything: true } });
    if (r.ok) return new Set((await r.text()).split("\n").map(s => s.trim()).filter(Boolean));
  } catch (_) { /* fall back to the short built-in list */ }
  return new Set(DISPOSABLE_FALLBACK);
}

async function hasMailServer(domain) {
  try {
    const r = await fetch("https://cloudflare-dns.com/dns-query?type=MX&name=" + encodeURIComponent(domain),
      { headers: { Accept: "application/dns-json" } });
    if (!r.ok) return null;                       // DNS lookup itself failed: don't block the buyer
    const j = await r.json();
    if (j.Status === 3) return false;             // domain does not exist
    return (j.Answer || []).some(a => a.type === 15 && !/^0\s+\.$/.test(a.data));  // ignore "null MX" (no mail)
  } catch (_) { return null; }
}

async function lineType(env, e164) {
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN) return null;
  try {
    const r = await fetch("https://lookups.twilio.com/v2/PhoneNumbers/" + encodeURIComponent(e164) + "?Fields=line_type_intelligence",
      { headers: { Authorization: "Basic " + btoa(env.TWILIO_ACCOUNT_SID + ":" + env.TWILIO_AUTH_TOKEN) } });
    if (!r.ok) return null;
    const j = await r.json();
    if (j.valid === false) return { type: "invalid" };
    const lti = j.line_type_intelligence || {};
    return { type: lti.type || "unknown", carrier: lti.carrier_name || "" };
  } catch (_) { return null; }
}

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
  if (b.name.split(/\s+/).length < 2) return fail("name", "Please enter your first and last name.");

  // phone: format first, then carrier line type when Twilio is set up
  const pp = phoneProblem(b.phone);
  if (pp) return fail("phone", pp);
  const checks = {};
  const [lt, disposable, mx] = await Promise.all([
    lineType(env, b.phone), disposableDomains(), hasMailServer(b.email.split("@")[1] || "")]);
  if (lt) {
    if (lt.type === "invalid") return fail("phone", "That number isn't in service. Please check it.");
    if (BLOCKED_LINE_TYPES[lt.type]) return fail("phone", BLOCKED_LINE_TYPES[lt.type]);
    checks.phone = lt.type + (lt.carrier ? " (" + lt.carrier + ")" : "");
  } else checks.phone = "format only (carrier check not set up)";

  // email: syntax, throwaway domains, and a real mail server for the domain
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(b.email)) return fail("email", "Enter a full email address, like you@company.com.");
  const domain = b.email.split("@")[1];
  if (disposable.has(domain)) return fail("email", "Temporary email addresses can't be used. Please use the email you check.");
  if (mx === false) return fail("email", "That email domain can't receive mail. Please check the spelling.");
  checks.email = mx ? "mail server found" : "format only (DNS check failed)";

  checks.crm = await addToBrevo(env, b);
  return json({ ok: true, checks });
}
