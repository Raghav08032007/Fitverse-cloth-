<?php
/**
 * The WooCommerce plugin against a live FitVerse API: connect, callback, sizes on the product
 * page, automatic refresh, the shopper taking access back from FitVerse, disconnecting from the
 * shop, and the bad paths. Run:  php tests/run.php host.docker.internal   (the host where FitVerse runs on :5180)
 */
require __DIR__ . '/wp-stubs.php';
require __DIR__ . '/../fitverse-woocommerce/fitverse-woocommerce.php';

// FitVerse is reached as http://localhost:5180 (OAuth refuses plain http anywhere else); in Docker,
// "localhost:5180" is pointed at the host machine with curl's resolve option.
$BASE  = 'http://localhost:5180';
$GLOBALS['_resolve'] = isset( $argv[1] ) ? array( 'localhost:5180:' . gethostbyname( $argv[1] ) ) : array();
$pass  = 0;
$fails = array();
function check( $ok, $what ) {
	global $pass, $fails;
	if ( $ok ) { $pass++; echo "  ok   $what\n"; } else { $fails[] = $what; echo "  FAIL $what\n"; }
}

/** A FitVerse user with a cookie jar (the shopper's own browser, or the brand owner's). */
class Browser {
	private $jar;
	public function __construct() { $this->jar = tempnam( sys_get_temp_dir(), 'fv' ); }
	public function call( $method, $path, $data = null ) {
		global $BASE;
		$ch = curl_init( $BASE . '/api/v1' . $path );
		curl_setopt_array( $ch, array( CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true, CURLOPT_COOKIEJAR => $this->jar, CURLOPT_COOKIEFILE => $this->jar,
			CURLOPT_HTTPHEADER => array( 'Content-Type: application/json' ), CURLOPT_RESOLVE => $GLOBALS['_resolve'] ) );
		if ( null !== $data ) { curl_setopt( $ch, CURLOPT_POSTFIELDS, json_encode( $data ) ); }
		$body = curl_exec( $ch );
		return array( curl_getinfo( $ch, CURLINFO_RESPONSE_CODE ), json_decode( $body, true ) );
	}
}
function ok( $r, $what ) { if ( $r[0] >= 300 ) { fwrite( STDERR, "$what: {$r[0]} " . json_encode( $r[1] ) . "\n" ); exit( 2 ); } return $r[1]; }

