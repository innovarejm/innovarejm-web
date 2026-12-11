/* Analytics for GA4 (optional), Google Ads (optional) and the INNOVARE JM Meta Pixel. */
import { normalizePhone } from "./utils/helpers";

const GA_ID = import.meta.env.VITE_GA_ID || "G-V98GH9N1H4";
const META_PIXEL_ID = import.meta.env.VITE_META_PIXEL_ID || "1070478956041972";
/* Google Ads, cuenta 154-309-3284: ID de etiqueta y conversión "Lead de la web". Son valores públicos. */
const GADS_ID = import.meta.env.VITE_GADS_ID || "AW-18538889392";
const GADS_LEAD_LABEL = import.meta.env.VITE_GADS_LEAD_LABEL || "DKwxCK7Du8UdELCBhIhF";
/* Conversión de contacto (categoría Contacto), creada el 2026-12-11: clic a WhatsApp o a llamar. */
const GADS_WA_LABEL = import.meta.env.VITE_GADS_WA_LABEL || "9sz1CKuMxcodELCBhIhF";

const ATTR_KEY = "innovare_attribution";
const ATTR_TTL_MS = 90 * 24 * 60 * 60 * 1000; // ventana máxima de clic de Google Ads
const ATTR_FIELDS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gad_campaignid", "gclid", "gbraid", "wbraid", "fbclid"];

let analyticsInitialized = false;

function readStored() {
  try {
    const stored = JSON.parse(localStorage.getItem(ATTR_KEY) || "{}");
    return stored.ts && Date.now() - stored.ts < ATTR_TTL_MS ? stored : {};
  } catch {
    return {};
  }
}

function readCookie(name) {
  const match = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)"));
  return match ? decodeURIComponent(match[1]) : null;
}

/* Atribución "último clic de campaña": una visita con UTM o ID de clic reemplaza la anterior;
   una visita directa la conserva. Dura 90 días: el lead que vuelve otro día mantiene el origen. */
export function captureAttribution() {
  try {
    const params = new URLSearchParams(window.location.search);
    const incoming = {};
    for (const key of ATTR_FIELDS) {
      const value = params.get(key);
      if (value) incoming[key] = value;
    }
    if (Object.keys(incoming).length === 0 && readStored().ts) return;
    // Clic de Google con etiquetado automático y sin UTM: dejar el origen explícito.
    if (!incoming.utm_source && (incoming.gclid || incoming.gbraid || incoming.wbraid)) {
      incoming.utm_source = "google";
      incoming.utm_medium = "cpc";
    }
    // Página de entrada (ej. /temporada): dice qué landing trajo el lead.
    localStorage.setItem(ATTR_KEY, JSON.stringify({ ...incoming, landing: window.location.pathname, ts: Date.now() }));
  } catch {
    // El almacenamiento puede fallar en modo privado; no bloquear la página.
  }
}

/* Devuelve la atribución guardada + cookies _fbp/_fbc del píxel. */
export function getAttribution() {
  const stored = readStored();
  const fbp = readCookie("_fbp");
  const fbc = readCookie("_fbc") || (stored.fbclid ? `fb.1.${stored.ts}.${stored.fbclid}` : null);
  return { ...stored, fbp, fbc };
}

/* Advanced matching: mejora el match rate de Meta y el user_data de GA4.
   El píxel del navegador cifra em/ph/fn/ln automáticamente. */
export function setUserData({ email, phone, firstName, lastName } = {}) {
  const e164 = normalizePhone(phone || "");
  const digits = e164.replace(/\D/g, "");
  const data = {};
  if (email) data.em = email.trim().toLowerCase();
  if (digits) data.ph = digits;
  if (firstName) data.fn = firstName.trim().toLowerCase();
  if (lastName) data.ln = lastName.trim().toLowerCase();
  if (Object.keys(data).length === 0) return;
  data.country = "co";

  if (window.fbq) window.fbq("init", META_PIXEL_ID, data);

  if (window.gtag) {
    const userData = {};
    if (data.em) userData.email = data.em;
    if (data.ph) userData.phone_number = e164;
    if (Object.keys(userData).length) window.gtag("set", "user_data", userData);
  }
}

