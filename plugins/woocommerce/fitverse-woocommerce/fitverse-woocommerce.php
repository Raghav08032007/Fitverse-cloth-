<?php
/**
 * Plugin Name:       FitVerse – Find my size
 * Plugin URI:        https://fitverse.in/brand?tab=fitid
 * Description:       Shows each shopper their size on your products, from their FitVerse body measurements. With Fit ID, a signed-in customer says yes once and sees their size on every product. Optionally sends orders, refunds and their reasons (no customer details) so your FitVerse results show returns avoided and size advice learns from returns.
 * Version:           1.2.0
 * Requires at least: 6.3
 * Requires PHP:      7.4
 * WC requires at least: 8.0
 * Author:            FitVerse
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       fitverse
 *
 * @package FitVerse
 */

defined( 'ABSPATH' ) || exit;

define( 'FITVERSE_WC_VERSION', '1.2.0' );
require_once __DIR__ . '/includes/class-fitverse-client.php';

final class FitVerse_WC {
	const OPTION = 'fitverse_settings';
	const TOKENS = '_fitverse_tokens';     // user meta, encrypted
	const PKCE   = '_fitverse_pkce';       // user meta, for 10 minutes while the shopper says yes
	const SIZED  = '_fitverse_sized';      // order meta: { sku: size } the shopper saw their size for
	const SENT   = '_fitverse_reported';   // order meta: sent to FitVerse (plugin 1.1)
	const STATE  = '_fitverse_state';      // order meta: fingerprint of the state FitVerse last accepted
	const RETRY      = 'fitverse_sync_order';    // scheduled: send an order again (FitVerse was unreachable)
	const RETRY_VOID = 'fitverse_void_order';    // scheduled: tell FitVerse again that an order is gone
	const BACKFILL   = 'fitverse_backfill';      // scheduled: the next page of past orders
	const PROGRESS   = 'fitverse_backfill_progress';
	const PAID   = array( 'processing', 'completed', 'refunded' );
	const VOID   = array( 'cancelled', 'failed', 'trash' );
	const DELAYS = array( 60, 300, 1800, 7200, 21600, 86400 );   // 1 min … 1 day, then give up
	const BACKFILL_DAYS = 60;
	const BACKFILL_PAGE = 50;

