import type { Access, CollectionConfig, Field, Plugin, RelationshipField } from 'payload'
import { immutable, ledger } from './ledger.js'
export { RefundError, refusalCodes } from './ledger.js'

export interface RefundsPluginOptions {
  ordersSlug?: string
  refundsSlug?: string
  usersSlug?: string
  productsSlug?: string
  variantsSlug?: string
  transactionsSlug?: string
  createAccess?: Access
  readAccess?: Access
  refundedStatus?: string
}

const deny = () => false
function balance(name: string, indexed = false): Field {
  return { name, type: 'number', admin: { readOnly: true }, access: { create: deny, update: deny },
    ...(indexed && { defaultValue: 0, index: true }) }
}

function extendItems(fields: Field[]): Field[] {
  return fields.map(field => {
    if (field.type === 'array' && field.name === 'items') {
      return { ...field, fields: [...field.fields, balance('refundedQuantity'), balance('refundedAmount')] }
    }
    if (field.type === 'row' || field.type === 'collapsible') return { ...field, fields: extendItems(field.fields) }
    if (field.type === 'tabs') return { ...field, tabs: field.tabs.map(tab =>
      'name' in tab ? tab : { ...tab, fields: extendItems(tab.fields) }) }
    return field
  })
}

function relation(name: string, relationTo: string): RelationshipField {
  return { name, type: 'relationship', relationTo }
}

export function refundsPlugin(options: RefundsPluginOptions = {}): Plugin {
  return config => {
    const { ordersSlug = 'orders', refundsSlug = 'refunds', usersSlug = 'users', productsSlug = 'products',
      variantsSlug = 'variants', transactionsSlug = 'transactions', refundedStatus = 'refunded' } = options
    const collections = config.collections ?? []
    const exists = (slug: string) => collections.some(collection => collection.slug === slug)
    if (!exists(ordersSlug)) return config
    const { validate, refresh } = ledger(ordersSlug, refundsSlug, usersSlug, refundedStatus, {
      product: exists(productsSlug), variant: exists(variantsSlug),
    })
    const optional = (name: string, slug: string) => exists(slug) ? [relation(name, slug)] : []
    const locked = { access: { update: deny } }
    const legacy = { admin: { hidden: true, readOnly: true }, access: { create: deny, update: deny } }
    const fields: Field[] = [
      { ...relation('order', ordersSlug), required: true, index: true },
      { name: 'amount', type: 'number', required: true, min: 1 },
      { name: 'currency', type: 'text' },
      { name: 'reason', type: 'select', index: true,
        options: ['requested-by-customer', 'damaged', 'not-received', 'returned', 'duplicate', 'other'] },
      { name: 'note', type: 'textarea' },
      { name: 'lines', type: 'array', fields: [
        { name: 'item', type: 'text', required: true, ...locked },
        ...optional('product', productsSlug).map(field => ({ ...field, ...locked })),
        ...optional('variant', variantsSlug).map(field => ({ ...field, ...locked })),
        { name: 'quantity', type: 'number', required: true, min: 1, ...locked },
        { name: 'amount', type: 'number', min: 0, ...locked },
      ] },
      ...optional('transaction', transactionsSlug), { name: 'reference', type: 'text' },
      { name: 'restock', type: 'checkbox', ...legacy }, { name: 'restocked', type: 'number', ...legacy },
      { name: 'issuedAt', type: 'date', index: true, admin: { readOnly: true } },
      { ...relation('issuedBy', usersSlug), admin: { readOnly: true } },
      { name: 'issuedByEmail', type: 'text', admin: { readOnly: true } },
    ]
    const refunds: CollectionConfig = {
      slug: refundsSlug,
      access: { create: options.createAccess ?? deny, read: options.readAccess ?? deny, update: deny, delete: deny },
      fields: fields.map(field => ({ ...locked, ...field } as Field)),
      hooks: { beforeValidate: [validate], beforeDelete: [immutable], afterChange: [refresh] },
    }
    return { ...config, collections: [...collections.map(collection => collection.slug !== ordersSlug ? collection :
      { ...collection, fields: [...extendItems(collection.fields), balance('refundedAmount', true), balance('refundableAmount')] }), refunds] }
  }
}
