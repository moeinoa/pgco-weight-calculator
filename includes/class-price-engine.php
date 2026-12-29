<?php
/**
 * Read-only price engine for pgco-tables.
 * Reads `_table_options` post meta of `table` posts, applies the table's VAT setting
 * (divide operation so the price matches what visitors see), matches rows, handles
 * nearest-neighbor estimation for «تماس بگیرید» rows, and converts units.
 *
 * @package pgco-weight-calculator
 */

defined('ABSPATH') || exit;

final class PGCO_WC_Price_Engine {

	/** @var array<int,array<string,mixed>|null> */
	private static array $cache = [];

	/**
	 * Clear in-request table cache (useful in CLI tests or after bulk updates).
	 */
	public static function clear_cache(): void {
		self::$cache = [];
	}

	/**
	 * List published `table` posts for the admin picker.
	 *
	 * @return array<int,array{id:int,title:string,headers:array<int,string>,rows_count:int,vat:array<string,mixed>}>
	 */
	public static function list_tables(): array {
		if (! function_exists('get_posts')) {
			return [];
		}
		$posts = get_posts([
			'post_type'      => 'table',
			'post_status'    => 'publish',
			'posts_per_page' => -1,
			'orderby'        => 'title',
			'order'          => 'ASC',
			'no_found_rows'  => true,
		]);
		$out = [];
		foreach ($posts as $p) {
			$tbl = self::read_table((int) $p->ID);
			$out[] = [
				'id'         => (int) $p->ID,
				'title'      => (string) $p->post_title,
				'headers'    => $tbl ? $tbl['headers'] : [],
				'rows_count' => $tbl ? count($tbl['body']) : 0,
				'vat'        => $tbl ? $tbl['vat'] : ['enabled' => false, 'operation' => 'none', 'rate' => 1.0],
			];
		}
		return $out;
	}

	/**
	 * Read and normalize a single pgco-tables post (strictly read-only).
	 *
	 * @return array{id:int,title:string,headers:array<int,string>,body:array<int,array<int,string>>,vat:array{enabled:bool,operation:string,rate:float},price_cols:array<int,int>}|null
	 */
	public static function read_table(int $table_id): ?array {
		if ($table_id <= 0) {
			return null;
		}
		if (array_key_exists($table_id, self::$cache)) {
			return self::$cache[$table_id];
		}

		$options = get_post_meta($table_id, '_table_options', true);
		if (! is_array($options) || empty($options['table'])) {
			self::$cache[$table_id] = null;
			return null;
		}

		$decoded = json_decode((string) $options['table'], true);
		if (! is_array($decoded) || (empty($decoded['head']) && empty($decoded['body']))) {
			self::$cache[$table_id] = null;
			return null;
		}

		$headers = array_map(
			static fn($h) => self::clean_text((string) $h),
			(array) ($decoded['head'][0] ?? [])
		);
		$body = [];
		foreach ((array) ($decoded['body'] ?? []) as $row) {
			if (is_array($row)) {
				$body[] = array_map(static fn($c) => (string) $c, array_values($row));
			}
		}

		// VAT settings via pgco-tables public helper when available, else fallback.
		if (class_exists('\PGCO_Tables\PostType') && method_exists('\PGCO_Tables\PostType', 'vat_settings')) {
			$vat_raw = \PGCO_Tables\PostType::vat_settings($options);
			$vat = [
				'enabled'   => ! empty($vat_raw['enabled']),
				'operation' => (string) ($vat_raw['operation'] ?? 'none'),
				'rate'      => (float) ($vat_raw['rate'] ?? 1.0),
			];
		} else {
			$mode = (string) ($options['vat-mode'] ?? '');
			$op   = (string) ($options['price-operation'] ?? 'multiply');
			$rate = self::parse_number((string) ($options['price-multiplier'] ?? '1.1'));
			$vat  = [
				'enabled'   => in_array($mode, ['add', 'show', '1', 'yes', 'on'], true),
				'operation' => in_array($op, ['divide', 'multiply'], true) ? $op : 'multiply',
				'rate'      => ($rate && $rate > 0) ? $rate : 1.1,
			];
		}

		$price_cols = [];
		if (class_exists('\PGCO_Tables\PostType') && method_exists('\PGCO_Tables\PostType', 'price_columns')) {
			$price_cols = array_map('intval', (array) \PGCO_Tables\PostType::price_columns($options));
		} elseif (! empty($options['sale-columns'])) {
			foreach (preg_split('/[\s,،]+/u', trim((string) $options['sale-columns'])) ?: [] as $part) {
				$n = (int) self::parse_number($part);
				if ($n > 0) {
					$price_cols[] = $n;
				}
			}
		}

		$title = function_exists('get_the_title') ? (string) get_the_title($table_id) : "جدول {$table_id}";

		$result = [
			'id'         => $table_id,
			'title'      => $title,
			'headers'    => $headers,
			'body'       => $body,
			'vat'        => $vat,
			'price_cols' => $price_cols,
		];
		self::$cache[$table_id] = $result;
		return $result;
	}

