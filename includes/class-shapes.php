<?php
/**
 * Registry of schematic shapes and automatic card icons (derived from shape id, like Ahanshahr).
 *
 * @package pgco-weight-calculator
 */

defined('ABSPATH') || exit;

final class PGCO_WC_Shapes {

	/**
	 * All supported shapes: id => [label, params, icon_svg].
	 *
	 * @return array<string,array{id:string,label:string,params:array<int,string>,icon_svg:string}>
	 */
	public static function all(): array {
		return [
			'pipe' => [
				'id'       => 'pipe',
				'label'    => 'لوله (مقطع دایره‌ای توخالی)',
				'params'   => ['d', 't'],
				'icon_svg' => self::icon_svg('pipe'),
			],
			'box' => [
				'id'       => 'box',
				'label'    => 'قوطی و پروفیل (مقطع مستطیلی/مربعی توخالی)',
				'params'   => ['a', 'b', 't'],
				'icon_svg' => self::icon_svg('box'),
			],
			'angle' => [
				'id'       => 'angle',
				'label'    => 'نبشی (مقطع L)',
				'params'   => ['a', 'b', 't'],
				'icon_svg' => self::icon_svg('angle'),
			],
			'cable_tray' => [
				'id'       => 'cable_tray',
				'label'    => 'سینی کابل (مقطع U لبه‌دار)',
				'params'   => ['w', 'h', 't'],
				'icon_svg' => self::icon_svg('cable_tray'),
			],
			'cable_ladder' => [
				'id'       => 'cable_ladder',
				'label'    => 'نردبان کابل (دو ریل و پله)',
				'params'   => ['w', 'h', 't'],
				'icon_svg' => self::icon_svg('cable_ladder'),
			],
			'fence_post' => [
				'id'       => 'fence_post',
				'label'    => 'پایه فنس (لوله درپوش‌دار)',
				'params'   => ['d', 't'],
				'icon_svg' => self::icon_svg('fence_post'),
			],
		];
	}

	/**
	 * Is shape id valid?
	 */
	public static function exists(string $shape_id): bool {
		return isset(self::all()[$shape_id]);
	}

	/**
	 * Crisp monochrome 24×24 inline SVG icon automatically mapped to a shape id.
	 */
	public static function icon_svg(string $shape_id): string {
		$inner = match ($shape_id) {
			'pipe' => '<circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="12" cy="12" r="4.5" stroke="currentColor" stroke-width="1.75" fill="none"/>',
			'box' => '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5" stroke="currentColor" stroke-width="2" fill="none"/><rect x="7.5" y="8.5" width="9" height="7" rx="0.5" stroke="currentColor" stroke-width="1.5" fill="none"/>',
			'angle' => '<path d="M5 4v16h15v-3.5H8.5V4H5z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/>',
			'cable_tray' => '<path d="M3 8h2v8h14V8h2v10H3V8zM5 8H2.5M21.5 8H19" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M8 15h8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
			'cable_ladder' => '<path d="M4 5v14M20 5v14M4 8.5h16M4 12h16M4 15.5h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/>',
			'fence_post' => '<path d="M9 6h6v15H9V6zM8 6l4-3 4 3H8z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none"/><path d="M5 10h4M15 10h4M5 15h4M15 15h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
			default => '<rect x="4" y="4" width="16" height="16" rx="2" stroke="currentColor" stroke-width="2" fill="none"/>',
		};

		return '<svg class="pgco-wc-shape-icon pgco-wc-shape-icon--' . esc_attr($shape_id) . '" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">' . $inner . '</svg>';
	}
}
