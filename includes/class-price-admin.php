<?php
/**
 * Admin submenu: «ایندکس قیمت» (mirrors Ahanshahr's AWC_Price_Admin layout & UX).
 *
 * @package pgco-weight-calculator
 */

defined('ABSPATH') || exit;

final class PGCO_WC_Price_Admin {

	private const SLUG = 'pgco-wc-prices';
	private static string $hook = '';

	public static function init(): void {
		add_action('admin_menu', [self::class, 'menu'], 20);
		add_action('admin_enqueue_scripts', [self::class, 'assets']);
	}

	public static function menu(): void {
		$hook = add_submenu_page(
			PGCO_WC_Admin::PAGE_SLUG,
			'ایندکس قیمت',
			'ایندکس قیمت',
			PGCO_WC_Admin::CAP,
			self::SLUG,
			[self::class, 'render']
		);
		self::$hook = is_string($hook) ? $hook : '';
	}

	public static function render(): void {
		if (! current_user_can(PGCO_WC_Admin::CAP)) {
			wp_die('دسترسی غیرمجاز.');
		}
		echo '<div class="wrap pgco-wc-wrap"><h1>ایندکس قیمت <span class="pgco-wc-ver">اتصال به pgco-tables</span></h1>';
		echo '<div id="pgco-wc-price-app" dir="rtl"></div>';
		echo '<noscript>برای ویرایش، جاوااسکریپت باید فعال باشد.</noscript></div>';
	}

	public static function assets(string $hook): void {
		if ('' === self::$hook || self::$hook !== $hook) {
			return;
		}
		wp_enqueue_style(
			'pgco-wc-admin',
			PGCO_WC_URL . 'assets/css/admin.css',
			[],
			PGCO_WC_VERSION
		);
		wp_enqueue_script(
			'pgco-wc-price-admin',
			PGCO_WC_URL . 'assets/js/price-admin.js',
			[],
			PGCO_WC_VERSION,
			true
		);
		wp_localize_script('pgco-wc-price-admin', 'PGCO_WC_PRICE_ADMIN', [
			'ajaxUrl' => admin_url('admin-ajax.php'),
			'nonce'   => wp_create_nonce(PGCO_WC_Admin::NONCE_KEY),
			'catalog' => PGCO_WC_Catalog::get(),
			'shapes'  => PGCO_WC_Shapes::all(),
			'tables'  => PGCO_WC_Price_Engine::list_tables(),
		]);
	}
}
