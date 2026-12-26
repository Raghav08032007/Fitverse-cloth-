<?php
/**
 * Removing the plugin removes everything it saved: settings, past-orders progress, waiting retries,
 * and every customer's Fit ID tokens.
 *
 * @package FitVerse
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

delete_option( 'fitverse_settings' );
delete_metadata( 'user', 0, '_fitverse_tokens', '', true );
delete_metadata( 'user', 0, '_fitverse_pkce', '', true );
delete_option( 'fitverse_backfill_progress' );
delete_transient( 'fitverse_check' );
if ( function_exists( 'as_unschedule_all_actions' ) ) {
	as_unschedule_all_actions( '', array(), 'fitverse' );
}
if ( function_exists( 'wp_unschedule_hook' ) ) {
	wp_unschedule_hook( 'fitverse_sync_order' );
	wp_unschedule_hook( 'fitverse_void_order' );
	wp_unschedule_hook( 'fitverse_backfill' );
}
