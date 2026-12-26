# Real WooCommerce test shop

A real WordPress + WooCommerce shop in Docker, for testing the FitVerse plugin (Phase 23). Test
only: nothing here ships with FitVerse. WordPress (GPL-2.0) and WooCommerce (GPL-3.0) are
downloaded when it is set up. FitVerse itself must be running on the laptop (API 5100, web 5180).

```sh
cd plugins/woocommerce/realshop
docker compose up -d
W="docker compose exec -T cli wp"          # in Git Bash, prefix with MSYS_NO_PATHCONV=1
$W core install --url=http://localhost:8099 --title="Test Silks" --admin_user=shopadmin \
   --admin_password=shop-admin-test-only --admin_email=admin@shop.test --skip-email
$W plugin install woocommerce --activate
$W plugin activate fitverse-woocommerce     # mounted from ../fitverse-woocommerce
$W rewrite structure '/%postname%/' --hard
# a FitVerse brand with products KAN-KURTA, KAN-SHIRT, KAN-TOP (sizes S–XL) and keys, saved to
# fitverse-brand.local.json as {"brand", "pk", "sk"}; then:
$W eval-file /scripts/setup-shop.php <pk> <sk>
```

- Shop: http://localhost:8099 (admin: `shopadmin` / `shop-admin-test-only`, test passwords only).
- `scripts/step.php` does one shop action per run (create, status, refund, delrefund, trash,
  untrash, delete, qty, fitverse, due, show) through WooCommerce's own functions.
- `api/eval_phase23.py` runs every scenario and writes `docs/eval-phase23.json`
  (set `FITVERSE_API_LOG` to the API's request log to count messages per step).
- `mu-plugins/` holds two test-only helpers: requests to `localhost:5180` go to the laptop, and
  no email is sent.
- Order storage: switch with `wp wc hpos disable` / `enable` (sync first with
  `woocommerce_custom_orders_table_data_sync_enabled` = yes).
- Remove everything: `docker compose down -v`.
