import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

// Mapa real (OpenStreetMap) amb els punts de donació, la ubicació del donant i el punt triat.
const CATALUNYA = [[40.52, 0.16], [42.86, 3.33]]
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

function pinIcon(p, on) {
  const label = p.kind === 'hospital' ? 'H' : ''
  return L.divIcon({
    className: '',
    html: `<span class="lf-pin ${p.kind} ${on ? 'on' : ''}">${label}</span>${on ? `<span class="lf-tag">${esc(p.name)}</span>` : ''}`,
    iconSize: on ? [30, 30] : [20, 20],
    iconAnchor: on ? [15, 15] : [10, 10],
  })
}
const meIcon = L.divIcon({ className: '', html: '<span class="lf-me"></span>', iconSize: [16, 16], iconAnchor: [8, 8] })

export default function MapView({ points, selected, me, origin, onSelect, fitKey, height = 260 }) {
  const el = useRef(null)
  const map = useRef(null)
  const layer = useRef(null)

  useEffect(() => {
    const m = L.map(el.current, { zoomSnap: 0.5, attributionControl: true, scrollWheelZoom: false })
    m.fitBounds(CATALUNYA)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m)
    m.attributionControl.setPrefix(false)
    layer.current = L.layerGroup().addTo(m)
    map.current = m
    // El mapa es crea dins d'un contenidor que pot canviar de mida en obrir la pantalla
    const t = setTimeout(() => m.invalidateSize(), 150)
    return () => { clearTimeout(t); m.remove(); map.current = null }
  }, [])

  // Marcadors
  useEffect(() => {
    const g = layer.current
    if (!g) return
    g.clearLayers()
    for (const p of points) {
      if (p.lat == null) continue
      const on = p.code === selected
      L.marker([p.lat, p.lng], { icon: pinIcon(p, on), zIndexOffset: on ? 1000 : p.kind === 'hospital' ? 100 : 0, title: p.name, keyboard: true })
        .on('click', () => onSelect(p.code))
        .addTo(g)
    }
    if (me) L.marker([me.lat, me.lng], { icon: meIcon, interactive: false, zIndexOffset: 2000 }).addTo(g)
  }, [points, selected, me]) // eslint-disable-line react-hooks/exhaustive-deps

  // Encaixa el mapa: origen + punts més propers
  useEffect(() => {
    const m = map.current
    if (!m) return
    const near = points.filter((p) => p.lat != null).slice(0, 4).map((p) => [p.lat, p.lng])
    const all = origin ? [[origin.lat, origin.lng], ...near] : near
    if (all.length >= 2) m.fitBounds(all, { padding: [28, 28], maxZoom: 15 })
    else if (all.length === 1) m.setView(all[0], 14)
    else m.fitBounds(CATALUNYA)
  }, [fitKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Centra el punt triat si queda fora de la vista
  useEffect(() => {
    const m = map.current
    const p = points.find((x) => x.code === selected)
    if (m && p?.lat != null && !m.getBounds().contains([p.lat, p.lng])) m.panTo([p.lat, p.lng])
  }, [selected]) // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className="lf-map" style={{ height }} role="region" aria-label="Mapa dels punts de donació" />
}
