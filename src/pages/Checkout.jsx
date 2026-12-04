import { useState, useEffect, useRef } from 'react';
import { Icon } from '../icons/Icon';
import { PropImage } from '../components/PropImage';
import { useAvailability, isRangeAvailable } from '../hooks/useAvailability';
import { findProperty, waLink } from '../data/properties';
import { formatCOP, nightsBetween, fmtFecha, calcSubtotal, huespedesTxt, toISODate, normalizePhone, leadRef } from '../utils/helpers';
import { periodoPara, minNochesPara } from '../data/temporada';
import { routeToUrl } from '../router';
import { track, trackLead, setUserData, getAttribution } from '../analytics';
import { NotFound } from './Privacy';

const DEFAULT_GUESTS = { adultos: 2, ninos: 0, bebes: 0 };
const telOk = (t) => !!normalizePhone(t);

/* Pregunta filtro: separa a quien está listo para apartar de quien solo compara precios.
   Se guarda en el CRM (metadata.interes) y llega en el mensaje de WhatsApp. */
const INTERES = [
  { k: "listo",      t: "Tengo fechas definidas y quiero apartar" },
  { k: "comparando", t: "Tengo fechas, estoy comparando opciones" },
  { k: "explorando", t: "Aún no tengo fechas, quiero conocer precios" },
];

function newEventId() {
  return window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
const emailOk = (e) => !e.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

function Panel({ n, t, children }) {
  return (
    <section style={{ background: "#fff", border: "1px solid var(--line)", borderRadius: 18, padding: 24 }}>
      <h2 style={{ fontSize: 19, fontWeight: 700, marginBottom: 18, display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ width: 30, height: 30, borderRadius: 99, background: "var(--ink)", color: "#fff", display: "grid", placeItems: "center", fontSize: 14, flexShrink: 0 }}>{n}</span>
        {t}
      </h2>
      {children}
    </section>
  );
}

function Field({ label, value, onChange, placeholder, full, error, ...inputProps }) {
  return (
    <label style={{ display: "block", gridColumn: full ? "1 / -1" : "auto" }}>
      <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--ink-2)", marginBottom: 6 }}>{label}</span>
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className="co-input"
        aria-invalid={!!error} {...inputProps}
        style={{ borderColor: error ? "#d05a5a" : undefined }} />
      {error && <span style={{ display: "block", fontSize: 12.5, color: "#b54848", marginTop: 5 }}>{error}</span>}
    </label>
  );
}

function MethodOption({ active, onClick, icon, title, desc, badge, disabled }) {
  return (
    <button onClick={disabled ? undefined : onClick} disabled={disabled} aria-disabled={disabled} style={{
      display: "flex", gap: 14, alignItems: "flex-start", textAlign: "left", padding: "16px 18px", borderRadius: 14,
      border: "1.6px solid " + (active ? "var(--blue)" : "var(--line-strong)"),
      background: active ? "rgba(43,168,224,.06)" : "#fff", transition: "all .2s var(--ease)", width: "100%",
      opacity: disabled ? .6 : 1, cursor: disabled ? "not-allowed" : "pointer",
    }}>
      <span style={{ width: 40, height: 40, borderRadius: 10, display: "grid", placeItems: "center", flexShrink: 0,
        background: active ? "var(--grad-brand)" : "var(--paper-2)", color: active ? "#fff" : "var(--ink-2)" }}>
        <Icon name={icon} size={20} />
      </span>
      <div style={{ flex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontWeight: 700, fontSize: 15.5 }}>{title}</span>
          {badge && (
            <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".04em", padding: "3px 9px", borderRadius: 99,
              background: disabled ? "var(--paper-2)" : "var(--cyan)", color: disabled ? "var(--muted)" : "#fff" }}>
              {badge}
            </span>
          )}
        </div>
        <p style={{ fontSize: 13.5, color: "var(--muted)", marginTop: 3 }}>{desc}</p>
      </div>
      <span style={{ width: 22, height: 22, borderRadius: 99, border: "2px solid " + (active ? "var(--blue)" : "var(--line-strong)"),
        display: "grid", placeItems: "center", flexShrink: 0, marginTop: 2 }}>
        {active && <span style={{ width: 11, height: 11, borderRadius: 99, background: "var(--blue)" }} />}
      </span>
    </button>
  );
}

