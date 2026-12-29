<?php
/**
 * Public frontend renderer for [pgco_weight_calculator] and pgco_wc_render().
 * Strips all internal price-table sources before passing catalog data to the browser.
 *
 * @package pgco-weight-calculator
 */

defined('ABSPATH') || exit;

final class PGCO_WC_Public {

	private static bool $enqueued = false;

	/**
	 * Render the calculator HTML and enqueue assets on demand.
	 */
	public static function render(array $atts = []): string {
		$products = self::public_products();
		if (! $products) {
			return '<div class="pgco-wc-empty" dir="rtl">در حال حاضر مقطعی برای محاسبه فعال نیست.</div>';
		}

		self::enqueue($products);

		ob_start();
		$pgco_wc_products = $products;
		include PGCO_WC_DIR . 'templates/calculator.php';
		return (string) ob_get_clean();
	}

	/**
	 * Only active products & active subcategories, with `sources` stripped and auto SVG icons attached.
	 *
	 * @return array<int,array<string,mixed>>
	 */
	public static function public_products(): array {
		$catalog = PGCO_WC_Catalog::get();
		$out     = [];
		foreach ((array) ($catalog['products'] ?? []) as $p) {
			if (empty($p['active'])) {
				continue;
			}
			$subs = [];
			foreach ((array) ($p['subcategories'] ?? []) as $s) {
				if (empty($s['active'])) {
					continue;
				}
				$shape = (string) ($s['shape'] ?? $p['shape'] ?? 'pipe');
				$length_mode = (string) ($s['length_mode'] ?? 'pills');
				$subs[] = [
					'id'               => (string) $s['id'],
					'title'            => (string) $s['title'],
					'subtitle'         => (string) ($s['subtitle'] ?? ''),
					'shape'            => $shape,
					'icon_svg'         => PGCO_WC_Shapes::icon_svg($shape),
					'density'          => (float) ($s['density'] ?? 7.85),
					'lengths'          => array_values(array_map('floatval', (array) ($s['lengths'] ?? [6]))),
					'default_length'   => (float) ($s['default_length'] ?? 6),
					'length_mode'      => in_array($length_mode, ['pills', 'input'], true) ? $length_mode : 'pills',
					'length_unit'      => (string) ($s['length_unit'] ?? 'm'),
					'count_unit'       => (string) ($s['count_unit'] ?? 'شاخه'),
					'fields'           => array_values((array) ($s['fields'] ?? [])),
					'tables'           => (object) ((array) ($s['tables'] ?? [])),
					'formula_kg_m'     => (string) ($s['formula_kg_m'] ?? ''),
					'formula_area_mm2' => (string) ($s['formula_area_mm2'] ?? ''),
					'shape_params'     => (object) (is_array($s['shape_params'] ?? null) ? $s['shape_params'] : []),
				];
			}
			if (! $subs) {
				continue;
			}
			$pshape = (string) ($p['shape'] ?? 'pipe');
			$out[] = [
				'id'            => (string) $p['id'],
				'title'         => (string) $p['title'],
				'subtitle'      => (string) ($p['subtitle'] ?? ''),
				'shape'         => $pshape,
				'icon_svg'      => PGCO_WC_Shapes::icon_svg($pshape),
				'subcategories' => $subs,
			];
		}
		return $out;
	}

	private static function enqueue(array $products): void {
		if (self::$enqueued) {
			return;
		}
		self::$enqueued = true;

		wp_enqueue_style(
			'pgco-wc-public',
			PGCO_WC_URL . 'assets/css/public.css',
			[],
			PGCO_WC_VERSION
		);
		wp_enqueue_style(
			'pgco-wc-print',
			PGCO_WC_URL . 'assets/css/print.css',
			['pgco-wc-public'],
			PGCO_WC_VERSION,
			'print'
		);
		wp_enqueue_script(
			'pgco-wc-formula',
			PGCO_WC_URL . 'assets/js/formula.js',
			[],
			PGCO_WC_VERSION,
			true
		);
		wp_enqueue_script(
			'pgco-wc-shapes',
			PGCO_WC_URL . 'assets/js/shapes.js',
			[],
			PGCO_WC_VERSION,
			true
		);
		wp_enqueue_script(
			'pgco-wc-xlsx',
			PGCO_WC_URL . 'assets/js/xlsx-export.js',
			[],
			PGCO_WC_VERSION,
			true
		);
		wp_enqueue_script(
			'pgco-wc-calculator',
			PGCO_WC_URL . 'assets/js/calculator.js',
			['pgco-wc-formula', 'pgco-wc-shapes'],
			PGCO_WC_VERSION,
			true
		);
		wp_enqueue_script(
			'pgco-wc-list',
			PGCO_WC_URL . 'assets/js/list.js',
			['pgco-wc-calculator', 'pgco-wc-xlsx'],
			PGCO_WC_VERSION,
			true
		);
		wp_localize_script('pgco-wc-calculator', 'PGCO_WC_DATA', [
			'ajaxUrl'  => esc_url_raw(admin_url('admin-ajax.php')),
			'pageUrl'  => esc_url_raw(home_url(add_query_arg([]))),
			'products' => $products,
		]);
	}
}
