<?php
/**
 * Phase 22 evaluation: the same shop history goes through the WooCommerce plugin 1.2 (whole order
 * state, retries, past orders) and through plugin 1.1's logic (kept below as Old_WC, as it was), each
 * into its own FitVerse brand on the live dev API. Writes what really happened to
 * tests/out/eval22-truth.json; api/eval_phase22.py compares FitVerse's stored sales with it.
 *
 * Run:  php tests/eval_phase22.php host.docker.internal
 */
require __DIR__ . '/wp-stubs.php';
require __DIR__ . '/../fitverse-woocommerce/fitverse-woocommerce.php';

$BASE                = 'http://localhost:5180';
$GLOBALS['_resolve'] = isset( $argv[1] ) ? array( 'localhost:5180:' . gethostbyname( $argv[1] ) ) : array();
$DEAD                = 'http://localhost:9';            // FitVerse "down"
mt_srand( isset( $argv[2] ) ? (int) $argv[2] : 22 );
$GLOBALS['_pace'] = 80000;                           // 80 ms between calls: under each shop's allowance

class Browser {
	private $jar;
	public function __construct() { $this->jar = tempnam( sys_get_temp_dir(), 'fv' ); }
	public function call( $method, $path, $data = null ) {
		$ch = curl_init( $GLOBALS['BASE'] . '/api/v1' . $path );
		curl_setopt_array( $ch, array( CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_COOKIEJAR => $this->jar, CURLOPT_COOKIEFILE => $this->jar,
			CURLOPT_HTTPHEADER => array( 'Content-Type: application/json' ), CURLOPT_RESOLVE => $GLOBALS['_resolve'] ) );
		if ( null !== $data ) { curl_setopt( $ch, CURLOPT_POSTFIELDS, json_encode( $data ) ); }
		$body = curl_exec( $ch );
		return array( curl_getinfo( $ch, CURLINFO_RESPONSE_CODE ), json_decode( $body, true ) );
	}
}
function must( $r, $what ) { if ( $r[0] >= 300 ) { fwrite( STDERR, "$what: {$r[0]} " . json_encode( $r[1] ) . "\n" ); exit( 2 ); } return $r[1]; }

/** Plugin 1.1's order and refund reporting, unchanged: the baseline. */
class Old_WC {
	public static $key  = '';
	public static $base = '';
	const SENT = '_fitverse_reported_old';
	private static function call( $method, $path, $data = null ) {
		return FitVerse_WC::http( $method, self::$base . '/api/v1' . $path, array( 'Content-Type' => 'application/json', 'Authorization' => 'Bearer ' . self::$key ), null === $data ? null : wp_json_encode( $data ) );
	}
	public static function report_order( $order ) {          // on "processing" and "completed"
		if ( $order->get_meta( self::SENT ) ) { return false; }
		$lines = array();
		foreach ( $order->get_items() as $item ) {
			list( $sku, $size ) = FitVerse_WC::item_sku_size( $item );
			if ( '' === $sku || '' === $size ) { continue; }
			$lines[] = array( 'sku' => $sku, 'size' => $size, 'qty' => (int) $item->get_quantity(), 'price' => round( (float) $order->get_item_subtotal( $item, false, false ), 2 ) );
		}
		if ( ! $lines ) { return false; }
		$r = self::call( 'POST', '/sales', array( 'orderId' => (string) $order->get_order_number(), 'orderedAt' => $order->get_date_created()->format( 'c' ), 'lines' => $lines, 'checked' => new stdClass(), 'source' => 'woocommerce' ) );
		if ( $r && $r['status'] >= 200 && $r['status'] < 300 ) { $order->update_meta_data( self::SENT, time() ); return true; }
		return false;
	}
	public static function report_refund( $order, $refund ) { // woocommerce_order_refunded
		foreach ( $refund->get_items() as $item ) {
			list( $sku, $size ) = FitVerse_WC::item_sku_size( $item );
			$qty                = abs( (int) $item->get_quantity() );
			if ( '' === $sku || '' === $size || ! $qty ) { continue; }
			self::call( 'POST', '/returns', array( 'sku' => $sku, 'size' => $size, 'qty' => $qty, 'orderId' => (string) $order->get_order_number(), 'reason' => substr( (string) $refund->get_reason(), 0, 120 ) ) );
		}
	}
	public static function report_cancel( $order ) {          // on "cancelled"
		if ( $order->get_meta( self::SENT ) ) {
			self::call( 'DELETE', '/sales/' . rawurlencode( (string) $order->get_order_number() ) );
			$order->delete_meta_data( self::SENT );
		}
	}
}

