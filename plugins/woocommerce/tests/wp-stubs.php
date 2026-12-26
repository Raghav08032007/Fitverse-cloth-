<?php
/**
 * The few WordPress / WooCommerce functions the plugin uses, as in-memory stand-ins, so the
 * plugin's own code runs for real against a live FitVerse API. HTTP is real (curl).
 */
define( 'ABSPATH', __DIR__ . '/' );

class Redirected extends Exception {
	public $url;
	public function __construct( $url ) { parent::__construct( 'redirect' ); $this->url = $url; }
}
class Died extends Exception {}

$GLOBALS['_opts'] = array();
$GLOBALS['_meta'] = array();
$GLOBALS['_user'] = 0;
$GLOBALS['_notices'] = array();
$GLOBALS['_hooks'] = array();
$GLOBALS['_http_log'] = array();

function add_action( $h, $cb, $p = 10, $a = 1 ) { $GLOBALS['_hooks'][ $h ][] = $cb; }
function add_filter( $h, $cb, $p = 10, $a = 1 ) { $GLOBALS['_hooks'][ $h ][] = $cb; }
function get_option( $k, $d = false ) { return array_key_exists( $k, $GLOBALS['_opts'] ) ? $GLOBALS['_opts'][ $k ] : $d; }
function update_option( $k, $v ) { $GLOBALS['_opts'][ $k ] = $v; return true; }
function delete_option( $k ) { unset( $GLOBALS['_opts'][ $k ] ); return true; }
function wp_parse_args( $a, $d ) { return array_merge( $d, (array) $a ); }
function get_user_meta( $u, $k, $single = false ) { return isset( $GLOBALS['_meta'][ $u ][ $k ] ) ? $GLOBALS['_meta'][ $u ][ $k ] : ''; }
function update_user_meta( $u, $k, $v ) { $GLOBALS['_meta'][ $u ][ $k ] = $v; return true; }
function delete_user_meta( $u, $k ) { unset( $GLOBALS['_meta'][ $u ][ $k ] ); return true; }
function delete_metadata( $type, $id, $k, $v = '', $all = false ) { foreach ( $GLOBALS['_meta'] as $u => $m ) { unset( $GLOBALS['_meta'][ $u ][ $k ] ); } return true; }
function get_current_user_id() { return $GLOBALS['_user']; }
function is_user_logged_in() { return $GLOBALS['_user'] > 0; }
function wp_salt( $s = 'auth' ) { return 'test-salt-0123456789-abcdefghijklmnopqrstuvwxyz'; }
function wp_json_encode( $v ) { return json_encode( $v ); }
function esc_html( $s ) { return htmlspecialchars( (string) $s, ENT_QUOTES, 'UTF-8' ); }
function esc_attr( $s ) { return htmlspecialchars( (string) $s, ENT_QUOTES, 'UTF-8' ); }
function esc_url( $s ) { return htmlspecialchars( (string) $s, ENT_QUOTES, 'UTF-8' ); }
function esc_url_raw( $s, $p = null ) { $s = trim( (string) $s ); return preg_match( '#^https?://#i', $s ) ? $s : ''; }
function __( $s, $d = null ) { return $s; }
function esc_html__( $s, $d = null ) { return esc_html( $s ); }
function esc_attr__( $s, $d = null ) { return esc_attr( $s ); }
function esc_html_e( $s, $d = null ) { echo esc_html( $s ); }
function untrailingslashit( $s ) { return rtrim( $s, '/\\' ); }
function sanitize_key( $s ) { return preg_replace( '/[^a-z0-9_\-]/', '', strtolower( (string) $s ) ); }
function sanitize_text_field( $s ) { return trim( strip_tags( (string) $s ) ); }
function wp_unslash( $s ) { return $s; }
function add_settings_error( $a, $b, $m ) { $GLOBALS['_notices'][] = array( 'settings', $m ); }
function plugin_basename( $f ) { return basename( dirname( $f ) ) . '/' . basename( $f ); }
function home_url( $p = '' ) { return 'http://localhost:8099' . $p; }
function wp_login_url( $r = '' ) { return 'http://localhost:8099/wp-login.php?redirect_to=' . rawurlencode( $r ); }
function add_query_arg( $args, $url, $url3 = null ) { if ( ! is_array( $args ) ) { $args = array( $args => $url ); $url = $url3; } return $url . ( strpos( $url, '?' ) === false ? '?' : '&' ) . implode( '&', array_map( function ( $k, $v ) { return $k . '=' . $v; }, array_keys( (array) $args ), (array) $args ) ); }
function wp_nonce_url( $u, $a ) { return $u . '&_wpnonce=test'; }
function check_admin_referer( $a ) { return true; }
function wp_redirect( $u ) { throw new Redirected( $u ); }
function wp_safe_redirect( $u ) { if ( 0 !== strpos( $u, 'http://localhost:8099' ) ) { throw new Exception( 'unsafe redirect ' . $u ); } throw new Redirected( $u ); }
function wp_validate_redirect( $u, $fallback = '' ) { return 0 === strpos( (string) $u, 'http://localhost:8099' ) ? $u : $fallback; }
function wp_die( $m ) { throw new Died( $m ); }
function wc_get_page_permalink( $p ) { return 'http://localhost:8099/' . $p . '/'; }
function wc_add_notice( $m, $t ) { $GLOBALS['_notices'][] = array( $t, $m ); }
function is_wp_error( $r ) { return $r instanceof WP_Error; }
class WP_Error { public $m; public function __construct( $m ) { $this->m = $m; } }
class Fake_WC { public $session = true; public function api_request_url( $n ) { return 'http://localhost:8099/wc-api/' . $n . '/'; } }
function WC() { static $wc; return $wc ?: ( $wc = new Fake_WC() ); }
class Fake_Product { private $sku; public function __construct( $s ) { $this->sku = $s; } public function get_sku() { return $this->sku; } }
function wc_get_product( $p ) { return is_object( $p ) ? $p : ( isset( $GLOBALS['_products'][ $p ] ) ? $GLOBALS['_products'][ $p ] : null ); }