	/**
	 * Resolve price for a subcategory + computed weight + input values.
	 *
	 * @param array<string,mixed> $weight_result Result from PGCO_WC_Catalog::compute().
	 * @return array<string,mixed> Includes both public fields and `debug` for admin live test.
	 */
	public static function price_for(string $pid, string $sid, array $weight_result, bool $include_debug = false): array {
		$found = PGCO_WC_Catalog::find_subcategory($pid, $sid, false);
		if (! $found) {
			return self::build_response('error', 0, 0, '', false, $include_debug, ['notes' => 'زیردسته پیدا نشد.']);
		}

		$sub     = $found['sub'];
		$sources = (array) ($sub['sources'] ?? []);
		$values  = (array) ($weight_result['values'] ?? []);
		$length  = (float) ($weight_result['length'] ?? 6);
		$qty     = (float) ($weight_result['qty'] ?? 1);
		$unit_w  = (float) ($weight_result['unit_weight'] ?? 0);
		$total_w = (float) ($weight_result['total_weight'] ?? 0);

		if (! $sources) {
			return self::build_response('contact', 0, 0, '', false, $include_debug, ['notes' => 'هیچ جدول قیمتی به این زیردسته متصل نشده است.']);
		}

		$fallback_contact_candidate = null;
		$notes = [];

		foreach ($sources as $src) {
			$table_id = (int) ($src['table_id'] ?? 0);
			if ($table_id <= 0) {
				continue;
			}

			// 1. Check `when` conditions.
			if (! self::check_when((array) ($src['when'] ?? []), $values)) {
				continue;
			}

			$tbl = self::read_table($table_id);
			if (! $tbl) {
				$notes[] = "جدول {$table_id} خوانده نشد یا خالی است.";
				continue;
			}

			$price_col_idx = self::resolve_price_col($tbl, (int) ($src['price_col'] ?? -1));
			$match_rules   = (array) ($src['match'] ?? []);

			// 2. Find matching row(s).
			$matched_indices = [];
			foreach ($tbl['body'] as $ri => $row) {
				if (self::row_matches($row, $tbl['headers'], $match_rules, $values)) {
					$matched_indices[] = $ri;
				}
			}

			if (! $matched_indices) {
				$notes[] = "در جدول {$table_id} ({$tbl['title']}) ردیف مطابق پیدا نشد.";
				continue;
			}

			// Prefer first matched row that has a numeric price.
			$best_ri = null;
			foreach ($matched_indices as $ri) {
				$raw_p = self::parse_price_cell((string) ($tbl['body'][$ri][$price_col_idx] ?? ''));
				if (null !== $raw_p) {
					$best_ri = $ri;
					break;
				}
			}

			if (null !== $best_ri) {
				$row     = $tbl['body'][$best_ri];
				$raw_p   = (float) self::parse_price_cell((string) ($row[$price_col_idx] ?? ''));
				$vis_p   = self::apply_vat($raw_p, $tbl['vat']);
				$conv    = self::convert_price($vis_p, (string) ($src['unit'] ?? 'branch'), (float) ($src['row_length'] ?? 0), $length, $qty, $unit_w, $total_w);

				return self::build_response(
					'ok',
					$conv['unit_price'],
					$conv['total_price'],
					$conv['unit_label'],
					false,
					$include_debug,
					[
						'table_id'      => $table_id,
						'table_title'   => $tbl['title'],
						'row_index'     => $best_ri,
						'row_cells'     => $row,
						'raw_price'     => $raw_p,
						'visible_price' => round($vis_p, 2),
						'source_unit'   => (string) ($src['unit'] ?? 'branch'),
						'vat_operation' => $tbl['vat']['enabled'] ? $tbl['vat']['operation'] : 'none',
						'vat_rate'      => $tbl['vat']['rate'],
						'conversion'    => $conv['formula'],
						'notes'         => count($matched_indices) > 1 ? 'چند ردیف مطابق بود؛ اولین ردیف قیمت‌دار انتخاب شد.' : '',
					]
				);
			}

			// Matched row exists, but its price is «تماس بگیرید» / non-numeric. Save for nearest-neighbor fallback.
			if (null === $fallback_contact_candidate) {
				$fallback_contact_candidate = [
					'src'           => $src,
					'tbl'           => $tbl,
					'price_col_idx' => $price_col_idx,
					'matched_ri'    => $matched_indices[0],
					'match_rules'   => $match_rules,
				];
				$notes[] = "در جدول {$table_id} ({$tbl['title']}) ردیف مطابق قیمت عددی نداشت (تماس بگیرید).";
			}
		}

		// 3. Nearest-neighbor estimation inside the same table (per Figma note).
		if (null !== $fallback_contact_candidate) {
			$cand    = $fallback_contact_candidate;
			$tbl     = $cand['tbl'];
			$src     = $cand['src'];
			$nearest = self::find_nearest_priced_row(
				$tbl,
				(int) $cand['price_col_idx'],
				(array) $cand['match_rules'],
				$values
			);

			if (null !== $nearest) {
				$ri    = $nearest['row_index'];
				$row   = $tbl['body'][$ri];
				$raw_p = $nearest['raw_price'];
				$vis_p = self::apply_vat($raw_p, $tbl['vat']);
				$conv  = self::convert_price($vis_p, (string) ($src['unit'] ?? 'branch'), (float) ($src['row_length'] ?? 0), $length, $qty, $unit_w, $total_w);

				return self::build_response(
					'estimated',
					$conv['unit_price'],
					$conv['total_price'],
					$conv['unit_label'],
					true,
					$include_debug,
					[
						'table_id'      => $tbl['id'],
						'table_title'   => $tbl['title'],
						'row_index'     => $ri,
						'row_cells'     => $row,
						'raw_price'     => $raw_p,
						'visible_price' => round($vis_p, 2),
						'source_unit'   => (string) ($src['unit'] ?? 'branch'),
						'vat_operation' => $tbl['vat']['enabled'] ? $tbl['vat']['operation'] : 'none',
						'vat_rate'      => $tbl['vat']['rate'],
						'conversion'    => $conv['formula'],
						'notes'         => 'ردیف دقیق «تماس بگیرید» بود؛ نزدیک‌ترین ردیف مشابه دارای قیمت انتخاب شد (≈ تقریبی).',
					]
				);
			}
		}

		return self::build_response('contact', 0, 0, '', false, $include_debug, ['notes' => implode(' | ', $notes) ?: 'قیمت معتبری در جداول متصل یافت نشد.']);
	}

