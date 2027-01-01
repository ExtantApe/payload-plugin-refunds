import { afterAll, beforeAll, expect, it } from 'vitest'
import { mongooseAdapter } from '@payloadcms/db-mongodb'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { APIError, buildConfig, getPayload, type CollectionConfig, type Payload } from 'payload'
import { refundsPlugin, RefundError, refusalCodes } from '../src/index.js'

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
      createAccess: () => true, readAccess: () => true, refundedStatus: 'settled' }),
      refundsPlugin({ ordersSlug: 'archived-sales', usersSlug: 'staff', refundedStatus: '' })],
  })
  payload = await getPayload({ config })
  const models = (payload.db as unknown as {
    collections: Record<string, {
      createCollection: () => Promise<unknown>
      ensureIndexes: () => Promise<unknown>
    }>
  }).collections
  for (const m of Object.values(models)) await m.createCollection().catch(() => undefined)
  for (const m of Object.values(models)) await m.ensureIndexes()
})

afterAll(async () => {
  try { await payload?.destroy() } finally { await mongo?.stop() }
})

const sale = (collection = 'sales') => payload.create({ collection, depth: 0,
  data: { amount: 100, currency: 'USD', status: 'paid', items: [{ quantity: 3 }, { quantity: 2 }] } })
const refund = (order: string | number, extra: Record<string, unknown> = {}) =>
  payload.create({ collection: 'credits', depth: 0, overrideAccess: false, data: { order, amount: 40, ...extra } })
const read = (id: string | number) => payload.findByID({ collection: 'sales', id, depth: 0 })
const count = async (id: string | number) => (await payload.count({ collection: 'credits', where: { order: { equals: id } } })).totalDocs

it('denies create and read by default and supports keeping an existing status', async () => {
  const order = await sale('archived-sales')
  const data = { order: order.id, amount: 100 }
  await expect(payload.create({ collection: 'refunds', overrideAccess: false, data })).rejects.toThrow()
  await payload.create({ collection: 'refunds', data })
  await expect(payload.find({ collection: 'refunds', overrideAccess: false })).rejects.toThrow()
  expect(await payload.findByID({ collection: 'archived-sales', id: order.id })).toMatchObject({
    status: 'paid', refundedAmount: 100, refundableAmount: 0,
  })
})

it('uses the authenticated issuer and server time, and ignores legacy writes', async () => {
  const order = await sale()
  const staff = await payload.create({ collection: 'staff', data: { email: 'clerk@example.test', password: 'test-only-password' } })
  const forged = { order: order.id, amount: 1, issuedBy: '110000000000000000000000',
    issuedByEmail: 'other@example.test', issuedAt: '2000-01-01T00:00:00.000Z', restock: true, restocked: 8 }
  const start = Date.now()
  const record = await payload.create({ collection: 'credits', depth: 0, data: forged, user: { ...staff, collection: 'staff' } })
  expect(record).toMatchObject({ issuedBy: staff.id, issuedByEmail: staff.email, currency: 'USD' })
  expect(Date.parse(record.issuedAt)).toBeGreaterThanOrEqual(start)
  expect(record.restock).toBeFalsy()
  expect(record.restocked).toBeFalsy()
  const anonymous = await refund(order.id, forged)
  expect(anonymous.issuedBy).toBeFalsy()
  expect(anonymous.issuedByEmail).toBeFalsy()
})

it('rebuilds all balances from records, preserving item ids and order status until full', async () => {
  const order = await sale()
  const item = order.items[0].id
  await refund(order.id, { currency: 'USD', lines: [{ item, quantity: 1, amount: 20 }] })
  expect(await read(order.id)).toMatchObject({ status: 'paid', refundedAmount: 40, refundableAmount: 60 })
  await payload.update({ collection: 'sales', id: order.id, data: { refundedAmount: 12,
    items: order.items.map((row: { id: string }) => ({ ...row, refundedQuantity: 99 })) } })
  await refund(order.id, { amount: 60, lines: [{ item, quantity: 2, amount: 55 }] })
  expect(await read(order.id)).toMatchObject({ status: 'settled', refundedAmount: 100, refundableAmount: 0,
    items: [{ id: item, quantity: 3, refundedQuantity: 3, refundedAmount: 75 },
      { quantity: 2, refundedQuantity: 0, refundedAmount: 0 }] })
})