function SumRow({ l, r }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
      <span style={{ color: "var(--muted)" }}>{l}</span>
      <span style={{ fontWeight: 600 }}>{r}</span>
    </div>
  );
}

function PriceRow({ l, r }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", color: "var(--ink-2)" }}>
      <span style={{ textDecoration: "underline", textDecorationColor: "var(--line-strong)" }}>{l}</span>
      <span>{r}</span>
    </div>
  );
}

/* Tarjeta para los casos en que no se puede reservar desde aquí */
function Notice({ icon = "cal", title, children, actions }) {
  return (
    <div style={{ maxWidth: 560, background: "#fff", border: "1px solid var(--line)", borderRadius: 22, padding: 36, boxShadow: "var(--sh-md)" }}>
      <span style={{ width: 56, height: 56, borderRadius: 99, background: "var(--paper-2)", color: "var(--blue)", display: "grid", placeItems: "center", marginBottom: 18 }}>
        <Icon name={icon} size={26} />
      </span>
      <h2 style={{ fontSize: 22, fontWeight: 700 }}>{title}</h2>
      <p style={{ color: "var(--muted)", marginTop: 8, fontSize: 15.5, lineHeight: 1.6 }}>{children}</p>
      <div style={{ display: "flex", gap: 12, marginTop: 24, flexWrap: "wrap" }}>{actions}</div>
    </div>
  );
}

function DoneCard({ p, navigate, waMsg }) {
  return (
    <div style={{ maxWidth: 560, background: "#fff", border: "1px solid var(--line)", borderRadius: 22, padding: 40, textAlign: "center", boxShadow: "var(--sh-md)" }}>
      <div style={{ width: 72, height: 72, borderRadius: 99, background: "#25D366", color: "#06371b", display: "grid", placeItems: "center", margin: "0 auto 22px" }}>
        <Icon name="wa" size={36} />
      </div>
      <h2 style={{ fontSize: 26, fontWeight: 700 }}>Solo falta enviar el mensaje</h2>
      <p style={{ color: "var(--muted)", marginTop: 10, fontSize: 15.5, lineHeight: 1.6 }}>
        Abrimos WhatsApp con tu solicitud para <strong>{p.nombre}</strong> ya escrita. Envíala y te confirmamos
        disponibilidad y forma de pago muy pronto. Si WhatsApp no se abrió, usa el botón de abajo.
      </p>
      <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 26, flexWrap: "wrap" }}>
        <a className="btn btn-wa" href={waLink(waMsg)} target="_blank" rel="noopener noreferrer">
          <Icon name="wa" size={18} /> Abrir WhatsApp
        </a>
        <button className="btn btn-line" onClick={() => navigate({ name: "home" })}>Volver al inicio</button>
      </div>
    </div>
  );
}