export function initAnalytics() {
  if (analyticsInitialized) return;
  analyticsInitialized = true;

  captureAttribution();

  // Meta Pixel works independently of GA4. PageView is sent by trackPageView()
  // so SPA route changes are counted once, including the initial route.
  if (META_PIXEL_ID && !window.fbq) {
    const fbq = function (...args) {
      if (fbq.callMethod) fbq.callMethod.apply(fbq, args);
      else fbq.queue.push(args);
    };
    fbq.queue = [];
    fbq.loaded = true;
    fbq.version = "2.0";
    window.fbq = fbq;
    window._fbq = fbq;
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(script);
    window.fbq("init", META_PIXEL_ID);
  }

  if (GA_ID && !window.gtag) {
    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
    document.head.appendChild(script);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() { window.dataLayer.push(arguments); };
    window.gtag("js", new Date());
    window.gtag("config", GA_ID, { send_page_view: false });
    if (GADS_ID) window.gtag("config", GADS_ID, { allow_enhanced_conversions: true });
  }

  // Capture WhatsApp outbound clicks even when GA4 is not configured.
  document.addEventListener("click", (event) => {
    // Llamada: misma conversión de contacto de Google Ads, evento propio en GA4/Meta.
    const tel = event.target.closest?.('a[href^="tel:"]');
    if (tel) {
      track("phone_click", { page_path: window.location.pathname });
      if (GADS_ID && GADS_WA_LABEL) window.gtag?.("event", "conversion", { send_to: `${GADS_ID}/${GADS_WA_LABEL}` });
      return;
    }
    const link = event.target.closest?.('a[href^="https://wa.me/"]');
    if (!link) return;
    // La solicitud del checkout ya cuenta como "Lead de la web" y trae su propio origen y código.
    const isCheckoutLead = link.href.includes(encodeURIComponent("Código de solicitud"));
    if (!isCheckoutLead) addSourceRef(link);
    track("whatsapp_click", {
      page_path: window.location.pathname,
      link_text: link.textContent.trim().slice(0, 60),
    });
    if (!isCheckoutLead && GADS_ID && GADS_WA_LABEL) {
      window.gtag?.("event", "conversion", { send_to: `${GADS_ID}/${GADS_WA_LABEL}` });
    }
  }, { capture: true });
}

/* Código corto de origen al final del mensaje de WhatsApp, para que la asesora sepa qué chats
   vienen de Google Ads (G-xxxxxx) o de Meta (M-xxxxxx). No se repite si el texto ya la tiene. */
function sourceRef() {
  const a = readStored();
  const id = a.gclid || a.gbraid || a.wbraid;
  if (id) return "G-" + id.slice(-6);
  if (a.fbclid) return "M-" + a.fbclid.slice(-6);
  if (a.utm_source) return a.utm_source.slice(0, 12);
  return null;
}

function addSourceRef(link) {
  try {
    const ref = sourceRef();
    if (!ref) return;
    const [base, query = ""] = link.href.split("?");
    const params = new URLSearchParams(query);
    const text = params.get("text") || "";
    if (text.includes("(Ref. web:")) return;
    // encodeURIComponent (no URLSearchParams.toString) para que los espacios no lleguen como "+".
    link.href = `${base}?text=${encodeURIComponent(`${text}\n\n(Ref. web: ${ref})`)}`;
  } catch {
    // Si algo falla, el enlace sigue funcionando sin la referencia.
  }
}

export function track(name, params = {}) {
  window.gtag?.("event", name, params);

  if (!window.fbq) return;
  if (name === "page_view") window.fbq("track", "PageView", params);
  else if (name === "whatsapp_click" || name === "phone_click") window.fbq("track", "Contact", params);
  else if (name === "view_content") window.fbq("track", "ViewContent", params);
  else if (name === "initiate_checkout") window.fbq("track", "InitiateCheckout", params);
  else window.fbq("trackCustom", name, params);
}

/* Lead real: se dispara cuando la persona envía la solicitud desde el checkout.
   eventId permite deduplicar con un futuro envío server-side (CAPI). */
export function trackLead({ value, currency = "COP", contentName, contentIds, eventId, ...rest } = {}) {
  const params = {
    value,
    currency,
    content_name: contentName,
    content_ids: contentIds,
    ...rest,
  };

  window.gtag?.("event", "generate_lead", params);

  if (GADS_ID && GADS_LEAD_LABEL) {
    window.gtag?.("event", "conversion", {
      send_to: `${GADS_ID}/${GADS_LEAD_LABEL}`,
      value,
      currency,
      transaction_id: eventId,
    });
  }

  if (window.fbq) {
    window.fbq("track", "Lead", params, eventId ? { eventID: eventId } : undefined);
  }
}

export function trackPageView() {
  track("page_view", {
    page_path: window.location.pathname + window.location.search,
    page_title: document.title,
  });
}
