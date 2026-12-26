<?php
/**
 * Test shop only: FitVerse runs on the laptop at localhost:5180, but inside this container
 * "localhost" is the container itself. Send those requests to the laptop instead
 * (the plugin only accepts http:// for localhost, as a real shop would use https).
 */
add_action( 'http_api_curl', function ( $handle, $args, $url ) {
	if ( 0 === strpos( $url, 'http://localhost:5180/' ) ) {
		curl_setopt( $handle, CURLOPT_RESOLVE, array( 'localhost:5180:' . gethostbyname( 'host.docker.internal' ) ) );
	}
}, 10, 3 );
