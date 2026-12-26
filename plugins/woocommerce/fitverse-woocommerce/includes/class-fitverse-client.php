<?php
/**
 * FitVerse Fit ID: the OAuth 2.0 (code + PKCE) calls a shop's server makes. No WordPress here,
 * so it can be tested on its own; the HTTP function is passed in.
 *
 * @package FitVerse
 * @license GPL-2.0-or-later
 */

defined( 'ABSPATH' ) || defined( 'FITVERSE_TESTING' ) || exit;

class FitVerse_Error extends Exception {
	/** @var string OAuth error code, e.g. invalid_grant. */
	public $code_name;

	public function __construct( $code_name, $message, $status = 0 ) {
		parent::__construct( $message, $status );
		$this->code_name = $code_name;
	}
}

class FitVerse_Client {
	/** @var string e.g. https://fitverse.in */
	private $base;
	private $client_id;
	private $secret;
	/** @var callable ( method, url, headers[], body ) => [ 'status' => int, 'body' => string ] */
	private $http;

	public function __construct( $base, $client_id, $secret, callable $http ) {
		$this->base      = rtrim( (string) $base, '/' );
		$this->client_id = (string) $client_id;
		$this->secret    = (string) $secret;
		$this->http      = $http;
	}

	public static function b64url( $bytes ) {
		return rtrim( strtr( base64_encode( $bytes ), '+/', '-_' ), '=' );
	}

	/** A fresh PKCE code verifier (64 characters). */
	public static function verifier() {
		return self::b64url( random_bytes( 48 ) );
	}

	public static function challenge( $verifier ) {
		return self::b64url( hash( 'sha256', $verifier, true ) );
	}

	public static function state() {
		return self::b64url( random_bytes( 18 ) );
	}

	/** Where to send the shopper to say yes. */
	public function authorize_url( $redirect_uri, $state, $verifier, $scope = 'size' ) {
		return $this->base . '/fitid/authorize?' . http_build_query(
			array(
				'response_type'         => 'code',
				'client_id'             => $this->client_id,
				'redirect_uri'          => $redirect_uri,
				'scope'                 => $scope,
				'state'                 => $state,
				'code_challenge'        => self::challenge( $verifier ),
				'code_challenge_method' => 'S256',
			),
			'',
			'&',
			PHP_QUERY_RFC3986
		);
	}

	/** Swap the one-time code for tokens: [ access, refresh, expires (unix time), scope ]. */
	public function exchange( $code, $redirect_uri, $verifier ) {
		return $this->token(
			array(
				'grant_type'    => 'authorization_code',
				'code'          => $code,
				'redirect_uri'  => $redirect_uri,
				'code_verifier' => $verifier,
			)
		);
	}

	/** Each refresh token works once; the new pair replaces the old. */
	public function refresh( $refresh_token ) {
		return $this->token(
			array(
				'grant_type'    => 'refresh_token',
				'refresh_token' => $refresh_token,
			)
		);
	}

	/** Revoke a token (and with it the shopper's whole connection to this shop's tokens). */
	public function revoke( $token ) {
		$this->call( 'POST', '/api/v1/oauth/revoke', $this->form_headers(), http_build_query( array( 'token' => $token ) ) );
	}

	/**
	 * Sizes for these SKUs: [ 'status' => 200|401|..., 'sizes' => [ sku => [ size, fit, score, summary ] ], 'needsScan' => bool ].
	 */
	public function sizes( $access_token, array $skus ) {
		$skus = array_slice( array_values( array_unique( array_filter( array_map( 'strval', $skus ) ) ) ), 0, 50 );
		if ( ! $skus ) {
			return array( 'status' => 200, 'sizes' => array(), 'needsScan' => false );
		}
		$q = implode( '&', array_map( function ( $s ) { return 'sku=' . rawurlencode( $s ); }, $skus ) );
		$r = $this->call( 'GET', '/api/v1/fitid/sizes?' . $q, array( 'Authorization' => 'Bearer ' . $access_token ), null );
		$d = json_decode( $r['body'], true );
		return array(
			'status'    => $r['status'],
			'sizes'     => ( 200 === $r['status'] && isset( $d['sizes'] ) && is_array( $d['sizes'] ) ) ? $d['sizes'] : array(),
			'needsScan' => ! empty( $d['needsScan'] ),
		);
	}

	/**
	 * Sizes with an automatic refresh when the access token has run out.
	 * $tokens is updated in place; it becomes null when the shopper has taken access back.
	 */
	public function sizes_for( &$tokens, array $skus ) {
		if ( empty( $tokens['access'] ) ) {
			return null;
		}
		if ( ! empty( $tokens['expires'] ) && $tokens['expires'] < time() + 30 ) {
			$tokens = $this->try_refresh( $tokens );
			if ( ! $tokens ) {
				return null;
			}
		}
		$r = $this->sizes( $tokens['access'], $skus );
		if ( 401 === $r['status'] ) {
			$tokens = $this->try_refresh( $tokens );
			if ( ! $tokens ) {
				return null;
			}
			$r = $this->sizes( $tokens['access'], $skus );
		}
		return 200 === $r['status'] ? $r : null;
	}

	private function try_refresh( $tokens ) {
		if ( empty( $tokens['refresh'] ) ) {
			return null;
		}
		try {
			return $this->refresh( $tokens['refresh'] );
		} catch ( FitVerse_Error $e ) {
			return null;            // taken back, or expired: not connected any more
		}
	}

	private function form_headers() {
		return array(
			'Content-Type'  => 'application/x-www-form-urlencoded',
			'Authorization' => 'Basic ' . base64_encode( rawurlencode( $this->client_id ) . ':' . rawurlencode( $this->secret ) ),
		);
	}

	private function token( array $data ) {
		$r = $this->call( 'POST', '/api/v1/oauth/token', $this->form_headers(), http_build_query( $data ) );
		$d = json_decode( $r['body'], true );
		if ( 200 !== $r['status'] || empty( $d['access_token'] ) ) {
			$code = isset( $d['error'] ) ? $d['error'] : 'error';
			$msg  = isset( $d['error_description'] ) ? $d['error_description'] : 'FitVerse did not accept the request.';
			throw new FitVerse_Error( $code, $msg, $r['status'] );
		}
		return array(
			'access'  => $d['access_token'],
			'refresh' => isset( $d['refresh_token'] ) ? $d['refresh_token'] : null,
			'expires' => time() + ( isset( $d['expires_in'] ) ? (int) $d['expires_in'] : 3600 ),
			'scope'   => isset( $d['scope'] ) ? $d['scope'] : 'size',
		);
	}

	private function call( $method, $path, array $headers, $body ) {
		if ( '' === $this->base ) {
			throw new FitVerse_Error( 'not_set_up', 'Add your FitVerse address in Settings → FitVerse.' );
		}
		$r = call_user_func( $this->http, $method, $this->base . $path, $headers, $body );
		if ( ! is_array( $r ) || ! isset( $r['status'] ) ) {
			throw new FitVerse_Error( 'network', 'Could not reach FitVerse.' );
		}
		return $r;
	}
}