/** Orders for the results reporting: just what the plugin reads. */
class Fake_Catalog_Product {
	private $sku; private $id; private $parent; private $attrs;
	public function __construct( $id, $sku, $parent = 0, $attrs = array() ) { $this->id = $id; $this->sku = $sku; $this->parent = $parent; $this->attrs = $attrs; $GLOBALS['_products'][ $id ] = $this; }
	public function get_sku() { return $this->sku; }
	public function get_parent_id() { return $this->parent; }
	public function get_attribute( $a ) { return isset( $this->attrs[ $a ] ) ? $this->attrs[ $a ] : ''; }
}
class Fake_Item {
	private $p; private $q; public $price; public $meta = array();
	public function __construct( $p, $q, $price, $refunds_item = 0 ) { $this->p = $p; $this->q = $q; $this->price = $price; if ( $refunds_item ) { $this->meta['_refunded_item_id'] = $refunds_item; } }
	public function get_product() { return $this->p; }
	public function get_quantity() { return $this->q; }
	public function get_meta( $k ) { return isset( $this->meta[ $k ] ) ? $this->meta[ $k ] : ''; }
}
class Fake_Order {
	public $id; private $num; public $items; private $meta = array(); public $saved = 0; private $reason; public $status = 'processing'; public $refunds = array(); public $amount = 0.0;
	public function __construct( $id, $num, $items, $reason = '', $status = 'processing' ) {
		$this->id = $id; $this->num = $num; $this->reason = $reason; $this->status = $status; $GLOBALS['_orders'][ $id ] = $this;
		$this->items = array(); $i = 0;
		foreach ( $items as $it ) { $this->items[ $id * 100 + ( ++$i ) ] = $it; }     // WooCommerce keys items by their id
	}
	public function get_items() { return $this->items; }
	public function item_id( $n ) { return array_keys( $this->items )[ $n ]; }
	public function get_order_number() { return $this->num; }
	public function get_status() { return $this->status; }
	public function get_date_created() { return new DateTime( '2026-12-02T11:30:00+05:30' ); }
	public function get_item_subtotal( $item, $tax = false, $round = true ) { return $item->price; }
	public function get_meta( $k ) { return isset( $this->meta[ $k ] ) ? $this->meta[ $k ] : ''; }
	public function update_meta_data( $k, $v ) { $this->meta[ $k ] = $v; }
	public function delete_meta_data( $k ) { unset( $this->meta[ $k ] ); }
	public function save() { $this->saved++; }
	public function save_meta_data() { $this->saved++; }
	public function get_reason() { return $this->reason; }
	public function get_amount() { return $this->amount; }
	public function get_refunds() { return $this->refunds; }
	/** A refund: [[item number, quantity], ...] (none: money back only), its reason and amount. */
	public function refund( $what, $reason = '', $amount = 0.0 ) {
		$items = array();
		foreach ( $what as $w ) { $items[] = new Fake_Item( $this->items[ $this->item_id( $w[0] ) ]->get_product(), -$w[1], 0, $this->item_id( $w[0] ) ); }
		$r = new Fake_Refund_Order( $items, $reason, $amount );
		array_unshift( $this->refunds, $r );                                         // WooCommerce lists the newest first
		return $r;
	}
	public function get_qty_refunded_for_item( $item_id ) {
		$q = 0;
		foreach ( $this->refunds as $r ) { foreach ( $r->get_items() as $it ) { if ( (int) $it->get_meta( '_refunded_item_id' ) === (int) $item_id ) { $q += $it->get_quantity(); } } }
		return $q;                                                                    // negative, as in WooCommerce
	}
}
/** A refund object: no get_refunds(), so the plugin never treats it as an order. */
class Fake_Refund_Order {
	private $items; private $reason; private $amount;
	public function __construct( $items, $reason, $amount ) { $this->items = $items; $this->reason = $reason; $this->amount = $amount; }
	public function get_items() { return $this->items; }
	public function get_reason() { return $this->reason; }
	public function get_amount() { return $this->amount; }
}
function wc_get_orders( $q ) {
	$want = array_map( function ( $s ) { return substr( $s, 3 ); }, $q['status'] );
	$ids  = array();
	foreach ( $GLOBALS['_orders'] as $id => $o ) { if ( $o instanceof Fake_Order && in_array( $o->status, $want, true ) ) { $ids[] = $id; } }
	sort( $ids );
	return array_slice( $ids, ( $q['page'] - 1 ) * $q['limit'], $q['limit'] );
}
$GLOBALS['_scheduled'] = array();
function wp_schedule_single_event( $when, $hook, $args ) { $GLOBALS['_scheduled'][] = array( $when - time(), $hook, $args ); return true; }
function apply_filters( $h, $v ) { return $v; }
function current_user_can( $c ) { return $GLOBALS['_user'] === 1; }
function admin_url( $p = '' ) { return 'http://localhost:8099/wp-admin/' . $p; }
if ( ! defined( 'DAY_IN_SECONDS' ) ) { define( 'DAY_IN_SECONDS', 86400 ); }
function wc_get_order( $id ) { return isset( $GLOBALS['_orders'][ $id ] ) ? $GLOBALS['_orders'][ $id ] : false; }

