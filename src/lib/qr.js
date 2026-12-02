// Format del QR del donant. Sense dependències: es pot provar amb Node.
//
// El QR és un ENLLAÇ al backoffice que porta el JSON «bst.checkin» v1 dins (en base64url, després del #):
//   https://…/bloodlink-bst/#/backoffice/scan?d=eyJ0eXBlIjoiYnN0LmNoZWNraW4iLC…
// - Amb la càmera del mòbil, el personal obre directament la validació al backoffice.
// - L'escàner del backoffice el llegeix igual (i també accepta el JSON pla dels QR antics).
// - Va després del #: el navegador no l'envia mai al servidor web.

const DEFAULT_BASE = 'https://sergirtech.github.io/bloodlink-bst/'

/** Contingut JSON del QR del donant. El personal el valida amb verify_qr. */
export function qrPayload(donor, appt) {
  const active = appt && ['scheduled', 'checked_in'].includes(appt.status)
  return {
    type: 'bst.checkin',
    v: 1,
    donor_id: donor.id,
    token: donor.qrToken,
    appointment_id: active ? appt.id : null,
    appointment_token: active ? appt.checkinToken : null,
  }
}

const utf8ToB64 = (s) => (typeof btoa === 'function'
  ? btoa(String.fromCharCode(...new TextEncoder().encode(s)))
  : Buffer.from(s, 'utf8').toString('base64'))
const b64ToUtf8 = (b) => (typeof atob === 'function'
  ? new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)))
  : Buffer.from(b, 'base64').toString('utf8'))
const toB64url = (s) => utf8ToB64(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromB64url = (s) => b64ToUtf8(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))

/** Adreça de l'app on s'executa (per generar l'enllaç del QR). */
export const appBase = () => (typeof location !== 'undefined' && location.origin !== 'null'
  ? location.origin + location.pathname
  : DEFAULT_BASE)

/** Text del QR: enllaç al backoffice amb el JSON. */
export function qrText(payload, base = appBase()) {
  return `${base}#/backoffice/scan?d=${toB64url(JSON.stringify(payload))}`
}

/** Llegeix i valida el text d'un QR escanejat (enllaç o JSON). Llança un error si no és un QR del BST. */
export function parseQr(text) {
  const raw = String(text || '').trim()
  let json = raw
  if (!raw.startsWith('{')) {
    const m = raw.match(/[#?&]d=([A-Za-z0-9_-]+)/)
    if (!m) throw new Error('Aquest QR no és un codi de donant del BST')
    try { json = fromB64url(m[1]) } catch { throw new Error('El QR no conté un JSON vàlid') }
  }
  let data
  try { data = JSON.parse(json) } catch { throw new Error('El QR no conté un JSON vàlid') }
  if (data?.type !== 'bst.checkin' || !data.donor_id || !data.token) throw new Error('Aquest QR no és un codi de donant del BST')
  return data
}