echo "Pure client\n";
check( FitVerse_Client::challenge( 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk' ) === 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', 'PKCE S256 matches the RFC 7636 example' );
$v = FitVerse_Client::verifier();
check( strlen( $v ) === 64 && preg_match( '/^[A-Za-z0-9_-]+$/', $v ), 'verifier is 64 URL-safe characters' );
check( FitVerse_Client::verifier() !== $v && FitVerse_Client::state() !== FitVerse_Client::state(), 'verifiers and states are random' );

// ---- set up on FitVerse: a brand with two products and a server connection; a measured shopper
$tag   = substr( (string) microtime( true ), -6 );
$owner = new Browser();
ok( $owner->call( 'POST', '/auth/signup', array( 'name' => 'Woo Owner', 'email' => "woo.owner.$tag@example.com", 'password' => 'Phase9pass', 'acceptPrivacy' => true ) ), 'owner signup' );
ok( $owner->call( 'POST', '/brand', array( 'name' => "Woo Weaves $tag", 'city' => 'Madurai' ) ), 'brand' );
foreach ( array( array( 'WOO-1', 102, 108 ), array( 'WOO.2-b_x', 104, 110 ) ) as $p ) {
	ok( $owner->call( 'POST', '/brand/products', array( 'sku' => $p[0], 'name' => "Shirt $p[0]", 'category' => 'shirt', 'fitStyle' => 'regular',
		'sizes' => array( array( 'label' => 'M', 'chest' => $p[1], 'waist' => $p[1] - 6 ), array( 'label' => 'L', 'chest' => $p[2], 'waist' => $p[2] - 6 ) ) ) ), 'product' );
}
$key  = ok( $owner->call( 'POST', '/brand/keys', array( 'kind' => 'pk', 'mode' => 'test', 'domains' => array( 'localhost' ) ) ), 'key' )['secret'];
$made = ok( $owner->call( 'POST', '/brand/fitid', array( 'name' => 'Woo shop', 'kind' => 'server', 'redirectUris' => array( 'http://localhost:8099/wc-api/fitverse/' ) ) ), 'connection' );
$shopper = new Browser();
ok( $shopper->call( 'POST', '/auth/signup', array( 'name' => 'Lakshmi N', 'email' => "woo.shopper.$tag@example.com", 'password' => 'Phase9pass', 'acceptPrivacy' => true ) ), 'shopper signup' );
ok( $shopper->call( 'PUT', '/measurements', array( 'values' => array( 'height' => 163, 'chest' => 92, 'waist' => 84, 'hip' => 98, 'shoulder' => 40 ) ) ), 'measurements' );

echo "Settings\n";
$GLOBALS['_user'] = 1;    // the shop admin
update_option( FitVerse_WC::OPTION, FitVerse_WC::sanitize( array( 'base' => 'https://fitverse.example/', 'key' => $key, 'client_id' => $made['client']['clientId'], 'secret' => $made['clientSecret'], 'lists' => '1' ) ) );
$s = FitVerse_WC::settings();
check( 'https://fitverse.example' === $s['base'] && $s['client_id'] === $made['client']['clientId'], 'address and connection saved (trailing slash dropped)' );
check( 'http://localhost:5100' === FitVerse_WC::sanitize( array_merge( $s, array( 'base' => 'http://localhost:5100', 'secret' => '' ) ) )['base'], 'plain http is allowed for localhost only' );
check( 0 === strpos( $s['secret'], 'enc1:' ) && false === strpos( $s['secret'], 'fvcs_' ), 'secret stored encrypted, not in plain text' );
update_option( FitVerse_WC::OPTION, FitVerse_WC::sanitize( array_merge( $s, array( 'secret' => '' ) ) ) );
check( FitVerse_WC::settings()['secret'] === $s['secret'], 'saving with a blank secret keeps the saved one' );
$bad = FitVerse_WC::sanitize( array_merge( $s, array( 'base' => 'http://evil.example', 'secret' => '' ) ) );
check( $bad['base'] === $s['base'], 'a plain-http address (not localhost) is refused' );
check( FitVerse_WC::redirect_uri() === 'http://localhost:8099/wc-api/fitverse/', 'redirect address shown for Brand Hub' );
update_option( FitVerse_WC::OPTION, FitVerse_WC::sanitize( array_merge( $s, array( 'base' => $BASE, 'secret' => '' ) ) ) );

/** Run a plugin entry point that ends in a redirect; return the address. */
function redirect_of( $fn ) {
	try { call_user_func( $fn ); } catch ( Redirected $r ) { return $r->url; }
	return null;
}
function product_html( $sku ) {
	$GLOBALS['product'] = new Fake_Product( $sku );
	ob_start();
	FitVerse_WC::product_button();
	return ob_get_clean();
}
function reset_page() {
	$r = new ReflectionProperty( 'FitVerse_WC', 'sizes' );
	$r->setAccessible( true );
	$r->setValue( null, null );
}
/** The shopper clicks "connect" on the shop and says yes (or no) on FitVerse. Returns the callback query. */
function connect_and_decide( $shopper, $allow ) {
	$_GET = array( 'fitverse' => 'connect', 'return' => 'http://localhost:8099/product/woo-1/' );
	$auth = redirect_of( array( 'FitVerse_WC', 'actions' ) );
	parse_str( parse_url( $auth, PHP_URL_QUERY ), $q );
	$r = $shopper->call( 'POST', '/oauth/authorize?' . parse_url( $auth, PHP_URL_QUERY ), array( 'allow' => $allow ) );
	parse_str( (string) parse_url( $r[1]['redirect'], PHP_URL_QUERY ), $back );
	return array( $auth, $q, $back );
}

echo "Not connected yet\n";
$GLOBALS['_user'] = 42;   // the shopper's account on the shop
reset_page();
$html = product_html( 'WOO-1' );
check( false !== strpos( $html, 'data-fitverse-product="WOO-1"' ) && false !== strpos( $html, 'Find my size' ), 'product page has the Find my size button' );
check( false !== strpos( $html, 'fitverse=connect' ) && false === strpos( $html, 'Your size' ), 'and a Fit ID connect link, no size yet' );
$GLOBALS['_user'] = 0;
check( false !== strpos( product_html( 'WOO-1' ), 'wp-login.php' ), 'signed-out visitors are sent to sign in first' );
$GLOBALS['_user'] = 42;

echo "Connect\n";
list( $auth, $q, $back ) = connect_and_decide( $shopper, true );
check( 0 === strpos( $auth, $BASE . '/fitid/authorize?' ) && 'S256' === $q['code_challenge_method'] && 'size' === $q['scope'], 'connect goes to FitVerse consent with PKCE (S256), size only' );
check( false === strpos( $auth, 'fvcs_' ) && ! isset( $q['code_verifier'] ), 'neither the secret nor the verifier is in the address' );
check( ! empty( $back['code'] ) && $back['state'] === $q['state'], 'FitVerse sends back a code and the same state' );
$stolen = $back;
$_GET  = $back;
$to    = redirect_of( array( 'FitVerse_WC', 'callback' ) );
check( 'http://localhost:8099/product/woo-1/' === $to, 'back to the product the shopper was on' );
check( end( $GLOBALS['_notices'] )[0] === 'success', 'shopper sees "Fit ID connected"' );
$raw = get_user_meta( 42, FitVerse_WC::TOKENS );
check( 0 === strpos( $raw, 'enc1:' ) && false === strpos( $raw, 'fvat_' ), 'tokens saved encrypted' );
check( '' === get_user_meta( 42, FitVerse_WC::PKCE ), 'the one-time verifier is deleted' );

echo "Sizes\n";
reset_page();
$html = product_html( 'WOO-1' );
check( (bool) preg_match( '/Your size: (M|L)</', $html ), 'product page shows "Your size" for the connected shopper' );
reset_page();
$html = product_html( 'WOO.2-b_x' );
check( false !== strpos( $html, 'data-fitverse-product="WOO.2-b_x"' ), 'SKUs with dots and dashes work' );
check( false !== strpos( $html, 'Your size:' ), 'and still get a size' );
reset_page();
$calls = count( $GLOBALS['_http_log'] );
$GLOBALS['wp_query'] = (object) array( 'posts' => array( new Fake_Product( 'WOO-1' ), new Fake_Product( 'WOO.2-b_x' ), new Fake_Product( 'NOT-OURS' ) ) );
FitVerse_WC::prefetch_list();
check( count( $GLOBALS['_http_log'] ) - $calls === 1, 'a shop page with 3 products makes one call to FitVerse' );
ob_start(); $GLOBALS['product'] = new Fake_Product( 'WOO-1' ); FitVerse_WC::list_badge(); $GLOBALS['product'] = new Fake_Product( 'NOT-OURS' ); FitVerse_WC::list_badge(); $badges = ob_get_clean();
check( 1 === substr_count( $badges, 'Your size:' ), 'size badge under our product, none under another brand\'s SKU' );

echo "Refresh\n";
$t        = FitVerse_WC::tokens( 42 );
$old      = $t;
$t['expires'] = time() - 10;
FitVerse_WC::save_tokens( 42, $t );
reset_page();
check( (bool) preg_match( '/Your size: /', product_html( 'WOO-1' ) ), 'after the hour runs out, sizes still show (refreshed)' );
$new = FitVerse_WC::tokens( 42 );
check( $new['access'] !== $old['access'] && $new['refresh'] !== $old['refresh'] && $new['expires'] > time(), 'the new token pair is saved' );
$c = FitVerse_WC::client();
$x = $c->sizes( $old['access'], array( 'WOO-1' ) );
check( 401 === $x['status'], 'the old access token stops working too' );
try { $c->refresh( $old['refresh'] ); $reused = false; } catch ( FitVerse_Error $e ) { $reused = 'invalid_grant' === $e->code_name; }
check( $reused, 'the old refresh token is refused' );
reset_page();
$after = product_html( 'WOO-1' );
check( false === strpos( $after, 'Your size' ) && null === FitVerse_WC::tokens( 42 ), 'reusing it cut the connection, and the shop noticed and forgot the tokens' );

echo "Taking access back on FitVerse\n";
list( , , $back ) = connect_and_decide( $shopper, true );
$_GET = $back;
redirect_of( array( 'FitVerse_WC', 'callback' ) );
reset_page();
check( (bool) preg_match( '/Your size: /', product_html( 'WOO-1' ) ), 'reconnected' );
$mine = ok( $shopper->call( 'GET', '/me/fitid' ), 'mine' );
ok( $shopper->call( 'DELETE', '/me/fitid/' . $mine['stores'][0]['id'] ), 'withdraw' );
reset_page();
$html = product_html( 'WOO-1' );
check( false === strpos( $html, 'Your size' ) && false !== strpos( $html, 'fitverse=connect' ), 'the shop stops showing the size at once' );
check( null === FitVerse_WC::tokens( 42 ), 'and drops the dead tokens' );

echo "Disconnect from the shop\n";
list( , , $back ) = connect_and_decide( $shopper, true );
$_GET = $back;
redirect_of( array( 'FitVerse_WC', 'callback' ) );
$t = FitVerse_WC::tokens( 42 );
ob_start(); FitVerse_WC::account_box(); $box = ob_get_clean();
check( false !== strpos( $box, 'Connected' ) && false !== strpos( $box, 'fitverse=disconnect' ), 'My Account shows Connected and a Disconnect link' );
$_GET = array( 'fitverse' => 'disconnect' );
check( 'http://localhost:8099/myaccount/' === redirect_of( array( 'FitVerse_WC', 'actions' ) ), 'Disconnect returns to My Account' );
check( null === FitVerse_WC::tokens( 42 ), 'tokens deleted on the shop' );
check( 401 === $c->sizes( $t['access'], array( 'WOO-1' ) )['status'], 'and revoked on FitVerse (the old token gets 401)' );
$mine = ok( $shopper->call( 'GET', '/me/fitid' ), 'mine' );
check( array( false ) === array_values( array_unique( array_column( $mine['stores'], 'active' ) ) ), 'the shopper\'s My Fit ID shows the shop as disconnected' );

echo "Bad paths\n";
$n = count( $GLOBALS['_notices'] );
list( , , $back ) = connect_and_decide( $shopper, false );
$_GET = $back;
redirect_of( array( 'FitVerse_WC', 'callback' ) );
check( 'access_denied' === $back['error'] && null === FitVerse_WC::tokens( 42 ) && 'notice' === end( $GLOBALS['_notices'] )[0], '"Not now" on FitVerse: nothing saved, a gentle notice' );
list( , , $back ) = connect_and_decide( $shopper, true );
$_GET = array_merge( $back, array( 'state' => 'forged' ) );
redirect_of( array( 'FitVerse_WC', 'callback' ) );
check( null === FitVerse_WC::tokens( 42 ) && 'error' === end( $GLOBALS['_notices'] )[0], 'a wrong state is refused' );
$_GET = $back;                                         // the right state, but the verifier was used up above
redirect_of( array( 'FitVerse_WC', 'callback' ) );
check( null === FitVerse_WC::tokens( 42 ), 'the callback can\'t be replayed after a refusal' );
$GLOBALS['_user'] = 77;                                // another shop customer replays someone's code
$_GET = $stolen;
redirect_of( array( 'FitVerse_WC', 'callback' ) );
check( null === FitVerse_WC::tokens( 77 ), 'another customer can\'t use someone else\'s code' );
try { $c->exchange( $stolen['code'], FitVerse_WC::redirect_uri(), FitVerse_Client::verifier() ); $used = false; } catch ( FitVerse_Error $e ) { $used = true; }
check( $used, 'a used code is refused by FitVerse' );
$wrong = new FitVerse_Client( $BASE, $made['client']['clientId'], 'fvcs_wrong', array( 'FitVerse_WC', 'http' ) );
try { $wrong->refresh( 'fvrt_x' ); $ok = false; } catch ( FitVerse_Error $e ) { $ok = 'invalid_client' === $e->code_name; }
check( $ok, 'a wrong secret is refused (invalid_client)' );
$GLOBALS['_user'] = 42;
$_GET = array( 'fitverse' => 'connect', 'return' => 'https://evil.example/' );
$auth = redirect_of( array( 'FitVerse_WC', 'actions' ) );
$p = json_decode( FitVerse_WC::decrypt( get_user_meta( 42, FitVerse_WC::PKCE ) ), true );
check( 'http://localhost:8099/shop/' === $p['return'], 'a return address on another site is replaced with the shop page' );

echo "Results: orders and refunds\n";
$sk = ok( $owner->call( 'POST', '/brand/keys', array( 'kind' => 'sk', 'mode' => 'test' ) ), 'secret key' )['secret'];
$GLOBALS['_user'] = 1;
$cur = FitVerse_WC::settings();
update_option( FitVerse_WC::OPTION, FitVerse_WC::sanitize( array_merge( $cur, array( 'secret' => '', 'sales_key' => 'pk_test_wrongkind' ) ) ) );
check( '' === FitVerse_WC::settings()['sales_key'] && 'settings' === end( $GLOBALS['_notices'] )[0], 'a publishable key is refused for orders (needs sk_)' );
update_option( FitVerse_WC::OPTION, FitVerse_WC::sanitize( array_merge( FitVerse_WC::settings(), array( 'secret' => '', 'sales_key' => $sk ) ) ) );
$saved = FitVerse_WC::settings()['sales_key'];
$dash = FitVerse_WC::sanitize( array_merge( FitVerse_WC::settings(), array( 'secret' => '', 'key' => 'pk_live_Ab-9_x-Z', 'sales_key' => '' ) ) );
check( 'pk_live_Ab-9_x-Z' === $dash['key'], 'keys with - in them are kept whole (about 4 in 10 keys have one)' );
check( 0 === strpos( $saved, 'enc1:' ) && false === strpos( $saved, 'sk_' ), 'the secret key is stored encrypted' );
check( array( 'WOO-1' => 'M', 'A B' => 'XL' ) === FitVerse_WC::parse_sized( 'WOO-1:m,bad<x>:M,A B:xl,NOSIZE' ), 'the sized cookie is read, and junk in it is dropped' );
// a shopper who checked WOO-1 (size M) buys a variation of it and another shirt without checking
$parent = new Fake_Catalog_Product( 10, 'WOO-1' );
$var_m  = new Fake_Catalog_Product( 11, 'WOO-1-M', 10, array( 'pa_size' => 'M' ) );
$var_l  = new Fake_Catalog_Product( 12, 'WOO-1-L', 10 );                         // size only in its SKU
$plain  = new Fake_Catalog_Product( 13, 'WOO.2-b_x', 0, array( 'size' => 'l' ) );
$bag    = new Fake_Catalog_Product( 14, 'TOTE', 0 );                              // no size: not sent
$num    = 'WC' . $tag;
$o      = new Fake_Order( 500, $num, array( new Fake_Item( $var_m, 1, 1299.0 ), new Fake_Item( $var_l, 1, 1299.0 ), new Fake_Item( $plain, 2, 999.5 ), new Fake_Item( $bag, 1, 300.0 ) ) );
$_COOKIE['fv_sized'] = rawurlencode( 'WOO-1:M,OTHER-SKU:S' );
FitVerse_WC::capture_sized( 500 );
check( '{"WOO-1":"M","OTHER-SKU":"S"}' === $o->get_meta( FitVerse_WC::SIZED ), 'checkout keeps the sized items on the order' );
$p = FitVerse_WC::order_payload( $o );
check( array( array( 'WOO-1', 'M', 1 ), array( 'WOO-1', 'L', 1 ), array( 'WOO.2-b_x', 'L', 2 ) ) === array_map( function ( $l ) { return array( $l['sku'], $l['size'], $l['qty'] ); }, $p['lines'] ), 'lines use the parent SKU and the size option (or the SKU suffix); unsized items are left out' );
$json = json_encode( $p );
check( false === strpos( $json, '@' ) && ! isset( $p['customer'] ) && ! isset( $p['email'] ) && ! isset( $p['billing'] ), 'nothing about the customer is in what is sent' );
/** What FitVerse answered to the last order sent. */
function reply() { return json_decode( FitVerse_WC::$last_reply['body'], true ); }
function results_now( $owner ) { return ok( $owner->call( 'GET', '/brand/results?month=2026-12' ), 'results' )['results']; }
$calls = count( $GLOBALS['_http_log'] );
check( 'sent' === FitVerse_WC::sync_order( 500 ), 'a paid order is sent' );
check( 'same' === FitVerse_WC::sync_order( 500 ) && count( $GLOBALS['_http_log'] ) - $calls === 1, 'and once: nothing more is sent while it hasn\'t changed' );
check( true === $p['returnsIncluded'] && 'paid' === $p['state'] && array( 0, 0, 0 ) === array_column( $p['lines'], 'returned' ), 'the order goes whole, with its returns so far (none)' );
$res = results_now( $owner );
check( 4 === $res['sales']['items'] && 2 === $res['sales']['sizedItems'] && 1 === $res['sales']['orders'] && 1 === $res['sales']['boughtSuggested'], 'FitVerse counts 4 items: 2 of the checked product (1 in the suggested size M), 2 unchecked' );

echo "Check connection\n";
$c = FitVerse_WC::check_connection();
check( true === $c['ok'] && false !== strpos( $c['text'], "Woo Weaves $tag" ) && false !== strpos( $c['text'], 'test key' ), 'Check connection names the FitVerse brand, and says it is a test key' );
$feed = ok( $owner->call( 'GET', '/brand/shop-feeds' ), 'feeds' )['feeds'];
check( 1 === count( $feed ) && '1.2.0' === $feed[0]['version'] && 'localhost:8099' === $feed[0]['site'] && $feed[0]['lastCheckAt'], 'the Brand Hub sees the check, the plugin version and the shop\'s address' );
$keep = FitVerse_WC::settings();
update_option( FitVerse_WC::OPTION, array_merge( $keep, array( 'sales_key' => FitVerse_WC::encrypt( 'sk_test_notarealkey' ) ) ) );
$c = FitVerse_WC::check_connection();
check( false === $c['ok'] && false !== strpos( $c['text'], 'doesn’t accept this secret key' ), 'a wrong key says to copy a new one' );
update_option( FitVerse_WC::OPTION, array_merge( $keep, array( 'base' => 'http://localhost:9' ) ) );
$c = FitVerse_WC::check_connection();
check( false === $c['ok'] && false !== strpos( $c['text'], 'Couldn’t reach FitVerse at http://localhost:9' ), 'FitVerse unreachable says so, with the address' );
update_option( FitVerse_WC::OPTION, $keep );
$GLOBALS['_user'] = 1;
try { FitVerse_WC::start_check(); } catch ( Redirected $e ) {}
check( true === get_transient( 'fitverse_check' )['ok'], 'the button keeps the result to show on the settings page' );

echo "Results: refunds, retries, cancelling, past orders\n";
$o->refund( array( array( 0, 1 ) ), 'Too tight' );
FitVerse_WC::queue_sync( 500 );
FitVerse_WC::queue_sync( 500 );                  // WooCommerce fires several hooks for one refund
$calls = count( $GLOBALS['_http_log'] );
FitVerse_WC::flush_queue();
check( count( $GLOBALS['_http_log'] ) - $calls === 1, 'a refund sends the order once, at the end of the page' );
check( 1 === reply()['returned'] && 'small' === reply()['returnFits'][0], 'its reason ("Too tight") is read as "too small", so size advice can learn from it' );
$res = results_now( $owner );
check( 1 === $res['returns']['sizedReturned'] && 0 === $res['returns']['otherReturned'], 'and lands on the right line' );
FitVerse_WC::queue_sync( 500 );
FitVerse_WC::flush_queue();
FitVerse_WC::report_order( 500 );
check( 1 === results_now( $owner )['returns']['sizedReturned'], 'sending again never counts the return twice' );
array_shift( $o->refunds );                      // the shop deletes the refund
FitVerse_WC::refund_deleted( 0, 500 );
FitVerse_WC::flush_queue();
check( 0 === reply()['returned'] && 0 === results_now( $owner )['returns']['sizedReturned'], 'a deleted refund is undone in FitVerse' );

// fully refunded by changing the status: WooCommerce makes a refund that names no items
$full = new Fake_Order( 510, "WC-full-$tag", array( new Fake_Item( $var_m, 1, 1299.0 ), new Fake_Item( $plain, 2, 999.5 ) ) );
FitVerse_WC::sync_order( 510 );
$full->status = 'refunded';
$full->refund( array(), 'Size too big', 3298.0 );
FitVerse_WC::sync_order( 510 );
check( 3 === reply()['returned'] && array( 'large', 'large' ) === reply()['returnFits'], 'a full refund by status counts every item as returned, with the reason' );
$auto = new Fake_Order( 517, "WC-auto-$tag", array( new Fake_Item( $var_m, 1, 1299.0 ) ) );
FitVerse_WC::sync_order( 517 );
$auto->status = 'refunded';
$auto->refund( array(), 'Order fully refunded.', 1299.0 );                    // WooCommerce's own words when the status is set
FitVerse_WC::sync_order( 517 );
check( 1 === reply()['returned'] && array( null ) === reply()['returnFits'], 'WooCommerce\'s own "Order fully refunded." is not taken as the shopper\'s reason' );
array_shift( $auto->refunds );                                                 // staff delete it; WooCommerce leaves the status "refunded"
FitVerse_WC::refund_deleted( 0, 517 );
FitVerse_WC::flush_queue();
check( 0 === reply()['returned'], 'a "refunded" order whose refund was deleted counts nothing as returned' );
// money back without naming items: one item and at least half its price is a return; a shipping refund isn't
$one = new Fake_Order( 511, "WC-one-$tag", array( new Fake_Item( $var_l, 1, 1299.0 ) ) );
$one->refund( array(), 'chhota hai', 1299.0 );
FitVerse_WC::sync_order( 511 );
check( 1 === reply()['returned'] && 'small' === reply()['returnFits'][0], 'one item refunded without naming it counts as returned (reason read in Hinglish)' );
$ship = new Fake_Order( 512, "WC-ship-$tag", array( new Fake_Item( $var_l, 1, 1299.0 ) ) );
$ship->refund( array(), 'Late delivery: shipping refunded', 99.0 );
FitVerse_WC::sync_order( 512 );
check( 0 === reply()['returned'], 'a small refund (shipping) is not a return' );
$two = new Fake_Order( 513, "WC-two-$tag", array( new Fake_Item( $var_m, 1, 1299.0 ), new Fake_Item( $plain, 1, 999.5 ) ) );
$two->refund( array(), 'one item came back', 999.5 );
FitVerse_WC::sync_order( 513 );
check( 0 === reply()['returned'], 'with two items and no item named, FitVerse isn\'t told a guess' );

// unpaid orders aren't sent; failed or cancelled ones are removed
$calls = count( $GLOBALS['_http_log'] );
new Fake_Order( 514, "WC-pend-$tag", array( new Fake_Item( $var_m, 1, 1299.0 ) ), '', 'pending' );
new Fake_Order( 515, "WC-hold-$tag", array( new Fake_Item( $var_m, 1, 1299.0 ) ), '', 'on-hold' );
new Fake_Order( 516, "WC-fail-$tag", array( new Fake_Item( $var_m, 1, 1299.0 ) ), '', 'failed' );
check( 'skip' === FitVerse_WC::sync_order( 514 ) && 'skip' === FitVerse_WC::sync_order( 515 ) && 'skip' === FitVerse_WC::sync_order( 516 ) && count( $GLOBALS['_http_log'] ) === $calls, 'pending, on-hold and never-sent failed orders send nothing' );
$items_before = results_now( $owner )['sales']['items'];
$o->status = 'cancelled';
FitVerse_WC::sync_order( 500 );
check( 3 === reply()['removed'] && $items_before - 4 === results_now( $owner )['sales']['items'], 'a cancelled order is removed from FitVerse (its 3 lines, 4 items)' );
FitVerse_WC::order_leaving( 511 );
check( 1 === reply()['removed'] && '' === $one->get_meta( FitVerse_WC::STATE ), 'an order moved to the bin is removed, and would be sent fresh if restored' );
$one->update_meta_data( FitVerse_WC::STATE, 'kept-by-wordpress' );             // posts storage: WordPress saves the old mark back
$one->status = 'processing';
$calls = count( $GLOBALS['_http_log'] );
FitVerse_WC::restored( 511 );
FitVerse_WC::flush_queue();
check( count( $GLOBALS['_http_log'] ) - $calls === 1 && 1 === reply()['returned'], 'restored from the bin, it is sent again even if the old mark came back' );

// FitVerse unreachable: tried again later, waiting longer each time
$keep = FitVerse_WC::settings();
update_option( FitVerse_WC::OPTION, array_merge( $keep, array( 'base' => 'http://localhost:9' ) ) );
$late = new Fake_Order( 520, "WC-late-$tag", array( new Fake_Item( $var_m, 1, 1299.0 ) ) );
$GLOBALS['_scheduled'] = array();
check( 'retry' === FitVerse_WC::sync_order( 520 ), 'when FitVerse can\'t be reached the order waits' );
check( array( array( 60, 'fitverse_sync_order', array( 520, 1 ) ) ) === $GLOBALS['_scheduled'], 'and is tried again in a minute' );
FitVerse_WC::retry( 520, 1 );
check( 300 === $GLOBALS['_scheduled'][1][0], 'then in 5 minutes, and so on' );
check( 'retry' === FitVerse_WC::retry( 520, 6 ) && 2 === count( $GLOBALS['_scheduled'] ), 'after a day it stops trying' );
update_option( FitVerse_WC::OPTION, $keep );
check( 'sent' === FitVerse_WC::retry( 520, 2 ), 'once FitVerse is back, the waiting order goes through' );
$revoked = new Fake_Order( 521, "WC-rev-$tag", array( new Fake_Item( $var_m, 1, 1299.0 ) ) );
update_option( FitVerse_WC::OPTION, array_merge( $keep, array( 'sales_key' => FitVerse_WC::encrypt( 'sk_test_revokedkey' ) ) ) );
$GLOBALS['_scheduled'] = array();
check( 'refused' === FitVerse_WC::sync_order( 521 ) && array() === $GLOBALS['_scheduled'], 'a key FitVerse refuses is not retried forever' );
update_option( FitVerse_WC::OPTION, $keep );

// past orders: two pages of 50, sent once; sending again sends nothing
$r0 = results_now( $owner )['returns'];
$GLOBALS['_orders'] = array();
for ( $i = 0; $i < 55; $i++ ) {
	$b = new Fake_Order( 600 + $i, "WC-past-$i-$tag", array( new Fake_Item( $i % 2 ? $var_m : $var_l, 1, 1299.0 ) ), '', 0 === $i % 11 ? 'refunded' : ( $i % 3 ? 'completed' : 'processing' ) );
	if ( 0 === $i % 11 ) { $b->refund( array(), 'loose', 1299.0 ); }
}
new Fake_Order( 700, "WC-past-pend-$tag", array( new Fake_Item( $var_m, 1, 1299.0 ) ), '', 'pending' );
$GLOBALS['_user'] = 1;
try { FitVerse_WC::start_backfill(); } catch ( Redirected $e ) { $back = $e->url; }
$prog = get_option( FitVerse_WC::PROGRESS );
check( 55 === $prog['sent'] && 0 === $prog['failed'] && true === $prog['finished'] && false !== strpos( $back, 'page=fitverse' ), 'the last 60 days are sent in pages of 50 (55 paid orders; the unpaid one left out)' );
$r1 = results_now( $owner )['returns'];
check( 5 === ( $r1['sizedReturned'] + $r1['otherReturned'] ) - ( $r0['sizedReturned'] + $r0['otherReturned'] ), 'the 5 refunded past orders arrive as returns' );
$calls = count( $GLOBALS['_http_log'] );
try { FitVerse_WC::start_backfill(); } catch ( Redirected $e ) {}
check( count( $GLOBALS['_http_log'] ) === $calls && 55 === get_option( FitVerse_WC::PROGRESS )['same'], 'sending past orders again sends nothing new' );
$GLOBALS['_user'] = 42;
try { FitVerse_WC::start_backfill(); $stopped = false; } catch ( Died $e ) { $stopped = true; }
check( $stopped, 'only a shop manager can send past orders' );
$GLOBALS['_user'] = 1;
update_option( FitVerse_WC::OPTION, FitVerse_WC::sanitize( array_merge( FitVerse_WC::settings(), array( 'secret' => '', 'sales_key' => '', 'sales_key_clear' => '1' ) ) ) );
$calls = count( $GLOBALS['_http_log'] );
new Fake_Order( 502, 'WC-off-' . $tag, array( new Fake_Item( $var_m, 1, 1299.0 ) ) );
check( false === FitVerse_WC::report_order( 502 ) && count( $GLOBALS['_http_log'] ) === $calls, 'with "Stop sending orders", nothing is sent' );
FitVerse_WC::queue_sync( 502 );
FitVerse_WC::flush_queue();
check( count( $GLOBALS['_http_log'] ) === $calls, 'nor at the end of the page' );
$GLOBALS['_user'] = 42;

echo "Deleting a user and uninstalling\n";
$_GET = array();
list( , , $back ) = connect_and_decide( $shopper, true );
$_GET = $back;
redirect_of( array( 'FitVerse_WC', 'callback' ) );
FitVerse_WC::forget_user( 42 );
check( null === FitVerse_WC::tokens( 42 ) && array( false ) === array_unique( array_column( ok( $shopper->call( 'GET', '/me/fitid' ), 'mine' )['stores'], 'active' ) ), 'deleting the customer revokes and deletes their tokens' );
update_user_meta( 9, FitVerse_WC::TOKENS, 'x' );
define( 'WP_UNINSTALL_PLUGIN', true );
require __DIR__ . '/../fitverse-woocommerce/uninstall.php';
check( false === get_option( FitVerse_WC::OPTION ) && false === get_option( FitVerse_WC::PROGRESS ) && false === get_transient( 'fitverse_check' ) && '' === get_user_meta( 9, FitVerse_WC::TOKENS ), 'uninstall removes settings, past-orders progress and every customer\'s tokens' );

printf( "\n%d passed, %d failed\n", $pass, count( $fails ) );
exit( $fails ? 1 : 0 );
