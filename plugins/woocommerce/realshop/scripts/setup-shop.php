<?php
/** wp eval-file /scripts/setup-shop.php <pk> <sk> : settings, payment, and products with sizes. */
list( $pk, $sk ) = $args;
wp_set_current_user( 1 );
update_option( FitVerse_WC::OPTION, FitVerse_WC::sanitize( array( 'base' => 'http://localhost:5180', 'key' => $pk, 'sales_key' => $sk, 'lists' => '1' ) ) );
update_option( 'woocommerce_currency', 'INR' );
update_option( 'woocommerce_default_country', 'IN:TN' );
update_option( 'woocommerce_cod_settings', array( 'enabled' => 'yes', 'title' => 'Cash on delivery' ) );
update_option( 'woocommerce_calc_taxes', 'no' );
// global "Size" attribute
$attr_id = wc_attribute_taxonomy_id_by_name( 'size' );
if ( ! $attr_id ) {
	$attr_id = wc_create_attribute( array( 'name' => 'Size', 'slug' => 'size', 'type' => 'select' ) );
	register_taxonomy( 'pa_size', array( 'product' ) );
}
foreach ( array( 'S', 'M', 'L', 'XL' ) as $l ) { if ( ! term_exists( $l, 'pa_size' ) ) { wp_insert_term( $l, 'pa_size', array( 'slug' => strtolower( $l ) ) ); } }
$out = array();
foreach ( array( 'KAN-KURTA' => 1499, 'KAN-SHIRT' => 1199, 'KAN-TOP' => 999 ) as $sku => $price ) {
	$existing = wc_get_product_id_by_sku( $sku );
	if ( $existing ) { $out[ $sku ] = $existing; continue; }
	$p = new WC_Product_Variable();
	$p->set_name( "Kanchi $sku" );
	$p->set_sku( $sku );
	$a = new WC_Product_Attribute();
	$a->set_id( $attr_id );
	$a->set_name( 'pa_size' );
	$a->set_options( array_map( function ( $l ) { return get_term_by( 'slug', strtolower( $l ), 'pa_size' )->term_id; }, array( 'S', 'M', 'L', 'XL' ) ) );
	$a->set_visible( true );
	$a->set_variation( true );
	$p->set_attributes( array( $a ) );
	$pid = $p->save();
	foreach ( array( 'S', 'M', 'L', 'XL' ) as $l ) {
		$v = new WC_Product_Variation();
		$v->set_parent_id( $pid );
		$v->set_attributes( array( 'pa_size' => strtolower( $l ) ) );
		$v->set_sku( "$sku-$l" );
		$v->set_regular_price( (string) $price );
		$v->set_stock_status( 'instock' );
		$v->save();
	}
	WC_Product_Variable::sync( $pid );
	$out[ $sku ] = $pid;
}
echo json_encode( array( 'products' => $out, 'hpos' => get_option( 'woocommerce_custom_orders_table_enabled' ), 'fitverse' => array( 'base' => FitVerse_WC::settings()['base'], 'sales_ready' => FitVerse_WC::sales_ready() ) ) ) . "\n";
