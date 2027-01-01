import { afterAll, beforeAll, expect, it } from 'vitest'
import { mongooseAdapter } from '@payloadcms/db-mongodb'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { buildConfig, getPayload, type CollectionConfig, type Payload } from 'payload'
import { refundsPlugin } from '../src/index.js'

let mongo: MongoMemoryReplSet
let payload: Payload
let breakOrderUpdate = false
const orders: CollectionConfig = {
  slug: 'sales',
  access: { create: () => true, read: () => true, update: () => true },
  fields: [
    { name: 'amount', type: 'number', required: true }, { name: 'currency', type: 'text' },
    { name: 'status', type: 'text' },
    { type: 'tabs', tabs: [{ label: 'Lines', fields: [{ type: 'collapsible', label: 'Details', fields: [
      { type: 'row', fields: [{ name: 'items', type: 'array', fields: [{ name: 'quantity', type: 'number' }] }] },
    ] }] }] },
  ],
  hooks: { beforeChange: [({ operation }) => {
    if (operation === 'update' && breakOrderUpdate) throw new Error('order update failed')
  }] },
}

beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } })
  const config = await buildConfig({
    secret: 'made-up-refunds-test-secret', db: mongooseAdapter({ url: mongo.getUri('ledger') }),
    typescript: { autoGenerate: false }, admin: { user: 'staff' },
    collections: [orders, { slug: 'staff', auth: true, fields: [] },
      { ...orders, slug: 'archived-sales' }],
    plugins: [refundsPlugin({ ordersSlug: 'sales', refundsSlug: 'credits', usersSlug: 'staff',
      createAccess: () => true, readAccess: () => true }),
      refundsPlugin({ ordersSlug: 'archived-sales', usersSlug: 'staff' })],
  })
  payload = await getPayload({ config })
})

afterAll(async () => {
  try { await payload?.destroy() } finally { await mongo?.stop() }
})

it('denies create and read by default', async () => {
  const order = await payload.create({ collection: 'archived-sales', depth: 0,
    data: { amount: 100, currency: 'USD', status: 'paid', items: [{ quantity: 3 }, { quantity: 2 }] } })
  const data = { order: order.id, amount: 100 }
  await expect(payload.create({ collection: 'refunds', overrideAccess: false, data })).rejects.toThrow()
  await payload.create({ collection: 'refunds', data })
  await expect(payload.find({ collection: 'refunds', overrideAccess: false })).rejects.toThrow()
})
