# @extantape/payload-plugin-refunds

Record money already returned to a customer in a Payload ecommerce store. This version adds the `refunds` collection, the order balance fields, the options and the access rules. The create rules and the order totals are not built yet.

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

Run `npm run typecheck` and `npm test` after installing development dependencies. The integration suite starts a MongoDB replica set with `mongodb-memory-server` and needs its MongoDB binary cached or available to download.

MIT © EXTANT APE.