// ---- two brands with the same catalogue: one per plugin version
$tag      = substr( (string) microtime( true ), -6 );
$catalog  = array( 'KUR-01', 'KUR-02', 'SHT-11', 'SHT-12', 'TOP-21', 'PNT-31' );
$sizes    = array( 'S', 'M', 'L', 'XL' );
$brands   = array();
foreach ( array( 'new', 'old' ) as $which ) {
	$b = new Browser();
	must( $b->call( 'POST', '/auth/signup', array( 'name' => "Eval $which", 'email' => "eval22.$which.$tag@example.com", 'password' => 'Phase22pass', 'acceptPrivacy' => true ) ), 'signup' );
	$brand = must( $b->call( 'POST', '/brand', array( 'name' => "Eval22 $which $tag", 'city' => 'Coimbatore' ) ), 'brand' );
	foreach ( $catalog as $i => $sku ) {
		$rows = array();
		foreach ( $sizes as $j => $l ) { $rows[] = array( 'label' => $l, 'chest' => 92 + 6 * $j + $i, 'waist' => 80 + 6 * $j + $i ); }
		must( $b->call( 'POST', '/brand/products', array( 'sku' => $sku, 'name' => "Item $sku", 'category' => 'shirt', 'fitStyle' => 'regular', 'sizes' => $rows ) ), 'product' );
	}
	$brands[ $which ] = array( 'browser' => $b, 'key' => must( $b->call( 'POST', '/brand/keys', array( 'kind' => 'sk', 'mode' => 'test' ) ), 'key' )['secret'] );
}
$GLOBALS['_user'] = 1;
update_option( FitVerse_WC::OPTION, FitVerse_WC::sanitize( array( 'base' => $BASE, 'sales_key' => $brands['new']['key'] ) ) );
$GOOD         = FitVerse_WC::settings();
Old_WC::$key  = $brands['old']['key'];
Old_WC::$base = $BASE;

$variations = array();
$pid        = 1000;
foreach ( $catalog as $sku ) {
	$parent_id = ++$pid;
	new Fake_Catalog_Product( $parent_id, $sku );
	foreach ( $sizes as $l ) { $variations[] = new Fake_Catalog_Product( ++$pid, "$sku-$l", $parent_id, array( 'pa_size' => $l ) ); }
}
// Return reasons as shoppers and shop staff type them, with the fit FitVerse should read.
$REASONS = array(
	array( 'Too tight', 'small' ), array( 'too small at chest', 'small' ), array( 'chhota hai', 'small' ), array( 'बहुत टाइट है', 'small' ),
	array( 'இறுக்கமாக உள்ளது', 'small' ), array( 'చాలా బిగుతుగా ఉంది', 'small' ), array( 'Too big', 'large' ), array( 'loose fit', 'large' ),
	array( 'bada hai', 'large' ), array( 'ரொம்ப பெரிசு', 'large' ), array( 'ದೊಡ್ಡದು', 'large' ), array( 'വലുതാണ്', 'large' ),
	array( 'too short in length', 'short' ), array( 'sleeves too long', 'long' ), array( 'colour not as shown', 'other' ),
	array( 'damaged piece', 'other' ), array( 'changed my mind', 'other' ), array( '', null ),
);
function pick( $a ) { return $a[ mt_rand( 0, count( $a ) - 1 ) ]; }
function chance( $p ) { return mt_rand( 0, 9999 ) < $p * 10000; }