it('reports public refusal codes and leaves rejected creates without effects', async () => {
  const order = await sale()
  const item = order.items[0].id
  const line = { item, quantity: 1, amount: 10 }
  await refund(order.id, { lines: [line] })
  const before = await read(order.id)
  const cases: Array<[Record<string, unknown>, typeof refusalCodes[number]]> = [
    [{ amount: 0 }, 'InvalidAmount'], [{ amount: 1.25 }, 'InvalidAmount'],
    [{ order: '120000000000000000000000' }, 'OrderNotFound'], [{ currency: 'EUR' }, 'WrongCurrency'],
    [{ amount: 61 }, 'OverRefund'], [{ lines: [{ ...line, item: 'missing' }] }, 'InvalidLine'],
    [{ lines: [line, line] }, 'InvalidLine'], [{ lines: [{ ...line, quantity: 0 }] }, 'InvalidLine'],
    [{ lines: [{ ...line, quantity: 1.5 }] }, 'InvalidLine'], [{ lines: [{ ...line, amount: 2.5 }] }, 'InvalidLine'],
    [{ lines: [{ ...line, quantity: 3 }] }, 'LineOverRefund'],
    [{ lines: [line, { ...line, item: order.items[1].id, amount: 31 }] }, 'LinesExceedAmount'],
  ]
  for (const [data, code] of cases) {
    const result = refund(order.id, data)
    await expect(result).rejects.toBeInstanceOf(RefundError)
    await expect(result).rejects.toMatchObject({ code, status: 400, isPublic: true })
  }
  expect(new RefundError('RefundImmutable')).toBeInstanceOf(APIError)
  expect(await read(order.id)).toEqual(before)
  expect(await count(order.id)).toBe(1)
})

it('forbids updates and deletes even with access overridden', async () => {
  const order = await sale()
  const { id } = await refund(order.id)
  for (const overrideAccess of [false, true]) {
    const options = { collection: 'credits', id, overrideAccess }
    for (const action of [() => payload.update({ ...options, data: { note: 'changed' } }),
      () => payload.delete(options)]) {
      if (overrideAccess) await expect(action()).rejects.toMatchObject({ code: 'RefundImmutable' })
      else await expect(action()).rejects.toThrow()
    }
  }
  expect(await count(order.id)).toBe(1)
})

it('rolls back an inserted refund when an existing order hook fails', async () => {
  const order = await sale()
  breakOrderUpdate = true
  try { await expect(refund(order.id)).rejects.toThrow('order update failed') }
  finally { breakOrderUpdate = false }
  expect(await count(order.id)).toBe(0)
  expect(await read(order.id)).toEqual(order)
})

it('serializes simultaneous refunds of the same order on a replica set', async () => {
  const order = await sale()
  const outcomes = await Promise.allSettled([refund(order.id, { amount: 70 }), refund(order.id, { amount: 70 })])
  expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  expect(await count(order.id)).toBe(1)
  expect(await read(order.id)).toMatchObject({ refundedAmount: 70, refundableAmount: 30 })
})

it('includes records beyond the default results page', async () => {
  const order = await sale()
  for (let i = 0; i < 12; i++) await refund(order.id, { amount: 8 })
  await expect(refund(order.id, { amount: 5 })).rejects.toMatchObject({ code: 'OverRefund' })
  expect(await read(order.id)).toMatchObject({ refundedAmount: 96, refundableAmount: 4 })
})

it('protects order and line balances through create and update access', async () => {
  const forged = { refundedAmount: 90, refundableAmount: 7 }
  const order = await payload.create({ collection: 'sales', overrideAccess: false, data: {
    amount: 100, currency: 'USD', ...forged, items: [{ quantity: 3, refundedAmount: 20, refundedQuantity: 2 }],
  } })
  expect(order.refundedAmount).not.toBe(90)
  expect(order.refundableAmount).not.toBe(7)
  expect(order.items[0].refundedQuantity).not.toBe(2)
  await refund(order.id, { lines: [{ item: order.items[0].id, quantity: 1, amount: 15 }] })
  const updated = await payload.update({ collection: 'sales', id: order.id, overrideAccess: false,
    data: { ...forged, items: [{ id: order.items[0].id, quantity: 3, refundedAmount: 20, refundedQuantity: 2 }] } })
  expect(updated).toMatchObject({ refundedAmount: 40, refundableAmount: 60,
    items: [{ refundedAmount: 15, refundedQuantity: 1 }] })
})
