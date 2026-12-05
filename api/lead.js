/**
 * Vercel Serverless Function — /api/lead
 * Recibe el lead del checkout y lo guarda en el CRM de 5D (firmado con HMAC) y/o en una
 * hoja de Google Sheets de respaldo. Basta con que uno de los dos destinos esté configurado.
 *
 * Variables de entorno (Vercel → Settings → Environment Variables):
 *   LEADS_WEBHOOK_SECRET  = mismo secreto que el CRM (activa el envío al CRM)
 *   SHEETS_WEBHOOK_URL    = URL /exec de la app web de Apps Script (activa el respaldo en Sheets;
 *                           ver docs/sheets-leads.gs). Tratarla como secreto.
 *   CRM_WEBHOOK_URL       = URL del webhook del CRM
 *                           (por defecto https://crm.5dagency.pro/api/webhooks/leads)
 *
 * El secreto nunca llega al navegador: la firma se calcula aquí, en el servidor.
 */

import crypto from "node:crypto";

const CRM_WEBHOOK_URL =
  process.env.CRM_WEBHOOK_URL || "https://crm.5dagency.pro/api/webhooks/leads/";
const SECRET = process.env.LEADS_WEBHOOK_SECRET;
const SHEETS_URL = process.env.SHEETS_WEBHOOK_URL;

// Solo se reenvían los campos que el webhook del CRM acepta.
const ALLOWED_FIELDS = [
  "first_name", "last_name", "email", "phone",
  "source_channel", "event_id",
  "consent_given", "consent_at", "consent_source",
  "property", "city", "check_in", "check_out", "nights",
  "adults", "children", "infants", "estimated_value",
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "fbclid", "fbc", "fbp", "metadata",
];

function pickFields(body) {
  const out = {};
  for (const key of ALLOWED_FIELDS) {
    const value = body[key];
    if (value !== undefined && value !== null && value !== "") out[key] = value;
  }
  return out;
}

// Misma regla que src/utils/helpers.js: E.164, +57 para celulares colombianos sin indicativo.
// Sin esto, "300 123 4567" no se une con el chat de WhatsApp de la misma persona en el CRM.
function normalizePhone(raw) {
  const s = String(raw || "").trim();
  let digits = s.replace(/\D/g, "");
  if (!digits) return "";
  if (!s.startsWith("+") && digits.startsWith("00")) digits = digits.slice(2);
  else if (!s.startsWith("+") && digits.length === 10 && digits.startsWith("3")) digits = "57" + digits;
  return digits.length >= 8 && digits.length <= 15 ? "+" + digits : "";
}

async function sendToCrm(raw) {
  const signature = crypto.createHmac("sha256", SECRET).update(raw).digest("hex");
  const response = await fetch(CRM_WEBHOOK_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-webhook-signature": `sha256=${signature}` },
    body: raw,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`CRM respondió ${response.status}`);
}

async function sendToSheets(raw) {
  // Apps Script responde 200 incluso cuando falla: se exige { ok: true } en el cuerpo.
  const response = await fetch(SHEETS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: raw,
    signal: AbortSignal.timeout(8000),
  });
  const result = await response.json().catch(() => null);
  if (!result?.ok) throw new Error(`Sheets respondió ${response.status}`);
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Método no permitido" });
  }
  if (!SECRET && !SHEETS_URL) {
    // La web sigue funcionando: el lead se envía por WhatsApp igual.
    return res.status(503).json({ error: "Captura de leads no configurada" });
  }

  // Vercel suele entregar el JSON ya parseado; se cubren string y Buffer por si cambia el runtime.
  let body = req.body;
  if (Buffer.isBuffer(body)) body = body.toString("utf8");
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return res.status(400).json({ error: "Cuerpo inválido" });
  }

  const payload = pickFields(body);
  payload.source_channel = "web";
  if (payload.phone) payload.phone = normalizePhone(payload.phone);

  if (!payload.first_name || !payload.phone) {
    return res.status(400).json({ error: "Faltan nombre o teléfono" });
  }

  const raw = JSON.stringify(payload);
  const targets = [];
  if (SECRET) targets.push(["crm", sendToCrm(raw)]);
  if (SHEETS_URL) targets.push(["sheets", sendToSheets(raw)]);

  const results = await Promise.allSettled(targets.map(([, job]) => job));
  const saved = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") saved.push(targets[i][0]);
    else console.error("[lead]", targets[i][0], r.reason?.message || "error");
  });

  if (!saved.length) return res.status(502).json({ forwarded: false });
  return res.status(202).json({ forwarded: true, saved });
}
