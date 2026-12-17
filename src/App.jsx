import { useEffect, useState } from 'react'
import './App.css'

const API_URL = import.meta.env.VITE_API_URL

const shelters = [
  { id: 1, name: 'Shelter A', temperature: 8, people: 40, without: 30, vulnerable: true, requested: '2026-12-17T09:00' },
  { id: 2, name: 'Shelter B', temperature: 12, people: 40, without: 10, vulnerable: false, requested: '2026-12-17T08:00' },
  { id: 3, name: 'Shelter C', temperature: 9, people: 50, without: 20, vulnerable: true, requested: '2026-12-17T10:00' },
]

function getScore(shelter) {
  let cold = 0
  if (shelter.temperature < 10) cold = 40
  else if (shelter.temperature <= 15) cold = 20

  const shortage = (shelter.without / shelter.people) * 40
  const vulnerable = shelter.vulnerable ? 20 : 0

  return Math.round(cold + shortage + vulnerable)
}

function App() {
  const [bundles, setBundles] = useState([])
  const [message, setMessage] = useState('Loading stock...')

  function loadBundles() {
    return fetch(API_URL)
      .then((response) => {
        if (!response.ok) throw new Error('Request failed')
        return response.json()
      })
      .then((data) => setBundles(data.sort((a, b) => a.id.localeCompare(b.id))))
  }

  useEffect(() => {
    loadBundles()
      .then(() => setMessage(''))
      .catch(() => setMessage('Could not load stock. Please refresh.'))
  }, [])

  const ranked = shelters
    .map((shelter) => ({ ...shelter, score: getScore(shelter) }))
    .sort((a, b) => b.score - a.score || a.requested.localeCompare(b.requested))

  async function changeStatus(id, status) {
    setMessage('Saving...')
    try {
      const response = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status }),
      })
      const data = await response.json()
      await loadBundles()
      setMessage(response.ok ? '' : data.message)
    } catch {
      setMessage('Could not save. Please try again.')
    }
  }

  return (
    <main>
      <h1>Blanket Run</h1>
      <p>Warmth where it is needed first.</p>

      <h2>Who needs help first (sample data)</h2>
      {ranked.map((shelter, index) => (
        <div className="card" key={shelter.id}>
          <h3>{index + 1}. {shelter.name}: score {shelter.score}</h3>
          <p>
            {shelter.temperature}°C, {shelter.without} of {shelter.people} people
            need warm items
            {shelter.vulnerable ? ', children or elderly present' : ''}
          </p>
        </div>
      ))}

      <h2>Live pickups from AWS</h2>
      <p role="status">{message}</p>
      {bundles.map((bundle) => (
        <div className="card" key={bundle.id}>
          <h3>{bundle.quantity} {bundle.item}</h3>
          <p>{bundle.place}. Status: {bundle.status}</p>

          {bundle.status === 'available' && (
            <p><button onClick={() => changeStatus(bundle.id, 'claimed')}>Claim pickup</button></p>
          )}
          {bundle.status === 'claimed' && (
            <p><button onClick={() => changeStatus(bundle.id, 'delivered')}>Mark delivered</button></p>
          )}
        </div>
      ))}
    </main>
  )
}

export default App