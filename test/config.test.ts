import { expect, it } from 'vitest'
import type { Config, Field } from 'payload'
import { refundsPlugin } from '../src/index.js'

const byName = (fields: Field[], name: string) => fields.find(field => 'name' in field && field.name === name)

it('returns the original config when orders are absent', async () => {
  const config = { collections: [] } as unknown as Config
  expect(await refundsPlugin()(config)).toBe(config)
})

it.each([false, true])('preserves caller-owned schemas and conditionally includes relationships (%s)', async present => {
  const fields: Field[] = [{ type: 'array', name: 'items', fields: [{ name: 'sku', type: 'text' }] }]
  const hooks = { beforeChange: [() => undefined] }
  const collections = [{ slug: 'orders', fields, hooks }, ...(present ? ['goods', 'sizes', 'payments'] : [])
    .map(slug => ({ slug, fields: [] }))]
  const original = { collections } as unknown as Config
  const snapshot = JSON.stringify(original)
  const result = await refundsPlugin({ productsSlug: 'goods', variantsSlug: 'sizes', transactionsSlug: 'payments' })(original)
  expect(JSON.stringify(original)).toBe(snapshot)
  const order = result.collections!.find(c => c.slug === 'orders')!
  expect(order.hooks).toBe(hooks)
  const refund = result.collections!.find(c => c.slug === 'refunds')!
  const lines = byName(refund.fields, 'lines')
  const items = byName(order.fields, 'items')
  if (lines?.type !== 'array' || items?.type !== 'array') throw new Error('Missing line arrays')
  for (const [field, slug] of [[byName(lines.fields, 'product'), 'goods'], [byName(lines.fields, 'variant'), 'sizes'],
    [byName(refund.fields, 'transaction'), 'payments']] as const) {
    if (present) expect(field).toMatchObject({ type: 'relationship', relationTo: slug })
    else expect(field).toBeUndefined()
  }
  for (const field of [...refund.fields, ...lines.fields]) {
    expect(field).toMatchObject({ access: { update: expect.any(Function) } })
    if ('access' in field) expect(field.access?.update?.({} as never)).toBe(false)
  }
  for (const field of [byName(order.fields, 'refundedAmount'), byName(order.fields, 'refundableAmount'),
    byName(items.fields, 'refundedQuantity'), byName(items.fields, 'refundedAmount')]) {
    expect(field).toMatchObject({ admin: { readOnly: true } })
    if (!field || !('access' in field)) throw new Error('Missing balance access')
    expect(field.access?.create?.({} as never)).toBe(false)
    expect(field.access?.update?.({} as never)).toBe(false)
  }
  expect(byName(order.fields, 'refundedAmount')).toMatchObject({ index: true, defaultValue: 0 })
  expect(byName(refund.fields, 'order')).toMatchObject({ required: true, index: true, relationTo: 'orders' })
  expect(byName(refund.fields, 'amount')).toMatchObject({ required: true, min: 1 })
  expect(byName(refund.fields, 'reason')).toMatchObject({ index: true, options: [
    'requested-by-customer', 'damaged', 'not-received', 'returned', 'duplicate', 'other'] })
  expect(byName(refund.fields, 'issuedAt')).toMatchObject({ type: 'date', index: true })
  expect(byName(refund.fields, 'issuedBy')).toMatchObject({ relationTo: 'users' })
  for (const name of ['restock', 'restocked']) expect(byName(refund.fields, name)).toMatchObject({
    admin: { hidden: true, readOnly: true } })
})
