<?php
/**
 * Plugin Name: PGCO Weight Calculator
 * Plugin URI: https://github.com/moeinoa/pgco-weight-calculator
 * Description: ابزار محاسبه وزن آهن‌آلات پتروگرایش با اتصال فقط‌خواندنی به جداول قیمت PGCO Tables، شماتیک پارامتریک SVG، لیست برآورد هزینه، خروجی اکسل (XLSX)، چاپ و ارسال به کارشناس.
 * Version: 1.0.8
 * Author: Moein Akbari
 * Author URI: https://moein-akbari.ir/
 * Text Domain: pgco-weight-calculator
 * Requires at least: 6.0
 * Requires PHP: 8.1
 * License: GPL-2.0-or-later
 *
 * @package pgco-weight-calculator
 */

defined('ABSPATH') || exit;

define('PGCO_WC_VERSION', '1.0.8');
define('PGCO_WC_FILE', __FILE__);
define('PGCO_WC_DIR', plugin_dir_path(__FILE__));
define('PGCO_WC_URL', plugin_dir_url(__FILE__));

require_once PGCO_WC_DIR . 'includes/class-formula.php';
require_once PGCO_WC_DIR . 'includes/class-shapes.php';
require_once PGCO_WC_DIR . 'includes/class-catalog.php';
require_once PGCO_WC_DIR . 'includes/class-price-engine.php';
require_once PGCO_WC_DIR . 'includes/class-rest.php';
require_once PGCO_WC_DIR . 'includes/class-admin.php';
require_once PGCO_WC_DIR . 'includes/class-price-admin.php';
require_once PGCO_WC_DIR . 'includes/class-public.php';

/**
 * Activation hook: seed default catalog once if not yet stored.
 */
register_activation_hook(__FILE__, static function (): void {
	if (false === get_option(PGCO_WC_Catalog::OPTION_KEY, false)) {
		$default = PGCO_WC_Catalog::default_catalog();
		if (! empty($default['products'])) {
			update_option(PGCO_WC_Catalog::OPTION_KEY, $default, false);
		}
	}
});

/**
 * Initialize REST routes and Admin screens.
 */
add_action('plugins_loaded', static function (): void {
	PGCO_WC_Rest::init();
	if (is_admin()) {
		PGCO_WC_Admin::init();
		PGCO_WC_Price_Admin::init();
	}
});

/**
 * Public render helper and shortcode.
 */
function pgco_wc_render(array $atts = []): string {
	return PGCO_WC_Public::render($atts);
}

add_shortcode('pgco_weight_calculator', 'pgco_wc_render');
