import { APIError } from 'payload'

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
