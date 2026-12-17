import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, ScanCommand, UpdateCommand, PutCommand } from '@aws-sdk/lib-dynamodb'
import { randomUUID } from 'node:crypto'

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}))
const BUNDLES = 'BlanketRunBundles'
const SHELTERS = 'BlanketRunShelters'

// which status a bundle must have before it can change
const requiredStatus = { claimed: 'available', delivered: 'claimed' }

function reply(statusCode, data) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }
}

async function addShelter(body) {
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const { temperature, people, without, vulnerable } = body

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
  if (typeof id !== 'string' || !Object.hasOwn(requiredStatus, status)) {
    return reply(400, { message: 'Invalid request' })
  }

  try {
    const result = await db.send(new UpdateCommand({
      TableName: BUNDLES,
      Key: { id },
      UpdateExpression: 'SET #s = :next',
      ConditionExpression: '#s = :required',
      ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: { ':next': status, ':required': requiredStatus[status] },
      ReturnValues: 'ALL_NEW',
    }))
    return reply(200, result.Attributes)
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') {
      return reply(409, { message: 'Someone else already updated this bundle' })
    }
    throw error
  }
}

export const handler = async (event) => {
  if (event.requestContext?.http?.method !== 'POST') {
    const wantsShelters = event.queryStringParameters?.type === 'shelters'
    const TableName = wantsShelters ? SHELTERS : BUNDLES
    const result = await db.send(new ScanCommand({ TableName }))
    return reply(200, result.Items)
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