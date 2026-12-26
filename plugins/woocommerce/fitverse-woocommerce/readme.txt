=== FitVerse – Find my size ===
Contributors: fitverse
Tags: size chart, fit, sizing, virtual fitting, woocommerce
Requires at least: 6.3
Tested up to: 6.7
Requires PHP: 7.4
Stable tag: 1.2.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Shows each shopper their size on your products, from their own FitVerse body measurements.

== Description ==

* A "Find my size" button on every product with a SKU. It opens the shopper's fit map on FitVerse.
* Optional **Fit ID**: a signed-in customer says yes once and then sees "Your size: M" on every
  product page (and, if you like, under each product in shop pages).
* Your shop never receives the shopper's measurements, only the size for your own products.
* The shopper can disconnect from My Account here, or take access back from FitVerse at any time;
  this shop then loses access straight away.

Products and their size charts must be in your FitVerse Brand Hub with the same SKUs
(Brand Hub → Products, or upload the CSV).

== Installation ==

1. Plugins → Add New → Upload Plugin, choose fitverse-woocommerce.zip, then Activate.
2. Settings → FitVerse: enter your FitVerse address and your publishable key
   (Brand Hub → Keys; add this shop's domain to the key).
3. For Fit ID: in Brand Hub → Fit ID & plugins, create a connection of kind "server",
   paste the redirect address shown on the settings page, then paste the Connection ID
   and Secret back into Settings → FitVerse.
4. For Results (optional): paste a secret key (Brand Hub → Website & keys → secret key)
   under "Results". Paid orders, refunds and their reasons are then sent to FitVerse, and
   Brand Hub → Results shows what shoppers who checked their size bought and returned.
   To include orders from before, press "Send the last 60 days of orders" once.

== Privacy ==

The plugin stores each connected customer's Fit ID tokens in their user record, encrypted with
AES-256-GCM using a key from this site's salts. Tokens only allow reading sizes for your products.
Deleting a user, disconnecting, or uninstalling the plugin removes them.

The plugin contacts the FitVerse address you set: to load widget.js, to exchange and refresh
tokens, and to read sizes for the products on the page being viewed.

With a secret key under "Results", it also sends each paid order's number, products, sizes,
quantities and prices, how many of each were refunded and the refund reason, to FitVerse, and
tells FitVerse when an order is cancelled, fails, or is moved to the bin. It never sends customer names, addresses,
emails or phone numbers. At checkout it reads the fv_sized cookie that the FitVerse widget sets on
your own site (which products the shopper saw their size for, and the size) and keeps it on the order.

== Changelog ==

= 1.2.0 =
* Results: each order is sent whole, with its refunds so far, whenever it changes, so nothing is
  counted twice and deleted refunds are undone.
* Full refunds made by changing the status, and money-only refunds of a single item, count as returns.
* Cancelled, failed and binned orders are removed from FitVerse.
* If FitVerse can't be reached, orders are sent again later (1 minute to 1 day).
* "Send the last 60 days of orders" brings in orders from before the plugin was set up.
* "Check connection" shows whether FitVerse accepts the secret key and for which brand, warns about
  test keys and older plugins, and lights up the shop's card in Brand Hub → Results.
* Tested in a real WordPress 7.2 + WooCommerce 11.4 shop, with both order storages: WooCommerce's own
  "Order fully refunded." text isn't taken as a reason, an order still marked Refunded after its
  refund was deleted counts no return, and an order restored from the bin is sent again.

= 1.1.0 =
* Results: optionally send paid orders and refunds (no customer details) so Brand Hub → Results
  can show sales to shoppers who checked their size and returns avoided.
* Fix: keys containing "-" were shortened when saved, so the widget could not load for some shops.

= 1.0.0 =
* First release.
