import { APIError, type CollectionBeforeValidateHook, type CollectionAfterChangeHook, type PayloadRequest } from 'payload'

export const refusalCodes = ['InvalidAmount', 'InvalidLine', 'LineOverRefund', 'LinesExceedAmount',
  'OrderNotFound', 'OverRefund', 'RefundImmutable', 'WrongCurrency'] as const
type Code = typeof refusalCodes[number]

export class RefundError extends APIError {
  readonly code: Code
  constructor(code: Code) {
    super(code, 400, { code }, true)
    this.code = code
  }
}

export function immutable(): never {
  throw new RefundError('RefundImmutable')
}

function idOf(value: unknown): string | number | undefined {
  if (typeof value === 'string' || typeof value === 'number') return value
  if (value && typeof value === 'object' && 'id' in value) {
    const id = value.id
    if (typeof id === 'string' || typeof id === 'number') return id
  }
}

interface Line { item: string; quantity: number; amount?: number }
interface Entry { amount: number; lines?: Line[] | null }
interface Item { id: string; quantity: number; product?: unknown; variant?: unknown }
function checked(value: unknown, code: Code, minimum = 0): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) throw new RefundError(code)
  return value
}

function totals(entries: Entry[]) {
  let amount = 0
  const items = new Map<string, { refundedQuantity: number; refundedAmount: number }>()
  for (const entry of entries) {
    amount = checked(amount + checked(entry.amount, 'OverRefund', 1), 'OverRefund')
    for (const line of entry.lines ?? []) {
      const sum = items.get(line.item) ?? { refundedQuantity: 0, refundedAmount: 0 }
      sum.refundedQuantity = checked(sum.refundedQuantity + checked(line.quantity, 'LineOverRefund', 1), 'LineOverRefund')
      sum.refundedAmount = checked(sum.refundedAmount + checked(line.amount ?? 0, 'LineOverRefund'), 'LineOverRefund')
      items.set(line.item, sum)
    }
  }
  return { amount, items }
}

export function ledger(orders: string, refunds: string, users: string, status: string,
  fields = { product: false, variant: false }) {
  async function records(req: PayloadRequest, id: string | number) {
    const result = await req.payload.find({ collection: refunds, req, depth: 0, pagination: false, limit: 0,
      overrideAccess: true, where: { order: { equals: id } }, select: { amount: true, lines: true } })
    return totals(result.docs as unknown as Entry[])
  }

  const validate: CollectionBeforeValidateHook = async ({ operation, data, req }) => {
    if (operation !== 'create') return immutable()
    if (!data || !Number.isSafeInteger(data.amount) || data.amount < 1) throw new RefundError('InvalidAmount')
    const id = idOf(data.order)
    if (id == null) throw new RefundError('OrderNotFound')
    const order = await req.payload.findByID({ collection: orders, id, req, depth: 0, disableErrors: true })
    if (!order) throw new RefundError('OrderNotFound')
    if (!(await req.transactionID)) throw new Error('Refunds require database transactions')
    // A real write on the order makes competing transactions conflict, even
    // within the same millisecond. Only the final balance can be committed.
    await req.payload.db.updateOne({ collection: orders, id, req, data: { refundableAmount: -1 } })
    const prior = await records(req, id)
    if (data.currency != null && data.currency !== order.currency) throw new RefundError('WrongCurrency')
    if (data.amount > checked(order.amount, 'OverRefund') - prior.amount) throw new RefundError('OverRefund')
    const seen = new Set<string>()
    let subtotal = 0
    if (data.lines != null && !Array.isArray(data.lines)) throw new RefundError('InvalidLine')
    const lines = []
    for (const line of data.lines ?? []) {
      const item = (order.items as Item[] | undefined)?.find(row => row.id === line?.item)
      if (!item || seen.has(item.id) || !Number.isSafeInteger(line.quantity) || line.quantity < 1 ||
        (line.amount != null && (!Number.isSafeInteger(line.amount) || line.amount < 0))) throw new RefundError('InvalidLine')
      seen.add(item.id)
      if (line.quantity > checked(item.quantity, 'LineOverRefund', 1) - (prior.items.get(item.id)?.refundedQuantity ?? 0)) throw new RefundError('LineOverRefund')
      subtotal += line.amount ?? 0
      const cleanLine = { ...line }
      for (const key of ['product', 'variant'] as const) {
        delete cleanLine[key]
        const relation = idOf(item[key])
        if (fields[key] && relation != null) cleanLine[key] = relation
      }
      lines.push(cleanLine)
    }
    if (subtotal > data.amount) throw new RefundError('LinesExceedAmount')
    const user = req.user?.collection === users ? req.user : undefined
    const clean = { ...data }
    if (data.lines != null) clean.lines = lines
    delete clean.restock
    delete clean.restocked
    return { ...clean, currency: order.currency, issuedAt: new Date().toISOString(),
      issuedBy: user?.id ?? null, issuedByEmail: user?.email ?? null }
  }

  const refresh: CollectionAfterChangeHook = async ({ doc, req }) => {
    const id = idOf(doc.order)!
    const order = await req.payload.findByID({ collection: orders, id, depth: 0, req })
    const sum = await records(req, id)
    const remaining = Math.max(0, checked(order.amount, 'OverRefund') - sum.amount)
    if (Array.isArray(order.items)) {
      for (const row of order.items as Item[]) {
        const refunded = sum.items.get(row.id)
        if (refunded && refunded.refundedQuantity > checked(row.quantity, 'LineOverRefund', 1)) {
          throw new RefundError('LineOverRefund')
        }
      }
    }
    await req.payload.update({ collection: orders, id, req, depth: 0, overrideAccess: true,
      data: { refundedAmount: sum.amount, refundableAmount: remaining,
        ...(Array.isArray(order.items) && { items: order.items.map((row: Item) => ({
          ...row, ...(sum.items.get(row.id) ?? { refundedQuantity: 0, refundedAmount: 0 }),
        })) }),
        ...(remaining === 0 && status && { status }),
      } })
    return doc
  }
  return { validate, refresh }
}
