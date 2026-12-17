import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb'

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}))
const TableName = 'BlanketRunBundles'

// which status a bundle must have before it can change
const requiredStatus = { claimed: 'available', delivered: 'claimed' }

function reply(statusCode, data) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }
}

export const handler = async (event) => {
  if (event.requestContext?.http?.method !== 'POST') {
    const result = await db.send(new ScanCommand({ TableName }))
    return reply(200, result.Items)
  }

  let id, status
  try {
    ({ id, status } = JSON.parse(event.body))
  } catch {
    return reply(400, { message: 'Invalid request' })
  }

  if (typeof id !== 'string' || !Object.hasOwn(requiredStatus, status)) {
    return reply(400, { message: 'Invalid request' })
  }

  try {
    const result = await db.send(new UpdateCommand({
      TableName,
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