$truth  = array();
$stats  = array( 'events' => 0, 'outage_events' => 0, 'kinds' => array() );
$down   = false;
function fitverse_down( $yes ) {
	global $GOOD, $DEAD;
	update_option( FitVerse_WC::OPTION, array_merge( $GOOD, array( 'base' => $yes ? $DEAD : $GOOD['base'] ) ) );
	Old_WC::$base = $yes ? $DEAD : $GOOD['base'];
}
/** One change in the shop: both plugins hear about it, FitVerse maybe down at that moment. */
function happen( $order, $kind, $refund = null ) {
	global $stats;
	$stats['events']++;
	$stats['kinds'][ $kind ] = ( $stats['kinds'][ $kind ] ?? 0 ) + 1;
	$out = chance( 0.10 );
	$stats['outage_events'] += $out ? 1 : 0;
	fitverse_down( $out );
	// new plugin: every hook WooCommerce fires queues the order; sent once when the page ends
	if ( 'trash' === $kind ) {
		FitVerse_WC::order_leaving( $order->id );
	} else {
		FitVerse_WC::queue_sync( $order->id );
		FitVerse_WC::queue_sync( $order->id );                 // woocommerce_update_order fires as well
		FitVerse_WC::flush_queue();
	}
	// old plugin
	if ( in_array( $kind, array( 'processing', 'completed' ), true ) ) { Old_WC::report_order( $order ); }
	if ( 'refund' === $kind || 'refund_full' === $kind || 'refund_money' === $kind ) { Old_WC::report_refund( $order, $refund ); }
	if ( 'cancelled' === $kind ) { Old_WC::report_cancel( $order ); }
	fitverse_down( false );
}

function new_order( $id, $ref, $status ) {
	global $variations;
	$items = array();
	$n     = chance( 0.65 ) ? 1 : mt_rand( 2, 3 );
	for ( $k = 0; $k < $n; $k++ ) { $items[] = new Fake_Item( pick( $variations ), chance( 0.85 ) ? 1 : 2, (float) pick( array( 799, 1199, 1499, 1999 ) ) ); }
	return new Fake_Order( $id, $ref, $items, '', $status );
}
function line_truth( $o ) {
	$t = array();
	foreach ( $o->get_items() as $iid => $it ) { list( $sku, $size ) = FitVerse_WC::item_sku_size( $it ); $t[ $iid ] = array( 'sku' => $sku, 'size' => $size, 'qty' => $it->get_quantity(), 'returned' => 0, 'fit' => null ); }
	return $t;
}
/** Refund events on a paid order; updates the truth. */
function refunds( $o, &$t, $live ) {
	global $REASONS;
	if ( ! chance( 0.32 ) ) { return; }
	$items = array_keys( $t );
	$roll  = mt_rand( 1, 100 );
	$r     = pick( $REASONS );
	if ( $roll <= 60 ) {                                         // items named, partly or fully
		$n   = mt_rand( 0, count( $items ) - 1 );
		$iid = $items[ $n ];
		$q   = mt_rand( 1, $t[ $iid ]['qty'] );
		$ref = $o->refund( array( array( $n, $q ) ), $r[0], $q * 999.0 );
		$t[ $iid ]['returned'] += $q;
		$t[ $iid ]['fit']       = $t[ $iid ]['fit'] ?? $r[1];
		$live && happen( $o, 'refund', $ref );
		if ( $t[ $iid ]['returned'] < $t[ $iid ]['qty'] && chance( 0.3 ) ) {   // the rest comes back later
			$q2  = $t[ $iid ]['qty'] - $t[ $iid ]['returned'];
			$ref = $o->refund( array( array( $n, $q2 ) ), $r[0], $q2 * 999.0 );
			$t[ $iid ]['returned'] += $q2;
			$live && happen( $o, 'refund', $ref );
		}
		if ( chance( 0.10 ) ) {                                  // staff delete a refund made by mistake
			$gone = array_shift( $o->refunds );
			foreach ( $gone->get_items() as $gi ) { $t[ (int) $gi->get_meta( '_refunded_item_id' ) ]['returned'] -= abs( $gi->get_quantity() ); }
			foreach ( $t as $k => $line ) { if ( ! $line['returned'] ) { $t[ $k ]['fit'] = null; } }
			$live && happen( $o, 'refund_deleted' );
		}
	} elseif ( $roll <= 75 ) {                                   // "Refunded" status: everything, no items named
		$o->status = 'refunded';
		$ref       = $o->refund( array(), $r[0], 5000.0 );
		foreach ( $t as $k => $line ) { $t[ $k ]['returned'] = $line['qty']; $t[ $k ]['fit'] = $t[ $k ]['fit'] ?? $r[1]; }
		$live && happen( $o, 'refund_full', $ref );
	} elseif ( $roll <= 85 && 1 === count( $t ) && 1 === reset( $t )['qty'] ) {   // money back, item not named
		$ref = $o->refund( array(), $r[0], $o->items[ $items[0] ]->price );
		$t[ $items[0] ]['returned'] = 1;
		$t[ $items[0] ]['fit']      = $r[1];
		$live && happen( $o, 'refund_money', $ref );
	} else {                                                     // shipping or a goodwill amount: not a return
		$ref = $o->refund( array(), 'shipping refunded', 99.0 );
		$live && happen( $o, 'refund_shipping', $ref );
	}
}

