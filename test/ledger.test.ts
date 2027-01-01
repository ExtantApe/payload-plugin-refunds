import { expect, it, vi } from 'vitest'
import { ledger } from '../src/ledger.js'

const hooks = ledger('orders', 'refunds', 'users', '')
const line = { item: 'i', quantity: 1, amount: 1 }
const order = { amount: 10, items: [{ id: 'i', quantity: 5 }] }
const entry = { amount: 2, lines: [line] }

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