	/** @var array|null sizes fetched for this page view: sku => size info */
	private static $sizes = null;

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_init', array( __CLASS__, 'register_settings' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), array( __CLASS__, 'action_links' ) );
		add_action( 'before_woocommerce_init', array( __CLASS__, 'declare_hpos' ) );

		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'enqueue' ) );
		add_filter( 'script_loader_tag', array( __CLASS__, 'script_tag' ), 10, 2 );
		add_action( 'woocommerce_after_add_to_cart_button', array( __CLASS__, 'product_button' ) );
		add_action( 'woocommerce_before_shop_loop', array( __CLASS__, 'prefetch_list' ) );
		add_action( 'woocommerce_after_shop_loop_item_title', array( __CLASS__, 'list_badge' ), 15 );

		add_action( 'template_redirect', array( __CLASS__, 'actions' ) );
		add_action( 'woocommerce_api_fitverse', array( __CLASS__, 'callback' ) );
		add_action( 'woocommerce_account_dashboard', array( __CLASS__, 'account_box' ) );
		add_action( 'delete_user', array( __CLASS__, 'forget_user' ) );

		// Results: each order's whole current state to FitVerse whenever it changes (order number,
		// product, size, quantity, price, returns and their reasons only). Sent once per page load,
		// after WooCommerce has finished saving; tried again later if FitVerse can't be reached.
		add_action( 'woocommerce_checkout_order_processed', array( __CLASS__, 'capture_sized' ), 10, 3 );
		add_action( 'woocommerce_store_api_checkout_order_processed', array( __CLASS__, 'capture_sized' ) );
		add_action( 'woocommerce_order_status_changed', array( __CLASS__, 'queue_sync' ) );
		add_action( 'woocommerce_update_order', array( __CLASS__, 'queue_sync' ) );
		add_action( 'woocommerce_order_refunded', array( __CLASS__, 'queue_sync' ) );
		add_action( 'woocommerce_refund_deleted', array( __CLASS__, 'refund_deleted' ), 10, 2 );
		add_action( 'woocommerce_trash_order', array( __CLASS__, 'order_leaving' ) );
		add_action( 'woocommerce_before_delete_order', array( __CLASS__, 'order_leaving' ) );
		add_action( 'wp_trash_post', array( __CLASS__, 'order_leaving' ) );            // shops not using HPOS
		add_action( 'before_delete_post', array( __CLASS__, 'order_leaving' ) );
		add_action( 'woocommerce_untrash_order', array( __CLASS__, 'restored' ) );   // restored from the bin
		add_action( 'untrashed_post', array( __CLASS__, 'restored' ) );
		add_action( 'shutdown', array( __CLASS__, 'flush_queue' ) );
		add_action( self::RETRY, array( __CLASS__, 'retry' ), 10, 2 );
		add_action( self::RETRY_VOID, array( __CLASS__, 'retry_void' ), 10, 2 );
		add_action( self::BACKFILL, array( __CLASS__, 'backfill_page' ) );
		add_action( 'admin_post_fitverse_backfill', array( __CLASS__, 'start_backfill' ) );
		add_action( 'admin_post_fitverse_check', array( __CLASS__, 'start_check' ) );
	}

	/* ------------------------------------------------------------------ settings */

	public static function settings() {
		$s = get_option( self::OPTION, array() );
		return wp_parse_args(
			is_array( $s ) ? $s : array(),
			array( 'base' => '', 'key' => '', 'client_id' => '', 'secret' => '', 'lists' => '1', 'sales_key' => '' )
		);
	}

	public static function redirect_uri() {
		return function_exists( 'WC' ) ? WC()->api_request_url( 'fitverse' ) : home_url( '/?wc-api=fitverse' );
	}

	public static function fitid_ready() {
		$s = self::settings();
		return $s['base'] && $s['client_id'] && $s['secret'];
	}

	public static function client() {
		$s = self::settings();
		return new FitVerse_Client( $s['base'], $s['client_id'], self::decrypt( $s['secret'] ), array( __CLASS__, 'http' ) );
	}

	public static function http( $method, $url, $headers, $body ) {
		$r = wp_remote_request(
			$url,
			array( 'method' => $method, 'headers' => $headers, 'body' => $body, 'timeout' => 8, 'redirection' => 0, 'user-agent' => 'FitVerse-WooCommerce/' . FITVERSE_WC_VERSION )
		);
		if ( is_wp_error( $r ) ) {
			return null;
		}
		return array( 'status' => (int) wp_remote_retrieve_response_code( $r ), 'body' => (string) wp_remote_retrieve_body( $r ) );
	}

	public static function menu() {
		add_options_page( 'FitVerse', 'FitVerse', 'manage_woocommerce', 'fitverse', array( __CLASS__, 'settings_page' ) );
	}

	public static function action_links( $links ) {
		array_unshift( $links, '<a href="' . esc_url( admin_url( 'options-general.php?page=fitverse' ) ) . '">' . esc_html__( 'Settings', 'fitverse' ) . '</a>' );
		return $links;
	}

	public static function declare_hpos() {
		if ( class_exists( '\Automattic\WooCommerce\Utilities\FeaturesUtil' ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', __FILE__, true );
		}
	}

	public static function register_settings() {
		register_setting( 'fitverse', self::OPTION, array( 'sanitize_callback' => array( __CLASS__, 'sanitize' ) ) );
	}

	public static function sanitize( $in ) {
		$old = self::settings();
		$in  = is_array( $in ) ? $in : array();
		$out = array(
			'base'      => untrailingslashit( esc_url_raw( trim( isset( $in['base'] ) ? $in['base'] : '' ), array( 'https', 'http' ) ) ),
			'key'       => preg_replace( '/[^A-Za-z0-9_\-]/', '', isset( $in['key'] ) ? $in['key'] : '' ),   // keys are URL-safe base64: may contain -
			'client_id' => preg_replace( '/[^A-Za-z0-9_]/', '', isset( $in['client_id'] ) ? $in['client_id'] : '' ),
			'secret'    => $old['secret'],
			'lists'     => empty( $in['lists'] ) ? '0' : '1',
			'sales_key' => $old['sales_key'],
		);
		$sales_key = trim( isset( $in['sales_key'] ) ? (string) $in['sales_key'] : '' );
		if ( '' !== $sales_key ) {
			$sales_key        = preg_replace( '/[^A-Za-z0-9_\-]/', '', $sales_key );
			$out['sales_key'] = 0 === strpos( $sales_key, 'sk_' ) ? self::encrypt( $sales_key ) : $old['sales_key'];
			if ( 0 !== strpos( $sales_key, 'sk_' ) ) {
				add_settings_error( self::OPTION, 'sales_key', __( 'Use a secret key (sk_…) from Brand Hub → Website & keys.', 'fitverse' ) );
			}
		}
		if ( ! empty( $in['sales_key_clear'] ) ) {
			$out['sales_key'] = '';
		}
		$secret = trim( isset( $in['secret'] ) ? (string) $in['secret'] : '' );
		if ( '' !== $secret ) {
			$out['secret'] = self::encrypt( preg_replace( '/[^A-Za-z0-9_\-]/', '', $secret ) );   // blank keeps the saved one
		}
		if ( $out['base'] && 0 !== strpos( $out['base'], 'https://' ) && ! preg_match( '#^http://(localhost|127\.0\.0\.1)(:\d+)?$#', $out['base'] ) ) {
			add_settings_error( self::OPTION, 'https', __( 'Use the https:// address of FitVerse.', 'fitverse' ) );
			$out['base'] = $old['base'];
		}
		return $out;
	}

	public static function settings_page() {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}
		$s = self::settings();
		?>
		<div class="wrap">
			<h1>FitVerse</h1>
			<p><?php esc_html_e( 'Shoppers see their size on your products, worked out from their own FitVerse measurements. You never receive their measurements.', 'fitverse' ); ?></p>
			<form method="post" action="options.php">
				<?php settings_fields( 'fitverse' ); ?>
				<h2><?php esc_html_e( 'Find my size button', 'fitverse' ); ?></h2>
				<table class="form-table" role="presentation">
					<tr><th scope="row"><label for="fv-base"><?php esc_html_e( 'FitVerse address', 'fitverse' ); ?></label></th>
						<td><input id="fv-base" class="regular-text" type="url" name="<?php echo esc_attr( self::OPTION ); ?>[base]" value="<?php echo esc_attr( $s['base'] ); ?>" placeholder="https://fitverse.in" /></td></tr>
					<tr><th scope="row"><label for="fv-key"><?php esc_html_e( 'Publishable key', 'fitverse' ); ?></label></th>
						<td><input id="fv-key" class="regular-text code" name="<?php echo esc_attr( self::OPTION ); ?>[key]" value="<?php echo esc_attr( $s['key'] ); ?>" placeholder="pk_live_…" />
						<p class="description"><?php esc_html_e( 'From Brand Hub → Keys. Add this shop’s domain to the key.', 'fitverse' ); ?></p></td></tr>
				</table>
				<h2><?php esc_html_e( 'Fit ID (optional)', 'fitverse' ); ?></h2>
				<p><?php esc_html_e( 'In Brand Hub → Fit ID & plugins, create a “server” connection and paste this redirect address into it:', 'fitverse' ); ?></p>
				<p><code><?php echo esc_html( self::redirect_uri() ); ?></code></p>
				<table class="form-table" role="presentation">
					<tr><th scope="row"><label for="fv-client"><?php esc_html_e( 'Connection ID', 'fitverse' ); ?></label></th>
						<td><input id="fv-client" class="regular-text code" name="<?php echo esc_attr( self::OPTION ); ?>[client_id]" value="<?php echo esc_attr( $s['client_id'] ); ?>" placeholder="fvc_…" /></td></tr>
					<tr><th scope="row"><label for="fv-secret"><?php esc_html_e( 'Secret', 'fitverse' ); ?></label></th>
						<td><input id="fv-secret" class="regular-text code" type="password" autocomplete="new-password" name="<?php echo esc_attr( self::OPTION ); ?>[secret]" value="" placeholder="<?php echo $s['secret'] ? esc_attr__( 'Saved. Leave blank to keep it.', 'fitverse' ) : 'fvcs_…'; ?>" /></td></tr>
					<tr><th scope="row"><?php esc_html_e( 'Product lists', 'fitverse' ); ?></th>
						<td><label><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[lists]" value="1" <?php checked( '1', $s['lists'] ); ?> /> <?php esc_html_e( 'Show a connected customer’s size under each product in shop pages', 'fitverse' ); ?></label></td></tr>
				</table>
				<h2><?php esc_html_e( 'Results (optional)', 'fitverse' ); ?></h2>
				<p><?php esc_html_e( 'Send each paid order and refund to FitVerse, so Brand Hub → Results shows what shoppers who checked their size bought and returned. Only the order number, product, size, quantity and price are sent: never names, addresses, emails or phone numbers.', 'fitverse' ); ?></p>
				<table class="form-table" role="presentation">
					<tr><th scope="row"><label for="fv-sales"><?php esc_html_e( 'Secret key', 'fitverse' ); ?></label></th>
						<td><input id="fv-sales" class="regular-text code" type="password" autocomplete="new-password" name="<?php echo esc_attr( self::OPTION ); ?>[sales_key]" value="" placeholder="<?php echo $s['sales_key'] ? esc_attr__( 'Saved. Leave blank to keep it.', 'fitverse' ) : 'sk_live_…'; ?>" />
						<?php if ( $s['sales_key'] ) : ?><label><input type="checkbox" name="<?php echo esc_attr( self::OPTION ); ?>[sales_key_clear]" value="1" /> <?php esc_html_e( 'Stop sending orders', 'fitverse' ); ?></label><?php endif; ?>
						<p class="description"><?php esc_html_e( 'From Brand Hub → Website & keys → secret key. Leave empty to send nothing.', 'fitverse' ); ?></p></td></tr>
				</table>
				<?php submit_button(); ?>
			</form>
			<?php if ( self::sales_ready() ) : $p = get_option( self::PROGRESS, array() ); ?>
				<h2><?php esc_html_e( 'Check the connection', 'fitverse' ); ?></h2>
				<?php $c = get_transient( 'fitverse_check' ); if ( $c ) : ?>
					<div class="notice <?php echo $c['ok'] ? 'notice-success' : 'notice-error'; ?> inline" data-fitverse="check-result"><p><?php echo esc_html( $c['text'] ); ?></p></div>
				<?php endif; ?>
				<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
					<input type="hidden" name="action" value="fitverse_check" />
					<?php wp_nonce_field( 'fitverse-check' ); ?>
					<?php submit_button( __( 'Check connection', 'fitverse' ), 'secondary', 'submit', false ); ?>
				</form>
				<h2><?php esc_html_e( 'Past orders', 'fitverse' ); ?></h2>
				<p><?php esc_html_e( 'New orders, refunds, cancellations and edits are sent by themselves. To include orders from before you set this up, send the last 60 days once. Sending again is safe: nothing is counted twice.', 'fitverse' ); ?></p>
				<?php if ( $p ) : ?>
					<p data-fitverse="backfill-progress"><?php
						/* translators: 1: orders sent, 2: orders that could not be sent yet */
						echo esc_html( sprintf( empty( $p['finished'] ) ? __( 'Sending… %1$d orders sent so far, %2$d to try again.', 'fitverse' ) : __( 'Done: %1$d orders sent, %2$d will be tried again automatically.', 'fitverse' ), (int) $p['sent'], (int) $p['failed'] ) );
					?></p>
				<?php endif; ?>
				<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
					<input type="hidden" name="action" value="fitverse_backfill" />
					<?php wp_nonce_field( 'fitverse-backfill' ); ?>
					<?php submit_button( __( 'Send the last 60 days of orders', 'fitverse' ), 'secondary', 'submit', false ); ?>
				</form>
			<?php endif; ?>
		</div>
		<?php
	}

	/* ------------------------------------------------------------------ token storage */

	private static function key() {
		return hash( 'sha256', wp_salt( 'auth' ) . 'fitverse', true );
	}

	/** Tokens and the secret are kept encrypted (AES-256-GCM, key from this site's salts). */
	public static function encrypt( $plain ) {
		if ( '' === $plain || ! function_exists( 'openssl_encrypt' ) ) {
			return $plain;
		}
		$iv  = random_bytes( 12 );
		$tag = '';
		$c   = openssl_encrypt( $plain, 'aes-256-gcm', self::key(), OPENSSL_RAW_DATA, $iv, $tag );
		return 'enc1:' . base64_encode( $iv . $tag . $c );
	}

	public static function decrypt( $stored ) {
		if ( ! is_string( $stored ) || 0 !== strpos( $stored, 'enc1:' ) ) {
			return (string) $stored;
		}
		$raw = base64_decode( substr( $stored, 5 ), true );
		if ( false === $raw || strlen( $raw ) < 29 ) {
			return '';
		}
		$p = openssl_decrypt( substr( $raw, 28 ), 'aes-256-gcm', self::key(), OPENSSL_RAW_DATA, substr( $raw, 0, 12 ), substr( $raw, 12, 16 ) );
		return false === $p ? '' : $p;
	}

	public static function tokens( $user_id ) {
		$t = json_decode( self::decrypt( get_user_meta( $user_id, self::TOKENS, true ) ), true );
		return is_array( $t ) && ! empty( $t['access'] ) ? $t : null;
	}

	public static function save_tokens( $user_id, $t ) {
		if ( $t ) {
			update_user_meta( $user_id, self::TOKENS, self::encrypt( wp_json_encode( $t ) ) );
		} else {
			delete_user_meta( $user_id, self::TOKENS );
		}
	}

	/* ------------------------------------------------------------------ sizes */

	/** Sizes for these SKUs for the signed-in customer, or null if not connected. One call per page view. */
	public static function sizes( array $skus ) {
		$user = get_current_user_id();
		if ( ! $user || ! self::fitid_ready() ) {
			return null;
		}
		$t = self::tokens( $user );
		if ( ! $t ) {
			return null;
		}
		$want = array_diff( $skus, array_keys( (array) self::$sizes ) );
		if ( $want ) {
			$before = $t;
			$r      = self::client()->sizes_for( $t, $want );
			if ( $t !== $before ) {
				self::save_tokens( $user, $t );       // refreshed, or taken back (null)
			}
			if ( null === $r ) {
				return null;
			}
			self::$sizes = array_merge( (array) self::$sizes, $r['sizes'] );
		}
		return (array) self::$sizes;
	}

	public static function enqueue() {
		$s = self::settings();
		if ( ! $s['base'] || ! $s['key'] || ! ( is_product() || is_shop() || is_product_taxonomy() ) ) {
			return;
		}
		wp_enqueue_script( 'fitverse-widget', $s['base'] . '/widget.js', array(), FITVERSE_WC_VERSION, true );
		wp_add_inline_style( 'woocommerce-inline', '.fitverse-row{margin-top:.75em}.fitverse-size-tag{display:inline-block;margin:.25em 0;padding:.15em .6em;border-radius:999px;background:#2E9E6B;color:#fff;font-weight:700;font-size:.85em}.fitverse-connect{margin-left:.75em;font-size:.9em}' );
	}

	/** The widget reads its key from the script tag. */
	public static function script_tag( $tag, $handle ) {
		if ( 'fitverse-widget' !== $handle ) {
			return $tag;
		}
		$s = self::settings();
		return str_replace( ' src=', ' data-key="' . esc_attr( $s['key'] ) . '" src=', $tag );
	}

	public static function product_button() {
		global $product;
		$s = self::settings();
		if ( ! $product || ! $s['base'] || ! $s['key'] || ! $product->get_sku() ) {
			return;
		}
		$sku   = $product->get_sku();
		$sizes = self::sizes( array( $sku ) );
		echo '<div class="fitverse-row">';
		echo '<button type="button" class="button alt fitverse-find" data-fitverse-product="' . esc_attr( $sku ) . '">' . esc_html__( 'Find my size', 'fitverse' ) . '</button>';
		if ( $sizes && isset( $sizes[ $sku ] ) ) {
			/* translators: %s: size label, e.g. M */
			echo ' <span class="fitverse-size-tag" data-fitverse-size="' . esc_attr( $sizes[ $sku ]['size'] ) . '">' . esc_html( sprintf( __( 'Your size: %s', 'fitverse' ), $sizes[ $sku ]['size'] ) ) . '</span>';
		} elseif ( null === $sizes && self::fitid_ready() ) {
			echo self::connect_link();   // phpcs:ignore WordPress.Security.EscapeOutput -- escaped inside
		}
		echo '</div>';
	}

	private static function connect_link() {
		$url = add_query_arg( array( 'fitverse' => 'connect', 'return' => rawurlencode( self::current_url() ) ), home_url( '/' ) );
		$url = is_user_logged_in() ? wp_nonce_url( $url, 'fitverse-connect' ) : wp_login_url( self::current_url() );
		return '<a class="fitverse-connect" href="' . esc_url( $url ) . '">' . esc_html__( 'See my size on every product (Fit ID)', 'fitverse' ) . '</a>';
	}

	private static function current_url() {
		$uri = isset( $_SERVER['REQUEST_URI'] ) ? wp_unslash( $_SERVER['REQUEST_URI'] ) : '/';   // phpcs:ignore WordPress.Security.ValidatedSanitizedInput
		return home_url( sanitize_text_field( $uri ) );
	}

	public static function prefetch_list() {
		if ( '1' !== self::settings()['lists'] || ! is_user_logged_in() ) {
			return;
		}
		$skus = array();
		foreach ( (array) $GLOBALS['wp_query']->posts as $post ) {
			$p = wc_get_product( $post );
			if ( $p && $p->get_sku() ) {
				$skus[] = $p->get_sku();
			}
		}
		self::sizes( $skus );
	}

	public static function list_badge() {
		global $product;
		if ( '1' !== self::settings()['lists'] || ! $product || ! $product->get_sku() || null === self::$sizes ) {
			return;
		}
		$sku = $product->get_sku();
		if ( isset( self::$sizes[ $sku ] ) ) {
			/* translators: %s: size label */
			echo '<span class="fitverse-size-tag">' . esc_html( sprintf( __( 'Your size: %s', 'fitverse' ), self::$sizes[ $sku ]['size'] ) ) . '</span>';
		}
	}

	/* ------------------------------------------------------------------ connect / callback / disconnect */

	private static function safe_return() {
		$r = isset( $_GET['return'] ) ? esc_url_raw( wp_unslash( $_GET['return'] ) ) : '';   // phpcs:ignore WordPress.Security
		return wp_validate_redirect( $r, wc_get_page_permalink( 'shop' ) );
	}

	public static function actions() {
		$do = isset( $_GET['fitverse'] ) ? sanitize_key( $_GET['fitverse'] ) : '';   // phpcs:ignore WordPress.Security.NonceVerification
		if ( 'connect' === $do ) {
			if ( ! is_user_logged_in() ) {
				wp_safe_redirect( wp_login_url( self::safe_return() ) );
				exit;
			}
			check_admin_referer( 'fitverse-connect' );
			if ( ! self::fitid_ready() ) {
				wp_die( esc_html__( 'Fit ID is not set up on this shop yet.', 'fitverse' ) );
			}
			$verifier = FitVerse_Client::verifier();
			$state    = FitVerse_Client::state();
			update_user_meta( get_current_user_id(), self::PKCE, self::encrypt( wp_json_encode( array( 'state' => $state, 'verifier' => $verifier, 'return' => self::safe_return(), 'exp' => time() + 600 ) ) ) );
			// FitVerse is another site: wp_redirect, with the address built from the saved setting only
			wp_redirect( self::client()->authorize_url( self::redirect_uri(), $state, $verifier ) );   // phpcs:ignore WordPress.Security.SafeRedirect
			exit;
		}
		if ( 'disconnect' === $do && is_user_logged_in() ) {
			check_admin_referer( 'fitverse-disconnect' );
			self::disconnect( get_current_user_id() );
			self::notice( __( 'Fit ID disconnected. This shop can no longer see your size.', 'fitverse' ), 'success' );
			wp_safe_redirect( wc_get_page_permalink( 'myaccount' ) );
			exit;
		}
	}

	/** FitVerse sends the shopper back here: /wc-api/fitverse/?code=…&state=… */
	public static function callback() {
		$user = get_current_user_id();
		if ( ! $user ) {
			wp_safe_redirect( wc_get_page_permalink( 'myaccount' ) );
			exit;
		}
		$p = json_decode( self::decrypt( get_user_meta( $user, self::PKCE, true ) ), true );
		delete_user_meta( $user, self::PKCE );                                   // one use
		$state = isset( $_GET['state'] ) ? sanitize_text_field( wp_unslash( $_GET['state'] ) ) : '';   // phpcs:ignore WordPress.Security.NonceVerification -- the OAuth state is the check
		$back  = is_array( $p ) && ! empty( $p['return'] ) ? wp_validate_redirect( $p['return'], wc_get_page_permalink( 'shop' ) ) : wc_get_page_permalink( 'shop' );
		if ( ! is_array( $p ) || ! hash_equals( (string) $p['state'], $state ) || $p['exp'] < time() ) {
			self::notice( __( 'That Fit ID link had expired. Please try again.', 'fitverse' ), 'error' );
		} elseif ( isset( $_GET['error'] ) ) {                                   // phpcs:ignore WordPress.Security.NonceVerification
			self::notice( __( 'No problem: nothing was shared.', 'fitverse' ), 'notice' );
		} else {
			try {
				$code = isset( $_GET['code'] ) ? sanitize_text_field( wp_unslash( $_GET['code'] ) ) : '';   // phpcs:ignore WordPress.Security.NonceVerification
				self::save_tokens( $user, self::client()->exchange( $code, self::redirect_uri(), $p['verifier'] ) );
				self::notice( __( 'Fit ID connected. You’ll see your size on every product.', 'fitverse' ), 'success' );
			} catch ( FitVerse_Error $e ) {
				self::notice( __( 'FitVerse could not connect just now. Please try again.', 'fitverse' ), 'error' );
			}
		}
		wp_safe_redirect( $back );
		exit;
	}

	public static function disconnect( $user_id ) {
		$t = self::tokens( $user_id );
		self::save_tokens( $user_id, null );
		if ( $t && self::fitid_ready() ) {
			try {
				self::client()->revoke( $t['refresh'] ? $t['refresh'] : $t['access'] );
			} catch ( FitVerse_Error $e ) {
				// the tokens are gone from this shop either way
			}
		}
	}

	public static function forget_user( $user_id ) {
		self::disconnect( $user_id );
		delete_user_meta( $user_id, self::PKCE );
	}

	public static function account_box() {
		if ( ! self::fitid_ready() ) {
			return;
		}
		$on = (bool) self::tokens( get_current_user_id() );
		echo '<h3>' . esc_html__( 'FitVerse Fit ID', 'fitverse' ) . '</h3><p>';
		if ( $on ) {
			esc_html_e( 'Connected: you see your size on every product. This shop never receives your measurements.', 'fitverse' );
			echo ' <a href="' . esc_url( wp_nonce_url( add_query_arg( 'fitverse', 'disconnect', home_url( '/' ) ), 'fitverse-disconnect' ) ) . '">' . esc_html__( 'Disconnect', 'fitverse' ) . '</a>';
		} else {
			esc_html_e( 'Not connected.', 'fitverse' );
			echo self::connect_link();   // phpcs:ignore WordPress.Security.EscapeOutput -- escaped inside
		}
		echo '</p>';
	}

	/* ------------------------------------------------------------------ results: orders and refunds */

	public static function sales_ready() {
		$s = self::settings();
		return $s['base'] && $s['sales_key'];
	}

	/** "SKU:SIZE,SKU:SIZE" from the widget's fv_sized cookie, checked and limited. */
	public static function parse_sized( $value ) {
		$out = array();
		foreach ( array_slice( explode( ',', (string) $value ), 0, 30 ) as $pair ) {
			$at = strrpos( $pair, ':' );
			if ( false === $at ) {
				continue;
			}
			$sku  = trim( substr( $pair, 0, $at ) );
			$size = strtoupper( trim( substr( $pair, $at + 1 ) ) );
			if ( preg_match( '#^[A-Za-z0-9._/\- ]{1,64}$#', $sku ) && preg_match( '#^[A-Za-z0-9.+/ \-]{1,12}$#', $size ) ) {
				$out[ $sku ] = $size;
			}
		}
		return $out;
	}

	/** At checkout: keep which products the shopper saw their size for, on the order. */
	public static function capture_sized( $order, $posted = null, $order_obj = null ) {
		$order = $order_obj ? $order_obj : ( is_object( $order ) ? $order : wc_get_order( $order ) );
		if ( ! $order || ! isset( $_COOKIE['fv_sized'] ) ) {
			return;
		}
		$map = self::parse_sized( rawurldecode( sanitize_text_field( wp_unslash( $_COOKIE['fv_sized'] ) ) ) );   // phpcs:ignore WordPress.Security.ValidatedSanitizedInput
		if ( $map ) {
			$order->update_meta_data( self::SIZED, wp_json_encode( $map ) );
			$order->save();
		}
	}

	/** The FitVerse product SKU and the size for an order item (variations: the parent's SKU and its size option). */
	public static function item_sku_size( $item ) {
		$product = $item->get_product();
		if ( ! $product ) {
			return array( '', '' );
		}
		$sku    = $product->get_sku();
		$parent = $product->get_parent_id() ? wc_get_product( $product->get_parent_id() ) : null;
		if ( $parent && $parent->get_sku() ) {
			$sku = $parent->get_sku();
		}
		$size = '';
		foreach ( array( 'pa_size', 'size', 'pa_sizes', 'sizes' ) as $attr ) {
			$size = (string) $product->get_attribute( $attr );
			if ( '' !== $size ) {
				break;
			}
		}
		if ( '' === $size && $parent && $product->get_sku() && 0 === strpos( $product->get_sku(), $sku ) ) {
			$size = ltrim( substr( $product->get_sku(), strlen( $sku ) ), '-_/ ' );   // KUR-001-M -> M
		}
		return array( $sku, strtoupper( trim( $size ) ) );
	}

	/** One order's whole current state, as FitVerse keeps it: null when there is nothing to send yet
	 *  (unpaid: pending, on hold, a checkout draft). Never anything about the customer. */
	public static function order_payload( $order ) {
		$status = (string) $order->get_status();
		$number = (string) $order->get_order_number();
		if ( in_array( $status, self::VOID, true ) ) {
			return array( 'orderId' => $number, 'state' => 'void', 'source' => 'woocommerce' );
		}
		if ( ! in_array( $status, apply_filters( 'fitverse_paid_statuses', self::PAID ), true ) ) {
			return null;
		}
		$checked = json_decode( (string) $order->get_meta( self::SIZED ), true );
		// Why each item came back: the reason on the first refund that lists it.
		$why      = array();
		$no_items = array();
		$refunds  = $order->get_refunds();
		foreach ( $refunds as $refund ) {
			$listed = false;
			$reason = self::refund_reason( $refund );
			foreach ( $refund->get_items() as $ritem ) {
				$of = (int) $ritem->get_meta( '_refunded_item_id' );
				if ( $of && '' !== $reason && ! isset( $why[ $of ] ) ) {
					$why[ $of ] = $reason;
				}
				$listed = true;
			}
			if ( ! $listed ) {
				$no_items[] = $refund;                          // money back without naming items
			}
		}
		$lines = array();
		foreach ( $order->get_items() as $item_id => $item ) {
			list( $sku, $size ) = self::item_sku_size( $item );
			if ( '' === $sku || '' === $size ) {
				continue;                                       // not a sized product
			}
			$qty     = (int) $item->get_quantity();
			$lines[] = array(
				'sku'          => $sku,
				'size'         => $size,
				'qty'          => $qty,
				'price'        => round( (float) $order->get_item_subtotal( $item, false, false ), 2 ),
				'returned'     => min( $qty, abs( (int) $order->get_qty_refunded_for_item( $item_id ) ) ),
				'returnReason' => isset( $why[ $item_id ] ) ? substr( $why[ $item_id ], 0, 120 ) : null,
			);
		}
		if ( ! $lines ) {
			return null;
		}
		$reason = '';
		foreach ( $no_items as $refund ) {
			$reason = '' !== $reason ? $reason : self::refund_reason( $refund );
		}
		$reason = '' !== $reason ? substr( $reason, 0, 120 ) : null;
		if ( 'refunded' === $status && $refunds ) {
			// Fully refunded (often by changing the status, which lists no items): everything came back.
			// With no refund left (staff deleted it, and WooCommerce leaves the status as it was), nothing did.
			foreach ( $lines as $i => $line ) {
				$lines[ $i ]['returned']     = $line['qty'];
				$lines[ $i ]['returnReason'] = $line['returnReason'] ? $line['returnReason'] : $reason;
			}
		} elseif ( $no_items && 1 === count( $lines ) && 1 === $lines[0]['qty'] && 0 === $lines[0]['returned'] ) {
			// One item, and money back that doesn't name it: a return if at least half its price came
			// back (less than that is usually shipping or a discount).
			$back = 0.0;
			foreach ( $no_items as $refund ) {
				$back += (float) $refund->get_amount();
			}
			if ( $back >= 0.5 * $lines[0]['price'] ) {
				$lines[0]['returned']     = 1;
				$lines[0]['returnReason'] = $reason;
			}
		}
		$created = $order->get_date_created();
		return array(
			'orderId'         => $number,
			'orderedAt'       => $created ? $created->format( 'c' ) : null,
			'lines'           => array_slice( $lines, 0, 100 ),
			'checked'         => is_array( $checked ) ? $checked : new stdClass(),
			'source'          => 'woocommerce',
			'state'           => 'paid',
			'returnsIncluded' => true,
		);
	}

	/** What the shop wrote as the refund's reason. WooCommerce's own text for a refund it made when the
	 *  order was set to Refunded ("Order fully refunded.") says nothing about why, so it counts as none. */
	public static function refund_reason( $refund ) {
		$reason = trim( (string) $refund->get_reason() );
		if ( 'Order fully refunded.' === $reason || ( function_exists( '__' ) && __( 'Order fully refunded.', 'woocommerce' ) === $reason ) ) {
			return '';
		}
		return $reason;
	}

	/** @var array|null the last reply from FitVerse to an order or refund report (for troubleshooting) */
	public static $last_reply = null;

	/** @var array order ids changed during this page load, sent once at the end */
	private static $queue = array();

	/** @var array order ids to send even if they look unchanged (restored from the bin) */
	private static $force = array();

	private static function sales_call( $method, $path, $data = null ) {
		$s = self::settings();
		return self::$last_reply = self::http(
			$method,
			$s['base'] . '/api/v1' . $path,
			array( 'Content-Type' => 'application/json', 'Authorization' => 'Bearer ' . self::decrypt( $s['sales_key'] ), 'X-FitVerse-Site' => home_url( '/' ) ),
			null === $data ? null : wp_json_encode( $data )
		);
	}

	/**
	 * "Check connection": does FitVerse accept the secret key, and for which brand? Changes nothing.
	 * Returns array( 'ok' => bool, 'text' => what to show the shop admin ).
	 */
	public static function check_connection() {
		$s = self::settings();
		if ( ! self::sales_ready() ) {
			return array( 'ok' => false, 'text' => __( 'Add the FitVerse address and a secret key first.', 'fitverse' ) );
		}
		$r = self::sales_call( 'POST', '/sales/ping', new stdClass() );
		if ( null === $r ) {
			/* translators: %s: the FitVerse address */
			return array( 'ok' => false, 'text' => sprintf( __( 'Couldn’t reach FitVerse at %s. Check the address, or try again in a minute.', 'fitverse' ), $s['base'] ) );
		}
		$body = json_decode( $r['body'], true );
		if ( 200 === $r['status'] && is_array( $body ) && ! empty( $body['ok'] ) ) {
			/* translators: %s: the brand's name on FitVerse */
			$text = sprintf( __( 'Connected: orders go to “%s” on FitVerse.', 'fitverse' ), (string) $body['brand'] );
			if ( 'test' === ( $body['mode'] ?? '' ) ) {
				$text .= ' ' . __( 'This is a test key: use a live key (sk_live_…) when you open the shop to customers.', 'fitverse' );
			}
			if ( ! empty( $body['update'] ) ) {
				/* translators: %s: newest plugin version */
				$text .= ' ' . sprintf( __( 'A newer plugin (%s) is available in Brand Hub → Results.', 'fitverse' ), (string) $body['latest'] );
			}
			return array( 'ok' => true, 'text' => $text );
		}
		if ( 401 === $r['status'] ) {
			return array( 'ok' => false, 'text' => __( 'FitVerse doesn’t accept this secret key. Copy a new one from Brand Hub → Website & keys and paste it above.', 'fitverse' ) );
		}
		/* translators: %d: HTTP status */
		return array( 'ok' => false, 'text' => sprintf( __( 'FitVerse answered %d. Try again in a minute.', 'fitverse' ), (int) $r['status'] ) );
	}

	/** Settings → FitVerse → "Check connection". */
	public static function start_check() {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'You can’t do that.', 'fitverse' ) );
		}
		check_admin_referer( 'fitverse-check' );
		set_transient( 'fitverse_check', self::check_connection() + array( 'at' => time() ), 600 );
		wp_safe_redirect( admin_url( 'options-general.php?page=fitverse' ) );
		exit;
	}

	private static function save_meta( $order ) {
		if ( method_exists( $order, 'save_meta_data' ) ) {
			$order->save_meta_data();
		} else {
			$order->save();
		}
	}

	/** Something about an order changed: send it once, when the page is done. */
	public static function queue_sync( $order_id ) {
		$order_id = (int) $order_id;
		if ( $order_id > 0 && self::sales_ready() ) {
			self::$queue[ $order_id ] = true;
		}
	}

	public static function flush_queue() {
		$ids         = array_keys( self::$queue );
		self::$queue = array();
		foreach ( $ids as $id ) {
			self::sync_order( $id );
		}
		self::$queue = array();                             // our own meta save queues the order again: ignore
	}

	/** Restored from the bin: FitVerse removed it, so send it again even though it looks unchanged
	 *  (with orders stored as posts, WordPress saves the order again during the move to the bin and
	 *  keeps the old "already sent" mark; found in a real shop, Phase 23). */
	public static function restored( $order_id ) {
		self::$force[ (int) $order_id ] = true;
		self::queue_sync( $order_id );
	}

	public static function refund_deleted( $refund_id, $order_id ) {
		self::queue_sync( $order_id );
	}

	/**
	 * Send an order's current state. Returns 'sent', 'same' (FitVerse already has it), 'skip'
	 * (nothing to send), 'refused' (FitVerse won't take it, e.g. the key was revoked) or 'retry'
	 * (FitVerse unreachable: tried again later).
	 */
	public static function sync_order( $order_id, $attempt = 0 ) {
		$order = self::sales_ready() ? wc_get_order( $order_id ) : null;
		if ( ! $order || ! method_exists( $order, 'get_refunds' ) ) {
			return 'skip';                                  // not an order (a refund, or a post of another kind)
		}
		$payload = self::order_payload( $order );
		if ( null === $payload ) {
			return 'skip';
		}
		$was = (string) $order->get_meta( self::STATE );
		if ( 'void' === $payload['state'] && '' === $was && ! $order->get_meta( self::SENT ) ) {
			return 'skip';                                  // never sent, nothing to remove
		}
		$print = md5( wp_json_encode( $payload ) );
		if ( $print === $was && empty( self::$force[ (int) $order_id ] ) ) {
			return 'same';
		}
		unset( self::$force[ (int) $order_id ] );
		$r = self::sales_call( 'POST', '/sales', $payload );
		if ( $r && $r['status'] >= 200 && $r['status'] < 300 ) {
			$order->update_meta_data( self::STATE, $print );
			if ( 'void' === $payload['state'] ) {
				$order->delete_meta_data( self::SENT );
			}
			self::save_meta( $order );
			return 'sent';
		}
		if ( $r && $r['status'] >= 400 && $r['status'] < 500 && 429 !== $r['status'] ) {
			return 'refused';
		}
		self::schedule( self::RETRY, array( (int) $order_id, (int) $attempt + 1 ), $attempt );
		return 'retry';
	}

	public static function retry( $order_id, $attempt = 1 ) {
		return self::sync_order( $order_id, $attempt );
	}

	/** An order going to the bin or being deleted: tell FitVerse now, while its number can still be read. */
	public static function order_leaving( $order_id ) {
		$order = self::sales_ready() ? wc_get_order( $order_id ) : null;
		if ( ! $order || ! method_exists( $order, 'get_refunds' ) || ( '' === (string) $order->get_meta( self::STATE ) && ! $order->get_meta( self::SENT ) ) ) {
			return;
		}
		unset( self::$queue[ (int) $order_id ] );
		self::retry_void( (string) $order->get_order_number(), 0 );
		$order->delete_meta_data( self::STATE );
		$order->delete_meta_data( self::SENT );
		self::save_meta( $order );                          // restored from the bin: sent again as new
	}

	public static function retry_void( $number, $attempt = 0 ) {
		$r = self::sales_call( 'POST', '/sales', array( 'orderId' => (string) $number, 'state' => 'void', 'source' => 'woocommerce' ) );
		if ( ! $r || $r['status'] >= 500 || 429 === $r['status'] ) {
			self::schedule( self::RETRY_VOID, array( (string) $number, (int) $attempt + 1 ), $attempt );
			return false;
		}
		return $r['status'] < 300;
	}

	/** Try again later, waiting longer each time; after a day, stop. */
	private static function schedule( $hook, $args, $attempt ) {
		if ( $attempt >= count( self::DELAYS ) ) {
			return false;
		}
		$when = time() + self::DELAYS[ $attempt ];
		if ( function_exists( 'as_schedule_single_action' ) ) {      // WooCommerce's Action Scheduler
			as_schedule_single_action( $when, $hook, $args, 'fitverse' );
		} else {
			wp_schedule_single_event( $when, $hook, $args );
		}
		return true;
	}

	/** Settings → FitVerse → "Send the last 60 days of orders". */
	public static function start_backfill() {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'You can’t do that.', 'fitverse' ) );
		}
		check_admin_referer( 'fitverse-backfill' );
		update_option( self::PROGRESS, array( 'since' => time() - self::BACKFILL_DAYS * DAY_IN_SECONDS, 'sent' => 0, 'same' => 0, 'failed' => 0, 'finished' => false ), false );
		if ( function_exists( 'as_enqueue_async_action' ) ) {
			as_enqueue_async_action( self::BACKFILL, array( 1 ), 'fitverse' );
		} else {
			self::backfill_page( 1 );
		}
		wp_safe_redirect( admin_url( 'options-general.php?page=fitverse' ) );
		exit;
	}

	/** One page of past paid orders, oldest first; the next page follows until there are no more. */
	public static function backfill_page( $page = 1 ) {
		$p = get_option( self::PROGRESS, array() );
		if ( ! $p || ! self::sales_ready() ) {
			return;
		}
		$ids = wc_get_orders(
			array(
				'limit'        => self::BACKFILL_PAGE,
				'page'         => (int) $page,
				'status'       => array_map( function ( $s ) { return 'wc-' . $s; }, self::PAID ),
				'date_created' => '>' . (int) $p['since'],
				'orderby'      => 'ID',
				'order'        => 'ASC',
				'return'       => 'ids',
			)
		);
		foreach ( $ids as $id ) {
			$r = self::sync_order( $id );
			if ( 'sent' === $r || 'same' === $r ) {
				$p['sent']++;
				$p['same'] += 'same' === $r ? 1 : 0;
			} elseif ( 'retry' === $r || 'refused' === $r ) {
				$p['failed']++;
			}
		}
		$more          = count( $ids ) >= self::BACKFILL_PAGE;
		$p['finished'] = ! $more;
		update_option( self::PROGRESS, $p, false );
		if ( $more ) {
			if ( function_exists( 'as_enqueue_async_action' ) ) {
				as_enqueue_async_action( self::BACKFILL, array( (int) $page + 1 ), 'fitverse' );
			} else {
				self::backfill_page( (int) $page + 1 );
			}
		}
	}

	/* Plugin 1.1 names, kept for anything that called them. */
	public static function report_order( $order_id ) {
		return 'sent' === self::sync_order( $order_id );
	}

	public static function report_cancel( $order_id ) {
		self::sync_order( $order_id );
	}

	private static function notice( $msg, $type ) {
		if ( function_exists( 'wc_add_notice' ) && WC()->session ) {
			wc_add_notice( $msg, $type );
		}
	}
}

add_action( 'plugins_loaded', array( 'FitVerse_WC', 'init' ) );
