<?php
/**
 * Catalog storage, validation, default seeding and weight calculation.
 *
 * @package pgco-weight-calculator
 */

defined('ABSPATH') || exit;

final class PGCO_WC_Catalog {

	public const OPTION_KEY = 'pgco_wc_catalog';
	public const SCHEMA     = 1;

	/**
	 * Current catalog (option if saved, else default-catalog.json).
	 *
	 * @return array{schema:int,products:array<int,array<string,mixed>>}
	 */
	public static function get(): array {
		$stored = get_option(self::OPTION_KEY, null);
		if (is_array($stored) && ! empty($stored['products']) && is_array($stored['products'])) {
			return $stored;
		}
		return self::default_catalog();
	}

	/**
	 * Load default catalog from data/default-catalog.json.
	 *
	 * @return array{schema:int,products:array<int,array<string,mixed>>}
	 */
	public static function default_catalog(): array {
		$file = PGCO_WC_DIR . 'data/default-catalog.json';
		if (! is_readable($file)) {
			return ['schema' => self::SCHEMA, 'products' => []];
		}
		$decoded = json_decode((string) file_get_contents($file), true);
		if (! is_array($decoded) || ! isset($decoded['products']) || ! is_array($decoded['products'])) {
			return ['schema' => self::SCHEMA, 'products' => []];
		}
		$decoded['schema'] = self::SCHEMA;
		return $decoded;
	}

	/**
	 * Reset stored option to default-catalog.json.
	 */
	public static function reset_default(): array {
		$default = self::default_catalog();
		update_option(self::OPTION_KEY, $default, false);
		return $default;
	}

