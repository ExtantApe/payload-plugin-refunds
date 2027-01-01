# @extantape/payload-plugin-refunds

Record money already returned to a customer in a Payload ecommerce store. Each permanent refund records an amount in minor currency units and can attribute part or all of that amount to order lines. Payment processing, inventory and transaction status stay with the store.

**Status:** early. Nothing is published to npm yet.

Install `@extantape/payload-plugin-refunds` in a project on Payload 3.94.2 or later in the 3.x series, with a database with transactions enabled. MongoDB requires a replica set.

Register the plugin after the plugin that defines orders. Both create and read access default to denying everyone. Payload's Local API bypasses access control by default, so pass `overrideAccess: false` for actions on behalf of a caller.

```ts
import { refundsPlugin } from '@extantape/payload-plugin-refunds'

// Append to your Payload config's plugins array. Adapt the staff policy to your store.
refundsPlugin({
  createAccess: ({ req }) => req.user?.collection === 'staff',
  readAccess: ({ req }) => req.user?.collection === 'staff',
  usersSlug: 'staff',
})
```

| Option | Default | Purpose |
| --- | --- | --- |
| ordersSlug | orders | Orders with numeric `amount`, text `currency`, and optional `items` rows with IDs and quantities |
| refundsSlug | refunds | Permanent records |
| usersSlug | users | Auth collection for issuer attribution |
| productsSlug, variantsSlug | products, variants | Optional line relationships |
| transactionsSlug | transactions | Optional refund transaction relationship |
| refundedStatus | refunded | Order status on a full refund. Use an empty string to preserve the current status. |

For a 12.50 USD refund, create a record with `{ order: orderID, amount: 1250 }`. Optional fields include `reason`, `note`, `reference`, `transaction` and `lines`. A line such as `{ item: rowID, quantity: 1, amount: 1000 }` leaves 250 minor units unattributed. The plugin takes currency from the order and stamps the issue time and authenticated issuer. `restock` and `restocked` are hidden and read-only, for sites that already store those values.

Creating a refund recomputes the order's refunded and refundable amounts and each item's refunded quantity and amount in the same database transaction. Competing writes to one order can raise a transaction conflict. Retry a confirmed aborted transaction as a new request. Rule violations raise a public HTTP 400 `RefundError` with a `code` from the exported `refusalCodes`. Updates and deletes are refused even through the Local API with access overridden.

Run `npm run typecheck` and `npm test` after installing development dependencies. The tests run on MongoDB only. Postgres and SQLite are untried. The integration suite starts a MongoDB replica set with `mongodb-memory-server` and needs its MongoDB binary cached or available to download.

MIT © EXTANT APE.
