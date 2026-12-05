/**
 * Respaldo de leads de innovarejm.com en Google Sheets.
 *
 * Instalación: crear una hoja de cálculo → Extensiones → Apps Script → pegar este archivo →
 * Implementar → Nueva implementación → Aplicación web (Ejecutar como: yo; Acceso: cualquier
 * usuario). Copiar la URL /exec en Vercel como SHEETS_WEBHOOK_URL y volver a desplegar.
 * La URL permite escribir filas: no publicarla. La hoja tiene datos personales: no compartirla
 * por enlace.
 */
const HOJA = "Leads";
const COLUMNAS = [
  "recibido", "first_name", "last_name", "phone", "email", "property", "city",
  "check_in", "check_out", "nights", "adults", "children", "infants", "estimated_value",
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "gclid", "landing", "lead_ref",
  "interes", "consent_at", "event_id",
];

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const d = JSON.parse(e.postData.contents);
    if (!d.first_name || !d.phone) return salida({ ok: false });
    lock.waitLock(8000);
    const libro = SpreadsheetApp.getActiveSpreadsheet();
    let hoja = libro.getSheetByName(HOJA);
    if (!hoja) {
      hoja = libro.insertSheet(HOJA);
      hoja.appendRow(COLUMNAS);
      hoja.setFrozenRows(1);
    }
    const m = d.metadata || {};
    const fuente = Object.assign({}, d, {
      recibido: new Date(), gclid: m.gclid, landing: m.landing, lead_ref: m.lead_ref, interes: m.interes,
    });
    hoja.appendRow(COLUMNAS.map(function (c) { return limpio(fuente[c]); }));
    return salida({ ok: true });
  } catch (err) {
    console.error(err);
    return salida({ ok: false });
  } finally {
    lock.releaseLock();
  }
}

// Evita que un texto enviado desde fuera se interprete como fórmula (y conserva el "+" del teléfono).
function limpio(v) {
  if (v === undefined || v === null) return "";
  if (v instanceof Date || typeof v === "number") return v;
  const s = String(v).slice(0, 500);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function salida(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