	/**
	 * Validate and save catalog data.
	 *
	 * @return array{ok:bool,error?:string,catalog?:array<string,mixed>}
	 */
	public static function save(array $raw): array {
		$products = $raw['products'] ?? null;
		if (! is_array($products)) {
			return ['ok' => false, 'error' => 'ساختار کاتالوگ نامعتبر است (کلید products یافت نشد).'];
		}

		$clean_products = [];
		foreach ($products as $p) {
			if (! is_array($p)) {
				continue;
			}
			$pid = self::sanitize_id((string) ($p['id'] ?? ''));
			if ('' === $pid) {
				return ['ok' => false, 'error' => 'شناسه‌ی یکی از مقاطع خالی یا نامعتبر است.'];
			}
			$shape = (string) ($p['shape'] ?? 'pipe');
			if (! PGCO_WC_Shapes::exists($shape)) {
				$shape = 'pipe';
			}

			$clean_subs = [];
			foreach ((array) ($p['subcategories'] ?? []) as $s) {
				if (! is_array($s)) {
					continue;
				}
				$sid = self::sanitize_id((string) ($s['id'] ?? ''));
				if ('' === $sid) {
					return ['ok' => false, 'error' => "شناسه‌ی یکی از زیردسته‌های «{$pid}» خالی است."];
				}
				$sub_shape = (string) ($s['shape'] ?? $shape);
				if (! PGCO_WC_Shapes::exists($sub_shape)) {
					$sub_shape = $shape;
				}

				$fields = self::sanitize_fields((array) ($s['fields'] ?? []));
				$tables = self::sanitize_tables((array) ($s['tables'] ?? []));
				$allowed_vars = ['density', 'length', 'qty'];
				$table_cols   = [];
				$defaults     = [
					'density' => (float) ($s['density'] ?? 7.85),
					'length'  => (float) ($s['default_length'] ?? 6),
					'qty'     => 1.0,
				];
				foreach ($fields as $f) {
					$allowed_vars[] = $f['key'];
					$defaults[$f['key']] = self::field_numeric_value($f, (string) ($f['default'] ?? ''));
				}
				foreach ($tables as $tid => $tbl) {
					$table_cols[$tid] = $tbl['columns'];
				}

				$formula_kg_m     = trim((string) ($s['formula_kg_m'] ?? ''));
				$formula_area_mm2 = trim((string) ($s['formula_area_mm2'] ?? ''));
				$raw_shape_params = is_array($s['shape_params'] ?? null) ? $s['shape_params'] : [];
				$shape_params     = [];
				foreach ($raw_shape_params as $pk => $expr) {
					$pk_clean   = strtolower((string) preg_replace('/[^a-z0-9_]/i', '', (string) $pk));
					$expr_clean = trim((string) $expr);
					if ('' === $pk_clean || '' === $expr_clean) {
						continue;
					}
					$err_sp = PGCO_WC_Formula::validate($expr_clean, $allowed_vars, $table_cols);
					if (null !== $err_sp) {
						return ['ok' => false, 'error' => "خطا در نگاشت ضلع «{$pk_clean}» در شماتیک «{$sid}»: {$err_sp}"];
					}
					$shape_params[$pk_clean] = $expr_clean;
				}

				if ('' === $formula_kg_m) {
					return ['ok' => false, 'error' => "فرمول وزن هر متر برای «{$sid}» خالی است."];
				}
				$err = PGCO_WC_Formula::validate($formula_kg_m, $allowed_vars, $table_cols);
				if (null !== $err) {
					return ['ok' => false, 'error' => "خطا در فرمول وزن «{$sid}»: {$err}"];
				}
				if ('' !== $formula_area_mm2) {
					$err_a = PGCO_WC_Formula::validate($formula_area_mm2, $allowed_vars, $table_cols);
					if (null !== $err_a) {
						return ['ok' => false, 'error' => "خطا در فرمول مساحت «{$sid}»: {$err_a}"];
					}
				}

				// Verify positive weight with default values.
				try {
					$test_kgm = PGCO_WC_Formula::evaluate($formula_kg_m, $defaults, $tables);
					if ($test_kgm <= 0) {
						return ['ok' => false, 'error' => "نتیجه‌ی فرمول «{$sid}» با مقادیر پیش‌فرض باید بزرگ‌تر از صفر باشد."];
					}
				} catch (PGCO_WC_Formula_Exception $e) {
					return ['ok' => false, 'error' => "اجرای فرمول «{$sid}» با مقادیر پیش‌فرض خطا داد: " . $e->getMessage()];
				}

				$lengths = array_values(array_filter(array_map('floatval', (array) ($s['lengths'] ?? [6])), static fn($v) => $v > 0));
				if (! $lengths) {
					$lengths = [6.0];
				}
				$def_len = (float) ($s['default_length'] ?? $lengths[0]);
				if ($def_len <= 0) {
					$def_len = $lengths[0];
				}

				$length_mode = (string) ($s['length_mode'] ?? 'pills');

				$clean_subs[] = [
					'id'               => $sid,
					'title'            => sanitize_text_field((string) ($s['title'] ?? $sid)),
					'subtitle'         => sanitize_text_field((string) ($s['subtitle'] ?? '')),
					'shape'            => $sub_shape,
					'active'           => ! isset($s['active']) || ! empty($s['active']),
					'density'          => max(0.01, (float) ($s['density'] ?? 7.85)),
					'lengths'          => $lengths,
					'default_length'   => $def_len,
					'length_mode'      => in_array($length_mode, ['pills', 'input'], true) ? $length_mode : 'pills',
					'length_unit'      => sanitize_text_field((string) ($s['length_unit'] ?? 'm')),
					'count_unit'       => sanitize_text_field((string) ($s['count_unit'] ?? 'شاخه')),
					'fields'           => $fields,
					'tables'           => $tables,
					'formula_kg_m'     => $formula_kg_m,
					'formula_area_mm2' => $formula_area_mm2,
					'shape_params'     => $shape_params,
					'sources'          => self::sanitize_sources((array) ($s['sources'] ?? [])),
				];
			}

			$clean_products[] = [
				'id'            => $pid,
				'title'         => sanitize_text_field((string) ($p['title'] ?? $pid)),
				'subtitle'      => sanitize_text_field((string) ($p['subtitle'] ?? '')),
				'shape'         => $shape,
				'active'        => ! isset($p['active']) || ! empty($p['active']),
				'subcategories' => $clean_subs,
			];
		}

		$catalog = [
			'schema'   => self::SCHEMA,
			'products' => $clean_products,
		];
		update_option(self::OPTION_KEY, $catalog, false);
		return ['ok' => true, 'catalog' => $catalog];
	}

	/**
	 * Find product + subcategory by IDs.
	 *
	 * @return array{product:array<string,mixed>,sub:array<string,mixed>}|null
	 */
	public static function find_subcategory(string $pid, string $sid, bool $only_active = false): ?array {
		$catalog = self::get();
		foreach ((array) ($catalog['products'] ?? []) as $product) {
			if (($product['id'] ?? '') !== $pid) {
				continue;
			}
			if ($only_active && empty($product['active'])) {
				return null;
			}
			foreach ((array) ($product['subcategories'] ?? []) as $sub) {
				if (($sub['id'] ?? '') !== $sid) {
					continue;
				}
				if ($only_active && empty($sub['active'])) {
					return null;
				}
				return ['product' => $product, 'sub' => $sub];
			}
		}
		return null;
	}

