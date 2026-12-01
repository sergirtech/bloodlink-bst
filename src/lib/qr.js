// Format del QR del donant (JSON «bst.checkin» v1). Sense dependències: es pot provar amb Node.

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

/** Llegeix i valida el text d'un QR escanejat. Llança un error si no és un QR del BST. */
export function parseQr(text) {
  let data
  try { data = JSON.parse(text) } catch { throw new Error('El QR no conté un JSON vàlid') }
  if (data?.type !== 'bst.checkin' || !data.donor_id || !data.token) throw new Error('Aquest QR no és un codi de donant del BST')
  return data
}
