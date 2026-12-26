# FitVerse for Shopify (theme app extension)

Adds a **Find my size** button to product pages. With **Fit ID**, a shopper says yes once and
then sees their size on every product. The store never receives their measurements.

## What's inside

| File | What it is |
|---|---|
| `extensions/fitverse-size/blocks/fitverse-embed.liquid` | App embed. Loads `widget.js` once per page, with your publishable key and (optionally) your Fit ID connection. |
| `extensions/fitverse-size/blocks/find-my-size.liquid` | App block for the product page: the button. Matches products by the first variant's SKU, or by handle. |
| `extensions/fitverse-size/locales/` | English text for the theme editor and the store. |

## Publish it (needs your Shopify Partner account)

1. Install Shopify CLI: `npm install -g @shopify/cli` (MIT licence).
2. In this folder: `shopify app config link` (creates the app in your Partner account and fills `client_id`).
3. `shopify app deploy` to upload the extension, then install the app on your store.

## Turn it on in a store

1. **FitVerse Brand Hub → Keys**: make a publishable key and add the store's domain
   (e.g. `loomhouse.in` and `loomhouse.myshopify.com`).
2. Optional: **Brand Hub → Fit ID & plugins**: create a *website* connection with the store's
   address (`https://loomhouse.in`).
3. **Shopify admin → Online Store → Themes → Customize → App embeds → FitVerse**: turn it on and
   paste the key (and the Fit ID connection).
4. Open a product template, **Add block → Find my size**, and place it under the Add to cart button.

Your FitVerse products must use the same SKUs as the store (Brand Hub → Products, or the CSV).

## Results (returns avoided, sales from sized shoppers)

When a shopper checks a size, the button saves the product and size in the cart attribute
`_fitverse` (for example `KUR-01:M`). Shopify copies it onto the order, and the order export
shows it under *Note Attributes*. Once a month (or whenever you like): *Orders → Export → CSV*,
then FitVerse *Brand Hub → Results → Add more sales*. Or connect the shop (below) and skip the export. Refunded and cancelled orders are handled
for you; importing the same export twice does not count anything twice.

## Shopify connection: orders arrive by themselves (Phase 20)

Instead of exporting a CSV, the owner presses **Connect Shopify** in *Brand Hub → Results* and
approves FitVerse in their Shopify admin. After that:

- New orders, refunds, returns and cancellations arrive as signed webhooks (listed in
  `shopify.app.toml`). For each one FitVerse re-reads the whole order through the GraphQL Admin API,
  so retries and messages arriving out of order can't count anything twice.
- **Bring in the last 60 days** reads past orders, 25 at a time.
- Return reasons (*Size too small*, *Size too large*, or reasons like *Too tight*) become the fit
  direction that size learning uses.
- Scopes: `read_orders`, `read_returns`. Orders older than 60 days would need `read_all_orders`,
  which Shopify grants only on request; FitVerse does not ask for it.

Server settings (from the Partner Dashboard → the app → *Client credentials*):
`SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET` (and `SHOPIFY_API_SECRET_OLD` while rotating the secret).
Without them, development uses a built-in pretend Shopify and production hides the card.
After `shopify app config link`, run `shopify app deploy` so Shopify registers the webhooks.

## Privacy

With Fit ID, the storefront keeps a FitVerse token in the shopper's browser (localStorage) that can
only read sizes for your products. The shopper can take it back from FitVerse at any time.

The `_fitverse` attribute and the first-party cookie `fv_sized` hold product codes and sizes
only (30 days), never names or measurements.

Licence: MIT.