	/**
	 * Compute weights and geometry for a subcategory and user input values.
	 *
	 * @param array<string,mixed> $values Raw user values keyed by field key.
	 * @return array<string,mixed> On error contains key `error`.
	 */
	public static function compute(string $pid, string $sid, array $values, float $length = 0, float $qty = 1, bool $only_active = false): array {
		$found = self::find_subcategory($pid, $sid, $only_active);
		if (! $found) {
			return ['error' => 'محصول یا زیردسته‌ی انتخاب‌شده پیدا نشد.'];
		}
		$sub = $found['sub'];

		$length = $length > 0 ? $length : (float) ($sub['default_length'] ?? 6);
		$qty    = $qty > 0 ? $qty : 1.0;

		$vars = [
			'density' => (float) ($sub['density'] ?? 7.85),
			'length'  => $length,
			'qty'     => $qty,
		];
		$clean_values = [];

		foreach ((array) ($sub['fields'] ?? []) as $f) {
			$key = (string) ($f['key'] ?? '');
			if ('' === $key) {
				continue;
			}
			$raw = array_key_exists($key, $values) ? (string) $values[$key] : (string) ($f['default'] ?? '');
			$raw = trim(PGCO_WC_Formula::normalize($raw));
			$clean_values[$key] = $raw;
			$vars[$key] = self::field_numeric_value($f, $raw);
		}

		$tables = (array) ($sub['tables'] ?? []);

		try {
			$kg_per_meter = PGCO_WC_Formula::evaluate((string) ($sub['formula_kg_m'] ?? ''), $vars, $tables);
			$area_mm2     = '' !== trim((string) ($sub['formula_area_mm2'] ?? ''))
				? PGCO_WC_Formula::evaluate((string) $sub['formula_area_mm2'], $vars, $tables)
				: ($kg_per_meter / max(0.01, $vars['density']) * 1000.0);
		} catch (PGCO_WC_Formula_Exception $e) {
			return ['error' => 'خطا در محاسبه‌ی وزن: ' . $e->getMessage()];
		}

		if ($kg_per_meter <= 0) {
			return ['error' => 'وزن محاسبه‌شده باید بزرگ‌تر از صفر باشد.'];
		}

		$unit_weight  = $kg_per_meter * $length;
		$total_weight = $unit_weight * $qty;
		$total_length = $length * $qty;

		return [
			'weight_per_meter' => round($kg_per_meter, 4),
			'unit_weight'      => round($unit_weight, 3),
			'total_weight'     => round($total_weight, 3),
			'total_weight_ton' => round($total_weight / 1000.0, 4),
			'area_mm2'         => round($area_mm2, 2),
			'total_length'     => round($total_length, 3),
			'length'           => $length,
			'qty'              => $qty,
			'count_unit'       => (string) ($sub['count_unit'] ?? 'شاخه'),
			'values'           => $clean_values,
		];
	}

	/**
	 * Convert a field value to a float for formula evaluation.
	 * For `select` fields with `index` numeric mapping, returns the option's `num` or index (1-based) or float value.
	 */
	public static function field_numeric_value(array $field, string $raw): float {
		$raw = trim(PGCO_WC_Formula::normalize($raw));
		if ('select' === ($field['type'] ?? 'number')) {
			foreach ((array) ($field['options'] ?? []) as $i => $opt) {
				if (is_array($opt)) {
					$val = trim(PGCO_WC_Formula::normalize((string) ($opt['value'] ?? '')));
					if ($val === $raw) {
						if (isset($opt['num']) && is_numeric($opt['num'])) {
							return (float) $opt['num'];
						}
						return is_numeric($val) ? (float) $val : (float) ($i + 1);
					}
				} elseif (trim(PGCO_WC_Formula::normalize((string) $opt)) === $raw) {
					return is_numeric($raw) ? (float) $raw : (float) ($i + 1);
				}
			}
		}
		return is_numeric($raw) ? (float) $raw : 0.0;
	}

	private static function sanitize_id(string $id): string {
		$id = strtolower(trim($id));
		return (string) preg_replace('/[^a-z0-9_-]/', '', $id);
	}