export function Checkout({ id, booking, navigate }) {
  const p = findProperty(id);
  const start = booking?.range?.start || null;
  const end = booking?.range?.end || null;
  const guests = booking?.guests || DEFAULT_GUESTS;
  const nights = nightsBetween(start, end);
  const totalG = guests.adultos + guests.ninos;

  const [done, setDone] = useState(false);
  const [form, setForm] = useState({ nombre: "", email: "", tel: "", interes: "", acepta: false });
  const [showErrors, setShowErrors] = useState(false);
  const sentRef = useRef(false);
  // Un id por visita: deduplica el Lead (píxel/CAPI) y da el código que ve la asesora.
  const [eventId] = useState(newEventId);
  const ref = leadRef(eventId);
  const { blockedRanges, loading: loadingAvail } = useAvailability(p?.id || null);

  const { subtotal, rows: priceRows } = calcSubtotal(start, end, p?.precio ?? 0, p?.precioFinde, p ? (d) => periodoPara(p.id, d) : undefined);
  const minNoches = p ? minNochesPara(p.id, start) : 1;
  // Sin precio fijo (finca): igual se capturan los datos y el lead llega al CRM; el valor lo cotiza la asesora.
  const quote = !p?.precio;
  const aseo = quote ? 0 : (p?.aseo || 0);
  const total = quote ? 0 : subtotal + aseo;

  useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, [done]);

  // Entrar al checkout es intención real de compra. Se registra una sola vez por visita.
  useEffect(() => {
    if (!p || !nights) return;
    track("initiate_checkout", {
      content_name: p.nombre,
      content_ids: [p.id],
      value: total,
      currency: "COP",
      nights,
      guests: totalG,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!p) return <NotFound navigate={navigate} />;

  const backToProperty = () => navigate({ name: "property", id: p.id, booking });
  const conflict = !loadingAvail && nights > 0 && !isRangeAvailable(start, end, blockedRanges);

  const errors = {
    nombre: !form.nombre.trim() && "Escribe tu nombre.",
    tel: !telOk(form.tel) && "Escribe un teléfono válido (con indicativo si no es de Colombia).",
    email: !emailOk(form.email) && "Revisa el correo.",
    interes: !form.interes && "Cuéntanos en qué punto está tu viaje.",
    acepta: !form.acepta && "Debes aceptar la política de datos para continuar.",
  };
  const valid = !Object.values(errors).some(Boolean);
  const err = (k) => (showErrors ? errors[k] || null : null);

  const sessionAttr = getAttribution();
  const sourceLine = sessionAttr.utm_source
    ? `\n• Origen: ${sessionAttr.utm_source}${sessionAttr.utm_campaign ? ` / ${sessionAttr.utm_campaign}` : ""}`
    : "";

  const interesTxt = INTERES.find(o => o.k === form.interes)?.t;
  const waMsg = `Hola INNOVARE JM 👋, quiero ${quote ? "cotizar" : "reservar"}:
• ${p.nombre} (${p.sector}, ${p.ciudad})
• ${fmtFecha(start)} → ${fmtFecha(end)} · ${nights} noche${nights > 1 ? "s" : ""}
• ${huespedesTxt(guests)}
• ${quote ? "Valor: a cotizar según el grupo" : `Total estimado web: ${formatCOP(total)}`}${interesTxt ? `\n• ${interesTxt}` : ""}

Mis datos:
• Nombre: ${form.nombre.trim()}
• Teléfono: ${form.tel.trim()}${form.email.trim() ? `\n• Correo: ${form.email.trim()}` : ""}${sourceLine}
• Código de solicitud: ${ref}`;

  function handleSend(e) {
    if (!valid) { e.preventDefault(); setShowErrors(true); return; }
    if (sentRef.current) { e.preventDefault(); return; }
    sentRef.current = true;

    const parts = form.nombre.trim().split(/\s+/);
    const firstName = parts[0] || "Prospecto";
    const lastName = parts.slice(1).join(" ") || "-";

    // Señal de conversión con datos de contacto (Meta hace el hash en el navegador).
    setUserData({ email: form.email, phone: form.tel, firstName, lastName });
    trackLead({
      value: total,
      currency: "COP",
      contentName: p.nombre,
      contentIds: [p.id],
      eventId,
      nights,
      guests: totalG,
      city: p.ciudad,
    });

    // Guardar el lead en el CRM. Si falla, WhatsApp igual se abre.
    const attr = getAttribution();
    const payload = {
      first_name: firstName,
      last_name: lastName,
      email: form.email.trim() || undefined,
      phone: normalizePhone(form.tel),
      source_channel: "web",
      event_id: eventId,
      consent_given: true,
      consent_at: new Date().toISOString(),
      consent_source: "web_checkout",
      property: p.nombre,
      city: p.ciudad,
      check_in: toISODate(start),
      check_out: toISODate(end),
      nights,
      adults: guests.adultos,
      children: guests.ninos,
      infants: guests.bebes,
      estimated_value: total || undefined,
      utm_source: attr.utm_source,
      utm_medium: attr.utm_medium,
      utm_campaign: attr.utm_campaign,
      utm_term: attr.utm_term,
      utm_content: attr.utm_content,
      fbclid: attr.fbclid,
      fbc: attr.fbc,
      fbp: attr.fbp,
      metadata: {
        property_id: p.id,
        page: window.location.href,
        landing: attr.landing || null,
        lead_ref: ref,
        interes: form.interes,
        precio_referencia: true,
        gclid: attr.gclid || null,
        gbraid: attr.gbraid || null,
        wbraid: attr.wbraid || null,
        gad_campaignid: attr.gad_campaignid || null,
      },
    };
    fetch("/api/lead", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});

    setDone(true);
  }

  // Casos en que no se puede reservar desde esta página (enlaces viejos, sin fechas, sin precio fijo)
  let blocker = null;
  if (quote && !nights) {
    blocker = (
      <Notice icon="wa" title="Este alojamiento se cotiza por WhatsApp"
        actions={<>
          <a className="btn btn-wa" target="_blank" rel="noopener noreferrer"
            href={waLink(`Hola INNOVARE JM, quiero cotizar "${p.nombre}" para ${huespedesTxt(guests)}${nights ? ` del ${fmtFecha(start)} al ${fmtFecha(end)}` : ""}.`)}>
            <Icon name="wa" size={18} /> Cotizar por WhatsApp
          </a>
          <button className="btn btn-line" onClick={backToProperty}>Ver el alojamiento</button>
        </>}>
        El precio de {p.nombre} depende del número de personas y de las fechas. Escríbenos y te enviamos la cotización.
      </Notice>
    );
  } else if (!nights) {
    blocker = (
      <Notice title="Elige tus fechas"
        actions={<button className="btn btn-primary" onClick={backToProperty}>Elegir fechas</button>}>
        Para continuar con la reserva necesitamos las fechas de llegada y salida.
      </Notice>
    );
  } else if (nights < minNoches) {
    blocker = (
      <Notice title={`Estadía mínima de ${minNoches} noches`}
        actions={<button className="btn btn-primary" onClick={backToProperty}>Cambiar fechas</button>}>
        Para llegadas del {fmtFecha(start)} la estadía mínima en {p.nombre} es de {minNoches} noches. Elige otra fecha de salida.
      </Notice>
    );
  } else if (conflict) {
    blocker = (
      <Notice title="Estas fechas ya no están disponibles"
        actions={<button className="btn btn-primary" onClick={() => navigate({ name: "property", id: p.id, booking: { range: { start: null, end: null }, guests } })}>Elegir otras fechas</button>}>
        Alguien reservó {p.nombre} del {fmtFecha(start)} al {fmtFecha(end)} o parte de esas noches. Elige otras fechas.
      </Notice>
    );
  }

  return (
    <main style={{ paddingTop: 78, minHeight: "100vh", background: "var(--paper)" }}>
      <div className="wrap" style={{ paddingTop: 28, paddingBottom: 90 }}>
        <button onClick={backToProperty} style={{ display: "inline-flex", alignItems: "center", gap: 7, fontSize: 14, color: "var(--ink-2)", fontWeight: 500, marginBottom: 22 }}>
          <Icon name="arrowL" size={16} /> Volver al alojamiento
        </button>

        <h1 style={{ fontSize: "clamp(28px,3.6vw,42px)", fontWeight: 700, marginBottom: 6 }}>
          {done ? "Tu solicitud está lista" : "Confirma y reserva"}
        </h1>
        <p style={{ color: "var(--muted)", marginBottom: 34, fontSize: 16 }}>
          {done ? "Envíala por WhatsApp para que la recibamos." : "Estás a un paso de tu escapada."}
        </p>

        {blocker ? blocker : done ? <DoneCard p={p} navigate={navigate} waMsg={waMsg} /> : (
          <div className="co-grid">
            <div style={{ display: "grid", gap: 22 }}>
              <Panel n="1" t="Tus datos">
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }} className="form-grid">
                  <Field label="Nombre completo" value={form.nombre} onChange={v => setForm({ ...form, nombre: v })} placeholder="Tu nombre" full
                    autoComplete="name" error={err("nombre")} />
                  <Field label="Teléfono / WhatsApp" value={form.tel} onChange={v => setForm({ ...form, tel: v })} placeholder="+57 300 000 0000"
                    type="tel" inputMode="tel" autoComplete="tel" error={err("tel")} />
                  <Field label="Correo (opcional)" value={form.email} onChange={v => setForm({ ...form, email: v })} placeholder="tucorreo@email.com"
                    type="email" inputMode="email" autoComplete="email" error={err("email")} />
                </div>
                <label style={{ display: "flex", gap: 10, alignItems: "flex-start", marginTop: 18, fontSize: 13.5, color: "var(--ink-2)", cursor: "pointer" }}>
                  <input type="checkbox" checked={form.acepta} onChange={e => setForm({ ...form, acepta: e.target.checked })}
                    style={{ width: 18, height: 18, marginTop: 1, accentColor: "var(--blue)", flexShrink: 0 }} />
                  <span>
                    Autorizo a INNOVARE JM a tratar mis datos para gestionar esta solicitud, según la{" "}
                    <a href={routeToUrl({ name: "privacy" })} target="_blank" rel="noopener noreferrer" style={{ color: "var(--blue)", textDecoration: "underline" }}>
                      política de tratamiento de datos
                    </a>.
                  </span>
                </label>
                {err("acepta") && <p style={{ fontSize: 12.5, color: "#b54848", marginTop: 6 }}>{err("acepta")}</p>}
              </Panel>

              <Panel n="2" t="¿En qué punto está tu viaje?">
                <div role="radiogroup" aria-label="¿En qué punto está tu viaje?" style={{ display: "grid", gap: 10 }}>
                  {INTERES.map(o => (
                    <label key={o.k} style={{ display: "flex", gap: 12, alignItems: "center", padding: "13px 15px", borderRadius: 12, cursor: "pointer",
                      border: "1.5px solid " + (form.interes === o.k ? "var(--blue)" : "var(--line-strong)"),
                      background: form.interes === o.k ? "rgba(43,168,224,.06)" : "#fff", fontSize: 14.5 }}>
                      <input type="radio" name="interes" value={o.k} checked={form.interes === o.k}
                        onChange={() => setForm({ ...form, interes: o.k })}
                        style={{ width: 18, height: 18, accentColor: "var(--blue)", flexShrink: 0 }} />
                      {o.t}
                    </label>
                  ))}
                </div>
                {err("interes") && <p style={{ fontSize: 12.5, color: "#b54848", marginTop: 8 }}>{err("interes")}</p>}
              </Panel>

              <Panel n="3" t="¿Cómo quieres continuar?">
                <div style={{ display: "grid", gap: 12 }}>
                  <MethodOption active icon="wa" title="Reservar por WhatsApp"
                    desc="Te confirmamos disponibilidad y coordinamos el pago contigo. Recomendado." badge="Más rápido" />
                  <MethodOption icon="shield" title="Pagar con tarjeta" desc="Pasarela de pago en línea." badge="Próximamente" disabled />
                </div>
              </Panel>

              <a className="btn btn-wa" style={{ justifyContent: "center", height: 56, fontSize: 16, opacity: valid ? 1 : .6 }}
                href={waLink(waMsg)} target="_blank" rel="noopener noreferrer"
                onClick={handleSend}>
                <Icon name="wa" size={20} /> Enviar solicitud por WhatsApp
              </a>
              {!valid && !showErrors && <p style={{ fontSize: 13, color: "var(--muted)", textAlign: "center", marginTop: -8 }}>Completa tus datos y acepta la política para continuar.</p>}
            </div>

            <aside>
              <div style={{ position: "sticky", top: 96, background: "#fff", border: "1px solid var(--line)", borderRadius: 22, padding: 22, boxShadow: "var(--sh-md)" }}>
                <div style={{ display: "flex", gap: 14, paddingBottom: 18, borderBottom: "1px solid var(--line)" }}>
                  <div style={{ width: 92, height: 80, borderRadius: 12, overflow: "hidden", position: "relative", flexShrink: 0 }}>
                    <PropImage src={p.galeria[0]} alt={p.nombre} sizes="92px" />
                  </div>
                  <div>
                    <h3 style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.2 }}>{p.nombre}</h3>
                    <p style={{ fontSize: 13.5, color: "var(--muted)", marginTop: 3 }}>{p.sector}, {p.ciudad}</p>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13, marginTop: 5 }}>
                      <Icon name="star" size={13} style={{ fill: "var(--ink)" }} /> {p.rating ? `${p.rating} · ${p.resenas} reseña${p.resenas === 1 ? "" : "s"}` : "Nuevo"}
                    </span>
                  </div>
                </div>
                <div style={{ paddingBlock: 18, borderBottom: "1px solid var(--line)", display: "grid", gap: 12 }}>
                  <SumRow l="Fechas" r={`${fmtFecha(start)} → ${fmtFecha(end)}`} />
                  <SumRow l="Huéspedes" r={huespedesTxt(guests)} />
                  <SumRow l="Noches" r={nights} />
                </div>
                {quote ? (
                  <p style={{ paddingTop: 18, fontSize: 14.5, color: "var(--ink-2)" }}>
                    El valor depende del número de personas y de los servicios adicionales. Te enviamos la cotización por WhatsApp.
                  </p>
                ) : (
                <div style={{ paddingTop: 18, display: "grid", gap: 11, fontSize: 14.5 }}>
                  {priceRows.map((r, i) => (
                    <PriceRow key={i} l={`${formatCOP(r.price)} × ${r.count} noche${r.count > 1 ? "s" : ""}${r.label ? ` (${r.label})` : ""}`} r={formatCOP(r.price * r.count)} />
                  ))}
                  {aseo > 0 && <PriceRow l="Tarifa de limpieza" r={formatCOP(aseo)} />}
                  <div style={{ borderTop: "1px solid var(--line)", paddingTop: 13, display: "flex", justifyContent: "space-between", fontWeight: 700, fontSize: 17 }}>
                    <span>Total estimado</span><span>{formatCOP(total)}</span>
                  </div>
                </div>
                )}
                <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 14, display: "flex", gap: 7, alignItems: "flex-start" }}>
                  <Icon name="shield" size={15} style={{ flexShrink: 0, marginTop: 1 }} /> Tarifa de referencia: tu asesora confirma el valor final y la disponibilidad por WhatsApp antes de cualquier pago.
                </p>
              </div>
            </aside>
          </div>
        )}
      </div>

      <style>{`
        .co-grid{ display:grid; grid-template-columns:1fr 400px; gap:48px; align-items:start; }
        .co-grid aside{ align-self:stretch; }
        .co-input{ width:100%; padding:13px 15px; border-radius:11px; border:1.4px solid var(--line-strong);
          font-size:15px; font-family:inherit; color:var(--ink); outline:none; background:#fff; transition:border-color .2s, box-shadow .2s; }
        .co-input:focus{ border-color:var(--blue) !important; box-shadow:0 0 0 3px rgba(43,168,224,.15); }
        @media (max-width:920px){ .co-grid{ grid-template-columns:1fr; } .co-grid aside > div{ position:static !important; } .co-grid aside{ order:-1; }
          .form-grid{ grid-template-columns:1fr !important; } }
      `}</style>
    </main>
  );
}
