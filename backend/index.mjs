import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, ScanCommand, UpdateCommand, PutCommand } from '@aws-sdk/lib-dynamodb'
import { randomUUID } from 'node:crypto'

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}))
const BUNDLES = 'BlanketRunBundles'
const SHELTERS = 'BlanketRunShelters'

// How long a volunteer keeps a claim. 2 minutes makes the demo easy to show.
const CLAIM_SECONDS = 120

const nowSeconds = () => Math.floor(Date.now() / 1000)

function reply(statusCode, data) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }
}

async function getTonightLow(city) {
  const search = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(city)}`,
    { signal: AbortSignal.timeout(4000) }
  )
  if (!search.ok) throw new Error('City search failed')
  const place = (await search.json()).results?.[0]
  if (!place) return null

  const forecast = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&daily=temperature_2m_min&timezone=auto&forecast_days=2`,
    { signal: AbortSignal.timeout(4000) }
  )
  if (!forecast.ok) throw new Error('Forecast failed')
  const data = await forecast.json()

  // index 1 is tomorrow's low, which usually falls in the coming night
  return { temperature: data.daily.temperature_2m_min[1], city: `${place.name}, ${place.country}` }
}

async function addShelter(body) {
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const { people, without, vulnerable } = body
  let { temperature } = body
  let city = typeof body.city === 'string' ? body.city.trim().slice(0, 60) : ''

  if (city) {
    try {
      const found = await getTonightLow(city)
      if (!found) return reply(400, { message: 'City not found' })
      temperature = found.temperature
      city = found.city
    } catch {
      return reply(502, { message: 'Weather service unavailable. Try again.' })
    }
  }

  const valid =
    name.length > 0 && name.length <= 60 &&
    Number.isFinite(temperature) && temperature >= -30 && temperature <= 50 &&
    Number.isInteger(people) && people >= 1 && people <= 10000 &&
    Number.isInteger(without) && without >= 0 && without <= people &&
    typeof vulnerable === 'boolean'

  if (!valid) return reply(400, { message: 'Please check the shelter details' })

  const shelter = {
    id: randomUUID(),
    name,
    city,
    temperature,
    people,
    without,
    vulnerable,
    requested: new Date().toISOString(),
  }
  await db.send(new PutCommand({ TableName: SHELTERS, Item: shelter }))
  return reply(201, shelter)
}

async function updateBundle({ id, status }) {
  if (typeof id !== 'string' || (status !== 'claimed' && status !== 'delivered')) {
    return reply(400, { message: 'Invalid request' })
  }

  const now = nowSeconds()
  const claiming = status === 'claimed'

  try {
    const result = await db.send(new UpdateCommand({
      TableName: BUNDLES,
      Key: { id },
      UpdateExpression: claiming
        ? 'SET #s = :claimed, claimExpiresAt = :expires'
        : 'SET #s = :delivered REMOVE claimExpiresAt',
      // A bundle can be claimed if it is available, or if the last claim ran out.
      // It can be delivered only while the claim is still valid.
      ConditionExpression: claiming
        ? '#s = :available OR (#s = :claimed AND claimExpiresAt < :now)'
        : '#s = :claimed AND claimExpiresAt >= :now',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: claiming
        ? { ':claimed': 'claimed', ':available': 'available', ':expires': now + CLAIM_SECONDS, ':now': now }
        : { ':delivered': 'delivered', ':claimed': 'claimed', ':now': now },
      ReturnValues: 'ALL_NEW',
    }))
    return reply(200, result.Attributes)
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') {
      return reply(409, { message: 'Someone else already updated this bundle, or the claim expired' })
    }
    throw error
  }
}

// Runs on a schedule: puts bundles with expired claims back to "available".
async function releaseExpired() {
  const now = nowSeconds()
  const result = await db.send(new ScanCommand({
    TableName: BUNDLES,
    FilterExpression: '#s = :claimed AND claimExpiresAt < :now',
    ExpressionAttributeNames: { '#s': 'status' },
    ExpressionAttributeValues: { ':claimed': 'claimed', ':now': now },
  }))

  let released = 0
  for (const item of result.Items) {
    try {
      await db.send(new UpdateCommand({
        TableName: BUNDLES,
        Key: { id: item.id },
        UpdateExpression: 'SET #s = :available REMOVE claimExpiresAt',
        ConditionExpression: '#s = :claimed AND claimExpiresAt < :now',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ':available': 'available', ':claimed': 'claimed', ':now': now },
      }))
      released++
    } catch (error) {
      if (error.name !== 'ConditionalCheckFailedException') throw error
    }
  }
  return { released }
}

export const handler = async (event) => {
  // Scheduled sweep (not a web request)
  if (event.source === 'blanket-run.sweep') return releaseExpired()

  if (event.requestContext?.http?.method !== 'POST') {
    const wantsShelters = event.queryStringParameters?.type === 'shelters'
    const TableName = wantsShelters ? SHELTERS : BUNDLES
    const result = await db.send(new ScanCommand({ TableName }))

    // Show an expired claim as available straight away
    const now = nowSeconds()
    const items = wantsShelters
      ? result.Items
      : result.Items.map((item) =>
          item.status === 'claimed' && item.claimExpiresAt < now
            ? { ...item, status: 'available' }
            : item
        )
    return reply(200, items)
  }

  let body
  try {
    body = JSON.parse(event.body)
  } catch {
    return reply(400, { message: 'Invalid request' })
  }
  if (!body) return reply(400, { message: 'Invalid request' })

  return body.type === 'shelter' ? addShelter(body) : updateBundle(body)
}