	private static function sanitize_fields(array $raw_fields): array {
		$out = [];
		foreach ($raw_fields as $f) {
			if (! is_array($f)) {
				continue;
			}
			$key = strtolower((string) preg_replace('/[^a-z0-9_]/i', '', (string) ($f['key'] ?? '')));
			if ('' === $key) {
				continue;
			}
			$type = in_array(($f['type'] ?? 'number'), ['number', 'select'], true) ? (string) $f['type'] : 'number';
			$opts = [];
			if ('select' === $type) {
				foreach ((array) ($f['options'] ?? []) as $opt) {
					if (is_array($opt)) {
						$ov = sanitize_text_field((string) ($opt['value'] ?? ''));
						if ('' === $ov) {
							continue;
						}
						$item = [
							'value' => $ov,
							'label' => sanitize_text_field((string) ($opt['label'] ?? $ov)),
						];
						if (isset($opt['num']) && is_numeric($opt['num'])) {
							$item['num'] = (float) $opt['num'];
						}
						$opts[] = $item;
					} else {
						$ov = sanitize_text_field((string) $opt);
						if ('' !== $ov) {
							$opts[] = ['value' => $ov, 'label' => $ov];
						}
					}
				}
			}
			$out[] = [
				'key'     => $key,
				'label'   => sanitize_text_field((string) ($f['label'] ?? $key)),
				'type'    => $type,
				'unit'    => sanitize_text_field((string) ($f['unit'] ?? '')),
				'step'    => max(0.001, (float) ($f['step'] ?? 1)),
				'min'     => isset($f['min']) ? (float) $f['min'] : 0.0,
				'max'     => isset($f['max']) ? (float) $f['max'] : 10000.0,
				'default' => sanitize_text_field((string) ($f['default'] ?? '')),
				'options' => $opts,
			];
		}
		return $out;
	}

	private static function sanitize_tables(array $raw_tables): array {
		$out = [];
		foreach ($raw_tables as $tid => $tbl) {
			if (! is_array($tbl)) {
				continue;
			}
			$id = self::sanitize_id((string) $tid);
			if ('' === $id) {
				continue;
			}
			$cols = array_values(array_map(static fn($c) => strtolower(trim((string) $c)), (array) ($tbl['columns'] ?? [])));
			$rows = [];
			foreach ((array) ($tbl['rows'] ?? []) as $row) {
				if (is_array($row)) {
					$rows[] = array_map('floatval', array_values($row));
				}
			}
			if ($cols && $rows) {
				$out[$id] = ['columns' => $cols, 'rows' => $rows];
			}
		}
		return $out;
	}

	private static function sanitize_sources(array $raw_sources): array {
		$out = [];
		foreach ($raw_sources as $src) {
			if (! is_array($src)) {
				continue;
			}
			$table_id = (int) ($src['table_id'] ?? 0);
			if ($table_id <= 0) {
				continue;
			}
			$unit = (string) ($src['unit'] ?? 'branch');
			if (! in_array($unit, ['branch', 'meter', 'kg', 'piece'], true)) {
				$unit = 'branch';
			}
			$when = [];
			foreach ((array) ($src['when'] ?? []) as $wk => $wv) {
				$key = strtolower((string) preg_replace('/[^a-z0-9_]/i', '', (string) $wk));
				if ('' !== $key && '' !== trim((string) $wv)) {
					$when[$key] = sanitize_text_field((string) $wv);
				}
			}
			$match = [];
			foreach ((array) ($src['match'] ?? []) as $m) {
				if (! is_array($m)) {
					continue;
				}
				$mode = (string) ($m['mode'] ?? 'exact');
				if (! in_array($mode, ['exact', 'number', 'contains'], true)) {
					$mode = 'exact';
				}
				$match[] = [
					'col'  => is_numeric($m['col'] ?? null) ? (int) $m['col'] : sanitize_text_field((string) ($m['col'] ?? '')),
					'expr' => sanitize_text_field((string) ($m['expr'] ?? '')),
					'mode' => $mode,
				];
			}
			$out[] = [
				'table_id'   => $table_id,
				'label'      => sanitize_text_field((string) ($src['label'] ?? '')),
				'unit'       => $unit,
				'row_length' => max(0.0, (float) ($src['row_length'] ?? 0)),
				'price_col'  => isset($src['price_col']) ? (int) $src['price_col'] : -1,
				'when'       => $when,
				'match'      => $match,
			];
		}
		return $out;
	}
}