	/**
	 * Convert a visible price in the source unit into unit_price & total_price.
	 *
	 * @return array{unit_price:int,total_price:int,unit_label:string,formula:string}
	 */
	private static function convert_price(
		float $visible_price,
		string $source_unit,
		float $row_length,
		float $length,
		float $qty,
		float $unit_weight,
		float $total_weight
	): array {
		switch ($source_unit) {
			case 'meter':
				$unit_p  = (int) round($visible_price * $length);
				$total_p = (int) round($visible_price * $length * $qty);
				return [
					'unit_price'  => $unit_p,
					'total_price' => $total_p,
					'unit_label'  => 'هر شاخه',
					'formula'     => sprintf('%s (متری) × %s متر × %s تعداد', number_format($visible_price), $length, $qty),
				];

			case 'kg':
				$unit_p  = (int) round($visible_price * $unit_weight);
				$total_p = (int) round($visible_price * $total_weight);
				return [
					'unit_price'  => $unit_p,
					'total_price' => $total_p,
					'unit_label'  => 'هر شاخه',
					'formula'     => sprintf('%s (کیلویی) × %s کیلوگرم کل', number_format($visible_price), $total_weight),
				];

			case 'piece':
				$unit_p  = (int) round($visible_price);
				$total_p = (int) round($visible_price * $qty);
				return [
					'unit_price'  => $unit_p,
					'total_price' => $total_p,
					'unit_label'  => 'هر عدد',
					'formula'     => sprintf('%s (عددی) × %s تعداد', number_format($visible_price), $qty),
				];

			case 'branch':
			default:
				$base_len = $row_length > 0 ? $row_length : ($length > 0 ? $length : 6.0);
				$ratio    = $base_len > 0 ? ($length / $base_len) : 1.0;
				$unit_p   = (int) round($visible_price * $ratio);
				$total_p  = (int) round($unit_p * $qty);
				return [
					'unit_price'  => $unit_p,
					'total_price' => $total_p,
					'unit_label'  => 'هر شاخه',
					'formula'     => sprintf('%s (شاخه %s متری) × (%s/%s) × %s تعداد', number_format($visible_price), $base_len, $length, $base_len, $qty),
				];
		}
	}