// ---- 100 orders from before the plugin was set up (some refunded, some cancelled)
$id = 0;
for ( $i = 0; $i < 100; $i++ ) {
	$o = new_order( ++$id, "E22-$tag-P$i", chance( 0.4 ) ? 'processing' : 'completed' );
	$t = line_truth( $o );
	refunds( $o, $t, false );
	if ( chance( 0.05 ) ) { $o->status = 'cancelled'; }
	$truth[ $o->get_order_number() ] = array( 'past' => true, 'paid' => 'cancelled' !== $o->status, 'lines' => array_values( $t ) );
}
// the merchant sends the last 60 days (plugin 1.2 only; 1.1 had no way to)
$stats['backfill_started'] = microtime( true );
try { FitVerse_WC::start_backfill(); } catch ( Redirected $e ) {}
$stats['backfill'] = get_option( FitVerse_WC::PROGRESS );

// ---- 400 new orders, live
for ( $i = 0; $i < 400; $i++ ) {
	$o = new_order( ++$id, "E22-$tag-N$i", 'pending' );
	$t = line_truth( $o );
	if ( chance( 0.04 ) ) {                                      // payment failed: never paid
		$o->status = 'failed';
		happen( $o, 'failed' );
		$truth[ $o->get_order_number() ] = array( 'past' => false, 'paid' => false, 'lines' => array_values( $t ) );
		continue;
	}
	$o->status = 'processing';
	happen( $o, 'processing' );
	if ( chance( 0.7 ) ) { $o->status = 'completed'; happen( $o, 'completed' ); }
	refunds( $o, $t, true );
	$paid = true;
	if ( 'refunded' !== $o->status && chance( 0.05 ) ) { $o->status = 'cancelled'; happen( $o, 'cancelled' ); $paid = false; }
	elseif ( chance( 0.03 ) ) { happen( $o, 'trash' ); $o->status = 'trash'; $paid = false; }
	$truth[ $o->get_order_number() ] = array( 'past' => false, 'paid' => $paid, 'lines' => array_values( $t ) );
}

// ---- time passes: the retries that are due run (plugin 1.2), with FitVerse back
$stats['retries_scheduled'] = count( $GLOBALS['_scheduled'] );
$ran = 0;
while ( $GLOBALS['_scheduled'] && $ran < 5000 ) {
	list( , $hook, $args ) = array_shift( $GLOBALS['_scheduled'] );
	$ran++;
	if ( FitVerse_WC::RETRY === $hook ) { FitVerse_WC::retry( $args[0], $args[1] ); }
	if ( FitVerse_WC::RETRY_VOID === $hook ) { FitVerse_WC::retry_void( $args[0], $args[1] ); }
}
$stats['retries_run'] = $ran;
$stats['http_calls']  = count( $GLOBALS['_http_log'] );

@mkdir( __DIR__ . '/out' );
file_put_contents( __DIR__ . '/out/eval22-truth.json', json_encode( array( 'tag' => $tag, 'brands' => array( 'new' => "Eval22 new $tag", 'old' => "Eval22 old $tag" ), 'orders' => $truth, 'stats' => $stats ), JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT ) );
printf( "%d orders, %d events (%d with FitVerse down), %d retries; truth written\n", count( $truth ), $stats['events'], $stats['outage_events'], $ran );
