import { expect, it, vi } from 'vitest'
import { ledger } from '../src/ledger.js'

const hooks = ledger('orders', 'refunds', 'users', '')
const line = { item: 'i', quantity: 1, amount: 1 }
const order = { amount: 10, items: [{ id: 'i', quantity: 5 }] }
const entry = { amount: 2, lines: [line] }

it('takes product and variant only from the matched order item', async () => {
  const validate = ledger('orders', 'refunds', 'users', '', { product: true, variant: true }).validate
  const req = { transactionID: 'tx', payload: {
    findByID: async () => ({ ...order, items: [
      { id: 'i', quantity: 5, product: 'p', variant: 'v' }, { id: 'j', quantity: 1 },
    ] }),
    find: async () => ({ docs: [] }), db: { updateOne: vi.fn() },
  } }
  const wrong = { ...line, product: 'wrong', variant: 'wrong' }
  const data = { order: 'o', amount: 2, lines: [wrong, { ...wrong, item: 'j' }] }
  const result = await validate({ operation: 'create', data, req } as unknown as Parameters<typeof validate>[0])
  expect(result).toMatchObject({ lines: [{ ...line, product: 'p', variant: 'v' }, { ...line, item: 'j' }] })
  expect(result).not.toHaveProperty('lines.1.product')
  expect(result).not.toHaveProperty('lines.1.variant')
})

async function check(sale: unknown, record: unknown, code: string) {
  const update = vi.fn()
  const req = { transactionID: 'tx', payload: {
    findByID: async () => sale, find: async () => ({ docs: [record] }),
    db: { updateOne: vi.fn() }, update,
  } }
  const data = { order: 'o', amount: 1, lines: [line] }
  await expect(hooks.validate({ operation: 'create', data, req } as unknown as Parameters<typeof hooks.validate>[0]))
    .rejects.toMatchObject({ code })
  await expect(hooks.refresh({ doc: data, req } as unknown as Parameters<typeof hooks.refresh>[0]))
    .rejects.toMatchObject({ code })
  expect(update).not.toHaveBeenCalled()
}

it.each([undefined, null, NaN, Infinity, -1, 1.5, '10', Number.MAX_SAFE_INTEGER + 1])(
  'rejects invalid stored numbers (%s) during validation and refresh', async value => {
    await check({ ...order, amount: value }, entry, 'OverRefund')
    await check(order, { ...entry, amount: value }, 'OverRefund')
    await check({ ...order, items: [{ id: 'i', quantity: value }] }, entry, 'LineOverRefund')
    await check(order, { ...entry, lines: [{ ...line, quantity: value }] }, 'LineOverRefund')
    if (value != null) await check(order, { ...entry, lines: [{ ...line, amount: value }] }, 'LineOverRefund')
  })
