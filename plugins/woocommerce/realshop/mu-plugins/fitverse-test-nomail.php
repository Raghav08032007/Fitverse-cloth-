<?php
/** Test shop only: there is no mail server, so don't try to send order emails. */
add_filter( 'pre_wp_mail', '__return_false' );
