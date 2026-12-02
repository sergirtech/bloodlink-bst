// Banc de proves de la interfície: les pantalles reals de l'app amb dades i API simulades
// (sense Supabase ni comptes). El fa servir tests/ui.mjs amb Chrome.
import React, { useState } from 'react'
import ReactDOM from 'react-dom/client'
import '../../src/styles.css'
import Donate from '../../src/screens/Donate.jsx'
import Booking from '../../src/screens/Booking.jsx'
import Confirmation from '../../src/screens/Confirmation.jsx'
import History from '../../src/screens/History.jsx'
import Home from '../../src/screens/Home.jsx'
import Community from '../../src/screens/Community.jsx'
import Profile from '../../src/screens/Profile.jsx'
import Impact from '../../src/screens/Impact.jsx'

const donor = {
  id: 'BST-10001', fullName: 'Laia Rovira Puig', bloodGroup: '0-', birthDate: '2000-05-01', email: 'laia@exemple.cat',
  phone: '600 11 22 33', municipality: 'Barcelona', district: 'Les Corts', postalCode: '08028', zone: 'Barcelona - Barcelonès',
  referenceCenterCode: 'BST-HCB', qrToken: '3f6c1e2a-9b7d-4c1e-8f2a-5d6e7f8a9b0c',
}
const booked = []
const api = {
  slotUsage: async () => ({}),
  bookAppointment: async ({ typeId, pointCode, start, contact, record }) => {
    const id = `CITA-${start.getFullYear()}-123456`
    window.__record = JSON.parse(JSON.stringify(record).replaceAll('PENDING-ID', id))
    const a = { id, donorId: donor.id, donorName: contact.name, phone: contact.phone, email: contact.email, typeId, pointCode,
      start: start.toISOString(), status: 'scheduled', record: window.__record, createdAt: new Date().toISOString(), checkinToken: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d' }
    booked.push(a)
    return a
  },
  cancelAppointment: async () => {},
}
const SCREENS = { donate: Donate, booking: Booking, confirm: Confirmation, history: History, home: Home, community: Community, profile: Profile, impact: Impact }

function Harness() {
  const [screen, setScreen] = useState(new URLSearchParams(location.search).get('s') || 'donate')
  const [state, setState] = useState({
    donor, typeId: 'whole_blood', pointCode: 'BST-HCB', appointment: null, appointments: [], posts: [{ id: 1, author: 'Oriol Mas', place: 'Hospital Clínic', zone: 'Barcelona - Barcelonès', centerCode: 'BST-HCB', text: 'Molt bé!', ratings: { time: 4, satisfaction: 5, again: 5 }, minutesAgo: 30 }],
    donations: [
      { id: 'DON-2026-0601001', donorId: donor.id, type: 'whole_blood', date: '2026-06-01T09:00:00Z', volume: 450, center: 'BST-HCB', appointmentId: 'CITA-2026-100001' },
      { id: 'DON-2025-1101002', donorId: donor.id, type: 'plasma', date: '2025-11-01T09:00:00Z', volume: 600, center: 'BST-TRU', appointmentId: null },
    ],
  })
  const [toast, setToast] = useState(null)
  const update = (p) => setState((s) => ({ ...s, ...p }))
  const notify = (m) => { setToast(m); window.__toasts = [...(window.__toasts || []), m] }
  const Screen = SCREENS[screen]
  window.__screen = screen
  return (
    <main className="stage">
      <div className="phone">
        <div className="phone-screen">
          <div className="screen-body" key={screen}>
            <Screen state={state} donor={donor} api={api} update={update} go={setScreen} notify={notify}
              refresh={async () => update({ appointments: booked })} />
          </div>
          {toast && <div className="toast">{toast}</div>}
        </div>
      </div>
    </main>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(<Harness />)
