# Plan: refunds plugin

Status: proposed, 2027-01-01.

## What it does

Records refunds against orders in a Payload ecommerce site and keeps each order's refunded totals. A record says money was already returned. The plugin moves no money, calls no payment provider and does not restock.

Payload 3.94 or newer, ESM, TypeScript.

It does not need the invoices plugin. A site that has both can link a credit note to a refund.

## Exports

`refundsPlugin(options)`, `RefundsPluginOptions`, `RefundError`, `refusalCodes`.

## Options

All optional.

| Option | Default | |
| --- | --- | --- |
| `createAccess`, `readAccess` | refuse everyone | Payload `Access` functions |
| `ordersSlug`, `refundsSlug` | `orders`, `refunds` | |
| `usersSlug`, `productsSlug`, `variantsSlug`, `transactionsSlug` | `users`, `products`, `variants`, `transactions` | |
| `refundedStatus` | `refunded` | Order `status` written on a full refund. Empty leaves it alone. |

The plugin runs after the orders collection exists. Without it, the config is returned unchanged.

## Collection and fields

### refunds

`order`, `amount` (minor units), `currency`, `reason` (requested-by-customer, damaged, not-received, returned, duplicate, other), `note`, `lines` (item, product, variant, quantity, amount), `transaction`, `reference`, `issuedAt`, `issuedBy`, `issuedByEmail`, plus `restock` and `restocked`, which are hidden, read-only and never written by the plugin. They are for sites that already store those values.

The `issued` fields are set on the server from the signed-in user. A request cannot supply them.

### Added to orders

`refundedAmount`, `refundableAmount`, and on each item `refundedQuantity` and `refundedAmount`. All are closed to create and update through access control.

## Who can read or change what

| | Create | Read | Update | Delete |
| --- | --- | --- | --- | --- |
| refunds | `createAccess`, else no one | `readAccess`, else no one | no one | no one |

Update and delete are also refused by hooks, so code that overrides access is refused too. Who can read the new order fields follows the orders collection.

## Rules, checked on create

- The amount is a whole number of at least 1. Fractions are refused, never rounded.
- Amounts are in the currency's own minor units, as the store's currency configuration defines them. The plugin only adds and compares whole numbers, so it assumes no number of decimals.
- The order exists, and a given currency matches it.
- Refunds for an order never add up to more than the order amount, including when two are created at the same moment. One of the two may fail and can be retried.
- Each line matches an order line, appears once, and never refunds more units than were ordered. Line amounts do not exceed the refund amount.
- An order with a missing or unusable amount or quantity is refused.
- Totals on the order are recalculated from the records in the same transaction. A refused create changes nothing.
- Refusals throw `RefundError` with one of `refusalCodes`.
- A database with transactions is required. MongoDB needs a replica set.

## Pull requests to follow

1. The collection, order fields, options and access rules.
2. The create rules and order totals.

Each comes with tests. Tests use a real MongoDB replica set and made-up data, and cover refused access, concurrent creates, amounts, and refunds larger than the original payment.