	/**
	 * Apply table VAT rule so the price equals what visitors see in the table.
	 * In `divide` mode, sheet stores VAT-included price, so the page shows raw / rate.
	 */
	private static function apply_vat(float $raw_price, array $vat): float {
		if (! empty($vat['enabled']) && 'divide' === ($vat['operation'] ?? '') && (float) ($vat['rate'] ?? 0) > 0) {
			return $raw_price / (float) $vat['rate'];
		}
		return $raw_price;
	}

	private static function check_when(array $when, array $values): bool {
		foreach ($when as $field_key => $expected_raw) {
			$actual = self::clean_text((string) ($values[$field_key] ?? ''));
			$alts   = explode('|', (string) $expected_raw);
			$ok     = false;
			foreach ($alts as $alt) {
				$alt = self::clean_text($alt);
				if ($actual === $alt) {
					$ok = true;
					break;
				}
				if (is_numeric($actual) && is_numeric($alt) && abs((float) $actual - (float) $alt) < 1e-6) {
					$ok = true;
					break;
				}
			}
			if (! $ok) {
				return false;
			}
		}
		return true;
	}

	private static function row_matches(array $row, array $headers, array $rules, array $values): bool {
		foreach ($rules as $rule) {
			$ci = self::resolve_col_index($headers, $rule['col'] ?? '');
			if (null === $ci || ! array_key_exists($ci, $row)) {
				return false;
			}
			$cell = self::clean_text((string) $row[$ci]);
			$expr = (string) ($rule['expr'] ?? '');
			$mode = (string) ($rule['mode'] ?? 'exact');

			$alts = explode('|', $expr);
			$hit  = false;
			foreach ($alts as $alt) {
				$target = self::clean_text(self::expand_template($alt, $values));
				if ('number' === $mode) {
					$cn = self::extract_first_number($cell);
					$tn = self::extract_first_number($target);
					if (null !== $cn && null !== $tn && abs($cn - $tn) < 1e-6) {
						$hit = true;
						break;
					}
				} elseif ('contains' === $mode) {
					if ('' !== $target && self::str_contains_ci($cell, $target)) {
						$hit = true;
						break;
					}
				} else {
					if (self::str_lower($cell) === self::str_lower($target)) {
						$hit = true;
						break;
					}
				}
			}
			if (! $hit) {
				return false;
			}
		}
		return true;
	}

