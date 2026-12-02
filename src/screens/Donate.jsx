import { Suspense, lazy, useMemo, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { Button, Card, Chip } from '../components/ui.jsx'
import {
  DONATION_TYPES, KIND_LABEL, POINTS, POINTS_UPDATED, directionsUrl, distanceKm, fmtKm, hoursOn, isOpenNow, openDays, placeCenter,
} from '../data.js'
import { fmtDate } from '../lib/dates.js'

const MapView = lazy(() => import('../components/MapView.jsx'))
const norm = (t) => (t || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
const PAGE = 15
const WHEN = [['all', 'Qualsevol dia'], ['today', 'Avui'], ['week', 'Propers 7 dies']]
const dayShort = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('ca-ES', { weekday: 'short', day: 'numeric', month: 'short' })

export default function Donate({ state, donor, update, go, notify }) {
  const home = [donor.district, donor.postalCode, donor.municipality].filter(Boolean).join(', ')
  const [query, setQuery] = useState(home)
  const [me, setMe] = useState(null) // ubicació real del dispositiu
  const [locating, setLocating] = useState(false)
  const [when, setWhen] = useState('all')
  const [shown, setShown] = useState(PAGE)
  const type = DONATION_TYPES.find((t) => t.id === state.typeId)

  // Origen per calcular distàncies: GPS, o el municipi / codi postal escrit
  const origin = useMemo(() => me || placeCenter(query) || placeCenter(donor.municipality), [me, query, donor.municipality])

  const list = useMemo(() => {
    const now = new Date()
    const horizon = when === 'today' ? 1 : when === 'week' ? 7 : 60
    const inWindow = (p) => openDays(p, now, 1, horizon).length > 0
    let pts = POINTS.filter((p) => p.types.includes(state.typeId) && inWindow(p))
    const words = norm(query).split(/[\s,/]+/).filter((w) => w.length > 2)
    if (!me && !placeCenter(query) && words.length) {
      const byName = pts.filter((p) => words.some((w) => norm(`${p.name} ${p.address} ${p.municipality} ${p.comarca}`).includes(w)))
      if (byName.length) pts = byName
    }
    const next = (p) => (p.kind === 'hospital' ? 0 : new Date(`${p.date}T00:00:00`).getTime())
    return pts
      .map((p) => ({ p, km: origin ? distanceKm(origin, p) : null }))
      .sort((a, b) => (origin ? a.km - b.km : next(a.p) - next(b.p)))
  }, [query, me, origin, when, state.typeId])

  const point = list.find((x) => x.p.code === state.pointCode)?.p || POINTS.find((p) => p.code === state.pointCode) || list[0]?.p
  const kmTo = (p) => (origin ? fmtKm(distanceKm(origin, p)) : '')
  const canBook = point && point.types.includes(state.typeId) && openDays(point, new Date(), 1).length > 0

  const locate = () => {
    if (!navigator.geolocation) return notify('El navegador no permet la ubicació')
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const here = { lat: pos.coords.latitude, lng: pos.coords.longitude }
        setMe(here)
        setQuery('La meva ubicació')
        setShown(PAGE)
        const closest = POINTS.filter((p) => p.types.includes(state.typeId))
          .sort((a, b) => distanceKm(here, a) - distanceKm(here, b))[0]
        if (closest) {
          update({ pointCode: closest.code })
          notify(`Punt més proper: ${closest.name} (${fmtKm(distanceKm(here, closest))})`)
        }
        setLocating(false)
      },
      (err) => {
        setLocating(false)
        notify(err.code === 1 ? "Cal permetre l'accés a la ubicació al navegador" : "No s'ha pogut obtenir la ubicació")
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    )
  }

  const visible = list.slice(0, shown)

  return (
    <div className="content">
      <div>
        <h1 className="h-xl">Cerca el punt més proper</h1>
        <p className="muted">Hospitals i campanyes del Banc de Sang i Teixits a tot Catalunya.</p>
      </div>

      <div className="panel-soft">
        <span className="field-label">Municipi, comarca o codi postal</span>
        <div className="input white">
          <Icon name="pin" size={19} color="#B70011" />
          <input value={query} onChange={(e) => { setQuery(e.target.value); setMe(null); setShown(PAGE) }} placeholder="Ex.: 08028, Girona, Osona" aria-label="Municipi, comarca o codi postal" />
          <button onClick={locate} disabled={locating} aria-label="Fer servir la meva ubicació" title="Fer servir la meva ubicació">
            <Icon name="locate" size={20} color="#B70011" />
          </button>
        </div>
        {locating && <span className="xs muted">Obtenint la ubicació…</span>}
        <span className="field-label">Què vols donar?</span>
        <div className="types">
          {DONATION_TYPES.map((t) => (
            <button key={t.id} className={state.typeId === t.id ? 'on' : ''} onClick={() => { update({ typeId: t.id }); setShown(PAGE) }}>
              <Icon name={t.icon} size={17} /> {t.label}
            </button>
          ))}
        </div>
        <div className="row gap6 wrap">
          {WHEN.map(([k, label]) => <Chip key={k} tone="pill" active={when === k} onClick={() => { setWhen(k); setShown(PAGE) }}>{label}</Chip>)}
        </div>
      </div>

      <Suspense fallback={<div className="lf-map" style={{ height: 260 }} />}>
        <MapView
          points={visible.map((x) => x.p)}
          selected={point?.code}
          me={me}
          origin={origin}
          onSelect={(c) => update({ pointCode: c })}
          fitKey={`${origin?.lat},${origin?.lng},${when},${state.typeId},${query}`}
        />
      </Suspense>

      {point ? (
        <Card className="featured">
          <div className="row gap12 top">
            <span className="point-ic"><Icon name={point.icon} size={24} /><small>{point.kind === 'hospital' ? 'FIX' : 'MÒBIL'}</small></span>
            <div className="grow">
              <h2 className="h-lg">{point.name}</h2>
              <div className="row gap6 wrap">
                <Chip tone="indigo">{KIND_LABEL[point.kind]}</Chip>
                {origin && <Chip tone="teal">{kmTo(point)}</Chip>}
              </div>
              <p className="muted small row gap6 top mt6"><Icon name="pin" size={15} /> {point.address}{point.approx && ' (ubicació aproximada)'}</p>
              {point.phone && <a className="small red strong row gap6 mt6" href={`tel:${point.phone.replace(/\s/g, '')}`}><Icon name="phone" size={14} /> {point.phone}</a>}
            </div>
          </div>
          <div className="divider" />
          {point.kind === 'hospital' ? (
            <div className="small">
              {isOpenNow(point)
                ? <span className="teal strong row gap6"><i className="dot teal-bg" /> Obert ara · {hoursOn(point)}</span>
                : <span className="muted strong row gap6"><i className="dot" /> Tancat ara · Avui: {hoursOn(point)}</span>}
              <p className="xs muted mt6">{point.hoursText}</p>
              {point.notes?.length > 0 && (
                <ul className="notes">{point.notes.slice(0, 3).map((n) => <li key={n}>{n}</li>)}</ul>
              )}
            </div>
          ) : (
            <div className="small">
              <span className="strong row gap6"><Icon name="calendar" size={15} color="#B70011" /> {fmtDate(new Date(`${point.date}T12:00:00`))}</span>
              <span className="row gap6 mt6"><Icon name="clock" size={15} color="#00655C" /> {point.slots.map((s) => `${s.from} - ${s.to}`).join(' · ') || 'Horari pendent'}</span>
              {point.slots.some((s) => s.capacity) && (
                <p className="xs muted mt6">Segons el BST: {point.slots.reduce((a, s) => a + (s.capacity - s.booked), 0)} places lliures de {point.slots.reduce((a, s) => a + s.capacity, 0)}</p>
              )}
            </div>
          )}
          {!point.types.includes(state.typeId) && (
            <p className="xs red">Aquest punt no fa donacions de {type.label.toLowerCase()}.</p>
          )}
          <div className="btn-row">
            <Button icon="calendar" small onClick={() => go('booking')} disabled={!canBook}>Reservar hora aquí</Button>
            <a className="btn btn-ghost btn-sm" href={directionsUrl(point)} target="_blank" rel="noreferrer"><Icon name="globe" size={16} /> Com arribar</a>
          </div>
        </Card>
      ) : (
        <p className="center small muted">No hi ha cap punt amb aquests filtres. Prova amb un altre dia o tipus de donació.</p>
      )}

      <div className="row between">
        <h2 className="h-lg">{origin ? 'Punts més propers' : 'Propers punts'}</h2>
        <span className="muted small">{list.length} {list.length === 1 ? 'resultat' : 'resultats'}</span>
      </div>
      {visible.map(({ p, km }) => {
        const on = p.code === point?.code
        return (
          <Card key={p.code} className={`point-row ${on ? 'on' : ''}`} onClick={() => update({ pointCode: p.code })}>
            <span className={`iconbox ${on ? 'ib-solid' : 'ib-indigo'}`}><Icon name={p.icon} size={20} /></span>
            <div className="grow">
              <b>{p.name}</b>
              <p className="small muted row gap6"><Icon name="clock" size={14} color="#00655C" />
                {p.kind === 'hospital' ? `Avui: ${hoursOn(p)}` : `${dayShort(p.date)} · ${p.slots.map((s) => `${s.from}-${s.to}`).join(', ')}`}
              </p>
            </div>
            <div className="right-col">
              {km != null && <Chip tone={on ? 'teal' : 'indigo'}>{fmtKm(km)}</Chip>}
              <span className="red small strong">{on ? 'Seleccionat' : 'Triar'} ›</span>
            </div>
          </Card>
        )
      })}
      {list.length > shown && <Button small variant="ghost" onClick={() => setShown(shown + PAGE)}>Mostra'n més ({list.length - shown})</Button>}
      <p className="center xs muted">
        Punts i horaris del <a href="https://www.bancsang.net/ca/donacions/sang/on/" target="_blank" rel="noreferrer">Banc de Sang i Teixits</a>
        {' '}· actualitzats el {new Date(POINTS_UPDATED).toLocaleDateString('ca-ES')}
      </p>
    </div>
  )
}
