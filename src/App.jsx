import { useEffect, useState } from 'react'
import './App.css'

const API_URL = import.meta.env.VITE_API_URL
const CRITICAL_SCORE = 75

function getScore(shelter) {
  let cold = 0
  if (shelter.temperature < 10) cold = 40
  else if (shelter.temperature <= 15) cold = 20

  const shortage = (shelter.without / shelter.people) * 40
  const vulnerable = shelter.vulnerable ? 20 : 0

  return Math.round(cold + shortage + vulnerable)
}

// Goes through shelters from highest score to lowest and hands out
// whatever stock is still available. Each item covers one person.
function makePlan(rankedShelters, bundles) {
  const stock = bundles
    .filter((bundle) => bundle.status === 'available')
    .map((bundle) => ({ ...bundle, left: bundle.quantity }))

  return rankedShelters.map((shelter) => {
    let needed = shelter.without
    const gives = []

    for (const bundle of stock) {
      if (needed <= 0) break
      if (bundle.left <= 0) continue
      const take = Math.min(needed, bundle.left)
      bundle.left -= take
      needed -= take
      gives.push({ count: take, item: bundle.item, place: bundle.place })
    }

    return { shelter, gives, stillShort: needed }
  })
}

async function getJson(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('Request failed')
  return response.json()
}

function post(data) {
  return fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

function App() {
  const [bundles, setBundles] = useState([])
  const [shelters, setShelters] = useState([])
  const [message, setMessage] = useState('Loading...')
  const [formMessage, setFormMessage] = useState('')

  async function loadData() {
    const [bundleList, shelterList] = await Promise.all([
      getJson(API_URL),
      getJson(`${API_URL}?type=shelters`),
    ])
    setBundles(bundleList.sort((a, b) => a.id.localeCompare(b.id)))
    setShelters(shelterList)
  }

  useEffect(() => {
    loadData()
      .then(() => setMessage(''))
      .catch(() => setMessage('Could not load data. Please refresh.'))
  }, [])

  const ranked = shelters
    .map((shelter) => ({ ...shelter, score: getScore(shelter) }))
    .sort((a, b) => b.score - a.score || a.requested.localeCompare(b.requested))

  const plan = makePlan(ranked, bundles)

  const peopleWithout = shelters.reduce((sum, s) => sum + s.without, 0)
  const itemsAvailable = bundles
    .filter((b) => b.status === 'available')
    .reduce((sum, b) => sum + b.quantity, 0)
  const criticalCount = ranked.filter((s) => s.score >= CRITICAL_SCORE).length
  const deliveredCount = bundles.filter((b) => b.status === 'delivered').length

  async function changeStatus(id, status) {
    setMessage('Saving...')
    try {
      const response = await post({ id, status })
      const data = await response.json()
      await loadData()
      setMessage(response.ok ? '' : data.message)
    } catch {
      setMessage('Could not save. Please try again.')
    }
  }

  async function addRequest(event) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    setFormMessage('Checking the forecast...')
    try {
      const response = await post({
        type: 'shelter',
        name: fields.get('name'),
        city: fields.get('city'),
        people: Number(fields.get('people')),
        without: Number(fields.get('without')),
        vulnerable: fields.get('vulnerable') === 'on',
      })
      const data = await response.json()
      if (!response.ok) return setFormMessage(data.message)
      form.reset()
      await loadData()
      setFormMessage(`Request added. Forecast low in ${data.city}: ${data.temperature}°C`)
    } catch {
      setFormMessage('Something went wrong. Refresh before trying again.')
    }
  }

  return (
    <main>
      <h1>Blanket Run</h1>
      <p>Warmth where it is needed first.</p>

      <div className="stats">
        <div className="stat">
          <strong>{peopleWithout}</strong>
          <span>people without warm items</span>
        </div>
        <div className="stat">
          <strong>{itemsAvailable}</strong>
          <span>items available</span>
        </div>
        <div className="stat">
          <strong>{criticalCount}</strong>
          <span>critical shelters</span>
        </div>
        <div className="stat">
          <strong>{deliveredCount}</strong>
          <span>bundles delivered</span>
        </div>
      </div>
      <p className="note">Figures come from the sample data stored in this demo.</p>

      <h2>Add a shelter request</h2>
      <form className="card" onSubmit={addRequest}>
        <label>Shelter name<input name="name" maxLength="60" required /></label>
        <label>City<input name="city" maxLength="60" required /></label>
        <label>Total people<input name="people" type="number" min="1" max="10000" required /></label>
        <label>People without warm items<input name="without" type="number" min="0" max="10000" required /></label>
        <label><input name="vulnerable" type="checkbox" /> Children or elderly present</label>
        <button type="submit">Add request</button>
        <p role="status">{formMessage}</p>
      </form>

      <h2>Who needs help first</h2>
      {ranked.map((shelter, index) => (
        <div className="card" key={shelter.id}>
          <h3>
            {index + 1}. {shelter.name}{' '}
            <span className="badge score">Urgency {shelter.score}</span>
          </h3>
          <div className="bar" aria-hidden="true">
            <span
              className={shelter.score >= CRITICAL_SCORE ? 'critical' : ''}
              style={{ width: `${shelter.score}%` }}
            />
          </div>
          <p>
            {shelter.city ? `${shelter.city}. ` : ''}
            {shelter.temperature}°C, {shelter.without} of {shelter.people} people
            need warm items
            {shelter.vulnerable ? ', children or elderly present' : ''}
          </p>
        </div>
      ))}

      <h2>Suggested delivery plan</h2>
      <p>Available stock matched to the most urgent shelters first. A coordinator checks it, and volunteers claim the pickups below.</p>
      {plan.map(({ shelter, gives, stillShort }) => (
        <div className="card" key={shelter.id}>
          <h3>{shelter.name}</h3>
          {gives.map((give) => (
            <p key={give.place + give.item}>
              Send {give.count} {give.item} from {give.place}
            </p>
          ))}
          {stillShort > 0 && (
            <p>
              {gives.length === 0 ? 'No stock left.' : 'Still short by'}{' '}
              {gives.length === 0 ? `Needs ${stillShort}.` : `${stillShort}.`}
            </p>
          )}
        </div>
      ))}

      <h2>Live pickups from AWS</h2>
      <p role="status">{message}</p>
      {bundles.map((bundle) => (
        <div className="card" key={bundle.id}>
          <h3>
            {bundle.quantity} {bundle.item}{' '}
            <span className={`badge status-${bundle.status}`}>{bundle.status}</span>
          </h3>
          <p>{bundle.place}</p>

          {bundle.status === 'available' && (
            <p><button onClick={() => changeStatus(bundle.id, 'claimed')}>Claim pickup</button></p>
          )}
          {bundle.status === 'claimed' && (
            <p><button onClick={() => changeStatus(bundle.id, 'delivered')}>Mark delivered</button></p>
          )}
        </div>
      ))}

      <p><a href="https://open-meteo.com/">Weather data by Open-Meteo.com</a></p>
    </main>
  )
}

export default App