	/**
	 * Find the closest priced row in the same table using numeric distance across match columns.
	 *
	 * @return array{row_index:int,raw_price:float}|null
	 */
	private static function find_nearest_priced_row(array $tbl, int $price_col_idx, array $rules, array $values): ?array {
		$targets = [];
		foreach ($rules as $rule) {
			$ci = self::resolve_col_index($tbl['headers'], $rule['col'] ?? '');
			if (null === $ci) {
				continue;
			}
			$first_alt = explode('|', (string) ($rule['expr'] ?? ''))[0] ?? '';
			$expanded  = self::expand_template($first_alt, $values);
			$num       = self::extract_first_number($expanded);
			if (null !== $num) {
				$targets[] = ['ci' => $ci, 'num' => $num];
			}
		}

		$best = null;
		foreach ($tbl['body'] as $ri => $row) {
			$raw_p = self::parse_price_cell((string) ($row[$price_col_idx] ?? ''));
			if (null === $raw_p) {
				continue;
			}
			$dist = 0.0;
			foreach ($targets as $t) {
				$cn = self::extract_first_number((string) ($row[$t['ci']] ?? ''));
				if (null === $cn) {
					$dist += 100.0;
				} else {
					$denom = max(1.0, abs($t['num']));
					$dist += abs($cn - $t['num']) / $denom;
				}
			}
			if (null === $best || $dist < $best['dist']) {
				$best = [
					'dist'      => $dist,
					'row_index' => $ri,
					'raw_price' => $raw_p,
				];
			}
		}

		return $best ? ['row_index' => $best['row_index'], 'raw_price' => $best['raw_price']] : null;
	}

	private static function resolve_price_col(array $tbl, int $configured): int {
		if ($configured >= 0) {
			return $configured;
		}
		if (! empty($tbl['price_cols'])) {
			return max(0, (int) $tbl['price_cols'][0] - 1);
		}
		$ncols = count($tbl['headers']);
		return $ncols > 0 ? $ncols - 1 : 0;
	}

	private static function resolve_col_index(array $headers, int|string $col): ?int {
		if (is_int($col) || (is_string($col) && ctype_digit($col))) {
			return (int) $col;
		}
		$target = self::str_lower(self::clean_text((string) $col));
		foreach ($headers as $i => $h) {
			if (self::str_lower(self::clean_text($h)) === $target) {
				return (int) $i;
			}
		}
		return null;
	}

	private static function str_lower(string $s): string {
		return function_exists('mb_strtolower') ? mb_strtolower($s, 'UTF-8') : strtolower($s);
	}

	private static function str_contains_ci(string $haystack, string $needle): bool {
		if (function_exists('mb_stripos')) {
			return false !== mb_stripos($haystack, $needle, 0, 'UTF-8');
		}
		return false !== stripos($haystack, $needle);
	}

	private static function expand_template(string $tpl, array $values): string {
		return (string) preg_replace_callback('/\{([a-z0-9_]+)\}/iu', static function ($m) use ($values) {
			$k = strtolower((string) $m[1]);
			return array_key_exists($k, $values) ? (string) $values[$k] : '';
		}, $tpl);
	}

	private static function clean_text(string $s): string {
		$s = PGCO_WC_Formula::normalize($s);
		$s = str_replace("\xC2\xA0", ' ', $s);
		$s = (string) preg_replace('/\s+/u', ' ', $s);
		return trim($s);
	}

	private static function extract_first_number(string $s): ?float {
		$s = self::clean_text($s);
		if (preg_match('/-?\d+(?:\.\d+)?/u', $s, $m)) {
			return (float) $m[0];
		}
		return null;
	}

	public static function parse_number(string $raw): ?float {
		if (class_exists('\PGCO_Tables\PriceRange') && method_exists('\PGCO_Tables\PriceRange', 'parse_number')) {
			$val = \PGCO_Tables\PriceRange::parse_number($raw);
			return (null !== $val && is_numeric($val)) ? (float) $val : null;
		}
		return self::parse_price_cell($raw);
	}

	private static function parse_price_cell(string $raw): ?float {
		$s = PGCO_WC_Formula::normalize($raw);
		$s = str_replace([',', '،', "\u{066C}", ' ', "\xC2\xA0", 'تومان', 'ریال'], '', $s);
		$s = trim($s);
		if ('' === $s || ! preg_match('/^\d+(?:\.\d+)?$/u', $s)) {
			return null;
		}
		$v = (float) $s;
		return $v > 0 ? $v : null;
	}

	private static function build_response(
		string $status,
		int $unit_price,
		int $total_price,
		string $unit_label,
		bool $estimated,
		bool $include_debug,
		array $debug = []
	): array {
		$out = [
			'status'      => $status,
			'unit_price'  => $unit_price,
			'total_price' => $total_price,
			'unit_label'  => $unit_label,
			'estimated'   => $estimated,
		];
		if ($include_debug) {
			$out['debug'] = $debug;
		}
		return $out;
	}
}