function wp_remote_request( $url, $args ) {
	if ( ! empty( $GLOBALS['_pace'] ) ) { usleep( $GLOBALS['_pace'] ); }   // eval: a real shop's pace
	$ch = curl_init( $url );
	$h  = array();
	foreach ( (array) $args['headers'] as $k => $v ) { $h[] = "$k: $v"; }
	curl_setopt_array( $ch, array( CURLOPT_CUSTOMREQUEST => $args['method'], CURLOPT_HTTPHEADER => $h, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => $args['timeout'], CURLOPT_RESOLVE => $GLOBALS['_resolve'], CURLOPT_USERAGENT => $args['user-agent'] ?? 'WordPress' ) );
	if ( null !== $args['body'] ) { curl_setopt( $ch, CURLOPT_POSTFIELDS, $args['body'] ); }
	$body = curl_exec( $ch );
	if ( false === $body ) { return new WP_Error( curl_error( $ch ) ); }
	$GLOBALS['_http_log'][] = $args['method'] . ' ' . parse_url( $url, PHP_URL_PATH );
	return array( 'code' => curl_getinfo( $ch, CURLINFO_RESPONSE_CODE ), 'body' => $body );
}
function wp_remote_retrieve_response_code( $r ) { return $r['code']; }
function wp_remote_retrieve_body( $r ) { return $r['body']; }
function set_transient( $k, $v, $t = 0 ) { $GLOBALS['_opts'][ "_transient_$k" ] = $v; return true; }
function get_transient( $k ) { return $GLOBALS['_opts'][ "_transient_$k" ] ?? false; }
function delete_transient( $k ) { unset( $GLOBALS['_opts'][ "_transient_$k" ] ); return true; }
