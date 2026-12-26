<?php
/**
 * One thing a shop does, through WooCommerce's own functions, as its admin screens do:
 *   wp eval-file /scripts/step.php create <status> <SKU-SIZE:qty,...>       -> order id
 *   wp eval-file /scripts/step.php status <id> <status>
 *   wp eval-file /scripts/step.php refund <id> <itemNo:qty,...|none> <amount|auto> [reason...]
 *   wp eval-file /scripts/step.php delrefund <id>                           (newest refund, as WC_AJAX::delete_refund)
 *   wp eval-file /scripts/step.php trash <id> | untrash <id> | delete <id>
 *   wp eval-file /scripts/step.php qty <id> <itemNo> <qty>                  (staff edit a line and save)
 *   wp eval-file /scripts/step.php fitverse <base>                          (point the plugin at another address)
 *   wp eval-file /scripts/step.php due                                      (run FitVerse retries that are waiting, now)
 *   wp eval-file /scripts/step.php show <id>
 * Each run is one PHP process, like one page load: the plugin sends when it ends.
 */
wp_set_current_user( 1 );
$cmd = array_shift( $args );

function item_ids( $order ) { return array_keys( $order->get_items() ); }

switch ( $cmd ) {
	case 'create':
		list( $status, $spec ) = $args;
		$order = wc_create_order( array( 'customer_id' => 0, 'created_via' => 'admin' ) );
		foreach ( explode( ',', $spec ) as $part ) {
			list( $sku, $qty ) = explode( ':', $part );
			$order->add_product( wc_get_product( wc_get_product_id_by_sku( $sku ) ), (int) $qty );
		}
		$order->set_payment_method( 'cod' );
		$order->set_billing_first_name( 'Test' );                // the plugin must never send these
		$order->set_billing_email( 'buyer@shop.test' );
		$order->set_billing_phone( '9876543210' );
		$order->calculate_totals();
		$order->save();
		if ( 'pending' !== $status ) {
			$order->update_status( $status );
		}
		echo $order->get_id();
		break;
	case 'status':
		wc_get_order( (int) $args[0] )->update_status( $args[1] );
		echo 'ok';
		break;
	case 'refund':
		$order  = wc_get_order( (int) $args[0] );
		$ids    = item_ids( $order );
		$lines  = array();
		$amount = 0.0;
		if ( 'none' !== $args[1] ) {
			foreach ( explode( ',', $args[1] ) as $part ) {
				list( $n, $q ) = explode( ':', $part );
				$item          = $order->get_item( $ids[ (int) $n ] );
				$each          = (float) $item->get_total() / max( 1, $item->get_quantity() );
				$lines[ $ids[ (int) $n ] ] = array( 'qty' => (int) $q, 'refund_total' => round( $each * (int) $q, 2 ) );
				$amount       += $each * (int) $q;
			}
		}
		if ( 'auto' !== $args[2] ) {
			$amount = (float) $args[2];
		}
		$r = wc_create_refund( array( 'order_id' => $order->get_id(), 'amount' => round( $amount, 2 ), 'reason' => implode( ' ', array_slice( $args, 3 ) ), 'line_items' => $lines, 'refund_payment' => false, 'restock_items' => false ) );
		echo is_wp_error( $r ) ? 'error: ' . $r->get_error_message() : $r->get_id();
		break;
	case 'delrefund':
		$order  = wc_get_order( (int) $args[0] );
		$refund = $order->get_refunds()[0];
		$rid    = $refund->get_id();
		$refund->delete( true );
		do_action( 'woocommerce_refund_deleted', $rid, $order->get_id() );   // as WC_AJAX::delete_refund
		echo 'ok';
		break;
	case 'trash':
		wc_get_order( (int) $args[0] )->delete( false );
		echo 'ok';
		break;
	case 'untrash':
		echo wc_get_order( (int) $args[0] )->untrash() ? 'ok' : 'failed';
		break;
	case 'delete':
		wc_get_order( (int) $args[0] )->delete( true );
		echo 'ok';
		break;
	case 'qty':
		$order = wc_get_order( (int) $args[0] );
		$item  = $order->get_item( item_ids( $order )[ (int) $args[1] ] );
		$item->set_quantity( (int) $args[2] );
		$item->save();
		$order->calculate_totals();
		$order->save();
		echo 'ok';
		break;
	case 'fitverse':
		$s         = FitVerse_WC::settings();
		$s['base'] = $args[0];
		update_option( FitVerse_WC::OPTION, $s );
		echo 'ok';
		break;
	case 'due':
		// Run the plugin's waiting retries now (as if their time had come).
		$n = 0;
		foreach ( array( FitVerse_WC::RETRY, FitVerse_WC::RETRY_VOID ) as $hook ) {
			foreach ( as_get_scheduled_actions( array( 'hook' => $hook, 'status' => ActionScheduler_Store::STATUS_PENDING, 'per_page' => 200 ), 'ids' ) as $aid ) {
				$a = ActionScheduler::store()->fetch_action( $aid );
				ActionScheduler::store()->mark_complete( $aid );
				do_action_ref_array( $hook, array_values( $a->get_args() ) );
				$n++;
			}
		}
		echo $n;
		break;
	case 'show':
		$order = wc_get_order( (int) $args[0] );
		echo wp_json_encode( array( 'status' => $order->get_status(), 'number' => $order->get_order_number(), 'state' => $order->get_meta( FitVerse_WC::STATE ), 'sized' => $order->get_meta( FitVerse_WC::SIZED ), 'payload' => FitVerse_WC::order_payload( $order ) ) );
		break;
	default:
		echo "unknown: $cmd";
}
