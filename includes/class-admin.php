<?php
/**
 * Admin screen: Catalog & Formulas editor (mirrors Ahanshahr's AWC_Admin layout & UX).
 *
 * @package pgco-weight-calculator
 */

defined('ABSPATH') || exit;

final class PGCO_WC_Admin {

	public const PAGE_SLUG  = 'pgco-weight-calculator';
	public const NONCE_KEY  = 'pgco_wc_admin_nonce';
	public const CAP        = 'manage_options';

	public static function init(): void {
		add_action('admin_menu', [self::class, 'register_menu']);
		add_action('admin_enqueue_scripts', [self::class, 'enqueue_assets']);
		add_action('wp_ajax_pgco_wc_admin_save', [self::class, 'ajax_save']);
		add_action('wp_ajax_pgco_wc_admin_reset', [self::class, 'ajax_reset']);
		add_action('wp_ajax_pgco_wc_admin_test', [self::class, 'ajax_test']);
	}

	public static function register_menu(): void {
		add_menu_page(
			'ماشین‌حساب وزن',
			'ماشین‌حساب وزن',
			self::CAP,
			self::PAGE_SLUG,
			[self::class, 'render_page'],
			'dashicons-calculator',
			58
		);
	}

	public static function enqueue_assets(string $hook): void {
		if ('toplevel_page_' . self::PAGE_SLUG !== $hook) {
			return;
		}
		wp_enqueue_style(
			'pgco-wc-admin',
			PGCO_WC_URL . 'assets/css/admin.css',
			[],
			PGCO_WC_VERSION
		);
		wp_enqueue_script(
			'pgco-wc-admin',
			PGCO_WC_URL . 'assets/js/admin.js',
			[],
			PGCO_WC_VERSION,
			true
		);
		wp_localize_script('pgco-wc-admin', 'PGCO_WC_ADMIN', [
			'ajaxUrl' => admin_url('admin-ajax.php'),
			'nonce'   => wp_create_nonce(self::NONCE_KEY),
			'catalog' => PGCO_WC_Catalog::get(),
			'shapes'  => PGCO_WC_Shapes::all(),
			'funcs'   => array_keys(PGCO_WC_Formula::FUNCS),
			'units'   => ['شاخه', 'متر', 'عدد'],
		]);
	}

	public static function render_page(): void {
		if (! current_user_can(self::CAP)) {
			wp_die('دسترسی غیرمجاز.');
		}
		echo '<div class="wrap pgco-wc-wrap"><h1>ماشین‌حساب وزن آهن‌آلات <span class="pgco-wc-ver">v' . esc_html(PGCO_WC_VERSION) . '</span></h1>';
		echo '<div id="pgco-wc-app" dir="rtl"></div>';
		echo '<noscript>برای ویرایش، جاوااسکریپت باید فعال باشد.</noscript></div>';
	}

	public static function guard(): void {
		check_ajax_referer(self::NONCE_KEY, 'nonce');
		if (! current_user_can(self::CAP)) {
			wp_send_json_error(['message' => 'دسترسی غیرمجاز.'], 403);
		}
	}

	public static function ajax_save(): void {
		self::guard();
		$raw_json = isset($_POST['catalog']) ? wp_unslash((string) $_POST['catalog']) : '';
		$decoded  = json_decode($raw_json, true);
		if (! is_array($decoded)) {
			wp_send_json_error(['message' => 'داده JSON نامعتبر است.']);
		}
		$res = PGCO_WC_Catalog::save($decoded);
		if (empty($res['ok'])) {
			wp_send_json_error(['message' => (string) ($res['error'] ?? 'خطا در ذخیره.')]);
		}
		wp_send_json_success(['catalog' => $res['catalog'], 'message' => 'کاتالوگ با موفقیت ذخیره شد.']);
	}

	public static function ajax_reset(): void {
		self::guard();
		$catalog = PGCO_WC_Catalog::reset_default();
		wp_send_json_success(['catalog' => $catalog, 'message' => 'داده‌های پیش‌فرض بازگردانی شدند.']);
	}

	public static function ajax_test(): void {
		self::guard();
		$pid    = sanitize_key((string) wp_unslash($_POST['pid'] ?? ''));
		$sid    = sanitize_key((string) wp_unslash($_POST['sid'] ?? ''));
		$length = (float) ($_POST['length'] ?? 6);
		$qty    = (float) ($_POST['qty'] ?? 1);
		$values = isset($_POST['values']) ? json_decode(wp_unslash((string) $_POST['values']), true) : [];
		$values = is_array($values) ? $values : [];

		$weight = PGCO_WC_Catalog::compute($pid, $sid, $values, $length, $qty, false);
		if (isset($weight['error'])) {
			wp_send_json_error(['message' => $weight['error']]);
		}
		$price = PGCO_WC_Price_Engine::price_for($pid, $sid, $weight, true);
		wp_send_json_success(['weight' => $weight, 'price' => $price]);
	}
}
